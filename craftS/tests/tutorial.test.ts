import { describe, expect, it } from 'vitest';
import { TUTORIAL_TIP_TIME } from '../src/config';
import { Game, type GameInput, type GameView } from '../src/game';
import { compressBytes, decodeSave, encodeSave } from '../src/save/save';
import { TUTORIAL_FINALE, TUTORIAL_STEPS, TUTORIAL_TIPS, Tutorial, type TutorialContext } from '../src/tutorial';
import { Furniture, Item } from '../src/world/ids';

/** 持ち物の数と近くの台を決めた、チュートリアル用の様子 */
function ctx(over: Partial<TutorialContext> & { items?: Record<number, number>; near?: number[] } = {}): TutorialContext {
  const items = over.items ?? {};
  return {
    count: (item) => items[item] ?? 0,
    stations: new Set(over.near ?? []),
    playerX: over.playerX ?? 500,
    depth: over.depth ?? 0,
    light: over.light ?? 7,
    enemyNear: over.enemyNear ?? false,
  };
}

const ids = (t: Tutorial) => TUTORIAL_STEPS[t.step]?.id;

describe('チュートリアルの手順', () => {
  it('歩く → 木を集める → 作業台を作る → 置く の順に進み、集める数が出る', () => {
    const t = new Tutorial();
    t.update(0.1, ctx());
    expect(ids(t)).toBe('move');
    expect(t.text(ctx(), false)).toBe('A・D で歩き、スペースで跳ぼう');
    expect(t.text(ctx(), true)).toBe('左下のボタンで歩き、右下のボタンで跳ぼう');
    t.update(0.1, ctx({ playerX: 503 }));
    expect(ids(t)).toBe('move');
    t.update(0.1, ctx({ playerX: 505 }));
    expect(ids(t)).toBe('wood');
    const three = ctx({ items: { [Item.Wood]: 3 } });
    t.update(0.1, three);
    expect(t.text(three, false)).toBe('木の幹をマウスで押し続けて、木材を集めよう（木材 3/10）');
    t.update(0.1, ctx({ items: { [Item.Wood]: 10 } }));
    expect(ids(t)).toBe('workbench');
    t.update(0.1, ctx({ items: { [Item.Workbench]: 1 } }));
    expect(ids(t)).toBe('place');
    t.update(0.1, ctx({ near: [Furniture.Workbench] }));
    expect(ids(t)).toBe('stone');
  });

  it('先にできていることは、まとめてとばす', () => {
    const t = new Tutorial();
    t.step = 1;
    // 作業台をもう置いてある
    t.update(0.1, ctx({ near: [Furniture.Workbench] }));
    expect(ids(t)).toBe('stone');
    // 銅の延べ棒にした分も、銅鉱石として数える（3つで1本）
    t.step = TUTORIAL_STEPS.findIndex((s) => s.id === 'copperOre');
    const c = ctx({ items: { [Item.CopperOre]: 6, [Item.CopperBar]: 2 } });
    t.update(0.1, c);
    expect(t.text(c, false)).toContain('（銅鉱石 12/24）');
    t.update(0.1, ctx({ items: { [Item.CopperOre]: 0, [Item.CopperBar]: 8 } }));
    expect(ids(t)).toBe('copperPickaxe');
  });

  it('銅のつるはしを作ると、最後の知らせを順に出して終わる', () => {
    const t = new Tutorial();
    t.step = TUTORIAL_STEPS.length - 1;
    for (const tip of TUTORIAL_TIPS) t.seenTips.add(tip.id);
    const done = ctx({ items: { [Item.CopperPickaxe]: 1 } });
    t.update(0.1, done);
    expect(t.text(done, false)).toBe(TUTORIAL_FINALE[0]);
    expect(t.finished).toBe(false);
    t.update(TUTORIAL_TIP_TIME, done);
    expect(t.text(done, false)).toBe(TUTORIAL_FINALE[1]);
    t.update(TUTORIAL_TIP_TIME, done);
    expect(t.text(done, false)).toBeNull();
    expect(t.finished).toBe(true);
  });
});

