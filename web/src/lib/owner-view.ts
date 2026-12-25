"use client";

import { useEffect, useState } from "react";
import { adminFlag, OWNER_EVENT } from "./admin-flag";
import type { SynergyPair } from "./synergy-picks";

// The owner view (Nico 2026-11-27; raw win rates back for the owner 2026-11-30): augment win-rate points stay off the public site (lib/augment-policy.ts), and the
// signed-in owner gets them back from /api/owner/points (lib/owner-points.ts builds them). Pages render the public
// version; for the owner, these hooks fetch the numbers after load and the components put them back in.

type N = number | null;

export type OwnerPoints = {
  /** Tier List augments tab: augment id -> win rate boost, lead over its rarity's average (for the DeepScore hover),
   *  how much the boost varies by champion, the champion with the biggest boost, and the live win rate (fractions), plus
   *  its DeepScore (0-100), which the public site leaves out too (lib/augment-policy.ts SHOW_AUGMENT_SCORES). */
  tierList: Record<string, { lift: N; edge: N; spread: N; best: string | null; wr: N; score?: N }>;
  /** Augment pages: id -> DeepScore lead, best champions by boost [alias, boost], each champion's synergy score, and the
   *  live win rate with its rank among all augments, and its DeepScore (0-100). */
  augments: Record<string, {
    edge: N; best: [string, N][]; champions: Record<string, number>; wr: N; rank: N; score?: N;
    /** By augment pick (lib/augment-timing.ts): [round 1-4, lift over that round's average pick, games]. */
    rounds?: [number, number, number][];
  }>;
  /** Champion pages: alias -> each augment's [boost, DeepScore lead (pooled), DeepScore lead (live patch only), estimated
   *  win rate on this champion, DeepScore on this champion (0-100)], and the
   *  synergy pairs' points [a, b, points, then the two pick-order points when order matters]. */
  champions: Record<string, {
    rows: Record<string, [N, N, N, N?, N?]>;
    pairs: [number, number, number, ...number[]][];
    /** Each augment's lift over the champion's win rate on the live patch from the large sample behind the bait and
     *  sleeper marks (lib/augment-flags.ts): [lift, games]; base is the champion's win rate there, for the 95% range. */
    perf?: Record<string, [number, number]>;
    base?: number | null;
  }>;
  /** Patches page scorecard: from-patch -> augment [DeepScore picks' lead, most picked's lead] (fractions). */
  patches: Record<string, [number, number]>;
  /** Home: the Chef's Special core's win rate. */
  home: { chef: N };
};

export type OwnerView = keyof OwnerPoints;
type Slice<V extends OwnerView> = V extends "tierList" | "patches" | "home" ? OwnerPoints[V] : V extends "augments" | "champions" ? OwnerPoints[V][string] : never;

const cache = new Map<string, Promise<unknown>>();

/** The owner's numbers for one view (and one champion or augment), or null for everyone else and until they load. */
export function useOwnerPoints<V extends OwnerView>(view: V, id?: string | number): Slice<V> | null {
  const [data, setData] = useState<Slice<V> | null>(null);
  // Bumped when the visit's account check turns the owner flag on or off (lib/account-sync.ts), so the numbers load
  // without a reload when the flag cookie had gone missing while the owner was still signed in.
  const [check, setCheck] = useState(0);
  useEffect(() => {
    const again = () => {
      cache.clear();
      if (!adminFlag()) setData(null);
      setCheck((n) => n + 1);
    };
    addEventListener(OWNER_EVENT, again);
    return () => removeEventListener(OWNER_EVENT, again);
  }, []);
  useEffect(() => {
    if (!adminFlag() || ((view === "augments" || view === "champions") && id === undefined)) return;
    const q = `view=${view}${id === undefined ? "" : `&id=${encodeURIComponent(String(id))}`}`;
    let p = cache.get(q);
    if (!p) {
      p = fetch(`/api/owner/points?${q}`, { credentials: "same-origin", cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        // A refused or failed answer isn't kept, so the next page (or the account check's OWNER_EVENT) asks again.
        .then((d) => {
          if (d === null) cache.delete(q);
          return d;
        });
      cache.set(q, p);
    }
    let live = true;
    p.then((d) => live && d && setData(d as Slice<V>));
    return () => {
      live = false;
    };
  }, [view, id, check]);
  return data;
}

/** An augment's lift with its 95% range (the binomial range of the win rate with it), from the owner's perf row. */
export function perfRange(p: [number, number], base: number | null | undefined): [number, number, number] {
  const wr = Math.min(0.999, Math.max(0.001, (base ?? 0.5) + p[0]));
  const h = 1.96 * Math.sqrt((wr * (1 - wr)) / Math.max(1, p[1]));
  return [p[0], p[0] - h, p[0] + h];
}

/** The public pairs (direction only) with the owner's points put back. */
export function ownerPairs(pairs: SynergyPair[], points: OwnerPoints["champions"][string]["pairs"]): SynergyPair[] {
  const by = new Map(points.map((p) => [`${p[0]}-${p[1]}`, p]));
  return pairs.map((p) => {
    const o = by.get(`${p.a}-${p.b}`);
    return o ? { ...p, points: o[2], ...(o.length > 3 ? { order: [o[3], o[4]] as [number, number] } : {}) } : p;
  });
}
