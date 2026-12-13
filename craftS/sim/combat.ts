// 戦いの自動テスト：本物の Game を、簡単な考えで動く「自動の操作」で動かす。
import { MAX_HEALTH, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { Inventory } from '../src/player/inventory';
import { Player, type PlayerInput } from '../src/player/player';
import { EnemyBody, enemyDef } from '../src/world/enemies';
import { Block } from '../src/world/ids';
import { LADDER_COLUMNS, LEDGE_HEIGHT, LEDGE_WIDTH } from '../src/world/ruins';
import { World } from '../src/world/world';

const DT = 1 / 60;
const GROUND = 100;

/** 画面の座標をそのままマスの座標として扱う */
const VIEW: GameView = { screenToTile: (x, y) => ({ tx: Math.floor(x), ty: Math.floor(y) }), recipeRows: 5 };

/** 毎回の更新で、自動の操作がどう動くかを決める */
interface Control {
  left: boolean;
  right: boolean;
  jump: boolean;
  /** 剣を振る方向のマス（振らなければ null） */
  aim: { x: number; y: number } | null;
}

class BotInput implements GameInput {
  control: Control = { left: false, right: false, jump: false, aim: null };
  private lastJump = false;
  playerInput(): PlayerInput {
    const c = this.control;
    const pressed = c.jump && !this.lastJump;
    this.lastJump = c.jump;
    return { left: c.left, right: c.right, jumpHeld: c.jump, jumpPressed: pressed };
  }
  aim() {
    const a = this.control.aim;
    return a ? { x: a.x, y: a.y, active: true, down: true } : null;
  }
  consumeSlotRequest() {
    return null;
  }
  consumeWheel() {
    return 0;
  }
  consumePanelToggle() {
    return false;
  }
  consumeUiEvents() {
    return [];
  }
  consumeUse() {
    return null;
  }
}

/** 倒れた回数を数える（Game の hurt を包む） */
function watchDeaths(game: Game): { deaths: number; damage: number } {
  const stat = { deaths: 0, damage: 0 };
  const hurt = game.hurt.bind(game);
  game.hurt = (d: number) => {
    stat.damage += Math.min(d, game.health);
    if (game.health - d <= 0) stat.deaths++;
    hurt(d);
  };
  return stat;
}

/** 平らな広場（100マス目から下が石。上は明るい空気） */
function arena(): World {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  return new World(1, fg, bg, new Int16Array(W).fill(GROUND));
}

export interface FightResult {
  /** 全部倒せたか（時間内に、倒れずに） */
  won: boolean;
  seconds: number;
  damage: number;
  deaths: number;
}

/** 剣と鎧を持って、敵 count 体と戦う（敵は少し離れた左右から来る） */
export function fightEnemies(enemyKind: number, count: number, sword: number, armor: number | null, timeLimit = 120): FightResult {
  const inv = new Inventory();
  inv.add(sword, 1);
  inv.armor = armor;
  const world = arena();
  const game = new Game(world, new Player(500, GROUND - 1.75), inv);
  const stat = watchDeaths(game);
  const def = enemyDef(enemyKind)!;
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const dx = side * (8 + i * 1.5);
    const y = def.move === 'fly' ? GROUND - 4 : GROUND - def.h;
    game.enemies.push(new EnemyBody(def, 500 + dx, y, game.rand));
  }
  const input = new BotInput();
  let t = 0;
  while (t < timeLimit && game.enemies.length > 0 && stat.deaths === 0) {
    input.control = fightEnemyControl(game);
    game.tick(DT, input, VIEW, t * 1000);
    t += DT;
  }
  return { won: game.enemies.length === 0 && stat.deaths === 0, seconds: t, damage: stat.damage, deaths: stat.deaths };
}

