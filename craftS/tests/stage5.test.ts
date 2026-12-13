import { describe, expect, it } from 'vitest';
import {
  BOSS_CORE_DROP,
  BOSS_HEALTH,
  FALL_DAMAGE_PER_TILE,
  FALL_SAFE_DISTANCE,
  HALL_HEIGHT,
  HALL_WIDTH,
  INVENTORY_SLOTS,
  LAVA_DAMAGE,
  MAX_HEALTH,
  PLAYER_INVULN,
  RUINS_HEIGHT,
  RUINS_WIDTH,
  WORLD_HEIGHT as H,
  WORLD_WIDTH as W,
} from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { Inventory } from '../src/player/inventory';
import { Player } from '../src/player/player';
import { compressBytes, decodeSave, encodeSave } from '../src/save/save';
import { blockDef } from '../src/world/blocks';
import { ENEMIES, EnemyBody, enemyDef } from '../src/world/enemies';
import { generateWorld } from '../src/world/generate';
import { Block, Enemy, Furniture, Item, Resident, Wall } from '../src/world/ids';
import { isTool, itemDef } from '../src/world/items';
import { RECIPES, availableRecipes, recipesTaughtBy } from '../src/world/recipes';
import { LADDER_COLUMNS, LEDGE_HEIGHT, LEDGE_WIDTH, buildRuins, hallLedges, inRect, ruinsLayout } from '../src/world/ruins';
import { World, createWorld } from '../src/world/world';

const GROUND = 100;
const dt = 1 / 60;

/** 100マス目から下が石の、平らな世界（壁なし） */
function flatWorld(seed = 1): World {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  return new World(seed, fg, bg, new Int16Array(W).fill(GROUND));
}

function flatGame(px = 80, item: number = Item.WoodSword): Game {
  const inv = new Inventory();
  inv.add(item, 1);
  return new Game(flatWorld(), new Player(px + 0.125, GROUND - 1.75), inv);
}

interface FakeOpts {
  aim?: { x: number; y: number; active: boolean; down: boolean } | null;
  use?: { x: number; y: number; touch: boolean } | null;
}

function fakeInput(opts: FakeOpts = {}): GameInput {
  let use = opts.use ?? null;
  return {
    playerInput: () => ({ left: false, right: false, jumpHeld: false, jumpPressed: false }),
    aim: () => opts.aim ?? null,
    consumeSlotRequest: () => null,
    consumeWheel: () => 0,
    consumePanelToggle: () => false,
    consumeUiEvents: () => [],
    consumeUse: () => {
      const u = use;
      use = null;
      return u;
    },
  };
}
const view: GameView = { screenToTile: (x, y) => ({ tx: Math.floor(x), ty: Math.floor(y) }), recipeRows: 5 };

function run(game: Game, ticks: number, input: GameInput = fakeInput()): void {
  for (let i = 0; i < ticks; i++) game.tick(dt, input, view, 0);
}

/** プレイヤーの横に、地面に立った敵を置く（dx はプレイヤーの中心からの距離） */
function putEnemy(game: Game, kind: number, dx: number): EnemyBody {
  const def = enemyDef(kind)!;
  const p = game.player;
  const e = new EnemyBody(def, p.centerX + dx - def.w / 2, GROUND - def.h, game.rand);
  game.enemies.push(e);
  return e;
}

/** 地面の上に家を建てる（stage4 のテストと同じ形）。内側は x0〜x0+11 */
function buildHouse(w: World, x0: number): void {
  const top = GROUND - 8;
  for (let x = x0 - 1; x <= x0 + 12; x++) w.setFg(x, top, Block.StoneBrick);
  for (let y = top; y < GROUND; y++) {
    w.setFg(x0 - 1, y, Block.StoneBrick);
    w.setFg(x0 + 12, y, Block.StoneBrick);
  }
  for (let y = top + 1; y < GROUND; y++) for (let x = x0; x <= x0 + 11; x++) w.setBg(x, y, Wall.Wood);
  for (let y = GROUND - 3; y < GROUND; y++) w.setFg(x0 - 1, y, Block.Air);
  w.setFurniture(Furniture.DoorClosed, x0 - 1, GROUND - 3);
  w.setFg(x0 + 3, GROUND - 4, Block.Torch);
  w.setFurniture(Furniture.Workbench, x0 + 7, GROUND - 1);
  w.lights.flush();
}

