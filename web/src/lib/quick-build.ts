// The champion page's quick build for every champion, with names and icons resolved: skill order, summoner
// spells, boots, core and situational items, and the top augments as ranked on the page. Feeds /data/watch.json (Apple Watch)
// and /data/overlay.json (the desktop app's in-game overlay).
import { clashWith } from "./item-limits";
import { readRepoJson } from "./repo-data";
import { skillRanks } from "./skill-orders";
import championIds from "@/data/champion-ids.json";
import itemBuySlot from "@/data/item-buy-slot.json";
import { AUGMENT_SKILLS, CHAMPION_SKILLS, CHAMPION_SPLITS, type AugmentSkill, type SkillSplit } from "./augment-skills";
import { augmentScores, byScore as augmentOrder, offeredAlone } from "@/lib/champion-augments";
import type { AugmentSwap } from "@/lib/augment-swaps";
import { buildOrder, championPage, recommendedFloor, scoreRows, type ItemRow, type SituationRow } from "@/lib/champion-page";
import { fewPlayersSpell, LATER_ITEMS, spellOrder } from "@/lib/card-score";
import { FIT } from "@/lib/deepscore";
import { buildTabScores, champList } from "@/lib/champions";
import { fillSpells } from "@/lib/fill";
import { liveTiers } from "@/lib/highlights";
import { inMayhem, item } from "@/lib/items";
import { patchName } from "@/lib/patch-name";
import { SITUATIONS } from "@/lib/situations";

/** A rare leading spell pair's reason, as the champion page's "Few players" tag (components/champion/FewPlayers.tsx). */
export type SpellWhy = {
  verdict: "holds" | "tie" | "mixed";
  template: string | null;
  key: string;
  ability: string;
  edge: number | null;
  patches: number;
};
type RareRow = { spells: number[]; verdict: SpellWhy["verdict"]; template: string | null; key: string; ability: string; edge: number | null; patches: unknown[] };
let rareRows: Record<string, RareRow> | null = null;
function rareSpellRow(alias: string, ids: number[]): RareRow | null {
  rareRows ??= readRepoJson<{ champions: Record<string, RareRow> }>("data/estimates/rare_spell_reasons.json")?.champions ?? {};
  const r = rareRows[alias];
  return r && [...r.spells].sort().join("+") === [...ids].sort().join("+") ? r : null;
}

// Split cues re-tested on Mayhem games as the archive grows (data/estimates/split_check.py, Nico approved
// 2026-11-25): a split whose players fall clearly behind the same champion's players who max from the start is dropped.
let splitDrops: Set<string> | null = null;
const droppedSplits = () =>
  (splitDrops ??= new Set(
    Object.entries(readRepoJson<{ champions: Record<string, { verdict: string }> }>("data/estimates/split_check.json")?.champions ?? {})
      .filter(([, v]) => v.verdict === "drop")
      .map(([k]) => k),
  ));

/** The champion's split cue (lib/augment-skills.ts CHAMPION_SPLITS) unless the Mayhem re-test dropped it: the same rule
 *  for the champion page's card and glance row as for the quick build and the apps. */
export function championSplit(alias: string): SkillSplit | null {
  return CHAMPION_SPLITS[alias] && !droppedSplits().has(alias) ? CHAMPION_SPLITS[alias] : null;
}

export const RARITIES = ["prismatic", "gold", "silver"] as const;
export type Rarity = (typeof RARITIES)[number];
export type Named = { name: string; icon: string | null; /** Riot's item or augment id (the Simulator maps builds by it). */ id?: number };

/** Archmage (lib/archmage-route.ts). */
const ARCHMAGE = 2087;

