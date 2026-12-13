// ゲームの状態と1回分の更新（歩く・掘る・置く・使う・作る・体力・住人・畑）
import { playClank, playDefeat, playDig, playHit, playHurt, playLand, playPickup, playPlace, playShot, playStrike, playSwing, playThud } from './audio/sfx';
import {
  BOSS_ACTIVE_DIST,
  BOSS_CORE_DROP,
  CHEAT_DIG_STRENGTH,
  CHEAT_FLY_SPEED,
  EAT_INTERVAL,
  ENEMY_DESPAWN_DIST,
  ENEMY_FLASH_TIME,
  ENEMY_KNOCKBACK,
  ENEMY_MAX_NEARBY,
  ENEMY_SPAWN_INTERVAL,
  ENEMY_SPAWN_MAX_DIST,
  ENEMY_SPAWN_MAX_LIGHT,
  ENEMY_SPAWN_MIN_DEPTH,
  ENEMY_SPAWN_MIN_DIST,
  ENEMY_SPAWN_TRIES,
  PLAYER_INVULN,
  PLAYER_KNOCKBACK,
  SWORD_RANGE_H,
  SWORD_RANGE_W,
  SWORD_SHOW_TIME,
  FALL_DAMAGE_PER_TILE,
  FALL_SAFE_DISTANCE,
  GROWTH_INTERVAL,
  HIT_SOUND_INTERVAL,
  HURT_FLASH_TIME,
  LAND_SOUND_MIN_SPEED,
  LAVA_DAMAGE,
  LAVA_DAMAGE_INTERVAL,
  MAX_HEALTH,
  MESSAGE_TIME,
  PLACE_INTERVAL,
  REACH,
  REGEN_DELAY,
  REGEN_PER_SECOND,
  RESIDENT_CHECK_INTERVAL,
  SPAWN_COLUMN,
  TREE_MAX_HEIGHT,
  TREE_MIN_HEIGHT,
  WORLD_WIDTH,
} from './config';
import { boxHitsSolid } from './physics/collision';
import { Inventory, type Slots, placeBack } from './player/inventory';
import { Player, type PlayerInput } from './player/player';
import { PAL } from './palette';
import { Particles } from './render/particles';
import type { SaveState } from './save/save';
import { blockDef } from './world/blocks';
import { DropBag } from './world/dropBag';
import { BOSS_DAMAGE, Boss, EnemyBody, type Hittable, Shot, enemyForLayer, layerAt } from './world/enemies';
import { furnitureDef } from './world/furniture';
import { findSpawn, treeShape } from './world/generate';
import { HOUSE_MESSAGES, type Room, checkRoom, findHouses } from './world/house';
import { Block, Item, Resident, Wall } from './world/ids';
import { Tutorial, type TutorialContext } from './tutorial';
import { type CheatAction, type CheatRow, type CheatToggle, Cheats, cheatRows } from './cheat';
import { isTool, itemDef } from './world/items';
import { mulberry32, randInt } from './world/noise';
import { type Recipe, availableRecipes, recipesTaughtBy } from './world/recipes';
import { MERCHANT_BUY, MERCHANT_SELL, RESIDENTS, ResidentBody, residentDef } from './world/residents';
import { inRect } from './world/ruins';
import { wallDef } from './world/walls';
import { type World, createWorld, normalizeSlots, worldFromData } from './world/world';

export interface AimState {
  /** 狙っているマス */
  tx: number;
  ty: number;
  /** 枠を出す範囲（マス） */
  x: number;
  y: number;
  w: number;
  h: number;
  inRange: boolean;
  /** false なら赤い枠（届かない・つるはしが弱い） */
  ok: boolean;
}

export interface MiningState {
  tx: number;
  ty: number;
  /** 掘った時間（道具の速さを掛けたもの） */
  progress: number;
  /** 掘り終わるまでの時間（速さ1のとき） */
  hardness: number;
  /** 背景の壁を壊しているか */
  wall: boolean;
  hitTimer: number;
}

export type UiEvent =
  | { kind: 'slot'; index: number }
  | { kind: 'chest'; index: number }
  | { kind: 'recipe'; row: number }
  | { kind: 'page'; dir: 1 | -1 }
  | { kind: 'house' }
  | { kind: 'armor' }
  | { kind: 'skipTutorial' }
  /** 裏コマンドがそろった（チートモードを開く・閉じる） */
  | { kind: 'cheatCode' }
  /** 持ち物の画面のチートボタン（一覧をチートに切り替える） */
  | { kind: 'cheatList' };

/** ゲームが使う入力（input/input.ts の Input が満たす。テストでは作り物を渡せる） */
export interface GameInput {
  playerInput(): PlayerInput;
  /** down は押しているか（剣はこれで振る。ない場合は active と同じ） */
  aim(now: number): { x: number; y: number; active: boolean; down?: boolean } | null;
  consumeSlotRequest(): number | null;
  consumeWheel(): number;
  consumePanelToggle(): boolean;
  consumeUiEvents(): UiEvent[];
  /** 「使う」操作（PC は右クリック、スマホは短いタップ）があった画面の位置 */
  consumeUse(): { x: number; y: number; touch?: boolean } | null;
}

/** 画面の座標をマスに直す方法と、クラフトの一覧に一度に出せる行数（描画側が持っている） */
export interface GameView {
  screenToTile(x: number, y: number): { tx: number; ty: number };
  readonly recipeRows: number;
}

/** 一覧に出している物：クラフト・商人との売り買い・鍛冶屋が教えたレシピ（見るだけ） */
export type ListMode = 'craft' | 'trade' | 'teach' | 'cheat';

const noMining = (): MiningState => ({ tx: -1, ty: -1, progress: 0, hardness: 0, wall: false, hitTimer: 0 });

