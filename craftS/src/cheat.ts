// チートモード（裏コマンドで開く、遊びを試すための機能）
// 入れ切りする機能・1回だけ行う機能・物を出す行を、ここの表で管理する。
import { CHEAT_TAP_COUNT, CHEAT_TAP_WINDOW } from './config';
import { Item } from './world/ids';
import { ITEMS } from './world/items';

/** PC の裏コマンド（キーの code を順に押す） */
export const CHEAT_CODE: readonly string[] = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];

/** 入れ切りする機能 */
export type CheatToggle = 'invincible' | 'instantDig' | 'fly' | 'noEnemies';
/** 1回だけ行う機能 */
export type CheatAction = 'heal' | 'toStart' | 'toBossHall';

export interface CheatToggleDef {
  id: CheatToggle;
  name: string;
  /** 一覧の行に出す絵（アイテムの番号） */
  icon: number;
}

export interface CheatActionDef {
  id: CheatAction;
  name: string;
  icon: number;
}

export const CHEAT_TOGGLES: readonly CheatToggleDef[] = [
  { id: 'invincible', name: '無敵', icon: Item.LegendArmor },
  { id: 'instantDig', name: '一瞬で掘る', icon: Item.MithrilPickaxe },
  { id: 'fly', name: '空を飛ぶ', icon: Item.Ladder },
  { id: 'noEnemies', name: '敵を出さない', icon: Item.Torch },
];

export const CHEAT_ACTIONS: readonly CheatActionDef[] = [
  { id: 'heal', name: '体力を満タンにする', icon: Item.BakedTurnip },
  { id: 'toStart', name: '開始位置へ行く', icon: Item.Bed },
  { id: 'toBossHall', name: '番人の広間へ行く', icon: Item.AncientLamp },
];

/** 一覧の1行：機能の入れ切り・1回だけ行う機能・物を1枠分出す */
export type CheatRow = { kind: 'toggle'; def: CheatToggleDef } | { kind: 'action'; def: CheatActionDef } | { kind: 'item'; item: number; count: number };

/** 一覧に並べる行（入れ切り → 1回だけ → すべてのアイテム） */
export function cheatRows(): CheatRow[] {
  return [
    ...CHEAT_TOGGLES.map((def) => ({ kind: 'toggle' as const, def })),
    ...CHEAT_ACTIONS.map((def) => ({ kind: 'action' as const, def })),
    ...ITEMS.map((d) => ({ kind: 'item' as const, item: d.id, count: d.maxStack })),
  ];
}

export interface SavedCheats {
  toggles: string[];
}

/** 開いたチートモードの状態（入れている機能） */
export class Cheats {
  readonly on = new Set<CheatToggle>();

  has(id: CheatToggle): boolean {
    return this.on.has(id);
  }

  /** 入れ切りして、入ったら true */
  toggle(id: CheatToggle): boolean {
    if (this.on.delete(id)) return false;
    this.on.add(id);
    return true;
  }

  /** 画面に出す「チート：無敵・空を飛ぶ」の文（何も入れていなければ「チート」） */
  label(): string {
    const names = CHEAT_TOGGLES.filter((d) => this.on.has(d.id)).map((d) => d.name);
    return names.length > 0 ? `チート：${names.join('・')}` : 'チート';
  }

  toSave(): SavedCheats {
    return { toggles: CHEAT_TOGGLES.filter((d) => this.on.has(d.id)).map((d) => d.id) };
  }

  static fromSave(s: SavedCheats): Cheats {
    const c = new Cheats();
    for (const d of CHEAT_TOGGLES) if (s.toggles.includes(d.id)) c.on.add(d.id);
    return c;
  }
}

/** キーを押した順を見て、裏コマンドがそろったら true を返す */
export class CheatCodeReader {
  /** 最後に押したキー（裏コマンドの長さまで） */
  private recent: string[] = [];

  constructor(private readonly code: readonly string[] = CHEAT_CODE) {}

  feed(key: string): boolean {
    this.recent.push(key);
    if (this.recent.length > this.code.length) this.recent.shift();
    if (this.recent.length < this.code.length || this.recent.some((k, i) => k !== this.code[i])) return false;
    this.recent = [];
    return true;
  }
}

/** スマホの裏コマンド：深さの表示を短い間に何度も押す。そろったら true を返す */
export class CheatTapCounter {
  private times: number[] = [];

  constructor(
    private readonly count = CHEAT_TAP_COUNT,
    private readonly windowSeconds = CHEAT_TAP_WINDOW,
  ) {}

  /** now はミリ秒 */
  tap(now: number): boolean {
    this.times = this.times.filter((t) => now - t <= this.windowSeconds * 1000);
    this.times.push(now);
    if (this.times.length < this.count) return false;
    this.times = [];
    return true;
  }
}
