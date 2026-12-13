// ドット絵の生成。画像ファイルは使わず、起動時に定義表とシード値から絵を作る。
// 後で PNG の絵に差し替えるときは、buildArt() が返す画像（同じ並びの1枚絵）を読み込んだ画像に置き換えればよい。
import { CRACK_STAGES, TILE_SIZE as T } from '../config';
import { PAL } from '../palette';
import { BLOCKS, type BlockArt } from '../world/blocks';
import { FURNITURE, type FurnitureArt } from '../world/furniture';
import { ITEMS, type ItemArt } from '../world/items';
import { hashInt, mulberry32, randInt } from '../world/noise';
import { RESIDENTS } from '../world/residents';
import { WALLS, type WallArt } from '../world/walls';

/** 1種類のブロックに何通りの絵を作るか */
export const TILE_VARIANTS = 4;
const ART_SEED = 0x51a7e;

type Px = string | null;
type Rand = () => number;

/** 色の名前（パレットの色）で塗るための小さな画用紙 */
export class Pixels {
  readonly px: Px[];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Array<Px>(w * h).fill(null);
  }
  set(x: number, y: number, c: Px): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  get(x: number, y: number): Px {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : null;
  }
  fill(c: Px): void {
    this.px.fill(c);
  }
  rect(x: number, y: number, w: number, h: number, c: Px): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  /** 絵の外側に1ドットの縁を付ける */
  outline(c: string): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y)) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(y * this.w + x);
      }
    }
    for (const i of add) this.px[i] = c;
  }
  /** 縁取り以外を白くした絵（傷を受けたときの点滅） */
  whitened(): Pixels {
    const p = new Pixels(this.w, this.h);
    for (let i = 0; i < this.px.length; i++) {
      const c = this.px[i];
      p.px[i] = c && c !== PAL.outline ? PAL.white : c;
    }
    return p;
  }
  flipped(): Pixels {
    const p = new Pixels(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) p.set(this.w - 1 - x, y, this.get(x, y));
    return p;
  }
}

const rgbCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = rgbCache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache.set(hex, c);
  }
  return c;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function blit(ctx: CanvasRenderingContext2D, p: Pixels, dx: number, dy: number): void {
  const img = ctx.createImageData(p.w, p.h);
  for (let i = 0; i < p.px.length; i++) {
    const c = p.px[i];
    if (!c) continue;
    const [r, g, b] = rgb(c);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, dx, dy);
}

// ---------------------------------------------------------------------------
// ブロックの模様

function dither(p: Pixels, x0: number, y0: number, w: number, h: number, c: string): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if ((x + y) % 2 === 0) p.set(x, y, c);
}

function paintDirt(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  for (let i = 0; i < 2; i++) dither(p, randInt(r, 13), randInt(r, 13), 4, 3, d);
  for (let i = 0; i < 14; i++) p.set(randInt(r, T), randInt(r, T), d);
  // 小石：明るい点の下に暗い点
  for (let i = 0; i < 5; i++) {
    const x = randInt(r, T);
    const y = randInt(r, T - 1);
    p.set(x, y, l);
    if (r() < 0.5) p.set(x + 1, y, l);
    p.set(x, y + 1, d);
  }
}

/** でこぼこした石のかたまり：上と左が明るく、下と右が暗い */
function paintRocks(p: Pixels, r: Rand, light: string | null, dark: string, count: number): void {
  for (let i = 0; i < count; i++) {
    const w = 4 + randInt(r, 5);
    const h = 3 + randInt(r, 3);
    const x0 = randInt(r, T - w + 3) - 1;
    const y0 = randInt(r, T - h + 3) - 1;
    for (let x = x0 + 1; x < x0 + w - 1; x++) {
      if (light) p.set(x, y0, light);
      p.set(x, y0 + h - 1, dark);
    }
    for (let y = y0 + 1; y < y0 + h - 1; y++) {
      if (light) p.set(x0, y, light);
      p.set(x0 + w - 1, y, dark);
    }
  }
}

function paintStone(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  paintRocks(p, r, l, d, 4);
  for (let i = 0; i < 6; i++) p.set(randInt(r, T), randInt(r, T), d);
  dither(p, randInt(r, 12), randInt(r, 12), 4, 4, d);
}

function paintGrass(p: Pixels, r: Rand, colors: readonly string[]): void {
  paintDirt(p, r, [PAL.dirtLight, PAL.dirtMid, PAL.dirtDark]);
  void colors;
  for (let x = 0; x < T; x++) {
    const depth = 3 + (r() < 0.4 ? 1 : 0) - (r() < 0.2 ? 1 : 0);
    for (let y = 0; y < depth; y++) {
      let c: string = PAL.grassMid;
      if (y === 0) c = PAL.grassLight;
      else if (y === depth - 1) c = PAL.grassDark;
      else if (y === 1 && (x + y) % 2 === 0 && r() < 0.6) c = PAL.grassLight;
      p.set(x, y, c);
    }
    if (r() < 0.2) p.set(x, depth, PAL.grassDark);
  }
}

function paintTrunk(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  for (let y = 0; y < T; y++) {
    for (let x = 3; x <= 12; x++) {
      let c = m;
      if (x === 3 || x === 12) c = PAL.outline;
      else if (x === 4) c = l;
      else if (x === 11) c = d;
      p.set(x, y, c);
    }
  }
  // 樹皮の縦すじ
  for (let i = 0; i < 3; i++) {
    const x = 5 + randInt(r, 6);
    for (let y = 0; y < T; y++) if (r() < 0.7) p.set(x, y, d);
  }
  if (r() < 0.4) {
    const x = 6 + randInt(r, 3);
    const y = 3 + randInt(r, 8);
    p.rect(x, y, 2, 2, d);
    p.set(x, y - 1, l);
    p.set(x + 1, y - 1, l);
  }
}

function paintLeaves(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  for (let i = 0; i < 2; i++) dither(p, randInt(r, 13), randInt(r, 13), 3, 3, d);
  for (let i = 0; i < 16; i++) p.set(randInt(r, T), randInt(r, T), d);
  for (let i = 0; i < 7; i++) {
    const x = randInt(r, T);
    const y = randInt(r, T);
    p.set(x, y, l);
    p.set(x + 1, y, l);
    p.set(x, y + 1, l);
  }
}

function paintBedrock(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  for (let i = 0; i < 5; i++) dither(p, randInt(r, 13), randInt(r, 14), 4, 3, l);
  // ひび
  for (let i = 0; i < 2; i++) {
    let x = randInt(r, T);
    let y = randInt(r, T);
    for (let k = 0; k < 6; k++) {
      p.set(x, y, d);
      x += randInt(r, 3) - 1;
      y += 1;
    }
  }
}

function paintDirtWall(p: Pixels, r: Rand, [l, d]: readonly string[]): void {
  p.fill(l);
  for (let i = 0; i < 3; i++) dither(p, randInt(r, 13), randInt(r, 13), 4, 4, d);
  for (let i = 0; i < 16; i++) p.set(randInt(r, T), randInt(r, T), d);
}

function paintStoneWall(p: Pixels, r: Rand, [l, d]: readonly string[]): void {
  p.fill(l);
  paintRocks(p, r, null, d, 5);
  for (let i = 0; i < 8; i++) p.set(randInt(r, T), randInt(r, T), d);
}

/** 石の地に鉱石の粒を混ぜる。colors は [鉱石の色, (未使用), 鉱石の影の色] */
function paintOre(p: Pixels, r: Rand, colors: readonly string[]): void {
  paintStone(p, r, [PAL.stoneLight, PAL.stoneMid, PAL.stoneDark]);
  paintNuggets(p, r, colors);
}

function paintNuggets(p: Pixels, r: Rand, [ore, , shade]: readonly string[]): void {
  for (let i = 0; i < 5; i++) {
    const x = 1 + randInt(r, 12);
    const y = 1 + randInt(r, 12);
    p.set(x, y, ore);
    p.set(x + 1, y, ore);
    p.set(x, y + 1, ore);
    p.set(x + 1, y + 1, shade);
    if (r() < 0.5) {
      p.set(x + 2, y + 1, ore);
      p.set(x + 2, y + 2, shade);
    }
  }
}

