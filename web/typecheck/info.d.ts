// Types for the Info page (guide/) and the champion pages (champions/). Each is plain scripts that share globals:
// i18n.js sets I18N, data.js (and history.js, modifiers.js, profile.js) set window.* from the folder's
// build_data.py, app.js draws the page. tsc checks the data files against these shapes too. Dictionaries of game
// numbers (by their names in the game files) are Record<string, number>; fields the pages read are spelled out.

// ---------------------------------------------------------------- i18n.js (the same file in both folders)

interface InfoI18n {
  lang: string;
  /** Page text by its English wording (i18n/<code>.json). */
  ui: Record<string, string>;
  /** Game text in this language (i18n/data/<code>.json in each folder), merged into the page's data. */
  data: InfoGameText;
  /** The page's wording for an English string; {name} placeholders are filled from v. */
  t(s: string | null | undefined, v?: Record<string, string | number>): string;
  num(n: number, d?: number): string;
  date(iso: string, opts?: Intl.DateTimeFormatOptions): string;
  /** Copies a translation tree into the page's data: objects by key, arrays by index. */
  merge<T>(target: T, ov: InfoTranslationTree | undefined): T;
  /** Another translation file in this folder, i18n/<dir>/<code>.json ({} in English). */
  load(dir: string): Promise<InfoTranslationTree>;
  /** Translates static text: data-t elements and the attributes data-t-attr names. */
  dom(el?: Document | Element): void;
  /** Resolves once the page's text and game text are in. */
  ready: Promise<void>;
}

/** i18n/data/<code>.json: guide/ has `guide` (laid out like GUIDE_DATA); champions/ has the rest. */
interface InfoGameText {
  guide?: InfoTranslationTree;
  /** By alias: name, title and ability text by slot. */
  champions?: Record<string, { name?: string; title?: string; abilities?: Record<string, { name?: string; text?: string }> }>;
  /** Names by id. */
  items?: Record<string, string>;
  augments?: Record<string, string>;
}

/** Translated strings, laid out like the data they replace. */
type InfoTranslationTree = { [key: string]: string | InfoTranslationTree | undefined } | (string | InfoTranslationTree)[];

// ---------------------------------------------------------------- guide/data.js (guide/build_data.py)

interface GuideAugmentRef {
  id: number;
  name: string;
  tier: string;
  icon: string;
}

interface GuideData {
  patch: string;
  hero: string;
  queues: { id: number; name: string }[];
  augmentCounts: Record<string, number>;
  maps: { name: string; minimap: string }[];
  summons: { name: string; text: string; icon: string }[];
  items: { id: number; name: string; icon: string; text: string }[];
  quests: {
    key: string;
    name: string;
    augmentId: number | null;
    tier: string | null;
    inPool: boolean;
    icon: string;
    milestones: { need: number; quest: string; reward: string }[];
    notes: string[];
  }[];
  challenges: {
    id: number;
    name: string;
    text: string;
    group: string;
    mayhem: boolean;
    tiers: { tier: string; value: number; reward: boolean }[];
    icon: string;
  }[];
  rules: {
    aura: string[];
    attackSpeedCap: number;
    aramAttackSpeedCap: number;
    critOverflow: string;
    runes: boolean;
    cards: number;
    augmentLevels: number[];
    rerolls: number;
    comboBreakerTenacity: number;
    /** The mode's balance numbers by their game-file names (MeleeHealthBonus, PassiveGold...). */
    balance: Record<string, number>;
    onFire: { name: string; text: string; values: Record<string, number> };
    auraName: string;
    mechanics: {
      startLevel: number;
      respawn: {
        /** Seconds dead by level ("3".."18"). */
        byLevel: Record<string, number>;
        scaleFrom: number;
        scaleStep: number;
        scalePerStep: number;
        scaleCap: number;
      };
      longRange: { range: number; reductionMin: number; reductionMax: number; excludes: string[] };
      critConversion: { adPerPercent: number; apPerPercent: number };
      structures: { bonusMax: number; from: number; to: number };
      minions: { aoeMultiplier: number; blackout: { units: string[]; range: number; revealSeconds: number } };
      relics: {
        pickup: number;
        beam: number;
        aramBeam: number;
        radius: number;
        delay: number;
        firstOuter: number;
        firstInner: number;
        respawn: number;
      };
      fastTravel: { map: string; name: string; text: string }[];
      portalSpeed: { bonus: number; seconds: number };
    };
    economy: {
      startingGold: number;
      passiveGold: { amount: number; every: number; perMinute: number; aramPerMinute: number };
      passiveXp: { amount: number; every: number; perMinute: number };
      killGold: number;
      firstBlood: number;
      assistSeconds: number;
      levels: { level: number; xp: number; killXp: number }[];
      minionXpSplit: number[];
      levelGapXp: number;
    };
    surrender: { voteSeconds: number; opens: number; opensWithAfk: number; remakeFrom: number; remakeUntil: number };
    turrets: {
      key: string;
      hp: number;
      baseHp: number | null;
      damage: number;
      armor: number;
      mr: number;
      range: number;
      attackSpeed: number;
      gold: number;
      xp: number;
    }[];
  };
  spells: { name: string; cooldown: number; text: string; icon: string }[];
  spellAugments: (GuideAugmentRef & { text: string })[];
  itemChanges: {
    id: number;
    name: string;
    icon: string;
    /** One stat each: its value on Summoner's Rift (null when the item isn't there) and in Mayhem. */
    changes: { name: string; rift: number | null; mayhem: number }[];
  }[];
  augmentSets: { name: string; bonus: string }[];
  augmentRules: {
    patch: string;
    levels: number[];
    cards: number;
    rerollsPerSlot: number;
    /** By rarity (Silver, Gold, Prismatic). */
    odds: Record<string, { pool: number; offer: number; withRerolls: number }>;
    grantedItems: {
      id: number;
      name: string;
      how: string;
      icon: string;
      augmentId: number;
      augment: string;
      augmentTier: string;
    }[];
    selectionAugments: (GuideAugmentRef & { text: string })[];
    goldenReroll: { name: string; text: string; icon: string };
    unlocks: Record<string, unknown>;
  };
  champSelect: {
    runes: boolean;
    keystoneAugments: (GuideAugmentRef & { text: string; runes: string[] })[];
    notInMayhem: string[];
  };
  rivalQuests: { key: string; name: string; champions: { id: number; name: string; icon: string; text: string }[] }[];
  fallbackAugments: { tier: string; augments: GuideAugmentRef[] }[];
  /** The current Mayhem progression track, when the client lists one (build_track). */
  track: GuideTrack | null;
  story: { date: string; text: string }[];
}

