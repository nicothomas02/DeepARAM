// Types for My Stats (dashboard/): one plain script, app.js, served as-is by the site (public/embed/dashboard)
// and by the Mayhem Stats helper on the player's computer. Archives come from two formats of the game's match
// history, so their fields are optional; StatsGame is the row app.js makes from each of them.

// ---------------------------------------------------------------- match archives (mayhem-backup.json)

/** [seconds, x, y, killer participantId, victim participantId] */
type StatsKillEvent = [number, number, number, number, number];

interface StatsRawStats {
  win?: boolean;
  kills?: number;
  deaths?: number;
  assists?: number;
  totalDamageDealtToChampions?: number;
  totalDamageTaken?: number;
  totalHeal?: number;
  pentaKills?: number;
  quadraKills?: number;
  largestKillingSpree?: number;
  item0?: number;
  item1?: number;
  item2?: number;
  item3?: number;
  item4?: number;
  item5?: number;
  item6?: number;
  playerAugment1?: number;
  playerAugment2?: number;
  playerAugment3?: number;
  playerAugment4?: number;
  playerAugment5?: number;
  playerAugment6?: number;
}

/** A participant: stats are on the participant itself (match v5) or under `stats` (older client history). */
interface StatsRawParticipant extends StatsRawStats {
  participantId?: number;
  teamId?: number;
  championId: number;
  championName?: string;
  puuid?: string;
  riotIdGameName?: string;
  riotIdTagline?: string;
  summonerName?: string;
  stats?: StatsRawStats;
}

interface StatsRawInfo {
  participants?: StatsRawParticipant[];
  /** Older client history: who each participant was. */
  participantIdentities?: {
    participantId: number;
    player?: { puuid?: string; gameName?: string; tagLine?: string; summonerName?: string };
  }[];
  gameId?: number | string;
  gameCreation?: number;
  gameCreationDate?: string;
  /** Seconds in newer archives, milliseconds in older ones. */
  gameDuration?: number;
  gameVersion?: string;
  queueId?: number;
}

/** One game in an archive: match v5 nests it under `info`, the client's history doesn't. */
interface StatsRawMatch extends StatsRawInfo {
  info?: StatsRawInfo;
  metadata?: { matchId?: string };
  /** Added by the helper's import. */
  killMap?: StatsKillEvent[];
}

/** An archive file: a list of games, or an object holding one, maybe with the owner's account. */
type StatsArchive =
  | StatsRawMatch[]
  | {
      games?: StatsRawMatch[] | { games?: StatsRawMatch[] };
      matches?: StatsRawMatch[] | { games?: StatsRawMatch[] };
      data?: StatsRawMatch[] | { games?: StatsRawMatch[] };
      puuid?: string;
      accountPuuid?: string;
      account?: { puuid?: string };
      summoner?: { puuid?: string };
      /** The champions the account owns, from the client. */
      owned?: { champions?: number[] };
    };

interface StatsPlayer {
  puuid: string | undefined;
  name: string | undefined;
  participant: StatsRawParticipant;
}

// ---------------------------------------------------------------- app.js's own rows

/** A teammate in one of the owner's games. */
interface StatsMate {
  /** The Riot ID in lower case. */
  key: string;
  name: string;
  champ: number;
  k: number;
  d: number;
  a: number;
  dmg: number;
}

/** One of the archive owner's games. */
interface StatsGame {
  id: number | string | undefined;
  time: number;
  queue: number | undefined;
  patch: string;
  /** Seconds. */
  duration: number;
  champId: number;
  champNameRaw: string | undefined;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  augs: number[];
  name: string | undefined;
  killMap: StatsKillEvent[] | undefined;
  /** participantId -> [teamId, championId]. */
  roster: Record<number, [number, number]>;
  pid: number | undefined;
  penta: number;
  quadra: number;
  spree: number;
  heal: number;
  taken: number;
  items: number[];
  allies: number[];
  mates: StatsMate[];
  enemies: number[];
  /** Null unless every teammate's stats are in the game. */
  teamKills: number | null;
  teamDmg: number | null;
  topDmg: boolean | null;
}

/** A champion's live strength from the site's /data/champion-tiers.json (everyone's games). */
interface StatsChampScore {
  id: string;
  name: string;
  tier: string | null;
  winRate: number | null;
  deepScore?: number | null;
}

