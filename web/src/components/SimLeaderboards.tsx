"use client";

import { useCallback, useEffect, useState } from "react";
import DataTable, { type Column, type Row } from "@/components/DataTable";
import { LoadError } from "@/components/EmptyState";
import { T, useNames, useT } from "@/components/I18n";
import Skeleton from "@/components/Skeleton";
import SubTabs from "@/components/SubTabs";
import { buzz } from "@/lib/haptics";
import { LEADER_STATS, loadBoards, type Boards } from "@/lib/sim-leaderboards-pack";
import { patchName } from "@/lib/patch-name";
import { setParams } from "@/lib/url-state";

export type Piece = {
  id: number;
  name: string;
  icon: string;
  href: string | null;
};
/** How a peak build was found: its players' most common build is already the best ("popular"), the search for this
 *  stat found it ("search"), or the search for another stat did ("other"); a best case can also be one search's items
 *  with another's augments ("mix") or a best-in-slot build from the augment research ("bis"). */
export type PeakFrom = "popular" | "search" | "other" | "mix" | "bis";
export type Peak = { v: number; from: PeakFrom; items: Piece[]; augments: Piece[] };
export type LeaderRow = {
  champion: string;
  role: string;
  stats: Record<string, number>;
  items: Piece[];
  augments: Piece[];
  /** Per stat with a search: the champion's peak build and its number (simulator/tools/build_sim_leaderboards.py). */
  peak: Record<string, Peak>;
  /** The same over a wider set of builds: the searched builds' items and augments mixed, and best-in-slot builds. */
  best: Record<string, Peak>;
};
export type LeaderStat = { key: string; tab: string; label: string; peak: boolean };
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

