// 落とし物の袋。倒れたときに素材の半分を入れてその場に残す。前景のマスとは別に、位置と中身を持つ。
import { GRAVITY, MAX_FALL_SPEED } from '../config';
import { type Body, type SolidFn, moveBody } from '../physics/collision';

export const DROP_BAG_SIZE = 0.75;

export interface BagStack {
  item: number;
  count: number;
}

export class DropBag implements Body {
  readonly w = DROP_BAG_SIZE;
  readonly h = DROP_BAG_SIZE;
  vx = 0;
  vy = 0;
  onGround = false;

  constructor(
    public x: number,
    public y: number,
    public items: BagStack[],
  ) {}

  update(dt: number, solid: SolidFn): void {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    moveBody(this, dt, solid, false);
  }

  overlaps(b: { x: number; y: number; w: number; h: number }): boolean {
    return this.x < b.x + b.w && this.x + this.w > b.x && this.y < b.y + b.h && this.y + this.h > b.y;
  }
}