/** Games grouped by a key (champion, augment, weekday...). */
interface StatsGroupRow<K, G> {
  key: K;
  n: number;
  w: number;
  k: number;
  d: number;
  a: number;
  dmg: number;
  /** Newest game's time (epoch ms). */
  last: number;
  sample: G;
}

/** A column of the sortable tables: get gives the sort value, fmt the cell's HTML (else get, escaped). */
interface StatsColumn<R> {
  label: string;
  get: (r: R) => string | number;
  fmt?: (r: R) => string;
  cls?: (r: R) => string;
}

/** A row of win-rate bars. */
interface StatsBar {
  label: string;
  n: number;
  w: number;
}

/** A stat tile: label, value (HTML), small text under it, class. */
type StatsTile = [label: string, value: string | number, sub?: string, cls?: string];

interface StatsItem {
  name: string;
  icon: string;
  /** Finished items and boots. */
  full: boolean;
}

interface StatsNames {
  champions?: Record<string, string>;
  augments?: Record<string, string>;
  mode?: string;
}

// ---------------------------------------------------------------- the helper (127.0.0.1:8787)

interface StatsSyncState {
  running?: boolean;
  log: string[];
  error?: string;
  progress?: { done: number; total: number; added: number; recent: { champion: number; win: boolean }[] };
  result?: { added: number; total: number; failed?: number; notes?: string[]; shared?: number; saved?: number };
}

interface StatsShareState {
  enabled?: boolean;
  shared?: number;
}

interface StatsHistoryState {
  enabled?: boolean;
  available?: boolean;
  saved?: number;
}

interface StatsProfileState {
  published?: boolean;
  url: string;
}

/** The helper's answers to api/profile, api/share and api/history. */
interface StatsHelperAnswer extends StatsShareState, StatsHistoryState, Partial<StatsProfileState> {
  error?: string;
  pair?: string;
  expired?: boolean;
  linked?: boolean;
  riotId?: string;
  share?: boolean;
  save?: boolean;
}

/** A game the helper recorded while it was played. */
interface StatsRecording {
  startedAt: number;
  gameTime: number;
  map?: number;
  mapTerrain?: string;
  player: { champion: string };
  snapshots: StatsSnapshot[];
}

interface StatsSnapshot {
  /** Game time, seconds. */
  t: number;
  level?: number;
  stats: Record<string, number | undefined>;
  items: unknown[];
  augments: (number | string | { id: number | string })[];
}

interface StatsLive {
  enabled?: boolean;
  recording?: string;
  games?: StatsRecording[];
}

// ---------------------------------------------------------------- page

interface StatsPreset {
  champNames?: Record<string, string>;
  augNames?: Record<string, string>;
  augRarity?: Record<string, string>;
  /** An example archive, shown instead of the player's own. */
  sample?: StatsArchive;
}

/** The page's elements by id, where app.js needs more than an HTMLElement. */
interface StatsElements {
  "f-patch": HTMLSelectElement;
  "f-queue": HTMLSelectElement;
  "f-from": HTMLInputElement;
  "f-to": HTMLInputElement;
  "f-champ": HTMLInputElement;
  "f-minaug": HTMLInputElement;
  "f-minpair": HTMLInputElement;
  "f-minally": HTMLInputElement;
  "f-minmate": HTMLInputElement;
  "f-minenemy": HTMLInputElement;
  "km-skin": HTMLSelectElement;
  "km-img": HTMLImageElement;
  "km-canvas": HTMLCanvasElement;
  "share-on": HTMLInputElement;
  "history-on": HTMLInputElement;
  "pair-start": HTMLButtonElement;
  "profile-publish": HTMLButtonElement;
  "profile-remove": HTMLButtonElement;
  "profile-link": HTMLAnchorElement;
  "banner-champ": HTMLSelectElement;
  "to-site": HTMLAnchorElement;
}

type StatsElement<K extends string> = K extends keyof StatsElements ? StatsElements[K] : HTMLElement;

interface Window {
  MAYHEM_PRESET?: StatsPreset;
  /** touch-tip.js: closes its tap bubble. */
  touchTipClose?: () => void;
  /** The tip a chart opened by tap (app.js), closed when another tip opens or a tap lands outside the chart. */
  dashTipClose?: () => void;
}