const CRYSTAL_COLORS = [PAL.crystalLight, PAL.crystalMid, PAL.crystalDark];
const HOT_COLORS = [PAL.hotLight, PAL.hotMid, PAL.hotDark];

/** 結晶岩：かどばった面と、斜めの光のすじ */
function paintCrystalRock(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  paintRocks(p, r, l, d, 3);
  for (let i = 0; i < 3; i++) {
    const x = randInt(r, T);
    const y = randInt(r, T);
    const len = 2 + randInt(r, 3);
    for (let k = 0; k < len; k++) {
      p.set(x + k, y - k, l);
      p.set(x + k, y - k + 1, d);
    }
  }
  dither(p, randInt(r, 12), randInt(r, 12), 4, 3, d);
}

/** 光る結晶：結晶岩の地に、白く光るとがった結晶 */
function paintGlowCrystal(p: Pixels, r: Rand, [bright, l, m]: readonly string[]): void {
  paintCrystalRock(p, r, CRYSTAL_COLORS);
  for (let i = 0; i < 3; i++) {
    const x = 2 + randInt(r, 11);
    const y = 4 + randInt(r, 8);
    const h = 3 + randInt(r, 3);
    for (let k = 0; k < h; k++) {
      p.set(x, y - k, k === h - 1 ? bright : l);
      if (k < h - 1) p.set(x + 1, y - k, k === 0 ? m : bright);
    }
    p.set(x - 1, y, m);
    p.set(x + 2, y, m);
  }
}

/** 熱岩：暗い赤の岩に、赤く光るひび */
function paintHotRock(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  paintRocks(p, r, l, d, 4);
  let x = randInt(r, T);
  let y = randInt(r, 4);
  for (let k = 0; k < 7; k++) {
    p.set(x, y, PAL.red);
    x += randInt(r, 3) - 1;
    y += 1 + randInt(r, 2);
  }
  for (let i = 0; i < 6; i++) p.set(randInt(r, T), randInt(r, T), d);
}

function paintOreIn(base: (p: Pixels, r: Rand, c: readonly string[]) => void, baseColors: readonly string[]) {
  return (p: Pixels, r: Rand, colors: readonly string[]) => {
    base(p, r, baseColors);
    paintNuggets(p, r, colors);
  };
}

/** 溶岩：明るい黄色と赤の波模様 */
function paintLava(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  const phase = randInt(r, 8);
  for (let x = 0; x < T; x++) {
    const wave = Math.round(Math.sin(((x + phase) / T) * Math.PI * 2) * 1.5);
    for (const base of [3, 10]) p.set(x, base + wave, l);
    for (const base of [6, 13]) p.set(x, base - wave, d);
  }
  for (let i = 0; i < 6; i++) p.set(randInt(r, T), randInt(r, T), l);
}

/** たいまつ（周りは透明） */
function paintTorch(p: Pixels): void {
  p.rect(7, 8, 2, 7, PAL.woodMid);
  p.rect(8, 8, 1, 7, PAL.woodDark);
  p.rect(6, 4, 4, 4, PAL.copper);
  p.rect(7, 2, 2, 2, PAL.red);
  p.rect(7, 5, 2, 3, PAL.yellow);
  p.set(7, 4, PAL.yellow);
  p.outline(PAL.outline);
}

// ---- 建築用（4段階目） ----

/** レンガ積み：横の目地と、段ごとにずらした縦の目地。brickW はレンガの幅 */
function paintBricks(p: Pixels, r: Rand, [l, m, d]: readonly string[], brickW: number, brickH: number): void {
  p.fill(m);
  for (let row = 0; row * brickH < T; row++) {
    const y0 = row * brickH;
    const shift = row % 2 === 0 ? 0 : Math.floor(brickW / 2);
    p.rect(0, y0 + brickH - 1, T, 1, d);
    for (let x = shift; x < T + brickW; x += brickW) {
      p.rect(x % T, y0, 1, brickH - 1, d);
      // レンガの上の辺を明るく
      p.rect((x + 1) % T, y0, brickW - 2, 1, l);
    }
  }
  for (let i = 0; i < 4; i++) p.set(randInt(r, T), randInt(r, T), d);
}

function paintPlanks(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  for (let y = 3; y < T; y += 4) p.rect(0, y, T, 1, d);
  for (let row = 0; row < 4; row++) {
    const y0 = row * 4;
    p.rect(0, y0, T, 1, l);
    const joint = (row * 7 + randInt(r, 3)) % T;
    p.rect(joint, y0, 1, 3, d);
    // 木目
    p.set(randInt(r, T), y0 + 1 + randInt(r, 2), d);
  }
}

function paintCrystalTile(p: Pixels, _r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  for (const [x0, y0] of [
    [0, 0],
    [8, 0],
    [0, 8],
    [8, 8],
  ]) {
    p.rect(x0, y0, 8, 1, l);
    p.rect(x0, y0, 1, 8, l);
    p.rect(x0, y0 + 7, 8, 1, d);
    p.rect(x0 + 7, y0, 1, 8, d);
    p.set(x0 + 3, y0 + 3, PAL.white);
    p.set(x0 + 4, y0 + 4, l);
  }
}

/** ガラス：枠と、光の当たった斜めの線。中は透明（後ろの壁が見える） */
function paintGlass(p: Pixels, r: Rand, [l, m]: readonly string[]): void {
  p.rect(0, 0, T, 1, m);
  p.rect(0, T - 1, T, 1, m);
  p.rect(0, 0, 1, T, m);
  p.rect(T - 1, 0, 1, T, m);
  const off = randInt(r, 3);
  for (let k = 0; k < 5; k++) {
    p.set(3 + k + off, 9 - k, l);
    p.set(8 + k + off, 12 - k, l);
  }
}

function paintLadder(p: Pixels, _r: Rand, [l, m, d]: readonly string[]): void {
  for (const x of [3, 11]) {
    p.rect(x, 0, 2, T, m);
    p.rect(x, 0, 1, T, l);
  }
  for (const y of [2, 7, 12]) {
    p.rect(5, y, 6, 2, m);
    p.rect(5, y + 1, 6, 1, d);
  }
}

function paintIronBlock(p: Pixels, r: Rand, [l, m, d]: readonly string[]): void {
  p.fill(m);
  p.rect(0, 0, T, 1, l);
  p.rect(0, 0, 1, T, l);
  p.rect(0, T - 1, T, 1, d);
  p.rect(T - 1, 0, 1, T, d);
  // びょう
  for (const [x, y] of [
    [2, 2],
    [12, 2],
    [2, 12],
    [12, 12],
  ]) {
    p.set(x, y, l);
    p.set(x + 1, y + 1, d);
  }
  if (r() < 0.5) p.rect(5, 7, 6, 1, PAL.stoneLight);
}

/** ランタン（上からつるす） */
function paintLantern(p: Pixels): void {
  p.rect(7, 0, 2, 3, PAL.stoneDark);
  p.rect(5, 3, 6, 1, PAL.iron);
  p.rect(4, 4, 8, 8, PAL.stoneDark);
  p.rect(5, 5, 6, 6, PAL.yellow);
  p.rect(6, 6, 4, 4, PAL.white);
  p.rect(4, 12, 8, 1, PAL.iron);
  p.outline(PAL.outline);
}