describe('剣', () => {
  it('剣と鎧は定義表どおりで、道具として倒れても失わない', () => {
    const swords = [Item.WoodSword, Item.CopperSword, Item.IronSword, Item.SilverSword, Item.MithrilSword, Item.LegendSword];
    expect(swords.map((i) => itemDef(i)!.weapon!.damage)).toEqual([8, 12, 18, 26, 36, 55]);
    expect(swords.map((i) => itemDef(i)!.weapon!.interval)).toEqual([0.45, 0.42, 0.4, 0.38, 0.35, 0.32]);
    const armors = [Item.CopperArmor, Item.IronArmor, Item.SilverArmor, Item.MithrilArmor, Item.LegendArmor];
    expect(armors.map((i) => itemDef(i)!.armor)).toEqual([2, 4, 7, 11, 16]);
    for (const i of [...swords, ...armors]) expect(isTool(i)).toBe(true);
    expect(isTool(Item.EarthCore)).toBe(false);
  });

  it('木の剣・銅の剣は作業台で、鉄・銀の剣と鎧は鍛冶屋がいるときだけ金床で作れる', () => {
    const wb = new Set([Furniture.Workbench]);
    const anvil = new Set([Furniture.Anvil]);
    const has = (list: typeof RECIPES, item: number) => list.some((r) => r.result === item);
    expect(has(availableRecipes(wb), Item.WoodSword)).toBe(true);
    expect(has(availableRecipes(wb), Item.CopperSword)).toBe(true);
    expect(has(availableRecipes(anvil), Item.IronSword)).toBe(false);
    expect(has(availableRecipes(anvil, new Set([Resident.Smith])), Item.IronSword)).toBe(true);
    expect(has(availableRecipes(anvil, new Set([Resident.Smith])), Item.CopperArmor)).toBe(true);
    // 鍛冶屋の「増えたレシピ」に剣と鎧も並ぶ
    const taught = recipesTaughtBy(Resident.Smith).map((r) => r.result);
    expect(taught).toEqual(expect.arrayContaining([Item.IronSword, Item.SilverSword, Item.MithrilSword, Item.CopperArmor, Item.MithrilArmor]));
    // 伝説の剣と鎧は地の核と魔法の台で作れる（鍛冶屋は要らない）
    const magic = availableRecipes(new Set([Furniture.MagicTable]));
    const legend = magic.find((r) => r.result === Item.LegendSword)!;
    expect(legend.ingredients).toEqual([
      { item: Item.EarthCore, count: 3 },
      { item: Item.MithrilBar, count: 10 },
    ]);
    expect(magic.find((r) => r.result === Item.LegendArmor)!.ingredients[0]).toEqual({ item: Item.EarthCore, count: 2 });
  });

  it('振ると前の敵に当たり、後ろの敵には当たらない。当たった敵は後ろへ飛ぶ', () => {
    const game = flatGame();
    const front = putEnemy(game, Enemy.Crab, 1.5);
    const back = putEnemy(game, Enemy.Crab, -1.5);
    expect(game.trySwing(1)).toBe(true);
    expect(front.health).toBe(60 - 8);
    expect(back.health).toBe(60);
    expect(front.vx).toBeGreaterThan(0);
    expect(front.flash).toBeGreaterThan(0);
  });

  it('1回の振りで同じ敵には1回だけ当たり、振る間隔より早くは振れない', () => {
    const game = flatGame();
    const e = putEnemy(game, Enemy.Guard, 1.5);
    const aimRight = fakeInput({ aim: { x: game.player.centerX + 3, y: GROUND - 1, active: true, down: true } });
    run(game, 1, aimRight);
    expect(e.health).toBe(140 - 8);
    // 振っている間（0.18秒）続けて範囲にいても、もう当たらない
    run(game, 10, aimRight);
    expect(e.health).toBe(140 - 8);
    // 間隔（0.45秒）がたてば、押し続けている間また振る（飛ばされた敵を前に戻しておく）
    e.x = game.player.centerX + 1.5 - e.w / 2;
    e.vx = 0;
    run(game, 25, aimRight);
    expect(e.health).toBe(140 - 16);
  });

  it('強い剣ほど早く倒せる', () => {
    const swingsToKill = (sword: number) => {
      const game = flatGame(80, sword);
      const e = putEnemy(game, Enemy.Crab, 1.5);
      let n = 0;
      while (game.enemies.includes(e) && n < 100) {
        e.x = game.player.centerX + 1.5 - e.w / 2;
        (game as unknown as { swingCooldown: number }).swingCooldown = 0;
        game.trySwing(1);
        n++;
      }
      return n;
    };
    expect(swingsToKill(Item.WoodSword)).toBe(8);
    expect(swingsToKill(Item.IronSword)).toBe(4);
    expect(swingsToKill(Item.MithrilSword)).toBe(2);
  });

  it('剣を持っているとき、スマホの短いタップは「使う」にならない', () => {
    const game = flatGame(80);
    game.world.setFurniture(Furniture.DoorClosed, 82, GROUND - 3);
    run(game, 1, fakeInput({ use: { x: 82, y: GROUND - 2, touch: true } }));
    expect(game.world.getFg(82, GROUND - 3)).toBe(Block.DoorClosedBase);
    // PC の右クリックなら使える
    run(game, 1, fakeInput({ use: { x: 82, y: GROUND - 2, touch: false } }));
    expect(game.world.getFg(82, GROUND - 3)).toBe(Block.DoorOpenBase);
  });
});

