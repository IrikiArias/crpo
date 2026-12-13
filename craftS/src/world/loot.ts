// 宝箱の中身の表（層ごと）。中身を変えるときはここの行を足したり変えたりする。
import { Item } from './ids';
import { randInt } from './noise';

export interface LootEntry {
  item: number;
  min: number;
  max: number;
  /** 選ばれやすさ */
  weight: number;
}

export type LootLayer = 'stone' | 'crystal' | 'lava';

export const LOOT: Record<LootLayer, readonly LootEntry[]> = {
  stone: [
    { item: Item.Torch, min: 4, max: 10, weight: 4 },
    { item: Item.CopperBar, min: 2, max: 5, weight: 3 },
    { item: Item.IronBar, min: 1, max: 4, weight: 2 },
  ],
  crystal: [
    { item: Item.Torch, min: 6, max: 12, weight: 3 },
    { item: Item.IronBar, min: 3, max: 6, weight: 3 },
    { item: Item.SilverBar, min: 2, max: 5, weight: 2 },
    { item: Item.Gem, min: 1, max: 3, weight: 2 },
  ],
  lava: [
    { item: Item.SilverBar, min: 3, max: 6, weight: 3 },
    { item: Item.MithrilBar, min: 1, max: 3, weight: 2 },
    { item: Item.Gem, min: 2, max: 4, weight: 3 },
  ],
};

/** 1つの宝箱に入れる種類の数 */
export const LOOT_PICKS_MIN = 2;
export const LOOT_PICKS_MAX = 4;

/** 表から中身を選ぶ。同じ物が2回選ばれたら数を足す */
export function rollLoot(layer: LootLayer, rand: () => number): { item: number; count: number }[] {
  const table = LOOT[layer];
  const total = table.reduce((a, e) => a + e.weight, 0);
  const picks = LOOT_PICKS_MIN + randInt(rand, LOOT_PICKS_MAX - LOOT_PICKS_MIN + 1);
  const out: { item: number; count: number }[] = [];
  for (let i = 0; i < picks; i++) {
    let k = rand() * total;
    let e = table[0];
    for (const t of table) {
      k -= t.weight;
      if (k < 0) {
        e = t;
        break;
      }
    }
    const count = e.min + randInt(rand, e.max - e.min + 1);
    const same = out.find((o) => o.item === e.item);
    if (same) same.count += count;
    else out.push({ item: e.item, count });
  }
  return out;
}
