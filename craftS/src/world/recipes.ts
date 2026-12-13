// レシピの定義表。レシピを増やすときはここに1行足す。
import { Furniture, Item, Resident } from './ids';

export interface Ingredient {
  item: number;
  count: number;
}

export interface Recipe {
  result: number;
  count: number;
  ingredients: readonly Ingredient[];
  /** 近くに必要な台の番号。null は手元で作れる */
  station: number | null;
  /** 世界にいる必要がある住人。null は要らない */
  resident: number | null;
}

const r = (result: number, ingredients: [number, number][], station: number | null, count = 1, resident: number | null = null): Recipe => ({
  result,
  count,
  ingredients: ingredients.map(([item, n]) => ({ item, count: n })),
  station,
  resident,
});

export const RECIPES: readonly Recipe[] = [
  r(Item.Workbench, [[Item.Wood, 10]], null),
  r(Item.Furnace, [[Item.Stone, 20], [Item.Wood, 4]], Furniture.Workbench),
  r(Item.CopperBar, [[Item.CopperOre, 3]], Furniture.Furnace),
  r(Item.IronBar, [[Item.IronOre, 3]], Furniture.Furnace),
  r(Item.CopperPickaxe, [[Item.CopperBar, 8], [Item.Wood, 3]], Furniture.Workbench),
  r(Item.Anvil, [[Item.IronBar, 5]], Furniture.Workbench),
  r(Item.IronPickaxe, [[Item.IronBar, 10], [Item.Wood, 3]], Furniture.Anvil),
  r(Item.Torch, [[Item.Wood, 1], [Item.Stone, 1]], Furniture.Workbench, 4),
  r(Item.WoodChest, [[Item.Wood, 8]], Furniture.Workbench),
  r(Item.SilverBar, [[Item.SilverOre, 3]], Furniture.Furnace),
  r(Item.SilverPickaxe, [[Item.SilverBar, 10], [Item.Wood, 3]], Furniture.Anvil),
  r(Item.MagicTable, [[Item.Gem, 10], [Item.SilverBar, 5]], Furniture.Anvil),
  r(Item.MithrilBar, [[Item.MithrilOre, 4]], Furniture.Furnace),
  r(Item.MithrilPickaxe, [[Item.MithrilBar, 12], [Item.Gem, 3]], Furniture.MagicTable),
  // ---- 4段階目：建築 ----
  r(Item.Hammer, [[Item.Wood, 8]], Furniture.Workbench),
  r(Item.Door, [[Item.Wood, 6]], Furniture.Workbench),
  r(Item.Bed, [[Item.Wood, 15]], Furniture.Workbench),
  r(Item.Ladder, [[Item.Wood, 2]], Furniture.Workbench, 3),
  r(Item.WoodWall, [[Item.Wood, 1]], Furniture.Workbench, 4),
  r(Item.StoneBrick, [[Item.Stone, 1]], Furniture.Workbench),
  r(Item.BrickWall, [[Item.StoneBrick, 1]], Furniture.Workbench, 4),
  r(Item.CrystalTile, [[Item.CrystalRock, 1]], Furniture.Workbench),
  r(Item.TileWall, [[Item.CrystalTile, 1]], Furniture.Workbench, 4),
  r(Item.HotBrick, [[Item.HotRock, 1]], Furniture.Furnace),
  r(Item.Glass, [[Item.CrystalRock, 1]], Furniture.Furnace, 2),
  r(Item.BakedTurnip, [[Item.Turnip, 1]], Furniture.Furnace),
  // ---- 鍛冶屋がいると作れる ----
  r(Item.Lantern, [[Item.IronBar, 1], [Item.Torch, 1]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.IronBlock, [[Item.IronBar, 2]], Furniture.Anvil, 1, Resident.Smith),
  // ---- 5段階目：剣と鎧 ----
  r(Item.WoodSword, [[Item.Wood, 7]], Furniture.Workbench),
  r(Item.CopperSword, [[Item.CopperBar, 6], [Item.Wood, 2]], Furniture.Workbench),
  r(Item.IronSword, [[Item.IronBar, 8]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.SilverSword, [[Item.SilverBar, 8]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.MithrilSword, [[Item.MithrilBar, 10], [Item.Gem, 2]], Furniture.MagicTable, 1, Resident.Smith),
  r(Item.LegendSword, [[Item.EarthCore, 3], [Item.MithrilBar, 10]], Furniture.MagicTable),
  r(Item.CopperArmor, [[Item.CopperBar, 12]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.IronArmor, [[Item.IronBar, 15]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.SilverArmor, [[Item.SilverBar, 15]], Furniture.Anvil, 1, Resident.Smith),
  r(Item.MithrilArmor, [[Item.MithrilBar, 18]], Furniture.MagicTable, 1, Resident.Smith),
  r(Item.LegendArmor, [[Item.EarthCore, 2], [Item.MithrilBar, 15]], Furniture.MagicTable),
];

/** 今使える台と、世界にいる住人で作れるレシピ（材料が足りるかは問わない） */
export function availableRecipes(stations: ReadonlySet<number>, residents: ReadonlySet<number> = new Set()): Recipe[] {
  return RECIPES.filter((x) => (x.station === null || stations.has(x.station)) && (x.resident === null || residents.has(x.resident)));
}

/** その住人がいると作れるようになるレシピ */
export function recipesTaughtBy(resident: number): Recipe[] {
  return RECIPES.filter((x) => x.resident === resident);
}