/** How the leaderboards are made and how far each stat agrees with real games. */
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
        <T ns="sim-analysis">{"Peak: each champion's best build the Simulator found for the stat. Best case: the best of more builds, mixing items and augments across searches. Most common: its players' most-used build. All fight the same Mayhem teamfights."}</T>{" "}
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
          <T ns="sim-analysis">
            {
              "Peak: the Simulator searches each champion's items and its live Mayhem augments for the build that scores highest on that stat, then fights it on the same fights as the most common build. Gap is how much the peak adds over the most common build: sort by it to find champions whose players leave the most on the table. Peak builds are the Simulator's picks, not tested in real games, and they lean on what the model gets wrong more than real builds do, so the checks against real games use the most common builds. Heals and shields for allies has no search yet, so it shows the most common build only."
            }
          </T>
        </p>
        <p>
          <T ns="sim-analysis">
            {
              "Best case: every item set the searches found is also tried with every four-augment set they found, along with best-in-slot builds from the augment research where a champion has one, all from its live Mayhem augments. Each stat shows the best of all of them."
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

const pieces = (name: ReturnType<typeof useNames>, ps: Piece[], kind: "items" | "augments") => ({
  names: ps.map((p) => name(kind, p.id, p.name)).join("|"),
  icons: ps.map((p) => p.icon).join("|"),
  hrefs: ps.map((p) => p.href ?? "").join("|"),
});

/** One stat's peak board: each champion's peak build and number, its most common build's number on the same fights,
 *  and the gap between them (sortable, Nico 2026-12-06: "allowing champs to be sorted by greatest difference"). */
export function SimPeakTable({ rows, stat, urlTab, view = "peak" }: { rows: LeaderRow[]; stat: LeaderStat; urlTab: string; view?: "peak" | "best" }) {
  const name = useNames();
  const sec = stat.key === "cc_seconds";
  const table: Row[] = rows.flatMap((r) => {
    const p = r[view][stat.key];
    if (!p) return [];
    const common = r.stats[stat.key] ?? 0;
    const it = pieces(name, p.items, "items");
    const au = pieces(name, p.augments, "augments");
    return [
      {
        name: r.champion,
        role: r.role,
        sim: p.from === "popular" ? "simulated" : "projected",
        peak: p.v,
        common,
        gap: p.v - common,
        // A share of nothing has no size: those rows sort last by Gap %.
        gap_pct: common > 0 ? (p.v - common) / common : null,
        items: it.names,
        item_icons: it.icons,
        item_hrefs: it.hrefs,
        augments: au.names,
        aug_icons: au.icons,
        aug_hrefs: au.hrefs,
      },
    ];
  });
  const num = sec ? "sec" : "int";
  return (
    <DataTable
      columns={[
        { key: "name", label: "Champion", format: "champion", simKey: "sim" },
        { key: "role", label: "Role", format: "text", phone: "hide" },
        view === "best"
          ? { key: "peak", label: "Best case", format: num, hint: "The best of every build tried for this stat: the searched builds, their items and augments mixed, and best-in-slot builds." }
          : { key: "peak", label: "Peak", format: num, hint: "The best build the Simulator found for this stat, from the champion's live Mayhem augments." },
        { key: "common", label: "Most common", format: num, phone: "hide", hint: "Its players' most-used build, on the same fights." },
        { key: "gap", label: "Gap", format: num, hint: view === "best" ? "How much the best case adds over the most common build." : "How much the peak build adds over the most common one." },
        { key: "gap_pct", label: "Gap %", format: "pct", phone: "hide", hint: "The gap as a share of the most common build's number." },
        { key: "items", label: "Items", format: "items", iconKey: "item_icons", hrefKey: "item_hrefs", sortable: false, phone: "hide" },
        { key: "augments", label: "Augments", format: "items", iconKey: "aug_icons", hrefKey: "aug_hrefs", sortable: false, phone: "hide" },
      ]}
      rows={table}
      initialSort={{ key: "peak", desc: true }}
      searchKey="name"
      searchLabel="Find a champion"
      urlTab={urlTab}
      urlParam="stat"
    />
  );
}

type View = "peak" | "best" | "common";

/** The leaderboards: Peak (default), Best case or Most common, then a tab per stat. The view sits in ?builds=best or
 *  ?builds=common so a link opens it; the stat tab in ?stat= (?tab= is the Simulator's own tab). */
export function SimBoards({ rows, stats }: { rows: LeaderRow[]; stats: LeaderStat[] }) {
  const t = useT("tables");
  const [view, setView] = useState<View>("peak");
  useEffect(() => {
    const b = new URLSearchParams(location.search).get("builds");
    if (b === "common" || b === "best") setView(b);
  }, []);
  const pick = (v: View) => {
    if (v === view) return;
    buzz("step");
    setView(v);
    // Sort and search belong to the view they were set on; a stat without a peak opens Damage.
    const tab = new URLSearchParams(location.search).get("stat");
    const keep = v === "common" || stats.some((s) => s.peak && s.tab === tab);
    setParams({ builds: v === "peak" ? null : v, sort: null, q: null, ...(keep ? {} : { stat: null }) });
    if (!keep) dispatchEvent(new Event("deeparam-tab-url"));
  };
  const shown = view === "common" ? stats : stats.filter((s) => s.peak);
  return (
    <>
      <div className="seg sim-boards-view" role="group" aria-label={t("Builds")}>
        {(
          [
            ["peak", "Peak"],
            ["best", "Best case"],
            ["common", "Most common"],
          ] as [View, string][]
        ).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => pick(v)}>
            {t(label)}
          </button>
        ))}
      </div>
      {/* Touch screens: a first tap on a build's item or augment icon shows its card (HoverPreview), a second opens it. */}
      <div data-tap-preview>
        <SubTabs
          key={view}
          ns="tables"
          param="stat"
          tabs={shown.map((s, i) => ({
            id: s.tab,
            label: s.label,
            // Only the open stat's table is built: eight tables of every champion at once held a phone up for seconds.
            lazy: true,
            content:
              view !== "common" ? (
                <SimPeakTable rows={rows} stat={s} urlTab={i === 0 ? "" : s.tab} view={view} />
              ) : (
                <SimLeaderTable rows={rows} sort={s.key} urlTab={i === 0 ? "" : s.tab} />
              ),
          }))}
        />
      </div>
    </>
  );
}

/** Every champion with its players' most-played build in Mayhem teamfights (simulator/tools/build_sim_leaderboards.py),
 *  one sortable column per stat, first sorted by `sort`. */
export function SimLeaderTable({ rows, sort, urlTab }: { rows: LeaderRow[]; sort: string; urlTab: string }) {
  const name = useNames();
  const set = (ps: Piece[], kind: "items" | "augments") => pieces(name, ps, kind);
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
          key: "time_alive",
          label: "Time alive",
          format: "sec",
          phone: "hide",
          hint: "Seconds alive in a fight, averaged over the fights.",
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
      urlParam="stat"
    />
  );
}

/** The Simulator's Leaderboards tab (Nico 2026-12-11: the full boards in the tab, not on a page of their own). Its data
 *  loads when the tab first opens (/data/sim-leaderboards.json), so the Simulator's other tabs never carry it; its code
 *  too (SimLeaderboardsLazy.tsx). */
export function SimLeaderboardsTab() {
  const t = useT("tables");
  const [data, setData] = useState<Boards | "error" | null>(null);
  const load = useCallback(() => {
    setData(null);
    loadBoards().then(setData, () => setData("error"));
  }, []);
  useEffect(load, [load]);
  if (data === "error") return <LoadError what={t("Simulator leaderboards")} retry={load} />;
  if (!data) return <Skeleton rows={10} label={t("Simulator leaderboards")} />;
  return (
    <>
      <SimLeaderNotes checks={data.checks} patch={data.patch && patchName(data.patch)} />
      <SimBoards rows={data.rows} stats={LEADER_STATS.map((s) => ({ ...s }))} />
    </>
  );
}
