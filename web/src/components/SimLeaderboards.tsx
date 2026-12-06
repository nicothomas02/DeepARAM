"use client";

import DataTable, { type Column, type Row } from "@/components/DataTable";
import { T, useNames } from "@/components/I18n";

export type Piece = {
  id: number;
  name: string;
  icon: string;
  href: string | null;
};
export type LeaderRow = {
  champion: string;
  role: string;
  stats: Record<string, number>;
  items: Piece[];
  augments: Piece[];
};
export type LeaderChecks = {
  dps: {
    rho: number;
    ci95: [number, number];
    role_bias: Record<string, { bias: number; n: number }>;
  };
  damage_taken: { rho: number; ci95: [number, number] };
  damage_mitigated: { rho: number; ci95: [number, number] };
};

const ROLE_NAMES: Record<string, string> = {
  assassin: "Assassins",
  fighter: "Fighters",
  mage: "Mages",
  marksman: "Marksmen",
  support: "Supports",
  tank: "Tanks",
};

/** How the leaderboards are made and how far each stat agrees with real games (/simulator/leaderboards). */
export function SimLeaderNotes({ checks, patch }: { checks: LeaderChecks; patch: string | null }) {
  const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}`;
  const leaning = Object.entries(checks.dps.role_bias)
    .filter(([, v]) => Math.abs(v.bias) >= 0.05)
    .sort((a, b) => Math.abs(b[1].bias) - Math.abs(a[1].bias));
  return (
    <div className="subtab-note sim-boards-note">
      {/* One line above the table (2026-12-05 site sweep: three paragraphs sat above it); the method, the checks against
          real games and what is still not fair fold into How it works. */}
      <p>
        <T ns="sim-analysis">{"Every champion fights with its players' most-used build, in Mayhem teamfights."}</T>{" "}
        {patch && (
          <T ns="sim-analysis" v={{ patch }}>
            {"Builds from patch {patch}."}
          </T>
        )}
      </p>
      <details>
        <summary>
          <T ns="sim-analysis">{"How it works"}</T>
        </summary>
        <p>
          <T ns="sim-analysis">
            {
              "Every champion fights with the build its players use most: their most-played items and four most-picked augments. Fights are Mayhem teamfights against enemy teams drawn by how often each champion is picked, so hitting several enemies, range and being fought back all count. Sort by any column."
            }
          </T>
        </p>
        <p>
          <T
            ns="sim-analysis"
            v={{
              d: checks.dps.rho.toFixed(2),
              t: checks.damage_taken.rho.toFixed(2),
              m: checks.damage_mitigated.rho.toFixed(2),
            }}
          >
            {
              "Checked against real games (rank correlation, 1 = same order): damage {d} with real damage share, damage taken {t} and damage mitigated {m} with real share of damage taken. Healing, shielding and crowd control have no real number to check against."
            }
          </T>
        </p>
        <p>
          <strong>
            <T ns="sim-analysis">{"What is still not fair"}</T>
          </strong>
        </p>
        <ul>
          {leaning.map(([role, v]) => (
            <li key={role}>
              <T ns="sim-analysis" v={{ role: ROLE_NAMES[role] ?? role, n: pct(v.bias) }}>
                {v.bias > 0
                  ? "{role} rank about {n} places in 100 higher than in real games."
                  : "{role} rank about {n} places in 100 lower than in real games."}
              </T>
            </li>
          ))}
          <li>
            <T ns="sim-analysis">{"The four augments are the most-picked ones, but few players get all four together."}</T>
          </li>
          <li>
            <T ns="sim-analysis">{"Summoner spells (Ignite, Mark) and player skill aren't simulated."}</T>
          </li>
          <li>
            <T ns="sim-analysis">{"Damage taken, mitigated and healing are per fight, so champions who stay alive longer collect more."}</T>
          </li>
        </ul>
      </details>
    </div>
  );
}

/** Every champion with its players' most-played build in Mayhem teamfights (simulator/tools/build_sim_leaderboards.py),
 *  one sortable column per stat, first sorted by `sort`. */
export function SimLeaderTable({ rows, sort, urlTab }: { rows: LeaderRow[]; sort: string; urlTab: string }) {
  const name = useNames();
  const set = (ps: Piece[], kind: "items" | "augments") => ({
    names: ps.map((p) => name(kind, p.id, p.name)).join("|"),
    icons: ps.map((p) => p.icon).join("|"),
    hrefs: ps.map((p) => p.href ?? "").join("|"),
  });
  const table: Row[] = rows.map((r) => {
    const it = set(r.items, "items");
    const au = set(r.augments, "augments");
    return {
      name: r.champion,
      role: r.role,
      ...r.stats,
      items: it.names,
      item_icons: it.icons,
      item_hrefs: it.hrefs,
      augments: au.names,
      aug_icons: au.icons,
      aug_hrefs: au.hrefs,
    };
  });
  return (
    <DataTable
      // On a phone only the tab's own stat shows beside the champion.
      columns={([
        { key: "name", label: "Champion", format: "champion" },
        { key: "role", label: "Role", format: "text", phone: "hide" },
        {
          key: "dps",
          label: "Damage per second",
          format: "int",
          hint: "Damage to enemy champions per second, averaged over the fights.",
        },
        {
          key: "damage_taken",
          label: "Damage taken",
          format: "int",
          phone: "hide",
          hint: "Damage taken in a fight, after armor and magic resist.",
        },
        {
          key: "damage_mitigated",
          label: "Damage mitigated",
          format: "int",
          phone: "hide",
          hint: "Damage armor, magic resist, shields and damage reduction stopped in a fight.",
        },
        {
          key: "healing",
          label: "Healing",
          format: "int",
          phone: "hide",
          hint: "Health restored to yourself in a fight.",
        },
        {
          key: "shielding",
          label: "Shields",
          format: "int",
          phone: "hide",
          hint: "Shields on yourself in a fight.",
        },
        {
          key: "ally_heal_shield",
          label: "Heals and shields for allies",
          format: "int",
          phone: "hide",
          hint: "Healing and shields given to teammates in a fight.",
        },
        {
          key: "cc_seconds",
          label: "Crowd control",
          format: "sec",
          phone: "hide",
          hint: "Seconds of stuns, roots, knockups and other hard crowd control on enemies in a fight.",
        },
        {
          key: "items",
          label: "Items",
          format: "items",
          iconKey: "item_icons",
          hrefKey: "item_hrefs",
          sortable: false,
          phone: "hide",
        },
        {
          key: "augments",
          label: "Augments",
          format: "items",
          iconKey: "aug_icons",
          hrefKey: "aug_hrefs",
          sortable: false,
          phone: "hide",
        },
      ] as Column[]).map((c) => (c.format === "int" || c.format === "sec" ? { ...c, phone: c.key === sort ? undefined : "hide" } : c))}
      rows={table}
      initialSort={{ key: sort, desc: true }}
      searchKey="name"
      searchLabel="Find a champion"
      urlTab={urlTab}
    />
  );
}
