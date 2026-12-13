// シード付きの乱数とノイズ。同じシード値なら必ず同じ結果になる。

/** 整数の組から 32bit の乱数値を作る */
export function hashInt(seed: number, x: number, y = 0): number {
  let h = (seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 整数の組から 0 以上 1 未満の値を作る */
export function hash01(seed: number, x: number, y = 0): number {
  return hashInt(seed, x, y) / 4294967296;
}

/** 順番に乱数を出す関数を作る（mulberry32） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 0 以上 n 未満の整数 */
export function randInt(rand: () => number, n: number): number {
  return Math.floor(rand() * n);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 1次元のなめらかなノイズ（-1〜1） */
export function valueNoise1(seed: number, x: number): number {
  const x0 = Math.floor(x);
  const t = smooth(x - x0);
  const a = hash01(seed, x0) * 2 - 1;
  const b = hash01(seed, x0 + 1) * 2 - 1;
  return a + (b - a) * t;
}

/** 2次元のなめらかなノイズ（-1〜1） */
export function valueNoise2(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const a = hash01(seed, x0, y0);
  const b = hash01(seed, x0 + 1, y0);
  const c = hash01(seed, x0, y0 + 1);
  const d = hash01(seed, x0 + 1, y0 + 1);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return (top + (bottom - top) * ty) * 2 - 1;
}

/** 細かさの違うノイズを重ねたもの（-1〜1） */
export function fbm1(seed: number, x: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise1(seed + i * 1013, x * freq) * amp;
    total += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / total;
}

export function fbm2(seed: number, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(seed + i * 1013, x * freq, y * freq) * amp;
    total += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / total;
}
