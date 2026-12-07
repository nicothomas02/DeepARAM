// Types for the Simulator's browser pages (simulator/viewer/): classic scripts that share globals (i18n.js, then
// replay.js and sim-panel.js on index.html, team.js on team.html) and ES modules for the 3D view (models3d.js,
// effects3d.js) and the model builder (clips.js). sim-worker.js has its own config (simworker.json).

// ---------------------------------------------------------------- i18n.js

interface SimI18n {
  lang: string;
  /** Resolves once the page's text and names are in. */
  ready: Promise<void>;
}

interface Window {
  /** Page text by its English wording; {name} placeholders are filled from v. */
  T(s: string, v?: Record<string, string | number>): string;
  /** An official name in the page's language (champions by id, items and augments by number), else the fallback. */
  NAME<F>(kind: "champions" | "items" | "augments", id: number | string, fallback: F): string | F;
  I18N: SimI18n;
}

declare var T: Window["T"];
declare var NAME: Window["NAME"];

interface Window {
  /** Cache-busting version of the replay data, set by the page. */
  REPLAY_VERSION?: string;
}

// ---------------------------------------------------------------- effects3d.js (simulator/tools/build_vfx.py)

type SimVfxCurve = number[][];
type SimVfxVec = [number, number, number];

/** One emitter: its particles' kind, texture frame, timing, motion, size, colour and turn. */
interface SimVfxEmitter {
  /** "s" sprite (camera-facing), "q" quad, "m" mesh, "l" beam, "t" trail. */
  k: string;
  /** Index into frames. */
  f: number;
  /** 1 = alpha blend, 0 = additive. */
  b: number;
  delay: number;
  /** Seconds it emits; below 0, for as long as the part lasts. */
  dur: number;
  /** Particles a second; 0 for a burst of `count`. */
  rate: number;
  /** A particle's life; below 0, as long as the part lasts. */
  life: number;
  size: number[];
  col: SimVfxCurve;
  st?: SimVfxCurve;
  rot?: number | number[];
  rr?: number | number[];
  spin?: number | number[];
  count?: number;
  off?: SimVfxVec;
  vel?: SimVfxVec;
  vb?: SimVfxVec;
  acc?: SimVfxVec;
  box?: SimVfxVec;
  spr?: number;
  sv?: number[];
  svy?: number[];
  /** Flipbook columns and rows, and its frame count. */
  div?: number[];
  n?: number;
  fps?: number;
  /** Random start frame. */
  rf?: number;
  mesh?: number;
  /** On the floor. */
  g?: number;
  /** Lies along its direction of travel. */
  dir?: number;
  tile?: number;
  /** emitterLinger and particleLinger: how long it keeps emitting, and its particles last, after the part ends. */
  el?: number;
  lg?: number;
  scroll?: number;
  src?: SimVfxVec;
  dst?: SimVfxVec;
}

type SimVfxRole = "cast" | "missile" | "hit" | "area" | "buff" | "crit";

/** An ability's effect parts: cast (at the caster), missile, hit (on the target), area (where it lands), buff, crit. */
interface SimVfxSlot {
  cast?: number[];
  missile?: number[];
  hit?: number[];
  area?: number[];
  buff?: number[];
  crit?: number[];
  /** The missile ends on the first champion it hits (hooks, Ezreal's Q). */
  stop?: number;
  /** Seconds of charge-up built into the effect (Lux's R). */
  early?: number;
}

interface SimVfxMesh {
  p: number[];
  uv: number[];
  i: number[];
  /** Its z range, worked out the first time a beam uses it. */
  zr?: [number, number];
}

/** A champion's effects file. */
interface SimVfxFile {
  atlas: string;
  size: [number, number];
  /** [x, y, w, h] in the atlas. */
  frames: [number, number, number, number][];
  /** By ability slot: each part lists systems by index. */
  slots: Record<string, SimVfxSlot>;
  systems: { name: string; emitters: SimVfxEmitter[] }[];
  meshes: SimVfxMesh[];
}

