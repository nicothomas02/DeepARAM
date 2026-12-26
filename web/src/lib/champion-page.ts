import "server-only";
import { readFileSync } from "node:fs";
import championIds from "@/data/champion-ids.json";
import augmentNames from "@/data/augment-names.json";
import cardSlotSwaps from "@/data/card-slot-swaps.json";
import styleTabSimData from "@/data/style-tab-sim.json";
import bootsVeto from "@/data/boots-veto.json";
import itemBuySlot from "@/data/item-buy-slot.json";
import itemSlotLead from "@/data/item-slot-lead.json";
import { liveWithChange } from "./champions";
import { swapPath } from "./style-path";
import { FIT } from "./deepscore";
import { clashWith, withoutClashes } from "./item-limits";
import { alongCore, bestRow, clearRow, buildOrder, canLead, gamesOf, ITEM_FOLLOWING, laterItems, clearlyBetter, offClassSituational, leading, MIN_FOLLOWING, MIN_GAMES, scoreRows, sameStyle, situational, skipsBoots, slotItems, fullPicks, realFullPicks, boughtForm, hasFollowing, type ItemRow, type Pooled, type Rated, type SlotCounts } from "./card-score";

export { bestRow, buildOrder, scoreRows, type ItemRow, type Rated };
import { SIMULATOR_IN_STATS } from "./sim-policy";
import { woundsFit, type Situation } from "./situations";
import { championTraits } from "./why-best";
import { buyingOrder, type OrderedRow, restOfBuild, rushParts, startFirst, starterFits, styleCores, tiedWith, upgradeSwaps } from "./build-plan";
import { augmentSwaps, type AugmentSwap } from "./augment-swaps";
import { mustHave, rolePair, scoreBeats, STACKING, TO_AD, TO_AP, TYPE_MIN } from "./engine/build-engine";
import itemSubstitutes from "@/data/item-substitutes.json";
import { damageTypes } from "./damage-types";

import { orderedCores } from "./champion-history";
import {
  ITEM_TIERS,
  itemClasses,
  itemParts,
  itemRecipe,
  itemRoles,
  labelRoles,
  itemDescription,
  itemSituation,
  itemTier,
  ranked,
  items,
  rewardItems,
  transformsInto,
} from "./items";
import { repoHas, repoPath, readRepoJson } from "./repo-data";
import { aramhexHistory } from "./aramhex-real";
import { matesOf, type Mate } from "./duos";
import { MIN_PAIR_PICK } from "./duo-pick";
import { officialStyleLabels } from "./build-tags";
import { skillOrders } from "./skill-orders";
import { archmageRoutes, ASHE, type ArchmageRoute } from "./archmage-route";

// What each item gives (damage-types kinds), read once: the same for every champion.
let kindsCache: Record<string, string[]> | null = null;
const itemKinds = () => (kindsCache ??= damageTypes().items);

// The ranked tables on a champion page (/champions/<Alias>): skill orders, item paths, augments,
// teammates, Mayhem's ability changes and base stats. Every row with a win rate also carries its
// "win lift", the row's win rate minus the champion's own, so a build that beats the champion's
// average stands out. Data: data/cn/builds/<id>.json (builds), the Duos list (teammates, lib/duos.ts) and
// champions/data.js (ability changes, base stats, build styles).

const IDS = championIds as Record<string, number>;
const AUGS = augmentNames as Record<string, string>;
const RABADONS = 3089;

/** data/estimates/augment_free.json: champion id -> start | hold -> item -> [augment-driven share, win-rate points]. */
type AugmentFree = Record<string, Record<"start" | "hold", Record<string, [number, number]>>>;
let augmentFreeCache: AugmentFree | null | undefined;
/** situationOffset (hidden-issue sweep 2026-12-14, Nico "Fix all these", default "apply the anti-heal selection offset
 *  to DeepScore"): anti-heal is bought into harder games (enemy healers and shields), so its win rate reads lower than
 *  the item is worth. An item that applies Wounds (its shop text) takes the selection-bias scan's clear offset
 *  (research/selection-bias/item-situation-offsets-clear.json: shift z >= 3, or >= 2 with both archive halves
 *  agreeing), in win-rate points, on its win rate before its DeepScore, as the engine's real lead already does
 *  (research/calibration/real_lead.py): Morellonomicon +2.0, Mortal Reminder +2.1, Thornmail +1.9. Shown win rates
 *  stay the real ones. Since 2026-12-14 (card default "Yes, all measured items", one general rule rather than an
 *  anti-heal exception) every item in that file takes its offset: also Randuin's +3.6 (bought into crit teams), Blade of
 *  the Ruined King +1.4 (into tanks) and Rabadon's -0.9 (bought when ahead). */
const SITUATION = (readRepoJson<{ offsets: Record<string, { offset: number }> }>("research/selection-bias/item-situation-offsets-clear.json")?.offsets ?? {}) as Record<string, { offset: number }>;
export const situationOffset = (item: number): number => SITUATION[String(item % 10000)]?.offset ?? 0;
const augmentFreeOf = (id: number) =>
  (augmentFreeCache === undefined
    ? (augmentFreeCache = readRepoJson<{ champions: AugmentFree }>("data/estimates/augment_free.json")?.champions ?? null)
    : augmentFreeCache)?.[String(id)];

/** Every player's gold at 0:00 in the owner's archive (1,245 games, all patches). */
export const STARTING_GOLD = 1400;

/** The first-item start fallback needs this many archive players rushing the item, and this many on the start itself
 *  (chosen lines, flagged to Nico 2026-11-24). */
const MIN_FIRST_ITEM_PLAYERS = 20;
const MIN_FIRST_ITEM_START = 5;

// A pair only counts as a teammate once it shows up in at least MIN_PAIR_PICK of games (lib/duo-pick.ts, shared with the Duos tab).
export { MIN_PAIR_PICK };

/** games: real games behind the row when the source has them (AramHex rows, data/aramhex/merge.py). */
/** augment: on a starting row, the augment whose first-screen picks explain most of its games (augment_share, at least
 *  half; data/aramhex/merge.py mark_augment_starts); such a start never leads the card. */
type Raw = { items: number[]; pick_rate: number; win_rate?: number; games?: number; pooled?: { win_rate: number; games: number; patches: number }; augment?: number; augment_share?: number; earlier?: string; ordered?: boolean };
type Builds = {
  /** The AramHex patch the real counts come from (data/aramhex/merge.py). */
  aramhex_patch?: string;
  /** Set when the cores are an earlier AramHex patch's own (the live patch carried them over). */
  core_patch?: string;
  items?: Partial<
    Record<"starting" | "boots" | "core" | "other" | "full_builds", Raw[]>
  >;
  /** augment id -> the start its first-screen pickers switch to (data/aramhex/merge.py mark_augment_starts). */
  augment_starts?: Record<string, number[]>;
  skills?: {
    max_order: string[];
    pick_rate: number;
    win_rate: number;
    orders?: { order: string[] }[];
  }[];
  augments?: Record<
    string,
    { id: number; pick_rate: number; grade?: string; win_rate?: number; games?: number; pooled?: { win_rate: number; games: number; patches: number } }[]
  >;
  /** Blocks that stopped updating (data/cn/builds.py), and ones rebuilt from the six-item builds. */
  stale?: string[];
  derived?: string[];
};


/** Tear of the Goddess. */
const TEAR = 3070;
/** An earlier core still holds when each of its items is in at least this share of today's six-item builds. */
const EARLIER_CORE_SUPPORT = 0.5;
/** A starter can lead the card with MIN_FOLLOWING of the most common start's pick rate, or this many real games:
 *  starts with real game counts are shrunk by their own noise, and a rare start's lead held up on the next patch as
 *  well as a common one's (101 history 16.20-16.23). Nico, 2026-11-21: allow overlooked starters (Guardian's Blade on Zeri). */
const START_MIN_GAMES = 2000;
/** feedSample: win rates that are exact fractions of at most this many games mark a tiny feed sample. */
const SMALL_SAMPLE = 40;
/** feedSample: the share of a champion's six-item builds that must be such fractions (by chance: about 1 in 10). */
const SMALL_SHARE = 0.8;

/** One build style on the card: its own core, start, later and situational items, and its augments (estimated). */
/** A switched build uses the champion's own items with at least this many games (the situational-item floor). */
export const OWN_ITEM_MIN = 1000;
/** ...and at least this share of the champion's games (Nico chose 2026-11-29, rules audit row 3): for items with
 *  1,000+ games, holders win 2.6 pts less than the champion when the item is under 0.5% of its games, 1.4 less at
 *  0.5-1%, about even at 10%+ (AramHex 16.23, 6,310 champion-item rows; correlated, not causal). Ezreal's Runaan's
 *  (1,610 games, 0.3%) no longer counts as his own. */
export const OWN_ITEM_SHARE = 0.005;

export type BuildOption = {
  style: string;
  /** Share of the champion's games: its style's share of their legendary buys (a niche build's own share of games). */
  share: number;
  games: number;
  winRate: number;
  deepScore: number;
  /** The card's own best build (the one the rest of the page shows) rather than the style's summary. */
  main: boolean;
  /** A niche build (data/estimates/niche_builds.json, Nico 2026-11-24): rare, its items win clearly more; estimated.
   *  Not the default, unless it contends. `triggers`: augments that unlock it (the apps switch to it when you take one). */
  niche?: boolean;
  triggers?: number[];
  /** A niche or played style that took the default (styleContender, STYLE_CONTEND_SHARE): first tab, Recommended,
   *  and the apps' build. */
  contends?: boolean;
  /** A style real players build however it does (niche_builds.json `played`, Nico 2026-12-05: "AP Zeri ... should still
   *  have tab to show it's a thing"): a page tab only, after every other tab; the apps don't get it. */
  played?: boolean;
  /** A played variant (data/estimates/played_variants.json, Nico 2026-12-06): a style `base` built around one
   *  off-style item, `variant` (Yunara's on-hit build around Sword of the Blossoming Dawn). Page tab only, few games,
   *  its path exactly the listed items. */
  base?: string;
  variant?: number;
  /** Why the variant works, and the simulator's cost and gain against the usual build (shown on hover). */
  reason?: string;
  sim?: { damage: number; healing: number; vs: { damage: number; healing: number } };
  core: ItemRow;
  /** The style its core's items read as (pathStyle), which its tab names: a style's players can build another style's
   *  items (Ornn's Fighter players' core is Heartsteel, Bloodmail, Unending Despair; page review 2026-12-05). */
  itemStyle: string | null;
  start: ItemRow | null;
  situational: SituationRow[];
  /** Items to swap in once you take certain augments (lib/augment-swaps.ts augmentSwaps). */
  augmentSwaps: AugmentSwap[];
  rush: number[];
  /** Augments whose official build tags fit the style (or have none), most picked first: estimated. */
  augments: number[];
  /** The style's own skill orders (lib/skill-orders.ts) when it has enough players, else the champion's. */
  skills: SkillRow[];
  /** AP Ashe: the haste routes for Archmage's E <-> R loop (lib/archmage-route.ts), estimated. */
  archmage?: ArchmageRoute[];
};
type Archetype = {
  style: string;
  share: number;
  games: number;
  win_rate: number;
  starters?: number[];
  core?: number[];
  boots?: number[];
  later?: number[];
  augments?: Record<string, number[]>;
  /** data/estimates/niche_builds.json: few players build it but its items clearly win more (estimated). */
  niche?: boolean;
  /** Niche builds: augments after which players build this style clearly more (the apps switch on them). */
  triggers?: number[];
  /** A style real players build whatever its win rate (page tab only). */
  played?: boolean;
  /** data/estimates/played_variants.json: a usual style around one off-style item (BuildOption base, variant). */
  base?: string;
  variant?: number;
  reason?: string;
  sim?: { damage: number; healing: number; vs: { damage: number; healing: number } };
};