export type QuickBuild = {
  id: string;
  name: string;
  tier: string | null;
  winRate: number | null;
  deepScore: number | null;
  skills: string[];
  /** Q, W, E, R max ranks when they aren't 5/5/5/3 (Udyr 6/6/6/6, Jayce 6/6/6/1); the engine's level-up reminder. */
  ranks?: number[];
  spells: Named[];
  /** Why a rare spell pair without Flash leads (data/estimates/rare_spell_reasons.json, Nico 2026-11-25): set only when
   *  the leading pair is a few-players pair and is the pair the reason was written for. The app shows it on hover. */
  spellWhy?: SpellWhy | null;
  /** Starting items that build into the core (none when no common start does). */
  start: Named[];
  /** Boots (when the champion buys them) and the best core, in buying order. */
  items: Named[];
  /** The rest of the usual six-item build after the core, most built first. */
  rest: Named[];
  /** The items to buy after the core, one by one with their own numbers, as on the champion page's card
   *  (lib/card-score.ts laterItems). */
  later: LaterItem[];
  /** The same items split by the slot players buy them in (4th, 5th, 6th item), when the buying order is known. */
  laterSlots: { slot: number; items: LaterItem[] }[];
  /** The card's top six-item path after the core: the rest of the best real six-item build with a following that holds
   *  the core (lib/card-score.ts realFullPicks), else the best 4th, 5th and 6th picks (fullPicks). */
  full: LaterItem[];
  /** Items to swap in after the core, each with when to buy it ("Vs healing", "With Ethereal Weapon"), as on the
   *  champion page's card, and the build item it replaces when the game won't let you own both (lib/item-limits.ts).
   *  Augment-triggered entries also carry the augment ids and a one-line reason. */
  /** Situation rows best DeepScore first, then augment tips best first (Nico 2026-11-24); each carries its item's
   *  DeepScore so the apps keep that order. */
  situational: (Named & { when: string; why?: string; augments?: number[]; replaces?: Named; deepScore?: number | null })[];
  /** Components to rush for the first core item. */
  rush: Named[];
  /** "This augment upgrades this item" (the augment's own effect). Not a buy-order tip: when to buy it is unmeasured. */
  swaps: { augment: Named; item: Named }[];
  /** Top augments per rarity, each with its DeepScore on this champion when there's an estimate. */
  augments: Record<Rarity, (Named & { deepScore?: number })[]>;
  /** With two or more build styles (crit and AP Ashe): each style's own card, best DeepScore first; the fields above
   *  are the first one's. Augments per style are estimated (build tags). Same switch as the champion page. */
  /** AP Ashe with Archmage (lib/archmage-route.ts): the haste route per set of loop augments, with the AP build's
   *  skill order. The build engine follows it once Archmage is taken. Estimated. */
  archmage?: {
    augment: number;
    style: string;
    skills: string[];
    routes: { with: number[]; eRank: number; need: number | null; reach: boolean; items: Named[]; routeLen: number }[];
  };
  /** Skill max orders once an augment is taken (lib/augment-skills.ts, Nico's calls). The build engine follows them. */
  augmentSkills?: AugmentSkill[];
  /** Points into one ability before the order (lib/augment-skills.ts CHAMPION_SPLITS, Nico's pick). */
  skillSplit?: SkillSplit;
  /** The start once an augment is taken first (Upgrade Stormsurge: Hextech Alternator), estimated. The engine's startFor. */
  /** toward = the item to spend extra gold on with that augment (Upgrade X: X), when there is one. */
  augmentStarts?: { augment: number; start: Named[]; toward?: number }[];
  /** Starts above the starting gold, best first: the engine's startFor takes the first you can afford (Debonair). */
  richStarts?: { start: Named[]; cost: number }[];
  /** The default build's start when the app opens it with another of its items (first = item id), where that start
   *  differs: Jinx with Yun Tal first starts B. F. Sword, not The Collector's Serrated Dirk (Nico 2026-12-24). */
  startByFirst?: { first: number; start: Named[] }[];
  /** The champion's starts from the page's Starter items list with their DeepScore, best first (Nico 2026-12-24: "can
   *  app show other starting item options in list before buying it in game?"). The apps list the ones you can afford
   *  under the Start box and say which build item each leads into. augment = its
   *  buyers mostly took that augment first (Cloth Armor + Chain Vest: Armored Impact), so it's only listed when you did
   *  too. Not the estimated boot starts (a few archived players each). patch = the earlier patch its numbers are from,
   *  when this patch's list doesn't have it. to = the first Legendary nearly all its buyers finish, whatever its parts
   *  could build into (data/estimates/start_leads.py; Dagger + Vampiric Scepter: Blade of the Ruined King). */
  startOptions?: { start: Named[]; deepScore: number; patch?: string; augment?: number; to?: Named }[];
  /** A start too few players buy for a DeepScore, on the champions where it holds up (Nico 2026-12-24: "some low pr high
   *  wr items like guardian's hammer should be considered"): Long Sword + Guardian's Hammer where Hammer's holders win
   *  about as much as Guardian's Blade's or more (data/estimates/guardian_starts.py). ahead = more, beyond noise. */
  rareStart?: { start: Named[]; ahead: boolean; than: string };
  builds: (Pick<QuickBuild, "skills" | "start" | "items" | "rest" | "full" | "later" | "laterSlots" | "situational" | "rush" | "augments"> & { style: string; share: number; deepScore: number; nearBest: boolean })[];
  /** Share of the champion's typed legendary buys that are AP and AD (a build-mix share, not a win or pick rate). */
  typeShare?: { ap: number; ad: number };
  styleShare?: Record<string, number>;
  /** Share of all the champion's legendary buys that are crit items (lib/champion-page.ts critShare). */
  critShare?: number;
  /** The champion's own legendaries with 1,000+ games: [item id, games], most bought first (champion-page bought). */
  bought?: [number, number][];
  /** Every single item's DeepScore on this champion (the champion page's item list), by item id: the apps' ranked
   *  next-item list shows it next to each item (Nico 2026-12-07). */
  itemScores?: Record<number, number>;
  /** Items under RECOMMENDED_MIN_PICK (2%) of the champion's games: the apps' ranked next-item list lets their own
   *  score lift them past the champion's usual items only with a reason from the game (planned, a lit situation, a
   *  passed breakpoint, an augment taken; Nico 2026-12-11: "Ok with rare items topping next list as long as reasoning
   *  makes sense"). */
  rareItems?: number[];
  /** The champion's 3-item cores (champion-page core) with their DeepScore: [item ids, DeepScore]. The apps' ranked
   *  next-item list scores a 2nd or 3rd item by the best core holding it and what you own (Nico 2026-12-10: "Would
   *  prefer score order"). */
  coreScores?: [number[], number][];
  /** Items its real players buy after the 3-item core: the median legendary slot they first buy it in is 4th or later
   *  (data/item-buy-slot.json: the champion's own where 30+ of its players bought it, else all champions). An item's
   *  DeepScore counts the games where it's held at the end, so an item bought late looks strong next to a core's score;
   *  the apps' ranked next-item list lets such an item lead a core slot (1st to 3rd legendary) on its own score only
   *  with a reason from the game, as for rareItems (Nico 2026-12-13, Gwen: Void Staff led over Dusk and Dawn). */
  lateItems?: number[];
  /** Median legendary buy slots, by item id, of its items players buy 3rd or later (every lateItem, plus items bought
   *  3rd): past the core, the ranked list lets an item lead a slot before the one its players usually buy it in only
   *  with a reason from the game (Nico 2026-12-13, LeBlanc: Banshee's Veil, bought 5th or 6th, led her 4th item on its
   *  end-of-game score); at any slot, never two or more slots early without one (Nico 2026-12-13 "Make sure item
   *  timings make sense"). */
  lateSlots?: Record<number, number>;
};