/** A point in device pixels. */
interface SimPoint {
  x: number;
  y: number;
}

/** One part of a cast to draw this frame (replay.js). */
interface SimVfxPart {
  champ: string | number;
  slot: string;
  role: string;
  /** Seconds since this part started. */
  t: number;
  at?: SimPoint;
  from?: SimPoint;
  to?: SimPoint;
  src?: SimPoint;
  end?: SimPoint | null;
  dur: number;
  dir?: SimPoint;
  /** Height above the floor, game units. */
  h?: number;
  alpha?: number;
  /** When the game ends it, seconds after it started (left out: it plays out). */
  kill?: number;
  /** A missile fired after a charge-up: its beam spans the whole path at once. */
  early?: boolean;
  /** The champion it's on (uid; -1 for you): it ends when they fall. */
  on?: number;
}

/** A part with its ends already on the floor (world points). */
type SimVfxPlaced = Omit<SimVfxPart, "src" | "end"> & {
  src?: import("three").Vector3 | null;
  end?: import("three").Vector3 | null;
};

type SimToWorld = (x: number, y: number, W: number, H: number, out: import("three").Vector3) => import("three").Vector3;

// ---------------------------------------------------------------- models3d.js

/** A champion model (models.json, from simulator/tools/build_models.mjs) or a summon (summons.json). */
interface SimModelEntry {
  file: string;
  bytes?: number;
  scale?: number;
  icon?: string;
  /** Glow colour for a summon. */
  tint?: string;
  /** One clip name per role (viewer/clips.js), or null. */
  clips: Record<string, string | null>;
  extra?: Record<string, string[]>;
  after?: Record<string, string>;
}

/** A champion's animation lists from the game (replay-data/anims.json): "name|alias" per clip. */
interface SimAnimEntry {
  idle?: string[][];
  death?: string[];
  Q?: { casts?: string[][]; move?: string | null };
  W?: { casts?: string[][]; move?: string | null };
  E?: { casts?: string[][]; move?: string | null };
  R?: { casts?: string[][]; move?: string | null };
}

/** Props on the map (map3d/props.json). */
interface SimPropsFile {
  v: number;
  models: Record<string, string>;
  scale?: Record<string, number>;
  places: { model: string; x: number; z: number; yaw?: number; clips?: string[] }[];
}

/** A fighter to pose this frame, in device px (replay.js). */
interface SimFighter {
  key: string;
  champ: string;
  x: number;
  y: number;
  face: number;
  /** The screen direction it faces or runs; false or null for none. */
  dir?: SimPoint | null | false;
  role: string;
  t: number;
  loop?: boolean;
  n?: number;
  rate?: number;
  base?: boolean;
  visible?: boolean;
  alpha?: number;
  scale?: number;
  /** Game units off the floor. */
  up?: number;
}

/** Where the replay's camera looks (game units) from how far, and the canvas it draws on (device px). */
interface SimCamView { x: number; y: number; d: number; W: number; H: number }

/** The game's camera (game-camera.js), shared by the 2D layer, the 3D arena and the native renderer. */
interface SimGameCamera {
  fov: number;
  pitch: number;
  zoomMin: number;
  zoomDefault: number;
  zoomMax: number;
  near: number;
  far: number;
  sinPitch: number;
  eye(v: SimCamView): { x: number; y: number; h: number };
  project(v: SimCamView, x: number, y: number, h?: number, out?: SimPoint): SimPoint;
  unproject(v: SimCamView, px: number, py: number, out?: SimPoint): SimPoint;
}

interface Window {
  Models3D?: typeof import("../../simulator/viewer/models3d.js").default;
  GameCamera?: SimGameCamera;
}

// ---------------------------------------------------------------- the engine's answers (simulator/src/champ_main.cpp)

/** The worker's answer to one command line (sim-worker.js). */
interface SimWorkerResult {
  id: number;
  ok: boolean;
  stdout: string;
  stderr: string;
  /** The fight trace (/trace.json), when the command wrote one. */
  trace: string | null;
}

