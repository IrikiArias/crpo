// 最深部の遺跡。位置と形はシード値だけで決まる。
// 遺跡は遺跡のレンガで囲った3つの階（部屋・通路・はしご）と、遠い側の端にある広間でできている。
import { HALL_HEIGHT, HALL_WIDTH, RUINS_HEIGHT, RUINS_MARGIN, RUINS_TOP, RUINS_WIDTH, WORLD_WIDTH as W } from '../config';
import { Block, Wall } from './ids';
import { hashInt, mulberry32, randInt } from './noise';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RuinsLayout {
  /** 遺跡全体（外側のレンガを含む） */
  rect: Rect;
  /** 奥の広間（内側の空気の部分） */
  hall: Rect;
  /** 広間が世界の左右どちらの端の側にあるか（-1 は左） */
  side: -1 | 1;
}

const SALT_RUINS = 0x1017;
/** 各階の空気の部分の高さと、階と階の間の床の厚さ */
const LEVEL_HEIGHT = 9;
const FLOOR_THICK = 3;
const LEVELS = 3;
const BORDER = 2;

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** 遺跡の位置（地形を作らなくても出せる） */
export function ruinsLayout(seed: number): RuinsLayout {
  const rand = mulberry32(hashInt(seed >>> 0, SALT_RUINS));
  const side: -1 | 1 = rand() < 0.5 ? -1 : 1;
  const offset = randInt(rand, 81);
  const x = side < 0 ? RUINS_MARGIN + offset : W - RUINS_MARGIN - RUINS_WIDTH - offset;
  const rect = { x, y: RUINS_TOP, w: RUINS_WIDTH, h: RUINS_HEIGHT };
  // 広間は世界の端の側。床の高さは一番下の階と同じ
  const floorY = levelTop(LEVELS - 1) + LEVEL_HEIGHT; // 一番下の階の床（レンガ）の段
  const hx = side < 0 ? x + BORDER : x + RUINS_WIDTH - BORDER - HALL_WIDTH;
  return { rect, hall: { x: hx, y: floorY - HALL_HEIGHT, w: HALL_WIDTH, h: HALL_HEIGHT }, side };
}

/** k 階（0 が一番上）の空気の部分の一番上の段 */
function levelTop(k: number): number {
  return RUINS_TOP + BORDER + k * (LEVEL_HEIGHT + FLOOR_THICK);
}

