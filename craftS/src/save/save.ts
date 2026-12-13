// セーブとロード。保存先は IndexedDB。世界データは gzip で圧縮して保存する。
import { CHEST_SLOTS, HOTBAR_SLOTS, INVENTORY_SLOTS, MAX_HEALTH, SAVE_VERSION, WORLD_HEIGHT, WORLD_WIDTH } from '../config';
import { canPlaceChestAt, generateWorld, placeOres, stampFurniture } from '../world/generate';
import { Block, Furniture } from '../world/ids';
import { buildRuins, inRect } from '../world/ruins';
import type { SavedCheats } from '../cheat';
import type { SavedTutorial } from '../tutorial';

export interface SavedStack {
  item: number;
  count: number;
}

/** 箱（左上の位置と20枠の中身） */
export interface SavedChest {
  x: number;
  y: number;
  items: (SavedStack | null)[];
}

export interface SavedBag {
  x: number;
  y: number;
  items: SavedStack[];
}

/** ゲームの中で使う形 */
export interface SaveState {
  seed: number;
  fg: Uint8Array;
  bg: Uint8Array;
  player: { x: number; y: number; facing: 1 | -1 };
  /** 画面下の10枠 ＋ かばん30枠 */
  inventory: (SavedStack | null)[];
  selected: number;
  health: number;
  /** 落とし物の袋 */
  bags: SavedBag[];
  /** 箱の中身 */
  chests: SavedChest[];
  /** 復活する場所（ベッドの左上）。null は開始位置 */
  spawn: { x: number; y: number } | null;
  residents: SavedResident[];
  /** 着ている鎧（アイテムの番号）。null は着ていない */
  armor: number | null;
  /** 古代の番人を倒したか */
  bossDefeated: boolean;
  /** チュートリアルの進み（とばした・終えたなら null） */
  tutorial: SavedTutorial | null;
  /** チートモード（閉じていれば null）と入れている機能 */
  cheats: SavedCheats | null;
}

/** 住人（種類・今の位置・家の中のマス） */
export interface SavedResident {
  kind: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
}

/** IndexedDB に入れる形（世界データは圧縮済み） */
export interface SaveRecord {
  version: number;
  seed: number;
  fg: Uint8Array;
  bg: Uint8Array;
  player: { x: number; y: number; facing: 1 | -1 };
  inventory: (SavedStack | null)[];
  selected: number;
  health: number;
  bags: SavedBag[];
  chests: SavedChest[];
  spawn: { x: number; y: number } | null;
  residents: SavedResident[];
  armor: number | null;
  bossDefeated: boolean;
  tutorial: SavedTutorial | null;
  cheats: SavedCheats | null;
  savedAt: number;
}

/** 古い版のセーブは形が決まっていないので any で受ける */
type AnyRecord = any;
type Migration = (record: AnyRecord) => AnyRecord | Promise<AnyRecord>;

async function pipeBytes(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export function compressBytes(data: Uint8Array): Promise<Uint8Array> {
  return pipeBytes(data, new CompressionStream('gzip'));
}

export function decompressBytes(data: Uint8Array): Promise<Uint8Array> {
  return pipeBytes(data, new DecompressionStream('gzip'));
}

function toBytes(v: unknown): Uint8Array {
  return v instanceof Uint8Array ? v : new Uint8Array(v as ArrayBuffer);
}

/**
 * 古いセーブを新しい形式に直す方法。キーは「直す前の版番号」。
 * 形式を変えたら SAVE_VERSION を1つ上げ、ここに1つ足す。
 */
export const MIGRATIONS: Record<number, Migration> = {
  // 版1（1段階目）→ 版2（2段階目）
  1: async (r) => {
    // 1段階目の世界には鉱石がないので、シード値から出した位置が元の土・石のまま残っていれば鉱石にする
    const fg = await decompressBytes(toBytes(r.fg));
    placeOres(r.seed >>> 0, fg);
    const inventory = Array.from({ length: INVENTORY_SLOTS }, (_, i) => r.inventory?.[i] ?? null);
    return { ...r, version: 2, fg: await compressBytes(fg), inventory, health: MAX_HEALTH, bags: [] };
  },
  // 版2（2段階目）→ 版3（3段階目）
  2: async (r) => {
    const [fg, bg] = await Promise.all([decompressBytes(toBytes(r.fg)), decompressBytes(toBytes(r.bg))]);
    const chests = upgradeWorldToStage3(r.seed >>> 0, fg, bg);
    const [cfg, cbg] = await Promise.all([compressBytes(fg), compressBytes(bg)]);
    return { ...r, version: 3, fg: cfg, bg: cbg, chests };
  },
  // 版3（3段階目）→ 版4（4段階目）：復活する場所なし・住人なしを足す。地形はそのまま
  3: (r) => ({ ...r, version: 4, spawn: null, residents: [] }),
  // 版4（4段階目）→ 版5（5段階目）：最深部に遺跡を足す。鎧なし・番人はまだ を足す
  4: async (r) => {
    const [fg, bg] = await Promise.all([decompressBytes(toBytes(r.fg)), decompressBytes(toBytes(r.bg))]);
    upgradeWorldToStage5(r.seed >>> 0, fg, bg);
    const [cfg, cbg] = await Promise.all([compressBytes(fg), compressBytes(bg)]);
    return { ...r, version: 5, fg: cfg, bg: cbg, armor: null, bossDefeated: false };
  },
  // 版5 → 版6：遺跡の広間に足場とはしごを足し、床の古代の灯を足す（地形のほかは変わらない）
  5: async (r) => {
    const fg = await decompressBytes(toBytes(r.fg));
    upgradeRuinsToV6(r.seed >>> 0, fg);
    return { ...r, version: 6, fg: await compressBytes(fg) };
  },
  // 版6 → 版7：チュートリアルを足す。もう遊んでいる世界では出さない
  6: (r) => ({ ...r, version: 7, tutorial: null }),
  // 版7 → 版8：チートモードを足す（閉じた状態）
  7: (r) => ({ ...r, version: 8, cheats: null }),
};

/**
 * 版5の遺跡に、あとから足した物（広間の足場・はしご、床の古代の灯）を足す。
 * 広間の中は空気のマスだけ、床の灯は遺跡のレンガのまま残っているマスだけを置き換える（プレイヤーが変えた所は残す）
 */
export function upgradeRuinsToV6(seed: number, fg: Uint8Array): void {
  const base = generateWorld(seed, { stage: 3 });
  const nfg = base.fg.slice();
  const nbg = base.bg.slice();
  const { rect, hall } = buildRuins(seed, nfg, nbg);
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const i = y * WORLD_WIDTH + x;
      if (fg[i] === nfg[i]) continue;
      if (inRect(hall, x, y) && fg[i] === Block.Air) fg[i] = nfg[i];
      else if (fg[i] === Block.RuinBrick && nfg[i] === Block.AncientLamp) fg[i] = nfg[i];
    }
  }
}

