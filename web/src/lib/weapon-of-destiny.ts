import "server-only";
import championIds from "@/data/champion-ids.json";
import destinySim from "@/data/destiny-sim.json";
import type { DestinyShift, Named } from "@/lib/engine/build-engine";
import { damageTypes } from "./damage-types";
import { grade, gradeAgainst } from "./deepscore";
import { itemPages } from "./item-pages";
import { items as clientItems } from "./items";
import { aramhexHistory, byDeepScore, mayLead, pooledRows, shrunkLifts } from "./aramhex-real";
import { MIN_GAMES } from "./card-score";
import { readRepoJson } from "./repo-data";

// Weapon of Destiny tab (/tier-list?tab=weapon-of-destiny): which Legendary item is best to make your Weapon of
// Destiny. Each takedown adds 200 gold worth of the item's own stats, shared equally among them. Since AramHex
// (2026-11-23) the tab ranks on real games: AramHex counts each champion's first Legendary item in games with the
// augment (its top items per champion, data/aramhex/patches/<patch>/destiny.json). An item's score is its win rate
// in those games above its champions' Weapon of Destiny average, shrunk by sample size (lib/aramhex-real.ts), so it
// doesn't just favour items strong champions buy. Correlated, not causal (Nico 2026-11-20). The stat value per
// takedown from data/estimates/weapon_of_destiny.py stays as the "Each takedown" column.

type Data = {
  patch: string;
  gold_per_takedown: number;
  items: Record<
    string,
    {
      per_takedown: Record<string, number>;
      share: number;
      value: number;
      best: string[];
    }
  >;
};

export type DestinyRow = {
  id: number;
  /** Its item page; null for a Legendary item without one (Mayhem's Hubris is only in core builds). */
  slug: string | null;
  name: string;
  icon: string;
  /** Simulator stat key -> amount one takedown adds (fractions for percentages). */
  perTakedown: Record<string, number>;
  /** Share of the listed Weapon of Destiny games (each champion's top few Weapons in AramHex) where it's the Weapon. */
  share: number;
  /** Real Weapon of Destiny games with it as the Weapon. */
  games: number;
  /** DeepScore, 0-100 against the other items with 50 average (lib/deepscore.ts grade): its win rate in Weapon of
   *  Destiny games above its champions' average, shrunk by sample size. */
  score: number;
  tier: string;
  /** What the score is cut from, for sorting ties. */
  rank: number;
  /** The champion who makes it their Weapon most often. */
  best: string | null;
};

type Destiny = Record<string, { all: [number, number | null]; items: Record<string, [number, number]> }>;
const WEAPON_OF_DESTINY = "3081";

// Each champion's Weapon of Destiny games and wins, the baseline its items are measured against. AramHex stopped
// sending the holders' wins in its destiny table (16.23 has games only), so they come from the champion's own row
// for the augment in the augments table, the same games; a champion with neither is left out rather than measured
// against a baseline of zero, which made the list rank raw win rate.
// The augments table of the patch the Destiny table is from: 16.24's first snapshot carried 16.23's Destiny over, and
// measuring 16.23's items against 16.24's holders mixed two patches.
function baselines(real: Destiny, patch: string | null): Map<string, [number, number]> {
  const augs = patch ? readRepoJson<Record<string, Record<string, [number, number]>>>(`data/aramhex/patches/${patch}/augments.json`) : null;
  const out = new Map<string, [number, number]>();
  for (const [key, c] of Object.entries(real)) {
    const [g, w] = c.all;
    const row = augs?.[key]?.[WEAPON_OF_DESTINY];
    if (g && w != null) out.set(key, [g, w]);
    else if (row && row[0] > 0 && row[1] != null) out.set(key, row);
  }
  return out;
}
// "{live}+": the newest own Destiny table, each champion's item rows pooled with earlier patches where they didn't
// change (lib/aramhex-real.ts poolTables; Nico 2026-12-11: patch+ wherever possible).
let destinyCache: { real: Destiny; patch: string | null } | null = null;
function destiny(): { real: Destiny | null; patch: string | null } {
  if (destinyCache) return destinyCache;
  const hist = aramhexHistory<Destiny>("destiny");
  if (!hist.length) return { real: null, patch: null };
  const real: Destiny = Object.fromEntries(
    Object.entries(hist[0].table).map(([key, c]) => [key, { all: c.all, items: pooledRows(hist.map((h) => h.table[key]?.items ?? {})) }]),
  );
  return (destinyCache = { real, patch: hist[0].patch });
}
const ALIAS = new Map(Object.entries(championIds).map(([alias, key]) => [String(key), alias]));
const base10k = (i: number) => (i >= 100000 ? i % 10000 : i);

