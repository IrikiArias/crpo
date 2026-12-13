// 自動で遊ばせて数値を出す（npm run sim）。結果は sim/results.md に書き出す。
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Enemy, Item } from '../src/world/ids';
import { itemDef } from '../src/world/items';
import { ENEMIES } from '../src/world/enemies';
import { fightBoss, fightEnemies } from './combat';
import { simulateProgress } from './progress';

const SEEDS = [4242, 12345, 777];

const TIERS: { name: string; sword: number; armor: number | null }[] = [
  { name: '木の剣・鎧なし', sword: Item.WoodSword, armor: null },
  { name: '銅の剣・鎧なし', sword: Item.CopperSword, armor: null },
  { name: '鉄の剣・鉄の鎧', sword: Item.IronSword, armor: Item.IronArmor },
  { name: '銀の剣・銀の鎧', sword: Item.SilverSword, armor: Item.SilverArmor },
  { name: 'ミスリルの剣・鎧', sword: Item.MithrilSword, armor: Item.MithrilArmor },
];

/** その層に着いたころに持っていそうな装備 */
const EXPECTED_TIER: Record<number, number> = {
  [Enemy.Mud]: 0,
  [Enemy.Bat]: 1,
  [Enemy.Crab]: 2,
  [Enemy.FireSpirit]: 3,
  [Enemy.Guard]: 4,
};

const mmss = (s: number) => `${Math.floor(s / 60)}分${String(Math.round(s % 60)).padStart(2, '0')}秒`;

it('自動で遊ばせる', () => {
  const out: string[] = [];
  out.push('# 自動で遊ばせた結果', '', `作成：${new Date().toLocaleString('ja-JP')}　シード：${SEEDS.join('、')}`, '');

  // ---- 進み方 ----
  out.push('## 1. 進み方（ゲームの中の時間）', '');
  out.push('世界の全部を知っている自動の操作が、一番短い道を掘りながら必要な素材を集めた時間。戦い・家づくり・迷う時間は入っていない。', '');
  const runs = SEEDS.map((s) => simulateProgress(s));
  const names = [...runs[0].steps.map((s) => s.name), '遺跡の広間に着く'];
  out.push(`| 段階 | ${SEEDS.map((s) => `シード${s}`).join(' | ')} | 深さ（シード${SEEDS[0]}） |`);
  out.push(`|---|${SEEDS.map(() => '---').join('|')}|---|`);
  names.forEach((name, k) => {
    const cells = runs.map((r) => {
      const st = k < r.steps.length ? r.steps[k] : r.ruinsReached;
      return st ? `${mmss(st.seconds)}（計 ${mmss(st.total)}）` : '着けない';
    });
    const first = k < runs[0].steps.length ? runs[0].steps[k] : runs[0].ruinsReached;
    out.push(`| ${name} | ${cells.join(' | ')} | ${first ? `${first.depth}m` : '-'} |`);
  });
  out.push('');

  // ---- 敵との戦い ----
  out.push('## 2. 敵との戦い（平らな広場で、近づいて振るだけの自動の操作）', '');
  out.push('「1体」「3体」それぞれ、倒すまでの時間と受けた傷（体力100のうち）。×は倒れた。太字はその層に着いたころの装備。', '');
  out.push(`| 敵 | ${TIERS.map((t) => t.name).join(' | ')} |`);
  out.push(`|---|${TIERS.map(() => '---').join('|')}|`);
  for (const e of ENEMIES) {
    const cells = TIERS.map((t, ti) => {
      const one = fightEnemies(e.id, 1, t.sword, t.armor);
      const three = fightEnemies(e.id, 3, t.sword, t.armor);
      const fmt = (r: typeof one) => (r.won ? `${r.seconds.toFixed(1)}秒・傷${r.damage}` : r.deaths > 0 ? '×' : '時間切れ');
      const text = `1体 ${fmt(one)} / 3体 ${fmt(three)}`;
      return ti === EXPECTED_TIER[e.id] ? `**${text}**` : text;
    });
    out.push(`| ${e.name}（体力${e.health}・傷${e.damage}） | ${cells.join(' | ')} |`);
  }
  out.push('');

  // ---- ボス ----
  out.push('## 3. 古代の番人', '');
  out.push('足場を使う自動の操作：入口側のはしごの近くで戦い、番人が「ため」・跳ぶを始めたら足場に登り、休んでいる間に下りて振る。1回の挑戦は5分まで、8回まで。', '');
  const bossTiers = [TIERS[3], TIERS[4], { name: '伝説の剣・鎧（参考）', sword: Item.LegendSword, armor: Item.LegendArmor }];
  out.push(`| 装備 | ${SEEDS.map((s) => `シード${s}`).join(' | ')} |`);
  out.push(`|---|${SEEDS.map(() => '---').join('|')}|`);
  for (const t of bossTiers) {
    const cells = SEEDS.map((seed) => {
      const r = fightBoss(seed, t.sword, t.armor, true);
      const tries = r.progress.map((p) => `${Math.round(p * 100)}%`).join('→');
      return r.winOnTry ? `${r.winOnTry}回目で勝ち（${mmss(r.seconds)}・傷${r.damage}）` : `勝てず（削れた割合 ${tries}）`;
    });
    out.push(`| ${t.name}（攻撃${itemDef(t.sword)!.weapon!.damage}・守り${t.armor ? itemDef(t.armor)!.armor : 0}） | ${cells.join(' | ')} |`);
  }
  out.push('');
  out.push('参考：足場を使わず、突進は跳んで越えようとし、近くで振り続ける自動の操作（ミスリルの剣・鎧）', '');
  for (const seed of SEEDS) {
    const r = fightBoss(seed, Item.MithrilSword, Item.MithrilArmor, false);
    const text = r.winOnTry ? `${r.winOnTry}回目で勝ち（${mmss(r.seconds)}・傷${r.damage}）` : `勝てず（削れた割合 ${r.progress.map((p) => `${Math.round(p * 100)}%`).join('→')}）`;
    out.push(`- シード${seed}：${text}`);
  }
  out.push('');
  writeFileSync('sim/results.md', out.join('\n'));
});
