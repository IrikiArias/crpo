// 家の判定。
// 前景の通れないブロック（閉じた扉・ガラスを含む）で囲まれた部屋を、通れるマスをたどって調べる。
import { HOUSE_MAX_TILES, HOUSE_MIN_TILES, WORLD_WIDTH as W } from '../config';
import { blockDef } from './blocks';
import { isDoor } from './furniture';
import { Block, Wall } from './ids';
import type { World } from './world';

/** 調べた結果。ok 以外は「足りない物」 */
export type HouseResult = 'ok' | 'open' | 'small' | 'wall' | 'door' | 'light' | 'furniture';

export const HOUSE_MESSAGES: Record<HouseResult, string> = {
  ok: '家になります',
  open: '囲まれていません',
  small: '狭すぎます',
  wall: '壁が抜けています',
  door: '扉がありません',
  light: '明かりがありません',
  furniture: '台がありません',
};

export interface Room {
  result: HouseResult;
  /** 部屋の内側のマスの添字（囲まれていなければ空） */
  tiles: Set<number>;
  /** 部屋を表す番号（内側のマスの添字の一番小さいもの）。同じ部屋なら同じ番号になる */
  key: number;
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** (x, y) を含む部屋を調べる。(x, y) が通れないマスなら囲まれていない扱い */
export function checkRoom(world: World, x: number, y: number): Room {
  const none: Room = { result: 'open', tiles: new Set(), key: -1 };
  if (!world.inBounds(x, y) || world.isSolid(x, y) || isDoorTile(world, x, y)) return none;
  const tiles = new Set<number>([y * W + x]);
  const queue = [y * W + x];
  let door = false;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    const tx = i % W;
    const ty = (i - tx) / W;
    for (const [dx, dy] of DIRS) {
      const nx = tx + dx;
      const ny = ty + dy;
      // 世界の端まで続いていたら囲まれていない
      if (!world.inBounds(nx, ny)) return none;
      // 扉は開いていても部屋の境目として数える（開けた瞬間に家でなくならないように）
      const part = blockDef(world.getFg(nx, ny)).furniture;
      if (part && isDoor(part.id)) {
        door = true;
        continue;
      }
      if (world.isSolid(nx, ny)) continue;
      const j = ny * W + nx;
      if (tiles.has(j)) continue;
      tiles.add(j);
      if (tiles.size > HOUSE_MAX_TILES) return none;
      queue.push(j);
    }
  }
  let key = Infinity;
  for (const i of tiles) key = Math.min(key, i);
  const room = (result: HouseResult): Room => ({ result, tiles, key });
  if (tiles.size < HOUSE_MIN_TILES) return room('small');
  let light = false;
  let furniture = false;
  for (const i of tiles) {
    if (world.bg[i] === Wall.None) return room('wall');
    const def = blockDef(world.fg[i]);
    if (def.light > 0) light = true;
    if (def.furniture && !isDoor(def.furniture.id)) furniture = true;
  }
  if (!door) return room('door');
  if (!light) return room('light');
  if (!furniture) return room('furniture');
  return room('ok');
}

/**
 * 世界にある家（条件を満たす部屋）をすべて探す。
 * 家には必ず扉があるので、閉じた扉の左右のマスから部屋を調べる
 */
export function findHouses(world: World): Room[] {
  const found = new Map<number, Room>();
  const fg = world.fg;
  // 扉の真ん中のマスだけを見る
  const closedMid = Block.DoorClosedBase + 1;
  const openMid = Block.DoorOpenBase + 1;
  for (let i = 0; i < fg.length; i++) {
    if (fg[i] !== closedMid && fg[i] !== openMid) continue;
    const x = i % W;
    const y = (i - x) / W;
    for (const nx of [x - 1, x + 1]) {
      const j = y * W + nx;
      if ([...found.values()].some((r) => r.tiles.has(j))) continue;
      const room = checkRoom(world, nx, y);
      if (room.result === 'ok') found.set(room.key, room);
    }
  }
  return [...found.values()];
}

function isDoorTile(world: World, x: number, y: number): boolean {
  const part = blockDef(world.getFg(x, y)).furniture;
  return !!part && isDoor(part.id);
}
