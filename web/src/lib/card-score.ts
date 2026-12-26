import { fittedBound, gradeAgainst, lowerBound, nextPatch, trueSpread, type Fit } from "./deepscore";
import type { ItemTier } from "./items";
import { clashWith } from "./item-limits";
import itemTransforms from "@/data/item-transforms.json";

// Scoring shared by the champion page's server code (lib/champion-page.ts) and the top card's timeframe picker,
// which re-ranks builds in the browser for the patches picked (components/champion/Timeframe.tsx).

/** games: estimated live-patch games behind winRate (the champion's games × pickRate), for its 95% range. */
/** pooled: the same row with earlier patches pooled in where nothing changed (data/aramhex/common.py pool); DeepScore
 *  ranks on it (scoreRows), the shown win rate stays the live patch's. */
export type Pooled = { winRate: number; games: number; patches: number };
export type Rated = { winRate: number; pickRate: number; lift: number; games?: number; pooled?: Pooled };
export type ItemRow = Rated & {
  items: number[];
  deepScore?: number;
  /** Lead over the list's average in win-rate points (lib/deepscore.ts grade edge), for the badge's hover. */
  deepEdge?: number;
  tier?: ItemTier;
  /** Core builds: the boots that go with the core. */
  boots?: number;
  /** Core builds: how many core items come before the boots (from game timelines, data/estimates/boots_slot.json). */
  bootsAt?: number;
  /** Core builds: the rest of the usual six-item build, most built first (lib/build-plan.ts restOfBuild). */
  rest?: number[];
  /** Core builds: the single items to buy after the core, one by one with their own numbers (laterItems). */
  later?: ItemRow[];
  /** The same items split by the slot they're bought in (4th, 5th, 6th legendary), when purchase order is known. */
  /** `home`: the items whose most common slot this is (each item shows in one slot). */
  slots?: { slot: number; items: ItemRow[]; home?: number[] }[];
  /** The card's full build after the core: one pick per slot, so core, boots and picks make six items. */
  full?: ItemRow[];
  /** Starting items: the augment whose first-screen picks explain most of the start's games (it never leads the card). */
  augment?: number;
  /** Starting items: a boot start from the archived lobbies (data/estimates/boot_starts.json), not from the stats feed. */
  estimated?: boolean;
  /** Starting items: a start missing from this patch's list, with the numbers of the earlier patch it is from. */
  earlier?: string;
  /** The share of the row's players an augment made buy it, and the win-rate points they carry (estimated,
   *  data/estimates/augment_free.py). DeepScore ranks the row without them; its shown numbers stay the real ones. */
  augmentFree?: { share: number; points: number };
};

/** A row's items in the order they're bought: the boots go in at bootsAt (after the core when it isn't known). */
export function buildOrder(r: ItemRow): number[] {
  if (r.boots === undefined) return r.items;
  const at = Math.min(r.bootsAt ?? r.items.length, r.items.length);
  return [...r.items.slice(0, at), r.boots, ...r.items.slice(at)];
}

const MEDIAN_GAMES = 1000; // pseudo-games for an item of median popularity, as on the Tier List
const PRIOR = 0.25; // the average's weight, in median items' worth of games

/** DeepScore for each row against the rest of the champion's list (items, builds, spell pairs; lib/deepscore.ts), best first.
 *  `fit`: fitted next-patch settings (single items); without it, the old hand-set prior (builds, spell pairs).
 *  `opts.extra`: rows scored on the given rows' scale (their average, spread and grades) without moving any of them,
 *  as the Tier List's build rows are (lib/deepscore.ts gradeAgainst); returned with them. */
