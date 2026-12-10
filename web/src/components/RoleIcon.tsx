"use client";

import { useT } from "./I18n";

// A champion's role as a small icon, its name on hover, focus or tap and to screen readers (round 3 sweep, 2026-12-07:
// the Simulator's builds table spelled "marksman" out, which took the champion column's room).
const PATH: Record<string, string> = {
  // A blade with a guard.
  fighter: "M14.5 3.5h6v6L10 20l-2-2zM6 14l4 4M4 18l2 2M3.5 20.5l2-2",
  // A dagger, short and slanted.
  assassin: "M19 5l-8.5 8.5M19 5l-1 4-6 6M19 5l-4 1-6 6M8 13l3 3M4 20l4-4",
  // A star burst.
  mage: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z",
  // A bow and arrow.
  marksman: "M6 3c6 3 9 9 6 15M6 3v15M4 12h15M16 9l3 3-3 3",
  // A shield.
  tank: "M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z",
  // A heart.
  support: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
};
const LABEL: Record<string, [string, string]> = {
  fighter: ["tags", "Fighter"],
  assassin: ["tags", "Assassin"],
  mage: ["tags", "Mage"],
  marksman: ["tags", "Marksman"],
  tank: ["tags", "Tank"],
  support: ["champions", "Support"],
};

export default function RoleIcon({ role }: { role: string }) {
  const tags = useT("tags");
  const champions = useT("champions");
  const key = role.toLowerCase();
  const [ns, en] = LABEL[key] ?? ["tags", role.charAt(0).toUpperCase() + role.slice(1)];
  const name = ns === "champions" ? champions(en) : tags(en);
  if (!PATH[key]) return <>{name}</>;
  return (
    <button type="button" className="tip-btn role-icon" data-role={key} data-tip={name} title={name} aria-label={name}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d={PATH[key]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