type BootsTiming = { champions: Record<string, Record<string, Record<string, number>>> };
/** data/estimates/boots_slot.json: per champion [core items bought before the boots or null, boots buyers]. */
type BootsSlots = { champions: Record<string, [number | null, number]>; all: number };
/** The options for one item slot after the core (4th, 5th, 6th), best DeepScore first. */
/** A situation the champion's items answer, with its best items (lib/card-score.ts situational). */
export type SituationRow = { situation: Situation; options: ItemRow[] };
export type SkillRow = Rated & { max: string[]; levels: string[] };
export type AugmentRow = {
  id: number;
  name: string;
  rarity: "prismatic" | "gold" | "silver";
  pickRate: number;
  /** The feed's letter grade for this augment on this champion (S, A, B, C), when it has one. */
  grade?: string;
  /** Real win rate and games with the augment on this champion, when the data has them (AramHex). Never shown
   *  raw on the site (augment win rates stay hidden, PR #551); they feed DeepScore. */
  winRate?: number;
  games?: number;
  /** The same with earlier patches pooled in where nothing changed (data/aramhex/common.py pool): win rate, the
   *  games its precision is worth, and how many patches it spans. DeepScore ranks on this by default. */
  pooled?: { winRate: number; games: number; patches: number };
  /** The game's own build tags, as style names (lib/build-tags.ts). */
  tags: string[];
};
export type { Mate };
export type Change = {
  slot: string;
  name: string;
  ability: string;
  icon?: string;
  rift: number[];
  mayhem: number[];
};
export type BaseStats = {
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
export type Style = {
  label: string;
  share: number;
  winRate: number;
  lift: number;
  games?: number;
};

export type ChampionPage = {
  winRate: number;
  /** Of the champion's finished-item buys of one damage type (pick rates over AramHex's item list), the share that is
   *  AP and AD: whether its players build a type at all, for the apps' build switch (engine ownedReplan). */
  typeShare: { ap: number; ad: number };
  /** Share of the champion's styled legendary buys per build style (crit, onhit, lethality, ap, fighter). */
  styleShare: Record<string, number>;
  /** Share of ALL the champion's legendary buys that are crit items: styleShare's denominator is only styled buys,
   *  so for tanks it is a handful of picks (K'Sante crit 67%); this one says whether its players build crit at all. */
  critShare: number;
  /** The champion's own legendaries with OWN_ITEM_MIN+ games and OWN_ITEM_SHARE+ of its games: [item id, games], most bought first (engine ownStyleBuild). */
  bought: [number, number][];
  skills: SkillRow[];
  starting: ItemRow[];
  /** The starter the top card shows: the best that builds into the best core, else none. */
  cardStart: ItemRow | null;
  /** The card's start when another item of its path is bought first, where that start differs (startsByFirst). The
   *  Recommended path has its own. */
  startByFirst: { first: number; start: ItemRow }[];
  /** A Tear start wins more than any start without it, beyond noise: Tear can start a build no item of which is made from it. */
  earlyMana: boolean;
  /** Empty when the champion skips boots (lib/card-score.ts skipsBoots). */
  /** Each build style's share of the champion's styled legendary buys, each buy split across its item's styles (adds
   *  up to 1): the build tabs' play shares (lib/tab-shares.ts). Page only. */
  styleSplit: Record<string, number>;
  boots: ItemRow[];
  core: ItemRow[];
  full: ItemRow[];
  items: ItemRow[];
  /**
   * Items players built on the previous AramHex patch that this patch doesn't list yet (under 100 games so far), so the
   * All items list isn't cut short early in a patch (Nico, 2026-11-24: other sites list many more items). Shown
   * without a DeepScore, tagged with their patch; they never lead or join the build.
   */
  earlierItems: ItemRow[];
  earlierPatch: string | null;
  /** Items to swap in after the core, by situation (vs healing, vs burst...). */
  situational: SituationRow[];
  /** One entry per real build style when the champion has two (lib/build-plan.ts styleCores), else empty. */
  buildStyles: { style: string; core: ItemRow; situational: SituationRow[]; rush: number[] }[];
  /**
   * The champion's builds by style when it has two or more (crit and AP Ashe; data/estimates/build_archetypes.json),
   * best DeepScore first, else empty. The card switches everything it can between them (Nico, 2026-11-21).
   */
  builds: BuildOption[];
  /** Components to rush for the best core's first item. */
  rush: number[];
  /** The card's core before its play-rate balance swaps (coreSwaps), as players build it; null when no swap applied.
   *  The champion page's Most popular tab. */
  popular: ItemRow | null;
  /** The champion page card's Recommended path (Nico 2026-12-04: "default page should be deep recommended"): the
   *  balanced core[0], or a core that beats it on DeepScore; null when it would match Most popular. Its own start,
   *  situational items, rush and augment swaps. */
  recommended: { core: ItemRow; start: ItemRow | null; startByFirst: { first: number; start: ItemRow }[]; situational: SituationRow[]; rush: number[]; augmentSwaps: AugmentSwap[]; style: string | null } | null;
  /** The main card path's (core[0]) build style by its items (pathStyle), for the build tab's icon. */
  coreStyle: string | null;
  /** The Most popular tab's style, from the items of the core as players build it (popular, else core[0]). */
  popularStyle: string | null;
  /** Augments the champion takes that upgrade one of its items: with it, buy that item first. */
  swaps: { augment: number; item: number }[];
  /** Items to swap in once you take certain augments (Upgrade augments, build-changing ones), for the main core. */
  augmentSwaps: AugmentSwap[];
  /** The start players who take an augment first switch to (Upgrade Stormsurge: Hextech Alternator), estimated from
   *  the archive (data/aramhex/merge.py mark_augment_starts); the apps switch to it once that augment is the first. */
  augmentStarts: { augment: number; items: number[]; toward: number | null }[];
  /** Starts above the starting gold (Debonair, Upgrade augments' gold), best first, with their cost. */
  richStarts: { items: number[]; cost: number }[];
  augments: AugmentRow[];
  mates: Mate[];
  styles: Style[];
  changes: Change[];
  modifiers: Record<string, number>;
  stats: BaseStats | null;
  /** Always false since skill orders come from real level-ups (lib/skill-orders.ts); kept for the page's note. */
  skillsStale: boolean;
  /** The core rows come from the feed's last own cores (tear builds the six-item builds can't show). */
  coreFromEarlier: boolean;
  /** Core builds come from the six-item builds, so their order is estimated. */
  coreDerived: boolean;
  /**
   * Too few games so far in the builds' window: core, full builds and single items blend in the previous
   * window's builds, moved for the patch's changes (data/estimates/early_builds.json).
   */
  buildsEstimated: boolean;
  /** Names and icons of every item the tables show. */
  itemInfo: Record<number, { name: string; icon?: string }>;
};

type ClientChamp = {
  alias: string;
  stats?: BaseStats;
  abilities?: { slot: string; name: string; icon?: string }[];
  mayhem?: { slot: string; name: string; rift: number[]; mayhem: number[] }[];
  builds?: { styles?: { label: string; share: number; win: number }[] };
};

// champions/data.js and modifiers.js are the champion tab's own files: a `window.X = {...};` assignment each.
const loaded = new Map<string, unknown>();
export function windowJson<T>(rel: string): T | null {
  if (!loaded.has(rel)) {
    let v: unknown = null;
    if (repoHas(rel)) {
      const text = readFileSync(repoPath(rel), "utf8");
      v = JSON.parse(
        text
          .slice(text.indexOf("=") + 1)
          .trim()
          .replace(/;\s*$/, ""),
      );
    }
    loaded.set(rel, v);
  }
  return loaded.get(rel) as T | null;
}

const RARITIES = ["prismatic", "gold", "silver"] as const;

/** An item's build styles from its simulator roles (research/type-switch/style_cutoff.py uses the same split). */
export function itemStyles(ro: string[]): string[] {
  const r = new Set(ro), out: string[] = [];
  if (r.has("crit")) out.push("crit");
  if (r.has("onhit") || r.has("ap_onhit")) out.push("onhit");
  if (r.has("lethality")) out.push("lethality");
  if (r.has("ap") || r.has("ap_onhit") || r.has("ap_tank")) out.push("ap");
  // bruiser counts as AD, as in data/estimates/build_archetypes.py (champion study 2026-11-28: Sundered Sky, Sterak's
  // Gage and Overlord's Bloodmail held no style, so AD bruisers' fighter share left them out)
  if ((r.has("ad") || r.has("ability_ad") || r.has("bruiser")) && !r.has("crit") && !r.has("lethality") && !r.has("onhit")) out.push("fighter");
  return out;
}

/** The build styles an item counts toward on a build card: its damage styles, plus tank and enchanter. */
export function buildStyles(ro: string[]): string[] {
  const r = new Set(ro);
  return [...itemStyles(ro), ...(r.has("tank") || r.has("ap_tank") ? ["tank"] : []), ...(r.has("support") ? ["enchanter"] : [])];
}

/** The key a build tab is told apart by (buildTabStyles): the style it names, or a played variant's own style key. */
export function variantTabKey(b: Pick<BuildOption, "variant" | "style">, shown: string | null): string {
  return b.variant ? b.style : `${shown}`;
}

/**
 * The champion page's build style tabs, in order (`order`: indexes into builds), with the style each names. The first
 * is the card's own build (main). Each tab names the style of the path it opens on (pathStyle over tabPath; page review
 * 2026-12-05: Ornn's "Fighter" tab held Heartsteel, Bloodmail and Unending Despair; 2026-12-06: Yunara's Tank tab).
 * The Recommended path (p.recommended) opens on the main tab, which it names, unless its items read as another tab's
 * style: then it opens on that tab (`recAt`; Ashe's Recommended Yun Tal, Runaan's and Infinity Edge sat on her AP tab)
 * and the main tab keeps its players' path and name. A tab whose items read the same as another's is left out, so no two
 * tabs say "Tank" (a niche build neither); the main and Recommended tabs always stay, else the earlier one does. A
 * played variant (played_variants.json) never takes the Recommended path and is told apart by its own key.
 */
export function buildTabStyles(p: Pick<ChampionPage, "builds" | "recommended" | "popularStyle">): { order: number[]; mostPlayed: number; shown: (string | null)[]; recAt: number } {
  const b = p.builds;
  const main = Math.max(0, b.findIndex((x) => x.main));
  const all = b.map((_, i) => i);
  const first = p.recommended && b.length ? [main, ...all.filter((i) => i !== main)] : all;
  const mostPlayed = b.reduce((m, x, i) => (!x.niche && x.share > b[m].share ? i : m), 0);
  const rec = p.recommended?.style ?? null;
  const own = (i: number) => b[i].itemStyle ?? b[i].style;
  // the tab whose own items read as Recommended's style, when that isn't the main tab's (a usual style first)
  // (never a played variant's: its tab is its own path around its signature item, never the default; played_variants.json)
  const home = !p.recommended || !rec || rec === p.popularStyle ? -1
    : (first.find((i) => i !== main && !b[i].niche && own(i) === rec) ?? first.find((i) => i !== main && !b[i].variant && own(i) === rec) ?? -1);
  const recAt = p.recommended && b.length ? (home >= 0 ? home : main) : -1;
  const styleOf = (i: number) => (i === main && p.recommended ? (recAt === main ? rec : p.popularStyle) : own(i));
  // A tab that always stays: the main one, Recommended's, and Most popular without a Recommended path.
  const fixed = (i: number) => i === first[0] || i === recAt || (!p.recommended && i === mostPlayed);
  const beats = (j: number, i: number) => (fixed(j) !== fixed(i) ? fixed(j) : first.indexOf(j) < first.indexOf(i));
  // One tab per style (Nico 2026-12-06: "Show single best option for each champ build style"), niche ones too. A played
  // variant is its own tab (Nico 2026-12-06, "Own playstyle tab"; its tab shows its signature item), so it is told apart
  // by its own key (variantTabKey) and stays beside a tab of the style its items read as.
  const order = first.filter((i) => fixed(i) || !first.some((j) => j !== i && variantTabKey(b[j], styleOf(j)) === variantTabKey(b[i], styleOf(i)) && beats(j, i)));
  return { order, mostPlayed, shown: b.map((_, i) => styleOf(i)), recAt };
}

/**
 * The classes an item counts toward when a tab's name is checked against its items (Nico 2026-12-06: "only tank item in
 * 'tank' Yunara build is Titanic Hydra"): buildStyles, except that an AP item with some health (ap_tank: Liandry's,
 * Riftmaker, Rylai's, Bloodletter's) is AP only. Tank stays health and resist items (the simulator's tank role:
 * Sunfire, Heartsteel, Titanic Hydra, Sterak's...).
 */
export function labelStyles(ro: string[]): string[] {
  const r = new Set(ro);
  return [...itemStyles(ro), ...(r.has("tank") ? ["tank"] : []), ...(r.has("support") ? ["enchanter"] : [])];
}

/** A build path's items whose classes name it: the core then the full build's later picks, boots left out. */
export function tabPath(core: Pick<ItemRow, "items" | "full">): number[] {
  const ids = [...core.items, ...(core.full ?? []).map((r) => r.items[0])].filter((i, k, a) => a.indexOf(i) === k);
  return ids.filter((i) => itemTier(i) !== "boots");
}

/**
 * Does a tab's name fit its items (tabPath)? Each item counts toward its classes (labelStyles); the name fits when at
 * least half the items count toward it, or when it is the class most of them count toward (ties too) with two or more.
 * Nico 2026-12-06: "make sure builds match" (Yunara's projected Tank tab held one tank item of five).
 */
export function labelFits(style: string | null | undefined, items: number[], rolesOf: (id: number) => string[]): boolean {
  if (!style) return true;
  const n = classCounts(items, rolesOf);
  const mine = n.get(style) ?? 0;
  const top = Math.max(0, ...n.values());
  return mine * 2 >= items.length || (mine === top && mine >= 2);
}

function classCounts(items: number[], rolesOf: (id: number) => string[]): Map<string, number> {
  const n = new Map<string, number>();
  // An upgraded item (126697, Mayhem's own ids) counts as its base item when it has no roles of its own.
  const roles = (i: number) => (rolesOf(i).length ? rolesOf(i) : rolesOf(i % 10000));
  for (const i of items) for (const st of new Set(labelStyles(roles(i)))) n.set(st, (n.get(st) ?? 0) + 1);
  return n;
}

const PATH_STYLE_ORDER = ["crit", "onhit", "lethality", "ap", "fighter", "tank", "enchanter"];
/** A build path's style from its items (labelStyles per item): the style most of its items count toward, at least
 *  two of them; null when none does. Names the card's build tabs, with a small stat icon (Nico 2026-12-04). Pass the
 *  whole path the tab shows (tabPath), not only its core (2026-12-06: Briar's "Lethality" tab's six were mostly crit). */
export function pathStyle(items: number[], rolesOf: (id: number) => string[], prefer?: string): string | null {
  const n = classCounts(items, rolesOf);
  // On a tie, `prefer` (the style its players build) wins: AP on-hit items count toward both AP and on-hit, so
  // Kayle's on-hit path (Nashor's, Rageblade, Dusk and Dawn) and AP Vayne's (Dusk and Dawn, Nashor's, Gunblade) tie.
  const rank = (x: string) => (x === prefer ? -1 : PATH_STYLE_ORDER.indexOf(x));
  const best = [...n].filter(([, k]) => k >= 2).sort((x, y) => y[1] - x[1] || rank(x[0]) - rank(y[0]))[0];
  // Every AP on-hit item (Nashor's, Dusk and Dawn, Gunblade) is on-hit too, so on-hit outnumbers AP on any AP on-hit
  // path; AP is what sets such a path apart, so it is named AP while AP fits it (AP Vayne, Kayle). Only items whose
  // damage stats are mostly ability power count toward AP (labelRoles), so an on-hit path with Wit's End and Guinsoo's
  // stays on-hit.
  if (best?.[0] === "onhit" && labelFits("ap", items, rolesOf)) return "ap";
  return best ? best[0] : null;
}

/**
 * Card slot swaps (Nico 2026-12-04, "don't limit champs" and the top-10 audits: Irelia's Ravenous Hydra over Trinity
 * Force): a later option takes a 5th/6th card item's place where the champion's own players win clearly more with it
 * AND the simulator agrees (data/card-slot-swaps.json, research/card-slots). Only when the replacement is in the
 * champion's later pool, not already on the card, and in no limit group the build already holds.
 */
const BOOTS_VETO = (bootsVeto as { champions: Record<string, number[]> }).champions;
/** A style's boots must be bought at least this share as often as the champion's most bought pair (the archetypes'
 *  floor, data/estimates/build_archetypes.py BOOTS_FLOOR; Nico 2026-11-30). */
const BOOTS_FLOOR = 0.25;
/** The damage type a style's boots carry (items.ts itemRoles). */
const STYLE_TYPE_OF: Record<string, string> = { ap: "ap", enchanter: "ap", crit: "ad", onhit: "ad", lethality: "ad", fighter: "ad" };
const SLOT_SWAPS = (cardSlotSwaps as { champions: Record<string, Record<string, number>> }).champions;
export function slotSwaps<T extends ItemRow>(picks: T[], pool: T[], champId: number, core: number[] = []): T[] {
  const to = SLOT_SWAPS[String(champId)];
  if (!to) return picks;
  const base = (i: number) => i % 10000;
  const out = [...picks];
  out.forEach((r, i) => {
    const want = to[String(base(r.items[0]))];
    if (want === undefined || out.some((p) => base(p.items[0]) === want)) return;
    const alt = pool.find((x) => base(x.items[0]) === want);
    // never into a game limit group the core or another pick already holds (Amumu: Hollow Radiance next to Sunfire)
    const others = [...core, ...out.filter((_, j) => j !== i).map((p) => p.items[0])];
    if (alt && clashWith(alt.items[0], others) === undefined) out[i] = alt;
  });
  return out;
}

/**
 * The same swaps on the card's core (Nico 2026-12-04: "balance play rate with win rate, so if collector is popular but
 * not good show alternatives like Yun tal first"): only where the swapped core is one of the champion's real 3-item
 * cores (research/card-slots/slot_swaps_pairs.py), never into a limit group the core already holds.
 */
export function coreSwaps(items: number[], champId: number, idOf: (base: number) => number = (b) => b): number[] {
  const to = SLOT_SWAPS[String(champId)];
  if (!to) return items;
  const base = (i: number) => i % 10000;
  const out = [...items];
  out.forEach((i, k) => {
    const want = to[String(base(i))];
    if (want === undefined || out.some((x) => base(x) === want)) return;
    if (clashWith(idOf(want), out.filter((_, j) => j !== k)) === undefined) out[k] = idOf(want);
  });
  return out;
}

/**
 * rolePairs on the card (Nico's card 2026-12-10, "Block unless clearly better"; rule text in the build engine): a 4th-6th
 * pick that fills the same role as a core item or an earlier pick gives way to the first pool row that fits, unless
 * the champion's real games clearly favour it over that row. The app's engine applies the same rule to its path.
 */
export function rolePairPicks<T extends ItemRow>(alias: string, picks: T[], pool: T[], core: number[] = [], slots?: { items: T[] }[]): T[] {
  const subs = (itemSubstitutes as { pairs: number[][] }).pairs;
  const base = (i: number) => i % 10000;
  const out = [...picks];
  out.forEach((r, i) => {
    const before = [...core, ...out.slice(0, i).map((p) => p.items[0])];
    if (!before.some((o) => rolePair(alias, o, r.items[0], subs))) return;
    const others = [...core, ...out.filter((_, j) => j !== i).map((p) => p.items[0])];
    // the same order the engine's rolePairs tries (its slot's next options, then every slot's, then the rest), so the
    // site card and the app's path give way to the same item
    // (the engine's later slots pair the card's n-th pick with the n-th slot: lib/engine laterPicks)
    const own = slots?.[i];
    const slotAlts = (own?.items ?? []).filter((x) => base(x.items[0]) !== base(r.items[0]) && !core.some((c) => base(c) === base(x.items[0])) && clashWith(x.items[0], core) === undefined).slice(0, 2);
    const cands = [...slotAlts, ...(slots ?? []).flatMap((sl) => sl.items), ...pool];
    const alt = cands.find((x) => !others.some((o) => base(o) === base(x.items[0])) && base(x.items[0]) !== base(r.items[0])
      && clashWith(x.items[0], others) === undefined && !others.some((o) => rolePair(alias, o, x.items[0], subs)));
    if (!alt || scoreBeats(alias, base(r.items[0]), base(alt.items[0]))) return;
    out[i] = alt;
  });
  return out;
}

type TabSimRow = { verdict: "ship" | "projected"; gain: number; lo: number; swaps: [number, number][]; extra?: number[] };
const TAB_SIM = (styleTabSimData as unknown as { champions: Record<string, Record<string, TabSimRow>> }).champions;
export type StyleTabSim = {
  /** The tab's path as players build it: core, then the 4th-6th picks. */
  popular: number[];
  /** The DeepBuild: the simulator's path where real games agree ("ship"), else the same as popular. */
  recommended: number[];
  /** The simulator path's damage gain over popular, % (same augments and fights). */
  gain: number;
  verdict: "ship" | "projected";
  /** A simulator path real games are too thin to test: only behind the Popular toggle, labeled projected. */
  projected?: number[];
};

/**
 * A build tab's DeepBuild (Nico 2026-12-05: "each build tab default to DeepScore recommended (win rate and simulator
 * tested) but also have option to show most popular ... ap Zeri would show nashor for default recommended but toggling
 * popular would show malignance"). data/style-tab-sim.json (research/page-review/tab_optimize.py, tab_report.py) holds
 * per champion and style the simulator's item swaps; they apply to the tab's live path all together, or not at all when
 * an item has left the path or a swap would break an item limit. Null when the tab has no tested improvement (DeepBuild =
 * Popular).
 */
export function styleTabSim(alias: string, build: Pick<BuildOption, "style" | "core" | "main">): StyleTabSim | null {
  if (build.main) return null;
  const row = TAB_SIM[String(IDS[alias])]?.[build.style];
  if (!row) return null;
  const core = build.core.items;
  const popular = [...core, ...(build.core.full ?? []).map((r) => r.items[0]).filter((i) => !core.includes(i))];
  const base = (i: number) => i % 10000;
  const path = [...popular];
  let changed = 0;
  for (const [from, to] of row.swaps) {
    const k = path.findIndex((i) => base(i) === from);
    if (k < 0 || path.some((i) => base(i) === base(to))) continue;
    if (clashWith(to, path.filter((_, j) => j !== k)) !== undefined) continue;
    path[k] = to;
    changed++;
  }
  // all or nothing: the simulator tested the whole swapped path, not part of it
  if (!changed || changed < row.swaps.length) return null;
  const sim = path;
  return row.verdict === "ship"
    ? { popular, recommended: sim, gain: row.gain, verdict: "ship" }
    : { popular, recommended: popular, gain: row.gain, verdict: "projected", projected: sim };
}

/** The path a style tab opens on: its simulator path where real games agree (styleTabSim "ship"), else its own. */
export function tabDeepCore(alias: string, b: Pick<BuildOption, "style" | "core" | "main">): ItemRow {
  const sp = styleTabSim(alias, b);
  return sp && sp.verdict === "ship" && sp.recommended.join() !== sp.popular.join() ? swapPath(b.core, sp.recommended) : b.core;
}

/** Share of the champion's players an item needs to fill a later slot of the Recommended card path (Nico 2026-12-04:
 *  2% for now, may change). */
export const RECOMMENDED_MIN_PICK = 0.02;
/** pickFloorBuffer: an item that met RECOMMENDED_MIN_PICK on the previous AramHex patch keeps its place down to 90% of it
 *  (1.8%); one that didn't needs 110% (2.2%) to come in; no earlier patch: the plain floor. So a share wobbling around
 *  2% between patches doesn't flip a build (hidden-issue sweep 2026-12-14: Varus Yun Tal 2.12%, Riven Voltaic 2.09%,
 *  Tahm Kench Void Staff 1.94% on the edge; Nico: "Fix all these"). Same floor on the card, style contenders and the
 *  apps' rare-item list. */
export const PICK_FLOOR_BUFFER = 0.1;
type HexItems = Record<string, { all: [number, number]; items: Record<string, [number, number]> }>;
let prevHex: HexItems | null | undefined;
/** The champion's held share of an item on the AramHex patch before the newest own one (undefined: no such patch). */
export function previousShare(champ: number | string, item: number): number | undefined {
  if (prevHex === undefined) prevHex = aramhexHistory<HexItems>("items", 1)[1]?.table ?? null;
  const t = prevHex?.[String(typeof champ === "number" ? champ : IDS[champ])];
  if (!t?.all?.[0]) return undefined;
  const g = t.items[String(item)]?.[0] ?? t.items[String(item % 10000)]?.[0] ?? 0;
  return g / t.all[0];
}
/** The pick floor an item must meet on this champion (RECOMMENDED_MIN_PICK with pickFloorBuffer). */
export function recommendedFloor(champ: number | string, item: number, floor = RECOMMENDED_MIN_PICK): number {
  const prev = previousShare(champ, item);
  return prev === undefined ? floor : prev >= floor ? floor * (1 - PICK_FLOOR_BUFFER) : floor * (1 + PICK_FLOOR_BUFFER);
}
/** A card swap's replacement (card-slot-swaps.json) may be a 1-2% item: the swap file lets one in only when its real lead
 *  is 3+ standard errors and 2+ pts on augment-free games (Nico 2026-12-11: "If win rate is significantly higher for some
 *  low pr items around 1-2%, can they be used?"; owner archive +3.6 +- 8.7 pts vs the card item, research/card-slots). */
export const SWAP_MIN_PICK = 0.01;
/**
 * A niche or played style real players build in at least this share of the champion's games may take the default when
 * its items clearly win more than the default's (styleContender). Nico chose 2026-12-11 (card "Let well-played styles
 * (5%+ of games) compete for the page default?": "Yes, if items clearly lead"). Lower floors only add styles whose items
 * each sit under 2% of games (support items on tanks, lethality marksmen): the rare-item lead held-out games didn't keep.
 */
export const STYLE_CONTEND_SHARE = 0.05;
const BUY_SLOT = (itemBuySlot as { items: Record<string, number>; champions: Record<string, Record<string, number>> });

export function championPage(alias: string): ChampionPage | null {
  const id = IDS[alias];
  if (id === undefined) return null;
  const { live } = liveWithChange();
  const rates = new Map(live.map((c) => [c.name, c.win_rate]));
  const base = rates.get(alias) ?? 0.5;
  const champGames = live.find((c) => c.name === alias)?.sample;
  const rated = (win: number | undefined, pick: number): Rated => ({
    winRate: win ?? 0,
    pickRate: pick,
    lift: (win ?? 0) - base,
    ...(champGames ? { games: champGames * pick } : {}),
  });

  const raw = readRepoJson<Builds>(`data/cn/builds/${id}.json`);
  const traits = championTraits(id);
  const early = earlyBuilds(id);
  // The early-window blend (101's builds right after its window restarts) only stands in for 101 lists: where AramHex
  // supplies a list (sources["items.core"] / ["items.other"]), its real patch counts stay (2026-11-23: the blend was
  // replacing Rek'Sai's AramHex single items).
  const src = (raw as { sources?: Record<string, string> } | null)?.sources ?? {};
  const keep = early
    ? Object.fromEntries(Object.entries(early).filter(([k]) => src[`items.${k}`] !== "aramhex"))
    : null;
  const b: Builds | null = raw && keep ? { ...raw, items: { ...raw.items, ...keep } } : raw;
  const rewards = rewardItems();
  const all = items();
  // Augment-driven players per item (data/estimates/augment_free.json, estimated; Nico chose 2026-11-29 "Yes,
  // everywhere"): a start row by its most driven start item, a single item or six-item build by its most driven item.
  const driven = augmentFreeOf(id);
  const pushOf = (items: number[], kind: "start" | "hold" | undefined) => {
    if (!kind || !driven) return {};
    const best = items.map((i) => driven[kind]?.[String(i % 10000)]).filter(Boolean).sort((x, y) => y![0] - x![0])[0];
    return best ? { augmentFree: { share: best[0], points: best[1] } } : {};
  };
  const rows = (list: Raw[] | undefined, kind?: "start" | "hold") =>
    (list ?? [])
      .filter((r) => r.items.every((i) => all.has(i) && !rewards.has(i)))
      .map((r) => ({
        ...pushOf(r.items, kind),
        ...(kind === "hold" && r.items.length === 1 && situationOffset(r.items[0]) ? { situation: situationOffset(r.items[0]) } : {}),
        items: r.items,
        ...rated(r.win_rate, r.pick_rate),
        ...(r.games ? { games: r.games } : {}),
        ...(r.pooled ? { pooled: { winRate: r.pooled.win_rate, games: r.pooled.games, patches: r.pooled.patches } } : {}),
        ...(r.augment ? { augment: r.augment } : {}),
        ...(r.earlier ? { earlier: r.earlier } : {}),
      }));

  // Skill orders from real level-ups, best DeepScore first (lib/skill-orders.ts; Nico 2026-11-24). The feed's list is
  // the same generic one for every champion, so it isn't used.
  const lobbySkills = skillOrders(id);
  const skills: SkillRow[] = lobbySkills?.all ?? [];
  const skillsFor = (style: string): SkillRow[] => lobbySkills?.styles[style] ?? skills;

  const rarity = new Map<number, AugmentRow["rarity"]>();
  for (const r of RARITIES)
    for (const a of b?.augments?.[r] ?? []) rarity.set(a.id, r);
  const augments = (b?.augments?.all ?? [])
    .filter((a) => AUGS[a.id])
    .map((a) => ({
      id: a.id,
      name: AUGS[a.id],
      tags: officialStyleLabels(a.id),
      rarity: rarity.get(a.id) ?? "silver",
      pickRate: a.pick_rate,
      grade: a.grade,
      ...(a.games && a.win_rate !== undefined ? { winRate: a.win_rate, games: a.games } : {}),
      ...(a.pooled ? { pooled: { winRate: a.pooled.win_rate, games: a.pooled.games, patches: a.pooled.patches } } : {}),
    }));

  // Win rate boost: the Duos list's numbers (lib/duos.ts), the synergy adjusted for how often a pair is played,
  // over the teammates the champion has in at least MIN_PAIR_PICK of its games.
  const mates = matesOf(alias).filter((m) => m.pickRate >= MIN_PAIR_PICK);

  const client = windowJson<{ champions: ClientChamp[] }>(
    "champions/data.js",
  )?.champions.find((c) => c.alias === alias);
  const abilities = new Map((client?.abilities ?? []).map((a) => [a.slot, a]));
  const changes = (client?.mayhem ?? []).map((m) => ({
    ...m,
    ability: abilities.get(m.slot)?.name ?? "",
    icon: abilities.get(m.slot)?.icon,
  }));
  const styles = (client?.builds?.styles ?? []).map((s) => ({
    label: s.label,
    share: s.share,
    ...rated(s.win, s.share),
  }));
  const modifiers =
    windowJson<Record<string, Record<string, number>>>(
      "champions/modifiers.js",
    )?.[alias] ?? {};

  const boots = scoreItems(rows(b?.items?.boots));
  const fullSample = feedSample(b?.items?.full_builds);
  const full = scoreItems(
    rows(b?.items?.full_builds, "hold").map((r) => (fullSample ? { ...r, games: fullSample * r.pickRate } : r)),
  );
  const single = tiered([
    ...rows(b?.items?.other, "hold"),
    ...rows(b?.items?.boots),
    ...rows(b?.items?.starting, "start"),
  ]);
  // Items that transform (from the game's item data) and their share of games when they clear the own-item bar.
  const transforms = (i: number) => transformsInto(i) !== undefined || transformsInto(i % 10000) !== undefined;
  const ownShare = (i: number) => {
    const r = single.find((x) => boughtForm(x.items[0]) === boughtForm(i));
    return r && (r.games ?? 0) >= OWN_ITEM_MIN && r.pickRate >= OWN_ITEM_SHARE ? r.pickRate : 0;
  };
  const timing =
    (SIMULATOR_IN_STATS ? readRepoJson<BootsTiming>("data/estimates/boots_timing.json")?.champions[String(id)] : undefined) ?? {};
  // When players buy boots (Nico, 2026-11-20: boots in their real slot), from the purchase timelines of the owner's
  // archived games, all ten players (data/estimates/boots_slot.json): the slot most of the champion's players use. No
  // "another slot wins more" moves (2026-11-23): ~50 buyers per champion make those mostly chance. Too few buyers
  // (under 20): the slot most players use overall.
  const slots = readRepoJson<BootsSlots>("data/estimates/boots_slot.json");
  const playedSlot = slots ? (slots.champions[String(id)]?.[0] ?? slots.all) : undefined;
  const bootsRows = rows(b?.items?.boots);
  const noBootsFile = readRepoJson<{ skip: number[] }>("data/estimates/no_boots.json");
  const noBoots = skipsBoots(bootsRows, full, (i) => itemTier(i) === "boots", !!noBootsFile?.skip.includes(Number(id)));
  const orderRows = orderedCores(id);
  // Buying order: the live patch's own cores from AramHex list their three items in the order bought (ordered); they
  // settle each pair they hold, and October's ordered cores (orderRows) only the rest. Before, only October's counted,
  // so an item missing there kept its place by chance: Akali's Lich Bane, Shadowflame, Rabadon's core (the live order,
  // 2,212 games; all three of her top cores buy Shadowflame second) opened with Shadowflame (Nico 2026-12-24).
  const buyRows: OrderedRow[] = [
    ...(b?.items?.core ?? []).filter((r) => r.ordered && r.games).map((r) => ({ items: r.items, weight: r.games ?? 0, tier: 1 })),
    ...orderRows,
  ];
  // Cores rebuilt from six-item builds take the three items most often finished, which favours late items (Lord
  // Dominik's) over the one bought first (Yunara's Yun Tal, Nico 2026-11-21). So an earlier core from the feed itself, in
  // buying order, stays when today's six-item builds still back every one of its items.
  const fullWeight = full.reduce((t, r) => t + r.pickRate, 0);
  const fullShare = (i: number) =>
    fullWeight ? full.filter((r) => r.items.some((j) => boughtForm(j) === boughtForm(i))).reduce((t, r) => t + r.pickRate, 0) / fullWeight : 0;
  // An item that transforms (Archangel's Staff, Manamune, Winter's Approach: lib/items.ts transformsInto, from the game's
  // item data) is often missing from the feed's six-item builds, which list end-of-game items (Kassadin's ten builds
  // hold no Seraph's Embrace though 85% of his players buy Archangel's). It counts by its share of the champion's games
  // when it clears the own-item bar (OWN_ITEM_MIN games, OWN_ITEM_SHARE). This replaces the 30% Tear-core share (Nico
  // 2026-12-07: "Make sure there aren't other cases where best items aren't being recommended").
  const inFull = (i: number) => Math.max(fullShare(i), transforms(i) ? ownShare(i) : 0);
  const supported = (items: number[]) => items.every((i) => inFull(i) >= EARLIER_CORE_SUPPORT);
  const derivedCore = !early && !!b?.derived?.includes("items.core");
  const earlierCores = () => {
    const m = new Map<string, { items: number[]; pick: number; wins: number }>();
    for (const r of orderRows) {
      const k = [...r.items].sort((x, y) => x - y).join(",");
      const e = m.get(k) ?? { items: [...r.items].sort((x, y) => x - y), pick: 0, wins: 0 };
      e.pick += r.weight;
      e.wins += r.weight * (r.win ?? 0.5);
      m.set(k, e);
    }
    return [...m.values()].map((e) => ({ items: e.items, ...rated(e.wins / e.pick, e.pick) })).filter((r) => r.items.every((i) => all.has(i)));
  };
  const earlierTop = derivedCore ? [...earlierCores()].sort((x, y) => y.pickRate - x.pickRate)[0] : undefined;
  const coreFromEarlier = derivedCore && !!earlierTop && supported(earlierTop.items);
  // A core may lead with MIN_GAMES real games (cores from earlier games, without counts: MIN_FOLLOWING of the top one).
  const scoredCore = leading(
    // Ranked by their own numbers from those games: today's six-item builds can't say which items came first.
    // Never a core the game won't let you own (Archangel's with Manamune: one Tear item, lib/item-limits.ts).
    scoreItems((coreFromEarlier ? earlierCores().filter((r) => supported(r.items)) : rows(b?.items?.core)).filter(
      (r) => withoutClashes(r.items).length === r.items.length,
    )),
    MIN_FOLLOWING,
  );
  // Build first (Nico chose 2026-11-28, research/build-path/core_order.py + must_build.py): the card's path starts
  // from the best real six-item build (DeepScore, with a following) that holds every must-have item (held at game end
  // by 50%+ of the champion's players, engine mustHave), else the best real build. Its core is the most played core
  // inside that build; when none sits inside, its three legendaries players buy earliest (item_slots.json), in buying
  // order. Live card paths before vs after (research/build-path/card_fair.py, held-out archive games, fair test):
  // +0.3 +- 1.2 pts (a tie), paths missing a must-have 37 -> 5, odd picks (items under 5% of players) 18 -> 6.
  const must = [...mustHave(alias)].map(boughtForm);
  const fullTop = Math.max(0, ...full.map((r) => r.pickRate));
  const legendary = (i: number) => itemTier(i) === "legendary";
  const followedFull = full.filter((r) => hasFollowing(r, fullTop) && r.items.filter(legendary).length >= 3 && withoutClashes(r.items).length === r.items.length);
  // An own item that transforms and that none of the six-item builds lists (unseen) can't be checked against them, so
  // it doesn't keep a core or a must-have out of a build (Kassadin's Archangel's Staff, 85% of his games).
  const unseen = (i: number) => transforms(i) && fullShare(i) === 0 && ownShare(i) > 0;
  const holdsAll = (r: ItemRow, ids: number[]) => ids.filter((i) => !unseen(i)).every((i) => r.items.some((j) => boughtForm(j) === boughtForm(i)));
  // Equal DeepScores can't be told apart: the build more players finish, then the one holding the most played core.
  const topCore = [...scoredCore].sort((a, b) => b.pickRate - a.pickRate)[0];
  const holdsTop = (r: ItemRow) => (topCore && holdsAll(r, topCore.items.filter((i) => itemTier(i) !== "boots")) ? 1 : 0);
  const byScore = (a: ItemRow, b: ItemRow) => (b.deepScore ?? 0) - (a.deepScore ?? 0) || b.pickRate - a.pickRate || holdsTop(b) - holdsTop(a);
  const buildPick = [...followedFull].sort(byScore).find((r) => holdsAll(r, must)) ?? [...followedFull].sort(byScore)[0];
  const coreFor = (buildPick: ItemRow | undefined): ItemRow[] => {
    if (!buildPick) return scoredCore;
    const inside = scoredCore.filter((r) => holdsAll(buildPick, r.items.filter((i) => itemTier(i) !== "boots")));
    if (inside.length) {
      const top = [...inside].sort((a, b) => b.pickRate - a.pickRate)[0];
      return [top, ...scoredCore.filter((r) => r !== top)];
    }
    const slotsOf = readRepoJson<{ all: SlotCounts; champions: Record<string, SlotCounts> }>("data/estimates/item_slots.json");
    const meanSlot = (i: number) => {
      const own = slotsOf?.champions[String(id)]?.[String(i % 10000)] ?? [], all0 = slotsOf?.all[String(i % 10000)] ?? [];
      const n = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
      const w = (xs: number[]) => xs.reduce((t, x, k) => t + x * k, 0);
      // The champion's own buys; all champions' only when it has none (no pulling from other champions, Nico
      // 2026-11-29; card-score slotItems).
      const xs = n(own) ? own : all0;
      return n(xs) ? w(xs) / n(xs) : 9;
    };
    // in the form players buy (Archangel's, not the Seraph's Embrace it turns into)
    const three = buildPick.items.filter(legendary).map((i) => (boughtForm(i) !== i % 10000 ? boughtForm(i) : i)).sort((a, b) => meanSlot(a) - meanSlot(b)).slice(0, 3);
    const row: ItemRow = { ...buildPick, items: buyingOrder(three, buyRows).items };
    return [row, ...scoredCore];
  };
  // Boots the simulator says clearly do less than the champion's most played pair stay off the card (boots-veto.json,
  // research/boots-sim; Nico 2026-12-04 on enchanters' Boots of Swiftness over Ionian Boots of Lucidity).
  const vetoed = new Set((BOOTS_VETO[String(id)] ?? []).map((i) => i % 10000));
  const keptBoots = boots.filter((r) => !vetoed.has(r.items[0] % 10000));
  const fullKept = full.map((f) => ({ ...f, items: f.items.filter((i) => !vetoed.has(i % 10000)) }));
  // The veto was measured on the card build (boots_sim.py runs core[0] with each pair), so it judges only cores of the
  // card's style. Another style's core takes its boots from the whole list: Malphite's card is AP, his veto (damage per
  // fight against Sorcerer's Shoes) dropped every tank pair, and his tank path, the app's default, planned Sorcerer's
  // Shoes, though no archived tank Malphite bought them (31 Mercury's Treads, 12 Plated Steelcaps).
  const styleOfCore = (items: number[]) => pathStyle(items.filter((i) => itemTier(i) !== "boots"), labelRoles);
  const cardCores = coreFor(buildPick);
  const vetoStyle = cardCores[0] ? styleOfCore(cardCores[0].items) : null;
  const vetoFits = (items: number[]) => styleOfCore(items) === vetoStyle;
  const bootsFor = (cores: ItemRow[]) =>
    noBoots
      ? cores
      : cores.map((r) => (vetoFits(r.items) ? withBoots([r], fullKept, keptBoots.length ? keptBoots : boots, timing, playedSlot ?? undefined)[0] : withBoots([r], full, boots, timing, playedSlot ?? undefined)[0]));
  const withBootsCore = bootsFor(cardCores);
  // Items in the order players buy them (Nico, 2026-11-20): the feed's cores listed in buying order (lib/build-plan.ts
  // buyingOrder), on top of the starting items: a core opens with the item its starter builds into (Cloak + Tome:
  // Rite of Ruin), and a starter's parts build into the first item or the boots, or are standalone starters (Tear,
  // Guardian's Blade). A finished item can't be afforded at the start, so a row holding one is noise.
  // Starters on the same bound rule, scored on their pooled numbers where earlier patches agree (data/aramhex/merge.py
  // pool_starts), as augments and spell pairs are: a rarely bought start with a steady lead keeps it (Nico 2026-11-24).
  // Boot starts (Nico 2026-11-24: "Allow boots to be purchased for starting items"): the feed lists five starts and
  // boots almost never make it, though Dagger + Berserker's Greaves is the archive's most common Yasuo, Kayle, Yone and
  // Vayne start. A boot start the feed lacks comes from the archived lobbies (data/estimates/boot_starts.py), estimated:
  // its win rate is the champion's plus its lead over the same champion's archive average, with the archive's games,
  // so DeepScore ranks it on the same footing.
  const feedStarts = rows(b?.items?.starting, "start");
  const bootStarts = readRepoJson<{ champions: Record<string, { players: number; wins: number; starts: [number[], number, number][] }> }>(
    "data/estimates/boot_starts.json",
  )?.champions[String(id)];
  const sameSet = (x: number[], y: number[]) => x.length === y.length && [...x].sort().every((v, i) => v === [...y].sort()[i]);
  const archiveBootRows: ItemRow[] = (bootStarts?.starts ?? [])
    .filter(([its]) => its.every((i) => all.has(i)) && !feedStarts.some((r) => sameSet(r.items, its)))
    .map(([its, n, w]) => {
      const lead = w / n - bootStarts!.wins / bootStarts!.players;
      return { items: its, winRate: base + lead, pickRate: n / bootStarts!.players, lift: lead, games: n, estimated: true };
    });
  const startRows = scoreItems([...feedStarts, ...archiveBootRows]);
  const affordable = startRows.filter((r) => !r.items.some((i) => itemTier(i) === "legendary"));
  // A starter needs a real following to lead (same 1/4 rule as builds, Nico 2026-11-21) or enough games of its own
  // (START_MIN_GAMES), so a start bought in a handful of games can't lead on luck.
  const startPool = affordable.length ? affordable : startRows;
  // The archive's share isn't the feed's pick rate, so an estimated boot start neither sets nor needs the feed's bar.
  const startTop = Math.max(0, ...startPool.filter((r) => !r.estimated).map((r) => r.pickRate));
  // A start an Upgrade augment on the first screen could account for (Ahri's Hextech Alternator with Upgrade
  // Stormsurge) never leads, and comes last: the default start mustn't come from an augment rush (Nico 2026-11-24).
  // A start that costs more than the starting gold needs extra gold at the start: the Debonair headliner (gold for
  // each augment picked, 200 to 1,000 on the first screen) or an Upgrade augment (200 or 500). Nico 2026-11-24: those
  // starts aren't the default; with the gold, the apps pick the best one you can afford (richStarts).
  const startCost = (r: ItemRow) => r.items.reduce((sum, i) => sum + (itemRecipe(i)?.price ?? 0), 0);
  const overBudget = (r: ItemRow) => startCost(r) > STARTING_GOLD;
  // A start that left the feed's top list this patch (data/aramhex/merge.py pool_starts `earlier`, Nico 2026-12-11:
  // "bf sword is only basic item with data for her. Can we add more?") is listed with its earlier patch's numbers,
  // never as the default.
  const offDefault = (r: ItemRow) => !!r.augment || overBudget(r) || !!r.earlier;
  // An estimated boot start counts as followed when at least 1 in 4 of the champion's archived players starts with it.
  const startFollowed = (r: ItemRow) =>
    !offDefault(r) && (r.estimated ? r.pickRate >= MIN_FOLLOWING : r.pickRate >= MIN_FOLLOWING * startTop || (r.games ?? 0) >= START_MIN_GAMES);
  const scoredStart = [
    ...startPool.filter(startFollowed),
    ...startPool.filter((r) => !startFollowed(r) && !offDefault(r)),
    ...startPool.filter(offDefault),
  ];
  // Tear of the Goddess starts a build only when an item of the build is made from it (Manamune, Archangel's, Winter's
  // Approach), or when the champion clearly needs the early mana: a Tear start wins more than the best start without
  // Tear, beyond noise (both with a real following). Nico 2026-12-06 (Morgana): "would rather not have tear recommended
  // as starting item without building into something unless champ really needs extra mana early"; he sold it for
  // Oblivion Orb once mana stopped being a problem. Doran's items and Dark Seal stay standalone starters.
  const hasTear = (r: ItemRow) => r.items.some((i) => i % 10000 === TEAR);
  const followedStarts = startPool.filter(startFollowed);
  const bestOf = (rs: ItemRow[]) => rs.reduce<ItemRow | null>((b, r) => (!b || r.winRate > b.winRate ? r : b), null);
  const bestTear = bestOf(followedStarts.filter(hasTear));
  // Without a followed start that skips Tear, any start without it that has games of its own stands in (Ivern's
  // Doran's Ring + Hearthbound Axe, 1,619 games, 60.0% vs his Tear start's 59.0%).
  const plainStarts = followedStarts.filter((r) => !hasTear(r));
  const bestPlain = bestOf(plainStarts.length ? plainStarts : startPool.filter((r) => !hasTear(r) && !offDefault(r) && (r.games ?? 0) > 0));
  const needsEarlyMana = !!bestTear && (!bestPlain || (bestTear.winRate > bestPlain.winRate && !tiedWith(bestPlain, bestTear)));
  const standalone = (i: number) =>
    itemTier(i) === "consumable" || (itemTier(i) === "starter" && (i % 10000 !== TEAR || needsEarlyMana));
  // Which bought parts of a start say nothing about the item order (startFirst) or an Upgrade augment's target.
  const starterTier = (i: number) => ["starter", "consumable"].includes(itemTier(i));
  const withBootsOf = (c: ItemRow, its: number[]) => [...its, ...(c.boots !== undefined ? [c.boots] : [])];
  const pathOf = (c: ItemRow) => withBootsOf(c, [...c.items, ...(c.rest ?? restOfBuild(c.items, c.boots, full, isBoots))]);
  // On a build with an item made from Tear (Sona's and Ivern's support item), Tear stays a standalone starter: bought
  // first, held until that item.
  const standaloneOn = (c: ItemRow) => {
    const tearPath = pathOf(c).some((i) => itemParts(i).includes(TEAR));
    return (i: number) => standalone(i) || (tearPath && i % 10000 === TEAR);
  };
  // A start fits when its parts go into the core, its boots or the rest of the usual build (Long Sword + Guardian's
  // Blade on Zeri: the Long Sword goes into Lord Dominik's after the core).
  const fits = (c: ItemRow) => (r: ItemRow) => starterFits(r.items, pathOf(c), itemParts, standaloneOn(c));
  const fitsFirst = (c: ItemRow) => (r: ItemRow) => starterFits(r.items, withBootsOf(c, c.items.slice(0, 1)), itemParts, standaloneOn(c));
  const isBoots = (i: number) => itemTier(i) === "boots";
  // The start leads into the build's first item (startLeadsIn, Nico 2026-12-24: Ashe's Dagger + Vampiric Scepter start
  // "doesn't match with Yun Tal"): a start whose parts only go into later items (the Scepter into Blade of the Ruined
  // King) gives way to a followed start that builds the first item, unless it clearly wins more (two standard
  // errors). Archive: of 525 players who finished Yun Tal first, 331 started B. F. Sword and none Dagger + Scepter;
  // players whose start builds their first item won +1.6 +- 1.4 pts more than same-champion players with the same first
  // item whose start didn't (archive check, 2026-12-24).
  const leadIn = (c: ItemRow, pick: ItemRow | null, pool: ItemRow[], ok: (r: ItemRow) => boolean = () => true): ItemRow | null => {
    if (!pick || fitsFirst(c)(pick)) return pick;
    const alt = pool.find((r) => r !== pick && startFollowed(r) && fitsFirst(c)(r) && ok(r));
    if (!alt) return pick;
    const clearlyBetter = !!pick.games && !!alt.games && pick.winRate > alt.winRate && !tiedWith(pick, alt);
    return clearlyBetter ? pick : alt;
  };
  // The items after the core, one by one, and split by the slot players buy them in (data/estimates/item_slots.json,
  // purchase order from the owner's archived games, all ten players: the feeds list six-item builds as sets).
  const itemSlots = readRepoJson<{ all: SlotCounts; champions: Record<string, SlotCounts> }>("data/estimates/item_slots.json");
  // Items only another build style of this champion buys don't fill this style's later slots: with fewer games needed
  // to lead (ITEM_FOLLOWING), crit Ashe listed AP Ashe's Nashor's Tooth (champion review 2026-11-24).
  const archStyles = readRepoJson<{ champions: Record<string, Archetype[]> }>("data/estimates/build_archetypes.json")?.champions[String(id)] ?? [];
  const foreignFor = (items: number[]): Set<number> => {
    if (archStyles.length < 2) return new Set();
    const b = (i: number) => i % 10000;
    const has = (a: Archetype) => (a.core ?? []).filter((i) => items.some((j) => b(j) === b(i))).length;
    const own = archStyles.reduce((best, a) => (has(a) > has(best) ? a : best));
    const listed = (a: Archetype) => [...(a.core ?? []), ...(a.later ?? [])].map(b);
    const mine = new Set(listed(own));
    return new Set(archStyles.filter((a) => a !== own).flatMap(listed).filter((i) => !mine.has(i)));
  };
  // Crit fits an attack core (critFits, Nico 2026-11-28: "Collector and IE aren't supposed to be on Qiyana"): an item
  // whose role is crit comes after the core only when the core already has a crit or on-hit item. One crit item is
  // 25% crit; its stat pays on attacks, so after an ability core (Qiyana's and Riven's lethality, Zed, Kayn) it's mostly
  // wasted. Real six-item builds still put Collector + Infinity Edge on those cores (a minority who build crit late).
  const critFits = (row: ItemRow) => {
    const attack = row.items.filter((i) => !isBoots(i)).some((i) => itemRoles(i).some((x) => x === "crit" || x === "onhit" || x === "ap_onhit"));
    return (id: number) => attack || !itemRoles(id).includes("crit");
  };
  const withLater = (row: ItemRow, need: number[] = [], minPick = 0): ItemRow => {
    const away = foreignFor(row.items);
    const critOk = critFits(row);
    // A Recommended slot needs RECOMMENDED_MIN_PICK of the champion's players (Nico 2026-12-04: Mercurial Scimitar at
    // 0.9% is situational, so 2% for now); below that an item stays an option, not the pick.
    // A core holding an item no six-item build lists (unseen: Kassadin's Archangel's Staff) has no real build to take its
    // 5th and 6th items from, so they clear the own-item bar (OWN_ITEM_SHARE): Death's Dance, 0.2% of Kassadin's
    // games, came 6th after his Manamune core.
    const floor = Math.max(minPick, row.items.some(unseen) ? OWN_ITEM_SHARE : 0);
    const picked = (i: number) => !floor || (single.find((r) => r.items[0] === i)?.pickRate ?? 0) >= (floor === RECOMMENDED_MIN_PICK ? recommendedFloor(id, i) : floor);
    const fits = (id: number) => critOk(id) && picked(id);
    const pool = afterCore(row, single, full).filter((r) => !away.has(r.items[0] % 10000) && fits(r.items[0]));
    const poolWhole = afterCore(row, single, full, false, true).filter((r) => !away.has(r.items[0] % 10000) && fits(r.items[0]));
    const bySlot = slotItems(pool, row, itemClasses, itemSlots?.champions[String(id)], itemSlots?.all);
    const later = laterItems(pool, row, itemClasses);
    // An item that grows while held (STACKING: Hubris, Heartsteel, Tear items, Winter's Approach) is never a 5th/6th pick
    // or a swap into one (Nico 2026-12-05, Caitlyn: "Taking hubris this late is definitely not worth it"): it stays an
    // option below, and the core can still hold it, where it is bought early.
    const grows = (r: ItemRow) => STACKING.has(r.items[0] % 10000) && !need.includes(r.items[0]);
    const slotsLate = bySlot?.map((x) => ({ ...x, items: x.items.filter((r) => !grows(r)) }));
    const lateFits = (i: number) => fits(i) && !grows({ items: [i], winRate: 0, pickRate: 0, lift: 0 });
    // A swap's replacement was vetted offline (card-slot-swaps.json: real games clearly ahead in that slot and the
    // simulator agreeing) and needs the Recommended floor too (Nico's card 2026-12-11, "Raise the card swap minimum pick
    // rate from 0.5% to 2%?": in archive games the swaps never saw, replacements under 2% lost to the card item), or
    // SWAP_MIN_PICK where the swap file holds a 1-2% item that clears its stricter bar (research/card-slots/slot_swaps_rare.py).
    const swapPool = afterCore(row, single, full).filter((r) => !away.has(r.items[0] % 10000) && critOk(r.items[0]) && !grows(r)
      && (single.find((s) => s.items[0] === r.items[0])?.pickRate ?? 0) >= SWAP_MIN_PICK);
    const picks = rolePairPicks(alias, slotSwaps(realFullPicks(row, full, single, slotsLate ?? undefined, isBoots, 6, lateFits, need) ?? fullPicks(row, slotsLate ?? undefined, later.filter((r) => !grows(r))), swapPool, id, buildOrder(row)), pool.filter((r) => !grows(r)), buildOrder(row), slotsLate ?? undefined);
    // Never two items of one game limit group (lib/item-limits.ts), against the core or an earlier pick.
    const kept = withoutClashes(picks.map((r) => r.items[0]), buildOrder(row));
    // past the cap: items that clearly beat the champion's average are still options (not part of the six above)
    const situ = situationalItems(row, single, full, traits).flatMap((x) => x.options.map((o) => o.items[0]));
    const more = clearlyBetter(pool, later, row, itemClasses, situ, itemSituation);
    // Items that transform (Archangel's Staff, Manamune, Winter's Approach: boughtWhole) join the options by the normal
    // DeepScore comparison and own-item bar (Nico 2026-12-07, replacing the 30% Tear-core share): the champion's own
    // players build it (OWN_ITEM_MIN games, OWN_ITEM_SHARE of games), it fits the core's style (a shared shop class) or
    // clearly beats the champion's average (clearRow), and it scores above the weakest option shown. Added after the
    // others, so no option is pushed out; they still never fill a 5th/6th slot (grows). Sweep 2026-12-07: Kassadin's
    // Archangel's Staff (85% of his games) and Veigar's (45%) were on none of the card's lists.
    const shown = [...later, ...more];
    const weakest = Math.min(...shown.map((r) => r.deepScore ?? Infinity));
    const styled = new Set(sameStyle(poolWhole, row.items, itemClasses).map((r) => r.items[0]));
    const whole = poolWhole.filter(
      (r) => boughtWhole(r) && !row.items.some((i) => boughtForm(i) === boughtForm(r.items[0])) && (r.games ?? 0) >= OWN_ITEM_MIN && r.pickRate >= OWN_ITEM_SHARE &&
        (styled.has(r.items[0]) || clearRow(r)) && (!shown.length || (r.deepScore ?? -Infinity) > weakest),
    );
    return { ...row, later: [...shown, ...whole], ...(bySlot ? { slots: bySlot } : {}), full: picks.filter((r) => kept.includes(r.items[0])) };
  };
  // Share of the champion's typed legendary buys that are AP and AD (also gates augment -> item tips, pairFits).
  // The type, style and crit shares gate items at TYPE_MIN (3%). gateBuffer: a share within PICK_FLOOR_BUFFER of the gate
  // keeps the side it was on the previous AramHex patch (pickFloorBuffer's idea), so a share wobbling around 3% doesn't flip
  // the gate between patches (hidden-issue sweep 2026-12-14: Irelia crit 2.7%, Fiora 2.9%, Camille 3.1%).
  const pickNow = (r: ItemRow) => r.pickRate;
  const pickBefore = (r: ItemRow) => previousShare(id, r.items[0]) ?? NaN;
  const gate = (now: number, before: number) => {
    if (!Number.isFinite(before) || Math.abs(now - TYPE_MIN) > TYPE_MIN * PICK_FLOOR_BUFFER) return now;
    if (before >= TYPE_MIN && now < TYPE_MIN) return TYPE_MIN;
    if (before < TYPE_MIN && now >= TYPE_MIN) return Math.round((TYPE_MIN - 0.001) * 1000) / 1000;
    return now;
  };
  const typeShareOf = (pick: (r: ItemRow) => number) => {
    const AD = ["ad", "crit", "lethality", "onhit", "ability_ad"], AP = ["ap", "ap_onhit"];
    const n = { ap: 0, ad: 0 };
    for (const r of single) {
      if (r.tier !== "legendary") continue;
      const ro = itemRoles(r.items[0]);
      const ap = ro.some((x) => AP.includes(x)), ad = ro.some((x) => AD.includes(x));
      if (ap !== ad) n[ap ? "ap" : "ad"] += pick(r) || 0;
    }
    const t = n.ap + n.ad;
    return t ? { ap: Math.round((n.ap / t) * 1000) / 1000, ad: Math.round((n.ad / t) * 1000) / 1000 } : { ap: 0, ad: 0 };
  };
  const typeShare = (() => {
    const now = typeShareOf(pickNow), before = typeShareOf(pickBefore);
    const had = single.some((r) => r.tier === "legendary" && Number.isFinite(pickBefore(r)));
    return had ? { ap: gate(now.ap, before.ap), ad: gate(now.ad, before.ad) } : now;
  })();
  // Augment-triggered swaps for a core (lib/augment-swaps.ts augmentSwaps): rule-based tips, labelled as such.
  const legendaryPool = single.filter((r) => r.tier === "legendary");
  // Best item DeepScore first among the augment tips too (Nico 2026-11-24: "sort by best at top").
  const swapScore = new Map(scoreSingles(legendaryPool).map((r) => [r.items[0], r.deepScore ?? -Infinity]));
  // An augment tip of one damage type only where the champion's players build that type (TYPE_MIN, the engine's kitFit
  // gate), unless the tip's augment converts types (ADAPt, EscAPADe): "With Dual Wield, 54% of players build Blade of
  // the Ruined King" showed on Orianna, Ahri and Mel, who build AD in under 1% of their legendaries.
  const kinds = itemKinds();
  const tipFits = (sw: AugmentSwap) => {
    const t = kinds[String(sw.item >= 100000 ? sw.item % 10000 : sw.item)] ?? [];
    const p0 = t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : null;
    if (!p0 || typeShare[p0] >= TYPE_MIN || (typeShare.ap === 0 && typeShare.ad === 0)) return true;
    return sw.augments.some((a) => TO_AP.has(a) || TO_AD.has(a));
  };
  // An augment's style swap names an item this champion's own players build (OWN_ITEM_MIN games and OWN_ITEM_SHARE of
  // its games, the ownStyleBuild bar): Nico 2026-11-30 ("the tag-only flips don't look right"): First-Aid Kit put
  // Ardent Censer and Moonstone into Annie (130 and 210 games, 0.1%), Diana and Shyvana (none) from the all-champion
  // pattern. Upgrade swaps name the augment's own item and stay.
  const ownGames = new Map(single.map((r) => [r.items[0] >= 100000 ? r.items[0] % 10000 : r.items[0], r] as const));
  const ownSwap = (sw: AugmentSwap) => {
    if (sw.kind === "upgrade") return true;
    const r = ownGames.get(sw.item >= 100000 ? sw.item % 10000 : sw.item);
    return !!r && (r.games ?? 0) >= OWN_ITEM_MIN && r.pickRate >= OWN_ITEM_SHARE;
  };
  const swapsFor = (c: ItemRow | undefined): AugmentSwap[] =>
    c
      ? augmentSwaps(
          augments,
          [...buildOrder(c), ...(c.full ?? []).map((r) => r.items[0])],
          legendaryPool,
          itemRoles,
          (i) => all.get(i)?.name,
          [...c.items, ...leading(sameStyle(legendaryPool, c.items, itemClasses), ITEM_FOLLOWING).map((r) => r.items[0])].filter((i, k, a) => a.indexOf(i) === k),
          typeShare,
        ).filter((sw) => tipFits(sw) && ownSwap(sw)).sort((x, y) => (swapScore.get(y.item) ?? -Infinity) - (swapScore.get(x.item) ?? -Infinity))
      : [];
  const finish = (c: ItemRow, need: number[] = [], minPick = 0) => {
    const st = leadIn(c, scoredStart.find((r) => startFollowed(r) && fits(c)(r)) ?? scoredStart.find((r) => !offDefault(r) && fits(c)(r)) ?? null, scoredStart);
    const { items } = buyingOrder(st ? startFirst(c.items, st.items, itemParts, starterTier) : c.items, buyRows);
    const row: ItemRow = { ...c, items, rest: restOfBuild(items, c.boots, full, isBoots) };
    return withLater(row, need, minPick);
  };
  let popular: ItemRow | null = null;
  const core = withBootsCore.map((c0, ci) => {
    if (ci > 0) return finish(c0, must);
    // the card's core takes its card slot swaps too (a real core of the champion's, research/card-slots)
    const c = { ...c0, items: coreSwaps(c0.items, id, (b) => single.find((r) => r.items[0] % 10000 === b)?.items[0] ?? b) };
    const base = (i: number) => i % 10000;
    const wanted = new Map<number, number>(c0.items.map((i, k): [number, number] => [base(i), c.items[k]]).filter(([f, l]) => f !== base(l)));
    const real = finish(c0, must);
    // The 5th/6th picks come from the real core (real six-item builds hold it; picked from the swapped core, Ahri's
    // Shadowflame came back as a 5th item and pushed Void Staff out), then the swap takes the core item's place. A swap
    // whose item is already one of those picks, or shares a limit group with one (lib/item-limits.ts: Aatrox's Profane
    // Hydra and a 5th-item Stridebreaker), is left out; the core's other swaps stay. Until 2026-12-26 one such swap
    // dropped them all: Ashe's Shadowflame, already her 6th item, took Luden's Echo and Nashor's Tooth with it.
    const picks = (real.full ?? []).map((r) => r.items[0]);
    const to = new Map([...wanted].filter(([, l]) => !picks.some((i) => base(i) === base(l)) && clashWith(l, picks) === undefined));
    if (!to.size) return real;
    const swappedIn = new Set([...to.values()].map(base));
    const items = real.items.map((i) => to.get(base(i)) ?? i);
    const added = items.filter((i) => swappedIn.has(base(i)));
    // a swap kept without its partner can't join a limit group the core still holds
    if (added.some((i) => clashWith(i, items.filter((x) => x !== i)) !== undefined)) return real;
    const fitsSwap = (r: ItemRow) => !swappedIn.has(base(r.items[0])) && added.every((i) => clashWith(i, [r.items[0]]) === undefined);
    const later = (real.later ?? []).filter(fitsSwap);
    const slots = real.slots?.map((x) => ({ ...x, items: x.items.filter(fitsSwap) }));
    popular = real;
    // rolePairs against the swapped core too: a swap can bring in a core item that fills a pick's role (Jhin's Endless
    // Hunger core swap with an Edge of Night pick; the app's engine checks the whole path the same way)
    const fullPaired = real.full ? rolePairPicks(alias, real.full, later, items) : real.full;
    // The swapped core reads its own numbers where it is one of the champion's real cores, not the unswapped core's
    // (Jinx 2026-12-23: Yun Tal + Runaan's + Infinity Edge showed The Collector core's DeepScore 63, its own is 58);
    // Most popular (popular) keeps the unswapped core and its numbers
    const coreKey = (xs: number[]) => xs.filter((i) => !isBoots(i)).map(boughtForm).sort().join();
    const own = scoredCore.find((r) => coreKey(r.items) === coreKey(items));
    const nums = own ? { winRate: own.winRate, pickRate: own.pickRate, lift: own.lift, games: own.games, pooled: own.pooled, deepScore: own.deepScore, deepEdge: own.deepEdge, augmentFree: own.augmentFree } : {};
    return { ...real, ...nums, items, rest: restOfBuild(items, c0.boots, full, isBoots), later, ...(slots ? { slots } : {}), ...(fullPaired ? { full: fullPaired } : {}) };
  });
  // Recommended (Nico 2026-12-04: "balance play rate with win rate, so if Collector is popular but not good show
  // alternatives like Yun Tal first"; "default page should be deep recommended"): the champion page's card leads with
  // the best core by DeepScore among those with a following (scoredCore: MIN_FOLLOWING of the most played core, rare
  // cores trusted less), must-haves or not, and fills the rest around it. The build-first path (core[0], which the apps
  // still use) becomes the card's Most popular tab. Jinx: Yun Tal + Runaan's + Infinity Edge (DeepScore 64) leads
  // instead of The Collector's core (57). Null when both paths hold the same six items.
  // Worked out only when read (the champion page): the apps' feeds and most callers never need it.
  const recommendedOf = (): ItemRow | null => {
    if (!core[0]) return null;
    // A contending style (styleContender) is Recommended: its own tab's path.
    const lead = contender ? builds.find((x) => x.contends) : undefined;
    if (lead) return lead.core;
    // One source with the apps (app thread, PR 1054): Recommended starts from the balanced card core (core[0], with
    // its card slot swaps) and is replaced only by a core that beats it on DeepScore (as a core: the card's row can
    // carry its full build's score). Most popular shows the unswapped core (popular).
    const key = (r: ItemRow) => r.items.filter((i) => !isBoots(i)).map(boughtForm).sort().join();
    const own = scoredCore.find((r) => key(r) === key(core[0]));
    const cardScore = own?.deepScore ?? core[0].deepScore ?? 0;
    const balanced = popular ? { ...core[0], ...(own ? { deepScore: own.deepScore, winRate: own.winRate, pickRate: own.pickRate, games: own.games } : {}) } : null;
    const c = bootsFor(scoredCore)[0];
    if (!c || (c.deepScore ?? 0) <= cardScore) return balanced;
    // ... and only when its lead is beyond noise (Nico 2026-12-05, Nilah: "why is mortal reminder recommended and not
    // ldr?": a 1,027-game Collector + Infinity Edge + Mortal Reminder core, 58.3%, had beaten the card's 2,478-game core,
    // 57.0%, by one DeepScore point, though Lord Dominik's wins more as an item, 53.3% in 155,655 games vs 51.7%, and
    // in the simulator, +11%): its win rate must lead the card core's by 2+ standard errors.
    // The lead must also hold without the players an augment made buy each core's items (augmentFree, estimated; Nico
    // 2026-11-29 "everywhere", 2026-12-11 "default would be no augments"): Irelia's Ravenous Hydra core, 57.9% in 4,183
    // games, led her Blade of the Ruined King core, 54.3% in 11,342, but 58% of her Ravenous buyers took it for an
    // augment (Ultra Hydra, Upgrade Ravenous Hydra) and carried 3.4 of its points, so Blade of the Ruined King, 78% of
    // her players' item and their usual first, came 5th. Only ever keeps the card core: a lead must pass both ways.
    const ref = own ?? core[0];
    const clear = (drop: boolean) => {
      const at = (r: ItemRow) => {
        const a = drop ? (r.augmentFree ?? pushOf(r.items, "hold").augmentFree) : undefined;
        return { w: r.winRate - (a?.points ?? 0) / 100, g: (r.games ?? 0) * (1 - (a?.share ?? 0)) };
      };
      const se = (r: ItemRow) => { const f = at(r); return f.g ? (f.w * (1 - f.w)) / f.g : Infinity; };
      return at(c).w - at(ref).w >= 2 * Math.sqrt(se(c) + se(ref));
    };
    if (!clear(false) || !clear(true)) return balanced;
    const row = finish(c, [], RECOMMENDED_MIN_PICK);
    const six = (r: ItemRow) => [...buildOrder(r), ...(r.full ?? []).map((x) => x.items[0])].map(boughtForm).sort().join();
    return six(row) === six(core[0]) ? balanced : row;
  };

  // The starts in one build's order: followed ones for its first item, then ones for its other items, then the rest.
  const startsFor = (c: ItemRow): ItemRow[] =>
    [startFollowed, () => true]
      .flatMap((tier) => [fitsFirst(c), fits(c), () => true].map((ok) => (r: ItemRow) => tier(r) && ok(r)))
      .reduce<ItemRow[]>((out, ok) => [...out, ...scoredStart.filter((r) => ok(r) && !out.includes(r))], []);
  const starting = core[0] ? startsFor(core[0]) : scoredStart;
  const cardStarts = starting.filter((r) => !offDefault(r));
  const page0Start = (core[0] ? leadIn(core[0], cardStarts.find(fits(core[0])) ?? null, cardStarts) : cardStarts[0]) ?? null;
  // Builds by style (Nico, 2026-11-21: crit vs AP Ashe, everything on the card follows the build). The card's own
  // best core stands for the style it belongs to; the other styles take their summary from build_archetypes.json.
  const base10k = (i: number) => i % 10000;
  const archetypes0 = readRepoJson<{ champions: Record<string, Archetype[]> }>("data/estimates/build_archetypes.json")?.champions[String(id)] ?? [];
  // Niche builds go after the usual ones, never the default (Nico 2026-11-24: enchanter Orianna), and so do the styles
  // real players build however they do (`played`, Nico 2026-12-05: "AP Zeri ... should still have tab to show it's a thing").
  // Played variants (data/estimates/played_variants.json) go last, with the played styles.
  const variants = readRepoJson<{ champions: Record<string, Archetype[]> }>("data/estimates/played_variants.json")?.champions[String(id)] ?? [];
  const niches = [...(readRepoJson<{ champions: Record<string, Archetype[]> }>("data/estimates/niche_builds.json")?.champions[String(id)] ?? []), ...variants];
  const archetypes = archetypes0.length ? [...archetypes0, ...niches.filter((n) => !archetypes0.some((a) => a.style === n.style))] : [];
  const known = (i: number) => (all.has(i) ? i : ([...all.keys()].find((k) => base10k(k) === base10k(i)) ?? i));
  const bought = (i: number) => known(boughtForm(i) !== i % 10000 ? boughtForm(i) : i);
  // A build no listed start fits (the feeds list starts per champion, not per build: AP Amumu, crit Shaco) takes the
  // most common start of players whose first Legendary is the build's first item, when it fits (estimated;
  // data/estimates/first_item_starts.py, Nico 2026-11-24: "find solutions for missing/empty data").
  const firstItemStarts = readRepoJson<{ items: Record<string, { players: number; starts: [number[], number][] }> }>("data/estimates/first_item_starts.json")?.items ?? {};
  const estimatedStart = (row: ItemRow): ItemRow | null => {
    // The build's first Legendary with enough archive players (2026-11-27: the 16.23 refresh led Jarvan IV with Hubris,
    // which no archived player bought first, so the next core item's first-buyers stand in).
    const e = row.items
      .filter((i) => itemTier(i) === "legendary")
      .map((i) => firstItemStarts[String(base10k(i))])
      .find((x) => x && x.players >= MIN_FIRST_ITEM_PLAYERS);
    if (!e) return null;
    for (const [items, n] of e.starts) {
      const r: ItemRow = { items: items.map(known), winRate: NaN, pickRate: 0, lift: 0 };
      // Every item goes into the build: players who rush Trinity Force are mostly other champions, and Ezreal's Tear
      // isn't Gnar's start.
      if (n >= MIN_FIRST_ITEM_START && starterFits(r.items, withBootsOf(row, [...row.items, ...(row.rest ?? [])]), itemParts, (i) => itemTier(i) === "consumable")) return r;
    }
    return null;
  };
  const cardStart = page0Start ?? (core[0] ? estimatedStart(core[0]) : null);
  // The app can open a path with another of its items (the engine's firstBuys: Jinx's Yun Tal before The Collector),
  // and the start then has to lead into that one (Nico 2026-12-24, Ashe: a start that "doesn't match with Yun Tal";
  // Jinx showed Boots + Serrated Dirk with Yun Tal next, while 45 of 60 archived Jinx players who finished Yun Tal first
  // started B. F. Sword). The same rule as the path's own start (leadIn), for each item of the path that could come first.
  const startsByFirst = (c: ItemRow, start: ItemRow | null): { first: number; start: ItemRow }[] => {
    if (!start || start.estimated) return [];
    const path = [...new Set([...c.items, ...(c.rest ?? []), ...(c.full ?? []).map((r) => r.items[0])])].filter((i) => !isBoots(i));
    return path.flatMap((first) => {
      const st = leadIn({ ...c, items: [first, ...c.items.filter((i) => i !== first)] }, start, scoredStart);
      return st && st !== start ? [{ first, start: st }] : [];
    });
  };
  const overlap = (a: number[], b: number[]) => a.filter((i) => b.some((j) => base10k(j) === base10k(i))).length;
  // The style the card's core belongs to: most items shared with a style's core, then with its later items (a core
  // no style's core holds, Gnar's Heartsteel + Warmog's + Overlord's, is tank by its later items, not the first
  // style listed, which read it as AP; path cross-check 2026-11-28).
  const fitOf = (a: Archetype) => overlap(a.core ?? [], core[0]?.items ?? []) * 10 + overlap(a.later ?? [], core[0]?.items ?? []);
  // A core no style shares an item with gets no style toggle rather than a wrong label (Malphite's tank core
  // against his AP and enchanter styles).
  // A played style never holds the card: Xin Zhao's AP style (niche_builds.json `played`) shares Dusk and Dawn with it.
  const holders = archetypes.filter((a) => !a.played);
  const bestArch = core[0] && archetypes.length > 1 && holders.length ? holders.reduce((best, a) => (fitOf(a) > fitOf(best) ? a : best)) : null;
  const mainArch = bestArch && fitOf(bestArch) > 0 ? bestArch : null;
  // Each style's DeepScore comes from all of its style's games, the card's style too, scored together with the
  // champion's cores (Nico chose "Same scoring for all tabs" 2026-11-28): the card's style used its single best core
  // (AP Sylas 53.7%, DeepScore 62) against the others' style averages (crit Sylas 52.7%, 51), so the comparison
  // favoured whichever style held the card. Same scoring: crit Sylas 55 vs AP 32; the default tab changes on 9 of 35
  // champions with two or more styles; card paths on the held-out archive fair test +0.6 +- 0.4 pts.
  // A style's share of the champion's games, from its players' legendary buys (each buy split across the item's
  // styles). The feed lists only a champion's top few 3-item cores, so the archetype's share (among those) put AP
  // Ezreal at 93% where 41% of his typed buys are AP, and AP Ashe at 92% (champion study 2026-11-28). Niche builds
  // keep their own share of games. Estimated: a buy share stands for a share of players.
  // The split itself, each style's share of the champion's styled legendary buys (adds up to 1): the page's build tabs
  // read it by the style each displays (lib/tab-shares.ts).
  const styleSplit = (() => {
    const n: Record<string, number> = {};
    let t = 0;
    for (const r of single) {
      if (r.tier !== "legendary") continue;
      const st = buildStyles(itemRoles(r.items[0]));
      if (!st.length) continue;
      t += r.pickRate;
      for (const x of st) n[x] = (n[x] ?? 0) + r.pickRate / st.length;
    }
    return { n, t };
  })();
  const buyShare = (() => {
    const { n, t } = styleSplit;
    // A style with no build of its own counts toward the champion's build of the same kind (crit and lethality
    // Ezreal buy toward his AD build), the biggest one when there are two.
    const kindOf = (x: string) => (x === "ap" || x === "enchanter" ? "ap" : x === "tank" ? "tank" : "ad");
    const shown = archetypes.filter((a) => !a.niche).map((a) => a.style);
    const out: Record<string, number> = Object.fromEntries(shown.map((x) => [x, n[x] ?? 0]));
    for (const [x, v] of Object.entries(n)) {
      if (shown.includes(x)) continue;
      const to = shown.filter((y) => kindOf(y) === kindOf(x)).sort((a, b) => (n[b] ?? 0) - (n[a] ?? 0))[0];
      if (to) out[to] += v;
    }
    return (a: Archetype) => (a.niche || !t || !out[a.style] ? a.share : Math.round((out[a.style] / t) * 1000) / 1000);
  })();
  // styleContender (Nico 2026-12-11, STYLE_CONTEND_SHARE): a niche or played style with 5%+ of the champion's games
  // whose core items, each 2%+ of games (RECOMMENDED_MIN_PICK), win clearly more than the card path's item at the same
  // legendary buy slot (the champion's own players' median slot, else all players', else its place in the core; item
  // win rates without augment-driven players, augmentFree): mean lead 1+ point and 2+ standard errors (the card's
  // clear bar). Comparing at the same slot keeps late items' longer-game win rates out of it. Research:
  // research/style-gaps/contenders.py (Rakan enchanter +3.4, Nasus fighter +2.5, Nunu tank +2.1, Tahm Kench AP +1.9).
  // each style tab's DeepScore (the tabs' sort below; the contender guard)
  const tabScores = (() => {
    const others = archetypes.map((a) => ({ style: a.style, items: [] as number[], winRate: a.win_rate, pickRate: a.share, lift: a.win_rate - base, games: a.games }));
    const scored = scoreRows([...core.map((c) => ({ ...c, style: "" })), ...others], FIT.items, { bound: true });
    return new Map(archetypes.map((a) => [a.style, scored.find((r) => r.style === a.style)?.deepScore]));
  })();
  const contender = (() => {
    if (!core[0]) return null;
    const legendary = (i: number) => itemTier(i) === "legendary";
    const path = [...buildOrder(core[0]), ...(core[0].full ?? []).map((x) => x.items[0])].filter(legendary);
    if (!path.length) return null;
    const ownSlots = BUY_SLOT.champions[alias.toLowerCase().replace(/[^a-z]/g, "")] ?? {};
    const freeOf = (i: number) => {
      const r = single.find((x) => x.tier === "legendary" && boughtForm(x.items[0]) === boughtForm(i));
      if (!r || !r.games) return null;
      const wr = r.winRate - (r.augmentFree?.points ?? 0) / 100;
      return { wr, var: (r.winRate * (1 - r.winRate)) / r.games, pick: r.pickRate };
    };
    const lead = (a: Archetype) => {
      const ds: number[] = [];
      let v = 0;
      const slots = (a.core ?? []).map((i0, k) => { const i = bought(i0) % 10000; return ownSlots[String(i)] ?? BUY_SLOT.items[String(i)] ?? k + 1; });
      // A style is a build its players open with: core items bought 4th or later on average are another build's late
      // items (Nico 2026-12-11, Zeri: Bloodthirster and Mercurial come 5th in her crit builds), which card slot swaps judge.
      if (slots.reduce((x, y) => x + y, 0) / Math.max(1, slots.length) > 3) return null;
      for (const [k, i0] of (a.core ?? []).entries()) {
        const i = bought(i0);
        const s = freeOf(i);
        if (!s || s.pick < recommendedFloor(id, i)) return null;
        const slot = slots[k];
        const j = path[Math.min(path.length, slot) - 1];
        const t = boughtForm(j) === boughtForm(i) ? null : freeOf(j);
        if (!t) continue;
        ds.push(s.wr - t.wr);
        v += s.var + t.var;
      }
      if (ds.length < 2) return null;
      const m = ds.reduce((x, y) => x + y, 0) / ds.length;
      const se = Math.sqrt(v) / ds.length;
      return m >= 0.01 && m >= 2 * se ? m : null;
    };
    return archetypes
      // any other style, not only niche ones (hidden-issue sweep 2026-12-14: Shaco's AP build, 45% of his games, never
      // contended with his lethality card, though its tab scored 66 to 41; Nico: "Fix all these")
      // the share the tab shows (buyShare), not the archetype feed's share among its top cores
      .filter((a) => !a.variant && buyShare(a) >= STYLE_CONTEND_SHARE && a.style !== mainArch?.style)
      // ... and never a style whose tab scores below the card's own (Nico's card 2026-12-24 "Stop Aatrox's tank build from
      // beating his stronger lethality build?": "Add the guard"): single items can lead at their slots while the whole
      // build wins less (Aatrox's tank tab 44 vs lethality 65, 47.9% vs 51.4%; Warmog's +3.3 vs Endless Hunger alone)
      .filter((a) => !mainArch || (tabScores.get(a.style) ?? 0) >= (tabScores.get(mainArch.style) ?? 0))
      .map((a) => ({ style: a.style, lead: lead(a) }))
      .filter((x): x is { style: string; lead: number } => x.lead !== null)
      .sort((x, y) => y.lead - x.lead)[0]?.style ?? null;
  })();
  const archScores = (() => {
    return archetypes
      .map((a) => ({ style: a.style, deepScore: tabScores.get(a.style) }))
      .sort((x, y) => {
        // usual styles, then niche builds, then played styles (page tabs only, last so the apps' tab numbers hold)
        // ... except a contending style (styleContender), which leads.
        const rank = (st: string) => { const a = archetypes.find((b) => b.style === st); return st === contender ? -1 : a?.played ? 2 : a?.niche ? 1 : 0; };
        return rank(x.style) - rank(y.style) || (y.deepScore ?? 0) - (x.deepScore ?? 0);
      });
  })();
  const builds: BuildOption[] = !mainArch
    ? []
    : archScores
        .map((sc) => {
          const a = archetypes.find((x) => x.style === sc.style)!;
          const augs = a.niche ? [...(a.triggers ?? [])] : Object.values(a.augments ?? {}).flat();
          const nicheOf = a.niche
            ? { niche: true, triggers: a.triggers ?? [], ...(a.style === contender ? { contends: true } : {}), ...(a.played ? { played: true } : {}), ...(a.variant ? { base: a.base, variant: a.variant, reason: a.reason, sim: a.sim } : {}) }
            : a.style === contender ? { contends: true } : {};
          if (a === mainArch)
            return { style: a.style, share: buyShare(a), games: a.games, winRate: a.win_rate, deepScore: sc.deepScore ?? 50, main: true,
              core: core[0], itemStyle: pathStyle(tabPath(core[0]), labelRoles, a.style), start: cardStart, situational: situationalItems(core[0], single, full, traits), augmentSwaps: swapsFor(core[0]), rush: rushParts(core[0].items[0], itemRecipe), augments: augs, skills: skillsFor(a.style) };
          // A style's items in the form you buy (Karma's enchanter core listed Diadem of Songs, which only Whispering Circlet
          // turns into; the main core already reads the bought form, card-score boughtForm).
          const coreIds = [...new Set((a.core ?? []).map(bought))];
          // A style whose core already holds boots (Bel'Veth: Gluttonous Greaves) gets no second pair.
          const coreHasBoots = coreIds.some((i) => itemTier(i) === "boots");
          // The style's boots by DeepScore, as the card's own (withBoots; Nico 2026-11-21: Zeri's card showed Berserker's
          // Greaves over the higher scoring Gluttonous Greaves): among the champion's boots of the style's type that are
          // bought at least BOOTS_FLOOR as often as its most bought pair, the best scored. The archetype's pick (the most
          // bought fitting pair) stands when none scores higher (Karma's enchanter tab: Sorcerer's Shoes, DeepScore 30 at
          // 46.1%, over Ionian Boots of Lucidity, 58 at 49.2%, bought about as often).
          const styleBoots = (fallback: number | undefined): number | undefined => {
            const pool = !keptBoots.length || !vetoFits(coreIds) ? boots : keptBoots;
            const top = Math.max(0, ...pool.map((r) => r.pickRate));
            const want = a.style === "tank" ? "tank" : STYLE_TYPE_OF[a.style] ?? null;
            const cur = pool.find((r) => r.items[0] % 10000 === (fallback ?? -1) % 10000);
            const best = pool
              .filter((r) => r.pickRate >= BOOTS_FLOOR * top && (!want || itemRoles(r.items[0]).includes(want)))
              .sort((x, y) => (y.deepScore ?? -1) - (x.deepScore ?? -1))[0];
            return best && (best.deepScore ?? -1) > (cur?.deepScore ?? -1) ? known(best.items[0]) : fallback;
          };
          const bootsId = noBoots || coreHasBoots ? undefined : a.boots?.[0] !== undefined ? styleBoots(known(a.boots[0])) : undefined;
          const row: ItemRow = { items: coreIds, ...rated(a.win_rate, a.share), boots: bootsId, bootsAt: bootsId !== undefined ? (playedSlot ?? undefined) : undefined };
          // Tear only when this style makes something of it (tank Yuumi starts without the enchanter style's Tear).
          // (its core and the later items that fit in six; Winter's Approach 5th in tank Yuumi's list doesn't)
          const styleSix = [...coreIds, ...(a.later ?? []).map(bought).filter((i) => !coreIds.includes(i)).slice(0, Math.max(0, 6 - coreIds.length - (bootsId !== undefined ? 1 : 0)))];
          const styleTear = styleSix.some((i) => itemParts(i).includes(TEAR));
          const tearOk = (r: ItemRow) => !hasTear(r) || needsEarlyMana || styleTear;
          // ... and a niche style that begins like the card leaves the card's Tear out when it makes nothing of it.
          const nicheStart = (r: ItemRow | null): ItemRow | null =>
            !r || tearOk(r) ? r : r.items.some((i) => i % 10000 !== TEAR) ? { ...r, items: r.items.filter((i) => i % 10000 !== TEAR) } : null;
          const st = leadIn(row, scoredStart.find((r) => startFollowed(r) && fits(row)(r) && tearOk(r)) ?? scoredStart.find((r) => !offDefault(r) && fits(row)(r) && tearOk(r)) ?? null, scoredStart, tearOk);
          const ordered = buyingOrder(st ? startFirst(coreIds, st.items, itemParts, starterTier) : coreIds, buyRows).items;
          // The style's later items fill the path to six (core, boots and rest), then the champion's six-item builds holding
          // that core (restOfBuild) when the style names too few (champion audit 2026-11-28: crit Bel'Veth showed seven
          // items, its 3-item core + boots + 3 later; fighter Ezreal four, no later items).
          const room = Math.max(0, 6 - ordered.length - (bootsId !== undefined ? 1 : 0));
          const fromLater = withoutClashes([...new Set((a.later ?? []).map(bought))].filter((i) => !ordered.includes(i)), ordered).slice(0, room);
          const filled = [...fromLater, ...withoutClashes(restOfBuild([...ordered, ...fromLater], bootsId, full, isBoots), [...ordered, ...fromLater])].slice(0, room);
          const c0: ItemRow = { ...row, items: ordered, rest: filled };
          // a variant's path holds its own later items (its signature item 4th), not the champion's usual picks
          const c1: ItemRow = withLater(c0, a.variant ? fromLater : []);
          const rowOf = (i: number): ItemRow => single.find((r) => r.items[0] === i) ?? { items: [i], winRate: NaN, pickRate: 0, lift: 0 };
          const c: ItemRow = a.variant ? { ...c1, full: fromLater.map(rowOf) } : c1;
          // The style's own starters only when they fit its build: the estimate falls back to the champion's most picked
          // starter of any style (crit Miss Fortune got Fated Ashes + Tear; champion review 2026-11-24, G4).
          const own: ItemRow | null = a.starters?.length ? { items: a.starters.map(known), winRate: NaN, pickRate: 0, lift: 0 } : null;
          // The style's own starters only when no augment drives them (Armored Impact's Chain Vest on tank Volibear).
          const driven = (r: ItemRow) => starting.some((x) => x.augment && x.items.length === r.items.length && x.items.every((i) => r.items.includes(i)));
          // A niche build with no start of its own begins like the champion's card (its players' starts aren't known apart).
          const start = st ?? (own && fits(row)(own) && tearOk(own) && !driven(own) ? own : null) ?? estimatedStart({ ...row, items: ordered }) ?? (a.niche ? nicheStart(cardStart) : null);
          return { style: a.style, share: buyShare(a), games: a.games, winRate: a.win_rate, deepScore: sc.deepScore ?? 50, main: false, ...nicheOf,
            core: c, itemStyle: null as string | null, start, situational: situationalItems(c, single, full, traits), augmentSwaps: swapsFor(c), rush: rushParts(c.items[0], itemRecipe), augments: augs, skills: skillsFor(a.base ?? a.style) };
        });
  // A style tab is named by the path it opens on (its DeepBuild: the simulator's path where real games agree).
  for (const b of builds) if (!b.main) b.itemStyle = pathStyle(tabPath(tabDeepCore(alias, b)), labelRoles, b.base ?? b.style);
  // AP Ashe follows AramHex's Archmage guide (Nico 2026-11-24): the haste route, from her AP build's own items.
  const apArch = id === ASHE ? archetypes.find((a) => a.style === "ap") : undefined;
  if (apArch) {
    const scoreOf = new Map(single.map((r) => [base10k(r.items[0]), r.deepScore ?? 0]));
    const routes = archmageRoutes([...(apArch.core ?? []), ...(apArch.later ?? [])], apArch.boots?.[0], (i) => scoreOf.get(base10k(i)) ?? 0)
      .map((r) => ({ ...r, items: r.items.map(known) }));
    for (const b of builds) if (b.style === "ap") b.archmage = routes;
  }
  // With extra gold the apps spend the rest on the parts of the item an augment start leads to (Nico chose
  // 2026-11-24): Upgrade X -> X; Wooglet's Witchcap -> Rabadon's Deathcap (its quest needs it, and it holds the
  // Needlessly Large Rod players start); else the first item of the champion's builds that the start builds into.
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const legendaries = [...all.values()].filter((it) => it.id < 10000 && itemTier(it.id) === "legendary");
  const towardOf = (aug: number, start: number[]): number | null => {
    const name = AUGS[String(aug)] ?? "";
    const up = /^Upgrade:?\s+(.+)$/i.exec(name);
    const want = up ? norm(up[1]) : "";
    const hit = want ? legendaries.find((it) => norm(it.name) === want) ?? legendaries.find((it) => norm(it.name).startsWith(want) || norm(it.name).endsWith(want)) : undefined;
    if (hit) return hit.id;
    if (/wooglet/i.test(name)) return RABADONS;
    const need = start.filter((i) => !starterTier(i));
    if (!need.length) return null;
    const pool = [...(core[0]?.items ?? []), ...builds.flatMap((x) => x.core.items)].filter((i) => !isBoots(i));
    return pool.find((x) => need.every((n) => itemParts(x).includes(n))) ?? null;
  };
  const page = {
    builds,
    styleSplit: styleSplit.t ? Object.fromEntries(Object.entries(styleSplit.n).map(([x, v]) => [x, v / styleSplit.t])) : {},
    winRate: base,
    skills,
    starting,
    // The card shows a starter only when one fits its core; the full list below keeps every row.
    cardStart,
    startByFirst: core[0] ? startsByFirst(core[0], cardStart) : [],
    earlyMana: needsEarlyMana,
    popular,
    typeShare,
    // Per style (Nico 2026-11-28 replay: one Infinity Edge switched Karthus and Shyvana to crit, Scopier Weapons gave
    // Twisted Fate lethality; their damage type passed, the style itself is 0.2-2% of their buys).
    styleShare: (() => {
      const of = (pick: (r: ItemRow) => number) => {
        const n: Record<string, number> = { crit: 0, onhit: 0, lethality: 0, ap: 0, fighter: 0 };
        let t = 0;
        for (const r of single) {
          if (r.tier !== "legendary") continue;
          const st = itemStyles(itemRoles(r.items[0]));
          if (!st.length) continue;
          const p0 = pick(r) || 0;
          t += p0;
          for (const x of st) n[x] += p0;
        }
        return t ? Object.fromEntries(Object.entries(n).map(([x, v]) => [x, Math.round((v / t) * 1000) / 1000])) : null;
      };
      const now = of(pickNow) ?? { crit: 0, onhit: 0, lethality: 0, ap: 0, fighter: 0 }, before = of(pickBefore);
      return before ? Object.fromEntries(Object.entries(now).map(([x, v]) => [x, gate(v, before[x])])) : now;
    })(),
    critShare: (() => {
      const of = (pick: (r: ItemRow) => number) => {
        let c = 0, t = 0;
        for (const r of single) {
          if (r.tier !== "legendary") continue;
          const p0 = pick(r) || 0;
          t += p0;
          if (itemRoles(r.items[0]).includes("crit")) c += p0;
        }
        return t ? Math.round((c / t) * 1000) / 1000 : NaN;
      };
      const now = of(pickNow);
      return Number.isFinite(now) ? gate(now, of(pickBefore)) : 0;
    })(),
    // The champion's own finished legendaries with OWN_ITEM_MIN+ games and OWN_ITEM_SHARE+ of its games, most bought first: a build switch (an augment
    // or an owned item of another type) re-plans from these only, never from other champions' builds (Nico 2026-11-29:
    // "make sure no champs are pulling from others since every case is unique").
    bought: single.filter((r) => r.tier === "legendary" && (r.games ?? 0) >= OWN_ITEM_MIN && r.pickRate >= OWN_ITEM_SHARE).sort((x, y) => (y.games ?? 0) - (x.games ?? 0))
      .map((r): [number, number] => [r.items[0], Math.round(r.games ?? 0)]),
    boots: noBoots ? [] : boots,
    core,
    full,
    items: noBoots ? single.filter((r) => r.tier !== "boots") : single,
    ...earlierSingles(id, raw, new Set(single.map((r) => r.items[0] % 10000)), (i) => all.has(i) && !rewards.has(i) && !(noBoots && itemTier(i) === "boots")),
    situational: situationalItems(core[0], single, full, traits),
    // A tab per real build style (tank and AP Alistar), each with its own situational items.
    buildStyles: styleCores(core, itemClasses).map((s) => ({ ...s, situational: situationalItems(s.core, single, full, traits), rush: rushParts(s.core.items[0], itemRecipe) })),
    rush: core[0] ? rushParts(core[0].items[0], itemRecipe) : [],
    get recommended() {
      const r = recommendedOf();
      // Its start leads into its own first item, not the card core's: Zilean's Rod of Ages path took the start for his
      // card's Lich Bane (Blasting Wand + Tear, 55.3%) over Sapphire Crystal + Ruby Crystal + Tear (59.4%, and all 34
      // archived buyers finished Rod of Ages first). Nico's card 2026-12-24.
      const starts = r ? startsFor(r).filter((x) => !offDefault(x)) : [];
      const start = r ? (leadIn(r, starts.find(fits(r)) ?? null, starts) ?? estimatedStart(r)) : null;
      const value = r
        ? { core: r, start, startByFirst: startsByFirst(r, start), situational: situationalItems(r, single, full, traits), rush: rushParts(r.items[0], itemRecipe), augmentSwaps: swapsFor(r), style: pathStyle(tabPath(r), labelRoles) }
        : null;
      Object.defineProperty(this, "recommended", { value, enumerable: true });
      return value;
    },
    coreStyle: core[0] ? pathStyle(tabPath(core[0]), labelRoles) : null,
    popularStyle: (popular ?? core[0]) ? pathStyle(tabPath(popular ?? core[0]), labelRoles) : null,
    swaps: upgradeSwaps(
      [...augments].sort((x, y) => y.pickRate - x.pickRate),
      [...(core[0]?.items ?? []), ...(core[0] ? sameStyle(single.filter((r) => r.tier === "legendary"), core[0].items, itemClasses) : []).map((r) => r.items[0])]
        .filter((i, k, a) => a.indexOf(i) === k)
        .flatMap((i) => (all.get(i) ? [{ id: i, name: all.get(i)!.name }] : [])),
    ),
    augmentSwaps: swapsFor(core[0]),
    // Starts above the starting gold, best DeepScore first, the ones fitting the main core first: the apps use the
    // first one you can afford when you start with extra gold (Debonair, Upgrade augments).
    richStarts: [...startPool.filter((r) => !r.augment && overBudget(r))]
      .sort((x, y) => Number(core[0] ? fits(core[0])(y) : 0) - Number(core[0] ? fits(core[0])(x) : 0) || (y.deepScore ?? 0) - (x.deepScore ?? 0))
      .map((r) => ({ items: r.items, cost: startCost(r) })),
    augmentStarts: Object.entries(b?.augment_starts ?? {}).map(([a, items]) => ({ augment: Number(a), items, toward: towardOf(Number(a), items) })),
    augments,
    mates,
    styles,
    changes,
    modifiers,
    stats: client?.stats ?? null,
    skillsStale: false,
    // Cores from an earlier patch's real buying orders also count: AramHex's newest own cores when the live patch
    // carries them over (data/aramhex/merge.py core_patch).
    coreFromEarlier: coreFromEarlier || (!early && !!b?.core_patch),
    coreDerived: !early && !!b?.derived?.includes("items.core"),
    buildsEstimated: !!early,
  };
  const used = new Set(
    [page.starting, page.boots, page.core, page.full, page.items, page.earlierItems]
      .flat()
      .flatMap((r) => (r.boots ? [r.boots, ...r.items] : r.items))
      .concat(page.rush, page.swaps.map((s) => s.item), page.buildStyles.flatMap((s) => s.rush), page.core.flatMap((c) => c.rest ?? []))
      .concat(page.builds.flatMap((b) => [...b.core.items, ...(b.core.boots !== undefined ? [b.core.boots] : []), ...(b.core.rest ?? []), ...(b.start?.items ?? []), ...b.rush, ...b.situational.flatMap((s) => s.options.flatMap((o) => o.items))]))
      .filter((i) => all.has(i)),
  );
  const itemInfo = Object.fromEntries(
    [...used].map((i) => [
      i,
      { name: all.get(i)!.name, icon: all.get(i)!.icon },
    ]),
  );
  return { ...page, itemInfo };
}

/** Smallest game count n (up to SMALL_SAMPLE) whose k/n rounds to the 4-decimal win rate, else undefined. */
function smallDenominator(win: number): number | undefined {
  for (let n = 1; n <= SMALL_SAMPLE; n++) if (Math.abs(Math.round(win * n) / n - win) < 5e-5) return n;
  return undefined;
}

/**
 * The 101 feed's own champion sample behind its six-item builds when it is tiny, else undefined. Those rows carry
 * only pick and win rates, so their games come from the AramHex champion sample (rated), which can be hundreds of
 * times larger: on 2026-11-29 every one of Ryze's ten builds had a win rate of exactly k/n with n <= 17 (5/9, 9/17,
 * 4/13), about 1,500 feed games behind 850k AramHex ones, so a 9-game build out-scored 1.1M-game Archangel's cores.
 * When most rows (SMALL_SHARE) are exact small fractions, which happens by chance for about 1 row in 10 with a large
 * sample, the sample is estimated as the median of n / pick rate. Estimated: n is the smallest fraction that fits, so
 * it can be half or a third of the real count (4/9 = 8/18), which only makes these builds count for less.
 */
function feedSample(list: Raw[] | undefined): number | undefined {
  // Rows with their own counts (the early-window blend, data/estimates/early_builds.json) keep them.
  if ((list ?? []).some((r) => r.games)) return undefined;
  const rows = (list ?? []).filter((r) => r.win_rate !== undefined && r.pick_rate > 0);
  if (rows.length < 5) return undefined;
  const fit = rows.flatMap((r) => {
    const n = smallDenominator(r.win_rate!);
    return n ? [n / r.pick_rate] : [];
  });
  if (fit.length < SMALL_SHARE * rows.length) return undefined;
  fit.sort((x, y) => x - y);
  return fit[Math.floor(fit.length / 2)];
}

type EarlyBuilds = {
  champions?: Record<string, { estimated: boolean; full_builds: Raw[]; core: Raw[]; other: Raw[] }>;
};

/** The champion's estimated core, full builds and single items while its builds have too few games, else null. */
function earlyBuilds(id: number): Pick<Required<Builds>["items"], "core" | "full_builds" | "other"> | null {
  const c = readRepoJson<EarlyBuilds>("data/estimates/early_builds.json")?.champions?.[String(id)];
  if (!c?.estimated || !c.full_builds.length) return null;
  return { core: c.core, full_builds: c.full_builds, other: c.other };
}


/** A Legendary that transforms (Archangel's Staff, Manamune, Winter's Approach; lib/items.ts transformsInto, from the
 *  game's item data) whose row has real game counts: AramHex's rows count the transformed form's games under the item
 *  bought (data/aramhex/fetch.py with_transformed), so its win rate is whole games, not the inventories of games that
 *  ended before it finished (why lib/items.ts ranked leaves such items unscored). Unscored they could never reach the
 *  card (sweep 2026-12-07: Kassadin's Archangel's Staff, 85% of his games, was on none of its lists). */
const boughtWhole = (r: ItemRow): boolean =>
  !ranked(r.items[0]) && (r.games ?? 0) > 0 && transformsInto(r.items[0]) !== undefined && itemTier(r.items[0]) === "legendary";
const scorable = (r: ItemRow): boolean => ranked(r.items[0]) || boughtWhole(r);
/** Single items best DeepScore first; boughtWhole rows are scored on the other items' scale, so no other item's score
 *  moves (card-score scoreRows extra). */
const scoreSinglesWith = (list: ItemRow[]): ItemRow[] => {
  const scored = list.filter((r) => ranked(r.items[0])), extra = list.filter(boughtWhole);
  return scored.length ? scoreRows(scored, FIT.items, { bound: true, extra }) : extra;
};

/** data/estimates/item_slot_lead.py: the win-rate change when an item is bought in legendary slot 1 to 6 rather than at
 *  all, shrunk (the champion's own where it has its own, else all champions'). */
const SLOT_LEAD = itemSlotLead as unknown as { all: Record<string, number[]>; champions: Record<string, Record<string, number[]>> };

/**
 * The legendaries' DeepScores when bought in each legendary slot (Nico 2026-12-12: "see if deepscore can be adjusted
 * for item when taken at certain slot like first"): each item's win rate plus its slot change (SLOT_LEAD), every
 * legendary scored together the way the page scores items (scoreSinglesWith), so an item with no slot data keeps about
 * its overall score. Index 0 is the 1st item; each map is item id -> DeepScore. `anyAugments`: scored with every player,
 * augment-driven ones in (the All items "Any augments" view, as tieredAnyAugments).
 */
export function slotDeepScores(alias: string, list: ItemRow[], anyAugments = false): Map<number, number | undefined>[] {
  const id = IDS[alias];
  const own = SLOT_LEAD.champions[String(id)] ?? {};
  const seen = new Set<number>();
  const legend = list.filter((r) => r.items.length === 1 && itemTier(r.items[0]) === "legendary" && !seen.has(r.items[0]) && seen.add(r.items[0]));
  return Array.from({ length: 6 }, (_, k) => {
    const at = (i: number) => {
      const b = String(i >= 100000 ? i % 10000 : i);
      return (own[b] ?? SLOT_LEAD.all[b])?.[k] ?? 0;
    };
    const moved = legend.map((r) => {
      if (anyAugments) r = { ...r, augmentFree: undefined };
      const d = at(r.items[0]);
      if (!d) return { ...r, deepScore: undefined, deepEdge: undefined };
      const pooled = (r as { pooled?: Pooled }).pooled;
      return { ...r, winRate: r.winRate + d, deepScore: undefined, deepEdge: undefined, ...(pooled ? { pooled: { ...pooled, winRate: pooled.winRate + d } } : {}) };
    });
    return new Map(scoreSinglesWith(moved).map((r) => [r.items[0], r.deepScore]));
  });
}

/** All items scored with every player, augment-driven ones in (the All items "Any augments" view, Nico 2026-12-11). */
export const tieredAnyAugments = (list: ItemRow[]): ItemRow[] =>
  tiered(list.map((r) => ({ ...r, augmentFree: undefined, deepScore: undefined, deepEdge: undefined })));

/** Every single item the champion builds, grouped by shop tier (Legendary, Boots, Epic...) and best DeepScore first within each tier. */
function tiered(list: ItemRow[]): ItemRow[] {
  const seen = new Set<number>();
  const one = list.filter(
    (r) =>
      r.items.length === 1 && !seen.has(r.items[0]) && seen.add(r.items[0]),
  );
  // Components and items that transform are listed after the scored ones, by pick rate, without a DeepScore (lib/items.ts ranked).
  return ITEM_TIERS.flatMap((tier) => {
    const inTier = one.filter((r) => itemTier(r.items[0]) === tier);
    const unscored = inTier.filter((r) => !scorable(r)).sort((x, y) => y.pickRate - x.pickRate);
    return [...scoreSinglesWith(inTier), ...unscored].map((r) => ({ ...r, tier }));
  });
}

/**
 * Each core build with its boots: among the boots bought alongside it in six-item builds that may lead the boots list
 * (lib/card-score.ts canLead: MIN_GAMES real games, else ITEM_FOLLOWING of the most common pairing), the one with the
 * best DeepScore on the boots list, so the most popular
 * pairing doesn't win on popularity alone (Nico, 2026-11-21: Zeri's card showed Berserker's Greaves over the higher
 * scoring Gluttonous Greaves); the best boots overall when no six-item build has the core. Then
 * when to buy them: the simulated step for that core, else the step the champion's other cores use most with those boots.
 */
function withBoots(
  core: ItemRow[],
  full: ItemRow[],
  scored: ItemRow[],
  timing: BootsTiming["champions"][string],
  played?: number,
): ItemRow[] {
  const usual = (boots: number) => {
    const n = new Map<number, number>();
    for (const t of Object.values(timing)) {
      const at = t[String(boots)];
      if (at !== undefined) n.set(at, (n.get(at) ?? 0) + 1);
    }
    return [...n].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0]?.[0];
  };
  return core.map((r) => {
    const share = new Map<number, number>();
    for (const f of full) {
      if (!r.items.every((i) => f.items.includes(i))) continue;
      for (const i of f.items)
        if (itemTier(i) === "boots")
          share.set(i, (share.get(i) ?? 0) + f.pickRate);
    }
    const top = Math.max(0, ...share.values());
    const score = (i: number) => scored.find((b) => b.items[0] === i)?.deepScore ?? -1;
    // With real game counts on the boots list, the boots' own games decide (Nico chose a flat minimum, 2026-11-24).
    const leads = canLead(scored, ITEM_FOLLOWING);
    const counted = scored.length > 0 && scored.every((b) => (gamesOf(b) ?? 0) > 0);
    const ok = (i: number, s: number) => {
      const row = scored.find((b) => b.items[0] === i);
      return counted ? !!row && leads(row) : s >= ITEM_FOLLOWING * top;
    };
    const paired = [...share]
      .filter(([i, s]) => ok(i, s))
      .sort((x, y) => score(y[0]) - score(x[0]) || y[1] - x[1])[0]?.[0];
    const boots = paired ?? scored[0]?.items[0];
    if (boots === undefined) return r;
    const bootsAt = played ?? timing[r.items.join(",")]?.[String(boots)] ?? usual(boots);
    return bootsAt === undefined ? { ...r, boots } : { ...r, boots, bootsAt };
  });
}