interface SimMetaChampion {
  id: string;
  /** The game's champion number. */
  key: number;
  name: string;
  role: string;
  ranged: boolean;
  combo: string;
  /** The champion's augment pool, by key. */
  augments: string[];
}

/** An item or augment. */
interface SimMetaEffect {
  key: string;
  id: number;
  name: string;
  slot: string;
  rarity: string;
  roles: string[];
  /** False while the engine has no stats or effects for it yet. */
  modeled: boolean;
  group?: string;
  headliner?: string;
  /** The English name, kept by sim-panel.js before the page's language replaces `name`. */
  en?: string;
}

interface SimMetaHeadliner {
  key: string;
  name: string;
  augment_slots: number;
  level_cap: number;
  empowerments: number;
  stickers: number;
}

interface SimMetaSetting {
  key: string;
  default: number;
  description: string;
}

/** A champion from the enemy pool, with its most popular build. */
interface SimMetaEnemy {
  id: string;
  name: string;
  weight: number;
  hp: number;
  armor: number;
  mr: number;
  damage_share: number;
  phys_share: number;
  cc: number;
  damage_taken: number;
  items: string[];
  augments: string[];
  damage_power: number;
}

/** `--list --json`. */
interface SimMeta {
  champions: SimMetaChampion[];
  items: SimMetaEffect[];
  augments: SimMetaEffect[];
  headliners: SimMetaHeadliner[];
  settings: SimMetaSetting[];
  enemies: SimMetaEnemy[];
}

interface SimBuild {
  items: string[];
  augments: string[];
}

/** A fight summary (summaryJson). */
interface SimSummary {
  mean_dps: number;
  ci95: number;
  p5: number;
  median: number;
  p95: number;
  single_target_dps: number;
  kills_per_minute: number;
  survival_rate: number;
  time_alive: number;
  damage_per_fight: number;
  damage_taken_per_s: number;
  dps_short_fight: number;
  dps_long_fight: number;
  damage_taken: number;
  damage_mitigated: number;
  healing: number;
  shielding: number;
  heal_shield_out: number;
  cc_seconds: number;
  cc_hard_seconds: number;
  share_by_source: Record<string, number>;
  share_by_type: { physical: number; magic: number; true: number };
}

// ---------------------------------------------------------------- team.js

/** One champion on a side of the teamfight page, with the build it fights with. */
interface SimTeamSlot {
  id: string;
  items: string[];
  augs: string[];
  /** The player changed the build (else it is the champion's most popular one). */
  custom: boolean;
}

interface SimTeamMember {
  champion: string;
  name: string;
  role: string;
  share: number;
  time_alive: number;
  survival: number;
  build: SimBuild;
  summary: SimSummary;
}

/** `--allies ... --team ... --json`. */
interface SimTeamResult {
  mode: "team";
  trials: number;
  win_rate: number;
  fight_length: number;
  team_dps: number;
  enemy_dps: number;
  members: SimTeamMember[];
  enemies: SimTeamMember[];
  /** Who goes down when, in a median-length fight. */
  timeline: { t: number; side: "ally" | "enemy"; champion: string }[];
}

/** team.html's elements by id. */
interface SimTeamElements {
  status: HTMLElement;
  fightPair: HTMLElement;
  allies: HTMLElement;
  foes: HTMLElement;
  allySize: HTMLSelectElement;
  foeSize: HTMLSelectElement;
  aceSel: HTMLSelectElement;
  acePair: HTMLElement;
  patchSel: HTMLSelectElement;
  runTeam: HTMLButtonElement;
  popularTeams: HTMLButtonElement;
  randomBoth: HTMLButtonElement;
  randomAllies: HTMLButtonElement;
  randomFoes: HTMLButtonElement;
  result: HTMLElement;
  winRate: HTMLElement;
  trials: HTMLElement;
  fightLen: HTMLElement;
  teamDps: HTMLElement;
  enemyDps: HTMLElement;
  allyTable: HTMLTableElement;
  foeTable: HTMLTableElement;
  shownStats: HTMLElement;
  shownWinner: HTMLElement;
  shownLen: HTMLElement;
  allyHpLeft: HTMLElement;
  foeHpLeft: HTMLElement;
  track: HTMLElement;
  axisEnd: HTMLElement;
  pageTitle: HTMLElement;
}

