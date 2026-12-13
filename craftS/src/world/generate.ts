// 地形生成。同じシード値なら必ず同じ世界になる。
import {
  BEDROCK_TOP,
  CAVE_MIN_DEPTH,
  CRYSTAL_LAYER_BOTTOM,
  GLOW_CRYSTAL_CHANCE,
  LAVA_LAYER_BOTTOM,
  LAVA_POOL_CHANCE,
  LAVA_POOL_MAX_DEPTH,
  MITHRIL_MAX_Y,
  MITHRIL_MIN_Y,
  MITHRIL_VEINS,
  SILVER_MAX_Y,
  SILVER_MIN_Y,
  SILVER_VEINS,
  TREASURE_CRYSTAL,
  TREASURE_LAVA,
  TREASURE_STONE,
  COPPER_MAX_Y,
  COPPER_MIN_DEPTH,
  COPPER_VEINS,
  IRON_MAX_Y,
  IRON_MIN_Y,
  IRON_VEINS,
  ORE_VEIN_MAX,
  ORE_VEIN_MIN,
  DIRT_LAYER_BOTTOM,
  LAYER_MIX_RANGE,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  STONE_LAYER_BOTTOM,
  SURFACE_AMPLITUDE,
  SURFACE_BASE,
  TREE_MAX_GAP,
  TREE_MAX_HEIGHT,
  TREE_MIN_GAP,
  TREE_MIN_HEIGHT,
  WALL_START_DEPTH,
  WORLD_HEIGHT as H,
  WORLD_WIDTH as W,
} from '../config';
import { blockDef } from './blocks';
import { furnitureDef } from './furniture';
import { Block, Furniture, Wall } from './ids';
import { type LootLayer, rollLoot } from './loot';
import { buildRuins } from './ruins';
import { fbm1, fbm2, hash01, hashInt, mulberry32, randInt, valueNoise1 } from './noise';

/** 生成した宝箱（左上の位置と中身） */
export interface GeneratedChest {
  x: number;
  y: number;
  items: { item: number; count: number }[];
}

export interface GeneratedWorld {
  seed: number;
  fg: Uint8Array;
  bg: Uint8Array;
  /** 列ごとの地表の高さ（生成した直後の一番上の土のマス） */
  surface: Int16Array;
  chests: GeneratedChest[];
}

export interface GenerateOptions {
  /** 銅・鉄の鉱石を置くか（1段階目の世界を作り直すときは false） */
  ores?: boolean;
  /**
   * どの段階の世界を作るか。2 は「石の層より下がただの石」の世界（古いセーブを直すときに使う）。
   * 3 は結晶の層・溶岩の層・宝箱がある世界（3〜4段階目）。5 は最深部に遺跡がある世界
   */
  stage?: 2 | 3 | 5;
}

// ノイズごとにシード値をずらすための値
const SALT = {
  surface: 0x1001,
  surfaceDetail: 0x1002,
  boundary: 0x1003,
  boundaryMix: 0x1004,
  dirtPocket: 0x1005,
  stonePocket: 0x1006,
  tunnel: 0x1007,
  blob: 0x1008,
  entrance: 0x1009,
  bedrock: 0x100a,
  trees: 0x100b,
  ores: 0x100c,
  crystalBoundary: 0x100d,
  crystalMix: 0x100e,
  hotBoundary: 0x100f,
  hotMix: 0x1010,
  deepBoundary: 0x1011,
  crystalBlob: 0x1012,
  deepOres: 0x1013,
  glow: 0x1014,
  lava: 0x1015,
  chests: 0x1016,
} as const;

