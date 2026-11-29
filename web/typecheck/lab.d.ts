// Types for the Lab pages in tools/fun/ (The Kitchen and the Infinite calculators). Each page is plain scripts that
// share globals: ../i18n.js sets LabI18n, data.js sets window.<CHAMP>_DATA (written by build_data.py), calc.js sets
// <Champ>Calc (also require()d by tests/data/test_data_lab_tools.py), app.js draws the page. tsc checks the data files
// against these shapes too, so a renamed or missing field fails the type check instead of showing NaN on the page.

// ---------------------------------------------------------------- i18n.js

interface LabI18nApi {
  lang: string;
  /** English text (a key in i18n/<code>.json) in the page's language, with {name} placeholders filled from `v`. */
  t(s: string, v?: Record<string, string | number>): string;
  /** Official name in the page's language; `fallback` when there is none. */
  name(kind: "champions" | "items" | "augments", id: string | number | null | undefined, fallback: string): string;
  date(iso: string, opts?: Intl.DateTimeFormatOptions): string;
  num(n: number, opts?: Intl.NumberFormatOptions): string;
  /** Runs fn once the dictionaries are in (straight away in English). */
  ready(fn: () => void): void;
}

// ---------------------------------------------------------------- shared calculator data (build_data.py)

interface LabSpell {
  name: string;
  icon: string;
  /** Seconds per rank. */
  cooldown: number[];
  /** Mana per rank (champions that use mana). */
  mana?: number[];
  castTime: number;
}

/** An ability that costs mana. */
type LabManaSpell = LabSpell & { mana: number[] };

interface LabAugment {
  key: string;
  id: number;
  name: string;
  tier: string;
  icon: string;
  /** The augment's numbers from the game files, by their in-game name (e.g. RefundPercent). */
  values: Record<string, number>;
  /** Formulas from the game files, by name. Empty for augments the page reads only `values` from. */
  calcs: Record<string, LabLevelCalc | LabManaCalc>;
  text: string;
}

/** A number that grows from level 1 to 18. */
interface LabLevelCalc {
  lvl1: number;
  lvl18: number;
}

/** flat + manaRatio x (bonus or total) mana, times multiplier. */
interface LabManaCalc {
  flat: number;
  manaRatio: number;
  bonusOnly: boolean;
  multiplier: number;
}

interface LabItem {
  id: number;
  name: string;
  price: number;
  icon: string;
  haste: number;
  limitGroups: string[];
}

interface LabCalcData<Champion> {
  patch: string;
  /** "latest" (live) or "pbe". */
  channel: string;
  champion: Champion;
  augments: LabAugment[];
}

/** Base mana and regen, for the calculators that track mana. */
interface LabManaStats {
  baseMana: number;
  manaPerLevel: number;
  manaRegen: number;
  manaRegenPerLevel: number;
}

// ---------------------------------------------------------------- Infinite Ashe

interface AsheData extends LabCalcData<{
  name: string;
  icon: string;
  spells: {
    W: LabSpell;
    E: LabSpell & { charges: number; recharge: number[] };
    R: LabSpell;
  };
}> {
  items: (LabItem & { ultHaste: number })[];
}

// ---------------------------------------------------------------- Infinite Graves

type GravesData = LabCalcData<LabManaStats & {
  name: string;
  icon: string;
  spells: {
    Q: LabManaSpell;
    W: LabManaSpell;
    E: LabManaSpell & { cutPerPellet: number; armorPerStack: number[]; maxStacks: number; stackTime: number };
    R: LabManaSpell;
  };
  attack: {
    baseAS: number;
    ratioAS: number;
    pellets: number;
    critPellets: number;
    reload2: number;
    reloadCap: number;
    reloadCapBonusAS: number;
  };
}>;

// ---------------------------------------------------------------- Infinite Karma

type KarmaData = LabCalcData<LabManaStats & {
  name: string;
  icon: string;
  spells: { Q: LabManaSpell; W: LabManaSpell; E: LabManaSpell; R: LabManaSpell };
  passiveCut: number;
  soulflareDelay: number;
  tether: number;
}>;

// ---------------------------------------------------------------- Infinite Zilean

type ZileanData = LabCalcData<LabManaStats & {
  name: string;
  icon: string;
  spells: { Q: LabManaSpell; W: LabManaSpell & { reduction: number }; E: LabManaSpell };
}>;

// ---------------------------------------------------------------- Infinite Ryze

