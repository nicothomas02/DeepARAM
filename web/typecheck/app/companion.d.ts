// Globals and data shapes of the desktop app's in-game companion page (apps/desktop/ui/companion.html).
// The engine's own types come straight from src/lib/engine/build-engine.ts, which engine.js is generated from.

type CompEngineModule = typeof import("../../src/lib/engine/build-engine");
type CompPicks = import("../../src/lib/engine/build-engine").Picks;
type CompKinds = import("../../src/lib/engine/build-engine").Kinds;
type CompWhy = import("../../src/lib/engine/build-engine").WhyData;
type CompNamed = import("../../src/lib/engine/build-engine").Named;
type CompOverlayChampBase = import("../../src/lib/engine/build-engine").OverlayChamp;
type CompEngineGame = import("../../src/lib/engine/build-engine").GameState;
type CompRanked = import("../../src/lib/engine/build-engine").RankedAugment;
type CompEnemy = import("../../src/lib/engine/build-engine").Enemy;
type CompTip = import("../../src/lib/engine/build-engine").Tip;
type CompBreakpoint = import("../../src/lib/engine/build-engine").Breakpoint;

// ---- What the app sends the page (src-tauri/src/companion.rs) ----

/** showPick: champion ids in champion select. */
interface CompPickArgs {
  allies: number[];
  mine: number;
  bench: number[];
  rerolls?: number;
  playable?: number[];
}

/** The owner build's live chance to win and surrender call (null in the public build). */
interface CompLive {
  win: number;
  surrender?: boolean;
}

/** showGame: one update during a game (companion.rs live_game). */
interface CompGame {
  /** The loading-screen view (companion.rs loading_game): the teams only, before the game's own data answers. */
  loading?: boolean;
  t: number;
  champ: string;
  level: number;
  kda?: number[] | null;
  dead?: boolean;
  items: number[];
  enemies?: CompEnemy[];
  allies?: { champ: string; items?: number[]; level: number }[];
  gold?: number;
  /** Elixirs running now (item ids), for the shop advice. */
  elixirs?: number[];
  stats?: number[];
  skills?: number[];
  offer?: number[];
  /** null until the app has seen this game's headliner. */
  headliner?: string | null;
  live?: CompLive | null;
  /** Owner build only: your skin's name and the other players' (empty names left out). */
  skins?: { mine: string; others: string[] } | null;
  /** Owner build only: [slot, augment id] for each augment read on Tab (slot 0-5 = pick order), for the rarity of later rounds (knownTiers). */
  tabSlots?: [number, number][];
  /** Owner build only: each augment round's rarity read off Tab's icon colours (tabtiers.rs), "" where unknown. */
  tabTiers?: string[];
}

/** What the engine plans on: one game update and the augments held then. */
interface CompPlanInput {
  game: CompGame;
  taken: number[];
  /** Augments in `taken` only as a preview, not held: Weapon of Destiny while its card says Take (wodPlan). */
  preview?: number[];
}

/** One thing that made the advice change (companion.html whatCaused). ids: augments or items new to you, or places in CompGame.stats; did: what each of champs has now that it hadn't; gone: items you no longer hold, or augments planned as a preview that you didn't take; preview: augments now planned only because their card says Take. */
interface CompCause {
  kind: "augments" | "items" | "enemies" | "headliner" | "level" | "stats" | "allies" | "time" | "gold";
  ids?: number[];
  gone?: number[];
  preview?: number[];
  champs?: string[];
  did?: { champ: string; items: number[]; level?: number }[];
}

/** The game's last update kept for the review, with what you took. */
type CompLastGame = CompGame & { taken: number[] };

/** One turning point of the review. */
interface CompTurn {
  from: number;
  to: number;
  before: number;
  after: number;
  kills: number;
  towers?: number;
}

/** showReview: the review after a game. points: [seconds, chance to win]. */
interface CompReviewArgs {
  points?: [number, number][] | null;
  turns?: CompTurn[] | null;
  ffFrom?: number | null;
  result?: string | null;
}

/** K/DA's extra screen, from the app's tracker (setExtraPicks). */
interface CompExtraPicks {
  screen?: boolean;
  taken?: number;
}

/** The window's settings shared with the phone companion. */
interface CompPrefs {
  bracket?: string;
  ownedOnly?: boolean;
}

/** The client's match-history game (whatMattered): only the fields the page reads. */
interface CompMatchParticipant {
  participantId: number;
  teamId: number;
  championId: number;
  stats?: Record<string, number | boolean | undefined> & { win?: boolean; gameEndedInEarlySurrender?: boolean };
}
interface CompMatchGame {
  gameDuration?: number;
  participants?: CompMatchParticipant[];
}