/** 遺跡を前景と壁に書き込む（遺跡の四角の中だけを変える） */
export function buildRuins(seed: number, fg: Uint8Array, bg: Uint8Array): RuinsLayout {
  const layout = ruinsLayout(seed);
  const { rect, hall, side } = layout;
  const rand = mulberry32(hashInt(seed >>> 0, SALT_RUINS + 1));
  const set = (x: number, y: number, id: number) => {
    if (inRect(rect, x, y)) fg[y * W + x] = id;
  };
  // まず全体をレンガで埋め、背景を遺跡の壁にする
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      fg[y * W + x] = Block.RuinBrick;
      bg[y * W + x] = Wall.Ruin;
    }
  }
  // 部屋の並ぶ範囲（広間と仕切りを除く）
  const roomsX0 = side < 0 ? hall.x + hall.w + 2 : rect.x + BORDER;
  const roomsX1 = side < 0 ? rect.x + rect.w - BORDER : hall.x - 2; // 右の端の次
  const pillars: number[][] = [];
  for (let k = 0; k < LEVELS; k++) {
    const top = levelTop(k);
    for (let y = top; y < top + LEVEL_HEIGHT; y++) for (let x = roomsX0; x < roomsX1; x++) set(x, y, Block.Air);
    // 部屋の仕切り（幅2の柱。床から3マスは通り抜けられる）
    const cols: number[] = [];
    let x = roomsX0 + 10 + randInt(rand, 9);
    while (x < roomsX1 - 10) {
      cols.push(x);
      for (let y = top; y < top + LEVEL_HEIGHT - 3; y++) {
        set(x, y, Block.RuinBrick);
        set(x + 1, y, Block.RuinBrick);
      }
      x += 12 + randInt(rand, 8);
    }
    pillars.push(cols);
    // 天井の古代の灯
    for (let lx = roomsX0 + 3 + randInt(rand, 4); lx < roomsX1 - 1; lx += 7 + randInt(rand, 4)) {
      if (fg[top * W + lx] === Block.Air) set(lx, top - 1, Block.AncientLamp);
    }
    // 床にうめた古代の灯（足もとが見えるように）
    for (let lx = roomsX0 + 5; lx < roomsX1 - 1; lx += 9) set(lx, top + LEVEL_HEIGHT, Block.AncientLamp);
  }
  // 階と階をつなぐ縦穴とはしご
  for (let k = 0; k < LEVELS - 1; k++) {
    const shafts = 1 + randInt(rand, 2);
    let made = 0;
    for (let tries = 0; tries < 40 && made < shafts; tries++) {
      const x = roomsX0 + 2 + randInt(rand, roomsX1 - roomsX0 - 5);
      const near = (cols: number[]) => cols.some((c) => x + 1 >= c - 1 && x <= c + 2);
      if (near(pillars[k]) || near(pillars[k + 1])) continue;
      const top = levelTop(k);
      const bottom = levelTop(k + 1) + LEVEL_HEIGHT; // 下の階の床の段
      for (let y = top + LEVEL_HEIGHT; y < levelTop(k + 1); y++) {
        set(x, y, Block.Air);
        set(x + 1, y, Block.Air);
      }
      for (let y = top + 2; y < bottom; y++) set(x, y, Block.Ladder);
      made++;
    }
  }
  // 広間と、一番下の階からの入口
  for (let y = hall.y; y < hall.y + hall.h; y++) for (let x = hall.x; x < hall.x + hall.w; x++) set(x, y, Block.Air);
  const doorX = side < 0 ? hall.x + hall.w : hall.x - 2;
  const floorY = hall.y + hall.h;
  for (let y = floorY - 4; y < floorY; y++) {
    set(doorX, y, Block.Air);
    set(doorX + 1, y, Block.Air);
  }
  // 広間の左右の壁の灯
  for (let y = hall.y + 3; y < floorY - 5; y += 4) {
    set(hall.x - 1, y, Block.AncientLamp);
    set(hall.x + hall.w, y, Block.AncientLamp);
  }
  for (let x = hall.x + 4; x < hall.x + hall.w - 2; x += 6) set(x, hall.y - 1, Block.AncientLamp);
  for (let x = hall.x + 2; x < hall.x + hall.w - 1; x += 5) set(x, floorY, Block.AncientLamp);
  for (const t of hallLedges(hall)) set(t.x, t.y, t.block);
  return layout;
}

/** 広間の左右の足場の高さ（床からのマス）。番人（高さ3）がちょうど下をくぐれる */
export const LEDGE_HEIGHT = 4;
/** 足場の幅 */
export const LEDGE_WIDTH = 7;
/** 足場へ登るはしごの列の数 */
export const LADDER_COLUMNS = 2;

/**
 * 広間の左右の端に置く、はしごで登る足場。番人の突進は、この上に登ればよけられる。
 * 足場は壁ぎわから内へ LEDGE_WIDTH マス、はしごは足場の内側のとなりに2列、床から足場の段まで
 */
export function hallLedges(hall: Rect): { x: number; y: number; block: number }[] {
  const floorY = hall.y + hall.h;
  const ledgeY = floorY - LEDGE_HEIGHT;
  const tiles: { x: number; y: number; block: number }[] = [];
  for (const left of [true, false]) {
    for (let i = 0; i < LEDGE_WIDTH; i++) {
      const x = left ? hall.x + i : hall.x + hall.w - 1 - i;
      tiles.push({ x, y: ledgeY, block: Block.RuinBrick });
    }
    // はしごは2列（体がぴったり1列に収まらなくても、足場の角に頭をぶつけずに登れるように）
    for (let k = 0; k < LADDER_COLUMNS; k++) {
      const ladderX = left ? hall.x + LEDGE_WIDTH + k : hall.x + hall.w - 1 - LEDGE_WIDTH - k;
      for (let y = ledgeY; y < floorY; y++) tiles.push({ x: ladderX, y, block: Block.Ladder });
    }
  }
  return tiles;
}