export class Game {
  readonly particles = new Particles();
  aim: AimState | null = null;
  mining: MiningState = noMining();
  health = MAX_HEALTH;
  /** 傷を受けたあと点滅している残り時間 */
  hurtFlash = 0;
  bags: DropBag[] = [];
  /** 持ち物の画面を開いているか */
  panelOpen = false;
  recipePage = 0;
  /** 一覧に出している物（ふつうは今使える台で作れるレシピ） */
  recipes: Recipe[] = [];
  listMode: ListMode = 'craft';
  /** 次の描画でカメラを一気に動かす（復活したとき） */
  cameraSnap = false;
  /** 持ち物の画面といっしょに出している箱（届く範囲で一番近い箱） */
  openChest: ReturnType<World['nearestChest']> = null;
  /** 話している住人 */
  talking: ResidentBody | null = null;
  residents: ResidentBody[] = [];
  /** 復活する場所（ベッドの左上）。null は開始位置 */
  spawnPoint: { x: number; y: number } | null = null;
  /** 画面の上に出す短い知らせ */
  message: { text: string; time: number } | null = null;
  /** 近くにいる敵と、飛んでいる弾 */
  enemies: EnemyBody[] = [];
  shots: Shot[] = [];
  /** 古代の番人（遺跡の広間の近くにいるときだけいる） */
  boss: Boss | null = null;
  bossDefeated = false;
  /** チュートリアル（とばした・終えた・古いセーブなら null） */
  tutorial: Tutorial | null = null;
  /** チュートリアルが最後に見た様子（画面に出す文を作るのに使う） */
  private tutorialSeen: TutorialContext | null = null;
  /** チートモード（裏コマンドで開く。閉じていれば null） */
  cheats: Cheats | null = null;
  /** 持ち物の画面の一覧にチートを出しているか */
  cheatListOpen = false;
  /** チートの一覧の行 */
  readonly cheatRows: readonly CheatRow[] = cheatRows();
  /** 振っている剣（絵を出している間と、当たりを調べる間） */
  swing: { time: number; facing: 1 | -1; item: number; damage: number; hit: Set<Hittable> } | null = null;
  private swingCooldown = 0;
  /** 敵から傷を受けたあと、傷を受けない残り時間 */
  invuln = 0;
  private spawnTimer = ENEMY_SPAWN_INTERVAL;
  private placeCooldown = 0;
  private eatCooldown = 0;
  private lavaTimer = 0;
  private blockedTimer = 0;
  private sinceHurt = Infinity;
  private regen = 0;
  private residentTimer = 0;
  private growTimer = 0;
  /** 住人の動き・作物の育ち・掘ったときの当たりなどに使う乱数 */
  readonly rand: () => number;

  constructor(
    readonly world: World,
    readonly player: Player,
    readonly inventory: Inventory,
  ) {
    this.rand = mulberry32(world.seed ^ 0x4a11e5);
    this.updateRecipes();
  }

  static newWorld(seed: number): Game {
    const world = createWorld(seed);
    const spawn = findSpawn(world.fg, SPAWN_COLUMN);
    const inventory = new Inventory();
    inventory.add(Item.WoodPickaxe, 1);
    const game = new Game(world, new Player(spawn.x, spawn.y), inventory);
    game.tutorial = new Tutorial();
    return game;
  }

  static fromSave(s: SaveState): Game {
    const world = worldFromData(s.seed, s.fg, s.bg);
    const inventory = new Inventory();
    s.inventory.forEach((st, i) => {
      if (i < inventory.slots.length) inventory.slots[i] = st && itemDef(st.item) ? { item: st.item, count: st.count } : null;
    });
    inventory.select(s.selected);
    const game = new Game(world, new Player(s.player.x, s.player.y, s.player.facing), inventory);
    game.health = Math.max(1, Math.min(MAX_HEALTH, s.health));
    game.bags = s.bags.map((b) => new DropBag(b.x, b.y, b.items.map((it) => ({ ...it }))));
    for (const c of s.chests) {
      const chest = world.chestAt(c.x, c.y);
      if (chest) chest.slots.splice(0, chest.slots.length, ...normalizeSlots(c.items, chest.slots.length));
    }
    game.spawnPoint = s.spawn ? { ...s.spawn } : null;
    inventory.armor = s.armor !== null && (itemDef(s.armor)?.armor ?? 0) > 0 ? s.armor : null;
    game.bossDefeated = s.bossDefeated;
    game.tutorial = s.tutorial ? Tutorial.fromSave(s.tutorial) : null;
    game.cheats = s.cheats ? Cheats.fromSave(s.cheats) : null;
    game.residents = s.residents.filter((r) => residentDef(r.kind)).map((r) => new ResidentBody(r.kind, r.x, r.y, r.homeX, r.homeY));
    // 古いセーブを直したときに、プレイヤーの場所が岩の中になっていたら開始位置に戻す
    const p = game.player;
    if (boxHitsSolid(p.x, p.y, p.w, p.h, world.isSolid)) {
      const spawn = findSpawn(world.fg, SPAWN_COLUMN);
      p.teleport(spawn.x, spawn.y);
    }
    game.checkResidents();
    return game;
  }

  toSave(): SaveState {
    // 持ち上げている物は元の枠に戻した形で保存する（ゲームの中の状態は変えない）
    const invSlots = this.inventory.slots.map((s) => (s ? { ...s } : null));
    const chests = new Map<Slots, { x: number; y: number; items: Slots }>();
    for (const [key, slots] of this.world.chests) {
      chests.set(slots, { x: key % WORLD_WIDTH, y: Math.floor(key / WORLD_WIDTH), items: slots.map((s) => (s ? { ...s } : null)) });
    }
    const inv = this.inventory;
    if (inv.held) {
      const source = inv.heldSource ? (chests.get(inv.heldSource)?.items ?? invSlots) : invSlots;
      placeBack({ ...inv.held }, inv.heldFrom, source, invSlots);
    }
    return {
      chests: [...chests.values()],
      seed: this.world.seed,
      fg: this.world.fg,
      bg: this.world.bg,
      player: { x: this.player.x, y: this.player.y, facing: this.player.facing },
      inventory: invSlots,
      selected: this.inventory.selected,
      health: this.health,
      bags: this.bags.map((b) => ({ x: b.x, y: b.y, items: b.items.map((it) => ({ ...it })) })),
      spawn: this.spawnPoint ? { ...this.spawnPoint } : null,
      residents: this.residents.map((r) => ({ kind: r.kind, x: r.x, y: r.y, homeX: r.homeX, homeY: r.homeY })),
      armor: inv.armor,
      bossDefeated: this.bossDefeated,
      tutorial: this.tutorial?.toSave() ?? null,
      cheats: this.cheats?.toSave() ?? null,
    };
  }

  depthText(): string {
    const p = this.player;
    const feet = Math.floor(p.y + p.h - 0.01);
    const depth = feet - this.world.surfaceAt(p.centerX);
    return depth <= 0 ? '地上' : `地下 ${depth}m`;
  }

  /** 画面の上に短い知らせを出す */
  say(text: string): void {
    this.message = { text, time: MESSAGE_TIME };
  }