export function weaponOfDestiny(): { gold: number; rows: DestinyRow[] } | null {
  const data = readRepoJson<Data>("data/estimates/weapon_of_destiny.json");
  const { real, patch } = destiny();
  if (!data || !real) return null;
  const pages = new Map<number, { id: number; slug: string | null; name: string; icon?: string }>(
    itemPages().map((p) => [base10k(p.id), p]),
  );
  // Legendary items without a page count too (Mayhem's Hubris is only in core builds).
  for (const [id, i] of clientItems()) if (!pages.has(base10k(id)) && real && Object.values(real).some((c) => String(base10k(id)) in c.items)) pages.set(base10k(id), { id, slug: null, name: i.name, icon: i.icon });
  // Per item: its games and wins, and the wins its champions would expect on average with the augment.
  const sum = new Map<number, { games: number; wins: number; expect: number; top: [string, number] | null }>();
  const base = baselines(real, patch);
  for (const [key, c] of Object.entries(real)) {
    const [g, w] = base.get(key) ?? [0, 0];
    if (!g) continue;
    for (const [id, [n, k]] of Object.entries(c.items)) {
      const s0 = sum.get(Number(id)) ?? { games: 0, wins: 0, expect: 0, top: null };
      s0.games += n;
      s0.wins += k;
      s0.expect += (n * w) / g;
      const alias = ALIAS.get(key);
      if (alias && (!s0.top || n > s0.top[1])) s0.top = [alias, n];
      sum.set(Number(id), s0);
    }
  }
  const entries = [...sum].filter(([id, v]) => pages.has(id) && v.games > 0);
  if (!entries.length) return null;
  // Shares of the listed Weapons (AramHex lists each champion's top few).
  const total = entries.reduce((t, [, v]) => t + v.games, 0);
  const lifts = shrunkLifts(entries.map(([, v]) => ({ games: v.games, wins: v.wins, base: v.expect / v.games })));
  const grades = grade(lifts);
  return {
    gold: data.gold_per_takedown,
    rows: entries.map(([id, v], k) => {
      const page = pages.get(id)!;
      return {
        id: page.id,
        slug: page.slug,
        name: page.name,
        icon: page.icon ?? "",
        perTakedown: data.items[id]?.per_takedown ?? {},
        share: total ? v.games / total : 0,
        games: v.games,
        score: grades[k].deepScore,
        tier: grades[k].tier,
        rank: lifts[k],
        best: v.top?.[0] ?? null,
      };
    }),
  };
}

// By champion, hybrid (Nico 2026-12-03, after the simulator's pick matched real results only about half the time):
// each champion's item is the players' best from real games (among the items with a real following, the best win rate
// above the champion's Weapon of Destiny average, shrunk), and the simulator (data/destiny-sim.json,
// research/deep-review/weapon-of-destiny/stat_sim_enemy_report.py) only says when another of those followed items
// takes over against this game's enemy team. The simulator's own ordering never replaces the players' item against
// usual enemies: the players' best is given the top simulated gain among the followed items plus 0.5 points, and
// another one takes over only where its simulated change at the enemy shift (class shifts that are clear: armor, MR, Health, damage mix,
// anti-heal) beats its simulated gap to the top. Champions with no real pick get the simulator's pick, estimated.

type DestinySim = { patch: string; champions: Record<string, [number, number, Partial<Record<DestinyShift, number>>][]> };
const SIM = destinySim as unknown as DestinySim;

/** Which enemy teams change the pick: a shift at its full tested size, and what the champion's player sees. */
export const DESTINY_WHEN: [DestinyShift, string][] = [
  ["armor_up", "high armor"], ["mr_up", "high magic resist"], ["hp_up", "high Health"], ["armor_down", "low armor"],
  ["mr_down", "low magic resist"], ["phys_up", "mostly physical damage"], ["phys_down", "mostly magic damage"],
  ["antiheal", "anti-heal"],
];

type ItemRef = { id: number; slug: string; name: string; icon: string };