export function scoreRows<T extends { winRate: number; pickRate: number }>(
  given0: T[],
  fit: Fit | null = null,
  opts: { bound?: boolean; extra?: T[] } = {},
): (T & { deepScore?: number; deepEdge?: number })[] {
  if (!given0.length) return given0;
  const ref = given0.length;
  const given = [...given0, ...(opts.extra ?? [])];
  const of = <X,>(xs: X[]) => xs.slice(0, ref);
  // Rows with earlier patches pooled in score on those (Nico 2026-11-23: small samples); the rows returned are the
  // given ones, with their live-patch numbers.
  // Rows an augment pushes (augmentFree, Nico chose 2026-11-29 "Yes, everywhere (estimated)") score without the
  // players the augment made buy them: their games out, and the win rate they carried (an augment's win effect isn't
  // the item's). Held-out fair test of the card: 0.0 +- 0.4 pts, augment-aware +0.7 +- 0.3 (research/rule-audit).
  const list = given.map((r) => {
    const p = (r as { pooled?: Pooled }).pooled;
    const a = (r as { augmentFree?: ItemRow["augmentFree"] }).augmentFree;
    const p0 = p ? { ...r, winRate: p.winRate, games: p.games } : r;
    // situationOffset (lib/champion-page.ts): an item bought into harder games scores on its win rate plus that offset
    const sit = (r as { situation?: number }).situation;
    const row = sit ? { ...p0, winRate: p0.winRate + sit / 100 } : p0;
    if (!a || !a.share) return row;
    const g = (row as { games?: number }).games;
    return { ...row, winRate: row.winRate - a.points / 100, ...(g ? { games: g * (1 - a.share) } : {}) };
  });
  const picks = of(list).map((r) => r.pickRate).sort((x, y) => x - y);
  const median = picks[Math.floor(picks.length / 2)] || 1;
  const total = of(list).reduce((s, r) => s + r.pickRate, 0) || 1;
  const mean = of(list).reduce((s, r) => s + r.winRate * r.pickRate, 0) / total;
  // Real games when every row has them (Nico, 2026-11-21: popularity alone shouldn't read as good). Each row's lead
  // over the list is shrunk by its own sampling noise (empirical Bayes: tau2 / (tau2 + v)) and scored on that
  // estimate, with no extra penalty for a smaller sample: once a row has a real following (MIN_FOLLOWING or enough
  // games), the shrunk win rate alone picked rows that led more on the next patch (101 history 16.20-16.23: starters
  // +1.44 pts vs +1.40 with a one-spread penalty, boots +1.71 vs +1.63; Nico, 2026-11-21: weigh win rate a little
  // more, e.g. Guardian's Blade). Without games (estimates), pick rate stands in.
  const games = list.map((r) => (r as { games?: number }).games ?? 0);
  if (games.every((g) => g > 0)) {
    // Each row's noise at the list's average win rate: a row's own rate gives a 0-of-2 or 1-of-1 row no noise at all,
    // which read the spread of a few-game list as real and left a 5-of-7 skill order nearly unshrunk over 14 of 21
    // (champion study 2026-11-28: Bel'Veth's card led with W>E>Q from 7 lobby games).
    const vs = list.map((r, i) => (mean * (1 - mean)) / games[i]);
    const tau2 = trueSpread(of(list).map((r) => r.winRate), of(vs));
    const bounds = list.map((r, i) => {
      // bound (Nico 2026-11-23, analysis/scoring/RESULTS.md): rank on the estimate minus one typical miss, as the Tier
      // List does. Rarely picked rows really do win less next patch (augments under 1% of the top row's games: -4 pts),
      // and shrinking toward the list's average flattered them. From random 3-option offers it picked better on
      // first-day data (augments +0.08 pts, spell pairs +0.2 to +0.4) and the same on full data.
      if (fit && opts.bound) return fittedBound(r.winRate, 1, mean, fit, { v: vs[i], tau2 });
      if (fit) return nextPatch(r.winRate, 1, mean, fit, { v: vs[i], tau2 }).est;
      const w = tau2 / (tau2 + vs[i]);
      return mean + w * (r.winRate - mean);
    });
    const grades = gradeAgainst(bounds, of(bounds));
    return given
      .map((r, i) => ({ ...r, deepScore: grades[i].deepScore, deepEdge: grades[i].edge }))
      .sort((x, y) => y.deepScore! - x.deepScore! || y.pickRate - x.pickRate);
  }
  const bounds = list.map((r) =>
    fit
      ? fittedBound(r.winRate, r.pickRate / median, mean, fit)
      : lowerBound(
          r.winRate,
          (r.pickRate / median) * MEDIAN_GAMES,
          mean,
          PRIOR * MEDIAN_GAMES,
        ),
  );
  const grades = gradeAgainst(bounds, of(bounds));
  return given
    .map((r, i) => ({ ...r, deepScore: grades[i].deepScore, deepEdge: grades[i].edge }))
    .sort((x, y) => y.deepScore! - x.deepScore! || y.pickRate - x.pickRate);
}

// Augment lists (2026-11-27, Nico asked to get ahead on ranked lists with one rule for site and apps): each augment's
// lead on this champion is shrunk toward how the same augment leads on the OTHER champions (leave-one-out, itself
// shrunk by its noise), not toward zero, and ranked on the estimate minus half a typical miss. Next-patch replay
// (AramHex 16.19-16.23, 4 transitions, previous patches pooled as the site does, full / 10% / 2% of games), against
// the bound rule it replaces and a 300-game smoothing rule: never worse on random 3-card offers (+0.03 pts per pick
// on 2% of games), ahead on the champion's top-5 list (+0.02 / +0.09 / +0.10 pts vs the bound rule; +0.00 / +0.05 /
// +0.04 vs smoothing). Penalty 0.5 picked
// from 0 / 0.25 / 0.5 / 0.75; 0.25 and 0.75 tell the same story. Correlation, not causation.
const LEAD_VAR_FLOOR = 0.05; // floor on p(1 - p), so a 0% or 100% row still has a variance
export const PRIOR_PENALTY = 0.5;
export type LeadRow = { id: number; winRate: number; pickRate: number; games: number };
/** champion key, augment id -> the augment's lead on the other champions, shrunk (0 when no other champion has it). */
export type AugmentPrior = (champion: string, id: number) => number;

function leadsOf(list: LeadRow[]): { id: number; lead: number; v: number }[] {
  const total = list.reduce((s, r) => s + r.pickRate, 0) || 1;
  const mean = list.reduce((s, r) => s + r.winRate * r.pickRate, 0) / total;
  return list.map((r) => ({ id: r.id, lead: r.winRate - mean, v: Math.max(r.winRate * (1 - r.winRate), LEAD_VAR_FLOOR) / r.games }));
}