describe('敵を倒す', () => {
  it('倒すとコインが持ち物に入り、入りきらない分は落とし物の袋になる', () => {
    const game = flatGame();
    const e = putEnemy(game, Enemy.Mud, 1.5);
    e.health = 1;
    game.trySwing(1);
    expect(game.enemies).not.toContain(e);
    const coins = game.inventory.count(Item.Coin);
    expect(coins).toBeGreaterThanOrEqual(1);
    expect(coins).toBeLessThanOrEqual(2);

    // 持ち物がいっぱいなら袋になる
    const full = flatGame();
    for (let i = 1; i < INVENTORY_SLOTS; i++) full.inventory.slots[i] = { item: Item.Torch, count: 999 };
    const e2 = putEnemy(full, Enemy.Bat, 1.5);
    e2.health = 1;
    full.trySwing(1);
    expect(full.inventory.count(Item.Coin)).toBe(0);
    expect(full.bags.length).toBe(1);
    expect(full.bags[0].items[0].item).toBe(Item.Coin);
  });

  it('敵の定義表：層ごとに1種類、体力と傷は仕様どおり', () => {
    expect(ENEMIES.map((e) => e.layer)).toEqual(['dirt', 'stone', 'crystal', 'lava', 'ruins']);
    expect(ENEMIES.map((e) => [e.health, e.damage])).toEqual([
      [20, 8],
      [28, 12],
      [60, 20],
      [90, 28],
      [140, 35],
    ]);
    expect(enemyDef(Enemy.FireSpirit)!.shot).not.toBeNull();
  });
});

describe('鎧と傷', () => {
  it('鎧の枠に置くと着て、守りの数だけ敵の傷が減る（最低1）。落下と溶岩は減らない', () => {
    const game = flatGame();
    const inv = game.inventory;
    inv.add(Item.IronArmor, 1);
    // 持ち上げて鎧の枠に置く
    inv.clickSlot(inv.slots.findIndex((s) => s?.item === Item.IronArmor));
    inv.clickArmor();
    expect(inv.armor).toBe(Item.IronArmor);
    expect(inv.count(Item.IronArmor)).toBe(0);
    expect(inv.defense).toBe(4);

    game.hurtByEnemy(20, game.player.centerX + 1);
    expect(game.health).toBe(MAX_HEALTH - 16);
    // 0.8秒の間は傷を受けない
    expect(game.hurtByEnemy(20, game.player.centerX + 1)).toBe(false);
    expect(game.invuln).toBeCloseTo(PLAYER_INVULN);
    // 飛ばされる向き（敵と反対）
    expect(game.player.vx).toBeLessThan(0);
    game.invuln = 0;
    game.hurtByEnemy(3, game.player.centerX + 1);
    expect(game.health).toBe(MAX_HEALTH - 17);

    // 落下と溶岩の傷は鎧で減らない
    game.health = MAX_HEALTH;
    game.hurt(LAVA_DAMAGE);
    expect(game.health).toBe(MAX_HEALTH - LAVA_DAMAGE);
    expect(FALL_DAMAGE_PER_TILE * 2).toBe(20);
    expect(FALL_SAFE_DISTANCE).toBeGreaterThan(0);

    // 何も持たずに鎧の枠を押すと外れて持ち物に戻る
    inv.clickArmor();
    expect(inv.armor).toBeNull();
    expect(inv.count(Item.IronArmor)).toBe(1);
  });

  it('鎧でない物は鎧の枠に置けない。倒れても鎧はそのまま', () => {
    const game = flatGame();
    const inv = game.inventory;
    inv.add(Item.Stone, 10);
    inv.clickSlot(inv.slots.findIndex((s) => s?.item === Item.Stone));
    inv.clickArmor();
    expect(inv.armor).toBeNull();
    inv.returnHeld();
    inv.armor = Item.SilverArmor;
    game.hurt(MAX_HEALTH);
    expect(inv.armor).toBe(Item.SilverArmor);
  });

  it('敵に触れると傷を受ける', () => {
    const game = flatGame();
    putEnemy(game, Enemy.Mud, 0);
    run(game, 1);
    expect(game.health).toBe(MAX_HEALTH - 8);
  });
});