// ---------------------------------------------------------------- replay.js: replay-data/index.json

interface SimIndexChampion {
  id: string;
  name: string;
  key: string;
  title: string;
  role: string;
  /** Recommended cast order, e.g. "RQWE". */
  combo: string;
  /** Hitbox radius, game units. */
  radius: number;
  passive: string;
  /** Ability names by slot. */
  spells: Record<string, string>;
  /** Slots that move the caster, e.g. "E". */
  dash: string;
  /** Row in the icon list: [champion, P, Q, W, E, R] paths under icon_base. */
  row: number;
  icons: string[];
  /** Each slot's ability sound: [start, length] in seconds. */
  sound: Record<string, [number, number]>;
  /** With local clips: each slot's preview, [start, length] in the champion's video. */
  clip?: Record<string, [number, number]>;
}

interface SimIndex {
  game_version: string;
  icon_base: string;
  icon_size: number;
  local_clips: boolean;
  champions: SimIndexChampion[];
}

// ---------------------------------------------------------------- replay.js: a fight trace (writeTrace in champ_main.cpp)

/** A point on the floor in game units (x along the lane, y across it), or on screen in device px. */
interface SimXY {
  x: number;
  y: number;
}

interface SimTraceAbility {
  slot: string;
  name: string;
  cooldown: number;
  /** With this build's ability haste (older traces don't carry it). */
  build_cooldown?: number;
  passive: boolean;
  range: number;
  radius: number;
  width: number;
  angle: number;
  speed: number;
  /** 5v5 traces: the ability moves its caster (the next "pos" is where it lands). */
  move?: "dash" | "blink";
}

interface SimTraceFight {
  trial: number;
  seed: number;
  duration: number;
  engage_at: number;
  max_hp: number;
  died: boolean;
  time_alive: number;
  total_damage: number;
  damage_taken: number;
  damage_mitigated: number;
  healing: number;
  shielding: number;
  cc_seconds: number;
  kills: number;
  /** The enemy champions by id. */
  team: string[];
}

// Events, by kind (k). Fields the engine writes only when set (a, u, s, src, l, f...) are optional; the ones
// prepare() in replay.js adds are marked.
interface SimEvAttack { k: "attack"; t: number; u: number; a?: number; f?: number;
  /** prepare(): the missile's flight, when the animation starts, until the next attack and which attack it is. */
  fly: number; start: number; span: number; n: number }
interface SimEvCast { k: "cast"; t: number; u?: number; s: string; x: string; f?: number; ax: number; ay: number; fl: number; a?: number; l?: number;
  /** prepare(): the slot's next cast, when it lands and which cast of the slot it is. */
  next: number; land: number; n: number;
  /** prepare(), on positional traces: where you stand as it lands, and how long a line's missile shows. */
  from?: SimXY; life?: number }
interface SimEvToggle { k: "toggle"; t: number; s: string; a?: number; f?: number; u?: number }
interface SimEvProc { k: "proc"; t: number; u: number; s: string }
interface SimEvCc { k: "cc"; t: number; x: string; a: number; s?: string; c?: string }
interface SimEvKill { k: "kill"; t: number; u: number; x: string; src?: number; hp: number; max: number; f?: number }
interface SimEvEcc { k: "ecc"; t: number; u: number; x: string; a: number; tot?: number }
interface SimEvHeal { k: "heal"; t: number; a?: number; tot?: number }
interface SimEvShield { k: "shield"; t: number; s: string; a: number; l?: number }
interface SimEvSelf { k: "self" | "death"; t: number; hp: number; max: number; tk: number; mt: number; ab?: number; sh?: number }
/** Death defied (Anivia's egg, Sion, Zac...) or a revive: no Health of its own. */
interface SimEvMark { k: "defy" | "revive"; t: number }
interface SimEvSpawn { k: "spawn"; t: number; u: number; x: string; a?: number; hp: number; max: number }
/** uid, x, y for everyone standing; uid -1 is the champion. */
interface SimEvPos { k: "pos"; t: number; p: number[] }
interface SimEvFocus { k: "focus"; t: number; u: number }
interface SimEvPoro { k: "poro"; t: number; f?: number; ax: number; ay: number; fl: number;
  /** prepare(), on positional traces: where the wave sets off. */
  from?: SimXY }