interface GuideTrack {
  name: string;
  start: string;
  end: string;
  size: number;
  levels: {
    level: number;
    icon: string | null;
    kind: "Augment" | "Emote" | "Icon" | "Title" | "Reward";
    name: string;
    augmentId?: number | null;
    tier?: string | null;
    xp?: number;
    note?: string;
  }[];
  /** From the official track's numbers, when the live track matches them (official_track). */
  totalXp?: number;
  objectives?: { text: string; xp: number; per: string }[];
  guaranteed?: string;
}

// ---------------------------------------------------------------- guide/history.js

type GuideHistoryValue = number | string | number[] | null;

interface GuideHistory {
  from: string;
  to: string;
  startPool: number;
  pool: number;
  augments: Record<string, { name: string; icon: string | null; tier: string }>;
  patches: {
    patch: string;
    added: string[];
    removed: string[];
    changed: { id: string; changes: { name: string; old: GuideHistoryValue; new: GuideHistoryValue }[] }[];
  }[];
}

// ---------------------------------------------------------------- champions/data.js (champions/build_data.py)

/** An item set's games: share of players who built it, and their win rate. */
interface ChampItemSet {
  items: number[];
  pick: number;
  win: number;
}

interface ChampAugmentPick {
  id: number;
  pick: number;
  grade: string;
}

interface ChampData {
  id: number;
  alias: string;
  name: string;
  title: string;
  roles: string[];
  icon: string;
  splash: string;
  tile: string;
  /** Per-level values are [base, growth]. */
  stats: {
    hp: number[];
    hp5: number[];
    ad: number[];
    as: number[];
    armor: number[];
    mr: number[];
    range: number;
    ms: number;
    resource?: { kind: string; base: number[]; regen: number[] };
  };
  abilities: { slot: string; name: string; icon: string; text: string; cooldown?: number[]; cc?: string }[];
  /** Mayhem's changes to this champion's numbers. */
  mayhem: { slot: string; name: string; rift: number[]; mayhem: number[] }[];
  tier: { rank: number; of: number; winRate: number; pickRate: number; damage: number; tank: number };
  builds: {
    date: string;
    start: ChampItemSet[];
    boots: ChampItemSet[];
    first: ChampItemSet[];
    core: ChampItemSet[];
    full: ChampItemSet[];
    augments: Record<string, ChampAugmentPick[]>;
    skills: { max: string; pick: number; win: number; orders: { levels: string; pick: number; win: number }[] }[];
    mates: { id: number; win: number; pick: number }[];
    styles: {
      style: string;
      label: string;
      share: number;
      win: number;
      core: ChampItemSet[];
      full: ChampItemSet[];
      items: number[];
      augments: number[];
    }[];
  };
}

interface ChampsData {
  patch: string;
  champions: ChampData[];
  items: Record<string, { name: string; icon: string }>;
  augments: Record<string, { name: string; icon: string; tier: string }>;
}

// ---------------------------------------------------------------- globals

interface Window {
  I18N: InfoI18n;
  GUIDE_DATA: GuideData;
  GUIDE_HISTORY: GuideHistory;
  CHAMPS_DATA: ChampsData;
  /** Mayhem's per-champion balance changes (damage_dealt, damage_taken, tenacity...) as shares, by alias. */
  CHAMPS_MODIFIERS: Record<string, Record<string, number>>;
  /** Region, roles and difficulty from the champion's official profile, by alias. */
  CHAMPS_PROFILE: Record<string, { region: string | null; roles: string[]; difficulty: string }>;
}

declare var I18N: InfoI18n;