/**
 * 4段階目の世界（最深部は熱岩だけ）に遺跡を足す。シード値から4段階目と5段階目の世界を両方作り、
 * 遺跡の四角の中で、セーブが4段階目の世界と同じまま（プレイヤーが変えていない）マスだけを置き換える
 */
export function upgradeWorldToStage5(seed: number, fg: Uint8Array, bg: Uint8Array): void {
  const old = generateWorld(seed, { stage: 3 });
  const nfg = old.fg.slice();
  const nbg = old.bg.slice();
  const { rect } = buildRuins(seed, nfg, nbg);
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      if (!inRect(rect, x, y)) continue;
      const i = y * WORLD_WIDTH + x;
      if (fg[i] === old.fg[i]) fg[i] = nfg[i];
      if (bg[i] === old.bg[i]) bg[i] = nbg[i];
    }
  }
}

/**
 * 2段階目の世界（石の層より下がただの石）を3段階目の世界に直す。
 * シード値から2段階目と3段階目の世界を両方作り、セーブが2段階目の世界と同じまま（プレイヤーが変えていない）
 * マスだけを3段階目の世界に置き換える（前景と壁それぞれ）。宝箱は置く場所が空いていれば置く
 */
export function upgradeWorldToStage3(seed: number, fg: Uint8Array, bg: Uint8Array): SavedChest[] {
  const old = generateWorld(seed, { stage: 2 });
  const next = generateWorld(seed, { stage: 3 });
  for (let i = 0; i < fg.length; i++) {
    if (fg[i] === old.fg[i]) fg[i] = next.fg[i];
    if (bg[i] === old.bg[i]) bg[i] = next.bg[i];
  }
  // 宝箱：まず生成した宝箱の場所を空けた形で確かめ、置けるものだけ置く
  const chests: SavedChest[] = [];
  for (const c of next.chests) {
    const tiles = [0, 1, WORLD_WIDTH, WORLD_WIDTH + 1].map((d) => c.y * WORLD_WIDTH + c.x + d);
    // 置き換えで宝箱の部分になったマスは、いったん空気に戻してから確かめる
    const wasChest = tiles.map((i) => fg[i] === next.fg[i]);
    tiles.forEach((i, k) => {
      if (wasChest[k]) fg[i] = 0;
    });
    if (canPlaceChestAt(fg, c.x, c.y)) {
      stampFurniture(fg, Furniture.TreasureChest, c.x, c.y);
      chests.push({ x: c.x, y: c.y, items: Array.from({ length: CHEST_SLOTS }, (_, k) => (c.items[k] ? { ...c.items[k] } : null)) });
    }
  }
  return chests;
}