/** The legendary items to pick from after this core: scored against each other (the core items would otherwise
 *  crowd every option to the bottom of the scale), items bought with this core first (lib/card-score.ts alongCore). */
function afterCore(core: ItemRow, single: ItemRow[], full: ItemRow[], keepClashes = false, whole = false): ItemRow[] {
  // Never an item the game won't let you own with a core item (Lord Dominik's after Mortal Reminder, Nico
  // 2026-11-23); situational lists keep them, as a swap for the item they clash with.
  // whole: with the items that transform (boughtWhole), scored on the others' scale (the later list's Tear options).
  return alongCore(
    scoreSinglesWith(single.filter((r) => r.tier === "legendary" && (ranked(r.items[0]) || (whole && boughtWhole(r))) && !core.items.includes(r.items[0]) && (keepClashes || clashWith(r.items[0], core.items) === undefined))),
    core.items,
    full,
  );
}

/** Situational items after a core: one row per situation with its items (lib/situations.ts, picked from the pool
 *  bought with this core first), best DeepScore at the top in each row and rows by their best item (Nico 2026-11-24:
 *  "sort by best at top"). */
function situationalItems(core: ItemRow | undefined, single: ItemRow[], full: ItemRow[], traits: { physical: boolean; tank: boolean } | null = null): SituationRow[] {
  if (!core) return [];
  const ds = (r: ItemRow) => r.deepScore ?? -Infinity;
  // Anti-heal only where its Wounds reach enemies for this champion (woundsFit; Nico 2026-11-28, Thornmail on Nami).
  // Physical or magic by the core's damage items when it has any (AP Shaco's core is magic), else the champion's kit.
  const ad = core.items.filter((i) => itemRoles(i).some((x) => ["ad", "crit", "lethality", "onhit", "ability_ad"].includes(x))).length;
  const ap = core.items.filter((i) => itemRoles(i).some((x) => x === "ap" || x === "ap_onhit")).length;
  const fit = traits && { ...traits, physical: ad || ap ? ad > ap : traits.physical };
  // The same flat game floor as a leading item (MIN_GAMES real games on this champion; Nico chose 2026-11-28): Sylas
  // showed Wit's End (115 of ~600,000 games) and Mercurial Scimitar. An item that misses it can still light up in game
  // when an augment you took pulls it (the engine's augment-driven situational entries, from augment holders' games).
  const pool = afterCore(core, single, full, true).filter((r) => woundsFit(itemDescription(r.items[0]), fit) && (gamesOf(r) ?? MIN_GAMES) >= MIN_GAMES);
  // off-class items that clearly beat the champion's average join their situation too (offClassSituational)
  const off = new Set(offClassSituational(pool, core, itemClasses, itemSituation));
  return situational(pool.filter((r) => off.has(r) || sameStyle([r], core.items, itemClasses).length), itemSituation)
    .map((s) => ({ ...s, options: [...s.options].sort((x, y) => ds(y) - ds(x)) }))
    .sort((x, y) => ds(y.options[0]) - ds(x.options[0]));
}

