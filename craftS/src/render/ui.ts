// 画面の部品：持ち物欄・深さと体力・スマホのボタン・持ち物の画面（かばんとクラフト）・開発用の表示
// 四角い枠と単色の塗りだけで作る（角丸・影・半透明・グラデーションは使わない）。
import { BAG_SLOTS, HOTBAR_SLOTS, TOUCH_BUTTON_SIZE } from '../config';
import { PAL } from '../palette';
import type { Stack } from '../player/inventory';
import { itemDef } from '../world/items';

export const FONT_FAMILY = '"Hiragino Sans", "Yu Gothic", "Meiryo", sans-serif';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface UiLayout {
  /** 画面の部品の1ドットの大きさ（画面のピクセル） */
  unit: number;
  margin: number;
  textSize: number;
  /** 画面下の10枠 */
  slots: Rect[];
  /** 持ち物の画面を開くボタン */
  bagButton: Rect;
  left: Rect | null;
  right: Rect | null;
  jump: Rect | null;
  panelOpen: boolean;
  /** 持ち物の画面の背景 */
  panel: Rect | null;
  /** 部屋が家になるかを調べるボタン */
  houseButton: Rect | null;
  /** 持ち物の画面の上の行（話している住人のひとことなど） */
  title: Rect | null;
  /** 鎧の枠（上の行の右の端） */
  armorSlot: Rect | null;
  /** かばんの30枠 */
  bagSlots: Rect[];
  /** 近くの箱の枠（箱がなければ空） */
  chestSlots: Rect[];
  /** 箱の名前を書く場所 */
  chestLabel: Rect | null;
  /** クラフトの一覧で見えている行 */
  recipeRows: Rect[];
  pagePrev: Rect | null;
  pageNext: Rect | null;
  pageLabel: Rect | null;
  /** チュートリアルの1行（持ち物欄の上）と、その右の「とばす」ボタン */
  hint: Rect | null;
  hintSkip: Rect | null;
  /** チートの一覧に切り替えるボタン（チートモードを開いているときだけ。家ボタンの右） */
  cheatButton: Rect | null;
  /** 深さと体力の表示（描いたときに決まる。スマホの裏コマンドはここを続けて押す） */
  depthBox: Rect | null;
}

export interface PanelInfo {
  open: boolean;
  recipeCount: number;
  /** 近くの箱の枠の数（箱がなければ 0） */
  chestSlots: number;
  /** チュートリアルの1行を出すか */
  hint?: boolean;
  /** チートボタンを出すか */
  cheat?: boolean;
}

const SLOT_UNITS = 20;
const GAP_UNITS = 2;
/** 指で押しやすい持ち物の枠の最小の大きさ（CSSピクセル） */
const MIN_SLOT_CSS = 34;

function textSizeFor(unit: number, dpr: number): number {
  return Math.max(Math.round(12 * dpr), unit * 7);
}

