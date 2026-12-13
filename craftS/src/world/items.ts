// アイテムの定義表。種類を増やすときは ids.ts に番号を足し、ここに1行足す。
import { FURNITURE_STACK, MAX_STACK } from '../config';
import { Block, Furniture, Item, Wall } from './ids';

/** アイテムの絵：ブロック・壁の絵をそのまま使うか、専用の絵（render/tileArt.ts の ITEM_PAINTERS）を使う */
export type ItemArt =
  | 'woodPickaxe'
  | 'copperPickaxe'
  | 'ironPickaxe'
  | 'silverPickaxe'
  | 'mithrilPickaxe'
  | 'copperBar'
  | 'ironBar'
  | 'silverBar'
  | 'mithrilBar'
  | 'gem'
  | 'workbench'
  | 'furnace'
  | 'anvil'
  | 'woodChest'
  | 'treasureChest'
  | 'magicTable'
  | 'door'
  | 'bed'
  | 'hammer'
  | 'coin'
  | 'seed'
  | 'turnip'
  | 'bakedTurnip'
  | 'woodSword'
  | 'copperSword'
  | 'ironSword'
  | 'silverSword'
  | 'mithrilSword'
  | 'legendSword'
  | 'copperArmor'
  | 'ironArmor'
  | 'silverArmor'
  | 'mithrilArmor'
  | 'legendArmor'
  | 'earthCore';
export type ItemIcon = { kind: 'block'; block: number } | { kind: 'wall'; wall: number } | { kind: 'art'; art: ItemArt } | null;

/** 道具の種類：つるはし＝ブロックを掘る、ハンマー＝壁を壊す */
export type ToolKind = 'pickaxe' | 'hammer';

export interface ItemDef {
  id: number;
  name: string;
  maxStack: number;
  /** 道具なら、種類と強さ（掘れるブロック）と速さ（掘る時間 = 硬さ ÷ 速さ） */
  tool: { kind: ToolKind; strength: number; speed: number } | null;
  /** 置けるならそのブロックの番号 */
  places: number | null;
  /** 置けるならその台の番号 */
  furniture: number | null;
  /** 置けるならその壁の番号 */
  wall: number | null;
  /** 食べると回復する体力（食べ物でなければ 0） */
  food: number;
  /** 剣なら、攻撃力と振る間隔（秒） */
  weapon: { damage: number; interval: number } | null;
  /** 鎧なら、守り（敵から受ける傷を減らす数。鎧でなければ 0） */
  armor: number;
  icon: ItemIcon;
}

const base = { maxStack: MAX_STACK, tool: null, places: null, furniture: null, wall: null, food: 0, weapon: null, armor: 0 } as const;

const material = (id: number, name: string, icon: ItemIcon, places: number | null = null): ItemDef => ({ ...base, id, name, places, icon });
const block = (id: number, name: string, places: number): ItemDef => material(id, name, { kind: 'block', block: places }, places);
const pickaxe = (id: number, name: string, strength: number, speed: number, art: ItemArt): ItemDef => ({
  ...base,
  id,
  name,
  maxStack: 1,
  tool: { kind: 'pickaxe', strength, speed },
  icon: { kind: 'art', art },
});
const station = (id: number, name: string, furniture: number, art: ItemArt): ItemDef => ({ ...base, id, name, maxStack: FURNITURE_STACK, furniture, icon: { kind: 'art', art } });
const wall = (id: number, name: string, w: number): ItemDef => ({ ...base, id, name, wall: w, icon: { kind: 'wall', wall: w } });
const sword = (id: number, name: string, damage: number, interval: number, art: ItemArt): ItemDef => ({ ...base, id, name, maxStack: 1, weapon: { damage, interval }, icon: { kind: 'art', art } });
const armor = (id: number, name: string, defense: number, art: ItemArt): ItemDef => ({ ...base, id, name, maxStack: 1, armor: defense, icon: { kind: 'art', art } });
const food = (id: number, name: string, heal: number, art: ItemArt): ItemDef => ({ ...base, id, name, food: heal, icon: { kind: 'art', art } });