describe('敵の出る条件', () => {
  const game = Game.newWorld(2024);
  const w = game.world;

  /** 条件に合う暗い空気のマス（下が通れないブロック）を探す */
  function findDarkFloor(y0: number, y1: number): { x: number; y: number } {
    for (let y = y0; y < y1; y++) {
      for (let x = 20; x < W - 20; x++) {
        if (inRect(w.ruins.rect, x, y)) continue;
        if (w.getFg(x, y) === Block.Air && w.getFg(x, y - 1) === Block.Air && w.getFg(x - 1, y) === Block.Air && w.getFg(x + 1, y) === Block.Air && w.isSolid(x, y + 1) && w.lightAt(x, y) <= 3 && y > w.surfaceAt(x) + 12) return { x, y };
      }
    }
    throw new Error('見つからない');
  }

  it('層ごとの敵が出る', () => {
    const dirt = findDarkFloor(118, 140);
    expect(game.spawnAt(dirt.x, dirt.y)?.def.id).toBe(Enemy.Mud);
    const stone = findDarkFloor(190, 240);
    expect(game.spawnAt(stone.x, stone.y)?.def.id).toBe(Enemy.Bat);
    const crystal = findDarkFloor(290, 340);
    expect(game.spawnAt(crystal.x, crystal.y)?.def.id).toBe(Enemy.Crab);
    const lava = findDarkFloor(380, 430);
    expect(game.spawnAt(lava.x, lava.y)?.def.id).toBe(Enemy.FireSpirit);
  });

  it('地上・地表近くには出ない', () => {
    const x = 500;
    const s = w.surfaceAt(x);
    expect(game.spawnAt(x, s - 3)).toBeNull();
    expect(game.spawnAt(x, s + 5)).toBeNull();
  });

  it('たいまつで照らした所には出ない', () => {
    const t = findDarkFloor(190, 240);
    expect(game.spawnAt(t.x, t.y)).not.toBeNull();
    w.setFg(t.x, t.y - 1, Block.Torch);
    w.lights.flush();
    expect(game.spawnAt(t.x, t.y)).toBeNull();
    w.setFg(t.x, t.y - 1, Block.Air);
    w.lights.flush();
  });

  it('遺跡の中は明るさに関係なく番兵が出る。広間には出ない', () => {
    const { rect, hall } = w.ruins;
    let found: EnemyBody | null = null;
    for (let y = rect.y; y < rect.y + rect.h && !found; y++) {
      for (let x = rect.x; x < rect.x + rect.w && !found; x++) {
        if (inRect(hall, x, y) || w.getFg(x, y) !== Block.Air || w.lightAt(x, y) <= 3) continue;
        found = game.spawnAt(x, y);
      }
    }
    expect(found?.def.id).toBe(Enemy.Guard);
    expect(game.spawnAt(hall.x + 5, hall.y + hall.h - 1)).toBeNull();
  });

  it('近くに同時に出るのは6体まで。離れた敵は消える', () => {
    const g = Game.newWorld(2024);
    const t = findDarkFloor(190, 240);
    g.player.teleport(t.x, t.y - 1);
    g.world.lights.flush();
    for (let i = 0; i < 200 && g.enemies.length < 6; i++) g.trySpawn();
    expect(g.enemies.length).toBe(6);
    expect(g.trySpawn()).toBeNull();
    g.player.teleport(t.x + 200 > W - 10 ? t.x - 200 : t.x + 200, 50);
    run(g, 1);
    expect(g.enemies.length).toBe(0);
  });
});