const BUY_SLOT = itemBuySlot as { items: Record<string, number>; champions: Record<string, Record<string, number>> };
/** Legendary slots in a core: an item first bought after them is a later item. */
export const CORE_SLOTS = 3;
/** The champion's items whose real players buy them after the core (QuickBuild lateItems). */
export function lateItems(alias: string, ids: number[]): number[] {
  return Object.entries(lateSlots(alias, ids)).filter(([, s]) => s > CORE_SLOTS).map(([i]) => Number(i));
}
/** Two legendary slots early: the ranked list holds an item to its usual items' middle at a slot this many before the
 *  one its players usually buy it in, unless the game gives a reason. */
export const EARLY_SLOTS = 2;
/** The champion's items its players (or all players) usually first buy 3rd or later, with that median slot: the
 *  earliest slot an item can be EARLY_SLOTS early from. */
export function lateSlots(alias: string, ids: number[]): Record<number, number> {
  const own = BUY_SLOT.champions[alias.toLowerCase().replace(/[^a-z]/g, "")] ?? {};
  const slot = (i: number) => own[String(i % 10000)] ?? BUY_SLOT.items[String(i % 10000)] ?? 0;
  return Object.fromEntries(ids.filter((i) => slot(i) >= 1 + EARLY_SLOTS).map((i) => [i, slot(i)]));
}