interface SimEvSummon { k: "summon"; t: number; u: number; s?: string; x: string; a?: number; ax: number; ay: number }
interface SimEvUnsummon { k: "unsummon"; t: number; u: number }
interface SimEvSattack { k: "sattack"; t: number; u: number; by: number }
interface SimEvDamage { k: "damage"; t: number; u: number; x: string; src?: number; a?: number; hp: number; max: number }
interface SimEvEnd { k: "end"; t: number }
/** Untargetable, stasis, invulnerable, invisible or camouflaged from t until a (u: an enemy; none: you); unveil ends a
 * stealth early (an attack or cast broke it). */
interface SimEvVeil { k: "veil"; t: number; u?: number; x: string; a: number }
interface SimEvUnveil { k: "unveil"; t: number; u?: number }

type SimEvent = SimEvAttack | SimEvCast | SimEvToggle | SimEvProc | SimEvCc | SimEvKill | SimEvEcc | SimEvHeal | SimEvShield |
  SimEvSelf | SimEvMark | SimEvSpawn | SimEvPos | SimEvFocus | SimEvPoro | SimEvSummon | SimEvUnsummon | SimEvSattack |
  SimEvDamage | SimEvEnd | SimEvVeil | SimEvUnveil;

/** A traced fight (replay-data/traces/<id>.json, or the engine's --trace for a fight simulated on the page). */
interface SimTrace {
  champion: string;
  name: string;
  key: number;
  role: string;
  ranged: boolean;
  range: number;
  parse_quality: string;
  build: { items: { key: string; id: number; name: string }[]; augments: { key: string; id: number; name: string; rarity: string }[] };
  abilities: SimTraceAbility[];
  summary: SimSummary;
  fight: SimTraceFight;
  /** Damage source names, in bySource order. */
  sources: string[];
  events: SimEvent[];
  /** Set by sim-panel.js on a fight it simulated. */
  patch?: string;
  simple?: boolean;
}

// ---------------------------------------------------------------- replay.js: the prepared fight

/** Where everyone stands at a moment: you, and each enemy or summon by uid. */
interface SimWorld {
  t: number;
  me: SimXY;
  m: Map<number, SimXY>;
}

/** A damage number on an enemy (ticks landing together merged). */
interface SimNumber { t: number; u: number; x: string; a: number; src?: number; fan?: number; side?: number; crit?: boolean }

/** An enemy's cast, for its animation (enemy damage is a steady rate in the engine). */
interface SimEnemyCast { t: number; s: string; cc?: boolean; n?: number;
  /** Never set (enemy casts have no wind-up of their own); read as the default. */
  a?: number }

interface SimSummonSpan { u: number; x: string; t: number; end: number; at: SimXY }

/** The trace's events sorted into the lookups the renderer needs (prepare()). */
interface SimFight {
  duration: number;
  length: number;
  engage: number;
  maxHp: number;
  events: SimEvent[];
  casts: SimEvCast[];
  attacks: SimEvAttack[];
  procs: SimEvProc[];
  cc: SimEvCc[];
  kills: SimEvKill[];
  /** Health samples, in time order. */
  self: SimEvSelf[];
  /** Death defied or a revive. */
  marks: SimEvMark[];
  spawns: Map<number, SimEvSpawn>;
  focus: SimEvFocus[];
  numbers: SimNumber[];
  ecc: SimEvEcc[];
  heals: { t: number; a: number }[];
  shields: SimEvShield[];
  toggles: SimEvToggle[];
  damage: SimEvDamage[];
  death: SimEvSelf | null;
  pos: SimWorld[];
  geo: Record<string, SimTraceAbility>;
  poros: SimEvPoro[];
  summons: SimSummonSpan[];
  sattacks: SimEvSattack[];
  enemyCasts: Map<number, SimEnemyCast[]>;
  /** prepare(): each state's span, an unveil already applied (u -1: you). */
  veils: { u: number; x: string; t: number; a: number }[];
  positional: boolean;
  /** The announcer's lines, worked out the first time sound plays. */
  announcer?: { t: number; line: string }[];
}

