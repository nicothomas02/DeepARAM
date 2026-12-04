// Globals of the desktop app's UI pages (apps/desktop/ui/*.html), checked by scripts/typecheck-pages.mjs.

/** Tauri's bridge to the app's commands (src-tauri), present in the app's own windows only. */
interface AppTauri {
  invoke<R = unknown>(cmd: string, args?: Record<string, unknown>): Promise<R>;
}

interface Window {
  __TAURI_INTERNALS__?: AppTauri;
}

// ---------------------------------------------------------------- replay.html (the owner's App Replay window)

/** One game in the list: a game this PC recorded (replay_games, src-tauri/src/replay.rs summary()), or an archived
 * game from the archive's main.txt (archiveGames() in the page). */
interface AppReplayGame {
  /** The game's folder name, "current" for the game being played, or "arch-<id>" for an archived game. */
  id: string;
  files?: string[];
  champ?: number;
  win?: boolean | null;
  kda?: number[];
  augs?: number[];
  items?: number[] | null;
  /** Start time, ms since 1970. */
  at?: number;
  secs?: number;
  queue?: number;
  /** For "current": the game id it will be filed under. */
  game?: string;
  /** Archived games: the archive's game id, champion name and flag count. */
  arch?: number | string;
  champName?: string;
  flags?: number;
}

/** A game in the archive's main.txt (the fields the page reads). */
interface AppArchiveGame {
  id: number | string;
  champ: string;
  win?: boolean;
  duration?: number;
  /** YYYY-MM-DD. */
  date: string;
  augs?: string[];
  flags?: unknown[];
}

/** A line of offers.jsonl: an offer screen read, its close (with the cards and the app's pick), or a late or HUD mark. */
interface AppOfferLine {
  t: number;
  offer?: number[];
  png?: string;
  closed?: number[];
  pick?: number;
  late?: number;
  hud?: number;
}

/** What the companion showed (shown.jsonl): the augment call or the item path at a moment. */
interface AppShown {
  kind: string;
  offer?: number[];
  score?: (number | null)[];
  reroll?: number;
  /** every card the screen said to reroll (app 2026-12-03 on) */
  rerolls?: number[];
  take?: number[];
  path?: number[];
}

/** One of the companion's recorded screens (screens.jsonl): the call that drew it. */
interface AppScreenLine {
  t: number;
  js: string;
}

/** replay_game: one game's recordings. */
interface AppReplayData {
  files: string[];
  offers: AppOfferLine[];
  shown: { t: number; shown: AppShown }[];
  screens: AppScreenLine[];
  eog: unknown;
  match: unknown;
  headliner: string | string[] | null;
}

/** An augment round put together from the offer lines. */
interface AppRound {
  start: number;
  screens: { t: number; cards: number[]; png?: string }[];
  closed: AppOfferLine | null;
  marks: AppOfferLine[];
}

/** The site feeds the page reads names and icons from (only the fields it reads). */
interface AppTeamFitFeed { ids?: Record<string, number> }
interface AppOverlayFeed { champions?: { id: string; name: string; items?: { icon?: string }[] }[] }
interface AppAugmentPicksFeed { augments?: Record<string, [string, ...unknown[]]> }
interface AppDamageTypesFeed { recipes?: Record<string, [string, ...unknown[]]> }

/** replay.html's elements by id. */
interface AppReplayElements {
  status: HTMLElement;
  big: HTMLDialogElement;
  bigimg: HTMLImageElement;
  sort: HTMLSelectElement;
  only: HTMLSelectElement;
  who: HTMLSelectElement;
  list: HTMLElement;
  game: HTMLElement;
  older: HTMLDivElement;
  rand: HTMLButtonElement;
  reload: HTMLButtonElement;
}

interface Window {
  /** replay.html: the archive page in its frame asks for its data files through this. */
  histPart?: (name: string) => Promise<string | null>;
  /** replay.html: when the list was last read. */
  _lastList?: number;
}
