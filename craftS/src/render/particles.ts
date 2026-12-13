// 掘り終えたときに飛ぶ小さな破片。座標の単位はドット（マス × 16）。
import { PARTICLE_COUNT, PARTICLE_GRAVITY, PARTICLE_LIFE, TILE_SIZE as T } from '../config';
import { mulberry32 } from '../world/noise';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export class Particles {
  readonly list: Particle[] = [];
  private rand = mulberry32(0x9a271c);

  burst(tx: number, ty: number, colors: readonly string[]): void {
    const r = this.rand;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.list.push({
        x: (tx + 0.2 + r() * 0.6) * T,
        y: (ty + 0.2 + r() * 0.6) * T,
        vx: (r() - 0.5) * 140,
        vy: -50 - r() * 90,
        life: PARTICLE_LIFE * (0.7 + r() * 0.3),
        color: colors[i % colors.length],
      });
    }
  }

  update(dt: number): void {
    for (const p of this.list) {
      p.vy += PARTICLE_GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].life <= 0) this.list.splice(i, 1);
  }
}