/** かぶ：段階 0 芽、1 葉、2 育ちきった（白い根が見える） */
function paintTurnip(stage: number): (p: Pixels) => void {
  return (p) => {
    const g = PAL.grassMid;
    const dg = PAL.grassDark;
    if (stage === 0) {
      p.rect(7, 12, 1, 4, dg);
      p.rect(5, 11, 2, 1, g);
      p.rect(8, 10, 2, 1, g);
    } else {
      const h = stage === 1 ? 6 : 8;
      for (const [x, lean] of [
        [5, -1],
        [8, 0],
        [11, 1],
      ]) {
        for (let k = 0; k < h; k++) p.set(x + Math.round((lean * k) / 3), 15 - k, k % 3 === 0 ? dg : g);
        p.rect(x - 1 + lean * 2, 15 - h, 2, 2, PAL.grassLight);
      }
      if (stage === 2) {
        p.rect(5, 12, 6, 4, PAL.white);
        p.rect(5, 12, 6, 1, PAL.crystalLight);
        p.rect(10, 13, 1, 3, PAL.stoneLight);
      }
    }
    p.outline(PAL.outline);
  };
}

function paintSapling(p: Pixels): void {
  p.rect(7, 9, 2, 7, PAL.woodMid);
  p.rect(8, 9, 1, 7, PAL.woodDark);
  p.rect(4, 4, 8, 5, PAL.grassMid);
  p.rect(5, 3, 6, 1, PAL.grassLight);
  p.rect(4, 4, 3, 2, PAL.grassLight);
  p.rect(9, 7, 3, 2, PAL.grassDark);
  p.outline(PAL.outline);
}

/** 遺跡のレンガ：大きめの石積みに、ときどき古代の刻み */
function paintRuinBrick(p: Pixels, r: Rand, c: readonly string[]): void {
  paintBricks(p, r, c, 8, 8);
  if (r() < 0.35) {
    const x = 2 + randInt(r, 2) + (r() < 0.5 ? 0 : 8);
    const y = 2 + (r() < 0.5 ? 0 : 8);
    p.rect(x, y, 3, 1, c[2]);
    p.rect(x + 1, y + 1, 1, 2, c[2]);
  }
}

/** 古代の灯：レンガの枠の中で青く光る石 */
function paintAncientLamp(p: Pixels, _r: Rand, [glow, m, d]: readonly string[]): void {
  p.fill(m);
  p.rect(0, 0, T, 1, PAL.ruinLight);
  p.rect(0, 0, 1, T, PAL.ruinLight);
  p.rect(0, T - 1, T, 1, d);
  p.rect(T - 1, 0, 1, T, d);
  p.rect(3, 3, 10, 10, d);
  p.rect(4, 4, 8, 8, glow);
  p.rect(6, 5, 4, 6, PAL.white);
  p.rect(5, 7, 6, 2, PAL.white);
  p.set(4, 4, d);
  p.set(11, 4, d);
  p.set(4, 11, d);
  p.set(11, 11, d);
}

const BLOCK_PAINTERS: Record<Exclude<BlockArt, 'furniture'>, ((p: Pixels, r: Rand, c: readonly string[]) => void) | null> = {
  planks: paintPlanks,
  stoneBrick: (p, r, c) => paintBricks(p, r, c, 8, 4),
  crystalTile: paintCrystalTile,
  hotBrick: (p, r, c) => paintBricks(p, r, c, 6, 5),
  glass: paintGlass,
  ladder: paintLadder,
  ironBlock: paintIronBlock,
  lantern: (p) => paintLantern(p),
  turnip0: paintTurnip(0),
  turnip1: paintTurnip(1),
  turnip2: paintTurnip(2),
  sapling: (p) => paintSapling(p),
  ruinBrick: paintRuinBrick,
  ancientLamp: paintAncientLamp,
  crystalRock: paintCrystalRock,
  silverOre: paintOreIn(paintCrystalRock, CRYSTAL_COLORS),
  glowCrystal: paintGlowCrystal,
  hotRock: paintHotRock,
  mithrilOre: paintOreIn(paintHotRock, HOT_COLORS),
  lava: paintLava,
  torch: (p) => paintTorch(p),
  none: null,
  grass: paintGrass,
  dirt: paintDirt,
  stone: paintStone,
  trunk: paintTrunk,
  leaves: paintLeaves,
  bedrock: paintBedrock,
  copperOre: paintOre,
  ironOre: paintOre,
};

// ---------------------------------------------------------------------------
// 台（複数マス。1枚の絵を描いてからマスごとに切り分ける）

function paintWorkbench(): Pixels {
  const p = new Pixels(32, 16);
  // 天板
  p.rect(1, 5, 30, 1, PAL.woodLight);
  p.rect(1, 6, 30, 1, PAL.woodMid);
  p.rect(1, 7, 30, 1, PAL.woodDark);
  // 脚と横木
  for (const x of [3, 26]) {
    p.rect(x, 8, 3, 8, PAL.woodMid);
    p.rect(x + 2, 8, 1, 8, PAL.woodDark);
  }
  p.rect(6, 11, 20, 1, PAL.woodDark);
  // 天板の上の金づち
  p.rect(7, 3, 6, 1, PAL.woodMid);
  p.rect(13, 2, 2, 3, PAL.stoneMid);
  p.set(13, 2, PAL.stoneLight);
  p.outline(PAL.outline);
  return p;
}

function paintFurnace(r: Rand): Pixels {
  const p = new Pixels(32, 32);
  // 煙突
  p.rect(20, 1, 6, 8, PAL.stoneMid);
  p.rect(20, 1, 6, 1, PAL.stoneLight);
  p.rect(20, 5, 6, 1, PAL.stoneDark);
  // 本体（石組み）
  p.rect(2, 9, 28, 23, PAL.stoneMid);
  p.rect(2, 9, 28, 1, PAL.stoneLight);
  for (let y = 14; y < 32; y += 5) p.rect(2, y, 28, 1, PAL.stoneDark);
  for (let row = 0; row < 5; row++) {
    const y0 = 10 + row * 5;
    for (let x = row % 2 === 0 ? 8 : 4; x < 30; x += 8) p.rect(x, y0, 1, 4, PAL.stoneDark);
  }
  // 火の口
  p.rect(9, 18, 14, 12, PAL.outline);
  for (let x = 10; x < 22; x++) {
    const h = 3 + randInt(r, 5);
    for (let y = 29 - h; y < 29; y++) p.set(x, y, y < 29 - h + 2 ? PAL.yellow : PAL.red);
  }
  p.outline(PAL.outline);
  return p;
}

function paintAnvil(): Pixels {
  const p = new Pixels(32, 16);
  // 上の台と角
  p.rect(5, 3, 24, 4, PAL.stoneMid);
  p.rect(5, 3, 24, 1, PAL.stoneLight);
  p.rect(5, 6, 24, 1, PAL.stoneDark);
  p.rect(2, 3, 3, 2, PAL.stoneMid);
  p.set(1, 3, PAL.stoneMid);
  p.rect(2, 3, 3, 1, PAL.stoneLight);
  // くびれ
  p.rect(12, 7, 9, 4, PAL.stoneDark);
  p.rect(13, 7, 7, 4, PAL.stoneMid);
  // 土台
  p.rect(8, 11, 17, 5, PAL.stoneMid);
  p.rect(8, 11, 17, 1, PAL.stoneLight);
  p.rect(8, 15, 17, 1, PAL.stoneDark);
  p.outline(PAL.outline);
  return p;
}

/** 箱（32×32）。trim は金具の色 */
function paintChest(body: [string, string, string], trim: [string, string], gold: boolean): Pixels {
  const p = new Pixels(32, 32);
  const [l, m, d] = body;
  // ふた
  p.rect(2, 6, 28, 9, m);
  p.rect(2, 6, 28, 1, l);
  p.rect(2, 14, 28, 1, d);
  // 本体
  p.rect(2, 15, 28, 16, m);
  for (let y = 19; y < 31; y += 4) p.rect(2, y, 28, 1, d);
  p.rect(2, 30, 28, 1, d);
  // 金具（角と帯）
  const [tl, td] = trim;
  for (const x of [2, 28]) {
    p.rect(x, 6, 2, 25, tl);
    p.rect(x + 1, 6, 1, 25, td);
  }
  if (gold) {
    for (const x of [10, 20]) {
      p.rect(x, 6, 2, 25, tl);
      p.rect(x + 1, 6, 1, 25, td);
    }
  }
  // 錠前
  p.rect(14, 12, 4, 6, tl);
  p.rect(15, 15, 2, 2, PAL.outline);
  p.rect(14, 17, 4, 1, td);
  p.outline(PAL.outline);
  return p;
}