/** The cross-champion prior from every champion's augment list (rows with games only). */
export function augmentPrior(lists: Record<string, LeadRow[]>): AugmentPrior {
  const per = Object.entries(lists)
    .filter(([, rows]) => rows.length && rows.every((r) => r.games > 0))
    .map(([c, rows]) => [c, leadsOf(rows)] as const);
  const sum = new Map<number, { w: number; wx: number }>();
  for (const [, rows] of per)
    for (const r of rows) {
      const s = sum.get(r.id) ?? { w: 0, wx: 0 };
      s.w += 1 / r.v;
      s.wx += r.lead / r.v;
      sum.set(r.id, s);
    }
  const raw: { key: string; mu: number; mv: number }[] = [];
  for (const [c, rows] of per)
    for (const r of rows) {
      const s = sum.get(r.id)!;
      const w = s.w - 1 / r.v;
      if (w > 1e-9) raw.push({ key: `${c}:${r.id}`, mu: (s.wx - r.lead / r.v) / w, mv: 1 / w });
    }
  const tau2 = trueSpread(raw.map((r) => r.mu), raw.map((r) => r.mv));
  const out = new Map(raw.map((r) => [r.key, (tau2 / (tau2 + r.mv)) * r.mu]));
  // A champion without games for an augment (a patch's new augment, projectedLead) leans on every champion that has
  // them, shrunk the same way; an augment no champion has games with yet stays at 0.
  const all = new Map([...sum].map(([id, s]) => [id, (tau2 / (tau2 + 1 / s.w)) * (s.wx / s.w)]));
  return (champion, id) => out.get(`${champion}:${id}`) ?? all.get(id) ?? 0;
}

/** Each priorLeads score's own standard error, as a win-rate fraction: the shrunk lead's posterior spread
 *  (sqrt(k v), k = tau2 / (tau2 + v), the same k priorLeads shrinks by) times the fit's carry-over. The raw win rate's
 *  error sqrt(v) overstates it: the score already pulled the noisy part toward the prior. nearTies (engine) compares
 *  two cards' scores with these. Empty when priorLeads is. */
export function priorLeadErrors(list: LeadRow[], mu: (id: number) => number, fit: Fit): Map<number, number> {
  if (!list.length || !list.every((r) => r.games > 0)) return new Map();
  const ls = leadsOf(list);
  const tau2 = trueSpread(ls.map((r) => r.lead - mu(r.id)), ls.map((r) => r.v));
  return new Map(ls.map((r) => [r.id, fit.b * Math.sqrt((tau2 / (tau2 + r.v)) * r.v)]));
}

/** A projected lead (patch day, 2026-12-10) for an augment with no games on this champion yet, on priorLeads' scale,
 *  so a new augment gets a Projected DeepScore while the rest of the list keeps its real-games ranking: the
 *  simulator's lead for it (`sim`, win-rate fraction; data/estimates/augment_projected.json), else how it leads on the
 *  champions that have games with it (`mu`), times the fit's carry-over. Null when neither backs a projection (an
 *  augment the simulator can't model yet, King Me on 16.24): the page shows it unscored. */
export function projectedLead(mu: number, sim: number | undefined, fit: Fit): number | null {
  if (typeof sim === "number") return fit.b * sim;
  return mu ? fit.b * mu : null;
}

/** Each augment's score on this champion, as a win-rate lead (fraction): the lead shrunk toward the prior `mu`, times
 *  the fit's carry-over, minus PRIOR_PENALTY of its typical miss beyond the miss every row shares. Empty when any row
 *  lacks games. The champion page grades these into DeepScore and the apps add synergy points on the same scale. */
export function priorLeads(list: LeadRow[], mu: (id: number) => number, fit: Fit, penalty = PRIOR_PENALTY): Map<number, number> {
  if (!list.length || !list.every((r) => r.games > 0)) return new Map();
  const ls = leadsOf(list);
  const dev = ls.map((r) => r.lead - mu(r.id));
  const tau2 = trueSpread(dev, ls.map((r) => r.v));
  return new Map(
    ls.map((r, i) => {
      const k = tau2 / (tau2 + r.v);
      const post = mu(r.id) + k * dev[i];
      const miss = Math.sqrt(fit.s0 ** 2 + k * r.v) - fit.s0;
      return [r.id, fit.b * post - penalty * miss];
    }),
  );
}

/** Share of the most common row's pick rate a row needs to lead a list (FOLLOWED). */
export const MIN_FOLLOWING = 0.25;
/**
 * Real games at which a six-item build may lead on DeepScore whatever share of players follow it: the site's Few-games
 * threshold, where a win rate is good to about 1 point (Nico's standing rules 2026-12-05: "default = highest DeepScore
 * regardless of popularity", "ahead of the meta"; Yunara's 27k-game Bloodthirster build). MIN_FOLLOWING applies below it.
 */
export const LEAD_GAMES = 10_000;
/** Whether a build row may lead: MIN_FOLLOWING of the most common row's pick rate, or LEAD_GAMES real games. */
export const hasFollowing = (r: { pickRate: number; games?: number; pooled?: Pooled }, top: number): boolean =>
  r.pickRate >= MIN_FOLLOWING * top || (gamesOf(r) ?? 0) >= LEAD_GAMES;