// One DeepScore rule for every list (Nico chose "Same rule everywhere", 2026-11-24): the Tier List's bound rule with
// the items fit (lib/card-score.ts scoreRows) for boots, cores, six-item builds, build styles and single items, as for
// augments and spell pairs; starters too, on their pooled numbers (see startRows). Next-patch backtest (analysis/scoring/consistency.py) against the old
// shrunk-only rule: boots top pick -0.10 ± 0.06 pts, cores 0.00, ranking equal or better (boots rho 0.861 -> 0.862,
// thin data 0.817 -> 0.825); rarely picked rows that lead (flat 1,000-game minimum) kept 260 of 261.
const scoreItems = (list: ItemRow[]): ItemRow[] => scoreRows(list, FIT.items, { bound: true });
const scoreSingles = scoreItems;



/** EARLIER_ITEM_GAMES: the same floor the live patch's single items use (data/aramhex/merge.py MIN_ITEM_GAMES). */
const EARLIER_ITEM_GAMES = 100;

/** The previous AramHex patch's single items for this champion that the live list lacks (ChampionPage.earlierItems). */
type ItemsFile = Record<string, { all: [number, number]; items: Record<string, [number, number]> }>;
// Read once per patch: every champion page (and the tests that build them all) would otherwise parse it again.
const earlierFiles = new Map<string, ItemsFile | null>();
const earlierItemsFile = (patch: string) => {
  if (!earlierFiles.has(patch)) earlierFiles.set(patch, readRepoJson<ItemsFile>(`data/aramhex/patches/${patch}/items.json`));
  return earlierFiles.get(patch)!;
};

function earlierSingles(
  id: number,
  raw: { aramhex_patch?: string } | null,
  have: Set<number>,
  keep: (item: number) => boolean,
): { earlierItems: ItemRow[]; earlierPatch: string | null } {
  const none = { earlierItems: [], earlierPatch: null };
  const live = raw?.aramhex_patch;
  const patches = readRepoJson<{ patches: string[] }>("data/aramhex/patches/index.json")?.patches ?? [];
  const at = live ? patches.indexOf(live) : -1;
  if (at < 1) return none;
  const prev = patches[at - 1];
  const t = earlierItemsFile(prev)?.[String(id)];
  if (!t?.all?.[0]) return none;
  const rows: ItemRow[] = Object.entries(t.items)
    .map(([k, [g, w]]) => ({ item: Number(k), g, w }))
    .filter(({ item, g }) => g >= EARLIER_ITEM_GAMES && !have.has(item % 10000) && keep(item))
    .sort((x, y) => y.g - x.g)
    .map(({ item, g, w }) => ({ items: [item], winRate: w / g, pickRate: g / t.all[0], lift: 0, games: g, tier: itemTier(item) }));
  return { earlierItems: rows, earlierPatch: rows.length ? prev : null };
}