export function computeLayout(w: number, h: number, worldScale: number, dpr: number, touch: boolean, panel: PanelInfo): UiLayout {
  const margin = Math.round(8 * dpr);
  // スマホでは、指で押せる大きさになるまで画面の部品を大きくする
  const wanted = touch ? Math.max(worldScale, Math.ceil((MIN_SLOT_CSS * dpr) / SLOT_UNITS)) : worldScale;
  // 持ち物欄の右にかばんボタンを1枠分並べる
  const unitFor = (cols: number) =>
    Math.max(1, Math.min(wanted, Math.floor((w - margin * 2) / ((cols + 1) * SLOT_UNITS + cols * GAP_UNITS))));
  // 1列に並べると小さすぎるとき（縦向きのスマホなど）は2段にする
  let cols = HOTBAR_SLOTS;
  let unit = unitFor(cols);
  if (touch && (SLOT_UNITS * unit) / dpr < MIN_SLOT_CSS) {
    cols = Math.ceil(HOTBAR_SLOTS / 2);
    unit = unitFor(cols);
  }
  const rows = Math.ceil(HOTBAR_SLOTS / cols);
  const slot = SLOT_UNITS * unit;
  const gap = GAP_UNITS * unit;
  const barW = (cols + 1) * slot + cols * gap;
  const barH = rows * slot + (rows - 1) * gap;
  let barX = Math.round((w - barW) / 2);
  const barY = h - margin - barH;

  let left: Rect | null = null;
  let right: Rect | null = null;
  let jump: Rect | null = null;
  let controlsTop = barY;
  if (touch) {
    const btn = Math.round(TOUCH_BUTTON_SIZE * dpr);
    const bgap = Math.round(10 * dpr);
    const leftEnd = margin + btn * 2 + bgap;
    const jumpX = w - margin - btn;
    const oneRow = leftEnd + bgap + barW + bgap <= jumpX;
    let by: number;
    if (oneRow) {
      // 横向き：ボタンと持ち物欄を一番下に並べる
      by = h - margin - btn;
      barX = Math.max(leftEnd + bgap, Math.min(barX, jumpX - bgap - barW));
    } else {
      // 縦向き：持ち物欄の上にボタンを並べる
      by = barY - bgap - btn;
    }
    left = { x: margin, y: by, w: btn, h: btn };
    right = { x: margin + btn + bgap, y: by, w: btn, h: btn };
    jump = { x: jumpX, y: by, w: btn, h: btn };
    controlsTop = Math.min(barY, by);
  }

  const slots: Rect[] = [];
  for (let i = 0; i < HOTBAR_SLOTS; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    slots.push({ x: barX + c * (slot + gap), y: barY + r * (slot + gap), w: slot, h: slot });
  }
  const bagButton = { x: barX + cols * (slot + gap), y: barY, w: slot, h: slot };
  const textSize = textSizeFor(unit, dpr);

  const layout: UiLayout = {
    unit,
    margin,
    textSize,
    slots,
    bagButton,
    left,
    right,
    jump,
    panelOpen: panel.open,
    panel: null,
    houseButton: null,
    title: null,
    armorSlot: null,
    bagSlots: [],
    chestSlots: [],
    chestLabel: null,
    recipeRows: [],
    pagePrev: null,
    pageNext: null,
    pageLabel: null,
    hint: null,
    hintSkip: null,
    cheatButton: null,
    depthBox: null,
  };
  if (panel.hint) {
    // チュートリアルの1行：持ち物欄（スマホではボタン）の上に、持ち物欄と同じ幅か画面の幅いっぱいで置く
    const hw = Math.min(w - margin * 2, Math.max(barW, textSize * 30));
    // 狭い画面（縦向きのスマホなど）では2行分の高さにする
    const hh = Math.round(textSize * (hw < textSize * 26 ? 3.4 : 2.2));
    const hint = { x: Math.round((w - hw) / 2), y: controlsTop - gap * 2 - hh, w: hw, h: hh };
    const skipW = Math.round(textSize * 4);
    layout.hint = hint;
    layout.hintSkip = { x: hint.x + hint.w - skipW, y: hint.y, w: skipW, h: hint.h };
    controlsTop = hint.y;
  }
  if (panel.open) layoutPanel(layout, { x: margin, y: margin, w: w - margin * 2, h: controlsTop - gap * 2 - margin }, cols, slot, gap, panel.recipeCount, panel.chestSlots, panel.cheat ?? false);
  return layout;
}