export type DestinyChampionRow = {
  /** Champion id, as the tables and pages use it ("MonkeyKing"). */
  champion: string;
  /** The item to make the Weapon: the players' best, else the simulator's pick. */
  item: ItemRef;
  /** True when the item is the simulator's pick (no real pick for the champion). */
  estimated: boolean;
  /** Items that take over against other enemy teams (simulator, at the full tested shift), with their own real
   *  Weapon games on the champion when there are any: DeepScore graded against every champion's best pick, and games. */
  shifts: { when: string; item: ItemRef; real?: { score: number; games: number } }[];
  /** The players' best item from real games with the augment, its DeepScore and games (null when there are none). */
  real: { item: ItemRef; score: number; games: number } | null;
  /** Every item players made the champion's Weapon in real games, in DeepScore order (the real pick first): its
   *  DeepScore against every champion's best pick, games, share of the champion's listed Weapon games, and whether it
   *  may lead (MIN_GAMES real games). Empty when there are no real games. */
  options: DestinyOption[];
};

export type DestinyOption = { item: ItemRef; score: number; games: number; share: number; lead: boolean;
  /** The earlier patch its games are from, when the newest patch's table doesn't list it (AramHex lists the top few). */
  patch?: string };

type RealPick = { id: number; games: number; lift: number; followed: number[]; all: { id: number; games: number; lift: number; patch?: string }[] };
let realCache: Map<string, RealPick> | null = null;
function realPicks(): Map<string, RealPick> {
  if (realCache) return realCache;
  const { real, patch } = destiny();
  const out = (realCache = new Map<string, RealPick>());
  if (!real) return out;
  const pages = new Map(itemPages().map((p) => [base10k(p.id), p]));
  const all: { champion: string; id: number; games: number; wins: number; base: number; patch?: string }[] = [];
  const base = baselines(real, patch);
  for (const [key, c] of Object.entries(real)) {
    const champion = ALIAS.get(key);
    const [g, w] = base.get(key) ?? [0, 0];
    if (!champion || !g) continue;
    for (const [id, [n, k]] of Object.entries(c.items)) if (n > 0 && pages.get(Number(id))?.slug) all.push({ champion, id: Number(id), games: n, wins: k, base: w / g });
  }
  // AramHex lists each champion's top few Weapons per patch (16.22 its top 3, since then mostly its top 1), so a Weapon
  // only an earlier patch of the pooled ones lists still counts, with that patch's games against that patch's own
  // baseline, marked with the patch (Nico 2026-12-11: "make sure champs have all their situational wod picks listed",
  // Lord Dominik's Regards on marksmen was in 16.22's table only).
  for (const h of aramhexHistory<Destiny>("destiny").slice(1)) {
    const b0 = baselines(h.table, h.patch);
    for (const [key, c] of Object.entries(h.table)) {
      const champion = ALIAS.get(key);
      const [g, w] = b0.get(key) ?? [0, 0];
      if (!champion || !g || !base.get(key)) continue;
      for (const [id, [n, k]] of Object.entries(c.items))
        if (n > 0 && pages.get(Number(id))?.slug && !all.some((r) => r.champion === champion && r.id === Number(id)))
          all.push({ champion, id: Number(id), games: n, wins: k, base: w / g, patch: h.patch });
    }
  }
  const lifts = shrunkLifts(all);
  const byChamp = new Map<string, { id: number; games: number; lift: number; patch?: string }[]>();
  all.forEach((r, k) => byChamp.set(r.champion, [...(byChamp.get(r.champion) ?? []), { id: r.id, games: r.games, lift: lifts[k], ...(r.patch && { patch: r.patch }) }]));
  for (const [champion, opts] of byChamp) {
    // shares compare within a patch's table (their game counts differ by patch)
    const top = (o: { patch?: string }) => Math.max(...opts.filter((x) => x.patch === o.patch).map((x) => x.games));
    // The best by DeepScore (Nico 2026-12-06: "best option using DeepScore rather than most popular"): the highest
    // shrunk lift among the items that may lead (MIN_GAMES real games, as builds lead, lib/card-score.ts), not only
    // among the ones a quarter of players make their Weapon. Followed (the simulator's switch options) keeps the share.
    const ranked = byDeepScore(opts);
    // the default comes from the newest patch's rows; an earlier patch's Weapon is an option only
    const pick = ranked.find((o) => !o.patch) ?? ranked[0];
    out.set(champion, { ...pick, followed: opts.filter((o) => o.games >= MIN_SHARE * top(o)).map((o) => o.id), all: [pick, ...ranked.filter((o) => o !== pick)] });
  }
  return out;
}

const itemRef = (id: number): ItemRef | null => {
  const p = itemPages().find((x) => base10k(x.id) === id);
  return p && p.slug ? { id: p.id, slug: p.slug, name: p.name, icon: p.icon ?? "" } : null;
};