describe('最深部の遺跡', () => {
  it('位置と形はシード値だけで決まり、最深部の左右どちらかの寄りにある', () => {
    for (const seed of [1, 2, 3, 99, 2024]) {
      const l = ruinsLayout(seed);
      expect(l).toEqual(ruinsLayout(seed));
      expect(l.rect.w).toBe(RUINS_WIDTH);
      expect(l.rect.h).toBe(RUINS_HEIGHT);
      expect(l.rect.y).toBeGreaterThanOrEqual(440);
      expect(l.rect.y + l.rect.h).toBeLessThanOrEqual(487);
      const center = l.rect.x + l.rect.w / 2;
      expect(Math.abs(center - W / 2)).toBeGreaterThan(100);
      expect(l.hall.w).toBe(HALL_WIDTH);
      expect(l.hall.h).toBe(HALL_HEIGHT);
      // 広間は世界の端の側
      if (l.side < 0) expect(l.hall.x).toBeLessThan(center);
      else expect(l.hall.x).toBeGreaterThan(center);
    }
  });

  it('遺跡のレンガ・古代の灯・遺跡の壁でできていて、広間は足場とはしごのほかは空いている', () => {
    const g = generateWorld(77);
    const { rect, hall } = ruinsLayout(77);
    const count = (id: number) => {
      let n = 0;
      for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) if (g.fg[y * W + x] === id) n++;
      return n;
    };
    expect(count(Block.RuinBrick)).toBeGreaterThan(2000);
    expect(count(Block.AncientLamp)).toBeGreaterThan(10);
    expect(count(Block.Ladder)).toBeGreaterThan(10);
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) expect(g.bg[y * W + x]).toBe(Wall.Ruin);
    const ledge = new Map(hallLedges(hall).map((t) => [t.y * W + t.x, t.block]));
    expect(ledge.size).toBe(2 * (LEDGE_WIDTH + LADDER_COLUMNS * LEDGE_HEIGHT));
    for (let y = hall.y; y < hall.y + hall.h; y++) for (let x = hall.x; x < hall.x + hall.w; x++) expect(g.fg[y * W + x]).toBe(ledge.get(y * W + x) ?? Block.Air);
    // 外側はレンガで囲まれている（そのままでは入れない）
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      expect(g.fg[rect.y * W + x]).not.toBe(Block.Air);
      expect(g.fg[(rect.y + rect.h - 1) * W + x]).not.toBe(Block.Air);
    }
  });

  it('上の階から、はしごと通路を通って広間までつながっている', () => {
    const g = generateWorld(77);
    const { rect, hall } = ruinsLayout(77);
    const open = (x: number, y: number) => inRect(rect, x, y) && !blockDef(g.fg[y * W + x]).solid;
    const start = (hall.y + hall.h - 1) * W + hall.x + Math.floor(hall.w / 2);
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length > 0) {
      const i = queue.pop()!;
      const x = i % W;
      const y = (i - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const j = (y + dy) * W + x + dx;
        if (!seen.has(j) && open(x + dx, y + dy)) {
          seen.add(j);
          queue.push(j);
        }
      }
    }
    // 一番上の階（遺跡の上から3段目）まで届く
    let top = false;
    for (let x = rect.x; x < rect.x + rect.w; x++) if (seen.has((rect.y + 3) * W + x)) top = true;
    expect(top).toBe(true);
  });

  it('遺跡のレンガと古代の灯はミスリルのつるはしでないと掘れない', () => {
    const game = flatGame(80, Item.MithrilPickaxe);
    game.world.setFg(82, GROUND - 1, Block.RuinBrick);
    expect(game.canDig(82, GROUND - 1, 4)).toBe(false);
    expect(game.canDig(82, GROUND - 1, 5)).toBe(true);
    expect(blockDef(Block.RuinBrick).hardness).toBe(2.5);
    expect(blockDef(Block.AncientLamp).power).toBe(5);
    expect(blockDef(Block.AncientLamp).light).toBe(5);
    expect(itemDef(Item.RuinWall)!.wall).toBe(Wall.Ruin);
  });
});