/** 持ち物の画面：かばんの枠とクラフトの一覧を、横に並べるか（広いとき）縦に積む */
function layoutPanel(l: UiLayout, region: Rect, cols: number, slot: number, gap: number, recipeCount: number, chestCount: number, cheat: boolean): void {
  const u = l.unit;
  const pad = 4 * u;
  const bagRows = Math.ceil(BAG_SLOTS / cols);
  const bagW = cols * slot + (cols - 1) * gap;
  const gridH = bagRows * slot + (bagRows - 1) * gap;
  // 箱があれば、かばんの下に名前と箱の枠を並べる
  const chestRows = Math.ceil(chestCount / cols);
  const labelH = chestCount > 0 ? Math.round(l.textSize * 1.6) : 0;
  const chestH = chestCount > 0 ? gap * 2 + labelH + chestRows * slot + (chestRows - 1) * gap : 0;
  // 一番上の行：家ボタンと、話している住人のひとこと
  const headerH = slot + gap * 2;
  const bagH = headerH + gridH + chestH;
  // 一覧の1行に要る幅（絵・名前6文字・材料2つ分）の見積もり
  const listW = slot + l.textSize * 6.5 + 2 * (16 * u + l.textSize * 1.8 + 4 * u) + 8 * u;
  const rowStep = slot + gap;
  const side = bagW + gap * 3 + listW + pad * 2 <= region.w;

  let panelW: number;
  let listX: number;
  let listY: number;
  let listMaxH: number;
  let finalListW: number;
  let bagX: number;
  let bagY: number;
  let panelH: number;
  const wantRows = Math.max(1, recipeCount);
  if (side) {
    finalListW = Math.min(Math.round(listW), region.w - bagW - gap * 3 - pad * 2);
    panelW = pad * 2 + bagW + gap * 3 + finalListW;
    listMaxH = region.h - pad * 2;
    const listH = Math.min(listMaxH, wantRows * rowStep - gap);
    panelH = pad * 2 + Math.max(bagH, listH);
    const px = Math.round(region.x + (region.w - panelW) / 2);
    const py = region.y + region.h - panelH;
    bagX = px + pad;
    bagY = py + pad;
    listX = bagX + bagW + gap * 3;
    listY = py + pad;
    l.panel = { x: px, y: py, w: panelW, h: panelH };
  } else {
    finalListW = Math.min(region.w - pad * 2, Math.max(bagW, Math.round(listW)));
    panelW = pad * 2 + Math.max(bagW, finalListW);
    listMaxH = region.h - pad * 2 - bagH - gap * 3;
    const listH = Math.max(slot, Math.min(listMaxH, wantRows * rowStep - gap));
    panelH = pad * 2 + bagH + gap * 3 + listH;
    const px = Math.round(region.x + (region.w - panelW) / 2);
    const py = Math.max(region.y, region.y + region.h - panelH);
    bagX = px + Math.round((panelW - bagW) / 2);
    bagY = py + pad;
    listX = px + Math.round((panelW - finalListW) / 2);
    listY = bagY + bagH + gap * 3;
    l.panel = { x: px, y: py, w: panelW, h: panelH };
  }

  l.houseButton = { x: bagX, y: bagY, w: slot, h: slot };
  l.armorSlot = { x: bagX + bagW - slot, y: bagY, w: slot, h: slot };
  // チートボタンは家ボタンの右に並べ、上の行の文はその右から始める
  const titleX = cheat ? bagX + slot * 2 + gap * 3 : bagX + slot + gap * 2;
  if (cheat) l.cheatButton = { x: bagX + slot + gap, y: bagY, w: slot, h: slot };
  l.title = { x: titleX, y: bagY, w: bagX + bagW - slot - gap * 2 - titleX, h: slot };
  const gridY = bagY + headerH;
  for (let i = 0; i < BAG_SLOTS; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    l.bagSlots.push({ x: bagX + c * (slot + gap), y: gridY + r * (slot + gap), w: slot, h: slot });
  }
  if (chestCount > 0) {
    const labelY = gridY + gridH + gap * 2;
    l.chestLabel = { x: bagX, y: labelY, w: bagW, h: labelH };
    const chestY = labelY + labelH;
    for (let i = 0; i < chestCount; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      l.chestSlots.push({ x: bagX + c * (slot + gap), y: chestY + r * (slot + gap), w: slot, h: slot });
    }
  }

  // 入りきらなければ最後の1行をページ送りにする
  let visible = Math.max(1, Math.floor((listMaxH + gap) / rowStep));
  const paging = recipeCount > visible;
  if (paging) visible = Math.max(1, visible - 1);
  const shown = Math.min(visible, Math.max(1, recipeCount));
  for (let i = 0; i < (paging ? visible : shown); i++) l.recipeRows.push({ x: listX, y: listY + i * rowStep, w: finalListW, h: slot });
  if (paging) {
    const y = listY + visible * rowStep;
    l.pagePrev = { x: listX, y, w: slot, h: slot };
    l.pageNext = { x: listX + finalListW - slot, y, w: slot, h: slot };
    l.pageLabel = { x: listX + slot, y, w: finalListW - slot * 2, h: slot };
    if (l.panel && side) {
      const bottom = y + slot + pad;
      if (bottom > l.panel.y + l.panel.h) l.panel.h = bottom - l.panel.y;
    }
  }
}

