// 効果音。音声ファイルは使わず、Web Audio でその場で作る。
import { SFX_VOLUME } from '../config';
import type { DigSound } from '../world/blocks';
import { mulberry32 } from '../world/noise';

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
/** 雑音のどこから鳴らすか（毎回少し違う音にする） */
const offsetRand = mulberry32(0x50f7);

/** ブラウザは操作があるまで音を出せないので、最初の操作のときに呼ぶ */
export function unlockAudio(): void {
  if (!ac) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = SFX_VOLUME;
    master.connect(ac.destination);
    const len = Math.floor(ac.sampleRate * 0.5);
    noise = ac.createBuffer(1, len, ac.sampleRate);
    const data = noise.getChannelData(0);
    const r = mulberry32(0xa0d10);
    for (let i = 0; i < len; i++) data[i] = r() * 2 - 1;
  }
  if (ac.state === 'suspended') void ac.resume();
}

function ready(): boolean {
  return !!ac && !!master && !!noise && ac.state === 'running';
}

interface BurstOpts {
  type: BiquadFilterType;
  freq: number;
  q: number;
  dur: number;
  gain: number;
}

/** 雑音を短く鳴らす（ザッ、コツ） */
function burst(o: BurstOpts): void {
  if (!ready()) return;
  const t = ac!.currentTime;
  const src = ac!.createBufferSource();
  src.buffer = noise;
  const filter = ac!.createBiquadFilter();
  filter.type = o.type;
  filter.frequency.value = o.freq;
  filter.Q.value = o.q;
  const g = ac!.createGain();
  g.gain.setValueAtTime(o.gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + o.dur);
  src.connect(filter).connect(g).connect(master!);
  src.start(t, offsetRand() * 0.3);
  src.stop(t + o.dur + 0.02);
}

/** 音の高さが下がる短い音（トン） */
function tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number): void {
  if (!ready()) return;
  const t = ac!.currentTime;
  const osc = ac!.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac!.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g).connect(master!);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const MATERIAL: Record<DigSound, { freq: number; q: number; type: BiquadFilterType }> = {
  soft: { freq: 700, q: 1, type: 'bandpass' },
  hard: { freq: 2200, q: 2.5, type: 'bandpass' },
  wood: { freq: 1100, q: 3, type: 'bandpass' },
  leaf: { freq: 4000, q: 0.8, type: 'highpass' },
};

/** 掘っている途中の音 */
export function playHit(kind: DigSound): void {
  burst({ ...MATERIAL[kind], dur: 0.05, gain: 0.35 });
  if (kind === 'hard') tone('square', 1700, 1400, 0.03, 0.05);
}

/** 掘り終えたときの音 */
export function playDig(kind: DigSound): void {
  burst({ ...MATERIAL[kind], dur: 0.16, gain: 0.8 });
  if (kind !== 'leaf') tone('triangle', kind === 'hard' ? 320 : 190, 80, 0.1, 0.3);
}

export function playPlace(): void {
  tone('triangle', 230, 110, 0.07, 0.4);
  burst({ type: 'bandpass', freq: 900, q: 1, dur: 0.05, gain: 0.35 });
}

/** つるはしが弱くて掘れないときの硬い音 */
export function playClank(): void {
  tone('square', 1300, 1000, 0.05, 0.12);
  burst({ type: 'highpass', freq: 3000, q: 1, dur: 0.04, gain: 0.3 });
}

export function playHurt(): void {
  tone('square', 330, 140, 0.15, 0.2);
  burst({ type: 'lowpass', freq: 500, q: 0.7, dur: 0.1, gain: 0.5 });
}

/** 物を作った・拾ったときの音（上がる音） */
export function playPickup(): void {
  tone('triangle', 520, 880, 0.08, 0.25);
}

export function playLand(): void {
  burst({ type: 'lowpass', freq: 350, q: 0.7, dur: 0.08, gain: 0.6 });
}

/** 剣を振る音（ヒュッ） */
export function playSwing(): void {
  burst({ type: 'bandpass', freq: 2600, q: 1.5, dur: 0.07, gain: 0.3 });
}

/** 剣が敵に当たった音 */
export function playStrike(): void {
  tone('square', 220, 90, 0.08, 0.18);
  burst({ type: 'bandpass', freq: 1200, q: 1, dur: 0.06, gain: 0.5 });
}

/** 敵を倒した音 */
export function playDefeat(): void {
  tone('triangle', 400, 60, 0.2, 0.3);
  burst({ type: 'lowpass', freq: 800, q: 0.7, dur: 0.15, gain: 0.6 });
}

/** 弾を撃つ音・ボスが着地した音 */
export function playShot(): void {
  tone('sawtooth', 600, 200, 0.1, 0.1);
}

export function playThud(): void {
  tone('triangle', 120, 40, 0.25, 0.5);
  burst({ type: 'lowpass', freq: 300, q: 0.7, dur: 0.2, gain: 0.8 });
}
