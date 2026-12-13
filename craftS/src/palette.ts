// 固定パレット。ゲームの中で使う色はすべてここから選ぶ。パレット外の色は作らない。

export const PAL = {
  // 共通・画面の部品
  outline: '#1b1626',
  shadow: '#2c2436',
  gray: '#7d7590',
  white: '#f4efe2',
  yellow: '#f3c641',
  red: '#d9493f',
  // 空と遠景
  sky: '#8fd0ee',
  mountain: '#6aa7c8',
  // 土
  dirtLight: '#b07543',
  dirtMid: '#83512f',
  dirtDark: '#5a3422',
  // 草・葉
  grassLight: '#93cf4c',
  grassMid: '#56a03a',
  grassDark: '#2f6a2c',
  // 石
  stoneLight: '#a3a8b4',
  stoneMid: '#737887',
  stoneDark: '#4b4e5c',
  // 木
  woodLight: '#b98a52',
  woodMid: '#7f5a35',
  woodDark: '#523720',
  // 鉱石・金属
  copper: '#e0843f',
  iron: '#d9c2ae',
  silver: '#bcd3f0',
  mithril: '#4fe0c4',
  // 結晶の層
  crystalLight: '#c4a8f5',
  crystalMid: '#7c62c4',
  crystalDark: '#47397f',
  // 溶岩の層（溶岩そのものは yellow・copper・red で描く）
  hotLight: '#9a4c3c',
  hotMid: '#663129',
  hotDark: '#3f1d20',
  // 最深部の遺跡（砂色の石と、古代の青い灯）
  ruinLight: '#d8c48f',
  ruinMid: '#a08a58',
  ruinDark: '#64543a',
  ancient: '#5fb4ff',
  // 背景の壁（前景より暗い）
  wallDirtLight: '#4a2e22',
  wallDirtDark: '#36211a',
  wallStoneLight: '#3c3d4a',
  wallStoneDark: '#2d2e39',
  // 岩盤
  bedrockLight: '#48434f',
  // 人
  skin: '#e8b184',
  shirt: '#3e6fb5',
} as const;

export type PaletteColor = (typeof PAL)[keyof typeof PAL];

/** パレットの全色 */
export const PALETTE: readonly string[] = Object.values(PAL);
