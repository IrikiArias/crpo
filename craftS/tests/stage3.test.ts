import { describe, expect, it } from 'vitest';
import {
  CHEST_SLOTS,
  CRYSTAL_LAYER_BOTTOM,
  INVENTORY_SLOTS,
  LAVA_DAMAGE,
  MAX_HEALTH,
  MAX_LIGHT,
  WORLD_HEIGHT as H,
  WORLD_WIDTH as W,
} from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { Inventory, type Slots } from '../src/player/inventory';
import { Player } from '../src/player/player';
import { compressBytes, decodeSave } from '../src/save/save';
import { BLOCKS, blockDef } from '../src/world/blocks';
import { generateWorld } from '../src/world/generate';
import { Block, Furniture, Item, Wall } from '../src/world/ids';
import { LightMap } from '../src/world/light';
import { LOOT } from '../src/world/loot';
import { World, createWorld } from '../src/world/world';

const GROUND = 100;
const dt = 1 / 60;

/** 100マス目から下が石の、平らな世界（壁なし） */
function flatWorld(): World {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  return new World(1, fg, bg, new Int16Array(W).fill(GROUND));
}

function flatGame(px = 50): Game {
  const inv = new Inventory();
  inv.add(Item.WoodPickaxe, 1);
  return new Game(flatWorld(), new Player(px + 0.125, GROUND - 1.75), inv);
}

const idleInput: GameInput = {
  playerInput: () => ({ left: false, right: false, jumpHeld: false, jumpPressed: false }),
  aim: () => null,
  consumeSlotRequest: () => null,
  consumeWheel: () => 0,
  consumePanelToggle: () => false,
  consumeUiEvents: () => [],
  consumeUse: () => null,
};
const view: GameView = { screenToTile: () => ({ tx: 0, ty: 0 }), recipeRows: 5 };

function run(game: Game, ticks: number): void {
  for (let i = 0; i < ticks; i++) game.tick(dt, idleInput, view, 0);
}

/** 地下に壁つきの空洞を掘る（左上 x0,y0、大きさ w×h） */
function carveCave(world: World, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      world.bg[y * W + x] = Wall.Stone;
      world.setFg(x, y, Block.Air);
    }
  }
  world.lights.flush();
}