/** my_trends (sharing.rs): the player's own recent games kept on this computer while sharing is on. */
interface CompTrendGame {
  champ: number;
  win?: boolean;
  dmgShare: number;
  takenShare: number;
  kp: number;
  deathsPer10: number;
}
/** practice_drills (owner's PC, apps/desktop/src-tauri/src/practice.rs): Practice Tool sessions and verdicts. */
interface CompSessionStep {
  step: "alone" | "context" | "item";
  items?: number[];
  names?: string[];
  id?: string;
  item?: { key: string; id: number; name: string };
  why?: "worst" | "miss" | "usual";
  checks?: string[];
  expect: Record<string, number>;
}
interface CompItemVerdict {
  id: string;
  status: "match" | "off";
  off?: string[];
  itemStep?: Record<string, [number, number]>;
}
interface CompSession {
  id: string;
  champ: string;
  champName: string;
  championId: number;
  level: number;
  games: number;
  steps: CompSessionStep[];
  verdict: { read: boolean[]; items: (CompItemVerdict | null)[]; aloneOff?: string[] };
}
interface CompDrillDone {
  champ: string;
  champName: string;
  item: { key: string; id: number; name: string };
  why?: string;
  status: "match" | "off";
  off?: string[];
  itemStep?: Record<string, [number, number]>;
}
interface CompDrills {
  date: string;
  level: number;
  done: CompDrillDone[];
  open: CompSession[];
  left: number;
}
interface CompTrends {
  sharing?: boolean;
  seat?: boolean;
  seatAsked?: boolean;
  offers?: boolean;
  offersAsked?: boolean;
  games?: CompTrendGame[];
}

/** /api/games/compare (web/src/lib/shared-games.ts sharedCompare): each champion's typical line across shared games,
 *  quartiles [25th, 50th, 75th], or only a count while too few players are in. */
interface CompCompareRow {
  n: number;
  dmg?: [number, number, number];
  taken?: [number, number, number];
  kp?: [number, number, number];
  d10?: [number, number, number];
}
interface CompCompare {
  games: number;
  min: number;
  champs: Record<string, CompCompareRow>;
}

// ---- The site's data files the page reads ----

/** team-fit.json as the page reads it (the engine's Fit plus the pair and bracket tables). */
interface CompFit {
  patch?: string;
  champions: Record<string, [number, string[]]>;
  pairs: Record<string, number>;
  archetypes: Record<string, number>;
  ids?: Record<string, number>;
  brackets?: Record<string, Record<string, number>>;
  bracketPatch?: string;
  pairMean?: number;
}

/** A row of duos.json. */
interface CompDuo {
  a: string;
  b: string;
  held?: number;
  why?: string;
}

/** A summoner spell on overlay.json. */
interface CompSpell {
  name: string;
  icon: string;
}

/** overlay.json's spellWhy: why a rare spell pair without Flash leads. */
interface CompSpellWhy {
  verdict: string;
  template: string | null;
  key: string;
  ability: string;
  edge: number | null;
  patches: number;
}

/** An item on overlay.json (Named plus its id). */
type CompItem = CompNamed & { id?: number };

/** A champion on overlay.json, as the page reads it. */
type CompOverlayChamp = CompOverlayChampBase & {
  name: string;
  items: CompItem[];
  full?: CompItem[];
  start?: CompItem[];
  spells?: CompSpell[];
  spellWhy?: CompSpellWhy;
};

/** overlay.json */
interface CompBuilds {
  patch?: string;
  champions: CompOverlayChamp[];
}

/** One metric of an item's or augment's profile on mechanism-profiles.json. */
interface CompMech {
  change: number;
  z: number;
}
/** mechanism-profiles.json */
interface CompMechData {
  items: Record<string, Record<string, CompMech>>;
  augments: Record<string, Record<string, CompMech>>;
  shield?: { items?: string[]; augments?: string[] };
}

/** kit-interactions.json: per champion, [augment id, hand-checked (1) or estimated (0), why]. */
interface CompKit {
  champions: Record<string, [number, number, string][]>;
}

/** role-scores.json (data/estimates/role_scores.py). */
interface CompRoleNorm {
  n: number;
  stats?: Record<string, [number, number]>;
}
interface CompRoleScores {
  scores?: Record<string, [string, number][]>;
  champions?: Record<string, string>;
  labels?: Record<string, string>;
  norms?: Record<string, CompRoleNorm>;
  subclass_norms?: Record<string, CompRoleNorm>;
  subclass_of?: Record<string, string>;
}

/** previews.json: the site's hover data, by page path. */
type CompPreviews = Record<string, { lines?: string[]; desc?: string }>;

// ---- Page state ----

/** A buy or augment pick the review compares with the app's call. app: the app's call (-1 or null: not read). */
interface CompCall {
  t: number;
  kind: "aug" | "item";
  got: number;
  app: number | null;
  /** A buy's game state, for the post-game simulator comparison (C++ app, owner): what you held besides it. */
  snap?: CompSnap;
}

/** The game at a buy: items held besides the buy, your level and augments, both teams. */
interface CompSnap {
  have: number[];
  level: number;
  taken: number[];
  allies: { champ: string; items?: number[]; level: number }[];
  enemies: CompEnemy[];
}