function sub(seed: number, salt: number): number {
  return hashInt(seed, salt);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** x 列の地表の高さ（なだらかな起伏） */
export function surfaceHeight(seed: number, x: number): number {
  const n = fbm1(sub(seed, SALT.surface), x / 90, 4) * 1.5 + valueNoise1(sub(seed, SALT.surfaceDetail), x / 16) * 0.12;
  const h = Math.round(SURFACE_BASE + n * SURFACE_AMPLITUDE);
  return clamp(h, SURFACE_BASE - SURFACE_AMPLITUDE, SURFACE_BASE + SURFACE_AMPLITUDE);
}

export function computeSurface(seed: number): Int16Array {
  const s = new Int16Array(W);
  for (let x = 0; x < W; x++) s[x] = surfaceHeight(seed, x);
  return s;
}

/** 土の層と石の層の境目の高さ */
function boundaryHeight(seed: number, x: number): number {
  return DIRT_LAYER_BOTTOM + fbm1(sub(seed, SALT.boundary), x / 50, 3) * 10;
}

interface Seeds {
  boundaryMix: number;
  dirtPocket: number;
  stonePocket: number;
  tunnel: number;
  blob: number;
  crystalMix: number;
  hotMix: number;
  crystalBlob: number;
}

/** 洞窟を掘る前の、そのマスの素材が石かどうか（1〜2段階目の土と石の分け方） */
function isStoneAt(s: Seeds, x: number, y: number, surface: number, boundary: number): boolean {
  if (y < boundary - LAYER_MIX_RANGE) {
    // 土の層の中の石のかたまり
    return y > surface + 6 && fbm2(s.stonePocket, x / 8, y / 8, 2) > 0.42;
  }
  if (y < boundary + LAYER_MIX_RANGE) {
    // 境目：深くなるほど石が増え、ノイズで混ざり合う
    const t = (y - boundary) / LAYER_MIX_RANGE;
    return fbm2(s.boundaryMix, x / 7, y / 7, 2) * 0.9 + t > 0;
  }
  if (y < STONE_LAYER_BOTTOM) {
    // 石の層の中の土のかたまり
    return fbm2(s.dirtPocket, x / 9, y / 9, 2) <= 0.45;
  }
  return true;
}

/** 境目 top のまわりで、深くなるほど下の層の素材が増え、ノイズで混ざり合う */
function belowBoundary(noiseSeed: number, x: number, y: number, top: number): boolean {
  if (y < top - LAYER_MIX_RANGE) return false;
  if (y >= top + LAYER_MIX_RANGE) return true;
  const t = (y - top) / LAYER_MIX_RANGE;
  return fbm2(noiseSeed, x / 7, y / 7, 2) * 0.9 + t > 0;
}

/** 列ごとの、深い層の境目の高さ */
interface DeepTops {
  crystal: number;
  hot: number;
  /** 最深部（ここから下は熱岩で埋める） */
  deep: number;
}

function deepTops(seed: number, x: number): DeepTops {
  return {
    crystal: STONE_LAYER_BOTTOM + fbm1(sub(seed, SALT.crystalBoundary), x / 55, 3) * 8,
    hot: CRYSTAL_LAYER_BOTTOM + fbm1(sub(seed, SALT.hotBoundary), x / 55, 3) * 8,
    deep: LAVA_LAYER_BOTTOM + fbm1(sub(seed, SALT.deepBoundary), x / 40, 3) * 5,
  };
}

type Material = 'dirt' | 'stone' | 'crystal' | 'hot';

function materialAt(s: Seeds, x: number, y: number, surface: number, boundary: number, deep: DeepTops | null): Material {
  if (deep) {
    if (belowBoundary(s.hotMix, x, y, deep.hot)) return 'hot';
    if (belowBoundary(s.crystalMix, x, y, deep.crystal)) return 'crystal';
  }
  return isStoneAt(s, x, y, surface, boundary) ? 'stone' : 'dirt';
}

const MATERIAL_BLOCK: Record<Material, number> = { dirt: Block.Dirt, stone: Block.Stone, crystal: Block.CrystalRock, hot: Block.HotRock };
const MATERIAL_WALL: Record<Material, number> = { dirt: Wall.Dirt, stone: Wall.Stone, crystal: Wall.Crystal, hot: Wall.Hot };

/** 深さによる洞窟の増え方（0〜1）。石の層に入ると増える */
function caveFactor(y: number): number {
  const a = DIRT_LAYER_BOTTOM - 20;
  const b = DIRT_LAYER_BOTTOM + 20;
  if (y < a) return 0.2;
  if (y < b) return 0.2 + (0.8 * (y - a)) / (b - a);
  return 1;
}

function isCaveAt(s: Seeds, x: number, y: number, surface: number, entrance: boolean, mat: Material, deep: DeepTops | null): boolean {
  if (y >= BEDROCK_TOP - 4) return false;
  // 3段階目：最深部は熱岩で埋める（遺跡は5段階目）
  if (deep && y >= deep.deep) return false;
  const depth = y - surface;
  if (depth < 1) return false;
  const shallow = depth < CAVE_MIN_DEPTH;
  if (shallow && !entrance) return false;
  const f = caveFactor(y);
  // 細長いトンネル
  const tunnel = Math.abs(fbm2(s.tunnel, x / 36, y / 20, 3)) < 0.025 + 0.04 * f;
  if (tunnel) return true;
  if (shallow) return false;
  // 広い空洞
  if (fbm2(s.blob, x / 22, y / 13, 3) > 0.5 - 0.17 * f) return true;
  // 結晶の層は、さらに大きな空洞がある
  return mat === 'crystal' && fbm2(s.crystalBlob, x / 40, y / 22, 3) > 0.22;
}

function isBedrockAt(seed: number, x: number, y: number): boolean {
  if (y >= BEDROCK_TOP) return true;
  // 岩盤の上の端をでこぼこにする
  if (y >= BEDROCK_TOP - 3) return hash01(sub(seed, SALT.bedrock), x, y) < (y - (BEDROCK_TOP - 4)) / 4;
  return false;
}

export function generateWorld(seed: number, options: GenerateOptions = {}): GeneratedWorld {
  const ores = options.ores ?? true;
  const stage = options.stage ?? 5;
  seed >>>= 0;
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  const surface = computeSurface(seed);
  const s: Seeds = {
    boundaryMix: sub(seed, SALT.boundaryMix),
    dirtPocket: sub(seed, SALT.dirtPocket),
    stonePocket: sub(seed, SALT.stonePocket),
    tunnel: sub(seed, SALT.tunnel),
    blob: sub(seed, SALT.blob),
    crystalMix: sub(seed, SALT.crystalMix),
    hotMix: sub(seed, SALT.hotMix),
    crystalBlob: sub(seed, SALT.crystalBlob),
  };
  const entranceSeed = sub(seed, SALT.entrance);

  for (let x = 0; x < W; x++) {
    const top = surface[x];
    const boundary = boundaryHeight(seed, x);
    const deep = stage >= 3 ? deepTops(seed, x) : null;
    const entrance = valueNoise1(entranceSeed, x / 40) > 0.55;
    for (let y = top; y < H; y++) {
      const i = y * W + x;
      if (isBedrockAt(seed, x, y)) {
        fg[i] = Block.Bedrock;
        bg[i] = Wall.Stone;
        continue;
      }
      const mat = materialAt(s, x, y, top, boundary, deep);
      bg[i] = y >= top + WALL_START_DEPTH ? MATERIAL_WALL[mat] : Wall.None;
      fg[i] = isCaveAt(s, x, y, top, entrance, mat, deep) ? Block.Air : MATERIAL_BLOCK[mat];
    }
    // 一番上の土を草つきにする
    for (let y = 0; y < H; y++) {
      const i = y * W + x;
      if (fg[i] === Block.Air) continue;
      if (fg[i] === Block.Dirt) fg[i] = Block.Grass;
      break;
    }
  }

  plantTrees(seed, fg, surface);
  if (ores) placeOres(seed, fg);
  let chests: GeneratedChest[] = [];
  if (stage >= 3) {
    placeDeepOres(seed, fg);
    placeGlowCrystals(seed, fg);
    fillLavaPools(seed, fg, bg);
    chests = placeTreasureChests(seed, fg);
  }
  if (stage >= 5) buildRuins(seed, fg, bg);
  return { seed, fg, bg, surface, chests };
}

/**
 * 鉱石の塊を置く。土と石のマスだけを置き換える（洞窟の空気・木・草には置かない）。
 * 位置はシード値だけで決まるので、1段階目の古い世界にも後から同じ位置に足せる。
 */
export function placeOres(seed: number, fg: Uint8Array): void {
  seed >>>= 0;
  const surface = computeSurface(seed);
  const rand = mulberry32(sub(seed, SALT.ores));
  walkVeins(rand, fg, [
    { block: Block.CopperOre, count: COPPER_VEINS, minY: (x) => surface[x] + COPPER_MIN_DEPTH, maxY: COPPER_MAX_Y, host: [Block.Dirt, Block.Stone] },
    { block: Block.IronOre, count: IRON_VEINS, minY: () => IRON_MIN_Y, maxY: IRON_MAX_Y, host: [Block.Dirt, Block.Stone] },
  ]);
}

interface Vein {
  block: number;
  count: number;
  minY: (x: number) => number;
  maxY: number;
  /** 置き換えてよいブロック */
  host: number[];
}

/** 塊ごとに、ランダムに上下左右へ1マスずつ進みながら鉱石にする */
function walkVeins(rand: () => number, fg: Uint8Array, veins: Vein[]): void {
  for (const v of veins) {
    for (let n = 0; n < v.count; n++) {
      let x = randInt(rand, W);
      const lo = v.minY(x);
      let y = lo + randInt(rand, Math.max(1, v.maxY - lo));
      const size = ORE_VEIN_MIN + randInt(rand, ORE_VEIN_MAX - ORE_VEIN_MIN + 1);
      for (let k = 0; k < size; k++) {
        if (x >= 0 && x < W && y >= 0 && y < H) {
          const i = y * W + x;
          if (v.host.includes(fg[i])) fg[i] = v.block;
        }
        // 上下左右のどれかへ1マス進む
        const d = randInt(rand, 4);
        if (d === 0) x++;
        else if (d === 1) x--;
        else if (d === 2) y++;
        else y--;
      }
    }
  }
}

/** 銀鉱石（結晶岩の中）とミスリル鉱石（熱岩の中） */
function placeDeepOres(seed: number, fg: Uint8Array): void {
  const rand = mulberry32(sub(seed, SALT.deepOres));
  walkVeins(rand, fg, [
    { block: Block.SilverOre, count: SILVER_VEINS, minY: () => SILVER_MIN_Y, maxY: SILVER_MAX_Y, host: [Block.CrystalRock] },
    { block: Block.MithrilOre, count: MITHRIL_VEINS, minY: () => MITHRIL_MIN_Y, maxY: MITHRIL_MAX_Y, host: [Block.HotRock] },
  ]);
}

function isOpen(fg: Uint8Array, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < W && y < H && fg[y * W + x] === Block.Air;
}

/** 結晶の層の洞窟の壁に、光る結晶の小さな塊を作る */
function placeGlowCrystals(seed: number, fg: Uint8Array): void {
  const gs = sub(seed, SALT.glow);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (fg[y * W + x] !== Block.CrystalRock) continue;
      if (!dirs.some(([dx, dy]) => isOpen(fg, x + dx, y + dy))) continue;
      if (hash01(gs, x, y) >= GLOW_CRYSTAL_CHANCE) continue;
      fg[y * W + x] = Block.GlowCrystal;
      // となりの結晶岩も、半分くらいの割合で光る結晶にする
      for (const [dx, dy] of dirs) {
        const j = (y + dy) * W + x + dx;
        if (fg[j] === Block.CrystalRock && hash01(gs + 1, x + dx, y + dy) < 0.5) fg[j] = Block.GlowCrystal;
      }
    }
  }
}