/** 世界全体を一から計算した明るさ */
function freshLight(world: World): Uint8Array {
  const l = new LightMap(world.fg, world.surface);
  l.computeAll();
  return l.light;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

describe('明るさ', () => {
  it('空が見えるマスは7で、地面の中では2ずつ暗くなる', () => {
    const w = flatWorld();
    expect(w.lightAt(10, GROUND - 1)).toBe(MAX_LIGHT);
    expect(w.lightAt(10, GROUND)).toBe(MAX_LIGHT - 1); // 地表の面は1だけ暗い
    expect(w.lightAt(10, GROUND + 1)).toBe(MAX_LIGHT - 3);
    expect(w.lightAt(10, GROUND + 3)).toBe(0);
  });

  it('壁のある洞窟は真っ暗で、たいまつのまわりだけ明るい', () => {
    const w = flatWorld();
    carveCave(w, 40, 200, 30, 5);
    expect(w.lightAt(50, 202)).toBe(0);
    w.setFg(50, 204, Block.Torch);
    w.lights.flush();
    expect(w.lightAt(50, 204)).toBe(7);
    expect(w.lightAt(53, 204)).toBe(4);
    expect(w.lightAt(50, 205)).toBe(6); // 床の表面
    expect(w.lightAt(50, 206)).toBe(4); // 床の中
    expect(w.lightAt(60, 204)).toBe(0);
    // 掘ると光が通る
    w.setFg(44, 202, Block.Torch);
    w.lights.flush();
    expect(sameBytes(w.lights.light, freshLight(w))).toBe(true);
  });

  it('マスが変わった所のまわりだけ計算し直しても、全部計算し直したのと同じになる', () => {
    const w = flatWorld();
    carveCave(w, 100, 150, 20, 6);
    w.setFg(105, 155, Block.Torch);
    w.setFg(115, 155, Block.Lava);
    w.lights.flush();
    expect(sameBytes(w.lights.light, freshLight(w))).toBe(true);

    // たいまつを取ると暗くなる
    w.setFg(105, 155, Block.Air);
    w.lights.flush();
    expect(sameBytes(w.lights.light, freshLight(w))).toBe(true);
    expect(w.lightAt(105, 155)).toBeLessThan(3);

    // 地表から縦穴を掘ると、真上から空の光が入る（縦穴の真下の洞窟の床まで7）
    for (let y = GROUND; y < 150; y++) w.setFg(110, y, Block.Air);
    w.lights.flush();
    expect(sameBytes(w.lights.light, freshLight(w))).toBe(true);
    expect(w.lightAt(110, 149)).toBe(MAX_LIGHT);
    expect(w.lightAt(110, 155)).toBe(MAX_LIGHT);
    expect(w.lightAt(110, 156)).toBe(MAX_LIGHT - 1);
    // 縦穴をふさぐと暗くなる
    w.setFg(110, GROUND, Block.Stone);
    w.lights.flush();
    expect(sameBytes(w.lights.light, freshLight(w))).toBe(true);
    expect(w.lightAt(110, 140)).toBeLessThan(MAX_LIGHT);
  });

  it('ブロックの定義表に抜けがなく、番号どおりに並ぶ', () => {
    for (let i = 0; i < BLOCKS.length; i++) expect(BLOCKS[i]?.id).toBe(i);
    expect(BLOCKS[Block.CrystalRock].name).toBe('結晶岩');
    expect(BLOCKS[Block.MagicTableBase + 3].furniture?.id).toBe(Furniture.MagicTable);
  });

  it('光る結晶・溶岩・かまども光る', () => {
    expect(blockDef(Block.GlowCrystal).light).toBe(4);
    expect(blockDef(Block.Lava).light).toBe(5);
    expect(blockDef(Block.Torch).light).toBe(7);
    expect(blockDef(Block.FurnaceBase).light).toBe(3);
  });
});

describe('箱', () => {
  function gameWithChest(): { game: Game; slots: Slots } {
    const game = flatGame(50);
    game.world.setFurniture(Furniture.WoodChest, 52, GROUND - 2);
    game.setPanel(true);
    game.updateOpenChest();
    return { game, slots: game.openChest!.slots };
  }

  it('持ち物の画面を開くと、届く範囲の一番近い箱が出る', () => {
    const { game, slots } = gameWithChest();
    expect(slots.length).toBe(CHEST_SLOTS);
    expect(game.openChest?.def.id).toBe(Furniture.WoodChest);
    game.player.teleport(80, GROUND - 1.75);
    game.updateOpenChest();
    expect(game.openChest).toBeNull();
  });

  it('箱と持ち物の間で物を入れ替えられ、閉じると持ち上げた物は元の箱に戻る', () => {
    const { game, slots } = gameWithChest();
    const inv = game.inventory;
    inv.slots[3] = { item: Item.Stone, count: 30 };
    inv.clickSlot(3); // 持ち物から持ち上げる
    inv.clickIn(slots, 5); // 箱に置く
    expect(slots[5]).toEqual({ item: Item.Stone, count: 30 });
    expect(inv.slots[3]).toBeNull();

    slots[0] = { item: Item.Gem, count: 4 };
    inv.clickIn(slots, 0); // 箱から持ち上げる
    expect(inv.held).toEqual({ item: Item.Gem, count: 4 });
    game.setPanel(false); // 閉じると箱に戻る
    expect(slots[0]).toEqual({ item: Item.Gem, count: 4 });
    expect(inv.count(Item.Gem)).toBe(0);

    // 箱から持ち物へ
    game.setPanel(true);
    inv.clickIn(slots, 0);
    inv.clickSlot(20);
    expect(inv.slots[20]).toEqual({ item: Item.Gem, count: 4 });
    expect(slots[0]).toBeNull();
  });

  it('中身のある箱は掘れず、空なら掘れて箱が持ち物に入る', () => {
    const { game, slots } = gameWithChest();
    slots[2] = { item: Item.Torch, count: 1 };
    expect(game.canDig(53, GROUND - 1, 1)).toBe(false);
    slots[2] = null;
    expect(game.canDig(53, GROUND - 1, 1)).toBe(true);
    game.breakBlock(53, GROUND - 1);
    expect(game.inventory.count(Item.WoodChest)).toBe(1);
    expect(game.world.chests.size).toBe(0);
  });

  it('保存するとき、持ち上げている物は元の箱に戻した形で残る', () => {
    const { game, slots } = gameWithChest();
    slots[7] = { item: Item.SilverBar, count: 3 };
    game.inventory.clickIn(slots, 7);
    const s = game.toSave();
    expect(s.chests).toEqual([{ x: 52, y: GROUND - 2, items: expect.any(Array) }]);
    expect(s.chests[0].items[7]).toEqual({ item: Item.SilverBar, count: 3 });
    expect(s.inventory.some((st) => st?.item === Item.SilverBar)).toBe(false);
    // ゲームの中の状態は変わらない
    expect(game.inventory.held).toEqual({ item: Item.SilverBar, count: 3 });
  });
});

describe('たいまつと溶岩', () => {
  it('たいまつは壁があるか、左右か下に通れないブロックがあれば置ける', () => {
    const game = flatGame(50);
    const w = game.world;
    expect(game.canPlace(60, GROUND - 1, Block.Torch)).toBe(true); // 下が地面
    expect(game.canPlace(60, GROUND - 3, Block.Torch)).toBe(false); // 宙
    w.setFg(61, GROUND - 3, Block.Stone);
    expect(game.canPlace(60, GROUND - 3, Block.Torch)).toBe(true); // 横にブロック
    w.bg[(GROUND - 5) * W + 70] = Wall.Dirt;
    expect(game.canPlace(70, GROUND - 5, Block.Torch)).toBe(true); // 壁
    // 上だけにブロックがあっても置けない
    w.setFg(80, GROUND - 6, Block.Stone);
    expect(game.canPlace(80, GROUND - 5, Block.Torch)).toBe(false);
    // 通れるので、プレイヤーと重なってもよい
    expect(game.canPlace(50, GROUND - 1, Block.Torch)).toBe(true);
  });

  it('溶岩に触れている間は 0.5秒ごとに傷を受ける', () => {
    const game = flatGame(50);
    game.world.setFg(50, GROUND - 1, Block.Lava);
    run(game, 1);
    expect(game.health).toBe(MAX_HEALTH - LAVA_DAMAGE);
    run(game, 20);
    expect(game.health).toBe(MAX_HEALTH - LAVA_DAMAGE);
    run(game, 20);
    expect(game.health).toBe(MAX_HEALTH - LAVA_DAMAGE * 2);
    // 離れると傷を受けない
    game.player.teleport(60.125, GROUND - 1.75);
    run(game, 60);
    expect(game.health).toBe(MAX_HEALTH - LAVA_DAMAGE * 2);
  });

  it('溶岩は掘れない。強いつるはしほど深い層を掘れる', () => {
    const game = flatGame(50);
    const w = game.world;
    w.setFg(51, GROUND, Block.Lava);
    w.setFg(52, GROUND, Block.CrystalRock);
    w.setFg(53, GROUND, Block.HotRock);
    expect(game.canDig(51, GROUND, 5)).toBe(false);
    expect(game.canDig(52, GROUND, 2)).toBe(false);
    expect(game.canDig(52, GROUND, 3)).toBe(true);
    expect(game.canDig(53, GROUND, 3)).toBe(false);
    expect(game.canDig(53, GROUND, 4)).toBe(true);
  });
});

describe('層の生成', () => {
  const seed = 2024;
  const g = generateWorld(seed);

  function countRow(y: number, id: number): number {
    let n = 0;
    for (let x = 0; x < W; x++) if (g.fg[y * W + x] === id) n++;
    return n;
  }

  it('石の層の下に結晶の層、その下に溶岩の層があり、最深部は熱岩で埋まる', () => {
    expect(countRow(220, Block.CrystalRock)).toBe(0);
    expect(countRow(310, Block.CrystalRock)).toBeGreaterThan(countRow(310, Block.Stone));
    expect(countRow(400, Block.HotRock)).toBeGreaterThan(countRow(400, Block.CrystalRock));
    // 最深部が熱岩だけなのは3〜4段階目の世界（5段階目は遺跡が入る）
    const g3 = generateWorld(seed, { stage: 3 });
    for (const y of [450, 470, 485]) {
      let hot = 0;
      for (let x = 0; x < W; x++) if (g3.fg[y * W + x] === Block.HotRock || g3.fg[y * W + x] === Block.MithrilOre) hot++;
      expect(hot).toBe(W);
    }
    // 壁も層ごとに変わる
    expect(g.bg[310 * W + 500]).toBe(Wall.Crystal);
    expect(g.bg[470 * W + 500]).toBe(Wall.Hot);
  });

  it('層の境目はまっすぐではない', () => {
    // 結晶岩が出始める高さが列ごとにばらつく
    const tops = new Set<number>();
    for (let x = 0; x < W; x += 25) {
      for (let y = 200; y < CRYSTAL_LAYER_BOTTOM; y++) {
        if (g.fg[y * W + x] === Block.CrystalRock) {
          tops.add(y);
          break;
        }
      }
    }
    expect(tops.size).toBeGreaterThan(5);
  });

  it('銀鉱石は結晶の層、ミスリル鉱石は溶岩の層に出て、光る結晶もある', () => {
    let silver = 0;
    let mithril = 0;
    let glow = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = g.fg[y * W + x];
        if (v === Block.SilverOre) {
          silver++;
          expect(y).toBeGreaterThan(250);
          expect(y).toBeLessThan(380);
        } else if (v === Block.MithrilOre) {
          mithril++;
          expect(y).toBeGreaterThan(350);
        } else if (v === Block.GlowCrystal) {
          glow++;
        }
      }
    }
    expect(silver).toBeGreaterThan(300);
    expect(mithril).toBeGreaterThan(300);
    expect(glow).toBeGreaterThan(50);
  });

  it('溶岩は溶岩の層の洞窟の底にたまり、下が支えられている', () => {
    let lava = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (g.fg[y * W + x] !== Block.Lava) continue;
        lava++;
        expect(y).toBeGreaterThan(340);
        const below = g.fg[(y + 1) * W + x];
        expect(below === Block.Lava || blockDef(below).solid).toBe(true);
      }
    }
    expect(lava).toBeGreaterThan(100);
  });

  it('宝箱が60個ほど、洞窟の床に置かれ、層ごとの宝が入っている', () => {
    expect(g.chests.length).toBeGreaterThanOrEqual(40);
    expect(g.chests.length).toBeLessThanOrEqual(70);
    for (const c of g.chests) {
      for (let k = 0; k < 4; k++) {
        const x = c.x + (k % 2);
        const y = c.y + (k >> 1);
        expect(g.fg[y * W + x]).toBe(Block.TreasureChestBase + k);
      }
      expect(blockDef(g.fg[(c.y + 2) * W + c.x]).solid).toBe(true);
      expect(blockDef(g.fg[(c.y + 2) * W + c.x + 1]).solid).toBe(true);
      expect(c.items.length).toBeGreaterThan(0);
      const layer = c.y < 260 ? 'stone' : c.y < 360 ? 'crystal' : 'lava';
      const allowed = new Set(LOOT[layer].map((e) => e.item));
      for (const it of c.items) expect(allowed.has(it.item)).toBe(true);
    }
    const layers = new Set(g.chests.map((c) => (c.y < 260 ? 0 : c.y < 360 ? 1 : 2)));
    expect(layers.size).toBe(3);
  });

  it('同じシード値なら同じ世界・同じ宝箱になる', () => {
    const again = generateWorld(seed);
    expect(sameBytes(again.fg, g.fg)).toBe(true);
    expect(sameBytes(again.bg, g.bg)).toBe(true);
    expect(again.chests).toEqual(g.chests);
    const world = createWorld(seed);
    expect(world.chests.size).toBe(g.chests.length);
  });

  it('2段階目の世界には新しい層がない', () => {
    const old = generateWorld(seed, { stage: 2 });
    expect(old.chests).toEqual([]);
    expect(old.fg.some((v) => v === Block.CrystalRock || v === Block.HotRock || v === Block.Lava)).toBe(false);
  });
});