/** The simulator's answer for one buy (core/sim_review.cpp): fight win rate with the app's call (a) vs yours (b). */
interface CompSimAnswer {
  ok: boolean;
  err?: string;
  a?: { win: number; dps?: number };
  b?: { win: number; dps?: number };
  diff?: number;
  se?: number;
  z?: number;
}

/** "What mattered": one stat against the typical player. */
interface CompMatteredStat {
  stat: string;
  label: string;
  z: number;
  you: number;
  typical: number | undefined;
}
interface CompMattered {
  z: number;
  players: number;
  pooled: string | null;
  stats: CompMatteredStat[];
}

/** A champion-select choice, ranked. */
interface CompPart {
  ally: string;
  boost: number;
}
interface CompRec {
  n: number;
  w: number;
}
interface CompRankedPick {
  id: string;
  strength: number;
  base: number;
  fit: number;
  score: number;
  parts: CompPart[];
  rec: (CompRec & { nudge: number }) | null;
  /** The owner's own games on this champion (DeepARAM-PC reviews/my-champions.json), when the app has the file. */
  me?: CompMyChamp | null;
  trade?: boolean;
}
/** One champion in the owner's "your champions" file: games, wins, edge over the field (pts), lift 0..1. */
interface CompMyChamp {
  n: number;
  w: number;
  edge: number;
  lift: number;
  last?: string;
}
interface CompMyChamps {
  updated: string;
  games: number;
  maxLiftPts?: number;
  champions: Record<string, CompMyChamp>;
}

/** A card on offer in the owner's ranking: ranked, or (when the ranking lacks it) unscored. */
type CompOffered = Omit<CompRanked, "score"> & { score?: number };

/** The plan's skill order the Quick bar follows. */
interface CompPlanSkills {
  skills: string[];
  skillSplit: CompOverlayChampBase["skillSplit"] | null;
}

/** A combo of two augments that work together, by how often both are taken. */
interface CompCombo {
  a: number;
  b: number;
  n: number;
}

/** The best five of a champion select and their team score. */
interface CompBestTeam {
  t: string[];
  v: number;
}

/** A highlight word on a public-build card: [word, colour, hover, the augment a Combo pairs with]. */
type CompTag = [string, string, string, number?];
/** A card on offer in the public build, with its highlight words. */
interface CompPublicCard {
  id: number;
  tags: CompTag[];
  ok: boolean;
  rare: boolean;
  conflict: string | null;
}

/** One slot of the item path: the item, its hover, a swap, and its one-word label. */
interface CompTile {
  it: CompNamed;
  why: string;
  sw: boolean;
  does: boolean;
  tag: string;
}

/** A buy or pick the review lists, with the chance to win before (a) and 3 minutes after (b). */
type CompChange = CompCall & { a: number; b: number; d: number };

/** The app's calls followed in one game: [followed, read] for augments and items. */
interface CompFollow {
  aug?: [number, number];
  item?: [number, number];
}
type CompFollowLog = CompFollow & { id: string };

/** The phone companion's bridge (src-tauri/src/phone.rs). */
type CompPhoneInvoke = (cmd: string) => Promise<unknown>;

/** The #ff box keeps the HTML it last drew. */
interface CompFfBox extends HTMLDivElement {
  lastHtml?: string;
}

/** Full screen on, off, or flipped (null); the app answers with the state it ended in. Set on window by the page. */
declare function fullScreen(on?: boolean): Promise<void> | undefined;

interface Window {
  DeepEngine: CompEngineModule;
  /** Set by the owner build only. */
  DEEPARAM_OWNER?: boolean;
  phoneInvoke?: CompPhoneInvoke;
  fullScreen: (on?: boolean) => Promise<void> | undefined;
  setFull: (full: boolean) => void;
  /** The app's flash_key answer: "F", else D. */
  setFlashKey: (k: unknown) => void;
  showPick: (args: CompPickArgs) => Promise<void>;
  setExtraPicks: (x: CompExtraPicks | null) => void;
  showGame: (g: CompGame) => void;
  showLoading: (args: { mine: number; allies?: number[]; enemies?: number[] }) => Promise<void>;
  showOffer: (ids: number[]) => void;
  showStickers: (m: Record<string, string> | null) => void;
  autoTaken: (id: number) => void;
  hudTaken: (id: number, replaced: number | null) => void;
  heldSlot: (slot: number, id: number) => void;
  tipRead: (id: number) => void;
  companionState: () => Record<string, unknown>;
  applyPrefs: (p: CompPrefs) => void;
  showOver: () => void;
  eogPicks: (ids: number[]) => void;
  setResult: (result: string) => void;
  showReview: (args: CompReviewArgs) => void;
  /** The app noted a Practice Tool reading (practice.rs): the drills redraw. */
  drillsChanged: () => void;
  whatMattered: (g: CompMatchGame, pid: number) => Promise<void>;
}
