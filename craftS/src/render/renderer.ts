// 世界の描画
// 拡大率は整数倍にし、ドットがにじまないようにする（imageSmoothingEnabled = false）。
// チャンクごとに描画結果を画面外のキャンバスに覚えておき、マスが変わったチャンクだけ描き直す。
import {
  BOSS_HEALTH,
  CAMERA_FOLLOW,
  CHUNK_SIZE,
  CRACK_STAGES,
  DARKNESS_DOTS,
  MAX_CACHED_CHUNKS,
  MAX_HEALTH,
  MAX_LIGHT,
  MAX_TILES_SHORT_SIDE,
  MIN_TILES_SHORT_SIDE,
  MOUNTAIN_PARALLAX,
  PLAYER_LIGHT,
  PLAYER_LIGHT_RADIUS,
  SWORD_SHOW_TIME,
  SURFACE_BASE,
  TARGET_TILES_SHORT_SIDE,
  TILE_SIZE as T,
  WALK_FRAME_DISTANCE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../config';
import type { Game } from '../game';
import { PAL } from '../palette';
import { blockDef } from '../world/blocks';
import { Block, Wall } from '../world/ids';
import { itemDef } from '../world/items';
import { BOSS_NAME } from '../world/enemies';
import { residentDef } from '../world/residents';
import { hashInt } from '../world/noise';
import type { World } from '../world/world';
import {
  type Art,
  BOSS_FRAME_FLASH,
  BOSS_FRAME_SLEEP,
  BOSS_SPRITE_H,
  BOSS_SPRITE_W,
  ENEMY_CELL,
  ITEM_ART_BAG,
  SHOT_SIZE,
  PLAYER_FRAME_IDLE,
  PLAYER_FRAME_JUMP,
  PLAYER_FRAME_WALK,
  PLAYER_SPRITE_H,
  PLAYER_SPRITE_W,
  TILE_VARIANTS,
  buildArt,
  buildMountains,
} from './tileArt';
import { type IconSource, type RecipeView, type UiLayout, computeLayout, drawUi, frameRect } from './ui';
import type { CheatRow } from '../cheat';

const CHUNK_PX = CHUNK_SIZE * T;

/** チートの一覧の1行の見た目。入れ切りする機能は、入れていると明るく出す */
function cheatRowView(game: Game, row: CheatRow): RecipeView {
  if (row.kind === 'toggle') {
    const on = game.cheat(row.def.id);
    return { result: row.def.icon, name: `${row.def.name}：${on ? '入' : '切'}`, craftable: true, highlight: on, ingredients: [] };
  }
  if (row.kind === 'action') return { result: row.def.icon, name: row.def.name, craftable: true, ingredients: [] };
  const name = itemDef(row.item)?.name ?? '';
  return { result: row.item, name: row.count > 1 ? `${name} ×${row.count}` : name, craftable: true, ingredients: [] };
}
const BOSS_MAX = BOSS_HEALTH;
const MOUNTAIN_W = 640;
const MOUNTAIN_H = 160;

interface ChunkEntry {
  canvas: HTMLCanvasElement;
  dirty: boolean;
  lastUsed: number;
}

/** 4×4 のベイヤー配列（点を置く順番） */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** 明るさ 0〜MAX_LIGHT の暗さの模様を作る。明るさ l の模様は 16 点中 DARKNESS_DOTS[l] 点を塗る */
function buildShades(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = (MAX_LIGHT + 1) * T;
  c.height = T;
  const g = c.getContext('2d')!;
  g.fillStyle = PAL.outline;
  for (let l = 0; l <= MAX_LIGHT; l++) {
    const dots = DARKNESS_DOTS[l];
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        if (BAYER4[(y % 4) * 4 + (x % 4)] < dots) g.fillRect(l * T + x, y, 1, 1);
      }
    }
  }
  return c;
}

