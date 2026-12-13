// 前景のブロックの定義表。種類を増やすときは ids.ts に番号を足し、ここに1行足す。
// 台（作業台など）の部分のブロックは、furniture.ts の表から自動で作る。
import { PAL } from '../palette';
import { FURNITURE } from './furniture';
import { Block, Item } from './ids';

/** タイルの絵の作り方（render/tileArt.ts が使う） */
export type BlockArt =
  | 'none'
  | 'grass'
  | 'dirt'
  | 'stone'
  | 'trunk'
  | 'leaves'
  | 'bedrock'
  | 'copperOre'
  | 'ironOre'
  | 'crystalRock'
  | 'silverOre'
  | 'glowCrystal'
  | 'hotRock'
  | 'mithrilOre'
  | 'lava'
  | 'torch'
  | 'planks'
  | 'stoneBrick'
  | 'crystalTile'
  | 'hotBrick'
  | 'glass'
  | 'ladder'
  | 'ironBlock'
  | 'lantern'
  | 'turnip0'
  | 'turnip1'
  | 'turnip2'
  | 'sapling'
  | 'ruinBrick'
  | 'ancientLamp'
  | 'furniture';

/**
 * 置ける場所の決まり
 * - any：上下左右のどれかにブロックがあるか、背景の壁がある（ふつうのブロック）
 * - torch：背景の壁があるか、左右か下に通れないブロックがある
 * - hang：背景の壁があるか、上か左右に通れないブロックがある（ランタン）
 * - soil：真下が草つきの土か土（種・苗）
 */
export type Mount = 'any' | 'torch' | 'hang' | 'soil';

/** 掘ったときに、決まった物のほかに一定の割合で手に入る物 */
export interface ExtraDrop {
  item: number;
  /** 手に入る割合（0〜1） */
  chance: number;
  min: number;
  max: number;
}

/** 時間がたつと育つブロック（作物・苗） */
export interface Growth {
  /** 次の段階のブロック。'tree' は木になる */
  next: number | 'tree';
  /** 1秒ごとに次へ進む割合 */
  chance: number;
  /** 育つのに要る明るさ（0 はどこでも育つ） */
  minLight: number;
}
/** 掘ったときの音の種類（audio/sfx.ts が使う） */
export type DigSound = 'soft' | 'hard' | 'wood' | 'leaf';

export interface BlockDef {
  id: number;
  name: string;
  /** 速さ1のつるはしで掘るのにかかる秒数。Infinity は掘れない */
  hardness: number;
  /** 掘るのに必要なつるはしの強さ */
  power: number;
  /** 通れないか */
  solid: boolean;
  /** 背景の壁を完全に隠すか */
  opaque: boolean;
  /** 空気に面した辺に縁取りを付けるか */
  outline: boolean;
  /** 掘ると手に入るアイテム */
  drop: number | null;
  art: BlockArt;
  /** 明・中・暗の3色。破片の色にも使う */
  colors: readonly [string, string, string];
  sound: DigSound;
  /** 台の部分なら、どの台のどこか */
  furniture: { id: number; dx: number; dy: number } | null;
  /** 光の強さ（0〜7。0 は光らない） */
  light: number;
  /** 光を通すか（ふつうは「通れるか」の逆。ガラスは通れないが光を通す） */
  lightPass: boolean;
  /** 置ける場所の決まり */
  mount: Mount;
  /** 触れていると傷を受ける（溶岩） */
  harmful: boolean;
  /** 一定の割合で手に入る物 */
  extra: readonly ExtraDrop[];
  /** 育つなら、その決まり */
  grow: Growth | null;
  /** 登れる（はしご） */
  climbable: boolean;
}

type Optional = 'furniture' | 'power' | 'light' | 'lightPass' | 'mount' | 'harmful' | 'extra' | 'grow' | 'climbable';
type BaseDef = Omit<BlockDef, Optional> & Partial<Pick<BlockDef, Exclude<Optional, 'furniture'>>>;

const CRYSTAL = [PAL.crystalLight, PAL.crystalMid, PAL.crystalDark] as const;
const HOT = [PAL.hotLight, PAL.hotMid, PAL.hotDark] as const;
const WOOD = [PAL.woodLight, PAL.woodMid, PAL.woodDark] as const;
const STONE = [PAL.stoneLight, PAL.stoneMid, PAL.stoneDark] as const;
const RUIN = [PAL.ruinLight, PAL.ruinMid, PAL.ruinDark] as const;
const PLANT = [PAL.grassLight, PAL.grassMid, PAL.grassDark] as const;
/** 作物・苗の共通の性質 */
const plant = { hardness: 0.05, solid: false, opaque: false, outline: false, sound: 'leaf', mount: 'soil' } as const;