  tick(dt: number, input: GameInput, view: GameView, now: number): void {
    // 持ち物の画面
    if (input.consumePanelToggle()) this.setPanel(!this.panelOpen);
    this.updateTalk();
    this.updateRecipes();
    this.updateOpenChest();
    for (const e of input.consumeUiEvents()) this.handleUi(e, view.recipeRows);

    // 持ち物の切り替え
    const slot = input.consumeSlotRequest();
    if (slot !== null) this.inventory.select(slot);
    const wheel = input.consumeWheel();
    if (wheel !== 0) this.inventory.select(this.inventory.selected + wheel);

    // 移動と落下ダメージ
    const pin = input.playerInput();
    // チート「空を飛ぶ」：ジャンプを押している間は上る
    if (this.cheat('fly') && pin.jumpHeld) this.player.vy = -CHEAT_FLY_SPEED;
    const move = this.player.update(dt, pin, this.world.isSolid, this.world.isClimbable);
    if (move.landed && !this.cheat('fly')) {
      const damage = Math.floor(move.fallDistance - FALL_SAFE_DISTANCE) * FALL_DAMAGE_PER_TILE;
      if (damage > 0) this.hurt(damage);
      else if (move.landSpeed >= LAND_SOUND_MIN_SPEED) playLand();
    }
    this.updateLava(dt);
    this.updateHealth(dt);

    // 使う（扉・ベッド・住人）
    const weapon = this.selectedDef()?.weapon ?? null;
    const use = input.consumeUse();
    // 剣を持っているときの短いタップは「使う」にならない（指を置いた瞬間に振っている）
    if (use && !this.panelOpen && !(use.touch && weapon)) {
      const t = view.screenToTile(use.x, use.y);
      this.use(t.tx, t.ty);
    }

    // 狙い・掘る・置く・食べる（持ち物の画面を開いている間はしない）
    this.placeCooldown -= dt;
    this.eatCooldown -= dt;
    this.blockedTimer -= dt;
    const aim = this.panelOpen ? null : input.aim(now);
    this.updateAim(aim ? view.screenToTile(aim.x, aim.y) : null);
    const food = itemDef(this.inventory.selectedStack?.item ?? Item.None)?.food ?? 0;
    this.swingCooldown -= dt;
    if (weapon) {
      // 剣：押している間、狙った方向（左か右）に振り続ける。狙いの枠は出さない
      const target = this.aim;
      this.aim = null;
      this.resetMining();
      if (aim && (aim.down ?? aim.active) && target) this.trySwing(target.tx + 0.5 >= this.player.centerX ? 1 : -1);
    } else if (aim?.active && food > 0) {
      this.eat();
      this.resetMining();
    } else if (aim?.active && this.aim?.inRange) this.act(dt);
    else this.resetMining();

    this.updateSwing(dt);
    this.updateEnemies(dt);
    this.updateBoss(dt);
    this.updateBags(dt);
    this.updateResidents(dt);
    this.updateGrowth(dt);
    this.particles.update(dt);
    this.updateTutorial(dt);
    if (this.message) {
      this.message.time -= dt;
      if (this.message.time <= 0) this.message = null;
    }
    // マスが変わった所のまわりだけ明るさを計算し直す
    this.world.lights.flush();
  }

  // ---- チュートリアル ----

  private tutorialContext(): TutorialContext {
    const p = this.player;
    const inv = this.inventory;
    return {
      count: (item) => inv.count(item),
      stations: this.world.stationsNear(p.centerX, p.centerY, REACH),
      playerX: p.centerX,
      depth: Math.floor(p.y + p.h - 0.01) - this.world.surfaceAt(p.centerX),
      light: this.world.lightAt(Math.floor(p.centerX), Math.floor(p.centerY)),
      enemyNear: this.enemies.some((e) => Math.abs(e.centerX - p.centerX) < 12 && Math.abs(e.centerY - p.centerY) < 8),
    };
  }

  private updateTutorial(dt: number): void {
    const t = this.tutorial;
    if (!t) return;
    const c = this.tutorialContext();
    t.update(dt, c);
    this.tutorialSeen = c;
    if (t.finished) this.tutorial = null;
  }

  /** 画面に出すチュートリアルの1行（なければ null） */
  tutorialText(touch: boolean): string | null {
    if (!this.tutorial || !this.tutorialSeen) return null;
    return this.tutorial.text(this.tutorialSeen, touch);
  }

  // ---- チートモード ----

  /** チートの機能を入れているか */
  cheat(id: CheatToggle): boolean {
    return this.cheats?.has(id) ?? false;
  }

  /** 裏コマンド：チートモードを開く。開いているときは閉じる（入れていた機能もすべて切る） */
  toggleCheatMode(): void {
    if (this.cheats) {
      this.cheats = null;
      this.cheatListOpen = false;
      this.say('チートモードを閉じました');
    } else {
      this.cheats = new Cheats();
      this.say('チートモード：持ち物の画面のチートボタンから使えます');
    }
    this.updateRecipes();
  }

  /** チートの一覧の1行を実行する */
  runCheat(row: CheatRow): void {
    if (!this.cheats) return;
    if (row.kind === 'toggle') {
      const on = this.cheats.toggle(row.def.id);
      if (on && row.def.id === 'noEnemies') {
        this.enemies = [];
        this.shots = this.shots.filter((s) => s.art === 'stone');
      }
      this.say(`${row.def.name}：${on ? '入' : '切'}`);
    } else if (row.kind === 'action') {
      this.runCheatAction(row.def.id);
    } else {
      const left = this.inventory.add(row.item, row.count);
      if (left >= row.count) this.say('持ち物がいっぱいです');
      else playPickup();
    }
  }

  private runCheatAction(id: CheatAction): void {
    const p = this.player;
    if (id === 'heal') {
      this.health = MAX_HEALTH;
      playPickup();
      return;
    }
    let to: { x: number; y: number };
    if (id === 'toStart') {
      to = findSpawn(this.world.fg, SPAWN_COLUMN);
    } else {
      // 広間の床の真ん中（入ると番人が目を覚ます）
      const hall = this.world.ruins.hall;
      to = { x: hall.x + hall.w / 2 - p.w / 2, y: hall.y + hall.h - p.h };
    }
    p.teleport(to.x, to.y);
    this.resetMining();
    this.enemies = [];
    this.shots = [];
    this.cameraSnap = true;
    this.setPanel(false);
  }

  // ---- 持ち物の画面とクラフト ----

  /** 一覧の行の数（チートの一覧も含む） */
  get listLength(): number {
    return this.listMode === 'cheat' ? this.cheatRows.length : this.recipes.length;
  }

  setPanel(open: boolean): void {
    if (!open) {
      this.inventory.returnHeld();
      this.talking = null;
      this.cheatListOpen = false;
    }
    this.panelOpen = open;
    this.recipePage = 0;
  }

  /** 世界にいる住人の種類 */
  residentKinds(): Set<number> {
    return new Set(this.residents.map((r) => r.kind));
  }

  updateRecipes(): void {
    const p = this.player;
    const t = this.talking;
    if (t?.kind === Resident.Merchant) {
      this.listMode = 'trade';
      this.recipes = [...MERCHANT_BUY, ...MERCHANT_SELL];
    } else if (t) {
      this.listMode = 'teach';
      this.recipes = recipesTaughtBy(t.kind);
    } else if (this.cheatListOpen && this.cheats) {
      this.listMode = 'cheat';
      this.recipes = [];
    } else {
      this.listMode = 'craft';
      this.recipes = availableRecipes(this.world.stationsNear(p.centerX, p.centerY, REACH), this.residentKinds());
    }
  }

  /** 持ち物の画面を開いている間、届く範囲で一番近い箱を出す（住人と話している間は出さない） */
  updateOpenChest(): void {
    const p = this.player;
    this.openChest = this.panelOpen && !this.talking ? this.world.nearestChest(p.centerX, p.centerY, REACH) : null;
  }