/**
 * Real games a row needs to lead an item, boots, spell-pair or core list (Nico chose 2026-11-24, "maybe consider flat
 * sample size minimum instead of percentage requirement"), counted as the games its DeepScore stands on (pooled where
 * earlier patches are pooled in). Next-patch backtest (analysis/scoring/following_sweep.py, bound rule) of the card's
 * top row vs 25% of the top row's games: items +2.5 pts (5%: +1.0), boots +1.6 (5%: +1.1), spell pairs +1.0 (2%: +0.2),
 * cores +0.4; on data thinned to 10%, items +1.7, boots +1.2, spells +0.2, cores +0.2. When no row has that many, the
 * most played one leads, as in the backtest. Lists without real game counts keep the share rules below.
 */
export const MIN_GAMES = 1000;
/**
 * Real games a spell pair needs to lead (pooled games where earlier patches are pooled in). Nico chose 100 on
 * 2026-11-24 from a next-patch backtest; that backtest's gain came mostly from new-account pairs (Ghost + Barrier),
 * which never lead since 2026-11-28 (starterLast). Rerun without them (spell study 2026-11-28,
 * research/deep-review/spells §6), AramHex 16.21-16.23, card's pick vs the most common pair, total gain per champion
 * next patch: trained on 16.21+16.22 pooled as the site does, 100 games +0.12 ± 0.11 pts, 2,000 +0.32 ± 0.05; on one
 * patch, 100 +0.23 / +0.38, 2,000 +0.32 / +0.32 (within noise). Rare leads that are not Cleanse + Flash lost next patch
 * at 100 (-0.34 ± 0.47) and held at 2,000 (+0.51 ± 0.23).
 */
export const SPELL_MIN_GAMES = 2000;
/** Fallback share for single items and boots without real game counts (Nico chose 5% on 2026-11-24). */
export const ITEM_FOLLOWING = 0.05;
/** Fallback share for spell pairs without real game counts (Nico chose 2% on 2026-11-24). */
export const SPELL_FOLLOWING = 0.02;

/** Flash's summoner spell id. */
export const FLASH = 4;
/** A spell pair without Flash that well under a quarter of the most-taken pair's players take (Nico 2026-11-24,
 *  Yunara's Ghost + Barrier): it may lead, but the card tags it "Few players" with its pick rate so the risk shows.
 *  `flashToo`: a Flash pair counts too (the card's leading pair: Cleanse + Flash leads 20+ cards at 0.1-2% of players,
 *  spell study 2026-11-28); the full table keeps tagging only pairs without Flash. */
export function fewPlayersSpell<T extends { pickRate: number; spells: { id: number }[]; estimated?: boolean }>(
  r: T,
  rows: T[],
  share = 0.25,
  flashToo = false,
): boolean {
  if (r.estimated || (!flashToo && r.spells.some((s) => s.id === FLASH))) return false;
  const top = Math.max(0, ...rows.map((x) => x.pickRate));
  return top > 0 && r.pickRate < share * top;
}

/** The same spell rows with new-account pairs (fill.ts starterPair: Ghost + Barrier and the like, taken because Flash
 *  isn't unlocked yet) after the rest, each group keeping its order: they stay in the table but never lead. */
export function starterLast<T extends { starter?: boolean }>(rows: T[]): T[] {
  return [...rows.filter((r) => !r.starter), ...rows.filter((r) => r.starter)];
}

/**
 * How far ahead of the most-played pair a spell pair's win rate has to be to go above it, in combined standard errors
 * (the same twice-the-error bar as the engine's clearLead, without its extra 1-point margin). Nico 2026-12-24: "Ashe
 * recommends ghost clarity but is that only good with archmage?" Ghost + Clarity led her card on 1.8 errors, with 0.02%
 * of players. Next-patch backtest (AramHex 16.21-16.24, pooled as the site does, three patch steps): leads that lost to
 * the most-played pair next patch 27 -> 7 of 203 -> 151, average gain per champion +0.38 -> +0.35 pts. A 1-point margin
 * on top gave up a third of the gain (+0.24).
 */
export const SPELL_LEAD_SE = 2;

/** The same rows (best first) with the most-played pair ahead of every pair that isn't clearly better than it
 *  (SPELL_LEAD_SE); each group keeps its order. Rows without real game counts stay as they are. */
export function clearlyAhead<T extends { winRate: number; games?: number; pooled?: Pooled }>(rows: T[]): T[] {
  if (rows.length < 2 || !rows.every((r) => (r.games ?? 0) > 0)) return rows;
  const usual = rows.reduce((a, b) => (b.games! > a.games! ? b : a));
  const stat = (r: T) => {
    const w = r.pooled?.winRate ?? r.winRate;
    return { w, v: (w * (1 - w)) / gamesOf(r)! };
  };
  const u = stat(usual);
  const i = rows.indexOf(usual);
  const ahead = rows.slice(0, i).filter((r) => {
    const s = stat(r);
    return s.w - u.w > SPELL_LEAD_SE * Math.sqrt(s.v + u.v);
  });
  return [...ahead, usual, ...rows.filter((r) => r !== usual && !ahead.includes(r))];
}

/** A champion's scored spell pairs in the order the card, the page and the apps show them; the first is the pick:
 *  enough games (SPELL_MIN_GAMES), clearly ahead of the most-played pair, never a new account's pair. */
