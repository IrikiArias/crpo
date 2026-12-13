// 敵の定義表と、敵・弾・ボス（古代の番人）の動き。
// 敵は保存しない（読み込み直すといなくなる）。
import { BOSS_HEALTH, BOSS_SHOT_DELAY, BOSS_SHOT_SPEED, BOSS_WINDUP, CRYSTAL_LAYER_BOTTOM, DIRT_LAYER_BOTTOM, GRAVITY, MAX_FALL_SPEED, SHOT_LIFE, STONE_LAYER_BOTTOM } from '../config';
import { PAL } from '../palette';
import { type Body, type SolidFn, moveBody } from '../physics/collision';
import { Enemy, Item } from './ids';
import type { Rect } from './ruins';

/** 動き方：跳ねる・飛ぶ・歩く */
export type EnemyMove = 'hop' | 'fly' | 'walk';
/** 出る層 */
export type EnemyLayer = 'dirt' | 'stone' | 'crystal' | 'lava' | 'ruins';

export interface EnemyDrop {
  item: number;
  min: number;
  max: number;
}

export interface EnemyDef {
  id: number;
  name: string;
  health: number;
  /** 触れたときに与える傷 */
  damage: number;
  move: EnemyMove;
  /** 当たりの大きさ（マス） */
  w: number;
  h: number;
  /** 動く速さ（マス/秒） */
  speed: number;
  /** 歩く敵が、壁にぶつかったら跳ぶか */
  jumps: boolean;
  layer: EnemyLayer;
  drops: readonly EnemyDrop[];
  /** 弾を撃つなら、その傷・速さ・間隔 */
  shot: { damage: number; speed: number; interval: number } | null;
  /** 明・中・暗の3色（絵と破片の色） */
  colors: readonly [string, string, string];
}

const coins = (min: number, max: number): EnemyDrop => ({ item: Item.Coin, min, max });

export const ENEMIES: readonly EnemyDef[] = [
  { id: Enemy.Mud, name: 'どろだま', health: 20, damage: 8, move: 'hop', w: 0.9, h: 0.75, speed: 3.5, jumps: false, layer: 'dirt', drops: [coins(1, 2)], shot: null, colors: [PAL.dirtLight, PAL.dirtMid, PAL.dirtDark] },
  { id: Enemy.Bat, name: '石こうもり', health: 28, damage: 12, move: 'fly', w: 0.9, h: 0.7, speed: 4, jumps: false, layer: 'stone', drops: [coins(2, 3)], shot: null, colors: [PAL.stoneLight, PAL.stoneMid, PAL.stoneDark] },
  {
    id: Enemy.Crab,
    name: '結晶はさみ',
    health: 60,
    damage: 20,
    move: 'walk',
    w: 1.2,
    h: 0.9,
    speed: 3,
    jumps: true,
    layer: 'crystal',
    drops: [coins(3, 5), { item: Item.Gem, min: 0, max: 1 }],
    shot: null,
    colors: [PAL.crystalLight, PAL.crystalMid, PAL.crystalDark],
  },
  { id: Enemy.FireSpirit, name: '火の精', health: 90, damage: 28, move: 'fly', w: 0.9, h: 0.9, speed: 3, jumps: false, layer: 'lava', drops: [coins(4, 7)], shot: { damage: 20, speed: 7, interval: 3 }, colors: [PAL.yellow, PAL.copper, PAL.red] },
  { id: Enemy.Guard, name: '遺跡の番兵', health: 140, damage: 35, move: 'walk', w: 0.8, h: 1.9, speed: 2.5, jumps: false, layer: 'ruins', drops: [coins(6, 10)], shot: null, colors: [PAL.ruinLight, PAL.ruinMid, PAL.ruinDark] },
];

export function enemyDef(id: number): EnemyDef | null {
  return ENEMIES[id] ?? null;
}

/** その高さの層（遺跡は別に調べる） */
export function layerAt(y: number): EnemyLayer {
  if (y < DIRT_LAYER_BOTTOM) return 'dirt';
  if (y < STONE_LAYER_BOTTOM) return 'stone';
  if (y < CRYSTAL_LAYER_BOTTOM) return 'crystal';
  return 'lava';
}

export function enemyForLayer(layer: EnemyLayer): EnemyDef | null {
  return ENEMIES.find((e) => e.layer === layer) ?? null;
}

/** 弾（火の玉・石の弾）。ブロックに当たると消える */
export class Shot {
  life = SHOT_LIFE;
  dead = false;
  readonly r = 0.25;
  constructor(
    public x: number,
    public y: number,
    public vx: number,
    public vy: number,
    readonly damage: number,
    /** 絵の種類 */
    readonly art: 'fire' | 'stone',
  ) {}

  update(dt: number, solid: SolidFn): void {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.life -= dt;
    if (this.life <= 0 || solid(Math.floor(this.x), Math.floor(this.y))) this.dead = true;
  }