  /** 話している住人から離れたら、話すのをやめる */
  private updateTalk(): void {
    const t = this.talking;
    if (!t) return;
    const dx = t.centerX - this.player.centerX;
    const dy = t.centerY - this.player.centerY;
    if (!this.residents.includes(t) || dx * dx + dy * dy > (REACH + 2) * (REACH + 2)) this.setPanel(false);
  }

  private handleUi(e: UiEvent, rows: number): void {
    if (e.kind === 'slot') {
      this.inventory.clickSlot(e.index);
    } else if (e.kind === 'chest') {
      if (this.openChest) this.inventory.clickIn(this.openChest.slots, e.index);
    } else if (e.kind === 'page') {
      const pages = Math.max(1, Math.ceil(this.listLength / Math.max(1, rows)));
      this.recipePage = (this.recipePage + e.dir + pages) % pages;
    } else if (e.kind === 'house') {
      this.checkHouseHere();
    } else if (e.kind === 'armor') {
      this.inventory.clickArmor();
    } else if (e.kind === 'skipTutorial') {
      this.tutorial = null;
    } else if (e.kind === 'cheatCode') {
      this.toggleCheatMode();
    } else if (e.kind === 'cheatList') {
      if (!this.cheats) return;
      this.cheatListOpen = !this.cheatListOpen;
      this.talking = null;
      this.recipePage = 0;
      this.updateRecipes();
    } else {
      if (this.listMode === 'cheat') {
        const row = this.cheatRows[this.recipePage * rows + e.row];
        if (row) this.runCheat(row);
        return;
      }
      // 鍛冶屋が教えたレシピは見るだけ（作るのは金床で）
      if (this.listMode === 'teach') return;
      const recipe = this.recipes[this.recipePage * rows + e.row];
      if (recipe) this.craft(recipe);
    }
  }

  /** 1つ作る（売り買いも同じ）。材料が足りない・持ち物に入りきらないときは作らずに false */
  craft(recipe: Recipe): boolean {
    const inv = this.inventory;
    inv.returnHeld();
    if (!inv.hasAll(recipe.ingredients)) return false;
    const trial = inv.clone();
    for (const g of recipe.ingredients) trial.remove(g.item, g.count);
    if (trial.add(recipe.result, recipe.count) > 0) return false;
    for (const g of recipe.ingredients) inv.remove(g.item, g.count);
    inv.add(recipe.result, recipe.count);
    playPickup();
    return true;
  }

  // ---- 家と住人 ----

  /** プレイヤーのいる部屋を調べて、結果を知らせる */
  checkHouseHere(): Room {
    const p = this.player;
    const room = checkRoom(this.world, Math.floor(p.centerX), Math.floor(p.y + p.h - 0.5));
    const owner = room.result === 'ok' ? this.residents.find((r) => r.room && room.tiles.has(r.homeY * WORLD_WIDTH + r.homeX)) : undefined;
    this.say(owner ? `${residentDef(owner.kind)?.name}の家です` : HOUSE_MESSAGES[room.result]);
    return room;
  }

  /**
   * 家と住人を調べる：住人の家がまだ家かを確かめ、家のない住人を空いた家へ移し、
   * 来る条件を満たした住人を1人だけ空いた家に呼ぶ
   */
  checkResidents(): void {
    const houses = findHouses(this.world);
    const used = new Set<number>();
    const homeOf = (r: ResidentBody) => houses.find((h) => !used.has(h.key) && h.tiles.has(r.homeY * WORLD_WIDTH + r.homeX));
    for (const r of this.residents) {
      const h = homeOf(r);
      r.room = h ? h.tiles : null;
      if (h) used.add(h.key);
    }
    const free = () => houses.find((h) => !used.has(h.key));
    // 家のない住人は空いた家へ
    for (const r of this.residents) {
      if (r.room) continue;
      const h = free();
      if (!h) break;
      this.moveIntoHouse(r, h);
      used.add(h.key);
    }
    // 新しい住人（1回に1人）
    const kinds = this.residentKinds();
    const next = RESIDENTS.find((d) => !kinds.has(d.id) && (d.after === null || kinds.has(d.after)));
    const h = free();
    if (next && h) {
      const r = new ResidentBody(next.id, 0, 0, 0, 0);
      this.moveIntoHouse(r, h);
      this.residents.push(r);
      this.say(`${next.name}が引っ越してきました`);
    }
  }

  /** 住人を家の床（なるべく真ん中）に立たせる */
  private moveIntoHouse(r: ResidentBody, house: Room): void {
    let best = -1;
    let bestD = Infinity;
    let sum = 0;
    for (const i of house.tiles) sum += i % WORLD_WIDTH;
    const cx = sum / house.tiles.size;
    for (const i of house.tiles) {
      const x = i % WORLD_WIDTH;
      const y = (i - x) / WORLD_WIDTH;
      // 足もとが通れないブロックで、頭の上も部屋の中
      if (!this.world.isSolid(x, y + 1) || !house.tiles.has(i - WORLD_WIDTH)) continue;
      const d = Math.abs(x - cx);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) best = [...house.tiles][0];
    const x = best % WORLD_WIDTH;
    const y = (best - x) / WORLD_WIDTH;
    r.homeX = x;
    r.homeY = y;
    r.room = house.tiles;
    r.moveTo(x + 0.5 - r.w / 2, y + 1 - r.h);
  }

  private updateResidents(dt: number): void {
    this.residentTimer -= dt;
    if (this.residentTimer <= 0) {
      this.residentTimer = RESIDENT_CHECK_INTERVAL;
      this.checkResidents();
    }
    for (const r of this.residents) r.update(dt, this.world.isSolid, this.rand);
  }

  // ---- 使う ----

  /** 狙ったマスを「使う」：住人と話す・扉の開け閉め・ベッドで復活する場所を決める */
  use(tx: number, ty: number): void {
    const dx = tx + 0.5 - this.player.centerX;
    const dy = ty + 0.5 - this.player.centerY;
    if (dx * dx + dy * dy > REACH * REACH) return;
    const r = this.residents.find((x) => x.covers(tx, ty));
    if (r) {
      this.setPanel(true);
      this.talking = r;
      this.updateRecipes();
      return;
    }
    const f = this.world.furnitureAt(tx, ty);
    if (!f) return;
    if (f.def.toggle !== null) {
      const next = furnitureDef(f.def.toggle);
      // 閉めるとき、プレイヤーや住人が扉に重なっていたら閉められない
      if (next?.solid) {
        const blocked = this.overlapsPlayer(f.x, f.y, f.def.w, f.def.h) || this.residents.some((x) => boxOverlap(x, f.x, f.y, f.def.w, f.def.h));
        if (blocked) return;
      }
      this.world.setFurniture(f.def.toggle, f.x, f.y);
      playPlace();
      return;
    }
    if (f.def.bed) {
      this.spawnPoint = { x: f.x, y: f.y };
      this.say('ここで目覚めます');
    }
  }