/** A pose to play: the clip's role, seconds into it, whether it loops, and how it moves. */
interface SimAnim {
  role: string;
  t: number;
  loop?: boolean;
  n?: number;
  /** Past the part that roots the caster, so walking may cut it short. */
  free?: boolean;
  /** Knocked up: 0 to 1 of the way up. */
  lift?: number;
  /** Runs after you when it walks. */
  chase?: boolean;
  rate?: number;
  base?: boolean;
}

/** One measure the simulator can optimize for (MODES in replay.js). */
interface SimMode {
  readonly label: string;
  /** Its key in the summary, and in the fight. */
  key: { [K in keyof SimSummary]: SimSummary[K] extends number ? K : never }[keyof SimSummary];
  fight: keyof SimTraceFight;
  now(s: SimFrameState): number;
  seconds?: boolean;
}

interface SimEnemyState { uid: number; champ: string; hp: number; max: number; born: number; died: number | null }

/** The fight's state at a moment (stateAt()). */
interface SimFrameState {
  enemies: Map<number, SimEnemyState>;
  focus: number;
  kills: number;
  damage: number;
  bySource: number[];
  selfHp: number;
  shield?: number;
  cc: boolean;
  ccOn?: SimEvCc | null;
  dead: boolean;
  taken: number;
  mitigated: number;
  shielded: number;
  healing: number;
  ccDealt: number;
}

// ---------------------------------------------------------------- replay.js: the true 5v5 (--team5 --trace, writeTeamTrace)

/** A true 5v5 trace's event: every one names the unit acting (o; summons are 1000 + 100 x owner + n). */
type SimTeamEvent = SimEvent & { o?: number };

/** One champion's totals over the traced fight. */
interface SimTeamTotals {
  dmg: number;
  taken: number;
  mitigated: number;
  healed: number;
  shielded: number;
  healed_allies: number;
  shielded_allies: number;
  cc: number;
  deaths: number;
  death_t: number | null;
  kills: number;
  assists: number;
  hp_left: number;
}

/** A champion in the true 5v5 trace (uid = side x 5 + slot). */
interface SimTeamTraceUnit {
  uid: number;
  side: "ally" | "enemy";
  champion: string;
  name: string;
  key: number;
  role: string;
  ranged: boolean;
  range: number;
  max_hp: number;
  died: boolean;
  time_alive: number;
  totals: SimTeamTotals;
  /** Summoner spells: always empty (they aren't simulated). */
  spells: unknown[];
  augments: number[];
  build: SimTrace["build"];
  abilities: SimTraceAbility[];
}

/** `--allies ... --team5 --trace`: one shared fight. */
interface SimTeamTrace {
  v: number;
  mode: "team5";
  pos_hz: number;
  fight: {
    trial: number;
    seed: number;
    duration: number;
    winner: "ally" | "enemy" | "none";
    start_distance: number;
    /** Each side's Health left at the end, as a share of its maximum. */
    hp_left: { ally: number; enemy: number };
    deaths: { t: number; u: number }[];
  };
  sources: string[];
  units: SimTeamTraceUnit[];
  events: SimTeamEvent[];
}

/** A position sample, game units. */
interface SimTrackPoint { t: number; x: number; y: number }

type SimTeamCast = SimEvCast & { o: number };
type SimTeamAttack = SimEvAttack & { o: number };
interface SimTeamSummon extends SimSummonSpan { o: number; pos: SimTrackPoint[] }