interface RyzeSpell {
  base: number[];
  apRatio: number;
  bonusManaRatio: number;
  cooldown: number[];
  mana: number[];
  castTime: number;
}

interface RyzeData extends LabCalcData<{
  name: string;
  icon: string;
  baseHP: number;
  hpPerLevel: number;
  baseMana: number;
  manaPerLevel: number;
  passiveManaPctPer100AP: number;
  passiveAPStep: number;
  spells: { Q: RyzeSpell; W: RyzeSpell; E: RyzeSpell };
}> {
  items: (LabItem & {
    ap: number;
    mana: number;
    hp: number;
    values: Record<string, number>;
    calcs: Record<string, LabManaCalc>;
    text: string;
  })[];
}

// ---------------------------------------------------------------- The Kitchen (cook-builds/)

interface CookAugment {
  name: string;
  id: number;
  rarity: string;
  text: string;
  core: boolean;
  icon: string;
  win_rate: number | null;
  pick_rate: number | null;
  win_rank: number | null;
  best_champions: string[];
  champion_is_best: boolean;
}

interface CookBuild {
  id: string;
  champion: string;
  title: string;
  tagline: string;
  augments: CookAugment[];
  /** How many of `augments` are the core. */
  core: number;
  /** Simulator item keys, in buy order. */
  items: string[];
  why: string;
  play: string;
  chef: string;
  menu?: string;
  champion_name: string;
  item_ids: number[];
  champion_icon: string;
  champion_win_rate: number;
  champion_pick_rate: number;
  champion_win_rank: number;
  core_win_rate: number;
  tier: string;
  core_usual: number;
  core_pick_rate: number;
  sim: {
    dps: number;
    survival: number;
    best_dps: number;
    best_survival: number;
    pct_of_best: number;
    best_items: string[];
    best_augments: string[];
    items_not_modeled: string[];
    whole_build: boolean;
  };
  /** Steps of the game plan: [title, text]. */
  how?: string[][];
}

interface CookData {
  meta: {
    cn_augment_date: string;
    cn_champion_date: string;
    champion_count: number;
    augment_count: number;
    generated: string;
    /** Simulator item key → icon path. */
    item_icons: Record<string, string>;
    /** [key, name] per champion. */
    champions: string[][];
  };
  builds: CookBuild[];
}

/** This week's Chef Special (chef.js). */
interface CookChef {
  id: string;
  title: string;
  champion: string;
  champion_name: string;
  chef: string;
  count: number;
}

// ---------------------------------------------------------------- globals

interface Window {
  LabI18n: LabI18nApi;
  ASHE_DATA: AsheData;
  GRAVES_DATA: GravesData;
  KARMA_DATA: KarmaData;
  RYZE_DATA: RyzeData;
  ZILEAN_DATA: ZileanData;
  COOK_DATA: CookData;
  COOK_CHEF: CookChef;
  /** Only in the local preview (build_preview.py): icon path → inlined copy. */
  COOK_ICONS?: Record<string, string>;
}

declare var LabI18n: LabI18nApi;
declare var AsheCalc: typeof import("../../tools/fun/ashe-calculator/calc.js");
declare var GravesCalc: typeof import("../../tools/fun/graves-calculator/calc.js");
declare var KarmaCalc: typeof import("../../tools/fun/karma-calculator/calc.js");
declare var RyzeCalc: typeof import("../../tools/fun/ryze-calculator/calc.js");
declare var ZileanCalc: typeof import("../../tools/fun/zilean-calculator/calc.js");
/** The calc files also export their functions to Node (tests/data/test_data_lab_tools.py). */
declare var module: { exports: unknown } | undefined;

// ---------------------------------------------------------------- calculator builds (the page's settings, also the URL hash)

interface AsheBuild {
  rRank: number;
  eRank: number;
  /** 0 = Volley not learned. */
  wRank: number;
  haste: number;
  ultHaste: number;
  augments: string[];
  attackSpeed: number;
  castW: boolean;
  onlyOnCooldown: boolean;
  /** Tests and research only: cast time override, cooldowns on press, refunds not carried into the next charge. */
  castTime?: number;
  cdAfterCast?: boolean;
  carryRefund?: boolean;
}