describe('そのときだけのひとこと', () => {
  it('暗い地下に入ると1度だけ出て、時間がたつと手順の文に戻る', () => {
    const t = new Tutorial();
    const dark = ctx({ depth: 10, light: 1 });
    t.update(0.1, dark);
    expect(t.text(dark, false)).toContain('たいまつ');
    t.update(TUTORIAL_TIP_TIME, dark);
    expect(t.text(dark, false)).toBe('A・D で歩き、スペースで跳ぼう');
    // もう出ない
    t.update(0.1, dark);
    expect(t.text(dark, false)).not.toContain('たいまつ');
  });

  it('敵が近いと剣の振り方を出す（PCとスマホで文が違う）', () => {
    const t = new Tutorial();
    const c = ctx({ enemyNear: true });
    t.update(0.1, c);
    expect(t.text(c, false)).toContain('クリックすると振れる');
    expect(t.text(c, true)).toContain('画面に触れると振れる');
  });

  it('倒れて袋を落とすと、取り戻し方を出す', () => {
    const game = Game.newWorld(5);
    for (let i = 0; i < 5; i++) game.tick(1 / 60, idle, view, 0);
    game.inventory.add(Item.Dirt, 10);
    game.hurt(1000);
    game.tick(1 / 60, idle, view, 0);
    expect(game.tutorialText(false)).toContain('袋');
  });
});

const idle: GameInput = {
  playerInput: () => ({ left: false, right: false, jumpHeld: false, jumpPressed: false }),
  aim: () => null,
  consumeSlotRequest: () => null,
  consumeWheel: () => 0,
  consumePanelToggle: () => false,
  consumeUiEvents: () => [],
  consumeUse: () => null,
};
const view: GameView = { screenToTile: (x, y) => ({ tx: Math.floor(x), ty: Math.floor(y) }), recipeRows: 5 };

describe('ゲームの中のチュートリアル', () => {
  it('新しい世界では最初から出て、歩くと次の手順へ進む', () => {
    const game = Game.newWorld(5);
    game.tick(1 / 60, idle, view, 0);
    expect(game.tutorialText(false)).toBe('A・D で歩き、スペースで跳ぼう');
    const walk: GameInput = { ...idle, playerInput: () => ({ left: false, right: true, jumpHeld: false, jumpPressed: false }) };
    for (let i = 0; i < 90; i++) game.tick(1 / 60, walk, view, 0);
    expect(game.tutorialText(false)).toContain('木材');
  });

  it('「とばす」を押すと消え、セーブにも残る', async () => {
    const game = Game.newWorld(5);
    game.tick(1 / 60, { ...idle, consumeUiEvents: () => [{ kind: 'skipTutorial' }] }, view, 0);
    expect(game.tutorial).toBeNull();
    expect(game.tutorialText(false)).toBeNull();
    const back = Game.fromSave(await decodeSave(structuredClone(await encodeSave(game.toSave()))));
    expect(back.tutorial).toBeNull();
  });

  it('進んだ所までセーブに残る', async () => {
    const game = Game.newWorld(5);
    game.tutorial!.step = 4;
    game.tutorial!.seenTips.add('dark');
    const back = Game.fromSave(await decodeSave(structuredClone(await encodeSave(game.toSave()))));
    expect(back.tutorial!.step).toBe(4);
    expect(back.tutorial!.seenTips.has('dark')).toBe(true);
  });

  it('版6のセーブ（もう遊んでいる世界）を読み込むと、チュートリアルは出ない', async () => {
    const game = Game.newWorld(5);
    const record = { ...(await encodeSave(game.toSave())), version: 6 } as Record<string, unknown>;
    delete record.tutorial;
    record.fg = await compressBytes(game.world.fg);
    const state = await decodeSave(structuredClone(record));
    expect(state.tutorial).toBeNull();
  });
});