/**
 * 溶岩の層の洞窟の底に溶岩をためる。下の段から順に、左右を壁にはさまれ、
 * 真下がすべて通れないブロックか溶岩の空気の横並びを溶岩で埋める（深さは LAVA_POOL_MAX_DEPTH まで）
 */
function fillLavaPools(seed: number, fg: Uint8Array, bg: Uint8Array): void {
  const ls = sub(seed, SALT.lava);
  const solid = (id: number) => blockDef(id).solid;
  for (let y = BEDROCK_TOP - 1; y > CRYSTAL_LAYER_BOTTOM - LAYER_MIX_RANGE * 2; y--) {
    let x = 0;
    while (x < W) {
      if (fg[y * W + x] !== Block.Air) {
        x++;
        continue;
      }
      const start = x;
      while (x < W && fg[y * W + x] === Block.Air) x++;
      const end = x; // 右の端の次
      if (start === 0 || end >= W) continue;
      if (!solid(fg[y * W + start - 1]) || !solid(fg[y * W + end])) continue;
      let supported = true;
      let inHotLayer = true;
      let lavaBelow = 0;
      for (let i = start; i < end; i++) {
        const below = fg[(y + 1) * W + i];
        if (!solid(below) && below !== Block.Lava) supported = false;
        if (bg[y * W + i] !== Wall.Hot) inHotLayer = false;
        let d = 0;
        while (d < LAVA_POOL_MAX_DEPTH && fg[(y + 1 + d) * W + i] === Block.Lava) d++;
        lavaBelow = Math.max(lavaBelow, d);
      }
      if (!supported || !inHotLayer || lavaBelow >= LAVA_POOL_MAX_DEPTH) continue;
      // 底の段は、たまるかどうかを場所ごとに決める。上の段は下に溶岩があれば続けてためる
      if (lavaBelow === 0 && hash01(ls, start, y) >= LAVA_POOL_CHANCE) continue;
      for (let i = start; i < end; i++) fg[y * W + i] = Block.Lava;
    }
  }
}

