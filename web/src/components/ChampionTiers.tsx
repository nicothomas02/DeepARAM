"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadSettings } from "@/lib/settings";
import { BRACKET_LABEL, useBracket, type BracketKey } from "@/lib/bracket-pref";
import { getParam, setParams } from "@/lib/url-state";
import DataTable, { type Column } from "./DataTable";
import PatchOnly from "./PatchOnly";
import { champStats, livePlusStats, TIER_HELP, type PatchRow, type TierSplits } from "@/lib/tiers";
import Skeleton from "@/components/Skeleton";
import { FILTER_TAG_KINDS, ROW_TAG_KINDS, tagsByKind, tagStyle, type TagInfo } from "@/lib/tag-info";
import { useT } from "./I18n";
import { rowDamage } from "@/lib/build-labels";
import { bySet } from "@/lib/sets";
import { patchName, patchVersion } from "@/lib/patch-name";
import { awaitingData, type PatchSchedule } from "@/lib/patch-schedule";

// Champion tier list over a chosen patch range: the live patch (default), any set of patches, or all time.
// The page carries only the live and previous patch; older patches load from /data/tier-history.json when picked.

const DEEP: Column = {
  key: "deepScore",
  label: "DeepScore",
  format: "deepscore",
  hint: TIER_HELP,
};
const NAME: Column = { key: "name", label: "Champion", format: "champion", markKey: "patch_mark", buildKey: "build", styleKey: "style", damageKey: "dmg" };

const CHANGE: Column = {
  key: "change",
  label: "Change",
  format: "pts",
  hint: "Win rate change since the previous patch, in percentage points.",
};

// One layout for the Champions, Augments and Items lists (2026-12-05): name, DeepScore (its ring carries the tier
// letter, so there is no separate Tier column), how often it's played, then the list's own columns, tags last.
// Win rate, Confident win rate and Next patch left the list: each ranked the champions the same way DeepScore does
// (Spearman 0.998 on the live patch), so they added nothing. Game share was pick rate again (Spearman 1 with it).
const STANDARD: Column[] = [
  NAME,
  DEEP,
  { key: "pick_rate", label: "Pick rate", format: "pct", fewKey: "few", hint: "Share of games with this champion (or build). Amber: fewer than 10,000 games behind it, so its win rate could be off by about 1 point." },
];

// The detailed view adds the finer numbers, each ranking the champions differently from DeepScore.
const ADVANCED: Column[] = [
  { key: "damage", label: "Damage share", format: "pct" },
  { key: "tank", label: "Damage taken", format: "pct" },
  { key: "kp", label: "Kill part.", format: "pct" },
  { key: "dead", label: "Time dead", format: "sec" },
];

// Estimated power curve (lib/estimates.ts powerCurve), sorted by the scaling score behind the label.
const CURVE: Column = {
  key: "curve",
  label: "Strongest",
  format: "text",
  sortKey: "scaling",
  hint: "Estimated from simulated damage at levels 8, 13 and 18: whether the champion peaks early, late or stays even.",
};

// Estimated spread of the champion's win rate over the augments it takes (lib/estimates.ts).
const RELIANCE: Column = {
  key: "reliance",
  label: "Augment reliance",
  format: "spread",
  hint: "Estimated. How far the champion's win rate swings with the augments it gets. High means its augment picks matter a lot.",
};

// Live-patch game counts, when the page has them (lib/fill.ts).
const GAMES: Column = {
  key: "games",
  label: "Games",
  format: "int",
  hint: "Estimated games on the live patch.",
};

const MOVERS = { key: "change", desc: true };
const BEST = { key: "deepScore", desc: true };

