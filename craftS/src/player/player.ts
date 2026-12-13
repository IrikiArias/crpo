// プレイヤーの状態と動き
import {
  AIR_ACCEL,
  COYOTE_TIME,
  GRAVITY,
  GROUND_ACCEL,
  JUMP_BUFFER,
  JUMP_CUT,
  JUMP_HEIGHT,
  LADDER_CLIMB_SPEED,
  LADDER_SLIDE_SPEED,
  MAX_FALL_SPEED,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  WALK_SPEED,
} from '../config';
import { type Body, type MoveResult, type SolidFn, moveBody } from '../physics/collision';

export interface PlayerInput {
  left: boolean;
  right: boolean;
  jumpHeld: boolean;
  /** この更新でジャンプボタンが押されたか */
  jumpPressed: boolean;
}

export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);

function approach(v: number, target: number, step: number): number {
  if (v < target) return Math.min(v + step, target);
  if (v > target) return Math.max(v - step, target);
  return v;
}

export class Player implements Body {
  readonly w = PLAYER_WIDTH;
  readonly h = PLAYER_HEIGHT;
  vx = 0;
  vy = 0;
  onGround = false;
  /** 1 = 右向き、-1 = 左向き */
  facing: 1 | -1;
  /** 前回の更新の位置（描画の補間に使う） */
  prevX: number;
  prevY: number;
  /** 地面を歩いた距離（歩きの絵のコマ送りに使う） */
  walkDistance = 0;
  private coyote = 0;
  private jumpBuffer = 0;
  private rising = false;
  /** 空中で一番高かった位置 */
  private airTopY: number;

  constructor(
    public x: number,
    public y: number,
    facing: 1 | -1 = 1,
  ) {
    this.facing = facing;
    this.prevX = x;
    this.prevY = y;
    this.airTopY = y;
  }

  get centerX(): number {
    return this.x + this.w / 2;
  }

  get centerY(): number {
    return this.y + this.h / 2;
  }

  /** 体が登れるマス（はしご）に重なっているか */
  onLadder(climbable: SolidFn | null): boolean {
    if (!climbable) return false;
    const x0 = Math.floor(this.x + 0.01);
    const x1 = Math.floor(this.x + this.w - 0.01);
    const y0 = Math.floor(this.y + 0.01);
    const y1 = Math.floor(this.y + this.h - 0.01);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (climbable(tx, ty)) return true;
    return false;
  }

  update(dt: number, input: PlayerInput, solid: SolidFn, climbable: SolidFn | null = null): MoveResult & { fallDistance: number } {
    this.prevX = this.x;
    this.prevY = this.y;

    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir !== 0) this.facing = dir > 0 ? 1 : -1;
    const accel = this.onGround ? GROUND_ACCEL : AIR_ACCEL;
    this.vx = approach(this.vx, dir * WALK_SPEED, accel * dt);

    this.coyote = this.onGround ? COYOTE_TIME : this.coyote - dt;
    this.jumpBuffer = input.jumpPressed ? JUMP_BUFFER : this.jumpBuffer - dt;
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vy = -JUMP_SPEED;
      this.rising = true;
      this.jumpBuffer = 0;
      this.coyote = 0;
      this.onGround = false;
    }
    // 早く離すと低く跳ぶ
    if (this.rising && !input.jumpHeld && this.vy < 0) {
      this.vy *= JUMP_CUT;
      this.rising = false;
    }
    if (this.vy >= 0) this.rising = false;

    const ladder = this.onLadder(climbable);
    if (ladder) {
      // はしご：ジャンプを押している間は登り、離すとゆっくり降りる。落ちた高さは数え直す
      this.vy = input.jumpHeld ? -LADDER_CLIMB_SPEED : LADDER_SLIDE_SPEED;
      this.rising = false;
      this.airTopY = this.y;
    } else {
      this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    }
    // 空中で一番高かった位置を覚えておき、着地したときの落ちた高さを出す
    this.airTopY = this.onGround ? this.y : Math.min(this.airTopY, this.y);
    const result = moveBody(this, dt, solid);
    if (this.onGround) this.walkDistance += Math.abs(this.x - this.prevX);
    let fallDistance = 0;
    if (result.landed) fallDistance = this.y - this.airTopY;
    if (this.onGround) this.airTopY = this.y;
    return { ...result, fallDistance };
  }

  /** その場所へ移す（復活など） */
  teleport(x: number, y: number): void {
    this.x = this.prevX = x;
    this.y = this.prevY = y;
    this.vx = this.vy = 0;
    this.airTopY = y;
    this.onGround = false;
  }
}