export function hitRect(r: Rect | null, x: number, y: number): boolean {
  return !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/** 四角い枠（内側に t の太さ） */
export function frameRect(ctx: CanvasRenderingContext2D, r: Rect, t: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(r.x, r.y, r.w, t);
  ctx.fillRect(r.x, r.y + r.h - t, r.w, t);
  ctx.fillRect(r.x, r.y + t, t, r.h - t * 2);
  ctx.fillRect(r.x + r.w - t, r.y + t, t, r.h - t * 2);
}

function inset(r: Rect, d: number): Rect {
  return { x: r.x + d, y: r.y + d, w: r.w - d * 2, h: r.h - d * 2 };
}

export interface IconSource {
  image: CanvasImageSource;
  sx: number;
  sy: number;
}

export interface RecipeView {
  result: number;
  name: string;
  craftable: boolean;
  /** 名前を黄色で出す（チートの入れている機能） */
  highlight?: boolean;
  ingredients: { item: number; need: number; have: number }[];
}

export interface UiState {
  /** 40枠（0〜9 が画面下、10〜39 がかばん） */
  slots: readonly (Stack | null)[];
  selected: number;
  held: Stack | null;
  /** 持ち上げている物を描く位置（指やマウスの位置） */
  pointer: { x: number; y: number } | null;
  depthText: string;
  health: number;
  maxHealth: number;
  buttons: { left: boolean; right: boolean; jump: boolean };
  debugLines: string[] | null;
  recipes: RecipeView[];
  recipePage: number;
  /** 近くの箱（名前と中身） */
  chest: { name: string; slots: readonly (Stack | null)[] } | null;
  /** 持ち物の画面の上の行に出す文（話している住人のひとことなど） */
  title: string | null;
  /** 一覧の行を押しても何も起きない（鍛冶屋が教えたレシピ） */
  listReadOnly: boolean;
  /** 画面の上に出す短い知らせ */
  message: string | null;
  /** 一覧が空のときに出す文 */
  emptyText: string;
  /** 着ている鎧 */
  armor: number | null;
  /** チュートリアルの1行 */
  hint: string | null;
  /** 一覧にチートを出しているか（チートボタンを明るくする） */
  cheatListOpen: boolean;
  /** 戦っているボス（名前と体力）。戦っていなければ null */
  boss: { name: string; health: number; maxHealth: number } | null;
  icon: (item: number) => IconSource | null;
  bagIcon: IconSource;
}

function drawStackCount(ctx: CanvasRenderingContext2D, count: number, right: number, bottom: number, size: number): void {
  ctx.font = `bold ${size}px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = Math.max(2, Math.round(size / 4));
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = PAL.outline;
  ctx.strokeText(String(count), right, bottom);
  ctx.fillStyle = PAL.white;
  ctx.fillText(String(count), right, bottom);
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: IconSource | null, x: number, y: number, u: number): void {
  if (icon) ctx.drawImage(icon.image, icon.sx, icon.sy, 16, 16, x, y, 16 * u, 16 * u);
}

function drawSlot(ctx: CanvasRenderingContext2D, r: Rect, stack: Stack | null, selected: boolean, s: UiState, u: number, dpr: number): void {
  ctx.fillStyle = PAL.shadow;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  frameRect(ctx, r, u, PAL.outline);
  frameRect(ctx, inset(r, u), u, selected ? PAL.yellow : PAL.gray);
  if (selected) frameRect(ctx, inset(r, u * 2), u, PAL.yellow);
  if (!stack) return;
  drawIcon(ctx, s.icon(stack.item), r.x + u * 2, r.y + u * 2, u);
  const def = itemDef(stack.item);
  if (def && def.maxStack > 1) drawStackCount(ctx, stack.count, r.x + r.w - u * 2, r.y + r.h - u * 2, Math.max(Math.round(10 * dpr), u * 6));
}

export function drawUi(ctx: CanvasRenderingContext2D, l: UiLayout, s: UiState, dpr: number): void {
  const u = l.unit;

  // 持ち物欄とかばんボタン
  l.slots.forEach((r, i) => drawSlot(ctx, r, s.slots[i], i === s.selected, s, u, dpr));
  const b = l.bagButton;
  ctx.fillStyle = l.panelOpen ? PAL.yellow : PAL.shadow;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  frameRect(ctx, b, u, PAL.outline);
  frameRect(ctx, inset(b, u), u, l.panelOpen ? PAL.white : PAL.gray);
  drawIcon(ctx, s.bagIcon, b.x + u * 2, b.y + u * 2, u);

  // 深さ（と開発用の表示）
  const textSize = l.textSize;
  const lines = [s.depthText, ...(s.debugLines ?? [])];
  ctx.font = `${textSize}px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const pad = Math.round(textSize * 0.4);
  const lineH = Math.round(textSize * 1.3);
  let boxW = 0;
  for (const line of lines) boxW = Math.max(boxW, Math.ceil(ctx.measureText(line).width));
  const healthW = Math.max(boxW, textSize * 5);
  const box: Rect = { x: l.margin, y: l.margin, w: healthW + pad * 2, h: lineH * lines.length + pad * 3 - (lineH - textSize) + Math.round(textSize * 0.6) };
  l.depthBox = box;
  ctx.fillStyle = PAL.shadow;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  frameRect(ctx, box, Math.max(1, Math.round(dpr)), PAL.outline);
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? PAL.white : PAL.yellow;
    ctx.fillText(line, box.x + pad, box.y + pad + i * lineH);
  });
  // 体力バー
  const hb: Rect = { x: box.x + pad, y: box.y + box.h - pad - Math.round(textSize * 0.6), w: healthW, h: Math.round(textSize * 0.6) };
  const t = Math.max(1, Math.round(dpr));
  ctx.fillStyle = PAL.outline;
  ctx.fillRect(hb.x, hb.y, hb.w, hb.h);
  ctx.fillStyle = PAL.red;
  ctx.fillRect(hb.x + t, hb.y + t, Math.round(((hb.w - t * 2) * s.health) / s.maxHealth), hb.h - t * 2);

  // スマホのボタン
  drawButton(ctx, l.left, s.buttons.left, 'left', dpr);
  drawButton(ctx, l.right, s.buttons.right, 'right', dpr);
  drawButton(ctx, l.jump, s.buttons.jump, 'up', dpr);

  if (l.panelOpen) drawPanel(ctx, l, s, dpr);

  // ボスの名前と体力バー（画面の上の真ん中）
  const centerX = Math.round((l.slots[0].x + l.bagButton.x + l.bagButton.w) / 2);
  let topY = l.margin;
  if (s.boss) {
    const bw = Math.min(Math.round(textSize * 16), Math.round((l.bagButton.x + l.bagButton.w - l.slots[0].x) * 0.8));
    const bossBox: Rect = { x: centerX - Math.round(bw / 2) - pad, y: l.margin, w: bw + pad * 2, h: lineH + pad * 3 + Math.round(textSize * 0.7) };
    if (bossBox.x < box.x + box.w + pad) bossBox.y = box.y + box.h + pad;
    ctx.fillStyle = PAL.shadow;
    ctx.fillRect(bossBox.x, bossBox.y, bossBox.w, bossBox.h);
    frameRect(ctx, bossBox, t, PAL.outline);
    ctx.font = `bold ${textSize}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = PAL.ancient;
    ctx.fillText(s.boss.name, centerX, bossBox.y + pad);
    const bar: Rect = { x: bossBox.x + pad, y: bossBox.y + pad * 2 + lineH, w: bw, h: Math.round(textSize * 0.7) };
    ctx.fillStyle = PAL.outline;
    ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
    ctx.fillStyle = PAL.red;
    ctx.fillRect(bar.x + t, bar.y + t, Math.max(0, Math.round(((bar.w - t * 2) * s.boss.health) / s.boss.maxHealth)), bar.h - t * 2);
    topY = bossBox.y + bossBox.h + pad;
  }

  // 短い知らせ（画面の上の真ん中。持ち物の画面を開いているときは、その上の行に出す）
  if (s.message && !l.panelOpen) {
    ctx.font = `${textSize}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const mw = Math.ceil(ctx.measureText(s.message).width) + pad * 4;
    const mh = Math.round(textSize * 2);
    const mr: Rect = { x: Math.round(centerX - mw / 2), y: topY, w: mw, h: mh };
    // 深さの表示と重なるときは、その下に出す
    if (mr.x < box.x + box.w + pad) mr.y = Math.max(topY, box.y + box.h + pad);
    ctx.fillStyle = PAL.shadow;
    ctx.fillRect(mr.x, mr.y, mr.w, mr.h);
    frameRect(ctx, mr, t, PAL.yellow);
    ctx.fillStyle = PAL.white;
    ctx.fillText(s.message, mr.x + mr.w / 2, mr.y + mr.h / 2);
  }

  // チュートリアルの1行（文が長ければ字を小さくして収める）と「とばす」ボタン
  if (s.hint && l.hint && l.hintSkip) {
    const r = l.hint;
    const k = l.hintSkip;
    ctx.fillStyle = PAL.shadow;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    frameRect(ctx, r, t, PAL.yellow);
    ctx.fillStyle = PAL.outline;
    ctx.fillRect(k.x, k.y + t, t, k.h - t * 2);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.white;
    const room = k.x - r.x - pad * 3;
    ctx.font = `${textSize}px ${FONT_FAMILY}`;
    const twoLines = r.h >= textSize * 3;
    // 入りきらないとき：高さがあれば「、」か「（」の所で2行に分け、それでも入らなければ字を小さくする
    const lines = ctx.measureText(s.hint).width > room && twoLines ? splitHint(s.hint) : [s.hint];
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (widest > room) ctx.font = `${Math.max(Math.round(textSize * 0.6), Math.floor((textSize * room) / widest))}px ${FONT_FAMILY}`;
    const lh = Math.round(textSize * 1.3);
    lines.forEach((line, i) => ctx.fillText(line, r.x + pad * 2, Math.round(r.y + r.h / 2 + (i - (lines.length - 1) / 2) * lh)));
    ctx.font = `${Math.round(textSize * 0.85)}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = PAL.gray;
    ctx.fillText('とばす', k.x + k.w / 2, k.y + k.h / 2);
  }

  // 持ち上げている物は指・マウスの位置に描く
  if (s.held && s.pointer) {
    const x = Math.round(s.pointer.x - 8 * u);
    const y = Math.round(s.pointer.y - 8 * u);
    drawIcon(ctx, s.icon(s.held.item), x, y, u);
    if ((itemDef(s.held.item)?.maxStack ?? 1) > 1) drawStackCount(ctx, s.held.count, x + 16 * u, y + 16 * u, Math.max(Math.round(10 * dpr), u * 6));
  }
}

/** チュートリアルの文を、真ん中に近い「、」か「（」の所で2行に分ける */
function splitHint(text: string): string[] {
  let best = -1;
  for (let i = 1; i < text.length - 1; i++) {
    const at = text[i] === '、' ? i + 1 : text[i] === '（' ? i : -1;
    if (at > 0 && (best < 0 || Math.abs(at - text.length / 2) < Math.abs(best - text.length / 2))) best = at;
  }
  if (best < 0) best = Math.ceil(text.length / 2);
  return [text.slice(0, best), text.slice(best)];
}

function drawPanel(ctx: CanvasRenderingContext2D, l: UiLayout, s: UiState, dpr: number): void {
  const u = l.unit;
  if (l.panel) {
    ctx.fillStyle = PAL.shadow;
    ctx.fillRect(l.panel.x, l.panel.y, l.panel.w, l.panel.h);
    frameRect(ctx, l.panel, u, PAL.outline);
    frameRect(ctx, inset(l.panel, u), u, PAL.gray);
  }
  // 家ボタン（家の形のドット絵）と、上の行の文
  if (l.houseButton) {
    const hb = l.houseButton;
    ctx.fillStyle = PAL.stoneDark;
    ctx.fillRect(hb.x, hb.y, hb.w, hb.h);
    frameRect(ctx, hb, u, PAL.gray);
    drawPixelIcon(ctx, HOUSE_ICON, hb.x + Math.floor(hb.w / 2), hb.y + Math.floor(hb.h / 2), Math.max(1, Math.floor(hb.w / 16)), PAL.white, PAL.outline);
  }
  // チートボタン（星の印。一覧にチートを出している間は黄色）
  if (l.cheatButton) {
    const cb = l.cheatButton;
    ctx.fillStyle = s.cheatListOpen ? PAL.yellow : PAL.stoneDark;
    ctx.fillRect(cb.x, cb.y, cb.w, cb.h);
    frameRect(ctx, cb, u, s.cheatListOpen ? PAL.white : PAL.gray);
    drawPixelIcon(ctx, STAR_ICON, cb.x + Math.floor(cb.w / 2), cb.y + Math.floor(cb.h / 2), Math.max(1, Math.floor(cb.w / 16)), s.cheatListOpen ? PAL.outline : PAL.yellow, s.cheatListOpen ? null : PAL.outline);
  }
  if (l.title) {
    ctx.font = `${l.textSize}px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const text = s.message ?? s.title;
    ctx.fillStyle = s.message ? PAL.white : s.title ? PAL.yellow : PAL.gray;
    ctx.fillText(text ?? '家', l.title.x, l.title.y + l.title.h / 2, l.title.w);
  }
  // 鎧の枠（空なら鎧の形の印）
  if (l.armorSlot) {
    const ar = l.armorSlot;
    drawSlot(ctx, ar, s.armor !== null ? { item: s.armor, count: 1 } : null, false, s, u, dpr);
    if (s.armor === null) drawPixelIcon(ctx, ARMOR_ICON, ar.x + Math.floor(ar.w / 2), ar.y + Math.floor(ar.h / 2), Math.max(1, Math.floor(ar.w / 16)), PAL.gray, null);
  }
  l.bagSlots.forEach((r, i) => drawSlot(ctx, r, s.slots[HOTBAR_SLOTS + i], false, s, u, dpr));
  if (s.chest && l.chestLabel) {
    const lb = l.chestLabel;
    ctx.font = `${l.textSize}px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAL.yellow;
    ctx.fillText(s.chest.name, lb.x, lb.y + lb.h / 2);
    l.chestSlots.forEach((r, i) => drawSlot(ctx, r, s.chest!.slots[i] ?? null, false, s, u, dpr));
  }

  // クラフトの一覧
  const ts = l.textSize;
  const countSize = Math.max(Math.round(10 * dpr), u * 6);
  const start = s.recipePage * l.recipeRows.length;
  if (s.recipes.length === 0 && l.recipeRows[0]) {
    const r = l.recipeRows[0];
    ctx.font = `${ts}px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAL.gray;
    ctx.fillText(s.emptyText, r.x + u * 4, r.y + r.h / 2);
  }
  l.recipeRows.forEach((r, i) => {
    const rec = s.recipes[start + i];
    if (!rec) return;
    // 見るだけの一覧は、押せる行と見分けられるよう枠を付けない
    ctx.fillStyle = rec.craftable && !s.listReadOnly ? PAL.stoneDark : PAL.outline;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    if (!s.listReadOnly) frameRect(ctx, r, u, rec.craftable ? PAL.gray : PAL.shadow);
    drawIcon(ctx, s.icon(rec.result), r.x + u * 2, r.y + u * 2, u);
    ctx.font = `${ts}px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rec.highlight ? PAL.yellow : rec.craftable ? PAL.white : PAL.gray;
    ctx.fillText(rec.name, r.x + u * 20, r.y + r.h / 2);
    // 材料は右から詰めて並べる
    let x = r.x + r.w - u * 3;
    for (let k = rec.ingredients.length - 1; k >= 0; k--) {
      const g = rec.ingredients[k];
      ctx.font = `bold ${countSize}px ${FONT_FAMILY}`;
      const text = String(g.need);
      const tw = Math.ceil(ctx.measureText(text).width);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = g.have >= g.need ? PAL.white : PAL.red;
      ctx.fillText(text, x, r.y + r.h / 2);
      x -= tw + u;
      drawIcon(ctx, s.icon(g.item), x - 16 * u, r.y + u * 2, u);
      x -= 16 * u + u * 3;
    }
  });

  // ページ送り
  if (l.pagePrev && l.pageNext && l.pageLabel) {
    const pages = Math.max(1, Math.ceil(s.recipes.length / Math.max(1, l.recipeRows.length)));
    for (const [r, dir] of [
      [l.pagePrev, 'left'],
      [l.pageNext, 'right'],
    ] as const) {
      ctx.fillStyle = PAL.stoneDark;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      frameRect(ctx, r, u, PAL.gray);
      drawPixelIcon(ctx, ARROWS[dir], r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2), Math.max(1, Math.floor(r.w / 14)), PAL.white, null);
    }
    ctx.font = `${ts}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAL.white;
    ctx.fillText(`${s.recipePage + 1} / ${pages}`, l.pageLabel.x + l.pageLabel.w / 2, l.pageLabel.y + l.pageLabel.h / 2);
  }
}