type SimOption = { id: number; item: ItemRef; gain: number; shift: Partial<Record<DestinyShift, number>> };

/** The simulator's options for a champion (only items with a page). */
function simOptions(alias: string): SimOption[] {
  const key = (championIds as Record<string, number>)[alias];
  const rows = key !== undefined ? SIM.champions[String(key)] : undefined;
  return (rows ?? []).flatMap(([id, gain, shift]) => {
    const item = itemRef(id);
    return item ? [{ id, item, gain, shift }] : [];
  });
}

/** How much more another followed item must gain at this game's enemy team than players' best, in simulated points:
 *  the smallest class shift the simulator keeps (stat_sim_enemy_report.py, 0.5 points), so a switch never rests on a
 *  change too small to count as clear. */
const SWITCH_MARGIN = 0.5;

/** The options the enemy team can switch between, the default first: the players' best given the top simulated gain
 *  among the champion's followed items, then the other followed items the simulator scores, leaving out any that
 *  another option beats against every enemy team in the tested range (the score is linear in each shift's 0-1 weight,
 *  so beating it at the worst corner is enough). No real pick: the simulator's options, its best first (estimated). */
function hybridOptions(alias: string): { options: SimOption[]; estimated: boolean } {
  const sim = simOptions(alias);
  const r = realPicks().get(alias);
  let opts: SimOption[];
  if (r && itemRef(r.id)) {
    const best = sim.find((o) => o.id === r.id);
    if (!best) return { options: [], estimated: false };
    const others = sim.filter((o) => o.id !== r.id && r.followed.includes(o.id)).sort((a, b) => b.gain - a.gain);
    opts = [{ ...best, gain: Math.max(best.gain, ...others.map((o) => o.gain)) + (others.length ? SWITCH_MARGIN : 0) }, ...others];
  } else {
    if (!sim.length) return { options: [], estimated: false };
    opts = [...sim].sort((a, b) => b.gain - a.gain);
  }
  const worst = (a: SimOption, b: SimOption) =>
    b.gain - a.gain + DESTINY_WHEN.reduce((t, [s]) => t + Math.min(0, (b.shift[s] ?? 0) - (a.shift[s] ?? 0)), 0);
  const kept = opts.filter((a, n) => n === 0 || !opts.some((b, m) => m !== n && worst(a, b) >= 0 && (m < n || worst(b, a) < 0)));
  return { options: kept, estimated: !r };
}

/** Weapon of Destiny's pick at one full tested enemy shift (or usual enemies). */
const pickAt = (opts: SimOption[], s?: DestinyShift) =>
  opts.reduce((a, b) => (b.gain + (s ? b.shift[s] ?? 0 : 0) > a.gain + (s ? a.shift[s] ?? 0 : 0) ? b : a));

export function destinyByChampion(): DestinyChampionRow[] {
  const real = realPicks();
  const grades = grade([...real.values()].map((r) => r.lift));
  const realScore = new Map([...real.keys()].map((c, k) => [c, grades[k].deepScore]));
  const champs = new Set([...real.keys(), ...Object.keys(SIM.champions).map((k) => ALIAS.get(k)).filter((a): a is string => !!a)]);
  const out: DestinyChampionRow[] = [];
  for (const champion of champs) {
    const r = real.get(champion);
    const realRow = r && itemRef(r.id) ? { item: itemRef(r.id)!, score: realScore.get(champion)!, games: r.games } : null;
    const lifts = [...real.values()].map((x) => x.lift);
    const total = r ? r.all.reduce((t, o) => t + o.games, 0) : 0;
    const lead = r ? mayLead(r.all) : () => false;
    const options: DestinyOption[] = (r?.all ?? []).flatMap((o) => {
      const item = itemRef(o.id);
      // Graded on the scale of every champion's pick, so the pick's own score is the one the Tier List shows.
      const score = gradeAgainst([o.lift], lifts)[0].deepScore;
      return item ? [{ item, score, games: o.games, share: total ? o.games / total : 0, lead: lead(o), ...(o.patch && { patch: o.patch }) }] : [];
    });
    const { options: opts, estimated } = hybridOptions(champion);
    if (!opts.length) {
      if (realRow) out.push({ champion, item: realRow.item, estimated: false, shifts: [], real: realRow, options });
      continue;
    }
    const usual = opts[0];
    const realOf = (id: number) => {
      const o = options.find((x) => x.item.id === itemRef(id)?.id);
      return o ? { score: o.score, games: o.games } : undefined;
    };
    const shifts = DESTINY_WHEN.flatMap(([s, when]) => {
      const p = pickAt(opts, s);
      return p.item.id !== usual.item.id ? [{ when, item: p.item, ...(realOf(p.id) ? { real: realOf(p.id) } : {}) }] : [];
    });
    out.push({ champion, item: usual.item, estimated, shifts, real: realRow, options });
  }
  return out;
}

