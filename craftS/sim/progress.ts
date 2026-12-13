// 進み方の見積もり：本物の地形生成で作った世界を、「掘る時間」を道のりの重さにして最短の道を探し、
// 必要な素材を集めながら最深部の遺跡まで進む。
// 歩く・落ちる・はしごなどの体の動きは細かく再現せず、1マス動くのにかかる時間で近似する。
import { REACH, SPAWN_COLUMN, WALK_SPEED, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../src/config';
import { blockDef } from '../src/world/blocks';
import { findSpawn } from '../src/world/generate';
import { Block, Item } from '../src/world/ids';
import { createWorld } from '../src/world/world';

/** 1マス動くのにかかる時間（秒） */
const MOVE_SIDE = 1 / WALK_SPEED;
const MOVE_UP = 0.35; // 段を作って上る・跳んで上る
const MOVE_DOWN = 0.12;

interface Pick {
  name: string;
  strength: number;
  speed: number;
}

const PICKS: Record<string, Pick> = {
  wood: { name: '木', strength: 1, speed: 1 },
  copper: { name: '銅', strength: 2, speed: 1.4 },
  iron: { name: '鉄', strength: 3, speed: 1.8 },
  silver: { name: '銀', strength: 4, speed: 2.2 },
  mithril: { name: 'ミスリル', strength: 5, speed: 2.8 },
};

/** 段階ごとの目標：集める物の合計（そこまでに集めた数）と、達成したときに持つつるはし */
interface Goal {
  name: string;
  need: [number, number][];
  /** 探すブロック（足りない素材に合わせて選ぶ） */
  targets: [number, number][];
  /** 達成すると持てるつるはし */
  pick?: Pick;
}

const GOALS: Goal[] = [
  { name: '木材30（作業台・木の剣・たいまつ）', need: [[Item.Wood, 30]], targets: [[Item.Wood, Block.Trunk]] },
  { name: '石30（かまど・たいまつ）', need: [[Item.Stone, 30]], targets: [[Item.Stone, Block.Stone]] },
  { name: '銅鉱石24 → 銅のつるはし', need: [[Item.CopperOre, 24]], targets: [[Item.CopperOre, Block.CopperOre]], pick: PICKS.copper },
  { name: '銅鉱石+18 → 銅の剣', need: [[Item.CopperOre, 42]], targets: [[Item.CopperOre, Block.CopperOre]] },
  { name: '鉄鉱石45 → 金床・鉄のつるはし', need: [[Item.IronOre, 45]], targets: [[Item.IronOre, Block.IronOre]], pick: PICKS.iron },
  { name: '銀鉱石30 → 銀のつるはし', need: [[Item.SilverOre, 30]], targets: [[Item.SilverOre, Block.SilverOre]], pick: PICKS.silver },
  {
    name: '銀+15・宝石13 → 魔法の台',
    need: [
      [Item.SilverOre, 45],
      [Item.Gem, 13],
    ],
    targets: [
      [Item.SilverOre, Block.SilverOre],
      [Item.Gem, Block.GlowCrystal],
    ],
  },
  { name: 'ミスリル鉱石48 → ミスリルのつるはし', need: [[Item.MithrilOre, 48]], targets: [[Item.MithrilOre, Block.MithrilOre]], pick: PICKS.mithril },
  {
    name: 'ミスリル+112・宝石2 → ミスリルの剣と鎧',
    need: [
      [Item.MithrilOre, 160],
      [Item.Gem, 15],
    ],
    targets: [
      [Item.MithrilOre, Block.MithrilOre],
      [Item.Gem, Block.GlowCrystal],
    ],
  },
];

export interface StepResult {
  name: string;
  /** その段階にかかったゲームの中の時間（秒） */
  seconds: number;
  /** 始めからの合計 */
  total: number;
  /** その段階で掘ったマスの数（道と素材） */
  dug: number;
  /** その段階の終わりの深さ（地表からのマス） */
  depth: number;
}

/** 二分ヒープ（同じ点が何度入ってもよい） */
class Heap {
  private items: number[] = [];
  private pri: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: number, p: number): void {
    const a = this.items;
    const q = this.pri;
    a.push(item);
    q.push(p);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (q[parent] <= q[i]) break;
      [a[parent], a[i]] = [a[i], a[parent]];
      [q[parent], q[i]] = [q[i], q[parent]];
      i = parent;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const q = this.pri;
    const top: [number, number] = [a[0], q[0]];
    const lastI = a.pop()!;
    const lastP = q.pop()!;
    if (a.length > 0) {
      a[0] = lastI;
      q[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && q[l] < q[m]) m = l;
        if (r < a.length && q[r] < q[m]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        [q[m], q[i]] = [q[i], q[m]];
        i = m;
      }
    }
    return top;
  }
}