export function spellOrder<T extends { pickRate: number; winRate: number; games?: number; pooled?: Pooled; starter?: boolean }>(
  scored: T[],
): T[] {
  const rows = starterLast(leading(scored, SPELL_FOLLOWING, SPELL_MIN_GAMES));
  return [...clearlyAhead(rows.filter((r) => !r.starter)), ...rows.filter((r) => r.starter)];
}

/** The real games behind a row's DeepScore: pooled where earlier patches are pooled in, else the live patch's. */
export const gamesOf = (r: { games?: number; pooled?: Pooled }): number | undefined => r.pooled?.games ?? r.games;

/**
 * Which rows of a list may lead it: with real game counts on every row, those with minGames (else only the most
 * played); otherwise those with `share` of the most common row's pick rate.
 */
export function canLead<T extends { pickRate: number; games?: number; pooled?: Pooled }>(
  rows: T[],
  share: number,
  minGames = MIN_GAMES,
): (r: T) => boolean {
  if (rows.length && rows.every((r) => (gamesOf(r) ?? 0) > 0)) {
    if (rows.some((r) => gamesOf(r)! >= minGames)) return (r) => gamesOf(r)! >= minGames;
    const most = rows.reduce((a, b) => (gamesOf(b)! > gamesOf(a)! ? b : a));
    return (r) => r === most;
  }
  const top = Math.max(0, ...rows.map((r) => r.pickRate));
  return (r) => r.pickRate >= share * top;
}

/** The same rows with those that may lead first (canLead), each group keeping its order. */
export function leading<T extends { pickRate: number; games?: number; pooled?: Pooled }>(
  rows: T[],
  share: number,
  minGames = MIN_GAMES,
): T[] {
  const ok = canLead(rows, share, minGames);
  return [...rows.filter(ok), ...rows.filter((r) => !ok(r))];
}

/**
 * The same rows with those that have a real following first (at least MIN_FOLLOWING of the most common row's pick
 * rate), each group keeping its order. Builds are cut from the six-item builds players finish, so a build taken in
 * 0.5% of games often shows a high win rate from a handful of long or lucky games; it stays in the list but can't
 * lead it (Nico, 2026-11-20: the card showed rare builds over the strong common ones, e.g. AP over tank Alistar).
 */
export function followed<T extends { pickRate: number }>(rows: T[], share = MIN_FOLLOWING): T[] {
  const top = Math.max(0, ...rows.map((r) => r.pickRate));
  const ok = (r: T) => r.pickRate >= share * top;
  return [...rows.filter(ok), ...rows.filter((r) => !ok(r))];
}

/**
 * Single items with those bought alongside this core first: items in the six-item builds that share at least two
 * of its three items, each group keeping its order. Without it a tank core could be followed by mage items that
 * only the champion's AP players buy (Nico, 2026-11-20: make every champion's card read like a real build).
 */
export function alongCore<T extends { items: number[] }>(pool: T[], core: number[], full: { items: number[] }[]): T[] {
  // an item and the form it turns into are one item (Archangel's Staff in a core, Seraph's Embrace in a six-item build)
  const along = new Set<number>();
  for (const f of full) {
    const held = new Set(f.items.map(boughtForm));
    if (core.filter((i) => held.has(boughtForm(i))).length >= Math.min(2, core.length)) held.forEach((i) => along.add(i));
  }
  if (!along.size) return pool;
  const ok = (r: T) => along.has(boughtForm(r.items[0]));
  return [...pool.filter(ok), ...pool.filter((r) => !ok(r))];
}

/** Below this share of games buying finished boots, a champion can count as skipping them (skipsBoots). */
export const SKIP_BOOTS = 0.25;

/**
 * Whether the champion's card should leave boots out: under SKIP_BOOTS of its games buy finished boots and most of
 * its listed six-item builds have none (Nico, 2026-11-20: a champion that skips boots shows none; Yuumi, Karthus).
 */
export function skipsBoots(boots: { pickRate: number }[], full: { items: number[]; pickRate: number }[], isBoots: (id: number) => boolean, better = false): boolean {
  // Never buying boots tested better for this champion (data/estimates/no_boots.json; none pass yet, Nico 2026-11-27).
  if (better) return true;
  const bought = boots.reduce((s, r) => s + r.pickRate, 0);
  const total = full.reduce((s, r) => s + r.pickRate, 0);
  const without = full.filter((r) => !r.items.some(isBoots)).reduce((s, r) => s + r.pickRate, 0);
  return bought < SKIP_BOOTS && total > 0 && without / total > 0.5;
}

/**
 * Items that fit this core's style: those sharing a shop class (fighter, marksman, mage, tank...) with a core item.
 * Keeps a tank core from being offered mage items for a situation. Rows with no class data are kept.
 */
export function sameStyle<T extends { items: number[] }>(pool: T[], core: number[], classesOf: (id: number) => string[]): T[] {
  const style = new Set(core.flatMap(classesOf));
  if (!style.size) return pool;
  return pool.filter((r) => {
    const c = classesOf(r.items[0]);
    return !c.length || c.some((x) => style.has(x));
  });
}

/** How many situational items the card shows. */
export const SITUATIONAL = 7;

/**
 * Situational items after the core: the situations the champion's items answer (lib/situations.ts), each with up to
 * `per` items in pool order (bought with the core first, then DeepScore), situations in the order of their best item.
 * Items with no situation aren't listed: the card shows the core plus what to swap in for the game you're in
 * (Nico, 2026-11-20: buying the same six items every game isn't practical).
 */