const BASE: BaseDef[] = [
  { id: Block.Air, name: '空気', hardness: 0, solid: false, opaque: false, outline: false, drop: null, art: 'none', colors: [PAL.sky, PAL.sky, PAL.sky], sound: 'soft' },
  { id: Block.Grass, name: '草つきの土', hardness: 0.3, solid: true, opaque: true, outline: true, drop: Item.Dirt, art: 'grass', colors: [PAL.grassMid, PAL.dirtMid, PAL.dirtDark], sound: 'soft', extra: [{ item: Item.TurnipSeed, chance: 1 / 20, min: 1, max: 1 }] },
  { id: Block.Dirt, name: '土', hardness: 0.3, solid: true, opaque: true, outline: true, drop: Item.Dirt, art: 'dirt', colors: [PAL.dirtLight, PAL.dirtMid, PAL.dirtDark], sound: 'soft' },
  { id: Block.Stone, name: '石', hardness: 0.8, solid: true, opaque: true, outline: true, drop: Item.Stone, art: 'stone', colors: [PAL.stoneLight, PAL.stoneMid, PAL.stoneDark], sound: 'hard' },
  { id: Block.Trunk, name: '木の幹', hardness: 0.5, solid: false, opaque: false, outline: false, drop: Item.Wood, art: 'trunk', colors: [PAL.woodLight, PAL.woodMid, PAL.woodDark], sound: 'wood' },
  { id: Block.Leaves, name: '葉', hardness: 0.1, solid: false, opaque: false, outline: true, drop: null, art: 'leaves', colors: [PAL.grassLight, PAL.grassMid, PAL.grassDark], sound: 'leaf', extra: [{ item: Item.Sapling, chance: 1 / 10, min: 1, max: 1 }] },
  { id: Block.Bedrock, name: '岩盤', hardness: Infinity, solid: true, opaque: true, outline: true, drop: null, art: 'bedrock', colors: [PAL.bedrockLight, PAL.shadow, PAL.outline], sound: 'hard' },
  { id: Block.CopperOre, name: '銅鉱石', hardness: 1.0, power: 1, solid: true, opaque: true, outline: true, drop: Item.CopperOre, art: 'copperOre', colors: [PAL.copper, PAL.stoneMid, PAL.dirtMid], sound: 'hard' },
  { id: Block.IronOre, name: '鉄鉱石', hardness: 1.4, power: 2, solid: true, opaque: true, outline: true, drop: Item.IronOre, art: 'ironOre', colors: [PAL.iron, PAL.stoneMid, PAL.stoneDark], sound: 'hard' },
  { id: Block.CrystalRock, name: '結晶岩', hardness: 1.2, power: 3, solid: true, opaque: true, outline: true, drop: Item.CrystalRock, art: 'crystalRock', colors: CRYSTAL, sound: 'hard' },
  { id: Block.SilverOre, name: '銀鉱石', hardness: 1.6, power: 3, solid: true, opaque: true, outline: true, drop: Item.SilverOre, art: 'silverOre', colors: [PAL.silver, PAL.crystalMid, PAL.stoneMid], sound: 'hard' },
  { id: Block.GlowCrystal, name: '光る結晶', hardness: 0.6, power: 3, solid: true, opaque: true, outline: true, drop: Item.Gem, art: 'glowCrystal', colors: [PAL.white, PAL.crystalLight, PAL.crystalMid], sound: 'hard', light: 4 },
  { id: Block.HotRock, name: '熱岩', hardness: 1.6, power: 4, solid: true, opaque: true, outline: true, drop: Item.HotRock, art: 'hotRock', colors: HOT, sound: 'hard' },
  { id: Block.MithrilOre, name: 'ミスリル鉱石', hardness: 2.0, power: 4, solid: true, opaque: true, outline: true, drop: Item.MithrilOre, art: 'mithrilOre', colors: [PAL.mithril, PAL.hotMid, PAL.crystalDark], sound: 'hard' },
  { id: Block.Lava, name: '溶岩', hardness: Infinity, power: 99, solid: false, opaque: true, outline: false, drop: null, art: 'lava', colors: [PAL.yellow, PAL.copper, PAL.red], sound: 'soft', light: 5, harmful: true },
  { id: Block.Torch, name: 'たいまつ', hardness: 0.1, solid: false, opaque: false, outline: false, drop: Item.Torch, art: 'torch', colors: [PAL.yellow, PAL.woodMid, PAL.woodDark], sound: 'wood', light: 7, mount: 'torch' },
  // ---- 建築用（4段階目） ----
  { id: Block.Planks, name: '木の板', hardness: 0.3, solid: true, opaque: true, outline: true, drop: Item.Wood, art: 'planks', colors: WOOD, sound: 'wood' },
  { id: Block.StoneBrick, name: '石レンガ', hardness: 0.8, solid: true, opaque: true, outline: true, drop: Item.StoneBrick, art: 'stoneBrick', colors: STONE, sound: 'hard' },
  { id: Block.CrystalTile, name: '結晶のタイル', hardness: 1.0, power: 3, solid: true, opaque: true, outline: true, drop: Item.CrystalTile, art: 'crystalTile', colors: CRYSTAL, sound: 'hard' },
  { id: Block.HotBrick, name: '熱岩レンガ', hardness: 1.2, power: 4, solid: true, opaque: true, outline: true, drop: Item.HotBrick, art: 'hotBrick', colors: HOT, sound: 'hard' },
  { id: Block.Glass, name: 'ガラス', hardness: 0.3, solid: true, opaque: false, outline: true, drop: Item.Glass, art: 'glass', colors: [PAL.white, PAL.sky, PAL.mountain], sound: 'hard', lightPass: true },
  { id: Block.Ladder, name: 'はしご', hardness: 0.2, solid: false, opaque: false, outline: false, drop: Item.Ladder, art: 'ladder', colors: WOOD, sound: 'wood', climbable: true },
  { id: Block.IronBlock, name: '鉄のブロック', hardness: 1.2, power: 2, solid: true, opaque: true, outline: true, drop: Item.IronBlock, art: 'ironBlock', colors: [PAL.white, PAL.iron, PAL.stoneMid], sound: 'hard' },
  { id: Block.Lantern, name: 'ランタン', hardness: 0.2, solid: false, opaque: false, outline: false, drop: Item.Lantern, art: 'lantern', colors: [PAL.yellow, PAL.iron, PAL.stoneDark], sound: 'hard', light: 7, mount: 'hang' },
  // ---- 畑と苗 ----
  { ...plant, id: Block.Turnip0, name: 'かぶ（芽）', drop: Item.TurnipSeed, art: 'turnip0', colors: PLANT, grow: { next: Block.Turnip1, chance: 1 / 60, minLight: 5 } },
  { ...plant, id: Block.Turnip1, name: 'かぶ（葉）', drop: Item.TurnipSeed, art: 'turnip1', colors: PLANT, grow: { next: Block.Turnip2, chance: 1 / 60, minLight: 5 } },
  {
    ...plant,
    id: Block.Turnip2,
    name: 'かぶ',
    drop: null,
    art: 'turnip2',
    colors: [PAL.white, PAL.grassMid, PAL.crystalMid],
    extra: [
      { item: Item.Turnip, chance: 1, min: 1, max: 2 },
      { item: Item.TurnipSeed, chance: 1, min: 1, max: 2 },
    ],
  },
  { ...plant, id: Block.Sapling, name: '木の苗', drop: Item.Sapling, art: 'sapling', colors: PLANT, grow: { next: 'tree', chance: 1 / 180, minLight: 0 } },
  // ---- 最深部の遺跡（5段階目） ----
  { id: Block.RuinBrick, name: '遺跡のレンガ', hardness: 2.5, power: 5, solid: true, opaque: true, outline: true, drop: Item.RuinBrick, art: 'ruinBrick', colors: RUIN, sound: 'hard' },
  { id: Block.AncientLamp, name: '古代の灯', hardness: 1.0, power: 5, solid: true, opaque: true, outline: true, drop: Item.AncientLamp, art: 'ancientLamp', colors: [PAL.ancient, PAL.ruinMid, PAL.ruinDark], sound: 'hard', light: 5 },
];