/** No raw win or pick rates: the quick build feeds the public app's overlay (tests/unit/overlay-data.test.ts). */
type LaterItem = Named & { deepScore: number | null; tie?: boolean };

/** Whether a slot item is a near-tie with the slot's best: win rates within 1.96 x their combined standard error. */
function slotTie(best: ItemRow, r: ItemRow): boolean {
  if (r === best) return true;
  const n1 = best.games ?? 0, n2 = r.games ?? 0;
  if (!(n1 > 0 && n2 > 0)) return false;
  const se = Math.sqrt((best.winRate * (1 - best.winRate)) / n1 + (r.winRate * (1 - r.winRate)) / n2);
  return Math.abs(best.winRate - r.winRate) <= 1.96 * se;
}

const LONG_SWORD = 1036, GUARDIANS_BLADE = 3177, GUARDIANS_HAMMER = 3184;
/** Health Potion and Refillable Potion: a start with one is the same start. */
const START_POTIONS = [2003, 2031];

/** A shop item by id, whether or not the champion's own lists have it. */
const rareItem = (id: number): Named | null => {
  const x = inMayhem(id) ? item(id) : undefined;
  return x ? { name: x.name, icon: x.icon ?? null } : null;
};

export function quickBuilds(): QuickBuild[] {
  const tiers = new Map(liveTiers().map((t) => [t.id, t]));
  return champList().flatMap(({ id, name }) => oneBuild(id, name, tiers.get(id)));
}

/** One champion's entry of quickBuilds, or null (the champion page's crit picker, app/data/champion-build). */
export function quickBuild(alias: string): QuickBuild | null {
  const c = champList().find((x) => x.id === alias);
  return c ? (oneBuild(c.id, c.name, liveTiers().find((t) => t.id === alias))[0] ?? null) : null;
}