type ArrowDir = 'left' | 'right' | 'up';

function drawButton(ctx: CanvasRenderingContext2D, r: Rect | null, pressed: boolean, dir: ArrowDir, dpr: number): void {
  if (!r) return;
  const t = Math.max(1, Math.round(dpr));
  // 明るい背景でも暗い背景でも見えるように、暗い枠で白い枠をはさむ
  frameRect(ctx, r, t, PAL.outline);
  frameRect(ctx, inset(r, t), t * 2, PAL.white);
  frameRect(ctx, inset(r, t * 3), t, PAL.outline);
  if (pressed) {
    ctx.fillStyle = PAL.white;
    ctx.fillRect(r.x + t * 4, r.y + t * 4, r.w - t * 8, r.h - t * 8);
  }
  const p = Math.max(1, Math.floor(r.w / 18));
  drawPixelIcon(ctx, ARROWS[dir], r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2), p, pressed ? PAL.outline : PAL.white, pressed ? null : PAL.outline);
}

/** 鎧の枠が空のときの印 */
const ARMOR_ICON = ['##.....##', '###...###', '#########', '.#######.', '.#######.', '.#######.', '.#######.', '.#######.', '..#####..'];

/** チートボタンの印 */
const STAR_ICON = ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.'];

/** 家ボタンの印 */
const HOUSE_ICON = ['....#....', '...###...', '..#####..', '.#######.', '#########', '.##...##.', '.##.#.##.', '.##.#.##.', '.#######.'];

