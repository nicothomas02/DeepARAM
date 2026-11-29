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