describe('古代の番人', () => {
  function bossGame(): Game {
    const game = Game.newWorld(31);
    const hall = game.world.ruins.hall;
    // 広間の入口の外（広間のすぐ外）に立たせる
    const doorX = game.world.ruins.side < 0 ? hall.x + hall.w + 3 : hall.x - 4;
    game.player.teleport(doorX, hall.y + hall.h - 1.75);
    game.inventory.add(Item.LegendSword, 1);
    game.inventory.select(game.inventory.slots.findIndex((s) => s?.item === Item.LegendSword));
    return game;
  }

  it('広間に入ると目を覚まし、それまでは眠っている', () => {
    const game = bossGame();
    run(game, 1);
    expect(game.boss).not.toBeNull();
    expect(game.boss!.awake).toBe(false);
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + 2, hall.y + hall.h - 1.75);
    run(game, 1);
    expect(game.boss!.awake).toBe(true);
    expect(game.boss!.health).toBe(BOSS_HEALTH);
  });

  it('倒すと地の核が5つ手に入り、知らせが出て、二度と出ない', () => {
    const game = bossGame();
    run(game, 1);
    const b = game.boss!;
    b.health = 30;
    // 番人の左に立って右へ振る
    game.player.teleport(b.x - 1, b.y + b.h - 1.75);
    game.invuln = 99;
    expect(game.trySwing(1)).toBe(true);
    expect(game.boss).toBeNull();
    expect(game.bossDefeated).toBe(true);
    expect(game.inventory.count(Item.EarthCore)).toBe(BOSS_CORE_DROP);
    expect(game.message?.text).toBe('地の底まで たどり着いた');
    run(game, 30);
    expect(game.boss).toBeNull();
    // セーブにも残る
    const back = Game.fromSave(game.toSave());
    expect(back.bossDefeated).toBe(true);
  });

  it('プレイヤーが倒れたら、番人は体力が満タンに戻って眠る', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + 2, hall.y + hall.h - 1.75);
    run(game, 1);
    game.boss!.health = 200;
    game.hurt(MAX_HEALTH);
    expect(game.boss).toBeNull();
    game.player.teleport(game.world.ruins.side < 0 ? hall.x + hall.w + 3 : hall.x - 4, hall.y + hall.h - 1.75);
    run(game, 1);
    expect(game.boss!.awake).toBe(false);
    expect(game.boss!.health).toBe(BOSS_HEALTH);
  });

  it('目を覚ますと、突進・石の弾・跳んで着地を使ってくる', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + 2, hall.y + hall.h - 1.75);
    game.invuln = 999;
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 15; i++) {
      run(game, 1);
      if (game.boss) seen.add(game.boss.state);
      if (game.shots.some((s) => s.art === 'stone')) seen.add('shots');
      game.invuln = 999;
      game.health = MAX_HEALTH;
    }
    expect([...seen]).toEqual(expect.arrayContaining(['charge', 'shoot', 'jump', 'shots']));
    // 広間から出ない
    const b = game.boss!;
    expect(b.x).toBeGreaterThanOrEqual(hall.x);
    expect(b.x + b.w).toBeLessThanOrEqual(hall.x + hall.w);
  });

  it('突進の前には、かならず「ため」がある', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + hall.w / 2, hall.y + hall.h - 1.75);
    let prev = '';
    let charges = 0;
    for (let i = 0; i < 60 * 20; i++) {
      game.invuln = 999;
      game.health = MAX_HEALTH;
      run(game, 1);
      const st = game.boss!.state;
      if (st === 'charge' && prev !== 'charge') {
        expect(prev).toBe('windup');
        charges++;
      }
      prev = st;
    }
    expect(charges).toBeGreaterThan(0);
  });

  it('広間の左右の足場に乗っていれば、突進は下を通りすぎる', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    const floorY = hall.y + hall.h;
    // 足場の上に立つ（左右どちらも）
    for (const x of [hall.x + 2, hall.x + hall.w - 3]) {
      game.player.teleport(x, floorY - LEDGE_HEIGHT - 1.75);
      run(game, 2);
      expect(game.player.onGround).toBe(true);
    }
    // 番人を足場の下に走らせても、当たらない
    const charged: number[] = [];
    const orig = game.hurtByEnemy.bind(game);
    game.hurtByEnemy = (d, fx) => {
      if (game.boss?.state === 'charge') charged.push(d);
      return orig(d, fx);
    };
    for (let i = 0; i < 60 * 30; i++) {
      game.health = MAX_HEALTH;
      game.shots = []; // 石の弾は別の話（ここでは突進だけを見る）
      run(game, 1);
      expect(game.player.y + game.player.h).toBeCloseTo(floorY - LEDGE_HEIGHT, 1);
    }
    expect(charged).toEqual([]);
  });

  it('着地のゆれは地面に立っているときだけ受け、止まっている番人に触れても傷はない', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    const floorY = hall.y + hall.h;
    game.player.teleport(hall.x + hall.w / 2, floorY - 1.75);
    run(game, 1);
    const b = game.boss!;
    let hurt = 0;
    const orig = game.hurtByEnemy.bind(game);
    game.hurtByEnemy = (d, fx) => {
      hurt++;
      return orig(d, fx);
    };
    // 止まっている番人に重なっても傷はない
    b.state = 'rest';
    game.player.teleport(b.x + 0.5, floorY - 1.75);
    game.shots = [];
    b.update = () => [];
    run(game, 10);
    expect(hurt).toBe(0);
    // 跳んでいる間に番人が着地しても、ゆれは受けない
    game.player.teleport(b.x - 1.5, floorY - 4);
    game.player.vy = -5;
    b.landed = true;
    run(game, 1);
    expect(game.player.onGround).toBe(false);
    expect(hurt).toBe(0);
    b.landed = false; // 動きを止めてあるので、着地の印は手で戻す
    // 地面に立っていれば受ける
    game.player.teleport(b.x - 1.5, floorY - 1.75);
    run(game, 2);
    expect(game.player.onGround).toBe(true);
    expect(hurt).toBe(0);
    game.invuln = 0;
    b.landed = true;
    run(game, 1);
    expect(hurt).toBe(1);
  });

  it('石の弾は、構えてから少し待って撃つ。構えている間は撃つまでの時間が分かる', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + 2, hall.y + hall.h - 1.75);
    let sawCountdown = false;
    let firedAfterCountdown = false;
    let lastCountdown: number | null = null;
    for (let i = 0; i < 60 * 20 && !firedAfterCountdown; i++) {
      game.invuln = 999;
      game.health = MAX_HEALTH;
      const before = game.shots.filter((s) => s.art === 'stone').length;
      run(game, 1);
      const b = game.boss!;
      const after = game.shots.filter((s) => s.art === 'stone').length;
      if (b.nextShotIn !== null) sawCountdown = true;
      if (after > before) {
        // 撃ったのは、直前まで撃つまでの時間を出していたとき
        expect(lastCountdown).not.toBeNull();
        expect(lastCountdown!).toBeLessThan(0.05);
        firedAfterCountdown = true;
      }
      lastCountdown = b.nextShotIn;
    }
    expect(sawCountdown).toBe(true);
    expect(firedAfterCountdown).toBe(true);
  });

  it('番人と戦っている間は、ほかの敵は出ない', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    game.player.teleport(hall.x + 2, hall.y + hall.h - 1.75);
    run(game, 1);
    expect(game.boss!.awake).toBe(true);
    for (let i = 0; i < 200; i++) expect(game.trySpawn()).toBeNull();
  });

  it('足場へは、はしごで床から登れる', () => {
    const game = bossGame();
    const hall = game.world.ruins.hall;
    const floorY = hall.y + hall.h;
    const ladderX = hall.x + LEDGE_WIDTH;
    // 2列のはしごのどこに立っていても登れる（足場に近い列に半分かかっていても）
    game.player.teleport(ladderX + 0.6, floorY - 1.75);
    game.invuln = 999;
    const climb: GameInput = { ...fakeInput(), playerInput: () => ({ left: false, right: false, jumpHeld: true, jumpPressed: false }) };
    run(game, 60, climb);
    // はしごの上で、左（足場の方）へ歩くと足場に乗れる
    const walk: GameInput = { ...fakeInput(), playerInput: () => ({ left: true, right: false, jumpHeld: true, jumpPressed: false }) };
    run(game, 30, walk);
    run(game, 30);
    expect(game.player.x).toBeLessThan(ladderX);
    expect(game.player.y + game.player.h).toBeCloseTo(floorY - LEDGE_HEIGHT, 1);
  });
});