function oneBuild(id: string, name: string, t: ReturnType<typeof liveTiers>[number] | undefined): QuickBuild[] {
  const p = championPage(id);
  if (!p) return [];
  // Same picks as the champion page's card: the best core (with boots when the champion buys them), then the
  // best item for each situation.
  const named = (i: number | undefined) =>
    i !== undefined && p.itemInfo[i] ? { name: p.itemInfo[i].name, icon: p.itemInfo[i].icon ?? null, id: i } : null;
  const itemScore = new Map(p.items.map((r) => [r.items[0], r.deepScore ?? null]));
  const laterOf = (r: ItemRow) => {
    const n = named(r.items[0]);
    return n ? [{ ...n, deepScore: r.deepScore ?? null }] : [];
  };
  const pieces = (core: ItemRow | undefined, st: ItemRow | null, situ: SituationRow[], rushIds: number[], augSwaps: AugmentSwap[]) => ({
    items: (core ? buildOrder(core) : []).flatMap((i) => named(i) ?? []),
    start: (st?.items ?? []).flatMap((i) => named(i) ?? []),
    rest: (core?.rest ?? []).flatMap((i) => named(i) ?? []),
    full: (core?.full ?? []).flatMap(laterOf),
    // past the cap (clearlyBetter): an item the champion already lists for a situation shows under it instead
    later: (core?.later ?? []).filter((r, i) => i < LATER_ITEMS || !situ.some((x) => x.options[0]?.items[0] === r.items[0])).flatMap(laterOf),
    // tie: inside the 95% win-rate band of the slot's best item, the same band as the augment near-ties; the build
    // engine's crit cap only swaps between tied items (lib/engine critCap).
    laterSlots: (core?.slots ?? []).map((sl) => ({
      slot: sl.slot,
      items: sl.items.flatMap((r) => laterOf(r).map((x) => (sl.items[0] && slotTie(sl.items[0], r) ? { ...x, tie: true } : x))),
    })),
    situational: situ.flatMap((s): QuickBuild["situational"] => {
      const id = s.options[0]?.items[0];
      const n = named(id);
      return n ? [{ ...n, when: SITUATIONS[s.situation], deepScore: s.options[0].deepScore ?? null }] : [];
    }).concat(augSwaps.flatMap((sw) => {
      const n = named(sw.item);
      const a = p.augments.find((x) => sw.augments.includes(x.id));
      return n && a ? [{ ...n, when: `With ${a.name}`, why: sw.why, augments: sw.augments, deepScore: itemScore.get(sw.item) ?? null }] : [];
    })).map((s) => {
      // An item the game won't let you own with one of the build's items swaps that one out (Mortal Reminder for
      // Lord Dominik's): name it, so the card and the apps replace it instead of adding a seventh item.
      const id = Number(/(\d+)\.png$/.exec(s.icon ?? "")?.[1] ?? NaN);
      const clash = Number.isNaN(id) ? undefined : clashWith(id, [...(core?.items ?? []), ...(core?.rest ?? []), ...(core?.full ?? []).map((r) => r.items[0])]);
      const replaces = named(clash);
      return replaces ? { ...s, replaces } : s;
    }),
    rush: rushIds.flatMap((i) => named(i) ?? []),
  });
  const ranks = skillRanks(Number((championIds as Record<string, number>)[id]));
  const rawSpells = fillSpells(id, t?.winRate ?? p.winRate ?? 0.5);
  const spellRows = rawSpells.some((r) => r.estimated) ? rawSpells : spellOrder(scoreRows(rawSpells, FIT.items, { bound: true }));
  const spells = spellRows[0];
  const rare = spells && fewPlayersSpell(spells, spellRows) ? rareSpellRow(id, spells.spells.map((s) => s.id)) : null;
  const spellWhy: SpellWhy | null =
    rare && spells
      ? { verdict: rare.verdict, template: rare.template, key: rare.key, ability: rare.ability, edge: rare.edge, patches: rare.patches.length }
      : null;

  const swaps = p.swaps.flatMap((sw) => {
    const item = named(sw.item);
    const a = p.augments.find((x) => x.id === sw.augment);
    return item && a ? [{ augment: { name: a.name, icon: `/icons/augments/${a.id}.webp` }, item }] : [];
  });
  // The site's one augment ranking for this champion (lib/champion-augments.ts), as on its page.
  const deep = augmentScores(id);
  // Best picks only among augments the game offers on their own (offeredAlone: not Flashbang without Flashy).
  const byScore = [...p.augments].filter((a) => offeredAlone(a.id)).sort(augmentOrder(deep));
  const augsOf = (ids?: number[]) => {
    const keep = ids ? byScore.filter((a) => ids.includes(a.id)) : [];
    const list = keep.length >= 3 ? keep : byScore;
    return Object.fromEntries(
    RARITIES.map((r) => [
      r,
      list
        .filter((a) => a.rarity === r)
        .slice(0, 3)
        .map((a) => ({ name: a.name, icon: `/icons/augments/${a.id}.webp`, id: a.id, deepScore: deep.get(a.id) })),
    ]),
  ) as QuickBuild["augments"];
  };
  // Feeling lucky (lib/engine luckyBuild): a style counts as a near-tie with the best when their win rates' 95%
  // ranges overlap. Only the yes/no ships, never the win rates.
  const lead = p.builds[0];
  const se = (b: { winRate: number; games: number }) => (b.winRate * (1 - b.winRate)) / Math.max(1, b.games);
  const near = (b: { winRate: number; games: number }) =>
    !!lead && b !== lead && lead.games > 0 && b.games > 0 && Math.abs(lead.winRate - b.winRate) <= 1.96 * Math.sqrt(se(lead) + se(b));
  // Played styles (a page tab for every real playstyle, Nico 2026-12-05) stay on the page: the apps get the usual and niche
  // ones, and a played style that took the default (styleContender, Nico 2026-12-11).
  // the score each build's page tab shows (lib/champions.ts buildTabScores), so the apps pick styles by what the site shows
  const tabScore = buildTabScores(id, p.builds);
  const builds = p.builds.filter((b) => !b.played || b.contends).map((b) => ({
    style: b.style,
    share: Math.round(b.share * 1000) / 1000,
    deepScore: tabScore(b) ?? b.deepScore,
    nearBest: near(b),
    // Skill orders per build style where enough players took it (lib/skill-orders.ts), else the champion's; Nico's
    // per-champion order wins over both (lib/augment-skills.ts CHAMPION_SKILLS).
    skills: CHAMPION_SKILLS[id] ?? b.skills[0]?.max ?? p.skills[0]?.max ?? [],
    ...pieces(b.core, b.start, b.situational, b.rush, b.augmentSwaps),
    augments: augsOf(b.augments),
  }));
  const apArch = p.builds.find((b) => b.archmage?.length);
  const arch = apArch
    ? {
        augment: ARCHMAGE,
        style: apArch.style,
        skills: CHAMPION_SKILLS[id] ?? apArch.skills[0]?.max ?? p.skills[0]?.max ?? [],
        routes: apArch.archmage!.map((r) => ({ ...r, items: r.items.flatMap((i) => named(i) ?? []) })),
      }
    : null;
  const augStarts = p.augmentStarts.flatMap((a) => {
    const start = a.items.flatMap((i) => named(i) ?? []);
    return start.length ? [{ augment: a.augment, start, ...(a.toward ? { toward: a.toward } : {}) }] : [];
  });
  const rich = p.richStarts.slice(0, 3).flatMap((r) => {
    const start = r.items.flatMap((i) => named(i) ?? []);
    return start.length === r.items.length ? [{ start, cost: r.cost }] : [];
  });
  const agreed = readRepoJson<{ starts: [number[], number, number, number][] }>("data/estimates/start_leads.json")?.starts ?? [];
  const bought = (items: number[]) => [...new Set(items.filter((i) => !START_POTIONS.includes(i % 10000)).map((i) => i % 10000))].sort((a, b) => a - b).join();
  const leadsTo = (items: number[]): Named | null => {
    const hit = agreed.find(([start]) => bought(start) === bought(items));
    return hit ? rareItem(hit[1]) : null;
  };
  const startOptions = p.starting
    .filter((r) => !r.estimated && typeof r.deepScore === "number")
    .flatMap((r) => {
      const start = r.items.flatMap((i) => named(i) ?? []);
      return start.length === r.items.length ? [{ start, deepScore: Math.round(r.deepScore!), ...(r.earlier ? { patch: patchName(r.earlier) } : {}), ...(r.augment ? { augment: r.augment } : {}), ...(leadsTo(r.items) ? { to: leadsTo(r.items)! } : {}) }] : [];
    })
    .sort((a, b) => b.deepScore - a.deepScore);
  const hammer = readRepoJson<{ champions: Record<string, { lead: number; margin: number }> }>("data/estimates/guardian_starts.json")
    ?.champions[String((championIds as Record<string, number>)[id])];
  const rareStart = hammer
    ? { start: [LONG_SWORD, GUARDIANS_HAMMER].flatMap((i) => rareItem(i) ?? []), ahead: hammer.lead > hammer.margin, than: rareItem(GUARDIANS_BLADE)?.name ?? "" }
    : null;
  // One default build with the site (Nico 2026-12-14, card "Yes, one build (test first)"): the apps start from the
  // champion page's Recommended path (a core that beats the card core by 2+ SE with and without augment-led buyers, or
  // the balanced card core with its swaps), in its style's tab when the champion has one. It was core[0] / the first tab,
  // so the site led Irelia with Ravenous Hydra while the app led Blade of the Ruined King.
  const rec = p.recommended;
  const recAt = rec ? builds.findIndex((b) => b.style === rec.style) : -1;
  if (rec && recAt >= 0) builds[recAt] = { ...builds[recAt], ...pieces(rec.core, rec.start, rec.situational, rec.rush, rec.augmentSwaps) };
  const first = (recAt >= 0 ? builds[recAt] : undefined)
    ?? (rec ? { ...pieces(rec.core, rec.start, rec.situational, rec.rush, rec.augmentSwaps), augments: augsOf() } : undefined)
    ?? builds[0] ?? { ...pieces(p.core[0], p.cardStart, p.situational, p.rush, p.augmentSwaps), augments: augsOf() };
  const { start, items, rest, full, later, laterSlots, situational, rush, augments } = first;
  // only for the start they were chosen against (a tab that isn't the card's own build has its own)
  const mainStart = rec ? rec.start : p.cardStart;
  const startByFirst = mainStart && mainStart.items.join() === start.map((x) => x.id).join()
    ? (rec ? rec.startByFirst : p.startByFirst).flatMap((x) => {
        const its = x.start.items.flatMap((i) => named(i) ?? []);
        return its.length === x.start.items.length ? [{ first: x.first % 10000, start: its }] : [];
      })
    : [];
  return [
    {
      id,
      name,
      tier: t?.tier ?? null,
      winRate: t?.winRate ?? null,
      deepScore: t?.deepScore ?? null,
      skills: (first as { skills?: string[] }).skills ?? builds[0]?.skills ?? CHAMPION_SKILLS[id] ?? p.skills[0]?.max ?? [],
      ...(ranks ? { ranks } : {}),
      spells: spells?.spells.map((s) => ({ name: s.name, icon: s.icon ?? null })) ?? [],
      spellWhy,
      start,
      items,
      rest,
      full,
      later,
      laterSlots,
      situational,
      rush,
      swaps,
      augments,
      builds,
      typeShare: p.typeShare,
      styleShare: p.styleShare,
      critShare: p.critShare,
      bought: p.bought,
      itemScores: Object.fromEntries(p.items.flatMap((r) => (r.items.length === 1 && typeof r.deepScore === "number" ? [[r.items[0], Math.round(r.deepScore)]] : []))),
      rareItems: p.items.flatMap((r) => (r.items.length === 1 && r.pickRate < recommendedFloor(id, r.items[0]) ? [r.items[0]] : [])),
      coreScores: p.core.flatMap((r): [number[], number][] => (r.items.length === 3 && typeof r.deepScore === "number" ? [[r.items.map((i) => i % 10000), Math.round(r.deepScore)]] : [])),
      lateItems: lateItems(id, p.items.flatMap((r) => (r.items.length === 1 && typeof r.deepScore === "number" ? [r.items[0]] : []))),
      lateSlots: lateSlots(id, p.items.flatMap((r) => (r.items.length === 1 && typeof r.deepScore === "number" ? [r.items[0]] : []))),
      ...(arch ? { archmage: arch } : {}),
      ...(AUGMENT_SKILLS[id] ? { augmentSkills: AUGMENT_SKILLS[id] } : {}),
      ...(championSplit(id) ? { skillSplit: championSplit(id)! } : {}),
      ...(augStarts.length ? { augmentStarts: augStarts } : {}),
      ...(rich.length ? { richStarts: rich } : {}),
      ...(startByFirst.length ? { startByFirst } : {}),
      ...(startOptions.length ? { startOptions } : {}),
      ...(rareStart?.start.length === 2 ? { rareStart } : {}),
    },
  ];
}
