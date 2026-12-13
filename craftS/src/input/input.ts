// キーボード・マウス・タッチの入力
// 画面の座標はすべてキャンバスのピクセル（devicePixelRatio を掛けた後）で扱う。
import { CheatCodeReader, CheatTapCounter } from '../cheat';
import { HOTBAR_SLOTS, TOUCH_HOLD_DELAY } from '../config';
import type { GameInput, UiEvent } from '../game';
import type { PlayerInput } from '../player/player';
import { type UiLayout, hitRect } from '../render/ui';

/** 押した場所の役目。ui は持ち物の画面の上（世界には何もしない） */
type Role = 'left' | 'right' | 'jump' | 'slot' | 'ui' | 'world';

interface PointerInfo {
  role: Role;
  x: number;
  y: number;
  downAt: number;
  touch: boolean;
}

export interface Aim {
  x: number;
  y: number;
  /** 掘る・置くを実行中か（押し続けている間） */
  active: boolean;
  /** 押している（スマホの長押しの待ちの間も true。剣はこれで振る） */
  down: boolean;
}

const LEFT_KEYS = ['KeyA', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyD', 'ArrowRight'];
const JUMP_KEYS = ['Space', 'KeyW', 'ArrowUp'];
const PREVENT_KEYS = new Set(['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'F3']);

export class Input implements GameInput {
  /** タッチで操作しているか（スマホのボタンを出す） */
  touchMode: boolean;
  debug = false;
  layout: UiLayout | null = null;

  private keys = new Set<string>();
  private pointers = new Map<number, PointerInfo>();
  private jumpPresses = 0;
  private slotRequest: number | null = null;
  private wheelSteps = 0;
  private mouse: { x: number; y: number; inside: boolean } = { x: 0, y: 0, inside: false };
  private touchModeListeners: (() => void)[] = [];
  private panelToggles = 0;
  private uiEvents: UiEvent[] = [];
  private useRequest: { x: number; y: number; touch: boolean } | null = null;
  /** 最後に指・マウスがあった場所（持ち上げた物を描く位置） */
  lastPointer: { x: number; y: number } | null = null;
  /** 裏コマンド（PC はキーの並び、スマホは深さの表示を続けて押す） */
  private cheatKeys = new CheatCodeReader();
  private cheatTaps = new CheatTapCounter();

  constructor(
    private canvas: HTMLCanvasElement,
    private onUserGesture: () => void,
  ) {
    this.touchMode = window.matchMedia?.('(pointer: coarse)').matches ?? false;

    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') this.mouse.inside = false;
    });
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS のピンチ拡大と、ページのスクロールを止める
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }

  onTouchModeChange(fn: () => void): void {
    this.touchModeListeners.push(fn);
  }

  /** プレイヤーの操作。ジャンプの押下はここで読み取ったら消える */
  playerInput(): PlayerInput {
    const touch = this.touchButtons();
    const jumpPressed = this.jumpPresses > 0;
    this.jumpPresses = 0;
    return {
      left: LEFT_KEYS.some((k) => this.keys.has(k)) || touch.left,
      right: RIGHT_KEYS.some((k) => this.keys.has(k)) || touch.right,
      jumpHeld: JUMP_KEYS.some((k) => this.keys.has(k)) || touch.jump,
      jumpPressed,
    };
  }

  touchButtons(): { left: boolean; right: boolean; jump: boolean } {
    const b = { left: false, right: false, jump: false };
    for (const p of this.pointers.values()) {
      if (p.role === 'left') b.left = true;
      else if (p.role === 'right') b.right = true;
      else if (p.role === 'jump') b.jump = true;
    }
    return b;
  }

  /** 狙っている場所。何も狙っていなければ null */
  aim(now: number): Aim | null {
    // 一番新しい「世界」へのタッチ
    let latest: PointerInfo | null = null;
    for (const p of this.pointers.values()) {
      if (p.role === 'world' && (!latest || p.downAt > latest.downAt)) latest = p;
    }
    if (latest) {
      const active = !latest.touch || now - latest.downAt >= TOUCH_HOLD_DELAY * 1000;
      return { x: latest.x, y: latest.y, active, down: true };
    }
    if (this.mouse.inside && !this.touchMode) return { x: this.mouse.x, y: this.mouse.y, active: false, down: false };
    return null;
  }

  consumeSlotRequest(): number | null {
    const s = this.slotRequest;
    this.slotRequest = null;
    return s;
  }

  consumeWheel(): number {
    const w = this.wheelSteps;
    this.wheelSteps = 0;
    return w;
  }

  /** 持ち物の画面を開く・閉じる操作があったか */
  consumePanelToggle(): boolean {
    const t = this.panelToggles % 2 === 1;
    this.panelToggles = 0;
    return t;
  }

  consumeUse(): { x: number; y: number; touch: boolean } | null {
    const u = this.useRequest;
    this.useRequest = null;
    return u;
  }

  consumeUiEvents(): UiEvent[] {
    const e = this.uiEvents;
    this.uiEvents = [];
    return e;
  }

  private reset(): void {
    this.keys.clear();
    this.pointers.clear();
  }

  private setTouchMode(on: boolean): void {
    if (this.touchMode === on) return;
    this.touchMode = on;
    for (const fn of this.touchModeListeners) fn();
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.onUserGesture();
    if (PREVENT_KEYS.has(e.code)) e.preventDefault();
    if (e.code === 'F3') {
      if (!e.repeat) this.debug = !this.debug;
      return;
    }
    if (!e.repeat && this.cheatKeys.feed(e.code)) this.uiEvents.push({ kind: 'cheatCode' });
    if (!e.repeat && JUMP_KEYS.includes(e.code)) this.jumpPresses++;
    if (!e.repeat && (e.code === 'KeyE' || (e.code === 'Escape' && this.layout?.panelOpen))) this.panelToggles++;
    const m = /^Digit(\d)$/.exec(e.code);
    if (m) {
      const n = Number(m[1]);
      this.slotRequest = n === 0 ? HOTBAR_SLOTS - 1 : n - 1;
    }
    this.keys.add(e.code);
    this.setTouchMode(false);
  }

  private toCanvas(e: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * this.canvas.width) / r.width,
      y: ((e.clientY - r.top) * this.canvas.height) / r.height,
    };
  }

  private hitTest(x: number, y: number, touch: boolean): { role: Role; slot?: number } {
    const l = this.layout;
    if (!l) return { role: 'world' };
    for (let i = 0; i < l.slots.length; i++) if (hitRect(l.slots[i], x, y)) return { role: 'slot', slot: i };
    if (hitRect(l.bagButton, x, y)) return { role: 'ui' };
    // チュートリアルの1行の上では掘らない（右の「とばす」だけが押せる）
    if (hitRect(l.hint, x, y)) return { role: 'ui' };
    // 深さの表示の上では掘らない（スマホの裏コマンドに使う）
    if (this.onDepthBox(x, y)) return { role: 'ui' };
    if (touch) {
      if (hitRect(l.left, x, y)) return { role: 'left' };
      if (hitRect(l.right, x, y)) return { role: 'right' };
      if (hitRect(l.jump, x, y)) return { role: 'jump' };
    }
    if (hitRect(l.panel, x, y)) return { role: 'ui' };
    return { role: 'world' };
  }

  /** 深さの表示の上か（持ち物の画面が重なっている所は除く） */
  private onDepthBox(x: number, y: number): boolean {
    const l = this.layout;
    return !!l && hitRect(l.depthBox, x, y) && !hitRect(l.panel, x, y);
  }

  /** 押した瞬間の、画面の部品への操作 */
  private pressUi(x: number, y: number): void {
    const l = this.layout;
    if (!l) return;
    if (hitRect(l.bagButton, x, y)) {
      this.panelToggles++;
      return;
    }
    if (this.onDepthBox(x, y)) {
      if (this.cheatTaps.tap(performance.now())) this.uiEvents.push({ kind: 'cheatCode' });
      return;
    }
    if (hitRect(l.hintSkip, x, y)) {
      this.uiEvents.push({ kind: 'skipTutorial' });
      return;
    }
    if (!l.panelOpen) return;
    if (hitRect(l.houseButton, x, y)) this.uiEvents.push({ kind: 'house' });
    if (hitRect(l.cheatButton, x, y)) this.uiEvents.push({ kind: 'cheatList' });
    if (hitRect(l.armorSlot, x, y)) this.uiEvents.push({ kind: 'armor' });
    for (let i = 0; i < l.bagSlots.length; i++) {
      if (hitRect(l.bagSlots[i], x, y)) this.uiEvents.push({ kind: 'slot', index: HOTBAR_SLOTS + i });
    }
    for (let i = 0; i < l.chestSlots.length; i++) if (hitRect(l.chestSlots[i], x, y)) this.uiEvents.push({ kind: 'chest', index: i });
    for (let i = 0; i < l.recipeRows.length; i++) if (hitRect(l.recipeRows[i], x, y)) this.uiEvents.push({ kind: 'recipe', row: i });
    if (hitRect(l.pagePrev, x, y)) this.uiEvents.push({ kind: 'page', dir: -1 });
    if (hitRect(l.pageNext, x, y)) this.uiEvents.push({ kind: 'page', dir: 1 });
  }

  private onPointerDown(e: PointerEvent): void {
    this.onUserGesture();
    e.preventDefault();
    const touch = e.pointerType !== 'mouse';
    if (touch) this.setTouchMode(true);
    else if (e.button === 2) {
      // 右クリック：狙ったマスを「使う」（画面の部品の上では何もしない）
      const p = this.toCanvas(e);
      if (this.hitTest(p.x, p.y, false).role === 'world') this.useRequest = { ...p, touch: false };
      return;
    } else if (e.button !== 0) return;
    else this.setTouchMode(false);

    const { x, y } = this.toCanvas(e);
    this.lastPointer = { x, y };
    const hit = this.hitTest(x, y, this.touchMode);
    if (hit.role === 'slot' && hit.slot !== undefined) {
      // 持ち物の画面を開いている間は、画面下の枠も入れ替えに使う
      if (this.layout?.panelOpen) this.uiEvents.push({ kind: 'slot', index: hit.slot });
      else this.slotRequest = hit.slot;
    }
    if (hit.role === 'ui') this.pressUi(x, y);
    if (hit.role === 'jump') this.jumpPresses++;
    this.pointers.set(e.pointerId, { role: hit.role, x, y, downAt: performance.now(), touch });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // 取れなくても動く
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const { x, y } = this.toCanvas(e);
    if (e.pointerType === 'mouse') this.mouse = { x, y, inside: true };
    if (e.pointerType === 'mouse' || this.pointers.has(e.pointerId)) this.lastPointer = { x, y };
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = x;
    p.y = y;
    // 左右のボタンは、指を滑らせて押し替えられるようにする
    if (p.role === 'left' || p.role === 'right') {
      const hit = this.hitTest(x, y, true);
      if (hit.role === 'left' || hit.role === 'right') p.role = hit.role;
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    // スマホ：世界を短くタップして離したら「使う」（長押しは掘る・置く）
    if (p && p.touch && p.role === 'world' && e.type === 'pointerup' && performance.now() - p.downAt < TOUCH_HOLD_DELAY * 1000) {
      this.useRequest = { x: p.x, y: p.y, touch: true };
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.deltaY > 0) this.wheelSteps++;
    else if (e.deltaY < 0) this.wheelSteps--;
  }
}