export function situational<T extends { items: number[] }, S extends string>(
  pool: T[],
  situationOf: (id: number) => S | null | undefined,
  n = SITUATIONAL,
  per = 3,
): { situation: S; options: T[] }[] {
  const out = new Map<S, T[]>();
  for (const r of pool) {
    const s = situationOf(r.items[0]);
    if (!s) continue;
    const list = out.get(s);
    if (list) {
      if (list.length < per) list.push(r);
    } else if (out.size < n) out.set(s, [r]);
  }
  return [...out].map(([situation, options]) => ({ situation, options }));
}

/** The row players should copy: most wins among rows with a real following (2% of games, or the top three). */
export function bestRow<T extends Rated>(rows: T[], min = 0.02): T | null {
  const common = rows.filter((r, i) => r.pickRate >= min || i < 3);
  return common.length
    ? common.reduce((a, r) => (r.winRate > a.winRate ? r : a))
    : null;
}

/** How many single items the card lists after the core. */
export const LATER_ITEMS = 5;

/**
 * The items to buy after the core, listed one by one with their own numbers (Nico, 2026-11-23: core, then the rest
 * of the items singly above the situational ones). From a pool already ranked for this core (bought with it first,
 * then DeepScore): the same shop style as the core, not a core item or its boots, those with a real following first.
 */
export function laterItems<T extends ItemRow>(pool: T[], core: ItemRow, classesOf: (id: number) => string[], n = LATER_ITEMS): T[] {
  const skip = new Set([...core.items, ...(core.boots !== undefined ? [core.boots] : [])]);
  return leading(sameStyle(pool.filter((r) => !skip.has(r.items[0])), core.items, classesOf), ITEM_FOLLOWING).slice(0, n);
}

/**
 * Items past the later list's cap that clearly beat the champion's average (Nico 2026-12-04: "yes", list them even past
 * the 5 options): the champion's own players build it (MIN_GAMES games and 0.5% of games, as everywhere) and its lead
 * over the champion's win rate is at least CLEAR_LEAD (1 pt) and CLEAR_Z standard errors; the CLEAR_MAX best leads. Echoes of Helia on Nami (53.1%, 22k games) was cut
 * by the cap because fewer than 5% of Nami players buy it.
 */
export const CLEAR_Z = 3, CLEAR_LEAD = 0.01, CLEAR_MAX = 3;
/** The clearlyBetter bar on one row: own players build it (MIN_GAMES, 0.5%) and it leads by CLEAR_LEAD and CLEAR_Z SEs. */
export function clearRow(r: ItemRow): boolean {
  const n = r.games ?? 0;
  if (n < MIN_GAMES || r.pickRate < 0.005 || !(r.lift >= CLEAR_LEAD) || !(r.winRate > 0 && r.winRate < 1)) return false;
  return r.lift / Math.sqrt((r.winRate * (1 - r.winRate)) / n) >= CLEAR_Z;
}
/**
 * Items of another class than the core's join only through the clear bar (Nico 2026-12-04: "don't limit champs to their
 * own class's items; many times it's just baseline"; Hexplate and Endless Hunger on Zeri). An item that answers a
 * situation (Kaenic Rookern: vs magic damage) goes in that situation's list instead (offClassSituational), so a
 * defensive item bought late in long games doesn't read as a general later pick.
 */
export function clearlyBetter<T extends ItemRow>(pool: T[], shown: T[], core: ItemRow, classesOf: (id: number) => string[], alsoShown: number[] = [], situationOf: (id: number) => unknown = () => null): T[] {
  // alsoShown: items the card already lists under a situation, so they don't take one of the CLEAR_MAX places
  const skip = new Set([...core.items, ...(core.boots !== undefined ? [core.boots] : []), ...shown.map((r) => r.items[0]), ...alsoShown]);
  const rest = pool.filter((r) => !skip.has(r.items[0]));
  const inStyle = new Set(sameStyle(rest, core.items, classesOf));
  // an off-class tank item is defense: only through a situation (Warmog's on mages read as a late buy in long games)
  const offOk = (id: number) => !situationOf(id) && !(classesOf(id).length === 1 && classesOf(id)[0] === "tank");
  return rest.filter((r) => (inStyle.has(r) || offOk(r.items[0])) && clearRow(r))
    .sort((a, b) => b.lift - a.lift).slice(0, CLEAR_MAX);
}

/** Situational rows of another class than the core's that pass the clear bar (see clearlyBetter). */
export function offClassSituational<T extends ItemRow>(pool: T[], core: ItemRow, classesOf: (id: number) => string[], situationOf: (id: number) => unknown): T[] {
  const inStyle = new Set(sameStyle(pool, core.items, classesOf));
  return pool.filter((r) => !inStyle.has(r) && !!situationOf(r.items[0]) && clearRow(r));
}

/** Per item id: how many players first bought it as their 1st to 6th legendary (data/estimates/item_slots.json). */
export type SlotCounts = Record<string, number[]>;
/** An item is listed in a slot once at least this share of its buys after the core land there. */
const SLOT_SHARE = 0.34;
/** Items per slot. */
export const PER_SLOT = 3;