  hits(b: { x: number; y: number; w: number; h: number }): boolean {
    return this.x + this.r > b.x && this.x - this.r < b.x + b.w && this.y + this.r > b.y && this.y - this.r < b.y + b.h;
  }
}

/** 敵とボスが共通に持つ、剣で当たったときの様子 */
export interface Hittable {
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
  health: number;
  flash: number;
}

/** 世界にいる敵1体 */
export class EnemyBody implements Body, Hittable {
  readonly w: number;
  readonly h: number;
  vx = 0;
  vy = 0;
  onGround = false;
  facing: 1 | -1 = 1;
  prevX: number;
  prevY: number;
  health: number;
  /** 白く点滅している残り時間 */
  flash = 0;
  /** 飛ばされている間は自分で動かない */
  stun = 0;
  /** 絵のコマを進める時間 */
  anim = 0;
  private timer = 0;
  private shotTimer: number;

  constructor(
    readonly def: EnemyDef,
    public x: number,
    public y: number,
    rand: () => number,
  ) {
    this.w = def.w;
    this.h = def.h;
    this.prevX = x;
    this.prevY = y;
    this.health = def.health;
    this.timer = rand();
    this.shotTimer = (def.shot?.interval ?? 0) * (0.5 + rand());
  }

  get centerX(): number {
    return this.x + this.w / 2;
  }

  get centerY(): number {
    return this.y + this.h / 2;
  }

  /** 剣で当たった：傷を受け、点滅し、少し後ろへ飛ぶ */
  knock(dir: 1 | -1, speed: number): void {
    this.vx = dir * speed;
    this.vy = this.def.move === 'fly' ? -2 : -5;
    this.stun = 0.3;
  }