function buildBlocks(): BlockDef[] {
  // 番号の位置に入れる（台の部分の番号が間に挟まるので、並び順ではなく番号で置く）
  const list: BlockDef[] = [];
  for (const b of BASE) {
    list[b.id] = {
      ...b,
      power: b.power ?? 1,
      light: b.light ?? 0,
      lightPass: b.lightPass ?? !b.solid,
      mount: b.mount ?? 'any',
      harmful: b.harmful ?? false,
      extra: b.extra ?? [],
      grow: b.grow ?? null,
      climbable: b.climbable ?? false,
      furniture: null,
    };
  }
  for (const f of FURNITURE) {
    for (let dy = 0; dy < f.h; dy++) {
      for (let dx = 0; dx < f.w; dx++) {
        const id = f.baseBlock + dy * f.w + dx;
        list[id] = {
          id,
          name: f.name,
          hardness: f.hardness,
          power: 1,
          solid: f.solid,
          opaque: false,
          outline: false,
          drop: f.item,
          art: 'furniture',
          colors: f.colors,
          sound: f.sound,
          furniture: { id: f.id, dx, dy },
          light: f.light,
          lightPass: !f.solid,
          mount: 'any',
          harmful: false,
          extra: [],
          grow: null,
          climbable: false,
        };
      }
    }
  }
  return list;
}

export const BLOCKS: readonly BlockDef[] = buildBlocks();

export function blockDef(id: number): BlockDef {
  return BLOCKS[id] ?? BLOCKS[0];
}
