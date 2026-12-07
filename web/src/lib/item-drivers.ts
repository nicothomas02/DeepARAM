// Why players buy a situational item (Nico 2026-12-06: "For situational items with highest win rate but low play
// rates, see if context can be provided like a small augment icon that shows correlation between two and name on
// hover"; "Each item probably has an explanation like visage possibly meaning some combination of protein shake,
// critical healing, against magic damage, etc"). The drivers come from data/item-drivers.json: which held augments
// and enemy or ally lineups make an item the one bought at a legendary decision, fitted jointly with champion x slot
// fixed effects on 51,944 buys and pooled across champions (research/item-drivers/trim.py). Correlation, not cause.

import driversData from "@/data/item-drivers.json";
import type { Situation } from "./situations";

/** "High win rate": at least this lead over the champion's average with its items (2 pts; about the top fifth of
 *  situational options across all champions). */
export const CORR_MIN_LIFT = 0.02;
/** "Low play rate": bought in at most 5% of the champion's games (about the lower three fifths of the options). */
export const CORR_MAX_PICK = 0.05;
/** At most this many drivers per item: the file's strongest by rel * min(z, 6). */
export const MAX_DRIVERS = 2;

export type DriverKind = "magic" | "shields" | "marksmen" | "tanks" | "ally-marksmen" | "ally-tanks" | "ally-supports" | "ally-mages";
type RawDriver = { aug?: number; kind?: DriverKind; rel: number; z: number };
export type Driver = { augment: number; rel: number } | { kind: DriverKind; rel: number };
type DriverItems = Record<string, { name: string; drivers: RawDriver[] }>;
const ITEMS = (driversData as { items: DriverItems }).items;

/** A situation driver the tile's own situation already says (Kaenic Rookern "Vs magic damage" needs no "against
 *  magic damage"). */
const SAME: Partial<Record<DriverKind, Situation[]>> = { magic: ["magic", "mixed"], shields: ["shields"], tanks: ["tanks"], marksmen: ["crit"] };

/** Tear items are bought in their unfinished form (research/breakpoints/wide_opens.py TEAR); map variants share the base. */
const TEAR: Record<number, number> = { 3042: 3004, 3040: 3003, 3121: 3119 };
export const driverItem = (id: number) => {
  const b = id % 10000;
  return TEAR[b] ?? b;
};

/** Wins a lot, bought rarely: the items whose tile carries the driver's icon. */
export const rareWinner = (r: { lift: number; pickRate: number }) => r.lift >= CORR_MIN_LIFT && r.pickRate <= CORR_MAX_PICK;

/**
 * The top drivers of buying this item on a champion: augments only from its live pool, situations only when the tile
 * doesn't already name them. Empty when the data has none (never a guess).
 */
export function itemDrivers(item: number, pool: number[], situation?: Situation | null, items: DriverItems = ITEMS): Driver[] {
  const own = new Set(pool);
  return (items[String(driverItem(item))]?.drivers ?? [])
    .filter((d) => (d.aug !== undefined ? own.has(d.aug) : !!d.kind && !(situation && SAME[d.kind]?.includes(situation))))
    .slice(0, MAX_DRIVERS)
    .map((d) => (d.aug !== undefined ? { augment: d.aug, rel: d.rel } : { kind: d.kind!, rel: d.rel }));
}

/** Largest multiple shown as is; above it the hover says "20×+" (a tiny base buy rate makes larger ones noise). */
export const MAX_TIMES = 20;
/** "1.5" for "1.5× as likely": rel is the lift over the item's base buy rate, so the multiple is 1 + rel. */
export const timesText = (rel: number) => {
  const x = Math.min(1 + rel, MAX_TIMES);
  return x >= 10 ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, "");
};
/** The hover's words for a multiple: "{n}× as likely", or "20×+ as likely" past MAX_TIMES. */
export const timesPart = (rel: number) => ({ t: 1 + rel > MAX_TIMES ? "{n}×+ as likely" : "{n}× as likely", v: { n: timesText(rel) } });

/** Hover words for a situation driver. */
export const DRIVER_LABEL: Record<DriverKind, string> = {
  magic: "More enemy magic damage",
  shields: "Enemy shields",
  marksmen: "Enemy marksmen",
  tanks: "Enemy tanks",
  "ally-marksmen": "Allied marksmen",
  "ally-tanks": "Allied tanks",
  "ally-supports": "Allied supports",
  "ally-mages": "Allied mages",
};