/** A champion in the prepared 5v5 (prepareTeam). side: 0 your team, 1 the enemies. */
interface SimTeamUnit {
  uid: number;
  side: 0 | 1;
  champ: string;
  name: string;
  ranged: boolean;
  maxHp: number;
  geo: Record<string, SimTraceAbility>;
  totals: SimTeamTotals;
  pos: SimTrackPoint[];
  died: number | null;
  casts: SimTeamCast[];
  attacks: SimTeamAttack[];
  focus: { t: number; u: number }[];
  toggles: SimEvToggle[];
}

/** The true 5v5's events sorted into the lookups the renderer needs (prepareTeam). */
interface SimTeamFight {
  duration: number;
  winner: string;
  units: SimTeamUnit[];
  byUid: Map<number, SimTeamUnit>;
  events: SimTeamEvent[];
  casts: SimTeamCast[];
  attacks: SimTeamAttack[];
  numbers: (SimNumber & { o: number })[];
  heals: { t: number; u: number; a: number }[];
  shields: { t: number; u: number; a: number; l: number }[];
  ecc: (SimEvEcc & { o: number })[];
  kills: (SimEvKill & { o: number })[];
  procs: (SimEvProc & { o: number })[];
  veils: { u: number; x: string; t: number; a: number }[];
  summons: SimTeamSummon[];
  sattacks: SimEvSattack[];
}

/** Everyone's Health, shields and damage dealt at a moment, and each team's kills and damage (index 0: yours). */
interface SimTeamState {
  hp: Map<number, number>;
  sh: Map<number, number>;
  dealt: Map<number, number>;
  kills: [number, number];
  damage: [number, number];
}

/** The hooks replay.js gives sim-panel.js. */
interface SimReplayViewer {
  champion(): SimIndexChampion | null;
  defaultTrace(): SimTrace;
  showTrace(tr: SimTrace): void;
  modes: Record<string, SimMode>;
  modeValue(m: string, v: number | undefined): string;
  setMode(m: string): void;
  resetTrace(): void;
  /** Where everyone stands at time t in the loaded fight ([x, y] by uid), or null without positions. */
  worldAt(time: number): { me: [number, number]; m: Record<string, [number, number]> } | null;
}

/** A build shared in the link (#Jinx&items=…&augs=…), simulated once by sim-panel.js. */
interface SimLinkedBuild {
  champion: string;
  items: string[];
  augs: string[];
}

interface Window {
  ReplayViewer?: SimReplayViewer;
  onReplayLoad?: (c: SimIndexChampion, tr: SimTrace, custom: boolean) => void;
  onReplayData?: (index: SimIndex) => void;
  linkedBuild?: SimLinkedBuild | null;
  /** The replay's graphics quality, for tests and the settings menu. */
  replayQuality?: () => string;
  /** What the replay found about the device and the graphics tier it picked, for tests. */
  replayDevice?: { tier: string; gpu: string; why: string };
  replayClassifyDevice?: (facts: { gpu?: string; software?: boolean; astc?: boolean; mac?: boolean; ios?: boolean; touch?: boolean; cores?: number; memory?: number }) => { tier: string; why: string };
  /** Frames drawn so far, for tests. */
  replayFrames?: number;
  /** Frames where the whole fight fit on screen at the game's zoom, of all frames with positions, for tests. */
  replayCamFit?: { fit: number; all: number };
  /** The auto graphics step now and the frame rates it measured, for tests. */
  replaySpeed?: () => { step: number; log: { fps: number; step: number }[]; device: { tier: string; gpu: string; why: string } };
  webkitAudioContext?: typeof AudioContext;
}

interface Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void>;
}

interface HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>;
}