export function simulateProgress(seed: number): { steps: StepResult[]; ruinsReached: StepResult | null } {
  const world = createWorld(seed);
  const fg = world.fg;
  const counts = new Map<number, number>();
  const have = (item: number) => counts.get(item) ?? 0;
  let pick = PICKS.wood;
  const spawn = findSpawn(fg, SPAWN_COLUMN);
  // プレイヤーの位置は「足のマス」。頭はその1つ上
  let pos = Math.floor(spawn.y + 1.74) * W + SPAWN_COLUMN;
  let time = 0;
  let dugTotal = 0;

  /** マスを掘る時間。掘れなければ Infinity。通れるマスは 0 */
  const digTime = (i: number): number => {
    const id = fg[i];
    if (id === Block.Air) return 0;
    const d = blockDef(id);
    if (d.harmful) return Infinity;
    if (!d.solid) return 0;
    if (!Number.isFinite(d.hardness) || d.power > pick.strength) return Infinity;
    return d.hardness / pick.speed;
  };

  const dig = (i: number): number => {
    const id = fg[i];
    const d = blockDef(id);
    if (id === Block.Air || (!d.solid && !d.drop)) return 0;
    const t = d.solid ? d.hardness / pick.speed : d.hardness;
    if (d.drop !== null) counts.set(d.drop, have(d.drop) + 1);
    fg[i] = Block.Air;
    dugTotal++;
    return t;
  };

  /** 体（足と頭の2マス）がそのマスに入るのにかかる掘る時間 */
  const enterCost = (cell: number): number => {
    const y = Math.floor(cell / W);
    if (y < 1 || y >= H - 1) return Infinity;
    return digTime(cell) + digTime(cell - W);
  };

  const dist = new Float64Array(W * H);
  const prev = new Int32Array(W * H);

  /** 一番近い（時間の短い）、目標のブロックが届く範囲にある場所を探し、そこまでの道を返す */
  const findTargets = (targetIds: Set<number>): number[] => {
    const list: number[] = [];
    for (let i = 0; i < fg.length; i++) if (targetIds.has(fg[i]) && (digTime(i) !== Infinity || fg[i] === Block.Trunk)) list.push(i);
    return list;
  };

  const search = (targets: number[]): number[] | null => {
    // 目標のマスの届く範囲を印にする
    const near = new Uint8Array(W * H);
    const r = Math.floor(REACH);
    let any = false;
    for (const i of targets) {
      any = true;
      const tx = i % W;
      const ty = (i - tx) / W;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > (REACH - 1) * (REACH - 1)) continue;
          const x = tx + dx;
          const y = ty + dy;
          if (x >= 0 && y >= 0 && x < W && y < H) near[y * W + x] = 1;
        }
      }
    }
    if (!any) return null;
    dist.fill(Infinity);
    const heap = new Heap();
    dist[pos] = 0;
    prev[pos] = -1;
    heap.push(pos, 0);
    while (heap.size > 0) {
      const [c, d] = heap.pop();
      if (d > dist[c]) continue;
      if (near[c]) {
        const path: number[] = [];
        for (let k = c; k !== -1; k = prev[k]) path.push(k);
        return path.reverse();
      }
      const x = c % W;
      for (const [n, move] of [
        [c + 1, MOVE_SIDE],
        [c - 1, MOVE_SIDE],
        [c - W, MOVE_UP],
        [c + W, MOVE_DOWN],
      ] as const) {
        const nx = n % W;
        if (Math.abs(nx - x) > 1 || n < 0 || n >= W * H) continue;
        const cost = enterCost(n);
        if (cost === Infinity) continue;
        const nd = d + cost + move;
        if (nd < dist[n]) {
          dist[n] = nd;
          prev[n] = c;
          heap.push(n, nd);
        }
      }
    }
    return null;
  };

  /** 道を進み（掘りながら）、着いた所から届く目標のブロックを全部掘る */
  const travelAndMine = (path: number[], targetIds: Set<number>): void => {
    for (let k = 1; k < path.length; k++) {
      const c = path[k];
      const p = path[k - 1];
      time += dig(c) + dig(c - W);
      time += c === p - W ? MOVE_UP : c === p + W ? MOVE_DOWN : MOVE_SIDE;
    }
    pos = path[path.length - 1];
    const px = pos % W;
    const py = (pos - px) / W - 0.5;
    const r = Math.ceil(REACH);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = px + dx;
        const y = Math.floor(py) + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        if ((x + 0.5 - (px + 0.5)) ** 2 + (y + 0.5 - py) ** 2 > REACH * REACH) continue;
        const i = y * W + x;
        if (targetIds.has(fg[i]) && (digTime(i) !== Infinity || fg[i] === Block.Trunk)) time += dig(i);
      }
    }
  };

  const depthNow = () => Math.floor(pos / W) - world.surfaceAt(pos % W);

  const steps: StepResult[] = [];
  for (const goal of GOALS) {
    const t0 = time;
    const d0 = dugTotal;
    let guard = 0;
    while (goal.need.some(([item, n]) => have(item) < n) && guard++ < 2000) {
      const targetIds = new Set(goal.targets.filter(([item]) => goal.need.some(([it, n]) => it === item && have(item) < n)).map(([, b]) => b));
      const path = search(findTargets(targetIds));
      if (!path) throw new Error(`${goal.name}：目標が見つからない（シード ${seed}）`);
      travelAndMine(path, targetIds);
    }
    if (goal.pick) pick = goal.pick;
    steps.push({ name: goal.name, seconds: time - t0, total: time, dug: dugTotal - d0, depth: depthNow() });
  }

  // 遺跡の広間まで
  const hall = world.ruins.hall;
  const hallCell = (hall.y + hall.h - 1) * W + hall.x + Math.floor(hall.w / 2);
  const t0 = time;
  const d0 = dugTotal;
  const pathToHall = search([hallCell]);
  let ruinsReached: StepResult | null = null;
  if (pathToHall) {
    for (let k = 1; k < pathToHall.length; k++) {
      const c = pathToHall[k];
      const p = pathToHall[k - 1];
      time += dig(c) + dig(c - W);
      time += c === p - W ? MOVE_UP : c === p + W ? MOVE_DOWN : MOVE_SIDE;
    }
    pos = pathToHall[pathToHall.length - 1];
    ruinsReached = { name: '遺跡の広間に着く', seconds: time - t0, total: time, dug: dugTotal - d0, depth: depthNow() };
  }
  return { steps, ruinsReached };
}
