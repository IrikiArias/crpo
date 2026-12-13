// ブロック・壁・アイテム・台の番号。定義表（blocks.ts / walls.ts / items.ts / furniture.ts）はこの番号の順に並べる。
// 番号はセーブデータに入るので、一度決めた番号は変えないこと。

export const Block = {
  Air: 0,
  Grass: 1,
  Dirt: 2,
  Stone: 3,
  Trunk: 4,
  Leaves: 5,
  Bedrock: 6,
  CopperOre: 7,
  IronOre: 8,
  /** 作業台（横2×縦1）の部分は 9〜10 */
  WorkbenchBase: 9,
  /** かまど（横2×縦2）の部分は 11〜14 */
  FurnaceBase: 11,
  /** 金床（横2×縦1）の部分は 15〜16 */
  AnvilBase: 15,
  CrystalRock: 17,
  SilverOre: 18,
  GlowCrystal: 19,
  HotRock: 20,
  MithrilOre: 21,
  Lava: 22,
  Torch: 23,
  /** 木の箱（横2×縦2）の部分は 24〜27 */
  WoodChestBase: 24,
  /** 宝箱（横2×縦2）の部分は 28〜31 */
  TreasureChestBase: 28,
  /** 魔法の台（横2×縦2）の部分は 32〜35 */
  MagicTableBase: 32,
  Planks: 36,
  StoneBrick: 37,
  CrystalTile: 38,
  HotBrick: 39,
  Glass: 40,
  Ladder: 41,
  IronBlock: 42,
  Lantern: 43,
  /** かぶ（育つ段階ごと。46 が育ちきった物） */
  Turnip0: 44,
  Turnip1: 45,
  Turnip2: 46,
  Sapling: 47,
  /** 閉じた扉（横1×縦3）の部分は 48〜50 */
  DoorClosedBase: 48,
  /** 開いた扉（横1×縦3）の部分は 51〜53 */
  DoorOpenBase: 51,
  /** ベッド（横3×縦1）の部分は 54〜56 */
  BedBase: 54,
  RuinBrick: 57,
  AncientLamp: 58,
} as const;

export const Wall = {
  None: 0,
  Dirt: 1,
  Stone: 2,
  Crystal: 3,
  Hot: 4,
  Wood: 5,
  Brick: 6,
  Tile: 7,
  Ruin: 8,
} as const;

export const Item = {
  None: 0,
  WoodPickaxe: 1,
  Dirt: 2,
  Stone: 3,
  Wood: 4,
  CopperOre: 5,
  IronOre: 6,
  CopperBar: 7,
  IronBar: 8,
  Workbench: 9,
  Furnace: 10,
  Anvil: 11,
  CopperPickaxe: 12,
  IronPickaxe: 13,
  CrystalRock: 14,
  SilverOre: 15,
  Gem: 16,
  HotRock: 17,
  MithrilOre: 18,
  SilverBar: 19,
  MithrilBar: 20,
  Torch: 21,
  WoodChest: 22,
  TreasureChest: 23,
  MagicTable: 24,
  SilverPickaxe: 25,
  MithrilPickaxe: 26,
  StoneBrick: 27,
  CrystalTile: 28,
  HotBrick: 29,
  Glass: 30,
  Ladder: 31,
  Door: 32,
  Bed: 33,
  WoodWall: 34,
  BrickWall: 35,
  TileWall: 36,
  Hammer: 37,
  Coin: 38,
  TurnipSeed: 39,
  Sapling: 40,
  Turnip: 41,
  BakedTurnip: 42,
  Lantern: 43,
  IronBlock: 44,
  WoodSword: 45,
  CopperSword: 46,
  IronSword: 47,
  SilverSword: 48,
  MithrilSword: 49,
  LegendSword: 50,
  CopperArmor: 51,
  IronArmor: 52,
  SilverArmor: 53,
  MithrilArmor: 54,
  LegendArmor: 55,
  EarthCore: 56,
  RuinBrick: 57,
  AncientLamp: 58,
  RuinWall: 59,
} as const;

/** 住人 */
export const Resident = {
  Merchant: 0,
  Smith: 1,
  Explorer: 2,
} as const;

/** 敵 */
export const Enemy = {
  Mud: 0,
  Bat: 1,
  Crab: 2,
  FireSpirit: 3,
  Guard: 4,
} as const;

/** 台（複数マスの置ける物） */
export const Furniture = {
  Workbench: 0,
  Furnace: 1,
  Anvil: 2,
  WoodChest: 3,
  TreasureChest: 4,
  MagicTable: 5,
  DoorClosed: 6,
  DoorOpen: 7,
  Bed: 8,
} as const;
