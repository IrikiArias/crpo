import { describe, expect, it } from 'vitest';
import { INVENTORY_SLOTS, MAX_HEALTH, SAVE_VERSION, WORLD_HEIGHT, WORLD_WIDTH } from '../src/config';
import { type SaveState, compressBytes, decodeSave, decompressBytes, encodeSave, migrate } from '../src/save/save';
import { generateWorld } from '../src/world/generate';
import { Block, Item } from '../src/world/ids';

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function sampleState(): SaveState {
  const g = generateWorld(4242);
  // 地形を少し変えておく
  g.fg[150 * WORLD_WIDTH + 500] = 0;
  g.fg[90 * WORLD_WIDTH + 10] = 3;
  const inventory: SaveState['inventory'] = new Array(INVENTORY_SLOTS).fill(null);
  inventory[0] = { item: Item.WoodPickaxe, count: 1 };
  inventory[1] = { item: Item.Dirt, count: 999 };
  inventory[4] = { item: Item.Stone, count: 37 };
  inventory[33] = { item: Item.CopperBar, count: 5 };
  return {
    seed: 4242,
    fg: g.fg,
    bg: g.bg,
    player: { x: 500.125, y: 98.25, facing: -1 },
    inventory,
    selected: 4,
    health: 63,
    bags: [{ x: 480.5, y: 120.25, items: [{ item: Item.Dirt, count: 12 }] }],
    spawn: { x: 510, y: 97 },
    residents: [{ kind: 0, x: 505.5, y: 96.25, homeX: 506, homeY: 97 }],
    armor: 52,
    bossDefeated: true,
    tutorial: { step: 3, tips: ['dark'] },
    cheats: { toggles: ['fly', 'invincible'] },
    chests: [{ x: 600, y: 300, items: Array.from({ length: 20 }, (_, i) => (i === 3 ? { item: Item.Gem, count: 7 } : null)) }],
  };
}

describe('圧縮と復元', () => {
  it('gzip で圧縮して元に戻せる', async () => {
    const data = new Uint8Array(10000).map((_, i) => (i * 7) % 5);
    const packed = await compressBytes(data);
    expect(packed.length).toBeLessThan(data.length);
    const back = await decompressBytes(packed);
    expect(sameBytes(back, data)).toBe(true);
  });

  it('セーブした内容をそのまま読み戻せる', async () => {
    const state = sampleState();
    const record = await encodeSave(state);
    expect(record.version).toBe(SAVE_VERSION);
    // 世界データは十分小さくなる
    expect(record.fg.length).toBeLessThan((WORLD_WIDTH * WORLD_HEIGHT) / 5);

    // IndexedDB を通した後と同じく、構造化複製してから読む
    const back = await decodeSave(structuredClone(record));
    expect(back.seed).toBe(state.seed);
    expect(sameBytes(back.fg, state.fg)).toBe(true);
    expect(sameBytes(back.bg, state.bg)).toBe(true);
    expect(back.player).toEqual(state.player);
    expect(back.inventory).toEqual(state.inventory);
    expect(back.selected).toBe(4);
    expect(back.health).toBe(63);
    expect(back.bags).toEqual(state.bags);
    expect(back.chests).toEqual(state.chests);
    expect(back.spawn).toEqual(state.spawn);
    expect(back.residents).toEqual(state.residents);
    expect(back.armor).toBe(52);
    expect(back.bossDefeated).toBe(true);
    expect(back.tutorial).toEqual({ step: 3, tips: ['dark'] });
    expect(back.cheats).toEqual({ toggles: ['fly', 'invincible'] });
  });

  it('世界データの大きさが違えば読み込まない', async () => {
    const record = await encodeSave(sampleState());
    record.fg = await compressBytes(new Uint8Array(100));
    await expect(decodeSave(record)).rejects.toThrow();
  });
});

describe('版番号による変換', () => {
  it('今の版はそのまま', async () => {
    const r = { version: SAVE_VERSION, seed: 1 };
    expect(await migrate(r)).toBe(r);
  });

  it('古い版を順に新しい形式へ直す', async () => {
    const migrations = {
      1: (r: { version: number; seed: number }) => ({ ...r, version: 2, extra: 'a' }),
      2: async (r: { version: number }) => ({ ...r, version: 3, more: 'b' }),
    };
    const out = (await migrate({ version: 1, seed: 9 }, migrations, 3)) as unknown as Record<string, unknown>;
    expect(out).toEqual({ version: 3, seed: 9, extra: 'a', more: 'b' });
  });

  it('直し方がない版・新しすぎる版・版番号なしは読み込まない', async () => {
    await expect(migrate({ version: 1 }, {}, 2)).rejects.toThrow();
    await expect(migrate({ version: SAVE_VERSION + 1 })).rejects.toThrow();
    await expect(migrate({ seed: 1 })).rejects.toThrow();
  });

  it('1段階目（版1）のセーブを読み込むと、地形を保ったまま鉱石が足され、40枠になる', async () => {
    const seed = 777;
    // 1段階目の世界（鉱石なし）で、少し掘った跡がある
    const old = generateWorld(seed, { ores: false });
    const dug = 200 * WORLD_WIDTH + 500;
    old.fg[dug] = Block.Air;
    const v1 = {
      version: 1,
      seed,
      fg: await compressBytes(old.fg),
      bg: await compressBytes(old.bg),
      player: { x: 500.125, y: 98.25, facing: 1 },
      inventory: [{ item: Item.WoodPickaxe, count: 1 }, { item: Item.Stone, count: 20 }, null, null, null, null, null, null, null, null],
      selected: 1,
      savedAt: 0,
    };
    const state = await decodeSave(structuredClone(v1));

    expect(state.inventory.length).toBe(INVENTORY_SLOTS);
    expect(state.inventory[1]).toEqual({ item: Item.Stone, count: 20 });
    expect(state.health).toBe(MAX_HEALTH);
    expect(state.bags).toEqual([]);
    // 掘った跡はそのまま
    expect(state.fg[dug]).toBe(Block.Air);

    // 版2を通って版3まで直るので、新しく作った世界と（掘った1マスを除いて）同じになる
    const fresh = generateWorld(seed);
    let ores = 0;
    let diff = 0;
    for (let i = 0; i < state.fg.length; i++) {
      if (state.fg[i] === Block.CopperOre || state.fg[i] === Block.IronOre) ores++;
      if (i !== dug && state.fg[i] !== fresh.fg[i]) diff++;
    }
    expect(ores).toBeGreaterThan(500);
    expect(diff).toBe(0);
    expect(state.chests.length).toBe(fresh.chests.length);
  });
});
