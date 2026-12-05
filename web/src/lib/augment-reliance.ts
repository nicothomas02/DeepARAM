import "server-only";
import { championPage } from "./champion-page";
import championIds from "@/data/champion-ids.json";

// Tier List "Augment reliance" (Nico 2026-12-05: "not sure if augment reliance ... accurate"). It used to be the
// spread of the champion's MODELED augment lifts (lib/estimates.ts, a fitted model that pulls every champion toward
// one shared shape): those agreed with the champion's real augment win rates at only rho 0.31 over 173 champions
// and squeezed every champion into 1.9-2.4 pts (Hecarim's real spread is 4.5). Now it is the real spread: the
// pick-weighted spread of the champion's own augment win rates, minus what sampling noise alone would give.
// research/page-review/indicators.py has the checks (archive: a holder's augment lift does show up in their games).

/** Augments need this many games on the champion to count. */
export const RELIANCE_MIN_GAMES = 1000;
/** A champion needs this many such augments for a reliance value. */
export const RELIANCE_MIN_AUGMENTS = 10;

type Row = { pickRate: number; winRate?: number; games?: number };

/** Pick-weighted SD of the rows' win rates with the binomial noise taken out (a share: 0.02 is 2 pts), null when
 *  too few rows qualify. */
export function noiseFreeSpread(rows: Row[]): number | null {
  const ok = rows.filter((r) => r.winRate !== undefined && (r.games ?? 0) >= RELIANCE_MIN_GAMES && r.pickRate > 0);
  if (ok.length < RELIANCE_MIN_AUGMENTS) return null;
  const w = ok.reduce((s, r) => s + r.pickRate, 0);
  const mean = ok.reduce((s, r) => s + r.pickRate * r.winRate!, 0) / w;
  const variance = ok.reduce((s, r) => s + r.pickRate * (r.winRate! - mean) ** 2, 0) / w;
  const noise = ok.reduce((s, r) => s + (r.pickRate * r.winRate! * (1 - r.winRate!)) / r.games!, 0) / w;
  return Math.round(Math.sqrt(Math.max(variance - noise, 0)) * 1e4) / 1e4;
}

let cache: Map<string, number> | undefined;
/** Each champion's augment reliance by alias. */
export function augmentReliance(): Map<string, number> {
  if (cache) return cache;
  cache = new Map();
  for (const alias of Object.keys(championIds)) {
    const p = championPage(alias);
    const v = p ? noiseFreeSpread(p.augments) : null;
    if (v !== null) cache.set(alias, v);
  }
  return cache;
}
