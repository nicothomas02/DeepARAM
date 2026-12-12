"use client";

import { useT } from "@/components/I18n";

/** Whether a champion's measured move landed inside the forecast's range: a green check or a red cross, the words on
 *  hover and for screen readers (sweep 2026-12-06: the "in range" column squeezed names to 40px on phones). */
export default function PbeHit({ hit }: { hit: boolean }) {
  const label = useT("pbe")(hit ? "in range" : "outside");
  return (
    <span className={`rank-v pbe-hit ${hit ? "pbe-hit-yes" : "pbe-hit-no"}`} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d={hit ? "M3 8.5l3.2 3L13 4.5" : "M4 4l8 8M12 4l-8 8"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** Whether the forecast called the direction: two arrows the same way (green) or opposite ways (red), a dot when either
 *  side is exactly zero (nothing to call). Separate from the range check (site review 2026-12-12: Vi, forecast +0.6 and
 *  measured −0.2, sat inside the range with a check though the forecast went the wrong way). */
export function PbeDirection({ right }: { right: boolean | null }) {
  const t = useT("pbe");
  const label = t(right === null ? "too small to call" : right ? "same direction" : "opposite direction");
  const cls = right === null ? "pbe-dir-none" : right ? "pbe-hit-yes" : "pbe-hit-no";
  return (
    <span className={`rank-v pbe-hit pbe-dir ${cls}`} role="img" aria-label={label} title={label}>
      <DirectionIcon right={right} />
    </span>
  );
}

export function DirectionIcon({ right }: { right: boolean | null }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        d={right === null ? "M8 8h.01" : right ? "M2.5 5h10M10 2.5L12.5 5 10 7.5M2.5 11h10M10 8.5l2.5 2.5-2.5 2.5" : "M2.5 5h10M10 2.5L12.5 5 10 7.5M13.5 11h-10M6 8.5L3.5 11 6 13.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth={right === null ? 3 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The direction column's header: the same-direction arrows, its name on hover and for screen readers. */
export function PbeDirectionHead() {
  const label = useT("pbe")("direction");
  return (
    <span className="rank-v pbe-hit pbe-dir" role="img" aria-label={label} title={label}>
      <DirectionIcon right />
    </span>
  );
}