export async function encodeSave(state: SaveState): Promise<SaveRecord> {
  const [fg, bg] = await Promise.all([compressBytes(state.fg), compressBytes(state.bg)]);
  return {
    version: SAVE_VERSION,
    seed: state.seed,
    fg,
    bg,
    player: { ...state.player },
    inventory: state.inventory.map((s) => (s ? { ...s } : null)),
    selected: state.selected,
    health: state.health,
    bags: state.bags.map((b) => ({ x: b.x, y: b.y, items: b.items.map((it) => ({ ...it })) })),
    chests: state.chests.map((c) => ({ x: c.x, y: c.y, items: c.items.map((s) => (s ? { ...s } : null)) })),
    spawn: state.spawn ? { ...state.spawn } : null,
    residents: state.residents.map((x) => ({ ...x })),
    armor: state.armor,
    bossDefeated: state.bossDefeated,
    tutorial: state.tutorial ? { step: state.tutorial.step, tips: [...state.tutorial.tips] } : null,
    cheats: state.cheats ? { toggles: [...state.cheats.toggles] } : null,
    savedAt: Date.now(),
  };
}

/** 版番号を見て、古いセーブを今の形式まで順に直す */
export async function migrate(record: AnyRecord, migrations: Record<number, Migration> = MIGRATIONS, current = SAVE_VERSION): Promise<SaveRecord> {
  if (!record || typeof record.version !== 'number') throw new Error('セーブに版番号がありません');
  if (record.version > current) throw new Error(`このセーブ（版${record.version}）は新しすぎて読めません`);
  let r = record;
  while (r.version < current) {
    const m = migrations[r.version];
    if (!m) throw new Error(`版${r.version}のセーブを直す方法がありません`);
    const next = await m(r);
    if (typeof next?.version !== 'number' || next.version <= r.version) throw new Error(`版${r.version}を直したあとの版番号がおかしいです`);
    r = next;
  }
  return r as SaveRecord;
}

export async function decodeSave(record: AnyRecord, migrations: Record<number, Migration> = MIGRATIONS): Promise<SaveState> {
  const r = await migrate(record, migrations);
  const [fg, bg] = await Promise.all([decompressBytes(toBytes(r.fg)), decompressBytes(toBytes(r.bg))]);
  const size = WORLD_WIDTH * WORLD_HEIGHT;
  if (fg.length !== size || bg.length !== size) throw new Error('世界データの大きさが合いません');
  const inventory: (SavedStack | null)[] = [];
  for (let i = 0; i < INVENTORY_SLOTS; i++) {
    const s = r.inventory?.[i];
    inventory.push(s && s.count > 0 ? { item: s.item, count: s.count } : null);
  }
  const bags: SavedBag[] = (r.bags ?? [])
    .map((b: SavedBag) => ({ x: b.x, y: b.y, items: (b.items ?? []).filter((it) => it.count > 0).map((it) => ({ ...it })) }))
    .filter((b: SavedBag) => b.items.length > 0);
  return {
    seed: r.seed >>> 0,
    fg,
    bg,
    player: { x: r.player.x, y: r.player.y, facing: r.player.facing === -1 ? -1 : 1 },
    inventory,
    selected: Math.max(0, Math.min(HOTBAR_SLOTS - 1, r.selected | 0)),
    health: typeof r.health === 'number' && r.health > 0 ? Math.min(MAX_HEALTH, r.health) : MAX_HEALTH,
    bags,
    chests: decodeChests(r.chests),
    spawn: r.spawn && Number.isInteger(r.spawn.x) && Number.isInteger(r.spawn.y) ? { x: r.spawn.x, y: r.spawn.y } : null,
    residents: Array.isArray(r.residents)
      ? r.residents
          .filter((x: SavedResident) => x && Number.isInteger(x.kind) && Number.isFinite(x.x) && Number.isFinite(x.y))
          .map((x: SavedResident) => ({ kind: x.kind, x: x.x, y: x.y, homeX: x.homeX | 0, homeY: x.homeY | 0 }))
      : [],
    armor: typeof r.armor === 'number' && Number.isInteger(r.armor) && r.armor > 0 ? r.armor : null,
    bossDefeated: r.bossDefeated === true,
    tutorial:
      r.tutorial && Number.isInteger(r.tutorial.step) && r.tutorial.step >= 0
        ? { step: r.tutorial.step, tips: Array.isArray(r.tutorial.tips) ? r.tutorial.tips.filter((t: unknown) => typeof t === 'string') : [] }
        : null,
    cheats: r.cheats && Array.isArray(r.cheats.toggles) ? { toggles: r.cheats.toggles.filter((t: unknown) => typeof t === 'string') } : null,
  };
}

function decodeChests(list: unknown): SavedChest[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((c) => c && Number.isInteger(c.x) && Number.isInteger(c.y))
    .map((c) => ({
      x: c.x,
      y: c.y,
      items: Array.from({ length: CHEST_SLOTS }, (_, i) => {
        const s = c.items?.[i];
        return s && s.count > 0 ? { item: s.item, count: s.count } : null;
      }),
    }));
}

// ---------------------------------------------------------------------------
// IndexedDB

const DB_NAME = 'chi-no-soko-made';
const STORE = 'saves';
const KEY = 'main';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeSave(record: SaveRecord): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** 読めなかったセーブを、上書きされない別の場所に残す */
export async function backupSave(record: unknown): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record, `backup-${Date.now()}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function readSave(): Promise<unknown | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
