import "server-only";
import championIds from "@/data/champion-ids.json";
import destinySim from "@/data/destiny-sim.json";
import type { DestinyShift, Named } from "@/lib/engine/build-engine";
import { damageTypes } from "./damage-types";
import { grade } from "./deepscore";
import { itemPages } from "./item-pages";
import { items as clientItems } from "./items";
import { aramhexLatest, shrunkLifts } from "./aramhex-real";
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
function baselines(real: Destiny): Map<string, [number, number]> {
  const augs = aramhexLatest<Record<string, Record<string, [number, number]>>>("augments");
  const out = new Map<string, [number, number]>();
  for (const [key, c] of Object.entries(real)) {
    const [g, w] = c.all;
    const row = augs?.[key]?.[WEAPON_OF_DESTINY];
    if (g && w != null) out.set(key, [g, w]);
    else if (row && row[0] > 0 && row[1] != null) out.set(key, row);
  }
  return out;
}
const ALIAS = new Map(Object.entries(championIds).map(([alias, key]) => [String(key), alias]));
const base10k = (i: number) => (i >= 100000 ? i % 10000 : i);

export function weaponOfDestiny(): { gold: number; rows: DestinyRow[] } | null {
  const data = readRepoJson<Data>("data/estimates/weapon_of_destiny.json");
  const real = aramhexLatest<Destiny>("destiny");
  if (!data || !real) return null;
  const pages = new Map<number, { id: number; slug: string | null; name: string; icon?: string }>(
    itemPages().map((p) => [base10k(p.id), p]),
  );
  // Legendary items without a page count too (Mayhem's Hubris is only in core builds).
  for (const [id, i] of clientItems()) if (!pages.has(base10k(id)) && real && Object.values(real).some((c) => String(base10k(id)) in c.items)) pages.set(base10k(id), { id, slug: null, name: i.name, icon: i.icon });
  // Per item: its games and wins, and the wins its champions would expect on average with the augment.
  const sum = new Map<number, { games: number; wins: number; expect: number; top: [string, number] | null }>();
  const base = baselines(real);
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

// By champion (Nico 2026-12-01: "Use sim for weapon of destiny ... consider how rankings may shift depending on enemy
// team"): each champion's item is the simulator's pick, research/deep-review/weapon-of-destiny/stat_sim_enemy_report.py
// (data/destiny-sim.json): among the Legendaries it builds in 300+ AramHex games, the one whose Destiny stats (10
// takedowns) do most for its role outcome against usual enemies, and the items that take over against a tanky, squishy,
// more physical, more magic or anti-heal enemy team (class shifts that are clear in the simulator). Estimated. The
// players' best from real games (the old pick: among the items with a real following, the best win rate above the
// champion's Weapon of Destiny average, shrunk) stays alongside with its DeepScore; champions the simulator has no
// pick for keep it as their item.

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
  /** The item to make the Weapon: the simulator's pick vs usual enemies, else the players' best. */
  item: ItemRef;
  /** The simulated gain of its Destiny stats at 10 takedowns, share of the role outcome (null: real-games pick). */
  gain: number | null;
  /** Items that take over against other enemy teams (simulator, at the full tested shift). */
  shifts: { when: string; item: ItemRef }[];
  /** The players' best item from real games with the augment, its DeepScore and games (null when there are none). */
  real: { item: ItemRef; score: number; games: number } | null;
};

function realPicks(): Map<string, { id: number; games: number; lift: number }> {
  const real = aramhexLatest<Destiny>("destiny");
  const out = new Map<string, { id: number; games: number; lift: number }>();
  if (!real) return out;
  const pages = new Map(itemPages().map((p) => [base10k(p.id), p]));
  const all: { champion: string; id: number; games: number; wins: number; base: number }[] = [];
  const base = baselines(real);
  for (const [key, c] of Object.entries(real)) {
    const champion = ALIAS.get(key);
    const [g, w] = base.get(key) ?? [0, 0];
    if (!champion || !g) continue;
    for (const [id, [n, k]] of Object.entries(c.items)) if (n > 0 && pages.get(Number(id))?.slug) all.push({ champion, id: Number(id), games: n, wins: k, base: w / g });
  }
  const lifts = shrunkLifts(all);
  const byChamp = new Map<string, { id: number; games: number; lift: number }[]>();
  all.forEach((r, k) => byChamp.set(r.champion, [...(byChamp.get(r.champion) ?? []), { id: r.id, games: r.games, lift: lifts[k] }]));
  for (const [champion, opts] of byChamp) {
    const top = Math.max(...opts.map((o) => o.games));
    const [first] = [...opts].sort((a, b) => Number(b.games >= MIN_SHARE * top) - Number(a.games >= MIN_SHARE * top) || b.lift - a.lift);
    out.set(champion, first);
  }
  return out;
}

const itemRef = (id: number): ItemRef | null => {
  const p = itemPages().find((x) => base10k(x.id) === id);
  return p && p.slug ? { id: p.id, slug: p.slug, name: p.name, icon: p.icon ?? "" } : null;
};

/** The simulator's options for a champion, best vs usual enemies first (only items with a page). */
function simOptions(alias: string) {
  const key = (championIds as Record<string, number>)[alias];
  const rows = key !== undefined ? SIM.champions[String(key)] : undefined;
  return (rows ?? []).flatMap(([id, gain, shift]) => {
    const item = itemRef(id);
    return item ? [{ item, gain, shift }] : [];
  });
}

/** Weapon of Destiny's pick at one full tested enemy shift (or usual enemies). */
const pickAt = (opts: ReturnType<typeof simOptions>, s?: DestinyShift) =>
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
    const opts = simOptions(champion);
    if (!opts.length) {
      if (realRow) out.push({ champion, item: realRow.item, gain: null, shifts: [], real: realRow });
      continue;
    }
    const usual = pickAt(opts);
    const shifts = DESTINY_WHEN.flatMap(([s, when]) => {
      const p = pickAt(opts, s);
      return p.item.id !== usual.item.id ? [{ when, item: p.item }] : [];
    });
    out.push({ champion, item: usual.item, gain: usual.gain / 100, shifts, real: realRow });
  }
  return out;
}

/** The overlay feed's Weapon of Destiny data for one champion: its pick vs usual enemies (`destiny`) and the options
 *  the build engine weighs against the game's enemy team (`destinySim`, engine destinyFor). */
export function destinyForOverlay(alias: string): { destiny: Named | null; destinySim?: { magic: number; options: { item: Named; gain: number; shift: Partial<Record<DestinyShift, number>> }[] } } {
  const opts = simOptions(alias);
  if (!opts.length) {
    const r = realPicks().get(alias);
    const item = r ? itemRef(r.id) : null;
    return { destiny: item ? { name: item.name, icon: item.icon || null } : null };
  }
  const named = (i: ItemRef) => ({ name: i.name, icon: i.icon || null });
  const sorted = [...opts].sort((a, b) => b.gain - a.gain);
  return {
    destiny: named(sorted[0].item),
    destinySim: { magic: usualMagic(), options: sorted.map((o) => ({ item: named(o.item), gain: o.gain, shift: o.shift })) },
  };
}

let magicCache: number | null = null;
/** The usual enemy's magic share of damage on enemyMagic's scale: the average champion's (no items). */
function usualMagic(): number {
  if (magicCache !== null) return magicCache;
  const v = Object.values(damageTypes().champions);
  return (magicCache = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000 : 0.5);
}

/** A champion's item counts as followed with at least this share of its most made Weapon's games (as builds). */
const MIN_SHARE = 0.25;
