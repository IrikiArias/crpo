// チュートリアル：遊びながら「次にやること」を1行で示す。手順とひとことは定義表で管理する。
// 手順は持ち物や近くの台を見て進む（ボタンの操作を覚えさせるのではなく、やったことを見て次へ）。
import { TUTORIAL_TIP_TIME } from './config';
import { Furniture, Item } from './world/ids';
import { itemDef } from './world/items';

/** チュートリアルが見る、ゲームの今の様子 */
export interface TutorialContext {
  count(item: number): number;
  /** 届く範囲にある台 */
  stations: ReadonlySet<number>;
  playerX: number;
  /** 地表からの深さ（マス。地上は 0 以下） */
  depth: number;
  /** プレイヤーのいるマスの明るさ（0〜7） */
  light: number;
  /** 近くに敵がいるか */
  enemyNear: boolean;
}

type Text = { pc: string; touch: string } | string;

export interface TutorialStep {
  id: string;
  text: Text;
  /** 集める数（今の数と目標）。出すときは「（木材 3/10）」のように後ろに付ける */
  progress?: (c: TutorialContext) => { item: number; have: number; need: number };
  /** start はこの手順が始まったときのプレイヤーの位置 */
  done: (c: TutorialContext, start: { x: number }) => boolean;
}

const has = (c: TutorialContext, item: number) => c.count(item) > 0;
const near = (c: TutorialContext, f: number) => c.stations.has(f);
const copperDone = (c: TutorialContext) => has(c, Item.CopperPickaxe);

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'move',
    text: { pc: 'A・D で歩き、スペースで跳ぼう', touch: '左下のボタンで歩き、右下のボタンで跳ぼう' },
    done: (c, s) => Math.abs(c.playerX - s.x) >= 4,
  },
  {
    id: 'wood',
    text: { pc: '木の幹をマウスで押し続けて、木材を集めよう', touch: '木の幹を長押しして、木材を集めよう' },
    progress: (c) => ({ item: Item.Wood, have: c.count(Item.Wood), need: 10 }),
    done: (c) => c.count(Item.Wood) >= 10 || has(c, Item.Workbench) || near(c, Furniture.Workbench),
  },
  {
    id: 'workbench',
    text: { pc: 'E キーでかばんを開き、一覧から作業台を作ろう', touch: '持ち物欄の右のかばんを押し、一覧から作業台を作ろう' },
    done: (c) => has(c, Item.Workbench) || near(c, Furniture.Workbench),
  },
  {
    id: 'place',
    text: { pc: '作業台を選び、地面の上をクリックして置こう', touch: '作業台を選び、地面の上を長押しして置こう' },
    done: (c) => near(c, Furniture.Workbench),
  },
  {
    id: 'stone',
    text: '下へ掘って、石を集めよう',
    progress: (c) => ({ item: Item.Stone, have: c.count(Item.Stone), need: 20 }),
    done: (c) => c.count(Item.Stone) >= 20 || has(c, Item.Furnace) || near(c, Furniture.Furnace),
  },
  {
    id: 'furnace',
    text: '作業台の近くでかまどを作り、置こう',
    done: (c) => near(c, Furniture.Furnace),
  },
  {
    id: 'copperOre',
    text: '地下で銅鉱石（茶色の粒が入った石）を掘ろう',
    // 延べ棒にした分も数える（3つで1本）
    progress: (c) => ({ item: Item.CopperOre, have: Math.min(24, c.count(Item.CopperOre) + c.count(Item.CopperBar) * 3), need: 24 }),
    done: (c) => c.count(Item.CopperOre) + c.count(Item.CopperBar) * 3 >= 24 || copperDone(c),
  },
  {
    id: 'copperBar',
    text: 'かまどの近くで、銅の延べ棒を作ろう',
    progress: (c) => ({ item: Item.CopperBar, have: c.count(Item.CopperBar), need: 8 }),
    done: (c) => c.count(Item.CopperBar) >= 8 || copperDone(c),
  },
  {
    id: 'copperPickaxe',
    text: '作業台の近くで、銅のつるはしを作ろう',
    done: copperDone,
  },
];

/** 手順を終えたあとに、順に出すひとこと */
export const TUTORIAL_FINALE: string[] = ['銅のつるはしで、鉄鉱石も掘れるようになった。もっと深く潜ろう', '扉・明かり・台のある家を建てると、住人が来る'];

