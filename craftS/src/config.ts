// 調整用の定数。数値を変えたいときはこのファイルだけを見ればよい。
// 長さの単位は特に書いていなければ「マス」、時間は「秒」。

// ---- 世界 ----
export const WORLD_WIDTH = 1000;
export const WORLD_HEIGHT = 500;
export const TILE_SIZE = 16; // 1マスのドット数
export const CHUNK_SIZE = 32; // 1チャンクのマス数（縦横）

// ---- 地形 ----
export const SURFACE_BASE = 100; // 地表の平均の高さ
export const SURFACE_AMPLITUDE = 20; // 地表の起伏の最大幅
export const DIRT_LAYER_BOTTOM = 160; // 土の層と石の層の境目（だいたい）
export const LAYER_MIX_RANGE = 12; // 土と石が混ざり合う幅
export const STONE_LAYER_BOTTOM = 260; // 石の層と結晶の層の境目（だいたい）
export const CRYSTAL_LAYER_BOTTOM = 360; // 結晶の層と溶岩の層の境目（だいたい）
export const LAVA_LAYER_BOTTOM = 440; // ここから下は最深部（熱岩で埋め、遺跡を置く）
export const BEDROCK_TOP = 490;
export const WALL_START_DEPTH = 4; // 地表から何マス下から背景の壁があるか
export const CAVE_MIN_DEPTH = 8; // 入口以外の洞窟が始まる深さ（地表から）
export const TREE_MIN_GAP = 4;
export const TREE_MAX_GAP = 12;
export const TREE_MIN_HEIGHT = 4;
export const TREE_MAX_HEIGHT = 9;
export const SPAWN_COLUMN = 500; // 開始位置（と復活する位置）の列

// ---- 鉱石（塊の数と、出る高さ） ----
export const ORE_VEIN_MIN = 3;
export const ORE_VEIN_MAX = 8;
export const COPPER_VEINS = 320;
export const COPPER_MIN_DEPTH = 5; // 地表から何マス下から出るか
export const COPPER_MAX_Y = 210;
export const IRON_VEINS = 220;
export const IRON_MIN_Y = 165;
export const IRON_MAX_Y = 260;
export const SILVER_VEINS = 200;
export const SILVER_MIN_Y = 268;
export const SILVER_MAX_Y = 360;
export const MITHRIL_VEINS = 170;
export const MITHRIL_MIN_Y = 370;
export const MITHRIL_MAX_Y = 486;
/** 結晶の層の洞窟の壁に、光る結晶の塊ができる割合（洞窟に面した結晶岩1マスあたり） */
export const GLOW_CRYSTAL_CHANCE = 0.035;
/** 溶岩の層の洞窟の底にたまる溶岩の深さの上限と、たまる割合 */
export const LAVA_POOL_MAX_DEPTH = 3;
export const LAVA_POOL_CHANCE = 0.6;

// ---- 宝箱（層ごとの数） ----
export const TREASURE_STONE = 25;
export const TREASURE_CRYSTAL = 20;
export const TREASURE_LAVA = 15;
export const CHEST_SLOTS = 20;

// ---- 明るさ ----
export const MAX_LIGHT = 7; // 真昼の明るさ。0 が真っ暗
export const PLAYER_LIGHT = 3; // 明かりがなくても、プレイヤーのまわりはこの明るさ
export const PLAYER_LIGHT_RADIUS = 2.5; // その範囲（マス）
/** 明るさ 0〜7 ごとに、4×4 のドットのうちいくつを暗い色で塗るか（0 は全部、7 は塗らない） */
export const DARKNESS_DOTS = [16, 14, 11, 8, 6, 4, 2, 0];

// ---- ゲームの進み方 ----
export const TICK_RATE = 60; // 1秒あたりの更新回数
export const MAX_TICKS_PER_FRAME = 5;

// ---- プレイヤー ----
export const PLAYER_WIDTH = 0.75;
export const PLAYER_HEIGHT = 1.75;
export const WALK_SPEED = 6; // マス/秒
export const GROUND_ACCEL = 60;
export const AIR_ACCEL = 35;
export const GRAVITY = 55; // マス/秒²
export const JUMP_HEIGHT = 3.2; // ボタンを押し続けたときの高さ
export const JUMP_CUT = 0.4; // 早く離したときに上向きの速さを何倍にするか
export const MAX_FALL_SPEED = 24;
export const COYOTE_TIME = 0.08; // 足場から落ちた直後でもジャンプできる時間
export const JUMP_BUFFER = 0.1; // 着地の少し前に押したジャンプを覚えておく時間
export const LAND_SOUND_MIN_SPEED = 8; // この速さ以上で着地したら音を出す
export const WALK_FRAME_DISTANCE = 0.55; // 歩きの絵を1コマ進める距離

// ---- 掘る・置く ----
export const REACH = 5; // プレイヤーの中心からの届く距離
export const PLACE_INTERVAL = 0.15; // 押し続けたときにブロックを置く間隔
export const TOUCH_HOLD_DELAY = 0.2; // スマホで長押しと見なすまでの時間。これより早く離すと「使う」
export const EAT_INTERVAL = 0.5; // 食べ物を続けて食べる間隔
export const MESSAGE_TIME = 3; // 画面の上に出す短い知らせの時間

// ---- はしご ----
export const LADDER_CLIMB_SPEED = 5; // ジャンプを押している間に登る速さ
export const LADDER_SLIDE_SPEED = 2.5; // 離しているときに降りる速さ

// ---- 家と住人 ----
export const HOUSE_MIN_TILES = 60; // 家の内側の通れるマスの数
export const HOUSE_MAX_TILES = 400;
export const RESIDENT_CHECK_INTERVAL = 30; // 家と住人を調べる間隔
export const RESIDENT_WALK_SPEED = 1.5;