describe('セーブの変換（版2 → 版3）', () => {
  it('変えた地形を保ったまま、新しい層と宝箱が足される', async () => {
    const seed = 31;
    const old = generateWorld(seed, { stage: 2 });
    const dug = 300 * W + 500;
    const built = 90 * W + 300;
    old.fg[dug] = Block.Air;
    old.fg[built] = Block.Stone;
    const inventory = new Array(INVENTORY_SLOTS).fill(null);
    inventory[0] = { item: Item.IronPickaxe, count: 1 };
    const v2 = {
      version: 2,
      seed,
      fg: await compressBytes(old.fg),
      bg: await compressBytes(old.bg),
      player: { x: 500.125, y: 98.25, facing: 1 },
      inventory,
      selected: 0,
      health: 70,
      bags: [],
      savedAt: 0,
    };
    const state = await decodeSave(structuredClone(v2));
    expect(state.fg[dug]).toBe(Block.Air);
    expect(state.fg[built]).toBe(Block.Stone);
    expect(state.health).toBe(70);
    expect(state.inventory[0]).toEqual({ item: Item.IronPickaxe, count: 1 });

    // 変えたマス以外は、新しく作った3段階目の世界と同じ
    const fresh = generateWorld(seed);
    let diff = 0;
    for (let i = 0; i < state.fg.length; i++) if (i !== dug && i !== built && state.fg[i] !== fresh.fg[i]) diff++;
    expect(diff).toBe(0);
    expect(sameBytes(state.bg, fresh.bg)).toBe(true);
    expect(state.chests.length).toBe(fresh.chests.length);

    // 読み込んだゲームで宝箱の中身が出る
    const game = Game.fromSave(state);
    const c = state.chests[0];
    expect(game.world.chestAt(c.x, c.y)?.slots.filter(Boolean).length).toBeGreaterThan(0);
  });

  it('宝箱の場所をプレイヤーが埋めていたら、その宝箱は置かない', async () => {
    const seed = 31;
    const fresh = generateWorld(seed);
    const c = fresh.chests[0];
    const old = generateWorld(seed, { stage: 2 });
    // 宝箱の場所（2段階目では石）を、空気に掘ってから土で埋め直した、とする
    // → 版2の世界と違うマスなので、そのまま残る
    old.fg[c.y * W + c.x] = Block.Dirt;
    const v2 = {
      version: 2,
      seed,
      fg: await compressBytes(old.fg),
      bg: await compressBytes(old.bg),
      player: { x: 500.125, y: 98.25, facing: 1 },
      inventory: new Array(INVENTORY_SLOTS).fill(null),
      selected: 0,
      health: MAX_HEALTH,
      bags: [],
      savedAt: 0,
    };
    const state = await decodeSave(structuredClone(v2));
    expect(state.fg[c.y * W + c.x]).toBe(Block.Dirt);
    expect(state.chests.some((s) => s.x === c.x && s.y === c.y)).toBe(false);
    expect(state.chests.length).toBe(fresh.chests.length - 1);
  });
});