/** 魔法の台（32×32）：結晶の天板と、浮かぶ宝石 */
function paintMagicTable(): Pixels {
  const p = new Pixels(32, 32);
  // 浮かぶ宝石
  p.rect(15, 2, 2, 1, PAL.white);
  p.rect(14, 3, 4, 3, PAL.crystalLight);
  p.rect(15, 6, 2, 1, PAL.crystalMid);
  p.set(14, 3, PAL.white);
  // 天板
  p.rect(1, 12, 30, 3, PAL.crystalMid);
  p.rect(1, 12, 30, 1, PAL.crystalLight);
  p.rect(1, 14, 30, 1, PAL.crystalDark);
  // 脚（石）と銀の飾り
  for (const x of [4, 24]) {
    p.rect(x, 15, 4, 16, PAL.stoneMid);
    p.rect(x, 15, 1, 16, PAL.stoneLight);
    p.rect(x + 3, 15, 1, 16, PAL.stoneDark);
    p.rect(x, 22, 4, 1, PAL.silver);
  }
  p.rect(8, 20, 16, 2, PAL.crystalDark);
  p.rect(13, 19, 6, 4, PAL.crystalMid);
  p.rect(14, 20, 2, 1, PAL.white);
  p.rect(2, 30, 28, 1, PAL.stoneDark);
  p.outline(PAL.outline);
  return p;
}

/** 閉じた扉（16×48）：板の扉に取っ手 */
function paintDoorClosed(): Pixels {
  const p = new Pixels(16, 48);
  p.rect(2, 0, 12, 48, PAL.woodMid);
  for (const x of [5, 9]) p.rect(x, 0, 1, 48, PAL.woodDark);
  p.rect(2, 0, 1, 48, PAL.woodLight);
  for (const y of [6, 40]) {
    p.rect(2, y, 12, 2, PAL.stoneMid);
    p.rect(2, y, 12, 1, PAL.stoneLight);
  }
  p.rect(11, 22, 2, 3, PAL.yellow);
  p.outline(PAL.outline);
  return p;
}

/** 開いた扉（16×48）：横から見た細い板 */
function paintDoorOpen(): Pixels {
  const p = new Pixels(16, 48);
  p.rect(1, 0, 4, 48, PAL.woodMid);
  p.rect(1, 0, 1, 48, PAL.woodLight);
  p.rect(4, 0, 1, 48, PAL.woodDark);
  for (const y of [6, 40]) p.rect(1, y, 4, 2, PAL.stoneMid);
  p.outline(PAL.outline);
  return p;
}

/** ベッド（48×16）：木の枠と赤い掛け布、白い枕 */
function paintBed(): Pixels {
  const p = new Pixels(48, 16);
  // 頭の板
  p.rect(1, 2, 3, 14, PAL.woodMid);
  p.rect(1, 2, 1, 14, PAL.woodLight);
  // 足の板
  p.rect(44, 7, 3, 9, PAL.woodMid);
  // 台
  p.rect(4, 11, 40, 3, PAL.woodMid);
  p.rect(4, 13, 40, 1, PAL.woodDark);
  // 枕と掛け布
  p.rect(5, 6, 8, 5, PAL.white);
  p.rect(5, 10, 8, 1, PAL.stoneLight);
  p.rect(13, 6, 31, 5, PAL.red);
  p.rect(13, 6, 31, 1, PAL.copper);
  p.rect(13, 10, 31, 1, PAL.hotLight);
  p.outline(PAL.outline);
  return p;
}

function paintFurniture(art: FurnitureArt): Pixels {
  const r = mulberry32(hashInt(ART_SEED + 3, art.length));
  switch (art) {
    case 'workbench':
      return paintWorkbench();
    case 'furnace':
      return paintFurnace(r);
    case 'anvil':
      return paintAnvil();
    case 'woodChest':
      return paintChest([PAL.woodLight, PAL.woodMid, PAL.woodDark], [PAL.stoneLight, PAL.stoneDark], false);
    case 'treasureChest':
      return paintChest([PAL.copper, PAL.woodMid, PAL.woodDark], [PAL.yellow, PAL.copper], true);
    case 'magicTable':
      return paintMagicTable();
    case 'doorClosed':
      return paintDoorClosed();
    case 'doorOpen':
      return paintDoorOpen();
    case 'bed':
      return paintBed();
  }
}

function paintChestIcon(body: [string, string, string], trim: string, gold: boolean): Pixels {
  const p = new Pixels(T, T);
  const [l, m, d] = body;
  p.rect(2, 3, 12, 4, m);
  p.rect(2, 3, 12, 1, l);
  p.rect(2, 7, 12, 1, d);
  p.rect(2, 8, 12, 6, m);
  p.rect(2, 13, 12, 1, d);
  p.rect(2, 3, 1, 11, trim);
  p.rect(13, 3, 1, 11, trim);
  if (gold) {
    p.rect(5, 3, 1, 11, trim);
    p.rect(10, 3, 1, 11, trim);
  }
  p.rect(7, 6, 2, 3, trim);
  p.outline(PAL.outline);
  return p;
}

function paintMagicTableIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(7, 1, 2, 3, PAL.crystalLight);
  p.set(7, 1, PAL.white);
  p.rect(1, 6, 14, 2, PAL.crystalMid);
  p.rect(1, 6, 14, 1, PAL.crystalLight);
  p.rect(2, 8, 2, 6, PAL.stoneMid);
  p.rect(12, 8, 2, 6, PAL.stoneMid);
  p.rect(4, 10, 8, 1, PAL.crystalDark);
  p.rect(7, 9, 2, 3, PAL.crystalMid);
  p.outline(PAL.outline);
  return p;
}

function paintGem(): Pixels {
  const p = new Pixels(T, T);
  p.rect(5, 4, 6, 1, PAL.crystalLight);
  p.rect(4, 5, 8, 2, PAL.crystalLight);
  p.rect(5, 7, 6, 2, PAL.crystalMid);
  p.rect(6, 9, 4, 2, PAL.crystalMid);
  p.rect(7, 11, 2, 1, PAL.crystalDark);
  p.rect(5, 5, 2, 1, PAL.white);
  p.set(10, 8, PAL.crystalDark);
  p.set(9, 10, PAL.crystalDark);
  p.outline(PAL.outline);
  return p;
}

// ---------------------------------------------------------------------------
// アイテムの絵（16×16）

function paintPickaxeArt(light: string, dark: string): Pixels {
  const p = new Pixels(T, T);
  for (let i = 0; i < 10; i++) {
    p.set(2 + i, 13 - i, PAL.woodMid);
    p.set(3 + i, 13 - i, PAL.woodDark);
  }
  const head: [number, number][] = [
    [6, 1], [7, 1], [8, 1], [9, 1], [10, 2], [11, 2], [12, 3], [13, 4], [13, 5], [14, 6], [14, 7], [14, 8], [14, 9],
  ];
  for (const [x, y] of head) {
    p.set(x, y, light);
    p.set(x - 1, y + 1, dark);
  }
  p.outline(PAL.outline);
  return p;
}

function paintBar(light: string, mid: string, dark: string): Pixels {
  const p = new Pixels(T, T);
  p.rect(5, 6, 7, 1, light);
  p.rect(4, 7, 9, 4, mid);
  p.rect(4, 7, 9, 1, light);
  p.rect(3, 11, 11, 1, dark);
  p.rect(12, 8, 1, 3, dark);
  p.outline(PAL.outline);
  return p;
}

function paintWorkbenchIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(1, 6, 14, 1, PAL.woodLight);
  p.rect(1, 7, 14, 1, PAL.woodDark);
  p.rect(2, 8, 2, 6, PAL.woodMid);
  p.rect(12, 8, 2, 6, PAL.woodMid);
  p.rect(4, 10, 8, 1, PAL.woodDark);
  p.outline(PAL.outline);
  return p;
}

function paintFurnaceIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(9, 1, 3, 4, PAL.stoneMid);
  p.rect(2, 5, 12, 10, PAL.stoneMid);
  p.rect(2, 5, 12, 1, PAL.stoneLight);
  p.rect(2, 8, 12, 1, PAL.stoneDark);
  p.rect(5, 9, 6, 6, PAL.outline);
  p.rect(6, 12, 4, 3, PAL.red);
  p.rect(7, 11, 2, 2, PAL.yellow);
  p.outline(PAL.outline);
  return p;
}

function paintAnvilIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(3, 5, 11, 3, PAL.stoneMid);
  p.rect(3, 5, 11, 1, PAL.stoneLight);
  p.rect(1, 5, 2, 1, PAL.stoneMid);
  p.rect(6, 8, 5, 2, PAL.stoneDark);
  p.rect(4, 10, 9, 3, PAL.stoneMid);
  p.rect(4, 12, 9, 1, PAL.stoneDark);
  p.outline(PAL.outline);
  return p;
}

function paintDoorIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(4, 1, 8, 14, PAL.woodMid);
  p.rect(4, 1, 1, 14, PAL.woodLight);
  p.rect(7, 1, 1, 14, PAL.woodDark);
  p.rect(4, 3, 8, 1, PAL.stoneMid);
  p.rect(4, 12, 8, 1, PAL.stoneMid);
  p.rect(10, 7, 1, 2, PAL.yellow);
  p.outline(PAL.outline);
  return p;
}

function paintBedIcon(): Pixels {
  const p = new Pixels(T, T);
  p.rect(1, 5, 2, 9, PAL.woodMid);
  p.rect(13, 8, 2, 6, PAL.woodMid);
  p.rect(3, 11, 10, 2, PAL.woodMid);
  p.rect(3, 8, 3, 3, PAL.white);
  p.rect(6, 8, 7, 3, PAL.red);
  p.rect(6, 8, 7, 1, PAL.copper);
  p.outline(PAL.outline);
  return p;
}

function paintHammer(): Pixels {
  const p = new Pixels(T, T);
  for (let i = 0; i < 9; i++) {
    p.set(3 + i, 14 - i, PAL.woodMid);
    p.set(4 + i, 14 - i, PAL.woodDark);
  }
  // 頭（斜めに置いた四角）
  for (let k = 0; k < 5; k++) {
    for (let j = 0; j < 3; j++) p.set(8 + k + j, 2 + k - j + 1, j === 0 ? PAL.stoneLight : PAL.stoneMid);
  }
  p.outline(PAL.outline);
  return p;
}

function paintCoin(): Pixels {
  const p = new Pixels(T, T);
  p.rect(5, 3, 6, 10, PAL.yellow);
  p.rect(4, 4, 8, 8, PAL.yellow);
  p.rect(5, 4, 2, 2, PAL.white);
  p.rect(7, 6, 2, 4, PAL.copper);
  p.rect(10, 5, 1, 7, PAL.copper);
  p.rect(5, 12, 6, 1, PAL.copper);
  p.outline(PAL.outline);
  return p;
}

function paintSeedIcon(): Pixels {
  const p = new Pixels(T, T);
  for (const [x, y] of [
    [5, 6],
    [9, 5],
    [7, 9],
    [10, 10],
    [4, 10],
  ]) {
    p.rect(x, y, 2, 2, PAL.woodLight);
    p.set(x + 1, y + 1, PAL.woodDark);
  }
  p.outline(PAL.outline);
  return p;
}

function paintTurnipIcon(baked: boolean): Pixels {
  const p = new Pixels(T, T);
  const body = baked ? PAL.copper : PAL.white;
  const top = baked ? PAL.dirtLight : PAL.crystalLight;
  p.rect(4, 7, 8, 6, body);
  p.rect(5, 6, 6, 1, top);
  p.rect(5, 13, 6, 1, body);
  p.rect(7, 14, 2, 1, baked ? PAL.dirtMid : PAL.stoneLight);
  p.rect(5, 8, 2, 2, baked ? PAL.yellow : PAL.white);
  p.rect(11, 9, 1, 3, baked ? PAL.dirtMid : PAL.stoneLight);
  if (!baked) {
    p.rect(6, 2, 1, 4, PAL.grassMid);
    p.rect(9, 1, 1, 5, PAL.grassMid);
    p.rect(8, 1, 1, 1, PAL.grassLight);
  } else {
    p.rect(7, 4, 2, 2, PAL.grassDark);
  }
  p.outline(PAL.outline);
  return p;
}

/** 剣：左下の柄から右上の切っ先へ斜めの刃 */
function paintSword(light: string, mid: string, guard: string): Pixels {
  const p = new Pixels(T, T);
  for (let i = 0; i < 9; i++) {
    p.set(5 + i, 10 - i, light);
    p.set(6 + i, 10 - i, mid);
    p.set(5 + i, 11 - i, mid);
  }
  p.set(14, 1, light);
  // つば
  for (let k = -2; k <= 2; k++) p.set(4 + k, 11 + k, guard);
  p.set(5, 11, guard);
  // 柄
  p.set(3, 12, PAL.woodMid);
  p.set(2, 13, PAL.woodDark);
  p.set(1, 14, guard);
  p.outline(PAL.outline);
  return p;
}

/** 鎧：胴と肩当て */
function paintArmor(light: string, mid: string, dark: string): Pixels {
  const p = new Pixels(T, T);
  p.rect(4, 3, 8, 11, mid);
  p.rect(1, 3, 4, 4, mid);
  p.rect(11, 3, 4, 4, mid);
  p.rect(1, 3, 4, 1, light);
  p.rect(11, 3, 4, 1, light);
  p.rect(6, 2, 4, 2, PAL.outline);
  p.rect(5, 4, 2, 6, light);
  p.rect(4, 13, 8, 1, dark);
  p.rect(11, 7, 1, 6, dark);
  p.rect(7, 9, 2, 1, dark);
  p.outline(PAL.outline);
  return p;
}

/** 地の核：青く光る丸い石 */
function paintEarthCore(): Pixels {
  const p = new Pixels(T, T);
  p.rect(5, 3, 6, 10, PAL.ruinMid);
  p.rect(3, 5, 10, 6, PAL.ruinMid);
  p.rect(4, 4, 8, 8, PAL.ruinMid);
  p.rect(5, 5, 6, 6, PAL.ancient);
  p.rect(6, 6, 3, 3, PAL.white);
  p.rect(4, 11, 8, 1, PAL.ruinDark);
  p.rect(11, 5, 1, 6, PAL.ruinDark);
  p.rect(5, 3, 3, 1, PAL.ruinLight);
  p.outline(PAL.outline);
  return p;
}

