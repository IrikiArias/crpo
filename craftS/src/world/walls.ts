// 背景の壁の定義表。種類を増やすときは ids.ts に番号を足し、ここに1行足す。
import { PAL } from '../palette';
import { Item, Wall } from './ids';

export type WallArt = 'none' | 'dirtWall' | 'stoneWall' | 'plankWall' | 'brickWall' | 'tileWall' | 'ruinWall';

export interface WallDef {
  id: number;
  name: string;
  art: WallArt;
  /** 明・暗の2色。前景より暗い色を使う */
  colors: readonly [string, string];
  /** ハンマーで壊すのにかかる秒数 */
  hardness: number;
  /** 壊すと手に入るアイテム（自然の壁は null） */
  drop: number | null;
}

/** 自然の壁を壊す時間 */
const NATURAL = 0.4;

export const WALLS: readonly WallDef[] = [
  { id: Wall.None, name: 'なし', art: 'none', colors: [PAL.sky, PAL.sky], hardness: 0, drop: null },
  { id: Wall.Dirt, name: '土の壁', art: 'dirtWall', colors: [PAL.wallDirtLight, PAL.wallDirtDark], hardness: NATURAL, drop: null },
  { id: Wall.Stone, name: '石の壁', art: 'stoneWall', colors: [PAL.wallStoneLight, PAL.wallStoneDark], hardness: NATURAL, drop: null },
  { id: Wall.Crystal, name: '結晶岩の壁', art: 'stoneWall', colors: [PAL.crystalDark, PAL.shadow], hardness: NATURAL, drop: null },
  { id: Wall.Hot, name: '熱岩の壁', art: 'stoneWall', colors: [PAL.hotDark, PAL.outline], hardness: NATURAL, drop: null },
  { id: Wall.Wood, name: '木の壁', art: 'plankWall', colors: [PAL.woodDark, PAL.wallDirtDark], hardness: 0.3, drop: Item.WoodWall },
  { id: Wall.Brick, name: '石レンガの壁', art: 'brickWall', colors: [PAL.wallStoneLight, PAL.outline], hardness: 0.4, drop: Item.BrickWall },
  { id: Wall.Tile, name: '結晶のタイルの壁', art: 'tileWall', colors: [PAL.crystalDark, PAL.shadow], hardness: 0.4, drop: Item.TileWall },
  { id: Wall.Ruin, name: '遺跡の壁', art: 'ruinWall', colors: [PAL.ruinDark, PAL.shadow], hardness: 0.5, drop: Item.RuinWall },
];

export function wallDef(id: number): WallDef {
  return WALLS[id] ?? WALLS[0];
}
