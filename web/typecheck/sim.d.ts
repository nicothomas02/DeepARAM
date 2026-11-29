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
  scroll?: number;
  src?: SimVfxVec;
  dst?: SimVfxVec;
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
  /** By ability slot: each part (cast, missile, hit, area, buff...) lists systems by index. */
  slots: Record<string, Record<string, number[]>>;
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
  end?: SimPoint;
  dur: number;
  dir?: SimPoint;
  /** Height above the floor, game units. */
  h?: number;
  alpha?: number;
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
  dir?: SimPoint | null;
  role: string;
  t: number;
  loop?: boolean;
  n?: number;
  rate?: number;
  base?: boolean;
  visible?: boolean;
  alpha?: number;
  /** Px per game unit. */
  unit?: number;
  scale?: number;
  /** Game units off the floor. */
  up?: number;
}

interface Window {
  Models3D?: typeof import("../../simulator/viewer/models3d.js").default;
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
  patchSel: HTMLSelectElement;
  runTeam: HTMLButtonElement;
  popularTeams: HTMLButtonElement;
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
  track: HTMLElement;
  axisEnd: HTMLElement;
  pageTitle: HTMLElement;
}