type Props = {
  rows: PatchRow[];
  patches: string[];
  tags: Record<string, string[]>;
  tagInfo: TagInfo;
  games?: Record<string, number> | null;
  /** Estimated matches per patch (lib/sample.ts), for each win rate's 95% range. */
  matches?: Record<string, number>;
  scaling?: Record<string, number>;
  reliance?: Record<string, number>;
  /** Win and pick rates by skill bracket for the patches that have them (lib/brackets.ts). */
  brackets?: Record<string, Partial<Record<string, { matches: number; champs: Record<string, [number, number]> }>>>;
  /** Patch day (Nico 2026-11-27): Riot's schedule and each patch's buffed/nerfed champions (lib/patch-changes.ts). Once a
   *  patch is out but its games aren't in yet, a notice says the numbers are the last patch's and changed champions get
   *  a Buffed or Nerfed mark. No estimated numbers. */
  patchDay?: { schedule: PatchSchedule; changes: Record<string, Record<string, "buff" | "nerf">> };
  /** Champions whose builds get their own rows when the live patch is in view (data/estimates/tier_splits.json, by
   *  name; lib/tiers.ts SPLIT_GAP). Nico 2026-11-28: "own row per build". */
  splits?: TierSplits;
  /** Champions whose augment pool or Mayhem notes changed since the patch before (lib/pool-change.ts): "{live}+"
   *  keeps their live patch alone. */
  poolChanged?: string[];
  /** Build badges by champion ("Sylas") or build row ("Sylas:ap"), comma-separated (lib/build-badges.ts). */
  badges?: Record<string, string>;
  /** Each champion's main build style, for rows that aren't split by build (lib/tier-styles.ts). */
  styles?: Record<string, string>;
  /** Each champion's magic share of its damage, 0 to 1 (lib/damage-types.ts), for the row's AP or AD mark. */
  magic?: Record<string, number>;
};

const BRACKET_LABELS = Object.entries(BRACKET_LABEL) as [string, string][];

