// 起動とゲームループ
import { unlockAudio } from './audio/sfx';
import { AUTOSAVE_INTERVAL, MAX_TICKS_PER_FRAME, TICK_RATE } from './config';
import { Game } from './game';
import { Input } from './input/input';
import { Renderer } from './render/renderer';
import { backupSave, decodeSave, encodeSave, readSave, writeSave } from './save/save';

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] & 0x7fffffff;
}

/**
 * 開発用：URL に ?new を付けると新しい世界、?seed=数字 でシード値を指定して作り直す。
 * どちらもなければ、セーブがあれば続きから、なければランダムなシード値で新しい世界を作る。
 */
async function loadGame(): Promise<{ game: Game; fresh: boolean }> {
  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const forceNew = params.has('new') || seedParam !== null;
  if (forceNew) {
    // 再読み込みでまた作り直さないように、URL から外しておく
    history.replaceState(null, '', location.pathname);
    const parsed = seedParam !== null ? Number.parseInt(seedParam, 10) : Number.NaN;
    return { game: Game.newWorld(Number.isFinite(parsed) ? parsed >>> 0 : randomSeed()), fresh: true };
  }
  let record: unknown = null;
  try {
    record = await readSave();
    if (record) return { game: Game.fromSave(await decodeSave(record)), fresh: false };
  } catch (e) {
    console.warn('セーブを読み込めなかったので、新しい世界を作ります（元のセーブは backup として残します）', e);
    // 読めなかったセーブを上書きで失わないように、別の場所に残しておく
    if (record) await backupSave(record).catch((err) => console.warn('セーブを残せませんでした', err));
  }
  return { game: Game.newWorld(randomSeed()), fresh: true };
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const { game, fresh } = await loadGame();

  const renderer = new Renderer(canvas, game.world);
  const input = new Input(canvas, unlockAudio);
  const relayout = () => {
    renderer.resize(input.touchMode);
    input.layout = renderer.layout;
  };
  relayout();
  input.onTouchModeChange(relayout);
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);
  window.visualViewport?.addEventListener('resize', relayout);

  // ---- セーブ ----
  let saving = false;
  let pending = false;
  const save = async (): Promise<void> => {
    if (saving) {
      pending = true;
      return;
    }
    saving = true;
    try {
      await writeSave(await encodeSave(game.toSave()));
    } catch (e) {
      console.warn('セーブできませんでした', e);
    } finally {
      saving = false;
    }
    if (pending) {
      pending = false;
      await save();
    }
  };
  if (fresh) void save();
  setInterval(() => void save(), AUTOSAVE_INTERVAL * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void save();
  });
  window.addEventListener('pagehide', () => void save());

  // ---- ゲームループ：更新は固定時間刻み、描画は requestAnimationFrame ----
  const step = 1 / TICK_RATE;
  let last = performance.now();
  let acc = 0;
  let fps = 0;
  let fpsFrames = 0;
  let fpsTime = 0;
  const frame = (now: number) => {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let ticks = 0;
    while (acc >= step && ticks < MAX_TICKS_PER_FRAME) {
      game.tick(step, input, renderer, now);
      acc -= step;
      ticks++;
    }
    if (ticks === MAX_TICKS_PER_FRAME) acc = 0;

    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      fps = Math.round(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }
    const p = game.player;
    const debug = input.debug
      ? [
          `FPS ${fps}`,
          `座標 ${Math.floor(p.centerX)}, ${Math.floor(p.y + p.h - 0.01)}`,
          `チャンク ${renderer.cachedChunks} / ${game.world.chunksX * game.world.chunksY}`,
          `シード ${game.world.seed}`,
          `敵 ${game.enemies.length}  遺跡 x${game.world.ruins.rect.x}`,
          `拡大 ${renderer.scale}倍`,
        ]
      : null;
    renderer.render(game, acc / step, dt, debug, input.touchButtons(), input.lastPointer);
    input.layout = renderer.layout;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // 開発中だけ、ブラウザのコンソールからゲームの中身を見られるようにする
  if (import.meta.env.DEV) Object.assign(window, { __dev: { game, renderer, input, save } });

  // file:// で開いたとき（dist/index.html をダブルクリックしたとき）は Service Worker を使えないので飛ばす
  if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service Worker を登録できませんでした', e));
  }
}

void boot();