const ITEM_PAINTERS: Record<ItemArt, () => Pixels> = {
  woodSword: () => paintSword(PAL.woodLight, PAL.woodMid, PAL.woodDark),
  copperSword: () => paintSword(PAL.copper, PAL.dirtMid, PAL.woodDark),
  ironSword: () => paintSword(PAL.white, PAL.iron, PAL.stoneDark),
  silverSword: () => paintSword(PAL.white, PAL.silver, PAL.crystalMid),
  mithrilSword: () => paintSword(PAL.white, PAL.mithril, PAL.crystalDark),
  legendSword: () => paintSword(PAL.white, PAL.ancient, PAL.yellow),
  copperArmor: () => paintArmor(PAL.yellow, PAL.copper, PAL.dirtMid),
  ironArmor: () => paintArmor(PAL.white, PAL.iron, PAL.stoneMid),
  silverArmor: () => paintArmor(PAL.white, PAL.silver, PAL.crystalMid),
  mithrilArmor: () => paintArmor(PAL.white, PAL.mithril, PAL.crystalDark),
  legendArmor: () => paintArmor(PAL.white, PAL.ancient, PAL.ruinDark),
  earthCore: paintEarthCore,
  door: paintDoorIcon,
  bed: paintBedIcon,
  hammer: paintHammer,
  coin: paintCoin,
  seed: paintSeedIcon,
  turnip: () => paintTurnipIcon(false),
  bakedTurnip: () => paintTurnipIcon(true),
  woodPickaxe: () => paintPickaxeArt(PAL.woodLight, PAL.woodMid),
  copperPickaxe: () => paintPickaxeArt(PAL.copper, PAL.dirtMid),
  ironPickaxe: () => paintPickaxeArt(PAL.iron, PAL.stoneMid),
  copperBar: () => paintBar(PAL.white, PAL.copper, PAL.dirtMid),
  ironBar: () => paintBar(PAL.white, PAL.iron, PAL.stoneMid),
  silverPickaxe: () => paintPickaxeArt(PAL.silver, PAL.crystalMid),
  mithrilPickaxe: () => paintPickaxeArt(PAL.mithril, PAL.crystalDark),
  silverBar: () => paintBar(PAL.white, PAL.silver, PAL.crystalMid),
  mithrilBar: () => paintBar(PAL.white, PAL.mithril, PAL.crystalDark),
  gem: paintGem,
  workbench: paintWorkbenchIcon,
  furnace: paintFurnaceIcon,
  anvil: paintAnvilIcon,
  woodChest: () => paintChestIcon([PAL.woodLight, PAL.woodMid, PAL.woodDark], PAL.stoneLight, false),
  treasureChest: () => paintChestIcon([PAL.copper, PAL.woodMid, PAL.woodDark], PAL.yellow, true),
  magicTable: paintMagicTableIcon,
};

/** 落とし物の袋 */
function paintBag(): Pixels {
  const p = new Pixels(T, T);
  p.rect(6, 3, 4, 2, PAL.woodMid);
  p.rect(5, 5, 6, 1, PAL.woodDark);
  p.rect(3, 6, 10, 8, PAL.woodMid);
  p.rect(4, 7, 2, 3, PAL.woodLight);
  p.rect(3, 13, 10, 1, PAL.woodDark);
  p.rect(12, 7, 1, 6, PAL.woodDark);
  p.outline(PAL.outline);
  return p;
}

/** 置いた壁：明・暗の2色で、木の板・レンガ・タイルの模様 */
function paintPlankWall(p: Pixels, r: Rand, [l, d]: readonly string[]): void {
  paintPlanks(p, r, [l, l, d]);
}

function paintBrickWall(p: Pixels, r: Rand, [l, d]: readonly string[]): void {
  paintBricks(p, r, [l, l, d], 8, 4);
}

function paintTileWall(p: Pixels, r: Rand, [l, d]: readonly string[]): void {
  paintCrystalTile(p, r, [l, l, d]);
  // 光の点は壁には付けない（前景と見分けるため）
  for (const [x, y] of [
    [3, 3],
    [11, 3],
    [3, 11],
    [11, 11],
  ]) p.set(x, y, l);
}

const WALL_PAINTERS: Record<WallArt, ((p: Pixels, r: Rand, c: readonly string[]) => void) | null> = {
  none: null,
  dirtWall: paintDirtWall,
  stoneWall: paintStoneWall,
  plankWall: paintPlankWall,
  brickWall: paintBrickWall,
  tileWall: paintTileWall,
  ruinWall: (p, r, [l, d]) => paintBricks(p, r, [l, l, d], 8, 8),
};

// ---------------------------------------------------------------------------
// ひび

type Seg = [number, number, number, number];
/** 段階ごとに書き足すひびの線（タイルの中の座標） */
const CRACK_SEGMENTS: Seg[][] = [
  [[8, 8, 5, 5], [8, 8, 10, 11]],
  [[5, 5, 3, 6], [10, 11, 12, 10], [8, 8, 11, 5]],
  [[3, 6, 1, 4], [12, 10, 14, 13], [11, 5, 13, 3], [10, 11, 8, 14], [5, 5, 6, 2]],
  [[1, 4, 1, 1], [8, 14, 6, 15], [13, 3, 15, 2], [3, 6, 2, 10], [14, 13, 15, 15], [6, 2, 8, 0]],
];