/** The overlay feed's Weapon of Destiny data for one champion: its pick vs usual enemies (`destiny`, the players' best)
 *  and the options the build engine weighs against the game's enemy team (`destinySim`, engine destinyFor; the
 *  default first, which the engine keeps unless another option scores strictly higher). */
export function destinyForOverlay(alias: string): { destinyLift?: Record<string, number>; destiny: Named | null; destinyReal?: number; destinySim?: { magic: number; options: { item: Named; gain: number; shift: Partial<Record<DestinyShift, number>>; score?: number }[] }; destinyOptions?: { item: Named; score: number; games: number; patch?: string }[] } {
  const named = (i: ItemRef) => ({ name: i.name, icon: i.icon || null });
  const { options: opts } = hybridOptions(alias);
  const r = realPicks().get(alias);
  // The pick is the holders' own: the best DeepScore among their Weapons with MIN_GAMES real games (engine destinySwitch)
  const real = r && r.games >= MIN_GAMES && itemRef(r.id) ? { destinyReal: r.id } : {};
  // No simulator options to weigh against this enemy team (124 of 172 champions, Zeri and Kai'Sa among them): the
  // apps list the players' own Weapons instead, the pick first, then by DeepScore, as the Tier List's By champion view
  // does (Nico 2026-12-14: "Weapon of Destiny options didn't show"; the app showed the pick alone). Display only: the
  // engine's pick stays `destiny`.
  const list = realOptions(alias).filter((o) => o.lead);
  const realList = list.length > 1 ? { destinyOptions: list.map((o) => ({ item: named(o.item), score: o.score, games: o.games, ...(o.patch && { patch: o.patch }) })) } : {};
  // destinyBound: each Weapon's win rate as this champion's Weapon over the champion's Weapon of Destiny average, in
  // points, shrunk by sample size (the same lifts the DeepScores come from; the newest patch's row where two patches
  // list it). Weapon of Destiny binds the first Legendary in slots 1-6, so with one finished the offer is worth that
  // item's lift more or less than the augment's average (Nico 2026-12-24).
  const lifted = (r?.all ?? []).filter((o, n, a) => a.findIndex((x) => x.id === o.id) === n);
  const liftRows = lifted.length ? { destinyLift: Object.fromEntries(lifted.map((o) => [String(o.id), Math.round(o.lift * 1000) / 10 || 0])) } : {};
  if (!opts.length) {
    const item = r ? itemRef(r.id) : null;
    return { destiny: item ? named(item) : null, ...real, ...realList, ...liftRows };
  }
  return {
    ...liftRows,
    destiny: named(opts[0].item),
    ...(r && opts[0].id === r.id ? real : {}),
    // each simulator option carries its real DeepScore as players' Weapon when it has one: the apps show DeepScores,
    // never the simulator's gain, which is on another scale (Nico 2026-12-14). The order stays the simulator's.
    ...(opts.length > 1 ? { destinySim: { magic: usualMagic(), options: opts.map((o) => {
      const ds = realOptions(alias).find((x) => x.item.id === o.id)?.score;
      return { item: named(o.item), gain: o.gain, shift: o.shift, ...(typeof ds === "number" && { score: ds }) };
    }) } } : realList),
  };
}

let optionsCache: Map<string, DestinyOption[]> | null = null;
/** Each champion's real Weapon options (destinyByChampion's, the real pick first), worked out once for every champion. */
function realOptions(alias: string): DestinyOption[] {
  optionsCache ??= new Map(destinyByChampion().map((r) => [r.champion, r.options]));
  return optionsCache.get(alias) ?? [];
}

let magicCache: number | null = null;
/** The usual enemy's magic share of damage on enemyMagic's scale: the average champion's (no items). */
function usualMagic(): number {
  if (magicCache !== null) return magicCache;
  const v = Object.values(damageTypes().champions);
  return (magicCache = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000 : 0.5);
}

/** A champion's item counts as followed (the simulator may switch to it) with at least this share of its most made
 *  Weapon's games. */
const MIN_SHARE = 0.25;