/** 一番近い敵に近づいて振る。空を飛ぶ敵が上にいれば跳ぶ */
function fightEnemyControl(game: Game): Control {
  const p = game.player;
  let target: EnemyBody | null = null;
  let best = Infinity;
  for (const e of game.enemies) {
    const d = Math.hypot(e.centerX - p.centerX, e.centerY - p.centerY);
    if (d < best) {
      best = d;
      target = e;
    }
  }
  if (!target) return { left: false, right: false, jump: false, aim: null };
  const dx = target.centerX - p.centerX;
  const dy = target.centerY - p.centerY;
  const close = Math.abs(dx) < 2.2;
  return {
    left: !close && dx < 0,
    right: !close && dx > 0,
    jump: dy < -1.2 && Math.abs(dx) < 3,
    aim: Math.abs(dx) < 3.5 ? { x: p.centerX + Math.sign(dx || 1) * 2, y: p.centerY } : null,
  };
}

export interface BossResult {
  /** 何回目の挑戦で倒せたか（倒せなければ null） */
  winOnTry: number | null;
  /** 勝った挑戦の時間 */
  seconds: number;
  /** 挑戦ごとの、番人に与えた割合（0〜1） */
  progress: number[];
  /** 勝った挑戦で受けた傷 */
  damage: number;
}

/**
 * 番人と戦う。倒れたら広間の外から入り直す（番人は満タンに戻る）。
 * 自動の操作：突進が来たら跳んでよける、跳んで来たら離れる、弾が近ければ跳ぶ、それ以外は近づいて振る
 */
export function fightBoss(seed: number, sword: number, armor: number | null, useLedges = true, tries = 8, timeLimit = 300): BossResult {
  const game = Game.newWorld(seed);
  game.inventory.slots[0] = { item: sword, count: 1 };
  game.inventory.select(0);
  game.inventory.armor = armor;
  const stat = watchDeaths(game);
  const hall = game.world.ruins.hall;
  const enter = () => {
    game.player.teleport(hall.x + (game.world.ruins.side < 0 ? hall.w - 3 : 2), hall.y + hall.h - 1.75);
    game.health = MAX_HEALTH;
  };
  const input = new BotInput();
  const progress: number[] = [];
  let clock = 0;
  for (let n = 1; n <= tries; n++) {
    enter();
    const deaths0 = stat.deaths;
    const damage0 = stat.damage;
    let t = 0;
    let lowest = 1;
    while (t < timeLimit && stat.deaths === deaths0 && !game.bossDefeated) {
      input.control = useLedges ? ledgeControl(game) : bossControl(game);
      game.tick(DT, input, VIEW, clock * 1000);
      if (game.boss) lowest = Math.min(lowest, game.boss.health / 1500);
      t += DT;
      clock += DT;
    }
    progress.push(game.bossDefeated ? 1 : 1 - lowest);
    if (game.bossDefeated) return { winOnTry: n, seconds: t, progress, damage: stat.damage - damage0 };
    // 時間切れ・倒れた：倒れていなければ倒れたことにして番人を戻す
    if (stat.deaths === deaths0) game.hurt(game.health);
  }
  return { winOnTry: null, seconds: 0, progress, damage: 0 };
}

/**
 * 足場を使う自動の操作：入口の側のはしごの近くで戦い、番人が「ため」・突進・跳ぶを始めたら、はしごで足場に登る。
 * 番人が休む・弾を撃つ間に下りて、近づいて振る
 */
export let STAY_NEAR_LADDER = 3;
export function setStayNearLadder(n: number): void {
  STAY_NEAR_LADDER = n;
}