  // ---- 狙い・掘る・置く ----

  private selectedDef() {
    return itemDef(this.inventory.selectedStack?.item ?? Item.None);
  }

  private updateAim(tile: { tx: number; ty: number } | null): void {
    if (!tile) {
      this.aim = null;
      return;
    }
    const { tx, ty } = tile;
    const dx = tx + 0.5 - this.player.centerX;
    const dy = ty + 0.5 - this.player.centerY;
    const inRange = dx * dx + dy * dy <= REACH * REACH && this.world.inBounds(tx, ty);
    const aim: AimState = { tx, ty, x: tx, y: ty, w: 1, h: 1, inRange, ok: inRange };
    const def = this.selectedDef();
    if (def?.tool?.kind === 'hammer') {
      if (inRange && !this.canBreakWall(tx, ty)) aim.ok = false;
    } else if (def?.tool) {
      const f = this.world.furnitureAt(tx, ty);
      if (f) Object.assign(aim, { x: f.x, y: f.y, w: f.def.w, h: f.def.h });
      if (inRange && !this.canDig(tx, ty, this.toolPower(def.tool).strength)) aim.ok = false;
    } else if (def?.furniture != null && inRange) {
      const f = furnitureDef(def.furniture);
      if (f && this.canPlaceFurniture(def.furniture, tx, ty)) Object.assign(aim, { x: tx, y: ty - f.h + 1, w: f.w, h: f.h });
    }
    this.aim = aim;
  }

  /** 掘れるか（空気は「掘れない」ではないので true）。中身の入った箱は掘れない */
  canDig(tx: number, ty: number, strength: number): boolean {
    const id = this.world.getFg(tx, ty);
    if (id === Block.Air) return true;
    const def = blockDef(id);
    if (!Number.isFinite(def.hardness) || def.power > strength || this.world.supportsFurniture(tx, ty)) return false;
    const chest = this.world.chestAt(tx, ty);
    return !chest || chest.slots.every((s) => !s);
  }

  /** ハンマーで壁を壊せるか：壁があり、前景が通れるマス（ブロックの裏の壁は壊せない） */
  canBreakWall(tx: number, ty: number): boolean {
    return this.world.inBounds(tx, ty) && this.world.getBg(tx, ty) !== Wall.None && !this.world.isSolid(tx, ty);
  }

  /** 壁を置けるか：壁のないマスで、上下左右のどれかに壁かブロックがある */
  canPlaceWall(tx: number, ty: number): boolean {
    const w = this.world;
    if (!w.inBounds(tx, ty) || w.getBg(tx, ty) !== Wall.None) return false;
    return [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ].some(([dx, dy]) => w.inBounds(tx + dx, ty + dy) && (w.getBg(tx + dx, ty + dy) !== Wall.None || w.getFg(tx + dx, ty + dy) !== Block.Air));
  }

  private act(dt: number): void {
    const { tx, ty } = this.aim!;
    const def = this.selectedDef();
    if (def?.tool?.kind === 'hammer') {
      this.hammer(tx, ty, this.toolPower(def.tool).speed, dt);
      return;
    }
    if (def?.tool) {
      const power = this.toolPower(def.tool);
      this.dig(tx, ty, power.strength, power.speed, dt);
      return;
    }
    this.resetMining();
    if (def?.places != null) this.placeBlock(tx, ty, def.places);
    else if (def?.furniture != null) this.placeFurniture(tx, ty, def.furniture);
    else if (def?.wall != null) this.placeWall(tx, ty, def.wall);
  }

  /** 道具の強さと速さ。チート「一瞬で掘る」なら、岩盤のほかは何でも1回で掘れる */
  private toolPower(tool: { strength: number; speed: number }): { strength: number; speed: number } {
    return this.cheat('instantDig') ? { strength: CHEAT_DIG_STRENGTH, speed: Infinity } : tool;
  }

  private resetMining(): void {
    this.mining = noMining();
  }

  /** 掘る時間を進める。終わったら true */
  private progress(tx: number, ty: number, hardness: number, wall: boolean, speed: number, dt: number, sound: Parameters<typeof playHit>[0]): boolean {
    // 別のマスに移ったら掘る時間はやり直し
    if (this.mining.tx !== tx || this.mining.ty !== ty || this.mining.wall !== wall) {
      this.mining = { tx, ty, progress: 0, hardness, wall, hitTimer: HIT_SOUND_INTERVAL * 0.5 };
    }
    const m = this.mining;
    m.progress += dt * speed;
    if (m.progress >= hardness) return true;
    m.hitTimer -= dt;
    if (m.hitTimer <= 0) {
      playHit(sound);
      m.hitTimer = HIT_SOUND_INTERVAL;
    }
    return false;
  }

  private dig(tx: number, ty: number, strength: number, speed: number, dt: number): void {
    const id = this.world.getFg(tx, ty);
    const def = blockDef(id);
    if (id === Block.Air) {
      this.resetMining();
      return;
    }
    if (!this.canDig(tx, ty, strength)) {
      // つるはしが弱い・岩盤・台が乗っている：掘り進まず、硬い音だけ鳴らす
      this.resetMining();
      if (this.blockedTimer <= 0) {
        playClank();
        this.blockedTimer = HIT_SOUND_INTERVAL;
      }
      return;
    }
    if (this.progress(tx, ty, def.hardness, false, speed, dt, def.sound)) {
      this.breakBlock(tx, ty);
      this.resetMining();
    }
  }

  private hammer(tx: number, ty: number, speed: number, dt: number): void {
    if (!this.canBreakWall(tx, ty)) {
      this.resetMining();
      return;
    }
    const wd = wallDef(this.world.getBg(tx, ty));
    if (this.progress(tx, ty, wd.hardness, true, speed, dt, 'hard')) {
      this.breakWall(tx, ty);
      this.resetMining();
    }
  }

  /** ブロックを壊して持ち物に入れる。台ならどの部分でも台全体が消える */
  breakBlock(tx: number, ty: number): void {
    const def = blockDef(this.world.getFg(tx, ty));
    if (def.furniture) this.world.removeFurnitureAt(tx, ty);
    else this.world.setFg(tx, ty, Block.Air);
    if (def.drop !== null) this.inventory.add(def.drop, 1);
    for (const e of def.extra) {
      if (this.rand() >= e.chance) continue;
      this.inventory.add(e.item, e.min + randInt(this.rand, e.max - e.min + 1));
    }
    this.particles.burst(tx, ty, def.colors);
    playDig(def.sound);
  }

  /** 背景の壁を壊す。置いた壁なら持ち物に戻る */
  breakWall(tx: number, ty: number): void {
    const wd = wallDef(this.world.getBg(tx, ty));
    this.world.setBg(tx, ty, Wall.None);
    if (wd.drop !== null) this.inventory.add(wd.drop, 1);
    this.particles.burst(tx, ty, [wd.colors[0], wd.colors[1], wd.colors[1]]);
    playDig('hard');
  }