// ---- 畑と苗 ----
export const GROWTH_INTERVAL = 1; // 作物・苗が育つかを調べる間隔
export const HIT_SOUND_INTERVAL = 0.22; // 掘っている途中の「コツ」という音の間隔
export const CRACK_STAGES = 4;

// ---- 持ち物 ----
export const HOTBAR_SLOTS = 10; // 画面下の枠
export const BAG_SLOTS = 30; // かばんの枠
export const INVENTORY_SLOTS = HOTBAR_SLOTS + BAG_SLOTS;
export const MAX_STACK = 999;
export const FURNITURE_STACK = 99;

// ---- 体力 ----
export const MAX_HEALTH = 100;
export const FALL_SAFE_DISTANCE = 8; // この高さまでは落ちても痛くない
export const FALL_DAMAGE_PER_TILE = 10; // 超えた1マスごとの傷
export const REGEN_DELAY = 5; // 最後に傷を受けてから回復が始まるまで
export const REGEN_PER_SECOND = 2;
export const HURT_FLASH_TIME = 0.5; // 傷を受けたときに点滅する時間
export const LAVA_DAMAGE = 20; // 溶岩に触れている間に受ける傷
export const LAVA_DAMAGE_INTERVAL = 0.5; // その間隔

// ---- 剣と敵（5段階目） ----
export const SWORD_RANGE_W = 2; // 剣の当たる範囲：プレイヤーの前の横幅
export const SWORD_RANGE_H = 2.5; // その縦幅
export const SWORD_SHOW_TIME = 0.18; // 振った剣の絵を出す時間（この間に範囲に入った敵にも当たる）
export const ENEMY_KNOCKBACK = 7; // 剣で当てた敵を飛ばす速さ（横）
export const PLAYER_KNOCKBACK = 8; // 敵に触れたときに飛ばされる速さ（横）
export const PLAYER_INVULN = 0.8; // 敵から傷を受けたあと傷を受けない時間
export const ENEMY_FLASH_TIME = 0.15; // 敵が白く点滅する時間
export const ENEMY_SPAWN_INTERVAL = 3; // 敵が出るかを調べる間隔
export const ENEMY_MAX_NEARBY = 6; // 近くに同時にいられる数
export const ENEMY_SPAWN_MIN_DIST = 20; // プレイヤーからこの距離より離れた所に出る
export const ENEMY_SPAWN_MAX_DIST = 35;
export const ENEMY_DESPAWN_DIST = 50; // これより離れた敵は消える
export const ENEMY_SPAWN_MIN_DEPTH = 10; // 地表からこの深さより下にだけ出る
export const ENEMY_SPAWN_MAX_LIGHT = 3; // この明るさ以下の所にだけ出る
export const ENEMY_SPAWN_TRIES = 30; // 1回に場所を探す回数
export const SHOT_LIFE = 4; // 弾が消えるまでの時間

// ---- 遺跡とボス ----
export const RUINS_WIDTH = 150;
export const RUINS_HEIGHT = 40;
export const RUINS_TOP = 446;
export const RUINS_MARGIN = 60; // 世界の端から遺跡までの最小の距離
export const HALL_WIDTH = 30;
export const HALL_HEIGHT = 14;
export const BOSS_HEALTH = 1500;
export const BOSS_CORE_DROP = 5; // 倒すと手に入る地の核の数
export const BOSS_ACTIVE_DIST = 80; // 広間からこの距離の中にいる間だけ、番人がいる（離れると満タンに戻る）
export const BOSS_WINDUP = 0.8; // 突進・跳んで着地の前に「ため」る時間（秒。怒っても変わらない）
export const BOSS_SHOT_DELAY = 0.4; // 石の弾を構えてから撃つまで（秒）
export const BOSS_SHOT_SPEED = 6; // 石の弾の速さ（マス/秒）

// チュートリアル
export const TUTORIAL_TIP_TIME = 6; // ひとこと・最後の知らせを出しておく時間（秒）

// チートモード（裏コマンドで開く）
export const CHEAT_TAP_COUNT = 7; // スマホ：深さの表示をこの回数押すと開く
export const CHEAT_TAP_WINDOW = 3; // その回数を押しきるまでの時間（秒）
export const CHEAT_FLY_SPEED = 9; // 「空を飛ぶ」でジャンプを押している間に上る速さ（マス/秒）
export const CHEAT_DIG_STRENGTH = 99; // 「一瞬で掘る」のつるはしの強さ（岩盤は掘れない）

// ---- 画面 ----
export const TARGET_TILES_SHORT_SIDE = 20; // 画面の短い辺に入れたいマス数
export const MIN_TILES_SHORT_SIDE = 18;
export const MAX_TILES_SHORT_SIDE = 22;
export const CAMERA_FOLLOW = 8; // 大きいほどカメラが早く追いつく
export const MOUNTAIN_PARALLAX = 0.2; // 遠くの山が動く速さ（1で地形と同じ）
export const MAX_CACHED_CHUNKS = 40; // 描画結果を覚えておくチャンクの数
export const TOUCH_BUTTON_SIZE = 64; // スマホのボタンの大きさ（CSSピクセル）

// ---- 破片 ----
export const PARTICLE_COUNT = 6;
export const PARTICLE_LIFE = 0.3;
export const PARTICLE_GRAVITY = 600; // ドット/秒²

// ---- 音 ----
export const SFX_VOLUME = 0.4;

// ---- セーブ ----
export const AUTOSAVE_INTERVAL = 30;
export const SAVE_VERSION = 8;
