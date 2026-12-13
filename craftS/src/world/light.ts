// 明るさの計算。マスごとに 0〜7 の8段階（7 が真昼、0 が真っ暗）。
// - 空の光（明るさ7）を受けるのは、光を通すマスのうち
//   ・元の地表（生成したときの地表の高さ）より上のマス（壁があってもよい。家の中も昼は明るい）
//   ・真上の列が空まで光を通すマス（掘った縦穴は上から照らされる）
//   背景の壁のあるなしは関係しない（地下で壁を壊しても明るくならない）
// - 光るブロックはその強さ
// - 光はとなりのマスへ広がり、1マスごとに1ずつ弱まる。光を通さないブロックの中を進むときは2ずつ弱まる
//   （空気から壁の表面へは1なので、洞窟の壁の表面だけが照らされる）
// - マスが変わったときは、そのまわりだけ計算し直す。列の空の光が変わったときは、その列の変わった所も含める
import { MAX_LIGHT, WORLD_HEIGHT as H, WORLD_WIDTH as W } from '../config';
import { BLOCKS } from './blocks';

const PASS = BLOCKS.map((b) => b.lightPass);
const EMIT = BLOCKS.map((b) => b.light);

/** マスが変わったとき、計算し直す範囲の広さ（光が届く距離より少し広く） */
const RELIGHT_RADIUS = MAX_LIGHT + 1;

export class LightMap {
  readonly light = new Uint8Array(W * H);
  /** 列ごとの、上から見て最初に光を通さないマスの高さ（ここより上は空の光が届く） */
  readonly skyTop = new Int16Array(W);
  private buckets: number[][] = Array.from({ length: MAX_LIGHT + 1 }, () => []);
  /** 計算し直す範囲（まだなければ minX > maxX） */
  private minX = W;
  private maxX = -1;
  private minY = H;
  private maxY = -1;

  constructor(
    private readonly fg: Uint8Array,
    /** 列ごとの元の地表の高さ */
    private readonly surface: Int16Array,
  ) {
    for (let x = 0; x < W; x++) this.skyTop[x] = this.findSkyTop(x);
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= W || y >= H) return 0;
    return this.light[y * W + x];
  }

  private findSkyTop(x: number): number {
    for (let y = 0; y < H; y++) if (!(PASS[this.fg[y * W + x]] ?? false)) return y;
    return H;
  }

  /** 空の光を受けるか */
  isSky(x: number, y: number): boolean {
    if (!(PASS[this.fg[y * W + x]] ?? false)) return false;
    return y < this.surface[x] || y < this.skyTop[x];
  }

  /** そのマス自身が出す明るさ */
  private emission(x: number, y: number): number {
    const sky = this.isSky(x, y) ? MAX_LIGHT : 0;
    return Math.max(sky, EMIT[this.fg[y * W + x]] ?? 0);
  }

  /** 世界全体を計算する（読み込んだあとに1回） */
  computeAll(): void {
    for (let x = 0; x < W; x++) this.skyTop[x] = this.findSkyTop(x);
    this.recompute(0, 0, W - 1, H - 1);
    this.minX = W;
    this.maxX = -1;
    this.minY = H;
    this.maxY = -1;
  }

  /** (x, y) のマスが変わったことを覚えておく。計算は flush() でまとめてする */
  markChanged(x: number, y: number): void {
    this.extend(x, y);
    // 列の空の光が届く高さが変わったら、変わった所も計算し直す範囲に入れる
    const before = this.skyTop[x];
    if (y > before) return;
    const after = this.findSkyTop(x);
    if (after === before) return;
    this.skyTop[x] = after;
    this.extend(x, Math.min(before, after));
    this.extend(x, Math.min(H - 1, Math.max(before, after)));
  }

  private extend(x: number, y: number): void {
    this.minX = Math.min(this.minX, x);
    this.maxX = Math.max(this.maxX, x);
    this.minY = Math.min(this.minY, y);
    this.maxY = Math.max(this.maxY, y);
  }

  /** 変わったマスのまわりを計算し直す。計算したら true */
  flush(): boolean {
    if (this.minX > this.maxX) return false;
    const r = RELIGHT_RADIUS;
    this.recompute(Math.max(0, this.minX - r), Math.max(0, this.minY - r), Math.min(W - 1, this.maxX + r), Math.min(H - 1, this.maxY + r));
    this.minX = W;
    this.maxX = -1;
    this.minY = H;
    this.maxY = -1;
    return true;
  }

  /**
   * 範囲の中を計算し直す。範囲の外のマスは正しいものとして、そこから入ってくる光も数える。
   * 明るい順に広げていく（同じ明るさのマスをまとめて扱う）
   */
  private recompute(x0: number, y0: number, x1: number, y1: number): void {
    const L = this.light;
    const b = this.buckets;
    for (const q of b) q.length = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        const e = this.emission(x, y);
        L[i] = e;
        if (e > 0) b[e].push(i);
      }
    }
    // 範囲のすぐ外のマスも、光を出すマスとして入れる
    const edge = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x;
      if (L[i] > 1) b[L[i]].push(i);
    };
    for (let x = x0; x <= x1; x++) {
      edge(x, y0 - 1);
      edge(x, y1 + 1);
    }
    for (let y = y0; y <= y1; y++) {
      edge(x0 - 1, y);
      edge(x1 + 1, y);
    }

    const fg = this.fg;
    for (let level = MAX_LIGHT; level > 1; level--) {
      const q = b[level];
      for (let k = 0; k < q.length; k++) {
        const i = q[k];
        if (L[i] !== level) continue; // あとでもっと明るくなったマス
        const x = i % W;
        const y = (i - x) / W;
        const fromBlocked = !PASS[fg[i]];
        for (let d = 0; d < 4; d++) {
          const nx = d === 0 ? x + 1 : d === 1 ? x - 1 : x;
          const ny = d === 2 ? y + 1 : d === 3 ? y - 1 : y;
          if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
          const j = ny * W + nx;
          const nl = level - (fromBlocked && !PASS[fg[j]] ? 2 : 1);
          if (nl > L[j]) {
            L[j] = nl;
            if (nl > 1) b[nl].push(j);
          }
        }
      }
      q.length = 0;
    }
  }
}
