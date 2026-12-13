import { describe, expect, it } from 'vitest';
import { FALL_SAFE_DISTANCE, INVENTORY_SLOTS, MAX_HEALTH, MAX_LIGHT, SPAWN_COLUMN, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { Inventory } from '../src/player/inventory';
import { Player } from '../src/player/player';
import { compressBytes, decodeSave } from '../src/save/save';
import { blockDef } from '../src/world/blocks';
import { checkRoom, findHouses } from '../src/world/house';
import { Block, Furniture, Item, Resident, Wall } from '../src/world/ids';
import { itemDef } from '../src/world/items';
import { availableRecipes } from '../src/world/recipes';
import { MERCHANT_BUY, MERCHANT_SELL } from '../src/world/residents';
import { World } from '../src/world/world';

const GROUND = 100;
const dt = 1 / 60;

/** 100マス目から下が石の、平らな世界（壁なし） */
function flatWorld(): World {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  return new World(1, fg, bg, new Int16Array(W).fill(GROUND));
}

function flatGame(px = 80): Game {
  const inv = new Inventory();
  inv.add(Item.WoodPickaxe, 1);
  return new Game(flatWorld(), new Player(px + 0.125, GROUND - 1.75), inv);
}

function inputWith(opts: { jump?: boolean; use?: { x: number; y: number } } = {}): GameInput {
  let use = opts.use ?? null;
  return {
    playerInput: () => ({ left: false, right: false, jumpHeld: !!opts.jump, jumpPressed: false }),
    aim: () => null,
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
/** 画面の座標をそのままマスの座標として扱う */
const view: GameView = { screenToTile: (x, y) => ({ tx: Math.floor(x), ty: Math.floor(y) }), recipeRows: 5 };

function run(game: Game, ticks: number, input: GameInput = inputWith()): void {
  for (let i = 0; i < ticks; i++) game.tick(dt, input, view, 0);
}

/**
 * 地面の上に家を建てる。内側は x0〜x0+11、GROUND-7〜GROUND-1（12×7=84マス）。
 * 左の柱に扉、内側に木の壁・たいまつ・作業台
 */
function buildHouse(w: World, x0: number): void {
  const top = GROUND - 8;
  for (let x = x0 - 1; x <= x0 + 12; x++) w.setFg(x, top, Block.StoneBrick);
  for (let y = top; y < GROUND; y++) {
    w.setFg(x0 - 1, y, Block.StoneBrick);
    w.setFg(x0 + 12, y, Block.StoneBrick);
  }
  for (let y = top + 1; y < GROUND; y++) for (let x = x0; x <= x0 + 11; x++) w.setBg(x, y, Wall.Wood);
  // 扉（左の柱の下3マス）
  for (let y = GROUND - 3; y < GROUND; y++) w.setFg(x0 - 1, y, Block.Air);
  w.setFurniture(Furniture.DoorClosed, x0 - 1, GROUND - 3);
  w.setFg(x0 + 3, GROUND - 4, Block.Torch);
  w.setFurniture(Furniture.Workbench, x0 + 7, GROUND - 1);
  w.lights.flush();
}

describe('明るさの決まり（4段階目）', () => {
  it('地下で壁を壊しても明るくならない', () => {
    const w = flatWorld();
    for (let y = 200; y < 205; y++) {
      for (let x = 40; x < 60; x++) {
        w.setFg(x, y, Block.Air);
        w.setBg(x, y, Wall.Stone);
      }
    }
    w.lights.flush();
    expect(w.lightAt(50, 202)).toBe(0);
    for (let x = 40; x < 60; x++) w.setBg(x, 202, Wall.None);
    w.lights.flush();
    expect(w.lightAt(50, 202)).toBe(0);
  });

  it('地表より上の家の中は、屋根があっても昼の明るさ', () => {
    const w = flatWorld();
    buildHouse(w, 40);
    expect(w.lightAt(45, GROUND - 3)).toBe(MAX_LIGHT);
  });

  it('ガラスは通れないが光を通す', () => {
    const glass = blockDef(Block.Glass);
    expect(glass.solid).toBe(true);
    expect(glass.lightPass).toBe(true);
    const w = flatWorld();
    w.setFg(30, GROUND, Block.Glass);
    for (let y = GROUND + 1; y < GROUND + 4; y++) w.setFg(30, y, Block.Air);
    w.lights.flush();
    expect(w.lightAt(30, GROUND + 3)).toBe(MAX_LIGHT);
  });
});

describe('壁を壊す・置く', () => {
  it('ハンマーで壊せるのは、前景が通れるマスの壁だけ。置いた壁は持ち物に戻る', () => {
    const game = flatGame();
    const w = game.world;
    w.setBg(82, GROUND - 1, Wall.Wood);
    w.setBg(83, GROUND - 1, Wall.Dirt);
    w.setBg(84, GROUND, Wall.Stone); // 石の裏
    expect(game.canBreakWall(82, GROUND - 1)).toBe(true);
    expect(game.canBreakWall(84, GROUND)).toBe(false);
    expect(game.canBreakWall(85, GROUND - 1)).toBe(false); // 壁がない
    game.breakWall(82, GROUND - 1);
    game.breakWall(83, GROUND - 1);
    expect(w.getBg(82, GROUND - 1)).toBe(Wall.None);
    expect(game.inventory.count(Item.WoodWall)).toBe(1);
    expect(game.inventory.count(Item.BrickWall) + game.inventory.count(Item.TileWall)).toBe(0);
  });

  it('壁は、壁のないマスで、となりに壁かブロックがある所に置ける', () => {
    const game = flatGame();
    const w = game.world;
    expect(game.canPlaceWall(90, GROUND - 1)).toBe(true); // 下が地面
    expect(game.canPlaceWall(90, GROUND - 5)).toBe(false); // 宙
    w.setBg(90, GROUND - 4, Wall.Brick);
    expect(game.canPlaceWall(90, GROUND - 5)).toBe(true); // 下に壁
    expect(game.canPlaceWall(90, GROUND - 4)).toBe(false); // もうある
  });

  it('ハンマーを持って押し続けると壁が壊れる', () => {
    const game = flatGame();
    game.world.setBg(81, GROUND - 1, Wall.Wood);
    game.inventory.add(Item.Hammer, 1);
    game.inventory.select(1);
    const input: GameInput = { ...inputWith(), aim: () => ({ x: 81.5, y: GROUND - 0.5, active: true }) };
    run(game, 30, input);
    expect(game.world.getBg(81, GROUND - 1)).toBe(Wall.None);
    expect(game.inventory.count(Item.WoodWall)).toBe(1);
  });
});

describe('建築用のブロック', () => {
  it('木材を置くと木の板になり、掘ると木材に戻る', () => {
    expect(itemDef(Item.Wood)?.places).toBe(Block.Planks);
    expect(blockDef(Block.Planks).drop).toBe(Item.Wood);
  });

  it('扉は「使う」で開け閉めでき、閉じると通れない。重なっていると閉められない', () => {
    const game = flatGame(80);
    const w = game.world;
    w.setFurniture(Furniture.DoorClosed, 84, GROUND - 3);
    expect(w.isSolid(84, GROUND - 1)).toBe(true);
    game.use(84, GROUND - 2);
    expect(w.getFg(84, GROUND - 3)).toBe(Block.DoorOpenBase);
    expect(w.isSolid(84, GROUND - 1)).toBe(false);
    // 扉の場所に立つと閉められない
    game.player.teleport(84.125, GROUND - 1.75);
    game.use(84, GROUND - 2);
    expect(w.getFg(84, GROUND - 3)).toBe(Block.DoorOpenBase);
    game.player.teleport(82.125, GROUND - 1.75);
    game.use(84, GROUND - 2);
    expect(w.getFg(84, GROUND - 3)).toBe(Block.DoorClosedBase);
    // 掘ると扉が1つ手に入る
    game.breakBlock(84, GROUND - 1);
    expect(game.inventory.count(Item.Door)).toBe(1);
  });

  it('はしごでは、ジャンプを押すと登り、離すとゆっくり降りて落下ダメージを受けない', () => {
    const game = flatGame(80);
    for (let y = GROUND - 20; y < GROUND; y++) game.world.setFg(80, y, Block.Ladder);
    const startY = game.player.y;
    run(game, 60, inputWith({ jump: true }));
    expect(game.player.y).toBeLessThan(startY - 3);
    // 高い所まで登ってから離す
    run(game, 120, inputWith({ jump: true }));
    expect(startY - game.player.y).toBeGreaterThan(FALL_SAFE_DISTANCE + 2);
    run(game, 60 * 8);
    expect(game.player.y).toBeCloseTo(startY, 1);
    expect(game.health).toBe(MAX_HEALTH);
  });
});

describe('家', () => {
  it('囲まれ、壁があり、扉・明かり・台がある部屋は家になる', () => {
    const w = flatWorld();
    buildHouse(w, 40);
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('ok');
    expect(checkRoom(w, 45, GROUND - 1).tiles.size).toBe(84);
    expect(findHouses(w).length).toBe(1);
  });

  it('足りない物を1つ教える', () => {
    const mk = () => {
      const w = flatWorld();
      buildHouse(w, 40);
      return w;
    };
    let w = mk();
    w.setFg(43, GROUND - 4, Block.Air);
    w.lights.flush();
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('light');
    w = mk();
    w.setBg(50, GROUND - 6, Wall.None);
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('wall');
    w = mk();
    w.removeFurnitureAt(47, GROUND - 1);
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('furniture');
    w = mk();
    w.removeFurnitureAt(39, GROUND - 2);
    for (let y = GROUND - 3; y < GROUND; y++) w.setFg(39, y, Block.StoneBrick);
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('door');
    w = mk();
    w.setFg(45, GROUND - 8, Block.Air); // 屋根に穴
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('open');
    w = mk();
    for (let y = GROUND - 7; y < GROUND; y++) w.setFg(44, y, Block.StoneBrick); // 仕切って狭くする
    expect(checkRoom(w, 42, GROUND - 1).result).toBe('small');
  });

  it('扉を開けても家のまま', () => {
    const w = flatWorld();
    buildHouse(w, 40);
    w.setFurniture(Furniture.DoorOpen, 39, GROUND - 3);
    expect(checkRoom(w, 45, GROUND - 1).result).toBe('ok');
  });
});

describe('住人と売り買い', () => {
  it('家ができると商人が、2つ目の家で鍛冶屋が来て、家の中にとどまる', () => {
    const game = flatGame(80);
    game.checkResidents();
    expect(game.residents.length).toBe(0);
    buildHouse(game.world, 40);
    game.checkResidents();
    expect(game.residents.map((r) => r.kind)).toEqual([Resident.Merchant]);
    game.checkResidents();
    expect(game.residents.length).toBe(1); // 空いた家がない
    buildHouse(game.world, 120);
    game.checkResidents();
    expect(game.residents.map((r) => r.kind)).toEqual([Resident.Merchant, Resident.Smith]);
    run(game, 60 * 20);
    const [m, s] = game.residents;
    expect(m.x).toBeGreaterThanOrEqual(40);
    expect(m.x + m.w).toBeLessThanOrEqual(52);
    expect(s.x).toBeGreaterThanOrEqual(120);
    expect(s.x + s.w).toBeLessThanOrEqual(132);
  });

  it('家が壊れると住人は立ち止まり、空いた家ができるとそこへ移る', () => {
    const game = flatGame(80);
    buildHouse(game.world, 40);
    game.checkResidents();
    game.world.setFg(45, GROUND - 8, Block.Air);
    game.checkResidents();
    expect(game.residents[0].room).toBeNull();
    buildHouse(game.world, 120);
    game.checkResidents();
    expect(game.residents.length).toBe(1);
    expect(game.residents[0].x).toBeGreaterThanOrEqual(120);
  });

  it('商人と話すと売り買いの一覧が出て、物を売ってコインを得て、種を買える', () => {
    const game = flatGame(60);
    buildHouse(game.world, 40);
    game.checkResidents();
    const m = game.residents[0];
    game.player.teleport(m.x, m.y);
    game.use(Math.floor(m.centerX), Math.floor(m.centerY));
    expect(game.talking).toBe(m);
    expect(game.panelOpen).toBe(true);
    expect(game.listMode).toBe('trade');
    expect(game.recipes.length).toBe(MERCHANT_BUY.length + MERCHANT_SELL.length);

    game.inventory.add(Item.Gem, 1);
    const sellGem = MERCHANT_SELL.find((r) => r.ingredients[0].item === Item.Gem)!;
    expect(game.craft(sellGem)).toBe(true);
    expect(game.inventory.count(Item.Coin)).toBe(10);
    const buySeed = MERCHANT_BUY.find((r) => r.result === Item.TurnipSeed)!;
    expect(game.craft(buySeed)).toBe(true);
    expect(game.craft(buySeed)).toBe(true);
    expect(game.craft(buySeed)).toBe(false);
    expect(game.inventory.count(Item.TurnipSeed)).toBe(2);
    expect(game.inventory.count(Item.Coin)).toBe(0);
    // 閉じると話すのをやめる
    game.setPanel(false);
    expect(game.talking).toBeNull();
  });

  it('鍛冶屋がいると、金床でランタンを作れる', () => {
    const anvil = new Set([Furniture.Anvil]);
    expect(availableRecipes(anvil).some((r) => r.result === Item.Lantern)).toBe(false);
    expect(availableRecipes(anvil, new Set([Resident.Smith])).some((r) => r.result === Item.Lantern)).toBe(true);
  });
});

describe('畑・苗・食べ物', () => {
  it('種は土の上にだけ植えられ、明るい所で育ち、育ちきるとかぶと種が取れる', () => {
    const game = flatGame(80);
    const w = game.world;
    w.setFg(85, GROUND, Block.Grass);
    expect(game.canPlace(85, GROUND - 1, Block.Turnip0)).toBe(true);
    expect(game.canPlace(86, GROUND - 1, Block.Turnip0)).toBe(false); // 下が石
    w.setFg(85, GROUND - 1, Block.Turnip0);
    for (let i = 0; i < 2000 && w.getFg(85, GROUND - 1) !== Block.Turnip2; i++) game.growPlants();
    expect(w.getFg(85, GROUND - 1)).toBe(Block.Turnip2);
    game.breakBlock(85, GROUND - 1);
    expect(game.inventory.count(Item.Turnip)).toBeGreaterThanOrEqual(1);
    expect(game.inventory.count(Item.TurnipSeed)).toBeGreaterThanOrEqual(1);
  });

  it('暗い地下の作物は育たない', () => {
    const game = flatGame(80);
    const w = game.world;
    for (let x = 200; x < 205; x++) {
      w.setFg(x, 300, Block.Air);
      w.setFg(x, 301, Block.Dirt);
    }
    w.setFg(202, 300, Block.Turnip0);
    w.lights.flush();
    for (let i = 0; i < 1000; i++) game.growPlants();
    expect(w.getFg(202, 300)).toBe(Block.Turnip0);
  });

  it('苗は上に空きがあれば木になる', () => {
    const game = flatGame(80);
    const w = game.world;
    w.setFg(95, GROUND, Block.Grass);
    w.setFg(95, GROUND - 1, Block.Sapling);
    for (let i = 0; i < 5000 && w.getFg(95, GROUND - 1) === Block.Sapling; i++) game.growPlants();
    expect(w.getFg(95, GROUND - 1)).toBe(Block.Trunk);
    expect(w.getFg(95, GROUND - 4)).toBe(Block.Trunk);
    // 上がふさがっていると育たない
    w.setFg(97, GROUND, Block.Grass);
    w.setFg(97, GROUND - 1, Block.Sapling);
    w.setFg(97, GROUND - 2, Block.Stone);
    expect(game.growTree(97, GROUND - 1)).toBe(false);
  });

  it('かぶを食べると体力が戻る。満タンなら食べない', () => {
    const game = flatGame(80);
    game.inventory.add(Item.Turnip, 2);
    game.inventory.select(1);
    expect(game.eat()).toBe(false);
    game.hurt(30);
    expect(game.eat()).toBe(true);
    expect(game.health).toBe(MAX_HEALTH - 30 + 15);
    expect(game.inventory.count(Item.Turnip)).toBe(1);
  });
});

describe('ベッド', () => {
  it('ベッドを使うと、倒れたときにそこで復活する。ベッドがなくなると開始位置', () => {
    const game = flatGame(80);
    game.world.setFurniture(Furniture.Bed, 82, GROUND - 1);
    game.use(83, GROUND - 1);
    expect(game.spawnPoint).toEqual({ x: 82, y: GROUND - 1 });
    game.hurt(MAX_HEALTH);
    expect(game.health).toBe(MAX_HEALTH);
    expect(Math.floor(game.player.centerX)).toBe(83);
    game.world.removeFurnitureAt(82, GROUND - 1);
    game.hurt(MAX_HEALTH);
    expect(Math.floor(game.player.centerX)).toBe(SPAWN_COLUMN);
    expect(game.spawnPoint).toBeNull();
  });
});

describe('セーブ（版4）', () => {
  it('住人と復活する場所が保存され、読み込める', () => {
    const game = flatGame(80);
    buildHouse(game.world, 40);
    game.checkResidents();
    game.world.setFurniture(Furniture.Bed, 82, GROUND - 1);
    game.use(83, GROUND - 1);
    const s = game.toSave();
    expect(s.residents.length).toBe(1);
    expect(s.spawn).toEqual({ x: 82, y: GROUND - 1 });
    const back = Game.fromSave(s);
    expect(back.residents.length).toBe(1);
    expect(back.residents[0].room).not.toBeNull();
    expect(back.spawnPoint).toEqual({ x: 82, y: GROUND - 1 });
  });

  it('版3のセーブを読み込むと、地形を保ったまま版4になる', async () => {
    const w = flatWorld();
    const v3 = {
      version: 3,
      seed: 5,
      fg: await compressBytes(w.fg),
      bg: await compressBytes(w.bg),
      player: { x: 80.125, y: GROUND - 1.75, facing: 1 },
      inventory: new Array(INVENTORY_SLOTS).fill(null),
      selected: 0,
      health: 50,
      bags: [],
      chests: [],
      savedAt: 0,
    };
    const state = await decodeSave(structuredClone(v3));
    expect(state.spawn).toBeNull();
    expect(state.residents).toEqual([]);
    expect(state.health).toBe(50);
    expect(state.fg.every((v, i) => v === w.fg[i])).toBe(true);
  });
});
