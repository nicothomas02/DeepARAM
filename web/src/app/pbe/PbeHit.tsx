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