/** index.html's and full.html's elements by id, for replay.js. */
interface SimReplayElements {
  abilities: HTMLElement;
  arena: HTMLCanvasElement;
  arena3d: HTMLCanvasElement;
  arenaMap: HTMLCanvasElement;
  arenaOverlay: HTMLCanvasElement;
  bars: HTMLElement & { drawn?: string | null };
  build: HTMLElement;
  champ: HTMLSelectElement;
  clipChip: HTMLElement;
  clipName: HTMLElement;
  clipNote: HTMLElement;
  clipVideo: HTMLElement;
  dmg: HTMLElement;
  fallback: HTMLElement;
  fullscreen: HTMLButtonElement | null;
  kills: HTMLElement;
  modeHud: HTMLElement;
  modeName: HTMLElement;
  modeVal: HTMLElement;
  now: HTMLElement;
  play: HTMLButtonElement;
  rand: HTMLButtonElement;
  restart: HTMLButtonElement;
  sound: HTMLButtonElement;
  speed: HTMLSelectElement;
  state: HTMLElement;
  stats: HTMLElement;
  title: HTMLElement;
  total: HTMLElement;
  track: HTMLElement;
  trackCanvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  volume: HTMLInputElement;
}

// ---------------------------------------------------------------- sim-panel.js

/** `--champ … --json`: the builds simulated or found, best first. */
interface SimBuildsResult {
  builds: { build: SimBuild; summary: SimSummary }[];
}

/** The fight the panel shows: a loaded trace, or a build put into the slots before it is simulated. */
interface SimPanelTrace {
  build: { items: { key: string }[]; augments: { key: string }[] };
  fight: SimTraceFight;
  patch?: string;
  simple?: boolean;
}

type SimPanelStat = "hp" | "armor" | "mr" | "damage_share";

/** A chosen enemy: its champion, changed stats, items and augments. */
interface SimPanelPick {
  id: string;
  stats: Partial<Record<SimPanelStat, number>>;
  items: string[];
  augs: string[];
}

/** A simulated build offered to The Kitchen. */
interface SimKitchenBuild {
  champion: string;
  items: string[];
  augments: string[];
  sim: { mode: string; mean_dps: number; survival_rate: number; time_alive: number };
}

/** /data/sim-builds.json: the champion page's recommended build, by item and augment number. */
interface SimRecBuilds {
  champions: Record<string, { items: number[]; augments: number[] }>;
}

/** The site's bot check (Cloudflare Turnstile). */
interface SimTurnstile {
  render(el: HTMLElement, opts: { sitekey: string; appearance: string; callback: (token: string) => void; "error-callback": () => void }): string;
  remove(id: string): void;
}

interface Window {
  turnstile?: SimTurnstile;
}

/** The panel's elements by id; the null ones are added by the panel itself or only on some pages. */
interface SimPanelElements {
  simStatus: HTMLDivElement;
  runBuild: HTMLButtonElement;
  findBest: HTMLButtonElement;
  patchSel: HTMLSelectElement;
  modeSel: HTMLSelectElement;
  fightPair: HTMLSpanElement;
  buildTitle: HTMLHeadingElement;
  buildBox: HTMLFieldSetElement;
  enemyDetail: HTMLDivElement;
  advGrid: HTMLDivElement;
  enemyCards: HTMLFieldSetElement | null;
  dummyNote: HTMLParagraphElement | null;
  set_target_hp: HTMLInputElement | null;
  emodePick: HTMLInputElement;
  emodeDummy: HTMLInputElement;
  fightBox: HTMLFieldSetElement;
  castBox: HTMLFieldSetElement | null;
  comboInput: HTMLInputElement | null;
  advCount: HTMLSpanElement;
  advDialog: HTMLDialogElement;
  advTitle: HTMLHeadingElement;
  advBtn: HTMLButtonElement;
  advApply: HTMLButtonElement;
  advCancel: HTMLButtonElement;
  submitBox: HTMLDivElement;
  submitCheck: HTMLDivElement | null;
  kitchenBtn: HTMLButtonElement;
  kitchenForm: HTMLFormElement;
  kitchenNote: HTMLSpanElement;
  kitchenTitle: HTMLInputElement;
  kitchenDesc: HTMLTextAreaElement;
  kitchenSend: HTMLButtonElement;
  kitchenCancel: HTMLButtonElement;
  alts: HTMLDivElement;
}