export default function ChampionTiers({
  rows: initial,
  patches,
  tags,
  tagInfo,
  games,
  matches,
  scaling = {},
  reliance = {},
  brackets = {},
  patchDay,
  splits,
  poolChanged,
  badges,
  styles,
  magic,
}: Props) {
  const t = useT("tier-list");
  const tt = useT("tags");
  const live = patches[patches.length - 1];
  // Checked in the browser (and every minute) so a page built before the patch still turns the notice on.
  const [awaiting, setAwaiting] = useState<{ patch: string } | null>(null);
  useEffect(() => {
    if (!patchDay) return;
    const tick = () => setAwaiting(awaitingData(patchDay.schedule, live));
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [patchDay, live]);
  const marks = awaiting && patchDay ? (patchDay.changes[patchVersion(awaiting.patch)] ?? {}) : null;
  const [rows, setRows] = useState(initial);
  const [full, setFull] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set([live]));
  // Opening sort; the Biggest movers button swaps it (and remounts the table to apply it).
  const [sort, setSort] = useState(BEST);
  // The starting range is ?patches= from a shared link, else a setting (gear menu); picking patches here doesn't change the setting.
  useEffect(() => {
    const fromUrl = getParam("patches");
    const listed =
      fromUrl === "all"
        ? patches
        : (fromUrl?.split(",").filter((p) => patches.includes(p)) ?? []);
    if (listed.length) return setPicked(new Set(listed));
    const r = loadSettings().tierRange;
    if (r === "set" || r === "last3")
      setPicked(new Set(bySet(patches).at(-1)!.patches));
    else if (r === "all") setPicked(new Set(patches));
  }, [patches]);

  const have = useMemo(() => new Set(rows.map((r) => r.patch)), [rows]);
  const missing = [...picked].some((p) => !have.has(p));
  useEffect(() => {
    if (!missing || full) return;
    setFull(true);
    fetch("/data/tier-history.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((all: PatchRow[]) => setRows(all))
      .catch(() => setFull(false));
  }, [missing, full]);

  // Win rate change since the patch before, when one patch is picked.
  const one = picked.size === 1 ? [...picked][0] : null;
  const before = one ? patches[patches.indexOf(one) - 1] : undefined;
  // Skill bracket (?bracket=high): one patch with bracket numbers swaps in that bracket's win and pick rates, and its
  // games for the ranges; the change column compares with the same bracket on the patch before when it has one.
  // The choice is remembered (settings, synced to the account); not chosen yet: All players, or Top 5% for the
  // site owner (lib/bracket-pref.ts).
  const [bracket, setBracket] = useBracket();
  // A patch without bracket numbers yet (a new patch's first days) borrows the newest earlier patch's, with a note,
  // like the public app (#657). No change column then: it would compare a patch with itself.
  const bracketPatch = one
    ? brackets[one]
      ? one
      : patches.slice(0, patches.indexOf(one)).reverse().find((p) => brackets[p])
    : undefined;
  const borrowed = bracketPatch && bracketPatch !== one ? bracketPatch : null;
  const bracketsHere = bracketPatch ? brackets[bracketPatch] : undefined;
  const activeBracket = bracket !== "all" && bracketsHere?.[bracket] ? bracket : "all";
  const inBracket = (list: PatchRow[], patch: string | undefined) => {
    const b = patch ? brackets[patch === one && borrowed ? borrowed : patch]?.[activeBracket] : undefined;
    if (!b) return null;
    return list.flatMap((r) => {
      if (r.patch !== patch) return [r];
      const c = b.champs[r.name];
      return c ? [{ ...r, win_rate: c[0], pick_rate: c[1] }] : [];
    });
  };
  const curveLabel = (v: number | undefined) =>
    v === undefined
      ? ""
      : v > 0.5
        ? t("Late game")
        : v < -0.5
          ? t("Early game")
          : t("Even");
  // "{live}+" is the default again (Nico 2026-12-11: "Can the single patch things move to multipatch?"): the live patch
  // with the patch before pooled in where a champion didn't change (lib/tiers.ts livePlusStats), for the live patch and
  // all players. It ties the live patch alone in the launch backtest. Other ranges and brackets stay in the picker. The
  // change column stays the live patch's own move since the patch before.
  const stats = useMemo(() => {
    if (missing) return [];
    const bRows = activeBracket !== "all" ? inBracket(rows, one ?? undefined) : null;
    const prevRows = activeBracket !== "all" ? (borrowed ? null : inBracket(rows, before)) : rows;
    const prev =
      before && have.has(before) && prevRows
        ? new Map(champStats(prevRows, new Set([before])).map((c) => [c.name, c]))
        : null;
    const bMatches = bRows && one ? { ...matches, [one]: bracketsHere![activeBracket]!.matches } : matches;
    // Build rows only with the live patch in view: the builds' leads are the live patch's.
    const plus = one === live && activeBracket === "all";
    const liveOnly = plus ? new Map(champStats(rows, new Set([live]), matches).map((c) => [c.name, c.win_rate])) : null;
    const list = plus
      ? livePlusStats(rows, live, before, matches, poolChanged, splits)
      : champStats(bRows ?? rows, picked, bMatches, false, undefined, picked.has(live) ? splits : undefined);
    return list.map((c) => {
      const was = prev?.get(c.name);
      const g = games?.[c.name];
      // tier_was lets the table slide a changed tier in from the previous patch's (DataTable); a build row had none.
      // A build row's change is its champion's: the leads are the live patch's alone.
      return {
        ...c,
        id: c.build ? `${c.name}:${c.build}` : c.name,
        build: c.build ?? null,
        // Every row names its build style, and AP or AD when the style doesn't say it (tank Mordekaiser is AP).
        style: c.build ?? styles?.[c.name] ?? null,
        dmg: rowDamage(c.build ?? styles?.[c.name] ?? null, magic?.[c.name]),
        change: was === undefined ? null : (liveOnly?.get(c.name) ?? c.champ_win_rate ?? c.win_rate) - was.win_rate,
        tier_was: c.build ? null : (was?.tier ?? null),
        patch_mark: marks?.[c.name] ?? null,
        // Build badges follow the live patch's builds, so only with it in view.
        // "Less played" and "Few games" tags gave way to a coloured pick rate (Nico 2026-12-05): amber when few games.
        few: picked.has(live) && (badges?.[c.build ? `${c.name}:${c.build}` : c.name] ?? "").split(",").includes("low") ? 1 : null,
        games: one === live && activeBracket === "all" && g != null ? Math.round(g * (c.build_share ?? 1)) : null,
        archetype: (tags[c.name] ?? [])
          .filter((t) => tagInfo[t] && ROW_TAG_KINDS.includes(tagInfo[t].kind))
          .join(","),
        scaling: scaling[c.name] ?? null,
        curve: curveLabel(scaling[c.name]),
        reliance: reliance[c.name] ?? null,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- curveLabel follows t
  }, [
    rows,
    picked,
    before,
    have,
    missing,
    tags,
    tagInfo,
    games,
    matches,
    one,
    live,
    scaling,
    reliance,
    t,
    activeBracket,
    brackets,
    marks,
    badges,
    bracketsHere,
    borrowed,
    splits,
    poolChanged,
    styles,
    magic,
  ]);

  // Archetype filter (?tag=Mage,Poke): a champion shows when it has every picked tag. Tiers and
  // DeepScores stay graded against the whole list, so a filtered view shows where each stands overall.
  // The tags sit under a closed "Filter by tags" fold, open when a shared link already picks some.
  const [want, setWant] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    const picked = (getParam("tag") ?? "").split(",").filter((t) => tagInfo[t]);
    setWant(picked);
    if (picked.length) setFiltersOpen(true);
  }, [tagInfo]);
  const pickTag = (t: string) => {
    const next = want.includes(t) ? want.filter((x) => x !== t) : [...want, t];
    setWant(next);
    setParams({ tag: next.length ? next.join(",") : null });
  };
  const shownRows = useMemo(
    () =>
      want.length
        ? stats.filter((c) => want.every((t) => tags[c.name]?.includes(t)))
        : stats,
    [stats, want, tags],
  );
  const kinds = useMemo(() => tagsByKind(tagInfo), [tagInfo]);
  const count = (t: string) =>
    stats.filter((c) => tags[c.name]?.includes(t)).length;
  const tagCol: Column = {
    key: "archetype",
    label: "Class",
    format: "tags",
    sortable: false,
    tags: tagInfo,
    hint: "Riot's class and subclass for the champion. Hover a tag to see what it means.",
  };

  const choose = (next: Set<string>) => {
    setPicked(next);
    const list = [...next];
    setParams({
      patches:
        list.length === 1 && list[0] === live
          ? null
          : list.length === patches.length
            ? "all"
            : list.join(","),
    });
  };
  const preset = (list: string[]) => {
    choose(new Set(list));
    if (sort !== BEST) {
      setSort(BEST);
      setParams({ sort: null });
    }
  };
  const same = (list: string[]) =>
    list.length === picked.size && list.every((p) => picked.has(p));
  const toggle = (p: string) => {
    const next = new Set(picked);
    if (next.has(p) && next.size > 1) next.delete(p);
    else next.add(p);
    choose(next);
  };
  const movers = () => {
    choose(new Set([live]));
    setSort(MOVERS);
    setParams({ sort: "change.desc" });
  };
  // A shared link or the home page's "All changes" can open the movers view directly.
  useEffect(() => {
    if (getParam("sort") === "change.desc" && !getParam("tab")) setSort(MOVERS);
  }, []);

  // The patch dropdown closes on a click or tap outside it, and on Escape.
  const pickRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      const d = pickRef.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const d = pickRef.current;
      if (e.key !== "Escape" || !d?.open) return;
      if (d.contains(document.activeElement)) d.querySelector("summary")?.focus({ preventScroll: true });
      d.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Patches by Mayhem set, newest set first; the augment pool only changes between sets.
  const groups = bySet(patches).reverse();
  const presets: [string, string[]][] = [
    [t("Live patch ({patch})", { patch: patchName(live) }), [live]],
    ...(groups[0].patches.length > 1
      ? [
          [
            t("This set ({set})", { set: t(groups[0].set.name) }),
            groups[0].patches,
          ] as [string, string[]],
        ]
      : []),
    [t("All time"), patches],
  ];
  const toggleSet = (list: string[]) => {
    const all = list.every((p) => picked.has(p));
    const next = new Set(picked);
    for (const p of list) {
      if (all) next.delete(p);
      else next.add(p);
    }
    choose(next.size ? next : new Set([live]));
  };
  const showMulti = picked.size > 1;
  const showChange = !showMulti && Boolean(before);
  const moversOn = sort === MOVERS && same([live]);
  // The dropdown's own label names the range in use, so phones need only this one control.
  const rangeLabel = moversOn
    ? t("Biggest movers")
    : (presets.find(([, list]) => same(list))?.[0] ??
      (one
        ? t("Patch {patch}", { patch: patchName(one) })
        : t("{n} patches", { n: picked.size })));
  const closePick = () => {
    const d = pickRef.current;
    if (!d) return;
    if (d.contains(document.activeElement)) d.querySelector("summary")?.focus({ preventScroll: true });
    d.open = false;
  };

  return (
    <div className="patch-range">
      {/* One dropdown holds both the quick ranges (live patch, this set, all time, biggest movers) and single patches. */}
      <div className="patch-bar">
        <details className="patch-pick" ref={pickRef}>
          <summary>{rangeLabel}</summary>
          <div className="patch-pick-list">
            <div
              className="patch-pick-presets"
              role="group"
              aria-label={t("Patch range")}
            >
              {presets.map(([label, list]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={same(list) && !moversOn}
                  onClick={() => {
                    preset(list);
                    closePick();
                  }}
                >
                  {label}
                </button>
              ))}
              {patches.length > 1 && (
                <button
                  type="button"
                  aria-pressed={moversOn}
                  onClick={() => {
                    movers();
                    closePick();
                  }}
                >
                  {t("Biggest movers")}
                </button>
              )}
            </div>
            <div
              className="patch-pick-patches"
              role="group"
              aria-label={t("Patches")}
            >
              {groups.map(({ set, patches: list }) => (
                <div
                  key={set.name}
                  className="patch-pick-set"
                  role="group"
                  aria-label={t(set.name)}
                >
                  <label className="patch-pick-set-head">
                    <input
                      type="checkbox"
                      checked={list.every((p) => picked.has(p))}
                      ref={(el) => {
                        if (el)
                          el.indeterminate =
                            !list.every((p) => picked.has(p)) &&
                            list.some((p) => picked.has(p));
                      }}
                      onChange={() => toggleSet(list)}
                    />
                    {t(set.name)}
                  </label>
                  {[...list].reverse().map((p) => (
                    <div key={p} className="patch-pick-one">
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.has(p)}
                          onChange={() => toggle(p)}
                        />
                        {patchName(p)}
                      </label>
                      {/* the live patch alone is the preset above, which pools the patch before */}
                      {p !== live && (
                        <PatchOnly
                          patch={p}
                          onPick={() => {
                            preset([p]);
                            closePick();
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </details>
        {bracketsHere && (
          <label
            className="patch-bracket"
            data-tip={
              t("Skill brackets come from a rating built from game results, not official ranks.") +
              (borrowed && activeBracket !== "all"
                ? " " + t("This patch has no skill bracket numbers yet, so they come from patch {patch}.", { patch: patchName(borrowed) })
                : "")
            }
          >
            <span className="sr-only">{t("Skill bracket")}</span>
            <select
              value={activeBracket}
              onChange={(e) => {
                setBracket(e.target.value as BracketKey);
                setParams({ bracket: e.target.value === "all" ? null : e.target.value });
              }}
            >
              {BRACKET_LABELS.filter(([k]) => k === "all" || bracketsHere[k]).map(([k, label]) => (
                <option key={k} value={k}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {Object.keys(tagInfo).length > 0 && (
        <details
          className="items-filter-menu"
          open={filtersOpen}
          onToggle={(e) => setFiltersOpen(e.currentTarget.open)}
        >
          <summary>
            {t("Filter by tags")}
            {want.length > 0 && (
              <span className="items-filter-n">{want.length}</span>
            )}
          </summary>
          <div
            className="arch-filter"
            role="group"
            aria-label={t("Filter by archetype")}
          >
            {FILTER_TAG_KINDS.flatMap((k) => kinds[k]).map((t) => {
              const n = count(t);
              return (
                <button
                  key={t}
                  type="button"
                  className="arch-tag"
                  data-kind={tagInfo[t].kind}
                  data-tip={tt(tagInfo[t].meaning)}
                  aria-pressed={want.includes(t)}
                  disabled={!n && !want.includes(t)}
                  style={tagStyle(tagInfo[t].color)}
                  onClick={() => pickTag(t)}
                >
                  {tt(t)} <span className="arch-count">{n}</span>
                </button>
              );
            })}
            {want.length > 0 && (
              <button
                type="button"
                className="btn ghost arch-clear"
                onClick={() => (setWant([]), setParams({ tag: null }))}
              >
                {t("Clear")}
              </button>
            )}
          </div>
        </details>
      )}
      <p className="patch-note">
        {picked.size === 1
          ? showChange
            ? t(
                "Patch {patch}, with the change since {before}. Pick patches from the list to add or remove them.",
                {
                  patch: patchName([...picked][0]),
                  before: patchName(before),
                },
              )
            : t(
                "Patch {patch}. Pick patches from the list to add or remove them.",
                { patch: patchName([...picked][0]) },
              )
          : t(
              "{n} patches combined. Pick patches from the list to add or remove them.",
              { n: picked.size },
            )}
      </p>
      {awaiting && (
        <p className="patch-day-note" role="status">
          {t("Patch {patch} is out. Until its first day of games is in, these numbers are from Patch {before}; champions it changed are marked Buffed or Nerfed.", {
            patch: patchName(awaiting.patch),
            before: patchName(live),
          })}
        </p>
      )}
      {missing ? (
        <Skeleton rows={12} label={t("Loading older patches…")} />
      ) : (
        // Numbers sit next to the name, as on other stat tables; the class tags come last.
        <DataTable
          key={sort.key}
          pageSize={1000}
          columns={[
            ...STANDARD,
            // Game counts sit beside the pick rate (Nico 2026-12-05: "show the game count now that the data has it").
            ...(games && one === live ? [{ ...GAMES, phone: "hide" as const }] : []),
            ...(showChange ? [{ ...CHANGE, phone: "hide" as const }] : []),
            { ...tagCol, phone: "hide" },
          ]}
          advancedColumns={[
            ...STANDARD,
            ...(games && one === live ? [GAMES] : []),
            ...(showChange ? [CHANGE] : []),
            ...(Object.keys(scaling).length ? [CURVE] : []),
            ...(Object.keys(reliance).length ? [RELIANCE] : []),
            ...ADVANCED,
            tagCol,
          ]}
          rows={shownRows}
          initialSort={sort}
          searchKey="name"
          searchLabel="Find a champion"
          urlTab=""
        />
      )}
      {!missing && shownRows.some((r) => r.few) && (
        <p className="patch-note">
          <span className="few-games">{t("Amber")}</span>{" "}
          {t("pick rate: fewer than 10,000 games behind the row, so its win rate could be off by about 1 point.")}
        </p>
      )}
    </div>
  );
}
