// 世界データ（前景のブロックと背景の壁の2層）とチャンクの管理
import { CHEST_SLOTS, CHUNK_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from '../config';
import type { Slots, Stack } from '../player/inventory';
import { blockDef } from './blocks';
import { type FurnitureDef, furnitureDef } from './furniture';
import { computeSurface, generateWorld } from './generate';
import { Block, Wall } from './ids';
import { LightMap } from './light';
import { type RuinsLayout, ruinsLayout } from './ruins';

export class World {
  readonly width = WORLD_WIDTH;
  readonly height = WORLD_HEIGHT;
  readonly chunksX = Math.ceil(WORLD_WIDTH / CHUNK_SIZE);
  readonly chunksY = Math.ceil(WORLD_HEIGHT / CHUNK_SIZE);
  /** 描き直しが必要なチャンクの番号 */
  readonly dirtyChunks = new Set<number>();

  /** マスごとの明るさ（保存はせず、読み込んだあとに計算する） */
  readonly lights: LightMap;
  /** 箱の中身。キーは箱の左上のマスの添字（y * 幅 + x） */
  readonly chests = new Map<number, Slots>();
  /** 育つブロック（作物・苗）の場所の添字 */
  readonly plants = new Set<number>();
  /** 最深部の遺跡の位置（シード値から決まる） */
  readonly ruins: RuinsLayout;

  constructor(
    readonly seed: number,
    /** 前景のブロック。添字は y * 幅 + x */
    readonly fg: Uint8Array,
    /** 背景の壁。添字は y * 幅 + x */
    readonly bg: Uint8Array,
    /** 列ごとの元の地表の高さ（深さの表示と、空の光に使う） */
    readonly surface: Int16Array,
  ) {
    this.ruins = ruinsLayout(seed);
    this.lights = new LightMap(fg, surface);
    this.lights.computeAll();
    for (let i = 0; i < fg.length; i++) if (blockDef(fg[i]).grow) this.plants.add(i);
  }

  /** そのマスの明るさ（0〜7） */
  lightAt(x: number, y: number): number {
    return this.lights.get(x, y);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < WORLD_WIDTH && y < WORLD_HEIGHT;
  }

  /** 世界の外は岩盤として扱う */
  getFg(x: number, y: number): number {
    return this.inBounds(x, y) ? this.fg[y * WORLD_WIDTH + x] : Block.Bedrock;
  }

  getBg(x: number, y: number): number {
    return this.inBounds(x, y) ? this.bg[y * WORLD_WIDTH + x] : Wall.None;
  }

  isSolid = (x: number, y: number): boolean => blockDef(this.getFg(x, y)).solid;

  /** 登れるマス（はしご） */
  isClimbable = (x: number, y: number): boolean => blockDef(this.getFg(x, y)).climbable;

  setFg(x: number, y: number, id: number): void {
    if (!this.inBounds(x, y)) return;
    const i = y * WORLD_WIDTH + x;
    if (this.fg[i] === id) return;
    this.fg[i] = id;
    this.lights.markChanged(x, y);
    if (blockDef(id).grow) this.plants.add(i);
    else this.plants.delete(i);
    // 縁取りは隣のマスにも影響するので、周りのチャンクも描き直す
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) this.markDirty(x + dx, y + dy);
    }
  }

  /** 背景の壁を変える（明るさには関係しない） */
  setBg(x: number, y: number, id: number): void {
    if (!this.inBounds(x, y)) return;
    const i = y * WORLD_WIDTH + x;
    if (this.bg[i] === id) return;
    this.bg[i] = id;
    this.markDirty(x, y);
  }

  markDirty(x: number, y: number): void {
    if (!this.inBounds(x, y)) return;
    this.dirtyChunks.add(this.chunkIndex(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE)));
  }

  chunkIndex(cx: number, cy: number): number {
    return cy * this.chunksX + cx;
  }

  surfaceAt(x: number): number {
    return this.surface[Math.max(0, Math.min(WORLD_WIDTH - 1, Math.floor(x)))];
  }

  // ---- 台（複数マス） ----

  /** そのマスが台の部分なら、その台の定義と左上の位置 */
  furnitureAt(x: number, y: number): { def: FurnitureDef; x: number; y: number } | null {
    const part = blockDef(this.getFg(x, y)).furniture;
    if (!part) return null;
    const def = furnitureDef(part.id);
    return def ? { def, x: x - part.dx, y: y - part.dy } : null;
  }

  /** 左上を (x, y) にして台を置く（置けるかどうかは呼ぶ側で確かめる）。箱なら空の枠を用意する */
  setFurniture(fid: number, x: number, y: number, items: Slots | null = null): void {
    const def = furnitureDef(fid);
    if (!def) return;
    for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) this.setFg(x + dx, y + dy, def.baseBlock + dy * def.w + dx);
    if (def.storage > 0) this.chests.set(y * WORLD_WIDTH + x, normalizeSlots(items, def.storage));
  }

  /** そのマスを含む台を丸ごと消す。消した台の定義を返す */
  removeFurnitureAt(x: number, y: number): FurnitureDef | null {
    const f = this.furnitureAt(x, y);
    if (!f) return null;
    for (let dy = 0; dy < f.def.h; dy++) for (let dx = 0; dx < f.def.w; dx++) this.setFg(f.x + dx, f.y + dy, Block.Air);
    this.chests.delete(f.y * WORLD_WIDTH + f.x);
    return f.def;
  }

  // ---- 箱 ----

  /** そのマスを含む箱の中身。箱でなければ null（中身の記録がなければ空の枠を作る） */
  chestAt(x: number, y: number): { key: number; x: number; y: number; def: FurnitureDef; slots: Slots } | null {
    const f = this.furnitureAt(x, y);
    if (!f || f.def.storage <= 0) return null;
    const key = f.y * WORLD_WIDTH + f.x;
    let slots = this.chests.get(key);
    if (!slots) {
      slots = normalizeSlots(null, f.def.storage);
      this.chests.set(key, slots);
    }
    return { key, x: f.x, y: f.y, def: f.def, slots };
  }

  /** (cx, cy) から距離 reach 以内にマスがある箱のうち、一番近いもの */
  nearestChest(cx: number, cy: number, reach: number): { key: number; x: number; y: number; def: FurnitureDef; slots: Slots } | null {
    let best: ReturnType<World['chestAt']> = null;
    let bestD = Infinity;
    for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
      for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
        const part = blockDef(this.getFg(x, y)).furniture;
        if (!part || (furnitureDef(part.id)?.storage ?? 0) <= 0) continue;
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d = dx * dx + dy * dy;
        if (d > reach * reach || d >= bestD) continue;
        bestD = d;
        best = this.chestAt(x, y);
      }
    }
    return best;
  }

  /** すぐ上に台が乗っているか（その台がある間は掘れない） */
  supportsFurniture(x: number, y: number): boolean {
    const part = blockDef(this.getFg(x, y - 1)).furniture;
    if (!part) return false;
    const def = furnitureDef(part.id);
    return !!def && part.dy === def.h - 1;
  }

  /** (cx, cy) から距離 reach 以内にマスがある台の番号 */
  stationsNear(cx: number, cy: number, reach: number): Set<number> {
    const found = new Set<number>();
    for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) {
      for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
        const part = blockDef(this.getFg(x, y)).furniture;
        if (!part) continue;
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= reach * reach) found.add(part.id);
      }
    }
    return found;
  }
}

/** 箱の枠を決まった数にそろえる */
export function normalizeSlots(items: readonly (Stack | null | undefined)[] | null, size: number): Slots {
  return Array.from({ length: size }, (_, i) => {
    const s = items?.[i];
    return s && s.count > 0 ? { item: s.item, count: s.count } : null;
  });
}

export function createWorld(seed: number): World {
  const g = generateWorld(seed);
  const world = new World(g.seed, g.fg, g.bg, g.surface);
  for (const c of g.chests) world.chests.set(c.y * WORLD_WIDTH + c.x, normalizeSlots(c.items, CHEST_SLOTS));
  return world;
}

export function worldFromData(seed: number, fg: Uint8Array, bg: Uint8Array): World {
  return new World(seed >>> 0, fg, bg, computeSurface(seed >>> 0));
}