const TREASURE_LAYERS: { layer: LootLayer; count: number; minY: number; maxY: number }[] = [
  { layer: 'stone', count: TREASURE_STONE, minY: DIRT_LAYER_BOTTOM + 15, maxY: STONE_LAYER_BOTTOM - 8 },
  { layer: 'crystal', count: TREASURE_CRYSTAL, minY: STONE_LAYER_BOTTOM + 8, maxY: CRYSTAL_LAYER_BOTTOM - 8 },
  { layer: 'lava', count: TREASURE_LAVA, minY: CRYSTAL_LAYER_BOTTOM + 8, maxY: LAVA_LAYER_BOTTOM - 4 },
];
const TREASURE_MIN_GAP = 24;

/** 宝箱を置ける場所か：箱の4マスが空気で、下の2マスが通れないブロック（左上が (x, y)） */
export function canPlaceChestAt(fg: Uint8Array, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x + 1 >= W || y + 2 >= H) return false;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (fg[(y + dy) * W + x + dx] !== Block.Air) return false;
  return blockDef(fg[(y + 2) * W + x]).solid && blockDef(fg[(y + 2) * W + x + 1]).solid;
}

/** 左上を (x, y) にして台の部分のブロックを置く */
export function stampFurniture(fg: Uint8Array, fid: number, x: number, y: number): void {
  const f = furnitureDef(fid)!;
  for (let dy = 0; dy < f.h; dy++) for (let dx = 0; dx < f.w; dx++) fg[(y + dy) * W + x + dx] = f.baseBlock + dy * f.w + dx;
}