  private overlapsPlayer(x: number, y: number, w: number, h: number): boolean {
    return boxOverlap(this.player, x, y, w, h);
  }

  /**
   * 置けるのは空気のマスで、ブロックごとの決まり（mount）を満たす場所。
   * 通れないブロックは、プレイヤーと重なる場所には置けない
   */
  canPlace(tx: number, ty: number, block: number = Block.Dirt): boolean {
    const w = this.world;
    if (!w.inBounds(tx, ty) || w.getFg(tx, ty) !== Block.Air) return false;
    const def = blockDef(block);
    const wall = w.getBg(tx, ty) !== Wall.None;
    let ok: boolean;
    switch (def.mount) {
      case 'torch':
        ok = wall || w.isSolid(tx - 1, ty) || w.isSolid(tx + 1, ty) || w.isSolid(tx, ty + 1);
        break;
      case 'hang':
        ok = wall || w.isSolid(tx - 1, ty) || w.isSolid(tx + 1, ty) || w.isSolid(tx, ty - 1);
        break;
      case 'soil': {
        const below = w.getFg(tx, ty + 1);
        ok = below === Block.Grass || below === Block.Dirt;
        break;
      }
      default:
        ok =
          wall ||
          [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
          ].some(([dx, dy]) => w.inBounds(tx + dx, ty + dy) && w.getFg(tx + dx, ty + dy) !== Block.Air);
    }
    if (!ok) return false;
    return !def.solid || (!this.overlapsPlayer(tx, ty, 1, 1) && !this.residents.some((r) => boxOverlap(r, tx, ty, 1, 1)));
  }

  /**
   * 台は狙ったマスを左下にして置く。占めるマスがすべて空気で、プレイヤーと重ならず、
   * 下の段のマスすべての真下に通れないブロックがあること
   */
  canPlaceFurniture(fid: number, tx: number, ty: number): boolean {
    const f = furnitureDef(fid);
    if (!f) return false;
    const w = this.world;
    const top = ty - f.h + 1;
    for (let dy = 0; dy < f.h; dy++) {
      for (let dx = 0; dx < f.w; dx++) {
        if (!w.inBounds(tx + dx, top + dy) || w.getFg(tx + dx, top + dy) !== Block.Air) return false;
      }
    }
    for (let dx = 0; dx < f.w; dx++) if (!w.isSolid(tx + dx, ty + 1)) return false;
    return !this.overlapsPlayer(tx, top, f.w, f.h);
  }

  private placeBlock(tx: number, ty: number, block: number): void {
    if (this.placeCooldown > 0 || !this.canPlace(tx, ty, block)) return;
    this.world.setFg(tx, ty, block);
    this.inventory.removeSelected(1);
    this.placeCooldown = PLACE_INTERVAL;
    playPlace();
  }

  placeFurniture(tx: number, ty: number, fid: number): boolean {
    if (this.placeCooldown > 0 || !this.canPlaceFurniture(fid, tx, ty)) return false;
    const f = furnitureDef(fid)!;
    this.world.setFurniture(fid, tx, ty - f.h + 1);
    this.inventory.removeSelected(1);
    this.placeCooldown = PLACE_INTERVAL;
    playPlace();
    return true;
  }

  private placeWall(tx: number, ty: number, wall: number): void {
    if (this.placeCooldown > 0 || !this.canPlaceWall(tx, ty)) return;
    this.world.setBg(tx, ty, wall);
    this.inventory.removeSelected(1);
    this.placeCooldown = PLACE_INTERVAL;
    playPlace();
  }

  // ---- 食べ物・畑 ----

  /** 選んでいる食べ物を1つ食べる。体力が満タンなら食べない */
  eat(): boolean {
    const def = this.selectedDef();
    if (!def || def.food <= 0 || this.eatCooldown > 0 || this.health >= MAX_HEALTH) return false;
    this.health = Math.min(MAX_HEALTH, this.health + def.food);
    this.inventory.removeSelected(1);
    this.eatCooldown = EAT_INTERVAL;
    playPickup();
    return true;
  }

  /** 一定の間隔で、作物と苗をそれぞれ確率で育てる */
  private updateGrowth(dt: number): void {
    this.growTimer -= dt;
    if (this.growTimer > 0) return;
    this.growTimer = GROWTH_INTERVAL;
    this.growPlants();
  }

  /** 作物と苗を1回分育てる（テストからも呼ぶ） */
  growPlants(): void {
    const w = this.world;
    for (const i of [...w.plants]) {
      const g = blockDef(w.fg[i]).grow;
      if (!g) continue;
      const x = i % WORLD_WIDTH;
      const y = (i - x) / WORLD_WIDTH;
      if (w.lightAt(x, y) < g.minLight || this.rand() >= g.chance) continue;
      if (g.next === 'tree') this.growTree(x, y);
      else w.setFg(x, y, g.next);
    }
  }

  /** 苗を木にする。幹の入る所が空いていなければ苗のまま */
  growTree(x: number, y: number): boolean {
    const w = this.world;
    const height = TREE_MIN_HEIGHT + randInt(this.rand, TREE_MAX_HEIGHT - TREE_MIN_HEIGHT + 1);
    const tiles = treeShape(x, y + 1, height, this.rand);
    for (const t of tiles) {
      if (t.id !== Block.Trunk) continue;
      if (!w.inBounds(t.x, t.y)) return false;
      if (!(t.x === x && t.y === y) && w.getFg(t.x, t.y) !== Block.Air) return false;
    }
    for (const t of tiles) {
      if (t.id === Block.Trunk || w.getFg(t.x, t.y) === Block.Air) w.setFg(t.x, t.y, t.id);
    }
    return true;
  }

  // ---- 剣・敵・ボス ----

  /** 剣の当たる範囲：プレイヤーの前の 横2 × 縦2.5 マス */
  swingBox(facing: 1 | -1): { x: number; y: number; w: number; h: number } {
    const p = this.player;
    const x = facing > 0 ? p.x + p.w - 0.25 : p.x + 0.25 - SWORD_RANGE_W;
    return { x, y: p.centerY - SWORD_RANGE_H / 2, w: SWORD_RANGE_W, h: SWORD_RANGE_H };
  }

  /** 剣を振る（前の振りから間隔がたっていれば） */
  trySwing(facing: 1 | -1): boolean {
    const st = this.inventory.selectedStack;
    const weapon = itemDef(st?.item ?? Item.None)?.weapon;
    if (!st || !weapon || this.swingCooldown > 0) return false;
    this.player.facing = facing;
    this.swing = { time: SWORD_SHOW_TIME, facing, item: st.item, damage: weapon.damage, hit: new Set() };
    this.swingCooldown = weapon.interval;
    playSwing();
    this.applySwing();
    return true;
  }