function ledgeControl(game: Game): Control {
  const p = game.player;
  const b = game.boss;
  if (!b) return { left: false, right: false, jump: false, aim: null };
  const hall = game.world.ruins.hall;
  const floorY = hall.y + hall.h;
  const ledgeY = floorY - LEDGE_HEIGHT;
  // 入口は世界の内側（遺跡が左寄りなら広間の右）にある。そちら側のはしごを使う
  const rightSide = game.world.ruins.side < 0;
  // はしご（2列）の真ん中のx。足場は壁の側にある
  const ladderMid = rightSide ? hall.x + hall.w - LEDGE_WIDTH - LADDER_COLUMNS / 2 : hall.x + LEDGE_WIDTH + LADDER_COLUMNS / 2;
  const toWall = rightSide ? 1 : -1;
  const bottom = p.y + p.h;
  const onLedge = Math.abs(bottom - ledgeY) < 0.2 && (p.centerX - ladderMid) * toWall > LADDER_COLUMNS / 2 + 0.3;
  const danger = b.state === 'windup' || b.state === 'charge' || b.state === 'jump';
  const dx = b.centerX - p.centerX;
  const dir = Math.sign(dx) || 1;
  const swing = Math.abs(dx) < 3 && Math.abs(b.centerY - p.centerY) < 2.5 ? { x: p.centerX + dir * 2, y: p.centerY } : null;
  if (danger) {
    // 番人が落ちてくるときは、着地に合わせて跳ぶ（ゆれをよける）
    if (b.state === 'jump' && b.vy > 0 && !onLedge && bottom > ledgeY + 1) return { left: false, right: false, jump: true, aim: null };
    if (onLedge) return { left: toWall < 0, right: toWall > 0, jump: false, aim: null };
    const lx = ladderMid - p.centerX;
    // はしごの上の端まで登ったら、壁の方へ歩いて足場に乗る
    if (bottom <= ledgeY + 0.3 && Math.abs(lx) < 2) return { left: toWall < 0, right: toWall > 0, jump: true, aim: null };
    if (Math.abs(lx) > 0.25) return { left: lx < 0, right: lx > 0, jump: false, aim: swing };
    return { left: false, right: false, jump: true, aim: null };
  }
  // 石の弾が0.6秒以内に当たりそうなら跳ぶ（足場の上でも）
  const threat = game.shots.some((s) => {
    for (let t = 0; t <= 0.6; t += 0.05) {
      if (Math.abs(s.x + s.vx * t - p.centerX) < 0.8 && Math.abs(s.y + s.vy * t - p.centerY) < 1.2) return true;
    }
    return false;
  });
  // 番人が石を構えていて、もうすぐ撃つなら、撃つのに合わせて跳ぶ
  const soon = b.nextShotIn !== null && b.nextShotIn < 0.12;
  if ((threat || soon) && p.onGround) return { left: false, right: false, jump: true, aim: swing };
  // 安全になったら、足場の内側の端から飛び降りる（はしごを通って下りる）
  if (onLedge) return { left: toWall > 0, right: toWall < 0, jump: false, aim: swing };
  // 安全な間：番人に近づいて振る。はしごから離れすぎない（STAY_NEAR_LADDER マスまで）
  const want = b.centerX - dir * 1.8;
  const limit = ladderMid - toWall * STAY_NEAR_LADDER;
  const goal = toWall > 0 ? Math.max(want, limit) : Math.min(want, limit);
  const gx = goal - p.centerX;
  const move = Math.abs(gx) > 0.3;
  return { left: move && gx < 0, right: move && gx > 0, jump: false, aim: swing };
}

function bossControl(game: Game): Control {
  const p = game.player;
  const b = game.boss;
  if (!b) return { left: false, right: false, jump: false, aim: null };
  const dx = b.centerX - p.centerX;
  const dir = Math.sign(dx) || 1;
  const away = { left: dir > 0, right: dir < 0 };
  // 弾が近づいていれば跳ぶ
  const shotNear = game.shots.some((s) => Math.hypot(s.x - p.centerX, s.y - p.centerY) < 3 && (s.x - p.centerX) * s.vx < 0);
  if (b.state === 'charge') {
    const coming = Math.sign(b.vx) === -dir;
    return { left: false, right: false, jump: coming && Math.abs(dx) < 5, aim: null };
  }
  if (b.state === 'jump') return { ...away, jump: false, aim: null };
  const close = Math.abs(dx) < 2;
  return {
    left: !close && dx < 0,
    right: !close && dx > 0,
    jump: shotNear,
    aim: Math.abs(dx) < 3.2 ? { x: p.centerX + dir * 2, y: p.centerY } : null,
  };
}