/** そのときだけ出すひとこと（1度だけ）。when が true になったら出す。event は notify で起こす */
export interface TutorialTip {
  id: string;
  text: Text;
  when?: (c: TutorialContext) => boolean;
}

export const TUTORIAL_TIPS: TutorialTip[] = [
  { id: 'dark', text: '暗い所は、たいまつで照らそう（作業台で 木材1・石1）', when: (c) => c.depth > 3 && c.light <= 2 },
  {
    id: 'enemy',
    text: { pc: '敵だ。剣を持ってクリックすると振れる（木の剣は作業台で 木材7）', touch: '敵だ。剣を持って画面に触れると振れる（木の剣は作業台で 木材7）' },
    when: (c) => c.enemyNear,
  },
  { id: 'died', text: '倒れた所に素材の袋が残っている。触れると取り戻せる' },
];

export interface SavedTutorial {
  /** 次の手順の番号（TUTORIAL_STEPS.length 以上なら手順は終わり） */
  step: number;
  /** 出し終えたひとこと */
  tips: string[];
}

const pick = (t: Text, touch: boolean) => (typeof t === 'string' ? t : touch ? t.touch : t.pc);

export class Tutorial {
  step = 0;
  readonly seenTips = new Set<string>();
  private start: { x: number } | null = null;
  /** 今出しているひとこと（手順の文より先に出す） */
  private tip: { tip: TutorialTip; time: number } | null = null;
  private pending: string[] = [];
  /** 手順を終えたあとのひとことの、何番目を出しているか（と残り時間） */
  private finale: { index: number; time: number } | null = null;

  static fromSave(s: SavedTutorial): Tutorial {
    const t = new Tutorial();
    t.step = Math.max(0, Math.min(TUTORIAL_STEPS.length, s.step | 0));
    for (const id of s.tips) t.seenTips.add(id);
    return t;
  }

  toSave(): SavedTutorial {
    return { step: this.step, tips: [...this.seenTips] };
  }

  /** 手順もひとことも、もう出す物がない */
  get finished(): boolean {
    return this.step >= TUTORIAL_STEPS.length && !this.finale && !this.tip && this.pending.length === 0 && TUTORIAL_TIPS.every((t) => this.seenTips.has(t.id));
  }

  /** 出来事（倒れた など）を知らせる。そのひとことがまだなら次に出す */
  notify(id: string): void {
    if (!this.seenTips.has(id) && !this.pending.includes(id)) this.pending.push(id);
  }

  update(dt: number, c: TutorialContext): void {
    // 手順：今の手順ができていたら次へ（一度にいくつ進んでもよい）
    if (!this.start) this.start = { x: c.playerX };
    while (this.step < TUTORIAL_STEPS.length && TUTORIAL_STEPS[this.step].done(c, this.start)) {
      this.step++;
      this.start = { x: c.playerX };
      if (this.step === TUTORIAL_STEPS.length) this.finale = { index: 0, time: TUTORIAL_TIP_TIME };
    }
    if (this.finale) {
      this.finale.time -= dt;
      if (this.finale.time <= 0) this.finale = this.finale.index + 1 < TUTORIAL_FINALE.length ? { index: this.finale.index + 1, time: TUTORIAL_TIP_TIME } : null;
    }
    // ひとこと
    if (this.tip) {
      this.tip.time -= dt;
      if (this.tip.time <= 0) this.tip = null;
    }
    if (!this.tip) {
      const next = TUTORIAL_TIPS.find((t) => !this.seenTips.has(t.id) && (this.pending.includes(t.id) || (t.when?.(c) ?? false)));
      if (next) {
        this.seenTips.add(next.id);
        this.pending = this.pending.filter((id) => id !== next.id);
        this.tip = { tip: next, time: TUTORIAL_TIP_TIME };
      }
    }
  }

  /** 画面に出す1行（出す物がなければ null） */
  text(c: TutorialContext, touch: boolean): string | null {
    if (this.tip) return pick(this.tip.tip.text, touch);
    if (this.finale) return TUTORIAL_FINALE[this.finale.index];
    const step = TUTORIAL_STEPS[this.step];
    if (!step) return null;
    let text = pick(step.text, touch);
    const p = step.progress?.(c);
    if (p) text += `（${itemDef(p.item)?.name ?? ''} ${Math.min(p.have, p.need)}/${p.need}）`;
    return text;
  }
}
