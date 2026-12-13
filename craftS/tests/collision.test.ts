import { describe, expect, it } from 'vitest';
import { JUMP_HEIGHT } from '../src/config';
import { type Body, boxHitsSolid, moveBody } from '../src/physics/collision';
import { Player } from '../src/player/player';

/** 文字の地図から当たり判定を作る。'#' が通れないマス。地図の外も通れない */
function mapSolid(rows: string[]) {
  return (x: number, y: number) => {
    if (y < 0 || y >= rows.length || x < 0 || x >= rows[0].length) return true;
    return rows[y][x] === '#';
  };
}

function body(x: number, y: number, vx = 0, vy = 0, onGround = false): Body {
  return { x, y, w: 0.75, h: 1.75, vx, vy, onGround };
}

const dt = 1 / 60;
const noInput = { left: false, right: false, jumpHeld: false, jumpPressed: false };

describe('当たり判定', () => {
  const flat = mapSolid([
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '##########',
  ]);

  it('マスに重なっているかを判定できる', () => {
    expect(boxHitsSolid(1, 3.25, 0.75, 1.75, flat)).toBe(false);
    expect(boxHitsSolid(1, 3.3, 0.75, 1.75, flat)).toBe(true);
  });

  it('落ちて地面に着地する', () => {
    const b = body(2, 0, 0, 0);
    let landed = false;
    for (let i = 0; i < 120; i++) {
      b.vy += 55 * dt;
      const r = moveBody(b, dt, flat);
      if (r.landed) landed = true;
    }
    expect(landed).toBe(true);
    expect(b.onGround).toBe(true);
    expect(b.y + b.h).toBeCloseTo(5, 6);
  });

  it('壁で横に止まる', () => {
    const solid = mapSolid([
      '......#...',
      '......#...',
      '......#...',
      '......#...',
      '......#...',
      '##########',
    ]);
    const b = body(4, 3.25, 6, 0, true);
    for (let i = 0; i < 60; i++) moveBody(b, dt, solid);
    expect(b.x + b.w).toBeCloseTo(6, 6);
  });

  it('天井に頭をぶつけると止まる', () => {
    const solid = mapSolid([
      '##########',
      '..........',
      '..........',
      '..........',
      '..........',
      '##########',
    ]);
    const b = body(2, 3.25, 0, -20);
    let hit = false;
    for (let i = 0; i < 12 && !hit; i++) hit = moveBody(b, dt, solid).hitCeiling;
    expect(hit).toBe(true);
    expect(b.y).toBeCloseTo(1, 6);
    expect(b.vy).toBe(0);
  });

  it('1マスの段差は歩くだけで上る', () => {
    const solid = mapSolid([
      '..........',
      '..........',
      '..........',
      '..........',
      '.....#####',
      '##########',
    ]);
    const p = new Player(2, 3.25);
    for (let i = 0; i < 90; i++) p.update(dt, { ...noInput, right: true }, solid);
    expect(p.x).toBeGreaterThan(5);
    expect(p.y + p.h).toBeCloseTo(4, 6);
  });

  it('2マスの段差は上れない', () => {
    const solid = mapSolid([
      '..........',
      '..........',
      '..........',
      '.....#####',
      '.....#####',
      '##########',
    ]);
    const p = new Player(2, 3.25);
    for (let i = 0; i < 90; i++) p.update(dt, { ...noInput, right: true }, solid);
    expect(p.x + p.w).toBeCloseTo(5, 6);
    expect(p.y + p.h).toBeCloseTo(5, 6);
  });

  it('頭の上が空いていなければ段差を上らない', () => {
    const solid = mapSolid([
      '..........',
      '..........',
      '..........',
      '...#######',
      '.....#####',
      '##########',
    ]);
    const p = new Player(1, 3.25);
    p.onGround = true;
    for (let i = 0; i < 60; i++) p.update(dt, { ...noInput, right: true }, solid);
    expect(p.y + p.h).toBeCloseTo(5, 6);
  });

  it('通れるマス（木の幹・葉）は素通りする', () => {
    const solid = mapSolid([
      '..........',
      '..........',
      '..........',
      '..........',
      '..........',
      '##########',
    ]);
    // '.' 以外の文字でも '#' でなければ通れる
    expect(boxHitsSolid(4, 3, 0.75, 1.75, solid)).toBe(false);
  });

  function jumpPeak(holdTicks: number): number {
    const rows = Array.from({ length: 12 }, () => '..........');
    rows.push('##########');
    const solid = mapSolid(rows);
    const p = new Player(4, 12 - 1.75);
    p.update(dt, noInput, solid); // 地面に着く
    const startY = p.y;
    let minY = p.y;
    for (let i = 0; i < 90; i++) {
      p.update(dt, { ...noInput, jumpPressed: i === 0, jumpHeld: i < holdTicks }, solid);
      minY = Math.min(minY, p.y);
    }
    return startY - minY;
  }

  it('ジャンプは長押しで約3マス、短く押すと低い', () => {
    const high = jumpPeak(60);
    const low = jumpPeak(3);
    expect(high).toBeGreaterThan(3);
    expect(high).toBeLessThanOrEqual(JUMP_HEIGHT + 0.1);
    expect(low).toBeLessThan(high * 0.6);
  });
});