/**
 * The items after the core split into the 4th, 5th and 6th item slots (Nico, 2026-11-23). Which items and their
 * order (best DeepScore first among followed items) are laterItems' pool; only the slot comes from purchase order.
 * An item is listed in every slot that holds at least SLOT_SHARE of its later buys (the champion's own counts; the
 * item's split over all champions only when the champion has no buys of it after the core). Slots left short fill with
 * the closest remaining items.
 * Null when no item has purchase-order data.
 */
export function slotItems<T extends ItemRow>(
  pool: T[],
  core: ItemRow,
  classesOf: (id: number) => string[],
  champ: SlotCounts | undefined,
  all: SlotCounts | undefined,
  per = PER_SLOT,
): { slot: number; items: T[]; home: number[] }[] | null {
  const first = core.items.length + 1;
  const slots = Array.from({ length: Math.max(0, 7 - first) }, (_, k) => first + k);
  if (!slots.length || !all) return null;
  // Only items that may lead (canLead: MIN_GAMES real games), as for builds: an item bought in a handful of games
  // shouldn't fill a slot just because its few buyers bought it 5th.
  const all12 = laterItems(pool, core, classesOf, 12);
  const cands = all12.filter(canLead(all12, ITEM_FOLLOWING));
  const shares = new Map<number, number[]>();
  for (const r of cands) {
    // Counts are keyed by the base item id; the card may hold the mode's copy (223031 for 3031).
    const id = String(r.items[0] >= 100000 ? r.items[0] % 10000 : r.items[0]);
    const a = slots.map((s) => all[id]?.[s - 1] ?? 0);
    const aTot = a.reduce((t, x) => t + x, 0);
    if (!aTot) continue;
    const c = slots.map((s) => champ?.[id]?.[s - 1] ?? 0);
    const cTot = c.reduce((t, x) => t + x, 0);
    // The champion's own buys only (Nico 2026-11-29: "make sure no champs are pulling from others since every case is
    // unique"). They used to be shrunk toward the all-champion split with 10 buys of weight, which placed items on 98
    // champions' paths partly by other champions' buys; own counts only: 33 card orders and 14 item sets change, held-out
    // fair test +0.1 +- 0.2 pts (a tie), odd picks 13 -> 10 (research/rule-audit). The split stands in only when the
    // champion has no buys of the item after the core.
    shares.set(r.items[0], cTot ? c.map((x) => x / cTot) : a.map((x) => x / aTot));
  }
  if (!shares.size) return null;
  const out = slots.map((slot, k) => ({
    slot,
    items: cands.filter((r) => (shares.get(r.items[0])?.[k] ?? 0) >= SLOT_SHARE).slice(0, per),
  }));
  out.forEach((o, k) => {
    if (o.items.length >= per) return;
    const listed = new Set(o.items.map((r) => r.items[0]));
    const rest = cands
      .filter((r) => shares.has(r.items[0]) && !listed.has(r.items[0]))
      .sort((x, y) => shares.get(y.items[0])![k] - shares.get(x.items[0])![k]);
    o.items = [...o.items, ...rest.slice(0, per - o.items.length)].sort((x, y) => cands.indexOf(x) - cands.indexOf(y));
  });
  // Each item's home: the listed slot where the largest share of its buyers buy it (the earlier on a tie), so the card
  // can show an option once instead of in every slot it's listed in (Nico 2026-11-24: "don't show item in path twice").
  const homeOf = new Map<number, number>();
  out.forEach((o, k) =>
    o.items.forEach((r) => {
      const h = homeOf.get(r.items[0]);
      if (h === undefined || shares.get(r.items[0])![k] > shares.get(r.items[0])![h]) homeOf.set(r.items[0], k);
    }),
  );
  return out.map((o, k) => ({ ...o, home: o.items.filter((r) => homeOf.get(r.items[0]) === k).map((r) => r.items[0]) }));
}

/**
 * One full build (Nico, 2026-11-23: "all items in build displayed", picked so they work together): after the core and
 * boots, the best DeepScore item of each slot's list (followed, same style as the core), each item used once, until
 * the build holds six items. A slot with nothing left takes the best remaining item after the core.
 */
export function fullPicks<T extends ItemRow>(core: ItemRow, slots: { slot: number; items: T[] }[] | undefined, later: T[] | undefined, size = 6): T[] {
  const room = Math.max(0, size - core.items.length - (core.boots !== undefined ? 1 : 0));
  const out: T[] = [];
  // never two items the game won't let you own together (lib/item-limits.ts)
  const taken = (r: T) => out.some((o) => o.items[0] === r.items[0]) || clashWith(r.items[0], [...core.items, ...out.map((o) => o.items[0])]) !== undefined;
  const best = (rows: T[]) => [...rows].filter((r) => !taken(r)).sort((a, b) => (b.deepScore ?? 0) - (a.deepScore ?? 0))[0];
  for (let k = 0; k < room; k++) {
    const pick = best(slots?.[k]?.items ?? []) ?? best(later ?? []);
    if (pick) out.push(pick);
  }
  return out;
}