export const ITEMS: readonly ItemDef[] = [
  { ...base, id: Item.None, name: 'なし', maxStack: 0, icon: null },
  pickaxe(Item.WoodPickaxe, '木のつるはし', 1, 1, 'woodPickaxe'),
  block(Item.Dirt, '土', Block.Dirt),
  block(Item.Stone, '石', Block.Stone),
  // 木材を置くと木の板になる
  block(Item.Wood, '木材', Block.Planks),
  material(Item.CopperOre, '銅鉱石', { kind: 'block', block: Block.CopperOre }),
  material(Item.IronOre, '鉄鉱石', { kind: 'block', block: Block.IronOre }),
  material(Item.CopperBar, '銅の延べ棒', { kind: 'art', art: 'copperBar' }),
  material(Item.IronBar, '鉄の延べ棒', { kind: 'art', art: 'ironBar' }),
  station(Item.Workbench, '作業台', Furniture.Workbench, 'workbench'),
  station(Item.Furnace, 'かまど', Furniture.Furnace, 'furnace'),
  station(Item.Anvil, '金床', Furniture.Anvil, 'anvil'),
  pickaxe(Item.CopperPickaxe, '銅のつるはし', 2, 1.4, 'copperPickaxe'),
  pickaxe(Item.IronPickaxe, '鉄のつるはし', 3, 1.8, 'ironPickaxe'),
  block(Item.CrystalRock, '結晶岩', Block.CrystalRock),
  material(Item.SilverOre, '銀鉱石', { kind: 'block', block: Block.SilverOre }),
  material(Item.Gem, '宝石', { kind: 'art', art: 'gem' }),
  block(Item.HotRock, '熱岩', Block.HotRock),
  material(Item.MithrilOre, 'ミスリル鉱石', { kind: 'block', block: Block.MithrilOre }),
  material(Item.SilverBar, '銀の延べ棒', { kind: 'art', art: 'silverBar' }),
  material(Item.MithrilBar, 'ミスリルの延べ棒', { kind: 'art', art: 'mithrilBar' }),
  block(Item.Torch, 'たいまつ', Block.Torch),
  station(Item.WoodChest, '木の箱', Furniture.WoodChest, 'woodChest'),
  station(Item.TreasureChest, '宝箱', Furniture.TreasureChest, 'treasureChest'),
  station(Item.MagicTable, '魔法の台', Furniture.MagicTable, 'magicTable'),
  pickaxe(Item.SilverPickaxe, '銀のつるはし', 4, 2.2, 'silverPickaxe'),
  pickaxe(Item.MithrilPickaxe, 'ミスリルのつるはし', 5, 2.8, 'mithrilPickaxe'),
  // ---- 4段階目 ----
  block(Item.StoneBrick, '石レンガ', Block.StoneBrick),
  block(Item.CrystalTile, '結晶のタイル', Block.CrystalTile),
  block(Item.HotBrick, '熱岩レンガ', Block.HotBrick),
  block(Item.Glass, 'ガラス', Block.Glass),
  block(Item.Ladder, 'はしご', Block.Ladder),
  station(Item.Door, '扉', Furniture.DoorClosed, 'door'),
  station(Item.Bed, 'ベッド', Furniture.Bed, 'bed'),
  wall(Item.WoodWall, '木の壁', Wall.Wood),
  wall(Item.BrickWall, '石レンガの壁', Wall.Brick),
  wall(Item.TileWall, '結晶のタイルの壁', Wall.Tile),
  { ...base, id: Item.Hammer, name: 'ハンマー', maxStack: 1, tool: { kind: 'hammer', strength: 1, speed: 1 }, icon: { kind: 'art', art: 'hammer' } },
  material(Item.Coin, 'コイン', { kind: 'art', art: 'coin' }),
  material(Item.TurnipSeed, 'かぶの種', { kind: 'art', art: 'seed' }, Block.Turnip0),
  block(Item.Sapling, '木の苗', Block.Sapling),
  food(Item.Turnip, 'かぶ', 15, 'turnip'),
  food(Item.BakedTurnip, '焼きかぶ', 40, 'bakedTurnip'),
  block(Item.Lantern, 'ランタン', Block.Lantern),
  block(Item.IronBlock, '鉄のブロック', Block.IronBlock),
  // ---- 5段階目：剣と鎧、遺跡 ----
  sword(Item.WoodSword, '木の剣', 8, 0.45, 'woodSword'),
  sword(Item.CopperSword, '銅の剣', 12, 0.42, 'copperSword'),
  sword(Item.IronSword, '鉄の剣', 18, 0.4, 'ironSword'),
  sword(Item.SilverSword, '銀の剣', 26, 0.38, 'silverSword'),
  sword(Item.MithrilSword, 'ミスリルの剣', 36, 0.35, 'mithrilSword'),
  sword(Item.LegendSword, '伝説の剣', 55, 0.32, 'legendSword'),
  armor(Item.CopperArmor, '銅の鎧', 2, 'copperArmor'),
  armor(Item.IronArmor, '鉄の鎧', 4, 'ironArmor'),
  armor(Item.SilverArmor, '銀の鎧', 7, 'silverArmor'),
  armor(Item.MithrilArmor, 'ミスリルの鎧', 11, 'mithrilArmor'),
  armor(Item.LegendArmor, '伝説の鎧', 16, 'legendArmor'),
  material(Item.EarthCore, '地の核', { kind: 'art', art: 'earthCore' }),
  block(Item.RuinBrick, '遺跡のレンガ', Block.RuinBrick),
  block(Item.AncientLamp, '古代の灯', Block.AncientLamp),
  wall(Item.RuinWall, '遺跡の壁', Wall.Ruin),
];

export function itemDef(id: number): ItemDef | null {
  return id > 0 ? (ITEMS[id] ?? null) : null;
}

/** 道具かどうか（死んだときに落とさない物。剣と鎧も含む） */
export function isTool(id: number): boolean {
  const d = itemDef(id);
  return !!d && (!!d.tool || !!d.weapon || d.armor > 0);
}