/** 右向きの矢印のドット絵。左と上はこれを裏返し・回転して作る */
const ARROW_RIGHT = ['#......', '###....', '#####..', '#######', '#####..', '###....', '#......'];
const ARROWS: Record<ArrowDir, string[]> = {
  right: ARROW_RIGHT,
  left: ARROW_RIGHT.map((row) => [...row].reverse().join('')),
  up: ARROW_RIGHT[0].split('').map((_, i) => ARROW_RIGHT.map((row) => row[row.length - 1 - i]).join('')),
};

/** 文字で書いたドット絵を、中心 (cx, cy)・1ドット p ピクセルで描く。edge を渡すと周りに縁を付ける */
function drawPixelIcon(ctx: CanvasRenderingContext2D, rows: string[], cx: number, cy: number, p: number, fill: string, edge: string | null): void {
  const h = rows.length;
  const w = rows[0].length;
  const x0 = cx - Math.floor((w * p) / 2);
  const y0 = cy - Math.floor((h * p) / 2);
  const on = (x: number, y: number) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] === '#';
  if (edge) {
    ctx.fillStyle = edge;
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        if (on(x, y)) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = on(x + dx, y + dy);
        if (near) ctx.fillRect(x0 + x * p, y0 + y * p, p, p);
      }
    }
  }
  ctx.fillStyle = fill;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) ctx.fillRect(x0 + x * p, y0 + y * p, p, p);
}