/**
 * The card's full build from a real six-item build (assumptions audit, 2026-11-23): the best DeepScore build with a
 * following (MIN_FOLLOWING of the most common one) that holds the core; its other non-boots items, in buying-slot
 * order, as rows from `single`. Null when no such build exists, and the card falls back to fullPicks. Tested on all
 * 173 champions: the per-slot path was a real build for only 66 (and won 2.0 pts less than the best followed real
 * build where it was); this one is a real build (boots aside) for 148, and a followed build holds the core for 165.
 */
/** Items that turn into another in your inventory -> the item bought, from the game's item data (specialRecipe;
 *  web/scripts/fetch_item_groups.py writes it each patch). The build engine's TRANSFORMED_FROM must match it (test). */
const TRANSFORMED: Record<number, number> = Object.fromEntries(Object.entries(itemTransforms).map(([k, v]) => [Number(k), v]));
/** The item a player buys for an item id (Mayhem copies and transformed forms folded: Seraph's Embrace -> Archangel's). */
export const boughtForm = (i: number): number => { const b = i >= 100000 ? i % 10000 : i; return TRANSFORMED[b] ?? b; };

export function realFullPicks<T extends ItemRow>(
  core: ItemRow,
  builds: ItemRow[],
  single: T[],
  slots: { slot: number; items: ItemRow[] }[] | undefined,
  isBoots: (id: number) => boolean,
  size = 6,
  fits: (id: number) => boolean = () => true,
  /** Must-have items (engine mustHave): a followed build holding all of them comes first (build first, 2026-11-28). */
  must: number[] = [],
): T[] | null {
  // An item and the form it turns into are one item (engine TRANSFORMED_FROM): cores list what players buy
  // (Whispering Circlet, Winter's Approach), six-item builds what they end the game with (Diadem of Songs, Fimbulwinter).
  const n = boughtForm;
  const holds = (r: ItemRow, ids: number[]) => ids.every((i) => r.items.some((j) => n(j) === n(i)));
  const top = Math.max(0, ...builds.map((r) => r.pickRate));
  // the build's items past the core must fit the core (fits: champion-page critFits), else the next followed build
  const fol = builds.filter((r) => r.items.length >= size && hasFollowing(r, top)
    && r.items.every((i) => core.items.some((c) => n(c) === n(i)) || isBoots(i) || fits(i)));
  const byScore = (a: ItemRow, b: ItemRow) => (b.deepScore ?? 0) - (a.deepScore ?? 0);
  const withCore = fol.filter((r) => holds(r, core.items)).sort(byScore);
  const pick = withCore.find((r) => holds(r, must)) ?? withCore[0];
  if (!pick) return null;
  const room = Math.max(0, size - core.items.length - (core.boots !== undefined ? 1 : 0));
  const slotOf = (i: number) => {
    const k = slots?.findIndex((s) => s.items.some((r) => n(r.items[0]) === n(i))) ?? -1;
    return k < 0 ? 99 : k;
  };
  // Two items usually bought in the same slot go best DeepScore first, as in the slot's own list. The feed lists a
  // six-item build's items by id, so a tie used to put the lower id first (Ardent Censer 3504 before Staff of Flowing
  // Water 6616; Nico 2026-12-24).
  const rowOf = (i: number) => single.find((r) => r.items.length === 1 && n(r.items[0]) === n(i));
  const scoreOf = (i: number) => rowOf(i)?.deepScore ?? 0;
  return pick.items
    .filter((i) => !core.items.some((c) => n(c) === n(i)) && !isBoots(i))
    .sort((a, b) => slotOf(a) - slotOf(b) || scoreOf(b) - scoreOf(a))
    .slice(0, room)
    .map((i) => rowOf(i) ?? ({ items: [i], winRate: NaN, pickRate: 0, lift: 0 } as unknown as T));
}

/** Below this many sampling SEs, a list's lead over the next row is a "Close call" (research/confidence/lead_holds.py,
 *  2026-11-27: AramHex 16.19-16.23 champion lists, leads under 1 SE stayed on top next patch 35-57% of the time, leads
 *  of 2+ SE 85-93%). */
export const CLOSE_CALL_Z = 1;
const CLOSE_MIN_GAMES = 100;

/** Whether `rows[0]`'s lead over the next row with real games is too small to count on (CLOSE_CALL_Z): both win rates
 *  shrunk by their own sampling noise (as scoreRows does), gap over the gap's sampling SE. Pooled numbers when a row has
 *  them. False when rows lack real games (estimates). */
export function closeCall<T extends { winRate: number; games?: number; pooled?: Pooled }>(rows: T[]): boolean {
  const use = rows
    .map((r) => (r.pooled ? { w: r.pooled.winRate, g: r.pooled.games } : { w: r.winRate, g: r.games ?? 0 }))
    .filter((r) => Number.isFinite(r.w));
  if (use.length < 2 || use[0].g < CLOSE_MIN_GAMES) return false;
  const real = use.filter((r) => r.g >= CLOSE_MIN_GAMES);
  if (real.length < 2) return false;
  const vs = real.map((r) => (r.w * (1 - r.w)) / r.g);
  const tau2 = trueSpread(real.map((r) => r.w), vs);
  const mean = real.reduce((s, r) => s + r.w, 0) / real.length;
  const est = real.map((r, i) => mean + (tau2 / (tau2 + vs[i])) * (r.w - mean));
  const z = (est[0] - est[1]) / Math.sqrt(vs[0] + vs[1]);
  return z < CLOSE_CALL_Z;
}