describe('探検家', () => {
  it('鍛冶屋のあとに3つ目の家へ来て、遺跡の方角と距離を教える', () => {
    const game = flatGame(80);
    buildHouse(game.world, 20);
    buildHouse(game.world, 40);
    buildHouse(game.world, 60);
    game.checkResidents();
    game.checkResidents();
    game.checkResidents();
    expect(game.residents.map((r) => r.kind)).toEqual([Resident.Merchant, Resident.Smith, Resident.Explorer]);
    const text = game.greetingOf(Resident.Explorer);
    expect(text).toMatch(/^遺跡は ここから (右|左)へ \d+m、(下|上)へ \d+m$/);
    // 探検家は売り買いしない（一覧は空）
    const explorer = game.residents[2];
    game.player.teleport(explorer.x, explorer.y);
    game.use(Math.floor(explorer.centerX), Math.floor(explorer.centerY));
    expect(game.talking).toBe(explorer);
    expect(game.recipes).toEqual([]);
  });
});

describe('セーブ（版5・版6）', () => {
  it('着ている鎧と番人を倒したかが保存され、読み込める', () => {
    const game = flatGame();
    game.inventory.armor = Item.MithrilArmor;
    game.bossDefeated = true;
    const back = Game.fromSave(game.toSave());
    expect(back.inventory.armor).toBe(Item.MithrilArmor);
    expect(back.bossDefeated).toBe(true);
  });

  it('版4のセーブを読み込むと、変えた地形を保ったまま遺跡が足される', async () => {
    const seed = 4321;
    const old = generateWorld(seed, { stage: 3 });
    const fg = old.fg.slice();
    const bg = old.bg.slice();
    const { rect, hall } = ruinsLayout(seed);
    // プレイヤーが遺跡の場所の一部を掘って木の板を置いていた
    const mx = hall.x + 3;
    const my = hall.y + 3;
    fg[my * W + mx] = Block.Planks;
    bg[my * W + mx] = Wall.Wood;
    const v4 = {
      version: 4,
      seed,
      fg: await compressBytes(fg),
      bg: await compressBytes(bg),
      player: { x: 500, y: 80, facing: 1 },
      inventory: new Array(INVENTORY_SLOTS).fill(null),
      selected: 0,
      health: 70,
      bags: [],
      chests: [],
      spawn: null,
      residents: [],
      savedAt: 0,
    };
    const state = await decodeSave(structuredClone(v4));
    expect(state.armor).toBeNull();
    expect(state.bossDefeated).toBe(false);
    expect(state.health).toBe(70);
    const next = old.fg.slice();
    const nextBg = old.bg.slice();
    buildRuins(seed, next, nextBg);
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const i = y * W + x;
        if (x === mx && y === my) continue;
        expect(state.fg[i]).toBe(next[i]);
        expect(state.bg[i]).toBe(nextBg[i]);
      }
    }
    expect(state.fg[my * W + mx]).toBe(Block.Planks);
    expect(state.bg[my * W + mx]).toBe(Wall.Wood);
    // 遺跡の外は変わらない
    let same = true;
    for (let i = 0; i < fg.length; i++) {
      const x = i % W;
      const y = (i - x) / W;
      if (!inRect(rect, x, y) && state.fg[i] !== fg[i]) same = false;
    }
    expect(same).toBe(true);
  });

  it('版5のセーブを読み込むと、広間に足場とはしごが足される（変えた所は残す）', async () => {
    const seed = 4321;
    const base = generateWorld(seed, { stage: 3 });
    const fg = base.fg.slice();
    const bg = base.bg.slice();
    buildRuins(seed, fg, bg);
    const { hall } = ruinsLayout(seed);
    const ledges = hallLedges(hall);
    // 版5のころの広間：足場・はしごはなく空気。床の古代の灯はレンガだった
    for (const t of ledges) fg[t.y * W + t.x] = Block.Air;
    const floorLamp = (hall.y + hall.h) * W + hall.x + 2;
    expect(fg[floorLamp]).toBe(Block.AncientLamp);
    fg[floorLamp] = Block.RuinBrick;
    // プレイヤーが足場の場所の1マスに木の板を置いていた
    const mine = ledges[3];
    fg[mine.y * W + mine.x] = Block.Planks;
    const game = flatGame();
    const v5 = { ...(await encodeSave({ ...game.toSave(), seed, fg, bg })), version: 5 };
    const state = await decodeSave(structuredClone(v5));
    for (const t of ledges) expect(state.fg[t.y * W + t.x]).toBe(t === mine ? Block.Planks : t.block);
    expect(state.fg[floorLamp]).toBe(Block.AncientLamp);
    // ほかのマスと壁は変わらない（足場・はしご・床の灯のほかに、部屋の床の灯がいくつか足されるだけ）
    let changed = 0;
    for (let i = 0; i < fg.length; i++) if (state.fg[i] !== fg[i]) changed++;
    expect(changed).toBeLessThan(ledges.length + 40);
    expect(state.bg).toEqual(bg);
  });

  it('新しい世界には最初から遺跡がある', () => {
    const w = createWorld(55);
    const { hall } = w.ruins;
    expect(w.getFg(hall.x - 1, hall.y + 3) === Block.AncientLamp || w.getFg(hall.x + hall.w, hall.y + 3) === Block.AncientLamp).toBe(true);
  });
});
