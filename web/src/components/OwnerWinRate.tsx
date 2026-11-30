"use client";

import { useOwnerPoints } from "@/lib/owner-view";
import { T } from "./I18n";

// Raw win rates for the signed-in owner only (Nico 2026-11-30). The public site hides them (lib/augment-policy.ts);
// these render nothing for everyone else, and for the owner fill the number in after load from /api/owner/points.

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const tone = (v: number, hi = "wr-high", lo = "wr-low") => (v >= 0.52 ? hi : v <= 0.48 ? lo : "");

/** Augment page stat block: "51.2% win rate, #12 of 180". */
export function OwnerAugmentWinRate({ id, of }: { id: number; of: number }) {
  const o = useOwnerPoints("augments", id);
  if (!o || o.wr === null) return null;
  return (
    <div>
      <b className={tone(o.wr)}>{pct(o.wr)}</b>
      <span>
        {o.rank ? (
          <T ns="augments" v={{ rank: o.rank, of }}>
            {"win rate, #{rank} of {of}"}
          </T>
        ) : (
          <T ns="augments">win rate</T>
        )}
      </span>
    </div>
  );
}

/** Patch recap row: today's win rate for an augment still in the pool. */
export function OwnerRecapWinRate({ id }: { id: string | number }) {
  const o = useOwnerPoints("tierList");
  const wr = o?.[String(id)]?.wr;
  if (wr === null || wr === undefined) return null;
  return <span className={`rank-v ${wr >= 0.52 ? "wr-good" : ""}`}>{pct(wr)}</span>;
}

/** Home's Chef's Special card: how often the core won. */
export function OwnerChefWinRate() {
  const o = useOwnerPoints("home");
  if (!o || o.chef === null) return null;
  return (
    <p className="table-note">
      <T v={{ wr: pct(o.chef) }}>{"Won {wr} of games with this core."}</T>
    </p>
  );
}