/** 画面の短い辺に入るマス数が 18〜22 になる整数の拡大率を選ぶ */
export function pickScale(shortSidePx: number): number {
  let best = 1;
  let bestErr = Infinity;
  for (let s = 1; s <= 16; s++) {
    const tiles = shortSidePx / (T * s);
    const inRange = tiles >= MIN_TILES_SHORT_SIDE && tiles <= MAX_TILES_SHORT_SIDE;
    const err = Math.abs(tiles - TARGET_TILES_SHORT_SIDE) + (inRange ? 0 : 1000);
    if (err < bestErr) {
      bestErr = err;
      best = s;
    }
  }
  return best;
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  width = 0;
  height = 0;
  dpr = 1;
  scale = 3;
  layout!: UiLayout;
  /** カメラの左上（ドット） */
  camX = 0;
  camY = 0;
  private camDevX = 0;
  private camDevY = 0;
  private cameraReady = false;
  private readonly art: Art = buildArt();
  private readonly mountains = buildMountains(MOUNTAIN_W, MOUNTAIN_H);
  private readonly chunks = new Map<number, ChunkEntry>();
  /** 明るさごとの点の模様（横に MAX_LIGHT+1 枚並べる） */
  private readonly shades = buildShades();
  private frameNo = 0;
  private touch = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private world: World,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  get cachedChunks(): number {
    return this.chunks.size;
  }

  resize(touch: boolean): void {
    this.dpr = window.devicePixelRatio || 1;
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    this.width = Math.round(cssW * this.dpr);
    this.height = Math.round(cssH * this.dpr);
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.scale = pickScale(Math.min(this.width, this.height));
    this.touch = touch;
    this.layout = computeLayout(this.width, this.height, this.scale, this.dpr, touch, { open: false, recipeCount: 0, chestSlots: 0 });
    this.ctx.imageSmoothingEnabled = false;
    this.clampCamera();
  }

  /** 画面の座標 → マスの座標 */
  screenToTile(x: number, y: number): { tx: number; ty: number } {
    return {
      tx: Math.floor((x + this.camDevX) / this.scale / T),
      ty: Math.floor((y + this.camDevY) / this.scale / T),
    };
  }

  private get viewW(): number {
    return this.width / this.scale;
  }

  private get viewH(): number {
    return this.height / this.scale;
  }

  private clampCamera(): void {
    this.camX = Math.max(0, Math.min(this.camX, WORLD_WIDTH * T - this.viewW));
    this.camY = Math.max(0, Math.min(this.camY, WORLD_HEIGHT * T - this.viewH));
    this.camDevX = Math.round(this.camX * this.scale);
    this.camDevY = Math.round(this.camY * this.scale);
  }

  private updateCamera(focusX: number, focusY: number, dt: number): void {
    const tx = focusX - this.viewW / 2;
    const ty = focusY - this.viewH / 2;
    if (!this.cameraReady) {
      this.camX = tx;
      this.camY = ty;
      this.cameraReady = true;
    } else {
      const k = 1 - Math.exp(-CAMERA_FOLLOW * dt);
      this.camX += (tx - this.camX) * k;
      this.camY += (ty - this.camY) * k;
    }
    this.clampCamera();
  }

  /** アイテムの絵の場所 */
  icon = (item: number): IconSource | null => {
    const def = itemDef(item);
    if (!def?.icon) return null;
    if (def.icon.kind === 'art') return { image: this.art.items, sx: def.id * T, sy: 0 };
    if (def.icon.kind === 'wall') return { image: this.art.walls, sx: 0, sy: def.icon.wall * T };
    return { image: this.art.blocks, sx: 0, sy: def.icon.block * T };
  };

  private get bagIcon(): IconSource {
    return { image: this.art.items, sx: ITEM_ART_BAG * T, sy: 0 };
  }

  render(game: Game, alpha: number, dt: number, debugLines: string[] | null, buttons: { left: boolean; right: boolean; jump: boolean }, pointer: { x: number; y: number } | null): void {
    this.frameNo++;
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const s = this.scale;
    const p = game.player;
    const px = (p.prevX + (p.x - p.prevX) * alpha) * T;
    const py = (p.prevY + (p.y - p.prevY) * alpha) * T;
    if (game.cameraSnap) {
      this.cameraReady = false;
      game.cameraSnap = false;
    }
    this.updateCamera(px + (p.w * T) / 2, py + (p.h * T) / 2, dt);

    // 空と遠くの山
    ctx.fillStyle = PAL.sky;
    ctx.fillRect(0, 0, this.width, this.height);
    this.drawMountains();

    // 地形
    for (const idx of this.world.dirtyChunks) {
      const e = this.chunks.get(idx);
      if (e) e.dirty = true;
    }
    this.world.dirtyChunks.clear();
    const cx0 = Math.max(0, Math.floor(this.camX / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor(this.camY / CHUNK_PX));
    const cx1 = Math.min(this.world.chunksX - 1, Math.floor((this.camX + this.viewW) / CHUNK_PX));
    const cy1 = Math.min(this.world.chunksY - 1, Math.floor((this.camY + this.viewH) / CHUNK_PX));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = this.chunk(cx, cy);
        ctx.drawImage(c, cx * CHUNK_PX * s - this.camDevX, cy * CHUNK_PX * s - this.camDevY, CHUNK_PX * s, CHUNK_PX * s);
      }
    }
    this.evictChunks();

    // 掘っている途中のひび
    const m = game.mining;
    if (m.progress > 0 && m.hardness > 0) {
      const stage = Math.min(CRACK_STAGES - 1, Math.floor((m.progress / m.hardness) * CRACK_STAGES));
      ctx.drawImage(this.art.cracks, stage * T, 0, T, T, m.tx * T * s - this.camDevX, m.ty * T * s - this.camDevY, T * s, T * s);
    }

    // 落とし物の袋（16×16 の絵を袋の下の端にそろえる）
    for (const b of game.bags) {
      const bx = Math.round((b.x + b.w / 2) * T * s - 8 * s) - this.camDevX;
      const by = Math.round((b.y + b.h) * T * s - 15 * s) - this.camDevY;
      ctx.drawImage(this.art.items, ITEM_ART_BAG * T, 0, T, T, bx, by, T * s, T * s);
    }

    // 住人（暗さの下に描く。家の中は明るいので見える）
    for (const r of game.residents) {
      const rx = (r.prevX + (r.x - r.prevX) * alpha) * T;
      const ry = (r.prevY + (r.y - r.prevY) * alpha) * T;
      const frame = Math.abs(r.vx) > 0.1 ? PLAYER_FRAME_WALK + (Math.floor(r.walkDistance / WALK_FRAME_DISTANCE) % 4) : PLAYER_FRAME_IDLE;
      const row = r.kind * 2 + (r.facing > 0 ? 0 : 1);
      ctx.drawImage(
        this.art.residents,
        frame * PLAYER_SPRITE_W,
        row * PLAYER_SPRITE_H,
        PLAYER_SPRITE_W,
        PLAYER_SPRITE_H,
        Math.round((rx - (PLAYER_SPRITE_W - r.w * T) / 2) * s) - this.camDevX,
        Math.round(ry * s) - this.camDevY,
        PLAYER_SPRITE_W * s,
        PLAYER_SPRITE_H * s,
      );
    }

    // 暗さ（明るさに応じて、パレットの一番暗い色の点を重ねる）。
    // 破片とプレイヤーは暗さの上に描き、暗い所でも自分の姿が見えるようにする
    this.drawDarkness(px + (p.w * T) / 2, py + (p.h * T) / 2);

    // 敵・ボス・弾（暗い所に出るので、暗さの上に描いて見えるようにする）
    this.drawFoes(game, alpha);

    // 破片
    for (const q of game.particles.list) {
      ctx.fillStyle = q.color;
      ctx.fillRect(Math.round(q.x * s) - this.camDevX, Math.round(q.y * s) - this.camDevY, 2 * s, 2 * s);
    }

    // プレイヤー（傷を受けた直後は点滅する）
    const blinkHidden = game.hurtFlash > 0 && Math.floor(game.hurtFlash * 12) % 2 === 0;
    if (!blinkHidden) {
      let frame = PLAYER_FRAME_IDLE;
      if (!p.onGround) frame = PLAYER_FRAME_JUMP;
      else if (Math.abs(p.vx) > 0.5) frame = PLAYER_FRAME_WALK + (Math.floor(p.walkDistance / WALK_FRAME_DISTANCE) % 4);
      const row = p.facing > 0 ? 0 : 1;
      const sx = Math.round((px - (PLAYER_SPRITE_W - p.w * T) / 2) * s) - this.camDevX;
      const sy = Math.round(py * s) - this.camDevY;
      ctx.drawImage(
        this.art.player,
        frame * PLAYER_SPRITE_W,
        row * PLAYER_SPRITE_H,
        PLAYER_SPRITE_W,
        PLAYER_SPRITE_H,
        sx,
        sy,
        PLAYER_SPRITE_W * s,
        PLAYER_SPRITE_H * s,
      );
    }

    // 振っている剣
    if (game.swing && !blinkHidden) this.drawSwing(game, px, py);

    // 狙っているマスの枠（台なら台の大きさ）
    const aim = game.aim;
    if (aim) {
      // 明るい場所でも暗い場所でも見えるよう、暗い枠の内側に色の枠を重ねる
      const t = Math.max(1, Math.round(s / 2));
      const r = {
        x: aim.x * T * s - this.camDevX,
        y: aim.y * T * s - this.camDevY,
        w: aim.w * T * s,
        h: aim.h * T * s,
      };
      frameRect(ctx, { x: r.x - t, y: r.y - t, w: r.w + t * 2, h: r.h + t * 2 }, t, PAL.outline);
      frameRect(ctx, r, t, aim.ok ? PAL.white : PAL.red);
      frameRect(ctx, { x: r.x + t, y: r.y + t, w: r.w - t * 2, h: r.h - t * 2 }, t, PAL.outline);
    }

    // 画面の部品（持ち物の画面の開け閉めや一覧の数に合わせて毎回並べ直す）
    const hint = game.tutorialText(this.touch);
    this.layout = computeLayout(this.width, this.height, this.scale, this.dpr, this.touch, {
      open: game.panelOpen,
      recipeCount: game.listLength,
      chestSlots: game.openChest?.slots.length ?? 0,
      hint: hint !== null,
      cheat: game.cheats !== null,
    });
    const inv = game.inventory;
    drawUi(
      ctx,
      this.layout,
      {
        slots: inv.slots,
        selected: inv.selected,
        held: inv.held,
        pointer,
        depthText: game.depthText(),
        health: game.health,
        maxHealth: MAX_HEALTH,
        buttons,
        // チートモードを開いている間は、深さの下に「チート：無敵」などを出す
        debugLines: game.cheats ? [game.cheats.label(), ...(debugLines ?? [])] : debugLines,
        recipes:
          game.listMode === 'cheat'
            ? game.cheatRows.map((row) => cheatRowView(game, row))
            : game.recipes.map((rec) => ({
                result: rec.result,
                name: (itemDef(rec.result)?.name ?? '') + (rec.count > 1 ? ` ×${rec.count}` : ''),
                craftable: inv.hasAll(rec.ingredients),
                ingredients: rec.ingredients.map((g) => ({ item: g.item, need: g.count, have: inv.count(g.item) })),
              })),
        recipePage: game.recipePage,
        chest: game.openChest ? { name: game.openChest.def.name, slots: game.openChest.slots } : null,
        title: game.talking ? `${residentDef(game.talking.kind)?.name ?? ''}「${game.greetingOf(game.talking.kind)}」` : null,
        listReadOnly: game.listMode === 'teach',
        message: game.message?.text ?? null,
        emptyText: game.listMode === 'craft' ? '作れる物がない' : '',
        armor: inv.armor,
        hint,
        cheatListOpen: game.listMode === 'cheat',
        boss: game.boss?.awake ? { name: BOSS_NAME, health: Math.max(0, game.boss.health), maxHealth: BOSS_MAX } : null,
        icon: this.icon,
        bagIcon: this.bagIcon,
      },
      this.dpr,
    );
  }

  /** 敵（絵は当たりの箱の下の真ん中に合わせる）・ボス・弾を描く */
  private drawFoes(game: Game, alpha: number): void {
    const ctx = this.ctx;
    const s = this.scale;
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    for (const e of game.enemies) {
      const ex = lerp(e.prevX, e.x) * T;
      const ey = lerp(e.prevY, e.y) * T;
      const frame = Math.floor(e.anim * 4) % 2 + (e.flash > 0 ? 2 : 0);
      const row = e.def.id * 2 + (e.facing > 0 ? 0 : 1);
      const dx = Math.round((ex + (e.w * T) / 2 - ENEMY_CELL / 2) * s) - this.camDevX;
      const dy = Math.round((ey + e.h * T - ENEMY_CELL) * s) - this.camDevY;
      ctx.drawImage(this.art.enemies, frame * ENEMY_CELL, row * ENEMY_CELL, ENEMY_CELL, ENEMY_CELL, dx, dy, ENEMY_CELL * s, ENEMY_CELL * s);
    }
    const b = game.boss;
    if (b) {
      const bx = lerp(b.prevX, b.x) * T;
      const by = lerp(b.prevY, b.y) * T;
      const frame = !b.awake ? BOSS_FRAME_SLEEP : b.flash > 0 ? BOSS_FRAME_FLASH : 1 + (Math.floor(b.anim * 3) % 2);
      const row = b.facing > 0 ? 0 : 1;
      // 突進の「ため」の間は、1ドットずつ左右にふるわせる
      const shake = b.state === 'windup' ? (Math.floor(b.anim * 30) % 2 === 0 ? -1 : 1) : 0;
      const dx = Math.round((bx + (b.w * T) / 2 - BOSS_SPRITE_W / 2 + shake) * s) - this.camDevX;
      const dy = Math.round((by + b.h * T - BOSS_SPRITE_H) * s) - this.camDevY;
      ctx.drawImage(this.art.boss, frame * BOSS_SPRITE_W, row * BOSS_SPRITE_H, BOSS_SPRITE_W, BOSS_SPRITE_H, dx, dy, BOSS_SPRITE_W * s, BOSS_SPRITE_H * s);
    }
    // 石の弾を構えている間は、頭の上に石を浮かべる（撃つ合図）。撃つ直前は点滅させる
    if (b && b.nextShotIn !== null && (b.nextShotIn > 0.15 || Math.floor(b.nextShotIn * 30) % 2 === 0)) {
      const m = b.muzzle;
      const dx = Math.round((m.x * T - SHOT_SIZE / 2) * s) - this.camDevX;
      const dy = Math.round((m.y * T - SHOT_SIZE / 2) * s) - this.camDevY;
      ctx.drawImage(this.art.shots, SHOT_SIZE, 0, SHOT_SIZE, SHOT_SIZE, dx, dy, SHOT_SIZE * s, SHOT_SIZE * s);
    }
    for (const sh of game.shots) {
      const dx = Math.round((sh.x * T - SHOT_SIZE / 2) * s) - this.camDevX;
      const dy = Math.round((sh.y * T - SHOT_SIZE / 2) * s) - this.camDevY;
      ctx.drawImage(this.art.shots, sh.art === 'fire' ? 0 : SHOT_SIZE, 0, SHOT_SIZE, SHOT_SIZE, dx, dy, SHOT_SIZE * s, SHOT_SIZE * s);
    }
  }

  /**
   * 振っている剣：前半は切っ先を上に、後半は90度回して前へ振り下ろした形に描く。
   * 回すのは90度ずつなので、ドットの並びはくずれない
   */
  private drawSwing(game: Game, px: number, py: number): void {
    const sw = game.swing!;
    const icon = this.icon(sw.item);
    if (!icon) return;
    const ctx = this.ctx;
    const s = this.scale;
    const p = game.player;
    const handX = Math.round((px + (p.w * T) / 2 + sw.facing * 3) * s) - this.camDevX;
    const handY = Math.round((py + (p.h * T) / 2 + 1) * s) - this.camDevY;
    const late = sw.time < SWORD_SHOW_TIME / 2;
    ctx.save();
    ctx.translate(handX, handY);
    ctx.scale(sw.facing, 1);
    if (late) ctx.rotate(Math.PI / 2);
    // 絵の柄（左下）を手の位置に合わせる
    ctx.drawImage(icon.image, icon.sx, icon.sy, T, T, -2 * s, -14 * s, T * s, T * s);
    ctx.restore();
  }

  /** クラフトの一覧に一度に出せる行数 */
  get recipeRows(): number {
    return this.layout.recipeRows.length;
  }

  /**
   * 見えているマスに、明るさに応じた点の模様を重ねる。半透明やぼかしは使わない。
   * focusX, focusY はプレイヤーの中心（ドット）。そのまわりは明かりがなくてもうっすら見える。
   */
  private drawDarkness(focusX: number, focusY: number): void {
    const ctx = this.ctx;
    const s = this.scale;
    const tx0 = Math.max(0, Math.floor(this.camX / T));
    const ty0 = Math.max(0, Math.floor(this.camY / T));
    const tx1 = Math.min(WORLD_WIDTH - 1, Math.floor((this.camX + this.viewW) / T));
    const ty1 = Math.min(WORLD_HEIGHT - 1, Math.floor((this.camY + this.viewH) / T));
    const fx = focusX / T;
    const fy = focusY / T;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        let l = this.world.lightAt(tx, ty);
        if (l >= MAX_LIGHT) continue;
        const d = Math.hypot(tx + 0.5 - fx, ty + 0.5 - fy);
        const pl = d <= PLAYER_LIGHT_RADIUS ? PLAYER_LIGHT : PLAYER_LIGHT - Math.ceil(d - PLAYER_LIGHT_RADIUS);
        if (pl > l) l = pl;
        if (DARKNESS_DOTS[l] === 0) continue;
        ctx.drawImage(this.shades, l * T, 0, T, T, tx * T * s - this.camDevX, ty * T * s - this.camDevY, T * s, T * s);
      }
    }
  }

  private drawMountains(): void {
    const s = this.scale;
    const w = MOUNTAIN_W * s;
    // 山のふもとを、だいたいの地表の高さに合わせる
    const bottom = Math.round((SURFACE_BASE * T - this.camY) * s);
    const top = bottom - MOUNTAIN_H * s;
    if (top > this.height) return;
    let x = -(Math.round(this.camX * MOUNTAIN_PARALLAX * s) % w);
    for (; x < this.width; x += w) this.ctx.drawImage(this.mountains, x, top, w, MOUNTAIN_H * s);
    if (bottom < this.height) {
      this.ctx.fillStyle = PAL.mountain;
      this.ctx.fillRect(0, bottom, this.width, this.height - bottom);
    }
  }

  private chunk(cx: number, cy: number): HTMLCanvasElement {
    const idx = this.world.chunkIndex(cx, cy);
    let e = this.chunks.get(idx);
    if (!e) {
      const canvas = document.createElement('canvas');
      canvas.width = CHUNK_PX;
      canvas.height = CHUNK_PX;
      e = { canvas, dirty: true, lastUsed: 0 };
      this.chunks.set(idx, e);
    }
    if (e.dirty) {
      this.drawChunk(cx, cy, e.canvas);
      e.dirty = false;
    }
    e.lastUsed = this.frameNo;
    return e.canvas;
  }

  /** 覚えておくチャンクが多すぎたら、長く使っていないものから捨てる */
  private evictChunks(): void {
    if (this.chunks.size <= MAX_CACHED_CHUNKS) return;
    const old = [...this.chunks.entries()].filter(([, e]) => e.lastUsed !== this.frameNo).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [idx] of old) {
      if (this.chunks.size <= MAX_CACHED_CHUNKS) break;
      this.chunks.delete(idx);
    }
  }

  private drawChunk(cx: number, cy: number, canvas: HTMLCanvasElement): void {
    const g = canvas.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, CHUNK_PX, CHUNK_PX);
    const w = this.world;
    const x0 = cx * CHUNK_SIZE;
    const y0 = cy * CHUNK_SIZE;
    g.fillStyle = PAL.outline;
    for (let ty = y0; ty < Math.min(y0 + CHUNK_SIZE, WORLD_HEIGHT); ty++) {
      for (let tx = x0; tx < Math.min(x0 + CHUNK_SIZE, WORLD_WIDTH); tx++) {
        const fg = w.getFg(tx, ty);
        const bg = w.getBg(tx, ty);
        const def = blockDef(fg);
        const dx = (tx - x0) * T;
        const dy = (ty - y0) * T;
        const v = hashInt(0x7a11, tx, ty) % TILE_VARIANTS;
        if (!def.opaque && bg !== Wall.None) g.drawImage(this.art.walls, v * T, bg * T, T, T, dx, dy, T, T);
        if (fg !== Block.Air) g.drawImage(this.art.blocks, v * T, fg * T, T, T, dx, dy, T, T);
        if (def.outline) this.drawOutline(g, tx, ty, dx, dy);
      }
    }
  }

  /** 空気に面した辺に縁取りを付ける。隣のマスを見て決めるので、置いたブロックも周りと自然につながる */
  private drawOutline(g: CanvasRenderingContext2D, tx: number, ty: number, dx: number, dy: number): void {
    const w = this.world;
    const air = (x: number, y: number) => w.getFg(x, y) === Block.Air;
    const up = air(tx, ty - 1);
    const down = air(tx, ty + 1);
    const left = air(tx - 1, ty);
    const right = air(tx + 1, ty);
    if (up) g.fillRect(dx, dy, T, 1);
    if (down) g.fillRect(dx, dy + T - 1, T, 1);
    if (left) g.fillRect(dx, dy, 1, T);
    if (right) g.fillRect(dx + T - 1, dy, 1, T);
    // 内側の角（斜めだけが空気）
    if (!up && !left && air(tx - 1, ty - 1)) g.fillRect(dx, dy, 1, 1);
    if (!up && !right && air(tx + 1, ty - 1)) g.fillRect(dx + T - 1, dy, 1, 1);
    if (!down && !left && air(tx - 1, ty + 1)) g.fillRect(dx, dy + T - 1, 1, 1);
    if (!down && !right && air(tx + 1, ty + 1)) g.fillRect(dx + T - 1, dy + T - 1, 1, 1);
  }
}