function line(p: Pixels, x0: number, y0: number, x1: number, y1: number, c: string): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    p.set(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

// ---------------------------------------------------------------------------
// プレイヤー

export const PLAYER_SPRITE_W = 16;
export const PLAYER_SPRITE_H = 28;
/** コマの番号：0 立ち、1〜4 歩き、5 ジャンプ */
export const PLAYER_FRAME_IDLE = 0;
export const PLAYER_FRAME_WALK = 1;
export const PLAYER_FRAME_JUMP = 5;

interface Pose {
  /** 前の足の x と持ち上げ量 */
  front: [number, number];
  back: [number, number];
  /** 前の腕のずれ。null は腕を上げる */
  arm: number | null;
}

const POSES: Pose[] = [
  { front: [8, 0], back: [5, 0], arm: 0 },
  { front: [9, 0], back: [4, 0], arm: -1 },
  { front: [7, 1], back: [6, 0], arm: 0 },
  { front: [4, 0], back: [9, 0], arm: 1 },
  { front: [6, 0], back: [7, 1], arm: 0 },
  { front: [9, 2], back: [5, 1], arm: null },
];

function paintPlayer(pose: Pose, shirt: string = PAL.shirt, hair: string = PAL.woodDark): Pixels {
  const p = new Pixels(PLAYER_SPRITE_W, PLAYER_SPRITE_H);
  const leg = ([x, lift]: [number, number], pants: string) => {
    p.rect(x, 17, 2, 8 - lift, pants);
    p.rect(x, 25 - lift, 3, 2, PAL.woodDark);
  };
  leg(pose.back, PAL.shadow);
  // 胴
  p.rect(5, 9, 6, 8, shirt);
  p.rect(5, 16, 6, 1, PAL.woodDark);
  leg(pose.front, PAL.stoneDark);
  // 頭
  p.rect(5, 2, 7, 7, PAL.skin);
  p.rect(4, 1, 8, 2, hair);
  p.rect(4, 3, 2, 4, hair);
  p.set(6, 3, hair);
  p.set(10, 5, PAL.outline);
  p.set(10, 4, PAL.outline);
  // 前の腕
  if (pose.arm === null) {
    p.rect(8, 6, 2, 5, shirt);
    for (let y = 6; y < 11; y++) p.set(7, y, PAL.outline);
    p.rect(8, 5, 2, 1, PAL.skin);
  } else {
    const ax = 7 + pose.arm;
    p.rect(ax, 10, 2, 5, shirt);
    for (let y = 10; y < 15; y++) p.set(ax - 1, y, PAL.outline);
    p.rect(ax, 15, 2, 1, PAL.skin);
  }
  p.outline(PAL.outline);
  return p;
}

// ---------------------------------------------------------------------------
// 敵とボス（右向きに描く。2コマ）

/** 敵の絵の1コマの大きさ（ドット）。絵は当たりの箱の下の真ん中に合わせて描く */
export const ENEMY_CELL = 32;

function paintMud(frame: number): Pixels {
  const p = new Pixels(ENEMY_CELL, ENEMY_CELL);
  // 跳ねる前は平たく、跳ねるときは縦長に
  const w = frame === 0 ? 16 : 12;
  const h = frame === 0 ? 9 : 12;
  const x0 = 16 - w / 2;
  const y0 = 32 - h;
  p.rect(x0 + 1, y0, w - 2, h, PAL.dirtMid);
  p.rect(x0, y0 + 2, w, h - 2, PAL.dirtMid);
  p.rect(x0 + 2, y0 + 1, w - 6, 2, PAL.dirtLight);
  p.rect(x0, y0 + h - 2, w, 2, PAL.dirtDark);
  // 目（前を向く）
  p.rect(x0 + w - 6, y0 + 3, 2, 3, PAL.white);
  p.rect(x0 + w - 3, y0 + 3, 2, 3, PAL.white);
  p.set(x0 + w - 5, y0 + 4, PAL.outline);
  p.set(x0 + w - 2, y0 + 4, PAL.outline);
  p.outline(PAL.outline);
  return p;
}

function paintBat(frame: number): Pixels {
  const p = new Pixels(ENEMY_CELL, ENEMY_CELL);
  // 体（当たりの箱 0.9×0.7 の下の真ん中に合わせる）
  p.rect(13, 22, 7, 8, PAL.stoneMid);
  p.rect(13, 22, 7, 1, PAL.stoneLight);
  p.rect(14, 21, 1, 1, PAL.stoneMid);
  p.rect(18, 21, 1, 1, PAL.stoneMid);
  p.set(16, 24, PAL.red);
  p.set(18, 24, PAL.red);
  // 羽（上げる・下げる）
  const up = frame === 0;
  for (let k = 0; k < 6; k++) {
    const dy = up ? -Math.floor(k / 2) : Math.floor(k / 2);
    p.rect(12 - k, 24 + dy, 1, 3, PAL.stoneDark);
    p.rect(20 + k, 24 + dy, 1, 3, PAL.stoneDark);
  }
  p.outline(PAL.outline);
  return p;
}

function paintCrab(frame: number): Pixels {
  const p = new Pixels(ENEMY_CELL, ENEMY_CELL);
  // 甲羅
  p.rect(8, 19, 16, 8, PAL.crystalMid);
  p.rect(9, 18, 14, 1, PAL.crystalLight);
  p.rect(10, 20, 4, 2, PAL.crystalLight);
  p.set(11, 20, PAL.white);
  p.rect(8, 26, 16, 1, PAL.crystalDark);
  // 目
  p.rect(19, 16, 1, 3, PAL.crystalDark);
  p.rect(22, 16, 1, 3, PAL.crystalDark);
  p.set(19, 15, PAL.white);
  p.set(22, 15, PAL.white);
  // はさみ（前）
  const cy = frame === 0 ? 15 : 17;
  p.rect(25, cy, 4, 4, PAL.crystalLight);
  p.rect(28, cy - 1, 2, 2, PAL.crystalLight);
  p.rect(24, cy + 4, 2, 3, PAL.crystalMid);
  p.rect(5, 18, 3, 3, PAL.crystalMid);
  // 足
  for (const [x, i] of [
    [10, 0],
    [14, 1],
    [18, 0],
    [21, 1],
  ]) {
    const lift = (i + frame) % 2;
    p.rect(x, 27, 1, 5 - lift, PAL.crystalDark);
  }
  p.outline(PAL.outline);
  return p;
}

function paintFireSpirit(frame: number): Pixels {
  const p = new Pixels(ENEMY_CELL, ENEMY_CELL);
  // 炎の形（下が丸く、上がとがる）
  const tip = frame === 0 ? 0 : 1;
  p.rect(11, 22, 10, 9, PAL.red);
  p.rect(12, 18, 8, 4, PAL.red);
  p.rect(13 + tip, 15, 5, 3, PAL.red);
  p.rect(14 + tip, 13, 3, 2, PAL.red);
  p.rect(15 + tip, 11, 1, 2, PAL.copper);
  p.rect(12, 21, 8, 9, PAL.copper);
  p.rect(14, 18, 5, 3, PAL.copper);
  p.rect(13, 24, 6, 5, PAL.yellow);
  p.rect(15, 21, 3, 3, PAL.yellow);
  p.rect(16, 25, 1, 2, PAL.outline);
  p.rect(18, 25, 1, 2, PAL.outline);
  p.outline(PAL.outline);
  return p;
}

function paintGuard(frame: number): Pixels {
  const p = new Pixels(ENEMY_CELL, ENEMY_CELL);
  // 石の兵士（当たり 0.8×1.9 ≒ 13×30 ドット）
  const step = frame === 0 ? 0 : 1;
  // 足
  p.rect(12 + step, 24, 3, 8, PAL.ruinDark);
  p.rect(17 - step, 24, 3, 8, PAL.ruinMid);
  // 胴
  p.rect(10, 12, 12, 12, PAL.ruinMid);
  p.rect(10, 12, 12, 1, PAL.ruinLight);
  p.rect(10, 12, 2, 12, PAL.ruinLight);
  p.rect(12, 17, 8, 1, PAL.ruinDark);
  p.rect(15, 15, 2, 2, PAL.ancient);
  // 頭とかぶと
  p.rect(12, 4, 9, 8, PAL.ruinMid);
  p.rect(11, 3, 11, 2, PAL.ruinLight);
  p.rect(17, 7, 3, 1, PAL.ancient);
  p.rect(12, 11, 9, 1, PAL.ruinDark);
  // 前の腕と石の剣
  p.rect(20, 14, 3, 6, PAL.ruinDark);
  p.rect(22, 9 + step, 2, 11, PAL.stoneLight);
  p.rect(21, 18 + step, 4, 1, PAL.ruinDark);
  p.outline(PAL.outline);
  return p;
}

const ENEMY_PAINTERS: ((frame: number) => Pixels)[] = [paintMud, paintBat, paintCrab, paintFireSpirit, paintGuard];

export const BOSS_SPRITE_W = 32;
export const BOSS_SPRITE_H = 48;
/** ボスの絵のコマ：0 眠り、1〜2 動き、3 白い点滅 */
export const BOSS_FRAME_SLEEP = 0;
export const BOSS_FRAME_FLASH = 3;

/** 古代の番人：砂色の石像。眠っている間は目が暗い */
function paintBoss(frame: number): Pixels {
  const p = new Pixels(BOSS_SPRITE_W, BOSS_SPRITE_H);
  const L = PAL.ruinLight;
  const M = PAL.ruinMid;
  const D = PAL.ruinDark;
  const eye = frame === 0 ? D : PAL.ancient;
  const arm = frame === 2 ? -2 : 0;
  // 足
  p.rect(7, 36, 7, 12, M);
  p.rect(18, 36, 7, 12, M);
  p.rect(7, 36, 2, 12, L);
  p.rect(6, 45, 9, 3, D);
  p.rect(17, 45, 9, 3, D);
  // 胴
  p.rect(5, 16, 22, 21, M);
  p.rect(5, 16, 22, 2, L);
  p.rect(5, 16, 3, 21, L);
  p.rect(5, 35, 22, 2, D);
  p.rect(12, 22, 8, 8, D);
  p.rect(13, 23, 6, 6, PAL.ancient);
  p.rect(15, 24, 2, 3, frame === 0 ? D : PAL.white);
  // 頭
  p.rect(9, 3, 14, 13, M);
  p.rect(9, 3, 14, 2, L);
  p.rect(8, 1, 16, 3, L);
  p.rect(12, 8, 3, 2, eye);
  p.rect(18, 8, 3, 2, eye);
  p.rect(11, 13, 10, 1, D);
  // 腕（前と後ろ）
  p.rect(0, 17 + arm, 5, 17, D);
  p.rect(27, 17 + arm, 5, 17, M);
  p.rect(27, 17 + arm, 5, 2, L);
  p.rect(26, 32 + arm, 6, 4, D);
  p.outline(PAL.outline);
  return p;
}

/** 弾の絵（8×8）：火の玉と石の弾 */
export const SHOT_SIZE = 8;
function paintShot(fire: boolean): Pixels {
  const p = new Pixels(SHOT_SIZE, SHOT_SIZE);
  p.rect(2, 1, 4, 6, fire ? PAL.red : PAL.ruinMid);
  p.rect(1, 2, 6, 4, fire ? PAL.red : PAL.ruinMid);
  p.rect(2, 2, 4, 4, fire ? PAL.copper : PAL.ruinLight);
  p.rect(3, 3, 2, 2, fire ? PAL.yellow : PAL.white);
  p.outline(PAL.outline);
  return p;
}

// ---------------------------------------------------------------------------

export interface Art {
  /** ブロックの絵。縦がブロックの番号、横が模様の番号 */
  blocks: HTMLCanvasElement;
  /** 背景の壁の絵。縦が壁の番号、横が模様の番号 */
  walls: HTMLCanvasElement;
  /** ひびの絵（横に段階順） */
  cracks: HTMLCanvasElement;
  /** 道具などブロック以外のアイテムの絵 */
  items: HTMLCanvasElement;
  /** プレイヤー。1段目が右向き、2段目が左向き */
  player: HTMLCanvasElement;
  /** 住人。住人の番号 × 2 段目が右向き、その次の段が左向き */
  residents: HTMLCanvasElement;
  /** 敵。敵の番号 × 2 段目が右向き、その次の段が左向き。横は 0〜1 が動きのコマ、2〜3 が白い点滅 */
  enemies: HTMLCanvasElement;
  /** ボス。1段目が右向き、2段目が左向き。横のコマは BOSS_FRAME_* */
  boss: HTMLCanvasElement;
  /** 弾（0 火の玉、1 石の弾） */
  shots: HTMLCanvasElement;
}

/** アイテムの絵の1枚絵で、落とし物の袋が入っている横の位置（アイテムの番号の後ろ） */
export const ITEM_ART_BAG = ITEMS.length;

export function buildArt(): Art {
  const blocks = makeCanvas(TILE_VARIANTS * T, BLOCKS.length * T);
  const bctx = blocks.getContext('2d')!;
  const furnitureArt = new Map<number, Pixels>();
  for (const def of BLOCKS) {
    if (def.furniture) {
      // 台の部分：台全体の絵から、そのマスの分を切り出す（模様の違いはない）
      const f = FURNITURE[def.furniture.id];
      let whole = furnitureArt.get(f.id);
      if (!whole) {
        whole = paintFurniture(f.art);
        furnitureArt.set(f.id, whole);
      }
      const part = new Pixels(T, T);
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) part.set(x, y, whole.get(def.furniture.dx * T + x, def.furniture.dy * T + y));
      for (let v = 0; v < TILE_VARIANTS; v++) blit(bctx, part, v * T, def.id * T);
      continue;
    }
    const painter = BLOCK_PAINTERS[def.art as Exclude<BlockArt, 'furniture'>];
    if (!painter) continue;
    for (let v = 0; v < TILE_VARIANTS; v++) {
      const p = new Pixels(T, T);
      painter(p, mulberry32(hashInt(ART_SEED, def.id, v)), def.colors);
      blit(bctx, p, v * T, def.id * T);
    }
  }

  const walls = makeCanvas(TILE_VARIANTS * T, WALLS.length * T);
  const wctx = walls.getContext('2d')!;
  for (const def of WALLS) {
    const painter = WALL_PAINTERS[def.art];
    if (!painter) continue;
    for (let v = 0; v < TILE_VARIANTS; v++) {
      const p = new Pixels(T, T);
      painter(p, mulberry32(hashInt(ART_SEED + 1, def.id, v)), def.colors);
      blit(wctx, p, v * T, def.id * T);
    }
  }

  const cracks = makeCanvas(CRACK_STAGES * T, T);
  const cctx = cracks.getContext('2d')!;
  for (let s = 0; s < CRACK_STAGES; s++) {
    const p = new Pixels(T, T);
    for (let k = 0; k <= s; k++) for (const [x0, y0, x1, y1] of CRACK_SEGMENTS[k]) line(p, x0, y0, x1, y1, PAL.outline);
    blit(cctx, p, s * T, 0);
  }

  // アイテムの絵：横にアイテムの番号順。最後に落とし物の袋
  const items = makeCanvas((ITEMS.length + 1) * T, T);
  const ictx = items.getContext('2d')!;
  for (const def of ITEMS) if (def.icon?.kind === 'art') blit(ictx, ITEM_PAINTERS[def.icon.art](), def.id * T, 0);
  blit(ictx, paintBag(), ITEM_ART_BAG * T, 0);

  const player = makeCanvas(POSES.length * PLAYER_SPRITE_W, PLAYER_SPRITE_H * 2);
  const pctx = player.getContext('2d')!;
  POSES.forEach((pose, i) => {
    const right = paintPlayer(pose);
    blit(pctx, right, i * PLAYER_SPRITE_W, 0);
    blit(pctx, right.flipped(), i * PLAYER_SPRITE_W, PLAYER_SPRITE_H);
  });

  const residents = makeCanvas(POSES.length * PLAYER_SPRITE_W, PLAYER_SPRITE_H * 2 * RESIDENTS.length);
  const rctx = residents.getContext('2d')!;
  for (const def of RESIDENTS) {
    POSES.forEach((pose, i) => {
      const right = paintPlayer(pose, def.shirt, def.hair);
      blit(rctx, right, i * PLAYER_SPRITE_W, def.id * 2 * PLAYER_SPRITE_H);
      blit(rctx, right.flipped(), i * PLAYER_SPRITE_W, (def.id * 2 + 1) * PLAYER_SPRITE_H);
    });
  }

  const enemies = makeCanvas(4 * ENEMY_CELL, ENEMY_PAINTERS.length * 2 * ENEMY_CELL);
  const ectx = enemies.getContext('2d')!;
  ENEMY_PAINTERS.forEach((paint, kind) => {
    for (let f = 0; f < 2; f++) {
      const right = paint(f);
      const white = right.whitened();
      blit(ectx, right, f * ENEMY_CELL, kind * 2 * ENEMY_CELL);
      blit(ectx, right.flipped(), f * ENEMY_CELL, (kind * 2 + 1) * ENEMY_CELL);
      blit(ectx, white, (f + 2) * ENEMY_CELL, kind * 2 * ENEMY_CELL);
      blit(ectx, white.flipped(), (f + 2) * ENEMY_CELL, (kind * 2 + 1) * ENEMY_CELL);
    }
  });

  const boss = makeCanvas(4 * BOSS_SPRITE_W, 2 * BOSS_SPRITE_H);
  const bsctx = boss.getContext('2d')!;
  [paintBoss(0), paintBoss(1), paintBoss(2), paintBoss(1).whitened()].forEach((img, i) => {
    blit(bsctx, img, i * BOSS_SPRITE_W, 0);
    blit(bsctx, img.flipped(), i * BOSS_SPRITE_W, BOSS_SPRITE_H);
  });

  const shots = makeCanvas(2 * SHOT_SIZE, SHOT_SIZE);
  const sctx = shots.getContext('2d')!;
  blit(sctx, paintShot(true), 0, 0);
  blit(sctx, paintShot(false), SHOT_SIZE, 0);

  return { blocks, walls, cracks, items, player, residents, enemies, boss, shots };
}

/** 遠くの山のシルエット（横につなげられる1枚絵） */
export function buildMountains(width: number, height: number): HTMLCanvasElement {
  const c = makeCanvas(width, height);
  const p = new Pixels(width, height);
  const r = mulberry32(ART_SEED + 7);
  // 周期的なノイズ（右端と左端がつながる）
  const layer = (points: number) => Array.from({ length: points }, () => r());
  const big = layer(6);
  const small = layer(24);
  const sample = (arr: number[], t: number) => {
    const f = t * arr.length;
    const i = Math.floor(f);
    const k = f - i;
    const s = k * k * (3 - 2 * k);
    const a = arr[i % arr.length];
    const b = arr[(i + 1) % arr.length];
    return a + (b - a) * s;
  };
  for (let x = 0; x < width; x++) {
    const t = x / width;
    const h = sample(big, t) * 0.75 + sample(small, t) * 0.25;
    const top = Math.round(height * 0.15 + (1 - h) * height * 0.7);
    for (let y = top; y < height; y++) p.set(x, y, PAL.mountain);
  }
  blit(c.getContext('2d')!, p, 0, 0);
  return c;
}