  /** 振っている間、範囲に入った敵に当てる（1回の振りで同じ敵には1回だけ） */
  private applySwing(): void {
    const s = this.swing;
    if (!s) return;
    const box = this.swingBox(s.facing);
    const targets: Hittable[] = [...this.enemies];
    if (this.boss) targets.push(this.boss);
    for (const t of targets) {
      if (s.hit.has(t) || t.health <= 0 || !boxOverlap(t, box.x, box.y, box.w, box.h)) continue;
      s.hit.add(t);
      t.health -= s.damage;
      t.flash = ENEMY_FLASH_TIME;
      playStrike();
      if (t instanceof EnemyBody) {
        t.knock(s.facing, ENEMY_KNOCKBACK);
        if (t.health <= 0) this.killEnemy(t);
      } else if (t instanceof Boss) {
        t.wake();
        if (t.health <= 0) this.defeatBoss();
      }
    }
  }

  private updateSwing(dt: number): void {
    if (!this.swing) return;
    this.player.facing = this.swing.facing;
    this.applySwing();
    if (!this.swing) return;
    this.swing.time -= dt;
    if (this.swing.time <= 0) this.swing = null;
  }

  /** 手に入れた物を持ち物に入れる。入りきらない分はその場に落とし物の袋として残す */
  private give(item: number, count: number, x: number, y: number): void {
    if (count <= 0) return;
    const left = this.inventory.add(item, count);
    if (left > 0) this.bags.push(new DropBag(x, y, [{ item, count: left }]));
  }

  private killEnemy(e: EnemyBody): void {
    this.enemies = this.enemies.filter((x) => x !== e);
    this.particles.burst(e.x, e.y, e.def.colors);
    for (const d of e.def.drops) this.give(d.item, d.min + randInt(this.rand, d.max - d.min + 1), e.centerX - 0.375, e.y + e.h - 0.75);
    playDefeat();
  }