  /** 1回分動く。撃った弾があれば返す */
  update(dt: number, target: { x: number; y: number }, solid: SolidFn, rand: () => number): Shot | null {
    this.prevX = this.x;
    this.prevY = this.y;
    this.anim += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.stun = Math.max(0, this.stun - dt);
    const dx = target.x - this.centerX;
    const dy = target.y - this.centerY;
    const dir: 1 | -1 = dx >= 0 ? 1 : -1;
    if (this.stun <= 0 && Math.abs(dx) > 0.2) this.facing = dir;
    const d = this.def;
    if (d.move === 'fly') {
      if (this.stun <= 0) {
        const len = Math.hypot(dx, dy) || 1;
        const wob = Math.sin(this.anim * 5) * 0.8;
        this.vx += ((dx / len) * d.speed - this.vx) * Math.min(1, dt * 3);
        this.vy += ((dy / len) * d.speed + wob - this.vy) * Math.min(1, dt * 3);
      } else this.vy *= 0.95;
      moveBody(this, dt, solid, false);
    } else {
      if (d.move === 'hop') {
        if (this.onGround && this.stun <= 0) {
          this.vx = 0;
          this.timer -= dt;
          if (this.timer <= 0) {
            this.vy = -11;
            this.vx = dir * d.speed;
            this.onGround = false;
            this.timer = 0.7 + rand() * 0.7;
          }
        }
      } else if (this.stun <= 0) {
        this.vx = Math.abs(dx) > 0.3 ? dir * d.speed : 0;
      }
      this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
      const wasGround = this.onGround;
      const r = moveBody(this, dt, solid);
      if (r.hitWall && wasGround && d.jumps) this.vy = -12;
    }
    // 弾を撃つ（近くにいるとき）
    if (d.shot && Math.hypot(dx, dy) < 16) {
      this.shotTimer -= dt;
      if (this.shotTimer <= 0) {
        this.shotTimer = d.shot.interval * (0.8 + rand() * 0.4);
        const len = Math.hypot(dx, dy) || 1;
        return new Shot(this.centerX, this.centerY, (dx / len) * d.shot.speed, (dy / len) * d.shot.speed, d.shot.damage, 'fire');
      }
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// ボス「古代の番人」

export const BOSS_NAME = '古代の番人';
/** ボスの技ごとの傷 */
export const BOSS_DAMAGE = { charge: 40, shot: 25, land: 35 } as const;

/** 石の弾の構えの長さ（秒） */
const SHOOT_TIME = 1.2;

type BossState = 'sleep' | 'rest' | 'windup' | 'charge' | 'shoot' | 'jump';

export class Boss implements Body, Hittable {
  readonly w = 2;
  readonly h = 3;
  vx = 0;
  vy = 0;
  onGround = false;
  facing: 1 | -1 = -1;
  prevX: number;
  prevY: number;
  health = BOSS_HEALTH;
  flash = 0;
  anim = 0;
  state: BossState = 'sleep';
  private timer = 0;
  private next = 0;
  /** 「ため」のあとに出す技 */
  pending: 'charge' | 'jump' = 'charge';
  /** 跳んで着地したか（この更新で） */
  landed = false;

  constructor(
    public x: number,
    public y: number,
    /** 広間（この中から出ない） */
    readonly hall: Rect,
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

  get awake(): boolean {
    return this.state !== 'sleep';
  }

  /** 体力が半分を切ると速くなる */
  get enraged(): boolean {
    return this.health < BOSS_HEALTH / 2;
  }

  wake(): void {
    if (this.state === 'sleep') {
      this.state = 'rest';
      this.timer = 1;
    }
  }

  /** 1回分動く。撃った弾を返す */
  update(dt: number, target: { x: number; y: number }, solid: SolidFn, rand: () => number): Shot[] {
    this.prevX = this.x;
    this.prevY = this.y;
    this.flash = Math.max(0, this.flash - dt);
    this.landed = false;
    const shots: Shot[] = [];
    const fast = this.enraged ? 1.5 : 1;
    const dx = target.x - this.centerX;
    if (this.state !== 'sleep') this.anim += dt * fast;
    this.timer -= dt * fast;
    switch (this.state) {
      case 'sleep':
        this.vx = 0;
        break;
      case 'rest':
        this.vx = 0;
        this.facing = dx >= 0 ? 1 : -1;
        if (this.timer <= 0) {
          // 突進・石の弾・跳んで着地を順にまぜて選ぶ
          const pick = (this.next + randChoice(rand)) % 3;
          this.next = pick + 1;
          if (pick === 1) {
            // 石の弾：構えてから少し待って撃つ（よける間をあたえる）
            this.state = 'shoot';
            this.timer = SHOOT_TIME;
          } else {
            // 突進と跳んで着地の前には、その場で身をふるわせて「ため」る（よける合図）
            this.state = 'windup';
            // 「ため」の長さは怒っても変えない（タイマーは怒ると1.5倍速で減るので、その分のばす）
            this.timer = BOSS_WINDUP * fast;
            this.pending = pick === 0 ? 'charge' : 'jump';
          }
        }
        break;
      case 'windup':
        this.vx = 0;
        if (this.timer <= 0 && this.pending === 'charge') {
          this.state = 'charge';
          this.timer = 1.6;
        } else if (this.timer <= 0) {
          this.state = 'jump';
          this.vy = -17;
          this.vx = clamp(dx / 1.2, -8, 8);
          this.onGround = false;
        }
        break;
      case 'charge':
        this.vx = this.facing * 8 * fast;
        if (this.timer <= 0) this.rest();
        break;
      case 'shoot':
        this.vx = 0;
        // 構えて BOSS_SHOT_DELAY 秒で撃つ。体力が半分を切ると、少しあとにもう1回撃つ
        if (this.crossed(SHOOT_TIME - BOSS_SHOT_DELAY, dt * fast)) shots.push(...this.fire(target));
        if (this.enraged && this.crossed(0.4, dt * fast)) shots.push(...this.fire(target));
        if (this.timer <= 0) this.rest();
        break;
      case 'jump':
        break;
    }
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    const wasGround = this.onGround;
    const r = moveBody(this, dt, solid, false);
    if (this.state === 'charge' && r.hitWall) this.rest();
    if (this.state === 'jump' && this.onGround && !wasGround) {
      this.landed = true;
      this.vx = 0;
      this.rest();
    }
    // 広間から出ない
    const minX = this.hall.x;
    const maxX = this.hall.x + this.hall.w - this.w;
    if (this.x < minX || this.x > maxX) {
      this.x = clamp(this.x, minX, maxX);
      if (this.state === 'charge') this.rest();
    }
    return shots;
  }

  /** 石の弾を撃つ場所（頭の上。構えている間はここに石が浮かぶ） */
  get muzzle(): { x: number; y: number } {
    return { x: this.centerX, y: this.y - 0.4 };
  }

  /** 石の弾を構えている間、次に撃つまでの秒数（構えていなければ null）。構えている間は頭の上に石を描く */
  get nextShotIn(): number | null {
    if (this.state !== 'shoot') return null;
    const fast = this.enraged ? 1.5 : 1;
    const first = this.timer - (SHOOT_TIME - BOSS_SHOT_DELAY);
    if (first > 0) return first / fast;
    if (this.enraged && this.timer > 0.4) return (this.timer - 0.4) / fast;
    return null;
  }

  /** この更新でタイマーが t を下回ったか */
  private crossed(t: number, step: number): boolean {
    return this.timer <= t && this.timer + step > t;
  }

  private rest(): void {
    this.state = 'rest';
    this.timer = 0.9;
  }

  /** プレイヤーの方へ3方向に石の弾を撃つ */
  private fire(target: { x: number; y: number }): Shot[] {
    const { x: sx, y: sy } = this.muzzle;
    const a = Math.atan2(target.y - sy, target.x - sx);
    return [-0.3, 0, 0.3].map((da) => new Shot(sx, sy, Math.cos(a + da) * BOSS_SHOT_SPEED, Math.sin(a + da) * BOSS_SHOT_SPEED, BOSS_DAMAGE.shot, 'stone'));
  }
}

function randChoice(rand: () => number): number {
  return rand() < 0.5 ? 0 : 1;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
