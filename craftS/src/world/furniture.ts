// 台（複数マスの置ける物）の定義表。種類を増やすときは ids.ts に番号を足し、ここに1行足す。
// 台の各マスは「部分」として別のブロック番号を持つ（左上から横へ順に baseBlock, baseBlock+1, …）。
import { PAL } from '../palette';
import type { DigSound } from './blocks';
import { Block, Furniture, Item } from './ids';

export type FurnitureArt = 'workbench' | 'furnace' | 'anvil' | 'woodChest' | 'treasureChest' | 'magicTable' | 'doorClosed' | 'doorOpen' | 'bed';

export interface FurnitureDef {
  id: number;
  name: string;
  /** 大きさ（マス） */
  w: number;
  h: number;
  /** 左上の部分のブロック番号 */
  baseBlock: number;
  /** 掘ると手に入り、置くと使うアイテム */
  item: number;
  hardness: number;
  art: FurnitureArt;
  /** 破片の色 */
  colors: readonly [string, string, string];
  sound: DigSound;
  /** 光の強さ（0 は光らない） */
  light: number;
  /** 物をしまえる枠の数（0 は箱ではない） */
  storage: number;
  /** 通れないか（閉じた扉） */
  solid: boolean;
  /** 「使う」と入れ替わる台（扉の開け閉め）。null は入れ替わらない */
  toggle: number | null;
  /** 「使う」と復活する場所になる（ベッド） */
  bed: boolean;
}

const wood = [PAL.woodLight, PAL.woodMid, PAL.woodDark] as const;
const stone = [PAL.stoneLight, PAL.stoneMid, PAL.stoneDark] as const;

type Row = Omit<FurnitureDef, 'solid' | 'toggle' | 'bed' | 'light' | 'storage'> & Partial<Pick<FurnitureDef, 'solid' | 'toggle' | 'bed' | 'light' | 'storage'>>;

const ROWS: Row[] = [
  { id: Furniture.Workbench, name: '作業台', w: 2, h: 1, baseBlock: Block.WorkbenchBase, item: Item.Workbench, hardness: 0.5, art: 'workbench', colors: wood, sound: 'wood' },
  { id: Furniture.Furnace, name: 'かまど', w: 2, h: 2, baseBlock: Block.FurnaceBase, item: Item.Furnace, hardness: 0.8, art: 'furnace', colors: stone, sound: 'hard', light: 3 },
  { id: Furniture.Anvil, name: '金床', w: 2, h: 1, baseBlock: Block.AnvilBase, item: Item.Anvil, hardness: 0.8, art: 'anvil', colors: stone, sound: 'hard' },
  { id: Furniture.WoodChest, name: '木の箱', w: 2, h: 2, baseBlock: Block.WoodChestBase, item: Item.WoodChest, hardness: 0.5, art: 'woodChest', colors: wood, sound: 'wood', storage: 20 },
  { id: Furniture.TreasureChest, name: '宝箱', w: 2, h: 2, baseBlock: Block.TreasureChestBase, item: Item.TreasureChest, hardness: 0.8, art: 'treasureChest', colors: [PAL.yellow, PAL.woodMid, PAL.woodDark], sound: 'wood', storage: 20 },
  { id: Furniture.MagicTable, name: '魔法の台', w: 2, h: 2, baseBlock: Block.MagicTableBase, item: Item.MagicTable, hardness: 0.8, art: 'magicTable', colors: [PAL.crystalLight, PAL.crystalMid, PAL.crystalDark], sound: 'hard' },
  { id: Furniture.DoorClosed, name: '扉', w: 1, h: 3, baseBlock: Block.DoorClosedBase, item: Item.Door, hardness: 0.5, art: 'doorClosed', colors: wood, sound: 'wood', solid: true, toggle: Furniture.DoorOpen },
  { id: Furniture.DoorOpen, name: '扉', w: 1, h: 3, baseBlock: Block.DoorOpenBase, item: Item.Door, hardness: 0.5, art: 'doorOpen', colors: wood, sound: 'wood', toggle: Furniture.DoorClosed },
  { id: Furniture.Bed, name: 'ベッド', w: 3, h: 1, baseBlock: Block.BedBase, item: Item.Bed, hardness: 0.5, art: 'bed', colors: [PAL.white, PAL.red, PAL.woodDark], sound: 'wood', bed: true },
];

export const FURNITURE: readonly FurnitureDef[] = ROWS.map((r) => ({
  solid: false,
  toggle: null,
  bed: false,
  light: 0,
  storage: 0,
  ...r,
}));

export function furnitureDef(id: number): FurnitureDef | null {
  return FURNITURE[id] ?? null;
}

/** 扉（閉じても開いても） */
export function isDoor(id: number): boolean {
  return id === Furniture.DoorClosed || id === Furniture.DoorOpen;
}