/** 石・結晶・溶岩の層の洞窟の床に宝箱を置き、中身を宝の表から選ぶ */
function placeTreasureChests(seed: number, fg: Uint8Array): GeneratedChest[] {
  const rand = mulberry32(sub(seed, SALT.chests));
  const chests: GeneratedChest[] = [];
  for (const t of TREASURE_LAYERS) {
    let placed = 0;
    for (let attempt = 0; attempt < t.count * 60 && placed < t.count; attempt++) {
      const x = 2 + randInt(rand, W - 5);
      let y = t.minY + randInt(rand, t.maxY - t.minY);
      // 下へたどって、洞窟の床を探す
      let found = -1;
      for (let k = 0; k < 30 && y + 2 < BEDROCK_TOP; k++, y++) {
        if (canPlaceChestAt(fg, x, y)) {
          found = y;
          break;
        }
      }
      if (found < 0 || found > t.maxY) continue;
      if (chests.some((c) => Math.abs(c.x - x) < TREASURE_MIN_GAP && Math.abs(c.y - found) < TREASURE_MIN_GAP)) continue;
      stampFurniture(fg, Furniture.TreasureChest, x, found);
      chests.push({ x, y: found, items: rollLoot(t.layer, rand) });
      placed++;
    }
  }
  return chests;
}

function plantTrees(seed: number, fg: Uint8Array, surface: Int16Array): void {
  const rand = mulberry32(sub(seed, SALT.trees));
  let x = 2 + randInt(rand, TREE_MAX_GAP);
  while (x < W - 3) {
    const top = surface[x];
    const flat = Math.abs(surface[x - 1] - top) <= 1 && Math.abs(surface[x + 1] - top) <= 1;
    const height = TREE_MIN_HEIGHT + randInt(rand, TREE_MAX_HEIGHT - TREE_MIN_HEIGHT + 1);
    const radius = height >= 7 ? 3 : 2;
    if (flat && fg[top * W + x] === Block.Grass && top - height - radius - 1 > 0) {
      for (const t of treeShape(x, top, height, rand)) {
        const i = t.y * W + t.x;
        if (t.id === Block.Trunk || fg[i] === Block.Air) fg[i] = t.id;
      }
    }
    x += TREE_MIN_GAP + randInt(rand, TREE_MAX_GAP - TREE_MIN_GAP + 1);
  }
}

/**
 * 木の形（幹と葉のマス）。top は根もとの地面のマスの高さ。
 * 地形生成と、苗が育ったときの両方で使う。葉は空気のマスにだけ置くこと
 */
export function treeShape(x: number, top: number, height: number, rand: () => number): { x: number; y: number; id: number }[] {
  const out: { x: number; y: number; id: number }[] = [];
  const radius = height >= 7 ? 3 : 2;
  for (let y = top - 1; y >= top - height; y--) out.push({ x, y, id: Block.Trunk });
  const cy = top - height;
  for (let dy = -radius - 1; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const d = dx * dx + dy * 1.3 * (dy * 1.3);
      if (d > radius * radius + 0.8 - rand() * 1.6) continue;
      const tx = x + dx;
      const ty = cy + dy;
      if (tx < 0 || tx >= W || ty < 0) continue;
      out.push({ x: tx, y: ty, id: Block.Leaves });
    }
  }
  return out;
}

/** x 列で立てる位置（プレイヤーの左上の座標）。通れないブロックの上に立たせる */
export function findSpawn(fg: Uint8Array, column: number): { x: number; y: number } {
  let top = H - 1;
  for (let y = 0; y < H; y++) {
    if (blockDef(fg[y * W + column]).solid) {
      top = y;
      break;
    }
  }
  return { x: column + 0.5 - PLAYER_WIDTH / 2, y: top - PLAYER_HEIGHT };
}
