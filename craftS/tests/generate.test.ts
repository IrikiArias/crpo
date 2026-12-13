import { describe, expect, it } from 'vitest';
import {
  BEDROCK_TOP,
  DIRT_LAYER_BOTTOM,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  STONE_LAYER_BOTTOM,
  SURFACE_AMPLITUDE,
  SURFACE_BASE,
  WORLD_HEIGHT as H,
  WORLD_WIDTH as W,
} from '../src/config';
import { boxHitsSolid } from '../src/physics/collision';
import { BLOCKS, blockDef } from '../src/world/blocks';
import { findSpawn, generateWorld } from '../src/world/generate';
import { Block, Wall } from '../src/world/ids';
import { ITEMS } from '../src/world/items';
import { WALLS } from '../src/world/walls';

const a = generateWorld(12345);
const b = generateWorld(12345);
const c = generateWorld(67890);

function airRatio(fg: Uint8Array, y0: number, y1: number): number {
  let air = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (fg[y * W + x] === Block.Air) air++;
  return air / ((y1 - y0) * W);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

describe('定義表', () => {
  it('番号と並び順が一致している', () => {
    BLOCKS.forEach((d, i) => expect(d.id).toBe(i));
    WALLS.forEach((d, i) => expect(d.id).toBe(i));
    ITEMS.forEach((d, i) => expect(d.id).toBe(i));
  });
});

describe('地形生成', () => {
  it('同じシード値なら同じ世界になる', () => {
    expect(a.fg.length).toBe(W * H);
    expect(sameBytes(a.fg, b.fg)).toBe(true);
    expect(sameBytes(a.bg, b.bg)).toBe(true);
    expect(Array.from(a.surface)).toEqual(Array.from(b.surface));
  });

  it('違うシード値なら違う世界になる', () => {
    expect(sameBytes(a.fg, c.fg)).toBe(false);
  });

  it('一番上は空、一番下は岩盤', () => {
    for (let x = 0; x < W; x++) {
      expect(a.fg[x]).toBe(Block.Air);
      for (let y = BEDROCK_TOP; y < H; y++) expect(a.fg[y * W + x]).toBe(Block.Bedrock);
    }
  });

  it('地表の高さは決められた範囲に収まる', () => {
    for (const h of a.surface) {
      expect(h).toBeGreaterThanOrEqual(SURFACE_BASE - SURFACE_AMPLITUDE);
      expect(h).toBeLessThanOrEqual(SURFACE_BASE + SURFACE_AMPLITUDE);
    }
    // 起伏がある
    expect(Math.max(...a.surface) - Math.min(...a.surface)).toBeGreaterThan(8);
  });

  it('地表は草つきの土で、木が生えている', () => {
    let grass = 0;
    let trunks = 0;
    for (let x = 0; x < W; x++) if (a.fg[a.surface[x] * W + x] === Block.Grass) grass++;
    for (const v of a.fg) if (v === Block.Trunk) trunks++;
    expect(grass).toBeGreaterThan(W * 0.9);
    expect(trunks).toBeGreaterThan(50);
  });

  it('石の層に入ると洞窟が増える', () => {
    const dirt = airRatio(a.fg, SURFACE_BASE + SURFACE_AMPLITUDE + 5, DIRT_LAYER_BOTTOM - 15);
    const stone = airRatio(a.fg, DIRT_LAYER_BOTTOM + 20, STONE_LAYER_BOTTOM);
    expect(stone).toBeGreaterThan(dirt * 1.5);
    expect(stone).toBeGreaterThan(0.05);
    expect(stone).toBeLessThan(0.45);
  });

  it('土と石の境目は混ざり合っている（一直線ではない）', () => {
    let mixedRows = 0;
    for (let y = DIRT_LAYER_BOTTOM - 10; y < DIRT_LAYER_BOTTOM + 10; y++) {
      let dirt = 0;
      let stone = 0;
      for (let x = 0; x < W; x++) {
        const v = a.fg[y * W + x];
        if (v === Block.Dirt) dirt++;
        if (v === Block.Stone) stone++;
      }
      if (dirt > 50 && stone > 50) mixedRows++;
    }
    expect(mixedRows).toBeGreaterThan(8);
  });

  it('地下には背景の壁があり、空には壁がない', () => {
    for (let x = 0; x < W; x += 7) {
      expect(a.bg[(a.surface[x] - 1) * W + x]).toBe(Wall.None);
      expect(a.bg[200 * W + x]).not.toBe(Wall.None);
    }
  });

  it('開始位置は地面の上で、何にも埋まっていない', () => {
    const spawn = findSpawn(a.fg, W / 2);
    const solid = (x: number, y: number) => blockDef(a.fg[y * W + x]).solid;
    expect(boxHitsSolid(spawn.x, spawn.y, PLAYER_WIDTH, PLAYER_HEIGHT, solid)).toBe(false);
    expect(boxHitsSolid(spawn.x, spawn.y + 0.01, PLAYER_WIDTH, PLAYER_HEIGHT, solid)).toBe(true);
    expect(spawn.y + PLAYER_HEIGHT).toBeLessThanOrEqual(SURFACE_BASE + SURFACE_AMPLITUDE);
  });
});