  private defeatBoss(): void {
    const b = this.boss;
    if (!b) return;
    this.boss = null;
    this.bossDefeated = true;
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 2; dx++) this.particles.burst(b.x + dx, b.y + dy, [PAL.ruinLight, PAL.ruinMid, PAL.ancient]);
    this.give(Item.EarthCore, BOSS_CORE_DROP, b.centerX - 0.375, b.y + b.h - 0.75);
    this.shots = this.shots.filter((s) => s.art !== 'stone');
    this.say('地の底まで たどり着いた');
    playDefeat();
  }

  /** 敵（とボス・弾）から傷を受ける。鎧の守りの分だけ減らす（最低1）。少し飛ばされ、しばらく傷を受けない */
  hurtByEnemy(damage: number, fromX: number): boolean {
    if (this.invuln > 0 || this.health <= 0 || this.cheat('invincible')) return false;
    const p = this.player;
    p.vx = (p.centerX >= fromX ? 1 : -1) * PLAYER_KNOCKBACK;
    p.vy = Math.min(p.vy, -6);
    this.invuln = PLAYER_INVULN;
    this.hurt(Math.max(1, damage - this.inventory.defense));
    if (this.health > 0) this.hurtFlash = Math.max(this.hurtFlash, PLAYER_INVULN);
    return true;
  }

  /**
   * (tx, ty) のまわりに敵を出せるなら作って返す（世界には足さない）。
   * 地表から一定より下の、暗い空気のマスだけ。遺跡の中は明るさに関係なく番兵が出る（広間は出ない）
   */
  spawnAt(tx: number, ty: number): EnemyBody | null {
    const w = this.world;
    if (!w.inBounds(tx, ty) || w.getFg(tx, ty) !== Block.Air) return null;
    const inRuins = inRect(w.ruins.rect, tx, ty);
    const def = enemyForLayer(inRuins ? 'ruins' : layerAt(ty));
    if (!def) return null;
    // 地を歩く敵は床まで下ろす
    if (def.move !== 'fly') {
      for (let k = 0; k < 8 && !w.isSolid(tx, ty + 1); k++) ty++;
      if (!w.isSolid(tx, ty + 1) || w.getFg(tx, ty) !== Block.Air) return null;
      if (inRect(w.ruins.rect, tx, ty) !== inRuins) return null;
    }
    if (ty <= w.surfaceAt(tx) + ENEMY_SPAWN_MIN_DEPTH) return null;
    if (inRuins ? inRect(w.ruins.hall, tx, ty) : w.lightAt(tx, ty) > ENEMY_SPAWN_MAX_LIGHT) return null;
    const x = tx + 0.5 - def.w / 2;
    const y = ty + 1 - def.h;
    if (boxHitsSolid(x, y, def.w, def.h, w.isSolid) || boxHitsSolid(x, y, def.w, def.h, (bx, by) => blockDef(w.getFg(bx, by)).harmful)) return null;
    return new EnemyBody(def, x, y, this.rand);
  }

  /** プレイヤーから一定の距離の所を何か所か調べ、出せる所に1体出す */
  trySpawn(): EnemyBody | null {
    if (this.enemies.length >= ENEMY_MAX_NEARBY) return null;
    // 番人と戦っている間は、ほかの敵は出ない（1対1の戦い）
    if (this.boss?.awake) return null;
    if (this.cheat('noEnemies')) return null;
    const p = this.player;
    for (let i = 0; i < ENEMY_SPAWN_TRIES; i++) {
      const a = this.rand() * Math.PI * 2;
      const d = ENEMY_SPAWN_MIN_DIST + this.rand() * (ENEMY_SPAWN_MAX_DIST - ENEMY_SPAWN_MIN_DIST);
      const e = this.spawnAt(Math.floor(p.centerX + Math.cos(a) * d), Math.floor(p.centerY + Math.sin(a) * d));
      if (e) {
        this.enemies.push(e);
        return e;
      }
    }
    return null;
  }

  private updateEnemies(dt: number): void {
    const p = this.player;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = ENEMY_SPAWN_INTERVAL;
      this.trySpawn();
    }
    const target = { x: p.centerX, y: p.centerY };
    for (const e of [...this.enemies]) {
      if (!this.enemies.includes(e)) continue;
      const shot = e.update(dt, target, this.world.isSolid, this.rand);
      if (shot) {
        this.shots.push(shot);
        playShot();
      }
      if (boxOverlap(p, e.x, e.y, e.w, e.h)) this.hurtByEnemy(e.def.damage, e.centerX);
    }
    // 遠く離れた敵は消える
    const far = ENEMY_DESPAWN_DIST * ENEMY_DESPAWN_DIST;
    this.enemies = this.enemies.filter((e) => (e.centerX - p.centerX) ** 2 + (e.centerY - p.centerY) ** 2 <= far && e.y < this.world.height);
    for (const s of [...this.shots]) {
      s.update(dt, this.world.isSolid);
      if (!s.dead && s.hits(p)) {
        s.dead = true;
        this.hurtByEnemy(s.damage, s.x);
      }
    }
    this.shots = this.shots.filter((s) => !s.dead);
  }

  /** 番人：広間の近くにいる間だけ作る（眠っている）。広間に入ると目を覚ます */
  private updateBoss(dt: number): void {
    const p = this.player;
    const hall = this.world.ruins.hall;
    const far = Math.hypot(p.centerX - (hall.x + hall.w / 2), p.centerY - (hall.y + hall.h / 2)) > BOSS_ACTIVE_DIST;
    if (this.bossDefeated || far) {
      this.boss = null;
      return;
    }
    if (!this.boss) this.boss = new Boss(hall.x + hall.w / 2 - 1, hall.y + hall.h - 3, hall);
    const b = this.boss;
    if (!b.awake && inRect(hall, p.centerX, p.centerY)) b.wake();
    const shots = b.update(dt, { x: p.centerX, y: p.centerY }, this.world.isSolid, this.rand);
    if (shots.length > 0) {
      this.shots.push(...shots);
      playShot();
    }
    if (b.landed) {
      playThud();
      this.particles.burst(b.x, b.y + b.h - 1, [PAL.ruinLight, PAL.ruinMid, PAL.ruinDark]);
      this.particles.burst(b.x + 1, b.y + b.h - 1, [PAL.ruinLight, PAL.ruinMid, PAL.ruinDark]);
      // 着地のゆれは、地面に立っているときだけ受ける（着地に合わせて跳べばよけられる）
      if (p.onGround && Math.abs(p.centerX - b.centerX) < 4 && Math.abs(p.y + p.h - (b.y + b.h)) < 1.5) this.hurtByEnemy(BOSS_DAMAGE.land, b.centerX);
    }
    // 体に触れて傷を受けるのは、突進と跳んでいる間だけ（止まっている番人には近づいて振れる）
    if ((b.state === 'charge' || b.state === 'jump') && boxOverlap(p, b.x, b.y, b.w, b.h)) this.hurtByEnemy(BOSS_DAMAGE.charge, b.centerX);
  }

  /** 住人のひとこと（探検家は遺跡の方角と距離を教える） */
  greetingOf(kind: number): string {
    if (kind !== Resident.Explorer) return residentDef(kind)?.greeting ?? '';
    const r = this.world.ruins.rect;
    const p = this.player;
    const dx = Math.round(r.x + r.w / 2 - p.centerX);
    const dy = Math.round(r.y + r.h / 2 - (p.y + p.h));
    if (this.bossDefeated) return 'あの遺跡を制したとは。たいしたものだ';
    return `遺跡は ここから ${dx >= 0 ? '右' : '左'}へ ${Math.abs(dx)}m、${dy >= 0 ? '下' : '上'}へ ${Math.abs(dy)}m`;
  }

  // ---- 体力 ----

  hurt(damage: number): void {
    // チート「無敵」：落下・溶岩・敵の傷をすべて受けない
    if (this.cheat('invincible')) return;
    this.health = Math.max(0, this.health - damage);
    this.sinceHurt = 0;
    this.regen = 0;
    this.hurtFlash = HURT_FLASH_TIME;
    playHurt();
    if (this.health <= 0) this.die();
  }

  /** 溶岩に触れている間は、一定の間隔で傷を受ける（触れた瞬間にも受ける） */
  private updateLava(dt: number): void {
    const p = this.player;
    let touching = false;
    for (let y = Math.floor(p.y); y <= Math.floor(p.y + p.h - 0.001) && !touching; y++) {
      for (let x = Math.floor(p.x); x <= Math.floor(p.x + p.w - 0.001) && !touching; x++) touching = blockDef(this.world.getFg(x, y)).harmful;
    }
    if (!touching) {
      this.lavaTimer = 0;
      return;
    }
    this.lavaTimer -= dt;
    if (this.lavaTimer <= 0) {
      this.lavaTimer = LAVA_DAMAGE_INTERVAL;
      this.hurt(LAVA_DAMAGE);
    }
  }

  private updateHealth(dt: number): void {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.sinceHurt += dt;
    if (this.sinceHurt < REGEN_DELAY || this.health >= MAX_HEALTH) return;
    this.regen += REGEN_PER_SECOND * dt;
    const whole = Math.floor(this.regen);
    if (whole > 0) {
      this.health = Math.min(MAX_HEALTH, this.health + whole);
      this.regen -= whole;
    }
  }

  /** 復活する位置（プレイヤーの左上）。ベッドがなくなっていたら開始位置 */
  respawnPosition(): { x: number; y: number } {
    const s = this.spawnPoint;
    if (s) {
      const f = this.world.furnitureAt(s.x, s.y);
      if (f?.def.bed && f.x === s.x && f.y === s.y) {
        const p = this.player;
        return { x: s.x + f.def.w / 2 - p.w / 2, y: s.y + f.def.h - p.h };
      }
      this.spawnPoint = null;
    }
    return findSpawn(this.world.fg, SPAWN_COLUMN);
  }

  /** 倒れた：素材のそれぞれ半分を袋にしてその場に残し、ベッド（なければ開始位置）で復活する。道具は失わない */
  private die(): void {
    const inv = this.inventory;
    inv.returnHeld();
    const items: { item: number; count: number }[] = [];
    inv.slots.forEach((s, i) => {
      if (!s || isTool(s.item)) return;
      const half = Math.floor(s.count / 2);
      if (half <= 0) return;
      s.count -= half;
      if (s.count <= 0) inv.slots[i] = null;
      const same = items.find((it) => it.item === s.item);
      if (same) same.count += half;
      else items.push({ item: s.item, count: half });
    });
    const p = this.player;
    if (items.length > 0) {
      this.bags.push(new DropBag(p.centerX - 0.375, p.y + p.h - 0.75, items));
      this.tutorial?.notify('died');
    }
    const spawn = this.respawnPosition();
    p.teleport(spawn.x, spawn.y);
    this.health = MAX_HEALTH;
    this.sinceHurt = Infinity;
    this.resetMining();
    this.cameraSnap = true;
    // 敵と弾は消え、番人は満タンに戻って広間で眠る
    this.enemies = [];
    this.shots = [];
    this.boss = null;
    this.swing = null;
    this.invuln = 0;
  }

  private updateBags(dt: number): void {
    let picked = false;
    for (const b of this.bags) {
      b.update(dt, this.world.isSolid);
      if (!b.overlaps(this.player)) continue;
      for (const it of b.items) {
        const left = this.inventory.add(it.item, it.count);
        if (left < it.count) picked = true;
        it.count = left;
      }
      b.items = b.items.filter((it) => it.count > 0);
    }
    this.bags = this.bags.filter((b) => b.items.length > 0);
    if (picked) playPickup();
  }
}

function boxOverlap(b: { x: number; y: number; w: number; h: number }, x: number, y: number, w: number, h: number): boolean {
  return x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y;
}
