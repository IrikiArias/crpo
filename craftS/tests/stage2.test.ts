import { describe, expect, it } from 'vitest';
import { FALL_DAMAGE_PER_TILE, FALL_SAFE_DISTANCE, INVENTORY_SLOTS, IRON_MAX_Y, IRON_MIN_Y, MAX_HEALTH, SPAWN_COLUMN, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { Inventory } from '../src/player/inventory';
import { Player } from '../src/player/player';
import { BLOCKS } from '../src/world/blocks';
import { FURNITURE } from '../src/world/furniture';
import { generateWorld } from '../src/world/generate';
import { Block, Furniture, Item, Resident } from '../src/world/ids';
import { RECIPES, availableRecipes } from '../src/world/recipes';
import { World } from '../src/world/world';

const GROUND = 100;
const dt = 1 / 60;

/** 100マス目から下が石の、平らな世界 */
function flatGame(px = 50): Game {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  const world = new World(1, fg, bg, new Int16Array(W).fill(GROUND));
  const inv = new Inventory();
  inv.add(Item.WoodPickaxe, 1);
  return new Game(world, new Player(px + 0.125, GROUND - 1.75), inv);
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

describe('定義表', () => {
  it('台の部分のブロックが番号どおりに並ぶ', () => {
    BLOCKS.forEach((d, i) => expect(d.id).toBe(i));
    for (const f of FURNITURE) {
      for (let k = 0; k < f.w * f.h; k++) expect(BLOCKS[f.baseBlock + k].furniture?.id).toBe(f.id);
    }
  });
});

describe('持ち物（40枠）', () => {
  it('画面下の10枠 → かばんの順に入り、40枠まで入る', () => {
    const inv = new Inventory();
    for (let i = 0; i < INVENTORY_SLOTS; i++) inv.add(Item.Workbench, 99);
    expect(inv.slots.every((s) => s?.item === Item.Workbench && s.count === 99)).toBe(true);
    expect(inv.add(Item.Dirt, 1)).toBe(1);
  });

  it('枠を持ち上げて置く・重ねる・入れ替える', () => {
    const inv = new Inventory();
    inv.slots[0] = { item: Item.Dirt, count: 990 };
    inv.slots[12] = { item: Item.Dirt, count: 20 };
    inv.slots[13] = { item: Item.Stone, count: 5 };
    inv.clickSlot(12); // 持ち上げる
    expect(inv.held).toEqual({ item: Item.Dirt, count: 20 });
    inv.clickSlot(0); // 重ねる（999まで）
    expect(inv.slots[0]?.count).toBe(999);
    expect(inv.held?.count).toBe(11);
    inv.clickSlot(13); // 入れ替える
    expect(inv.slots[13]).toEqual({ item: Item.Dirt, count: 11 });
    expect(inv.held).toEqual({ item: Item.Stone, count: 5 });
    inv.returnHeld(); // 元の枠（12）に戻す
    expect(inv.slots[12]).toEqual({ item: Item.Stone, count: 5 });
    expect(inv.held).toBeNull();
  });
});

describe('レシピとクラフト', () => {
  it('台がなければ手元のレシピだけ', () => {
    expect(availableRecipes(new Set()).map((r) => r.result)).toEqual([Item.Workbench]);
    expect(availableRecipes(new Set([Furniture.Workbench, Furniture.Furnace, Furniture.Anvil, Furniture.MagicTable]), new Set([Resident.Merchant, Resident.Smith])).length).toBe(RECIPES.length);
  });

  it('材料が足りれば作れて、材料が減る', () => {
    const game = flatGame();
    const bench = RECIPES.find((r) => r.result === Item.Workbench)!;
    game.inventory.add(Item.Wood, 9);
    expect(game.craft(bench)).toBe(false);
    game.inventory.add(Item.Wood, 3);
    expect(game.craft(bench)).toBe(true);
    expect(game.inventory.count(Item.Wood)).toBe(2);
    expect(game.inventory.count(Item.Workbench)).toBe(1);
  });

  it('持ち物に入りきらなければ作れない', () => {
    const game = flatGame();
    for (let i = 1; i < INVENTORY_SLOTS; i++) game.inventory.slots[i] = { item: Item.Stone, count: 999 };
    game.inventory.slots[0] = { item: Item.Wood, count: 10 };
    // 木材の枠が空くので作業台は入る
    expect(game.craft(RECIPES[0])).toBe(true);
    game.inventory.slots[0] = { item: Item.Wood, count: 20 };
    // 木材が10残るので入らない
    expect(game.craft(RECIPES[0])).toBe(false);
  });

  it('台の近く（5マス以内）にいるときだけ、その台のレシピが出る', () => {
    const game = flatGame(50);
    game.inventory.add(Item.Workbench, 1);
    game.inventory.select(1);
    expect(game.placeFurniture(53, GROUND - 1, Furniture.Workbench)).toBe(true);
    game.updateRecipes();
    expect(game.recipes.some((r) => r.result === Item.Furnace)).toBe(true);
    game.player.teleport(70, GROUND - 1.75);
    game.updateRecipes();
    expect(game.recipes.some((r) => r.result === Item.Furnace)).toBe(false);
  });
});

describe('複数マスの台', () => {
  it('下の段の真下すべてに足場が要り、置くと全部のマスが埋まる', () => {
    const game = flatGame(50);
    const w = game.world;
    // 足場の片側に穴があると置けない
    w.setFg(56, GROUND, Block.Air);
    expect(game.canPlaceFurniture(Furniture.Furnace, 55, GROUND - 1)).toBe(false);
    expect(game.canPlaceFurniture(Furniture.Furnace, 57, GROUND - 1)).toBe(true);
    // 宙に浮いていると置けない
    expect(game.canPlaceFurniture(Furniture.Furnace, 57, GROUND - 3)).toBe(false);
    // プレイヤーと重なると置けない
    expect(game.canPlaceFurniture(Furniture.Workbench, 49, GROUND - 1)).toBe(false);

    game.inventory.add(Item.Furnace, 2);
    game.inventory.select(1);
    expect(game.placeFurniture(57, GROUND - 1, Furniture.Furnace)).toBe(true);
    expect(w.getFg(57, GROUND - 2)).toBe(Block.FurnaceBase);
    expect(w.getFg(58, GROUND - 2)).toBe(Block.FurnaceBase + 1);
    expect(w.getFg(57, GROUND - 1)).toBe(Block.FurnaceBase + 2);
    expect(w.getFg(58, GROUND - 1)).toBe(Block.FurnaceBase + 3);
    expect(game.inventory.count(Item.Furnace)).toBe(1);
  });

  it('どの部分を掘っても台全体が消えて1つ持ち物に入る。台の下は掘れない', () => {
    const game = flatGame(50);
    const w = game.world;
    w.setFurniture(Furniture.Furnace, 57, GROUND - 2);
    expect(game.canDig(57, GROUND, 1)).toBe(false);
    expect(game.canDig(58, GROUND, 1)).toBe(false);
    expect(game.canDig(59, GROUND, 1)).toBe(true);
    game.breakBlock(58, GROUND - 2); // 右上の部分
    for (const [x, y] of [[57, GROUND - 2], [58, GROUND - 2], [57, GROUND - 1], [58, GROUND - 1]]) expect(w.getFg(x, y)).toBe(Block.Air);
    expect(game.inventory.count(Item.Furnace)).toBe(1);
    expect(game.canDig(57, GROUND, 1)).toBe(true);
  });

  it('つるはしの強さが足りないブロックは掘れない', () => {
    const game = flatGame(50);
    game.world.setFg(52, GROUND, Block.IronOre);
    game.world.setFg(53, GROUND, Block.CopperOre);
    expect(game.canDig(52, GROUND, 1)).toBe(false);
    expect(game.canDig(52, GROUND, 2)).toBe(true);
    expect(game.canDig(53, GROUND, 1)).toBe(true);
  });
});

describe('落下ダメージと復活', () => {
  function dropFrom(game: Game, height: number): void {
    game.player.teleport(50.125, GROUND - 1.75 - height);
    run(game, 240);
  }

  it('8マスまでなら痛くない', () => {
    const game = flatGame();
    dropFrom(game, FALL_SAFE_DISTANCE);
    expect(game.health).toBe(MAX_HEALTH);
  });

  it('超えた1マスにつき10の傷を受ける', () => {
    const game = flatGame();
    dropFrom(game, 12);
    expect(game.health).toBe(MAX_HEALTH - (12 - FALL_SAFE_DISTANCE) * FALL_DAMAGE_PER_TILE);
  });

  it('時間がたつと回復する', () => {
    const game = flatGame();
    dropFrom(game, 12);
    const hurt = game.health;
    run(game, 60 * 7);
    expect(game.health).toBeGreaterThan(hurt);
  });

  it('倒れると素材の半分が袋に残り、道具は失わず、開始位置で復活する。袋に触れると取り戻せる', () => {
    const game = flatGame();
    game.inventory.add(Item.Dirt, 11);
    game.inventory.add(Item.CopperBar, 1);
    dropFrom(game, 30);
    expect(game.health).toBe(MAX_HEALTH);
    expect(Math.floor(game.player.centerX)).toBe(SPAWN_COLUMN);
    expect(game.inventory.count(Item.WoodPickaxe)).toBe(1);
    expect(game.inventory.count(Item.Dirt)).toBe(6);
    expect(game.inventory.count(Item.CopperBar)).toBe(1); // 1個の半分は0なので残る
    expect(game.bags.length).toBe(1);
    expect(game.bags[0].items).toEqual([{ item: Item.Dirt, count: 5 }]);

    // 袋のところへ行くと取り戻せる
    const bag = game.bags[0];
    game.player.teleport(bag.x, GROUND - 1.75);
    run(game, 2);
    expect(game.bags.length).toBe(0);
    expect(game.inventory.count(Item.Dirt)).toBe(11);
  });
});

describe('鉱石の生成', () => {
  it('銅鉱石は浅いところ、鉄鉱石は石の層に出る', () => {
    const g = generateWorld(2024);
    let copper = 0;
    let iron = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = g.fg[y * W + x];
        if (v === Block.CopperOre) {
          copper++;
          expect(y).toBeGreaterThan(g.surface[x]);
        }
        if (v === Block.IronOre) {
          iron++;
          expect(y).toBeGreaterThanOrEqual(IRON_MIN_Y - 10);
          expect(y).toBeLessThanOrEqual(IRON_MAX_Y + 10);
        }
      }
    }
    expect(copper).toBeGreaterThan(500);
    expect(iron).toBeGreaterThan(300);
  });
});
