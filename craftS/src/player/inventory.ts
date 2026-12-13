// 持ち物（画面下の10枠 ＋ かばん30枠）
import { HOTBAR_SLOTS, INVENTORY_SLOTS } from '../config';
import { itemDef } from '../world/items';
import type { Ingredient } from '../world/recipes';

export interface Stack {
  item: number;
  count: number;
}

/** 枠の並び（持ち物・箱） */
export type Slots = (Stack | null)[];

/** 枠の並びにアイテムを入れる。同じ物の枠に足してから、空いた枠に前から入れる。入りきらなかった数を返す */
export function addToSlots(slots: Slots, item: number, count: number): number {
  const def = itemDef(item);
  if (!def) return count;
  for (const s of slots) {
    if (count <= 0) break;
    if (s && s.item === item && s.count < def.maxStack) {
      const n = Math.min(count, def.maxStack - s.count);
      s.count += n;
      count -= n;
    }
  }
  for (let i = 0; i < slots.length && count > 0; i++) {
    if (!slots[i]) {
      const n = Math.min(count, def.maxStack);
      slots[i] = { item, count: n };
      count -= n;
    }
  }
  return count;
}

/**
 * 持ち上げていた物を元の枠に戻す。元の枠がふさがっていれば持ち物 → 元の並びの順に入れ、
 * それでも入らない分は空いた枠に置く
 */
export function placeBack(held: Stack, from: number, source: Slots, inventory: Slots): void {
  if (from >= 0 && from < source.length && !source[from]) {
    source[from] = held;
    return;
  }
  let left = addToSlots(inventory, held.item, held.count);
  if (left > 0 && source !== inventory) left = addToSlots(source, held.item, left);
  if (left > 0) {
    const target = inventory.includes(null) ? inventory : source;
    const empty = target.indexOf(null);
    if (empty >= 0) target[empty] = { item: held.item, count: left };
  }
}

export class Inventory {
  /** 0〜9 が画面下の枠、10〜39 がかばん */
  readonly slots: Slots = new Array(INVENTORY_SLOTS).fill(null);
  /** 選べるのは画面下の枠だけ */
  selected = 0;
  /** 着ている鎧（アイテムの番号）。null は着ていない */
  armor: number | null = null;
  /** 持ち物の画面で持ち上げている物と、元の枠 */
  held: Stack | null = null;
  heldFrom = -1;
  /** 持ち上げた物の元の並び（null は持ち物）。箱から持ち上げたときはその箱の枠 */
  heldSource: Slots | null = null;

  get selectedStack(): Stack | null {
    return this.slots[this.selected];
  }

  select(index: number): void {
    this.selected = ((index % HOTBAR_SLOTS) + HOTBAR_SLOTS) % HOTBAR_SLOTS;
  }

  /** アイテムを入れる。同じ物の枠に足してから、空いた枠に前から入れる。入りきらなかった数を返す */
  add(item: number, count = 1): number {
    return addToSlots(this.slots, item, count);
  }

  /** 全部入るか（入れずに確かめる） */
  canAdd(item: number, count: number): boolean {
    const copy = this.clone();
    return copy.add(item, count) === 0;
  }

  count(item: number): number {
    let n = 0;
    for (const s of this.slots) if (s && s.item === item) n += s.count;
    return n;
  }

  /** 後ろの枠（かばん）から減らす。足りなければ何もしないで false */
  remove(item: number, count: number): boolean {
    if (this.count(item) < count) return false;
    for (let i = this.slots.length - 1; i >= 0 && count > 0; i--) {
      const s = this.slots[i];
      if (!s || s.item !== item) continue;
      const n = Math.min(count, s.count);
      s.count -= n;
      count -= n;
      if (s.count <= 0) this.slots[i] = null;
    }
    return true;
  }

  hasAll(ingredients: readonly Ingredient[]): boolean {
    return ingredients.every((g) => this.count(g.item) >= g.count);
  }

  /** 選択中の枠から減らす */
  removeSelected(count = 1): void {
    const s = this.selectedStack;
    if (!s) return;
    s.count -= count;
    if (s.count <= 0) this.slots[this.selected] = null;
  }

  clone(): Inventory {
    const c = new Inventory();
    this.slots.forEach((s, i) => (c.slots[i] = s ? { ...s } : null));
    c.selected = this.selected;
    return c;
  }

  // ---- 持ち物の画面での入れ替え ----

  /** 持ち物の枠をタップしたとき */
  clickSlot(i: number): void {
    this.clickIn(this.slots, i);
  }

  /** 枠（持ち物か箱）をタップしたとき：持ち上げる・置く・重ねる・入れ替える */
  clickIn(slots: Slots, i: number): void {
    if (i < 0 || i >= slots.length) return;
    const slot = slots[i];
    if (!this.held) {
      if (slot) {
        this.held = slot;
        this.heldFrom = i;
        this.heldSource = slots === this.slots ? null : slots;
        slots[i] = null;
      }
      return;
    }
    if (!slot) {
      slots[i] = this.held;
      this.held = null;
      return;
    }
    const def = itemDef(slot.item);
    if (slot.item === this.held.item && def && slot.count < def.maxStack) {
      const n = Math.min(this.held.count, def.maxStack - slot.count);
      slot.count += n;
      this.held.count -= n;
      if (this.held.count <= 0) this.held = null;
      return;
    }
    slots[i] = this.held;
    this.held = slot;
  }

  /** 着ている鎧の守り */
  get defense(): number {
    return this.armor !== null ? (itemDef(this.armor)?.armor ?? 0) : 0;
  }

  /**
   * 鎧の枠をタップしたとき：鎧を持ち上げていれば着る（着ていた鎧は持ち上げた物になる）。
   * 何も持っていなければ、着ている鎧を外して持ち物に戻す（入りきらなければ外さない）
   */
  clickArmor(): void {
    if (this.held) {
      if ((itemDef(this.held.item)?.armor ?? 0) <= 0) return;
      const old = this.armor;
      this.armor = this.held.item;
      this.held.count -= 1;
      if (this.held.count <= 0) this.held = null;
      if (old !== null) {
        if (this.held) {
          if (this.add(old, 1) > 0) this.armor = old; // 戻せないときは着替えない
        } else {
          this.held = { item: old, count: 1 };
          this.heldSource = null;
        }
      }
      return;
    }
    if (this.armor !== null && this.add(this.armor, 1) === 0) this.armor = null;
  }

  /** 持ち上げている物を元の枠（空いていなければ空いた枠）に戻す */
  returnHeld(): void {
    if (!this.held) return;
    const h = this.held;
    this.held = null;
    placeBack(h, this.heldFrom, this.heldSource ?? this.slots, this.slots);
    this.heldSource = null;
  }
}