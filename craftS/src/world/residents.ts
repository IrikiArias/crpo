// 住人の定義表と、商人の売り買いの表、住人の動き。
// 売り買いはレシピと同じ形（材料 → 作る物）で持ち、クラフトと同じ仕組みで1つずつ行う。
import { GRAVITY, MAX_FALL_SPEED, PLAYER_HEIGHT, PLAYER_WIDTH, RESIDENT_WALK_SPEED, WORLD_WIDTH as W } from '../config';
import { PAL } from '../palette';
import { type Body, type SolidFn, moveBody } from '../physics/collision';
import { Item, Resident } from './ids';
import type { Recipe } from './recipes';

export interface ResidentDef {
  id: number;
  name: string;
  /** 話しかけたときのひとこと */
  greeting: string;
  /** 服と髪の色（絵で見分ける） */
  shirt: string;
  hair: string;
  /** 来るまでに、先に来ている必要がある住人 */
  after: number | null;
}

export const RESIDENTS: readonly ResidentDef[] = [
  { id: Resident.Merchant, name: '商人', greeting: 'いらっしゃい。何でも買い取るよ', shirt: PAL.grassMid, hair: PAL.yellow, after: null },
  { id: Resident.Smith, name: '鍛冶屋', greeting: '金床で作れる物を増やしておいた', shirt: PAL.red, hair: PAL.outline, after: Resident.Merchant },
  // 探検家のひとことは、遺跡の方角と距離（game.ts で作る）
  { id: Resident.Explorer, name: '探検家', greeting: '', shirt: PAL.ruinMid, hair: PAL.woodDark, after: Resident.Smith },
];

export function residentDef(id: number): ResidentDef | null {
  return RESIDENTS[id] ?? null;
}

const buy = (item: number, price: number, count = 1): Recipe => ({ result: item, count, ingredients: [{ item: Item.Coin, count: price }], station: null, resident: Resident.Merchant });
const sell = (item: number, price: number): Recipe => ({ result: Item.Coin, count: price, ingredients: [{ item, count: 1 }], station: null, resident: Resident.Merchant });

/** 商人から買う物 */
export const MERCHANT_BUY: readonly Recipe[] = [buy(Item.TurnipSeed, 5), buy(Item.Sapling, 10), buy(Item.Torch, 2), buy(Item.Glass, 3)];
/** 商人に売る物 */
export const MERCHANT_SELL: readonly Recipe[] = [sell(Item.CopperBar, 2), sell(Item.IronBar, 4), sell(Item.SilverBar, 8), sell(Item.MithrilBar, 15), sell(Item.Gem, 10)];

/** 世界にいる住人1人。大きさはプレイヤーと同じ */
export class ResidentBody implements Body {
  readonly w = PLAYER_WIDTH;
  readonly h = PLAYER_HEIGHT;
  vx = 0;
  vy = 0;
  onGround = false;
  facing: 1 | -1 = 1;
  prevX: number;
  prevY: number;
  walkDistance = 0;
  /** 住んでいる部屋の内側のマス。家がなければ null（その場に立ち止まる） */
  room: Set<number> | null = null;
  /** 歩く向き（0 は立ち止まっている）と、次に向きを考えるまでの時間 */
  private dir: -1 | 0 | 1 = 0;
  private think = 0;

  constructor(
    readonly kind: number,
    public x: number,
    public y: number,
    /** 家の中のマス（この部屋に住んでいる目印） */
    public homeX: number,
    public homeY: number,
  ) {
    this.prevX = x;
    this.prevY = y;
  }

  get centerX(): number {
    return this.x + this.w / 2;
  }

  get centerY(): number {
    return this.y + this.h / 2;
  }

  /** (tx, ty) のマスに体が重なっているか */
  covers(tx: number, ty: number): boolean {
    return tx + 1 > this.x && tx < this.x + this.w && ty + 1 > this.y && ty < this.y + this.h;
  }

  /** その場所へ移す */
  moveTo(x: number, y: number): void {
    this.x = this.prevX = x;
    this.y = this.prevY = y;
    this.vx = this.vy = 0;
  }

  /** 家の中を左右にゆっくり歩き、ときどき立ち止まる。家の外へは出ない */
  update(dt: number, solid: SolidFn, rand: () => number): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.think -= dt;
    if (!this.room) this.dir = 0;
    else if (this.think <= 0) {
      const r = rand();
      this.dir = r < 0.4 ? 0 : r < 0.7 ? -1 : 1;
      this.think = 1 + rand() * 3;
    }
    if (this.dir !== 0 && this.room) {
      // 一歩先が部屋の外なら向きを変える
      const aheadX = Math.floor(this.dir > 0 ? this.x + this.w + 0.1 : this.x - 0.1);
      const feetY = Math.floor(this.y + this.h - 0.5);
      if (!this.room.has(feetY * W + aheadX)) {
        this.dir = this.dir > 0 ? -1 : 1;
        this.think = 1 + rand() * 2;
      }
    }
    if (this.dir !== 0) this.facing = this.dir;
    this.vx = this.dir * RESIDENT_WALK_SPEED;
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    const r = moveBody(this, dt, solid);
    if (r.hitWall) this.dir = 0;
    if (this.onGround) this.walkDistance += Math.abs(this.x - this.prevX);
  }
}
