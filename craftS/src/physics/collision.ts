// マスとの当たり判定。座標の単位はマスで、x, y は箱の左上。
// 1回の更新で動く距離は1マス未満であること（速さの上限を config.ts で決めている）。

export type SolidFn = (tx: number, ty: number) => boolean;

export interface Body {
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
  vx: number;
  vy: number;
  onGround: boolean;
}

export interface MoveResult {
  hitWall: boolean;
  hitCeiling: boolean;
  landed: boolean;
  /** 着地した瞬間の落ちる速さ */
  landSpeed: number;
  steppedUp: boolean;
}

const EPS = 1e-6;

/** 箱が通れないマスに重なっているか */
export function boxHitsSolid(x: number, y: number, w: number, h: number, solid: SolidFn): boolean {
  const x0 = Math.floor(x + EPS);
  const x1 = Math.floor(x + w - EPS);
  const y0 = Math.floor(y + EPS);
  const y1 = Math.floor(y + h - EPS);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (solid(tx, ty)) return true;
    }
  }
  return false;
}

/**
 * 速さに合わせて体を動かす。横 → 縦の順に動かし、ぶつかったらマスの端で止める。
 * 地面にいて、前に高さ1マスの段差があれば自動で上る。
 */
export function moveBody(b: Body, dt: number, solid: SolidFn, allowStep = true): MoveResult {
  const r: MoveResult = { hitWall: false, hitCeiling: false, landed: false, landSpeed: 0, steppedUp: false };

  // 横
  if (b.vx !== 0) {
    let nx = b.x + b.vx * dt;
    if (boxHitsSolid(nx, b.y, b.w, b.h, solid)) {
      const canStep =
        allowStep &&
        b.onGround &&
        !boxHitsSolid(b.x, b.y - 1, b.w, b.h, solid) &&
        !boxHitsSolid(nx, b.y - 1, b.w, b.h, solid);
      if (canStep) {
        b.y -= 1;
        r.steppedUp = true;
      } else {
        nx = b.vx > 0 ? Math.floor(nx + b.w - EPS) - b.w : Math.floor(nx + EPS) + 1;
        b.vx = 0;
        r.hitWall = true;
      }
    }
    b.x = nx;
  }

  // 縦
  const wasOnGround = b.onGround;
  b.onGround = false;
  if (b.vy !== 0) {
    let ny = b.y + b.vy * dt;
    if (boxHitsSolid(b.x, ny, b.w, b.h, solid)) {
      if (b.vy > 0) {
        ny = Math.floor(ny + b.h - EPS) - b.h;
        b.onGround = true;
        if (!wasOnGround) {
          r.landed = true;
          r.landSpeed = b.vy;
        }
      } else {
        ny = Math.floor(ny + EPS) + 1;
        r.hitCeiling = true;
      }
      b.vy = 0;
    }
    b.y = ny;
  }
  return r;
}