interface ZileanBuild {
  qRank: number;
  wRank: number;
  eRank: number;
  haste: number;
  augments: string[];
  castE: boolean;
  /** Chronoshift is on cooldown, so Archmage can pick it. */
  rOnCooldown: boolean;
  /** 0 = level-18 base. */
  maxMana?: number;
  /** -1 = level-18 base. */
  regen5?: number;
}

interface KarmaBuild {
  qRank: number;
  wRank: number;
  eRank: number;
  rRank: number;
  haste: number;
  ultHaste?: number;
  augments: string[];
  /** Enemies each Q and Soulflare hit. */
  qTargets: number;
  flareTargets: number;
  tetherHolds: boolean;
  castE?: boolean;
  attackSpeed?: number;
  /** 0 = level-18 base. */
  maxMana?: number;
  /** -1 = level-18 base. */
  regen5?: number;
}

interface GravesBuild {
  qRank: number;
  wRank: number;
  eRank: number;
  rRank: number;
  haste: number;
  attackSpeed: number;
  /** Crit chance, 0-1. */
  crit: number;
  /** Pellets of each shot that hit (1-4). */
  pellets: number;
  /** Enemy champions the pellets are spread over. */
  targets: number;
  castQ: boolean;
  castW: boolean;
  castR: boolean;
  augments: string[];
  /** 0 = level-18 base. */
  maxMana?: number;
  /** -1 = level-18 base. */
  regen5?: number;
}

/** Stack counts and toggles for Ryze's items and augments; a missing one takes its default. */
interface RyzeOpts {
  rodStacks?: number;
  glory?: number;
  blackfireTargets?: number;
  actualizerOn?: boolean;
  madLarge?: boolean;
  evilStacks?: number;
  evilSecond?: boolean;
  doubleTimeStacks?: number;
  dualityStacks?: number;
  slapStacks?: number;
  shielded?: boolean;
  juggernaut?: boolean;
}

interface RyzeBuild {
  level: number;
  /** Item ids. */
  items: number[];
  augments: string[];
  opts?: RyzeOpts;
  /** Stats from outside the items (stat anvils and the like). */
  extra?: { ap?: number; mana?: number; hp?: number };
}

/** A stack or toggle row, shown when its item or augment is picked. */
type RyzeOption = { label: string; item?: number; aug?: string } & (
  | { key: LabKeysOf<RyzeOpts, number>; type: "number"; def: number; max?: number }
  | { key: LabKeysOf<RyzeOpts, boolean>; type: "check"; def: boolean }
);

/** Options for compute(): fights to average and their length. */
interface LabRunOpts {
  runs?: number;
  minutes?: number;
  /** false: skip the mana run (charts and thresholds). */
  mana?: boolean;
}

// ---------------------------------------------------------------- page helpers (each app.js has its own el() and $())

/** Attributes for el(): `on` is the click handler; false, null and undefined leave the attribute out, true sets it empty. */
type LabAttrs = { on?: (e: MouseEvent) => void } & Record<string, string | number | boolean | null | undefined | ((e: MouseEvent) => void)>;

/** The keys of B whose values are V (number settings, on/off settings). */
type LabKeysOf<B, V> = { [K in keyof B]-?: V extends NonNullable<B[K]> ? K : never }[keyof B];

/** A setting row under the augments: a number box or a checkbox, shown only with `aug` (when set). */
type LabOption<B> = { label: string; aug?: string } & (
  /** `def` is the value shown while the setting is left at its "base" value (0 or -1). */
  /** `scale`: the box shows the value times this (a 0-1 share as a percentage). */
  | { key: LabKeysOf<B, number>; type: "number"; step: number; max: number; def?: () => number; scale?: number }
  | { key: LabKeysOf<B, boolean>; type: "check" }
);

/** A setting saved in the URL hash, in order (the augments come last). */
type LabHashField<B> = Exclude<keyof B, "augments">;
/** A build seen as plain fields, for load() to fill the hash fields one by one. */
type LabFields<B> = { [K in keyof B]: unknown };

/** An approved community build from /api/kitchen/community (web/src/lib/kitchen.ts view()). */
interface KitchenCommunityBuild {
  id: string;
  champion: string;
  championName: string;
  items: { id: number; name: string }[];
  augments: { id: number; name: string }[];
  title: string;
  description: string;
  created: string;
  /** The sender's display name; null when they have none. */
  by?: string | null;
}

/** /data/kitchen-checks.json: per build id, the augments the champion may not be offered this patch. */
type KitchenChecks = Record<string, { augments: { id: number | null; name: string }[] }>;
