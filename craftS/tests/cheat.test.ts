import { describe, expect, it } from 'vitest';
import { CHEAT_CODE, CHEAT_TOGGLES, CheatCodeReader, CheatTapCounter, Cheats, cheatRows } from '../src/cheat';
import { CHEAT_TAP_COUNT, FALL_SAFE_DISTANCE, MAX_HEALTH, SAVE_VERSION, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../src/config';
import { Game, type GameInput, type GameView, type UiEvent } from '../src/game';
import { Inventory } from '../src/player/inventory';
import { Player } from '../src/player/player';
import { compressBytes, decodeSave, encodeSave, migrate } from '../src/save/save';
import { Block, Item } from '../src/world/ids';
import { ITEMS } from '../src/world/items';
import { inRect } from '../src/world/ruins';
import { World } from '../src/world/world';

const GROUND = 100;
const dt = 1 / 60;

/** 100マス目から下が石の、平らな世界（壁なし） */
function flatWorld(seed = 1): World {
  const fg = new Uint8Array(W * H);
  const bg = new Uint8Array(W * H);
  for (let y = GROUND; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = Block.Stone;
  return new World(seed, fg, bg, new Int16Array(W).fill(GROUND));
}

function flatGame(item: number = Item.WoodPickaxe): Game {
  const inv = new Inventory();
  inv.add(item, 1);
  return new Game(flatWorld(), new Player(80.125, GROUND - 1.75), inv);
}

interface FakeOpts {
  events?: UiEvent[];
  aim?: { x: number; y: number; active: boolean; down: boolean } | null;
  jump?: boolean;
}

function fakeInput(opts: FakeOpts = {}): GameInput {
  let events = opts.events ?? [];
  return {
    playerInput: () => ({ left: false, right: false, jumpHeld: opts.jump ?? false, jumpPressed: false }),
    aim: () => opts.aim ?? null,
    consumeSlotRequest: () => null,
    consumeWheel: () => 0,
    consumePanelToggle: () => false,
    consumeUiEvents: () => {
      const e = events;
      events = [];
      return e;
    },
    consumeUse: () => null,
  };
}
const view: GameView = { screenToTile: (x, y) => ({ tx: Math.floor(x), ty: Math.floor(y) }), recipeRows: 5 };

function run(game: Game, ticks: number, input: GameInput = fakeInput()): void {
  for (let i = 0; i < ticks; i++) game.tick(dt, input, view, 0);
}

/** 裏コマンドでチートモードを開く */
function unlock(game: Game): void {
  run(game, 1, fakeInput({ events: [{ kind: 'cheatCode' }] }));
}

const toggleRow = (game: Game, id: string) => game.cheatRows.findIndex((r) => r.kind === 'toggle' && r.def.id === id);

describe('裏コマンド', () => {
  it('PC：↑↑↓↓←→←→BA の順に押すとそろう。↑を余分に押してからでもよい', () => {
    const r = new CheatCodeReader();
    expect(CHEAT_CODE.slice(0, -1).map((k) => r.feed(k)).some(Boolean)).toBe(false);
    expect(r.feed('KeyA')).toBe(true);
    // 余分な↑から始めても、最後の10回がそろえばよい
    expect(['ArrowUp', ...CHEAT_CODE].map((k) => r.feed(k)).at(-1)).toBe(true);
    // 順番が違えばそろわない
    const wrong = [...CHEAT_CODE];
    wrong[4] = 'ArrowRight';
    wrong[5] = 'ArrowLeft';
    expect(wrong.map((k) => r.feed(k)).some(Boolean)).toBe(false);
  });

  it('スマホ：深さの表示を3秒の間に7回押すとそろう。間が空くとそろわない', () => {
    const c = new CheatTapCounter();
    for (let i = 0; i < CHEAT_TAP_COUNT - 1; i++) expect(c.tap(i * 300)).toBe(false);
    expect(c.tap((CHEAT_TAP_COUNT - 1) * 300)).toBe(true);
    const slow = new CheatTapCounter();
    expect(Array.from({ length: 10 }, (_, i) => slow.tap(i * 1000)).some(Boolean)).toBe(false);
  });

  it('そろうとチートモードが開き、もう一度で閉じる（入れていた機能も切れる）', () => {
    const game = flatGame();
    expect(game.cheats).toBeNull();
    unlock(game);
    expect(game.cheats).not.toBeNull();
    game.cheats!.toggle('invincible');
    unlock(game);
    expect(game.cheats).toBeNull();
    expect(game.cheat('invincible')).toBe(false);
  });
});

describe('チートの一覧', () => {
  it('チートボタンで一覧がチートに替わり、機能とすべてのアイテムが並ぶ', () => {
    const game = flatGame();
    // チートモードを開いていなければ、ボタンを押しても何も起きない
    game.setPanel(true);
    run(game, 1, fakeInput({ events: [{ kind: 'cheatList' }] }));
    expect(game.listMode).toBe('craft');
    unlock(game);
    run(game, 1, fakeInput({ events: [{ kind: 'cheatList' }] }));
    expect(game.listMode).toBe('cheat');
    expect(game.listLength).toBe(cheatRows().length);
    for (const d of ITEMS) expect(game.cheatRows.some((r) => r.kind === 'item' && r.item === d.id)).toBe(true);
    // 画面を閉じるとふつうの一覧に戻る
    game.setPanel(false);
    game.updateRecipes();
    expect(game.listMode).toBe('craft');
  });

  it('アイテムの行を押すと1枠分（素材なら999）入る', () => {
    const game = flatGame();
    unlock(game);
    game.setPanel(true);
    run(game, 1, fakeInput({ events: [{ kind: 'cheatList' }] }));
    const k = game.cheatRows.findIndex((r) => r.kind === 'item' && r.item === Item.MithrilBar);
    game.recipePage = Math.floor(k / view.recipeRows);
    run(game, 1, fakeInput({ events: [{ kind: 'recipe', row: k % view.recipeRows }] }));
    expect(game.inventory.count(Item.MithrilBar)).toBe(999);
  });

  it('機能の行を押すと入れ切りできる', () => {
    const game = flatGame();
    unlock(game);
    game.setPanel(true);
    run(game, 1, fakeInput({ events: [{ kind: 'cheatList' }] }));
    const k = toggleRow(game, 'fly');
    run(game, 1, fakeInput({ events: [{ kind: 'recipe', row: k }] }));
    expect(game.cheat('fly')).toBe(true);
    run(game, 1, fakeInput({ events: [{ kind: 'recipe', row: k }] }));
    expect(game.cheat('fly')).toBe(false);
  });
});

describe('チートの機能', () => {
  it('無敵：敵・落下・溶岩の傷を受けない', () => {
    const game = flatGame();
    unlock(game);
    game.cheats!.toggle('invincible');
    expect(game.hurtByEnemy(50, 0)).toBe(false);
    game.hurt(500);
    expect(game.health).toBe(MAX_HEALTH);
    // 高い所から落ちても痛くない
    game.player.teleport(80.125, GROUND - 1.75 - FALL_SAFE_DISTANCE - 20);
    run(game, 180);
    expect(game.player.onGround).toBe(true);
    expect(game.health).toBe(MAX_HEALTH);
  });

  it('一瞬で掘る：木のつるはしで鉄鉱石も1回で掘れる。岩盤は掘れない', () => {
    const game = flatGame();
    const w = game.world;
    w.setFg(82, GROUND, Block.IronOre);
    w.setFg(83, GROUND, Block.Bedrock);
    unlock(game);
    game.cheats!.toggle('instantDig');
    run(game, 1, fakeInput({ aim: { x: 82.5, y: GROUND + 0.5, active: true, down: true } }));
    expect(w.getFg(82, GROUND)).toBe(Block.Air);
    expect(game.inventory.count(Item.IronOre)).toBe(1);
    run(game, 30, fakeInput({ aim: { x: 83.5, y: GROUND + 0.5, active: true, down: true } }));
    expect(w.getFg(83, GROUND)).toBe(Block.Bedrock);
    // 切ると、木のつるはしでは鉄鉱石を掘れない
    game.cheats!.toggle('instantDig');
    w.setFg(82, GROUND, Block.IronOre);
    run(game, 120, fakeInput({ aim: { x: 82.5, y: GROUND + 0.5, active: true, down: true } }));
    expect(w.getFg(82, GROUND)).toBe(Block.IronOre);
  });

  it('空を飛ぶ：ジャンプを押している間は上り続け、降りても痛くない', () => {
    const game = flatGame();
    unlock(game);
    game.cheats!.toggle('fly');
    const startY = game.player.y;
    run(game, 180, fakeInput({ jump: true }));
    expect(startY - game.player.y).toBeGreaterThan(FALL_SAFE_DISTANCE + 10);
    run(game, 300);
    expect(game.player.onGround).toBe(true);
    expect(game.health).toBe(MAX_HEALTH);
  });

  it('敵を出さない：暗い洞窟でも敵が出ない（切ると出る）', () => {
    const game = flatGame();
    const w = game.world;
    // 地下に大きな洞窟を掘り、その真ん中にプレイヤーを置く
    for (let y = 130; y < 180; y++) for (let x = 20; x < 160; x++) w.setFg(x, y, Block.Air);
    w.lights.flush();
    game.player.teleport(90, 178 - game.player.h);
    unlock(game);
    game.cheats!.toggle('noEnemies');
    for (let i = 0; i < 20; i++) expect(game.trySpawn()).toBeNull();
    game.cheats!.toggle('noEnemies');
    let spawned = false;
    for (let i = 0; i < 20 && !spawned; i++) spawned = game.trySpawn() !== null;
    expect(spawned).toBe(true);
  });

  it('番人の広間へ行く・開始位置へ行く・体力を満タンにする', () => {
    const game = Game.newWorld(4242);
    unlock(game);
    const action = (id: string) => game.cheatRows.find((r) => r.kind === 'action' && r.def.id === id)!;
    game.runCheat(action('toBossHall'));
    const hall = game.world.ruins.hall;
    expect(inRect(hall, game.player.centerX, game.player.centerY)).toBe(true);
    game.health = 10;
    game.runCheat(action('heal'));
    expect(game.health).toBe(MAX_HEALTH);
    game.runCheat(action('toStart'));
    expect(game.player.y).toBeLessThan(120);
  });
});

describe('チートモードのセーブ', () => {
  it('開いているか・入れている機能が残る', async () => {
    const game = flatGame();
    unlock(game);
    game.cheats!.toggle('fly');
    game.cheats!.toggle('noEnemies');
    const back = Game.fromSave(await decodeSave(structuredClone(await encodeSave(game.toSave()))));
    expect(back.cheats).not.toBeNull();
    expect(back.cheat('fly')).toBe(true);
    expect(back.cheat('noEnemies')).toBe(true);
    expect(back.cheat('invincible')).toBe(false);
    // 閉じていれば閉じたまま
    const plain = flatGame();
    expect(Game.fromSave(await decodeSave(structuredClone(await encodeSave(plain.toSave())))).cheats).toBeNull();
  });

  it('版7のセーブは、チートモードを閉じた状態で版8になる', async () => {
    const fg = await compressBytes(new Uint8Array(W * H));
    const r = await migrate({ version: 7, seed: 1, fg, bg: fg, tutorial: null });
    expect(SAVE_VERSION).toBe(8);
    expect(r.version).toBe(8);
    expect(r.cheats).toBeNull();
  });

  it('知らない機能の名前は読み飛ばす', () => {
    const c = Cheats.fromSave({ toggles: ['fly', 'nope'] });
    expect([...c.on]).toEqual(['fly']);
    expect(CHEAT_TOGGLES.length).toBe(4);
  });
});
