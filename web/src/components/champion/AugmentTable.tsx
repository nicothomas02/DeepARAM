"use client";
/* eslint-disable @next/next/no-img-element -- small local icons */

import AugmentChips from "@/components/champion/AugmentChips";
import type { AugmentContext } from "@/lib/augment-context";
import RowLink from "@/components/RowLink";
import { PICK_EVENT } from "@/components/champion/AugmentBuildPicker";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import EstMark from "@/components/EstMark";
import { Mark, type TipPart } from "@/components/TipButton";
import { BUILD_TAB_EVENT } from "@/components/champion/StyleTabs";
import { KEPT, useKept } from "@/lib/kept";
import PooledTag from "@/components/champion/PooledTag";
import { breakable, Name, NameWords, useDescription, useNames, useT } from "@/components/I18n";
import DeepScore from "@/components/DeepScore";
import { signedPts, tone } from "@/components/champion/Ranked";
import type { AugmentRow } from "@/lib/champion-page";
import { AUGMENT_DEEPSCORE_HELP } from "@/lib/deepscore";
import { PICK_TAG_SHARE, SHOW_AUGMENT_SCORES, SHOW_AUGMENT_WIN_RATES } from "@/lib/augment-policy";
import { comboPotential, synergyWhyTemplate, synergyWith, type SynergyPair } from "@/lib/synergy-picks";
import { ownerPairs, perfRange, useOwnerPoints } from "@/lib/owner-view";

// A new patch's new augment, no games with it here yet: its DeepScore is projected (lib/champion-augments.ts), marked
// with the site's estimated wave like other projected values, the reason on hover or tap.
const PROJECTED_TIP: TipPart[] = [{ t: "Projected" }, { t: "New augment: no games with it on this champion yet, so its DeepScore is projected." }];
// One nothing can project yet (the simulator can't model it): no score, the same mark.
const UNSCORED_TIP: TipPart[] = [{ t: "New augment: no games with it on this champion yet, and no projection." }];

// A champion's augments as one ranked table with rarity and augment pick filters, best DeepScore first (most picked first
// in the public pick rate view, lib/augment-policy.ts), each with the game's
// build tags, ten to a page. The number columns' headers re-sort it (highest first; a second click flips it). The search box
// above it finds an augment by name (English or the page's language) and keeps its rank, so a visitor sees where it places.
// The round "+" by a row's icon selects an augment the visitor already has: it leaves the list, and the rest re-rank by their boost
// plus their estimated synergy with the taken ones (lib/synergy-picks.ts), so Mystic Punch climbs once Ethereal Weapon is in.
// Public view (Riot's developer policy, Nico 2026-11-27): no augment win-rate points at all. Rows come without their
// boost and the pairs with their direction only, so the list keeps its DeepScore order and the pairs show as labels
// ("Pairs with your picks", "Combos with X"). The signed-in owner gets the points back (lib/owner-view.ts) and the
// full version: Boost, Fit, With your picks, Combo potential.

const RARITIES = ["all", "prismatic", "gold", "silver"] as const;
const LABEL = {
  all: "All",
  prismatic: "Prismatic",
  gold: "Gold",
  silver: "Silver",
};
const PAGE = 10;
// Augment picks: "any", or the 1st to 4th pick of the game. An augment counts for a pick when at least a fair share
// (a quarter) of its picks, across all champions, happen there (estimated).
const PICKS = ["any", 0, 1, 2, 3] as const;
const PICK_LABEL = ["1st augment", "2nd augment", "3rd augment", "4th augment"];
const FAIR_SHARE = 0.25;
type SortKey = "deepScore" | "winRate" | "lift" | "pickRate" | "fit" | "combo";
// Four augments a game: four slots, in pick order (order matters for some pairs, lib/synergy-picks.ts).
const MAX_TAKEN = 4;
const SLOT_LABEL = ["1st augment", "2nd augment", "3rd augment", "4th augment"];
// Drag data type for an augment id, from a row or a slot to a slot.
const DRAG = "application/x-deeparam-augment";

/** Champion fit (DeepScore points) from which the augment table colours it as a clear gap. */
const VS_ALL_GAP = 15;

export default function AugmentTable({
  rows: publicRows,
  champion,
  synergy: publicSynergy = [],
  everywhere: publicEverywhere,
  patch,
  compact = false,
  fit,
  kit,
  destiny,
  ctx,
}: {
  /** Per augment id, what it does on this champion (lib/augment-context.ts): chips beside the name. */
  ctx?: Record<string, AugmentContext>;
  /** The champion's best Weapon of Destiny item (Nico 2026-12-11: "icon for champ's best weapon of destiny item next to
   *  weapon of destiny augment"): drawn small beside the augment's name, named on hover, focus or tap. */
  destiny?: { augment: number; item: { id: number; name: string; icon: string } };
  /** The champion card's augment box (Nico 2026-12-05, 2026-12-06): filters folded, and each row only its icon, name and
   *  numbers; the pills and the reason show on hover or keyboard focus, and on a tap of the row's (i) on phones. */
  compact?: boolean;
  /** Per build tab (StyleTabs key), the augments whose build tags fit its style (estimated); the list keeps to them
   *  while that tab is open. A tab without an entry shows every augment. */
  fit?: Record<string, number[]>;
  /** The champion's kit interactions by augment (lib/kit-interactions.ts): the abilities involved and why, shown on the
   *  augment's row (the Kit interactions panel folded in, 2026-12-05). */
  kit?: Record<number, { keys: string[]; text: string; confirmed: boolean }[]>;
  /** Each augment's Tier List DeepScore across all champions, for its Champion fit: this champion's DeepScore minus
   *  that one, so an augment that works on this champion in particular stands out (Nico, 2026-11-24). */
  everywhere?: Record<number, number>;
  /** The live patch's name ("26.23"), for the "{patch}+" label: the list pools earlier patches where nothing changed. */
  patch?: string;
  /** The champion's id ("Kayle"), for the "why" lines. */
  champion?: string;
  /** Augment pairs that feed each other on this champion (estimated), for re-ranking after a selection. */
  synergy?: SynergyPair[];
  rows: (AugmentRow & {
    /** The augment's official description in English, translated on the page. */
    desc?: string;
    href?: string;
    deepScore?: number;
    /** No games with it on this champion yet (a new patch's new augment): deepScore is projected, or absent. */
    projected?: boolean;
    /** Lead over the champion's augment average in win-rate points (earlier patches pooled in), for the badge hover. */
    deepEdge?: number;
    winRate?: number;
    lift?: number;
    /** Share of the augment's picks at each of the four augment picks. */
    stages?: number[];
    /** The Simulator's best items with it differ from its best items without it (lib/augment-builds.ts). */
    changesBuild?: boolean;
    /** Bait (popular here, wins clearly less) or sleeper (rare here, wins clearly more): lib/augment-flags.ts. */
    flag?: "bait" | "sleeper";
    /** Pays off taken at an early or a late augment pick, all champions together (lib/augment-timing.ts). */
    timing?: "early" | "late";
    /** Rough chance a game offers it at least once: [every reroll used, no rerolls] (lib/roll-odds.ts). */
    odds?: [number, number];
  })[];
}) {
  const t = useT("champions");
  const tk = useT("kit-interactions");
  const tt = useT("tables");
  const ts = useT("tier-list");
  const td = useT("destiny");
  const names = useNames();
  const describe = useDescription();
  const box = useRef<HTMLDivElement>(null);
  const owner = useOwnerPoints("champions", champion);
  const full = !!owner;
  const givenRows = owner
    ? publicRows.map((r) => {
        const o = owner.rows[String(r.id)];
        return o ? { ...r, lift: o[0] ?? undefined, deepEdge: o[1] ?? undefined, winRate: o[3] ?? undefined, deepScore: o[4] ?? r.deepScore } : r;
      })
    : publicRows;
  // In the public pick rate view (lib/augment-policy.ts SHOW_AUGMENT_SCORES) the DeepScore column and the Tier List
  // scores behind "Fit" are the owner's only: both come back from /api/owner/points after sign-in.
  const showScore = SHOW_AUGMENT_SCORES || full;
  const tierOwner = useOwnerPoints("tierList");
  const everywhere =
    publicEverywhere ??
    (tierOwner
      ? Object.fromEntries(Object.entries(tierOwner).flatMap(([id, o]) => (typeof o.score === "number" ? [[Number(id), o.score]] : [])))
      : undefined);
  const synergy = owner ? ownerPairs(publicSynergy, owner.pairs) : publicSynergy;
  // Owner only: "Lift +3.1 pts (2.9 to 3.3), 12,345 games" for an augment's bait / sleeper hover and lift line.
  const perfLine = (id: number) => {
    const p = owner?.perf?.[String(id)];
    if (!p) return "";
    const [lift, lo, hi] = perfRange(p, owner?.base);
    const pts = (x: number) => (x * 100).toFixed(1);
    return t("Lift {n} ({lo} to {hi}), {games} games.", { n: tt("{n} pts", { n: signedPts(lift) }), lo: pts(lo), hi: pts(hi), games: p[1].toLocaleString("en-US") });
  };
  // Win rates: hidden on the public site (lib/augment-policy.ts), back for the signed-in owner.
  const showWr = SHOW_AUGMENT_WIN_RATES || full;
  const [rarity, setRarity] = useKept<(typeof RARITIES)[number]>(
    "all",
    box,
    "rarity",
  );
  const [pick, setPick] = useKept<(typeof PICKS)[number]>("any", box, "pick");
  // Bait / sleeper filter (lib/augment-flags.ts): sleepers are rare picks, so they sit on the last pages by pick rate.
  const [flagOn, setFlagOn] = useKept<"any" | "sleeper" | "bait">("any", box, "flag");
  // Compact rows: the one whose details a tap (or Enter) opened.
  const [opened, setOpened] = useState<number | null>(null);
  const [page, setPage] = useKept(0, box, "page");
  const top = useRef<HTMLDivElement>(null);
  // Turning the page from the buttons under the table brings the new page's first row back into view.
  const turn = (p: number) => {
    setPage(p);
    const y = top.current?.getBoundingClientRect().top ?? 0;
    if (y < 0) top.current?.scrollIntoView({ block: "start" });
  };
  const [sort, setSort] = useKept<{ key: SortKey; desc: boolean }>(
    {
      key: "deepScore",
      desc: true,
    },
    box,
    "sort",
  );
  const [query, setQuery] = useState("");
  // The open build tab (StyleTabs), for `fit`.
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => {
    if (!fit) return;
    setTab(document.querySelector(".cp-style-tabs")?.getAttribute("data-on") ?? null);
    const on = (e: Event) => {
      setTab((e as CustomEvent<string>).detail ?? null);
      setPage(0);
    };
    window.addEventListener(BUILD_TAB_EVENT, on);
    return () => window.removeEventListener(BUILD_TAB_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setPage is the kept setter
  }, [fit]);
  const fits = tab && fit?.[tab] ? new Set(fit[tab]) : null;
  // DeepScore pools earlier patches where nothing changed (Nico 2026-11-23: small samples). The "{patch} only" and
  // skill bracket re-ranks were removed (Nico 2026-11-28, research/options-audit): the live patch alone predicted the
  // rest of the patch worse, and the bracket blend gained +0.02 pts per offer.
  const allRows = givenRows;
  const [took, setTook] = useKept<number[]>([], box, "took");
  const byId = new Map(allRows.map((r) => [r.id, r]));
  const taken = took.filter((id) => byId.has(id));
  const syn = synergyWith(synergy, taken);
  // With augments taken, each other one's boost gains its synergy with them, and "fit" ranks by that.
  // Combo potential (Nico 2026-11-21): a confirmed partner still to come is worth part of the pair while picks remain,
  // so Ethereal Weapon climbs before Mystic Punch is taken. A second sort; the default stays each augment's own power.
  const combos = comboPotential(synergy, taken, new Set(allRows.map((r) => r.id)), MAX_TAKEN);
  const rows = allRows
    .filter((r) => !taken.includes(r.id) && (!fits || fits.has(r.id)))
    .map((r) => ({
      ...r,
      fit: full && taken.length ? (r.lift ?? 0) + (syn.get(r.id)?.total ?? 0) : undefined,
      combo: !full || r.lift === undefined ? undefined : r.lift + (syn.get(r.id)?.total ?? 0) + (combos.get(r.id)?.points ?? 0) / 100,
    }));
  const take = (id: number) => {
    if (taken.includes(id) || taken.length >= MAX_TAKEN) return;
    setTook([...taken, id]);
    if (!taken.length) setSort({ key: "fit", desc: true });
    setPage(0);
  };
  /** Put `id` in slot `i`: replaces what's there; an augment already in another slot swaps places with it. */
  const place = (id: number, i: number) => {
    if (!byId.has(id)) return;
    const next = [...taken];
    const from = next.indexOf(id);
    if (i >= next.length) {
      if (from >= 0) next.splice(from, 1);
      next.push(id);
    } else if (from >= 0) {
      [next[from], next[i]] = [next[i], next[from]];
    } else next[i] = id;
    setTook(next.slice(0, MAX_TAKEN));
    if (!taken.length) setSort({ key: "fit", desc: true });
    setPage(0);
  };
  const dragFrom = (id: number) => (e: DragEvent) => {
    e.dataTransfer.setData(DRAG, String(id));
    e.dataTransfer.effectAllowed = "move";
  };
  const [over, setOver] = useState<number | null>(null);
  const untake = (id?: number) => {
    const next = id === undefined ? [] : taken.filter((x) => x !== id);
    setTook(next);
    if (!next.length && sort.key === "fit") setSort({ key: "deepScore", desc: true });
    setPage(0);
  };
  // The public view has no win-rate-point sorts; a kept one falls back to DeepScore, or to pick rate in the pick rate view.
  const fallback: SortKey = showScore ? "deepScore" : "pickRate";
  const sortKey: SortKey =
    (sort.key === "fit" && !taken.length) || (!full && (sort.key === "fit" || sort.key === "combo" || sort.key === "lift")) || (!showScore && sort.key === "deepScore")
      ? fallback
      : sort.key;
  const ranked = rows
    .filter((r) => rarity === "all" || r.rarity === rarity)
    .filter((r) => pick === "any" || (r.stages?.[pick] ?? 0) >= FAIR_SHARE)
    .filter((r) => flagOn === "any" || !allRows.some((x) => x.flag) || r.flag === flagOn)
    .sort((a, b) => {
      const x = a[sortKey];
      const y = b[sortKey];
      // Rows without the number stay last either way.
      if (x === undefined) return y === undefined ? 0 : 1;
      if (y === undefined) return -1;
      return (x - y) * (sort.desc ? -1 : 1);
    });
  const rankOf = new Map(ranked.map((r, i) => [r.id, i]));
  const q = fold(query);
  const shown = q
    ? ranked.filter((r) => fold(r.name).includes(q) || fold(names("augments", r.id, r.name)).includes(q))
    : ranked;
  const head = (key: SortKey, label: string) => (
    <span>
      <button
        type="button"
        className="cp-sort"
        aria-pressed={sortKey === key}
        onClick={() => {
          setSort(
            sort.key === key ? { key, desc: !sort.desc } : { key, desc: true },
          );
          setPage(0);
        }}
      >
        {breakable(t(label))}
        <span className="sort-mark" aria-hidden="true">
          {sortKey === key ? (sort.desc ? "↓" : "↑") : ""}
        </span>
      </button>
    </span>
  );
  // Estimated win rates, when there are any: an extra column with each augment's win rate boost below it.
  const est = rows.some((r) => r.winRate !== undefined || r.lift !== undefined) || (full && taken.length > 0);
  const cols = 1 + (showScore ? 1 : 0) + (est ? 1 : 0);
  const per = PAGE;
  const pages = Math.ceil(shown.length / per);
  const at = Math.min(page, Math.max(0, pages - 1));
  const hasPicks = rows.some((r) => r.stages);
  // Why an augment ranks where it does (visitor feedback 2026-11-06): what it does, then how much it moves this
  // champion's win rate, in plain words. The biggest boost on the champion says so.
  const augName = (id: number) => {
    const r = byId.get(id);
    return r ? names("augments", id, r.name) : String(id);
  };
  // Taken augments that move nothing: no known pair with any augment left in the list.
  const lonely = taken.filter((id) => ![...syn.values()].some((v) => v.parts.some((p) => p.with === id)));
  const why = (a: (typeof rows)[number]) => {
    // What it does with this champion's own abilities first (the old Kit interactions panel), then what it does.
    const parts = [...(kit?.[a.id] ?? []).map((k) => tk(k.text)), a.desc ? describe("augments", a.id, a.desc) : ""];
    // Synergy with the taken augments first: it's why the row moved.
    for (const p of syn.get(a.id)?.parts ?? []) {
      const n = Math.abs(p.points).toFixed(1);
      const line = !full
        ? p.points >= 0
          ? t("Pairs well with {name}.", { name: augName(p.with) })
          : t("Overlaps with {name}.", { name: augName(p.with) })
        : p.points >= 0
          ? t("Pairs well with {name}: +{n} pts.", { name: augName(p.with), n })
          : t("Overlaps with {name}: -{n} pts.", { name: augName(p.with), n });
      // The reason translates as a template with the augments' names in the page's language.
      const w = p.why ? synergyWhyTemplate(p.why, [[byId.get(a.id)?.name ?? "", a.id], [byId.get(p.with)?.name ?? "", p.with]]) : null;
      parts.push(w ? `${line} ${t(w.key, Object.fromEntries(w.ids.map((id, i) => [String(i + 1), augName(id)])))}` : line);
    }
    return parts.filter(Boolean).join(" ");
  };
  return (
    <>
      <div className={compact ? "cp-filters cp-filters-compact" : "cp-filters"} ref={box} {...KEPT}>
        {fits && (
          <p className="cp-filter-note cp-fit-note">
            <EstMark tip={t("Augments whose build tags fit this build: estimated.")} />
          </p>
        )}
        <input
          className="table-search"
          type="search"
          placeholder={tt("Find an augment")}
          aria-label={tt("Find an augment")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        <FoldIf on={compact} label={t("Filters")}>
        <div className="cp-took" role="group" aria-label={t("Your augments")}>
          <span>{t("Your augments")}</span>
          {Array.from({ length: MAX_TAKEN }, (_, i) => {
            const id = taken[i];
            return (
              <div
                key={i}
                className={`cp-slot${id === undefined ? " empty" : ""}${over === i ? " over" : ""}`}
                draggable={id !== undefined}
                onDragStart={id !== undefined ? dragFrom(id) : undefined}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG)) return;
                  e.preventDefault();
                  setOver(i);
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  const dropped = Number(e.dataTransfer.getData(DRAG));
                  if (dropped) place(dropped, i);
                }}
                title={id === undefined ? t("Drag an augment here, or press + on it.") : t("Drag another augment here to replace it.")}
              >
                {id === undefined ? (
                  <small>{t(SLOT_LABEL[i])}</small>
                ) : (
                  <>
                    <img className="cp-icon round" src={`/icons/augments/${id}.webp`} alt="" width={24} height={24} />
                    <Name kind="augments" id={id}>
                      {byId.get(id)?.name ?? ""}
                    </Name>
                    <button type="button" className="cp-slot-x" onClick={() => untake(id)} aria-label={t("Remove")} title={t("Remove")}>
                      ×
                    </button>
                  </>
                )}
              </div>
            );
          })}
          {taken.length > 0 && (
            <button type="button" className="cp-took-clear" onClick={() => untake()}>
              {t("Clear")}
            </button>
          )}
        </div>
        <div className="cp-seg" role="group" aria-label={t("Rarity")}>
          {RARITIES.filter(
            (r) => r === "all" || rows.some((x) => x.rarity === r),
          ).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={rarity === r}
              onClick={() => {
                setRarity(r);
                setPage(0);
              }}
            >
              {t(LABEL[r])}
            </button>
          ))}
        </div>
        {patch && <PooledTag patch={patch} />}
        {hasPicks && (
          <div className="cp-seg" role="group" aria-label={t("Augment pick")}>
            {PICKS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={pick === p}
                onClick={() => {
                  setPick(p);
                  setPage(0);
                }}
              >
                {p === "any" ? t("All picks") : t(PICK_LABEL[p])}
              </button>
            ))}
          </div>
        )}
        {allRows.some((r) => r.flag) && (
          <div className="cp-seg" role="group" aria-label={t("Bait and sleeper augments")}>
            {(["any", "sleeper", "bait"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={flagOn === f}
                title={
                  f === "sleeper"
                    ? t("Few players take these on this champion, but they win clearly more often with them.")
                    : f === "bait"
                      ? t("Many players take these on this champion, but they win clearly less often with them.")
                      : undefined
                }
                onClick={() => {
                  setFlagOn(f);
                  setPage(0);
                }}
              >
                {f === "any" ? t("Every augment") : f === "sleeper" ? t("Sleepers") : t("Baits")}
              </button>
            ))}
          </div>
        )}
        {full && est && Array.from(combos.values()).some((c) => c.points > 0) && (
          <div className="cp-seg" role="group" aria-label={t("Rank by")}>
            <button
              type="button"
              aria-pressed={sortKey !== "combo"}
              onClick={() => {
                setSort({ key: taken.length ? "fit" : "deepScore", desc: true });
                setPage(0);
              }}
            >
              {t("Own power")}
            </button>
            <button
              type="button"
              aria-pressed={sortKey === "combo"}
              onClick={() => {
                setSort({ key: "combo", desc: true });
                setPage(0);
              }}
            >
              {t("Combo potential")}
            </button>
          </div>
        )}
        {lonely.length > 0 && (
          <p className="cp-filter-note">
            {full
              ? t("No known synergy with {names} on this champion yet, so the rest rank by their boost alone.", {
                  names: lonely.map(augName).join(", "),
                })
              : t("No known synergy with {names} on this champion yet.", { names: lonely.map(augName).join(", ") })}
          </p>
        )}
        <p className="cp-filter-note">
          {!full
            ? taken.length
              ? t("Augments that pair with the ones you took are marked.")
              : t("Already have augments? Press + or drag them into your slots to see which of the rest pair with them.")
            : sortKey === "combo"
            ? t("Estimated: ranked by each augment's boost plus part of its best confirmed combo while picks remain.")
            : taken.length
            ? t("Estimated: ranked by each augment's boost plus its synergy with the ones you took.")
            : t("Already have augments? Press + or drag them into your slots, and the rest re-rank by synergy.")}
        </p>
        {pick !== "any" && (
          <p className="cp-filter-note">
            {t(
              "Estimated: augments often taken at this pick on this champion.",
            )}
          </p>
        )}
        </FoldIf>
      </div>
      <div className="cp-th cp-aug" data-cols={cols} ref={top}>
        <span>{t("Rank")}</span>
        <span>{t("Augment")}</span>
        {showScore && head("deepScore", "DeepScore")}
        {est &&
          (sortKey === "combo"
            ? head("combo", "With combos")
            : taken.length
            ? head("fit", "With your picks")
            : showWr
              ? head("winRate", "Est. win rate")
              : head("lift", "Boost"))}
        {head("pickRate", "Pick rate")}
      </div>
      <div className="cp-rows">
        {shown.slice(at * per, (at + 1) * per).map((a, j) => {
          const i = rankOf.get(a.id) ?? at * per + j;
          const pills = (
            <>
              <span className={`cp-pill ${a.rarity}`}>
                {t(LABEL[a.rarity])}
              </span>
              {/* Abilities it works with (kit interactions); the reason leads the row's line below. */}
              {(kit?.[a.id] ?? []).map((k) => (
                <span key={k.keys.join("")} className="cp-pill cp-kit-keys" title={tk(k.text)}>
                  {k.keys.map((key) => (
                    <b key={key} className="cp-key" data-k={key === "P" ? undefined : key}>
                      {key}
                    </b>
                  ))}
                  {!k.confirmed && <small className="cp-stale-tag">{t("Unverified")}</small>}
                </span>
              ))}
              {/* The game's own build tags for the augment (lib/build-tags.ts). */}
              {/* The augment picks (1st to 4th) where it usually shows up on this champion (estimated). */}
              {(() => {
                const at = (a.stages ?? []).flatMap((share, k) => (share >= PICK_TAG_SHARE ? [k + 1] : []));
                return at.length ? (
                  <span className="cp-pill cp-tag" title={t("Estimated: the augment picks (1st to 4th) where it usually shows up.")}>
                    {t("Pick {n}", { n: at.join(" · ") })}
                  </span>
                ) : null;
              })()}
              {a.flag && (
                // Bait / sleeper (lib/augment-flags.ts): the word for everyone, the lift numbers for the owner only.
                <span
                  className={`cp-pill cp-syn cp-flag ${a.flag === "bait" ? "down" : "up"}`}
                  title={
                    (a.flag === "bait"
                      ? t("Bait: many players take it on this champion, but they win clearly less often with it.")
                      : t("Sleeper: few players take it on this champion, but they win clearly more often with it.")) +
                    (perfLine(a.id) ? ` ${perfLine(a.id)}` : "")
                  }
                >
                  {a.flag === "bait" ? t("Bait") : t("Sleeper")}
                </span>
              )}
              {a.odds && (
                <span
                  className="cp-pill cp-tag"
                  title={t("Rough chance a game offers it at least once on this champion if you use every reroll ({plain} without rerolling).", {
                    plain: `${Math.round(a.odds[1] * 100)}%`,
                  })}
                >
                  {t("Offered in ~{pct} of games", { pct: `${Math.round(a.odds[0] * 100)}%` })}
                </span>
              )}
              {a.timing && (
                <span
                  className="cp-pill cp-tag"
                  title={
                    a.timing === "early"
                      ? t("Players who take it at an earlier augment pick win clearly more often with it.")
                      : t("Players who take it at a later augment pick win clearly more often with it.")
                  }
                >
                  {a.timing === "early" ? t("Best early") : t("Better later")}
                </span>
              )}
              {a.changesBuild && (
                // Not an <a>: the whole row already links to the augment, and a link inside a link breaks the page's
                // hydration. A click here picks the augment in the augment build picker and jumps there instead of opening it.
                <span
                  className="cp-pill cp-changes"
                  data-no-link
                  title={t("The best items with this augment differ from your usual build.")}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    window.dispatchEvent(new CustomEvent(PICK_EVENT, { detail: a.id }));
                    document.getElementById("augment-builds")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    history.replaceState(null, "", "#augment-builds");
                  }}
                >
                  {t("Changes your build")}
                </span>
              )}
              {(() => {
                const total = syn.get(a.id)?.total ?? 0;
                return Math.abs(total) >= 0.003 ? (
                  <span className={`cp-pill cp-syn ${tone(total) ?? ""}`} title={t("Estimated synergy with the augments you took.")}>
                    {full
                      ? t("Synergy {n}", { n: tt("{n} pts", { n: signedPts(total) }) })
                      : total > 0
                        ? t("Pairs with your picks")
                        : t("Overlaps your picks")}
                  </span>
                ) : null;
              })()}
              {(() => {
                const c = combos.get(a.id);
                return c && c.points > 0 ? (
                  <span
                    className="cp-pill cp-syn up"
                    title={
                      full
                        ? t("Estimated: a confirmed partner is still to come, worth part of the pair's points while picks remain.")
                        : t("Estimated: a confirmed partner is still in the pool while picks remain.")
                    }
                  >
                    {full
                      ? t("Combos with {name} {n}", { name: augName(c.with), n: tt("{n} pts", { n: signedPts(c.points / 100) }) })
                      : t("Combos with {name}", { name: augName(c.with) })}
                  </span>
                ) : null;
              })()}
              {(a.tags ?? []).map((tag) => (
                <span key={tag} className="cp-pill cp-tag">
                  {ts(tag)}
                </span>
              ))}
            </>
          );
          const cells = (
            <>
            {showScore && (
            <div className="cp-cell">
              {a.deepScore !== undefined ? (
                <>
                  <DeepScore
                    value={a.deepScore}
                    edge={a.deepEdge}
                    help={AUGMENT_DEEPSCORE_HELP}
                  />
                  {a.projected && <Mark kind="estimated" parts={PROJECTED_TIP} />}
                </>
              ) : a.projected ? (
                <>
                  <b>–</b>
                  <Mark kind="estimated" parts={UNSCORED_TIP} />
                </>
              ) : (
                <b>–</b>
              )}
              {(() => {
                // Champion fit (Nico, 2026-11-24): this champion's DeepScore minus the augment's DeepScore across
                // all champions, both 0-100, so augments that work on this champion in particular stand out.
                const all = everywhere?.[a.id];
                if (!full || a.deepScore === undefined || all === undefined) return null;
                const d = Math.round(a.deepScore - all);
                return (
                  <small
                    className={`cp-vs ${d >= VS_ALL_GAP ? "up" : d <= -VS_ALL_GAP ? "down" : ""}`}
                    title={t("How much better this augment is on this champion than on the average champion (DeepScore points).")}
                  >
                    {t("Fit {n}", { n: d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "0" })}
                  </small>
                );
              })()}
            </div>
            )}
            {est && (
              <div className="cp-cell">
                {sortKey === "combo" && a.combo !== undefined ? (
                  <b className={tone(a.combo)}>{tt("{n} pts", { n: signedPts(a.combo) })}</b>
                ) : taken.length && a.fit !== undefined ? (
                  <b className={tone(a.fit)}>{tt("{n} pts", { n: signedPts(a.fit) })}</b>
                ) : showWr && a.winRate !== undefined ? (
                  <>
                    <b className={tone(a.lift ?? 0)}>
                      {(a.winRate * 100).toFixed(1)}%
                    </b>
                    {/* Phones show just the points, so the column stays narrow. */}
                    <small className="cp-wide">
                      {t("{n} boost", {
                        n: tt("{n} pts", { n: signedPts(a.lift ?? 0) }),
                      })}
                    </small>
                    <small className="cp-narrow">
                      {tt("{n} pts", { n: signedPts(a.lift ?? 0) })}
                    </small>
                  </>
                ) : a.lift !== undefined ? (
                  // No win rate for this augment: just the boost, in points.
                  <b className={tone(a.lift ?? 0)}>{tt("{n} pts", { n: signedPts(a.lift ?? 0) })}</b>
                ) : (
                  <b>–</b>
                )}
              </div>
            )}
            <div className="cp-cell">
              <b>{(a.pickRate * 100).toFixed(1)}%</b>
              {!compact && <small className="cp-wide">{t("Pick rate")}</small>}
              {/* Owner only: lift over the champion's win rate from the large sample behind the bait / sleeper marks. */}
              {owner?.perf?.[String(a.id)] && (
                <small className={`cp-wide ${tone(owner.perf[String(a.id)][0]) ?? ""}`} title={perfLine(a.id)}>
                  {t("Lift {n}", { n: tt("{n} pts", { n: signedPts(owner.perf[String(a.id)][0]) }) })}
                </small>
              )}
            </div>
            </>
          );
          // Compact rows: the synergy pill as a coloured mark by the name; its words on hover and in the details.
          const synTotal = syn.get(a.id)?.total ?? 0;
          const combo = combos.get(a.id);
          const pairLabel =
            Math.abs(synTotal) >= 0.003
              ? synTotal > 0
                ? t("Pairs with your picks")
                : t("Overlaps your picks")
              : combo && combo.points > 0
                ? t("Combos with {name}", { name: augName(combo.with) })
                : "";
          const pairMark = pairLabel ? (
            <span
              className={`cp-pair-mark ${Math.abs(synTotal) >= 0.003 ? (tone(synTotal) ?? "") : "up"}`}
              role="img"
              aria-label={pairLabel}
              title={pairLabel}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M6.5 9.5l3-3M7 4.6l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7L10.7 8.3M9 11.4l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7L5.3 7.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </span>
          ) : null;
          const body = (
            <>
              {taken.length < MAX_TAKEN && (
                // Select an augment you already have: a round "+" by its icon. Not an <a>: the whole row links to the
                // augment, so this handles its own click (data-no-link), like "Changes your build".
                <span
                  className="cp-pick"
                  role="button"
                  tabIndex={0}
                  data-no-link
                  aria-label={
                    full
                      ? t("Select {name}: the rest re-rank by synergy with it.", { name: augName(a.id) })
                      : t("Select {name} as one of your augments.", { name: augName(a.id) })
                  }
                  title={full ? t("Select: the rest re-rank by synergy with it.") : t("Select as one of your augments.")}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    take(a.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    e.stopPropagation();
                    take(a.id);
                  }}
                >
                  +
                </span>
              )}
              <img
                className="cp-icon round"
                src={`/icons/augments/${a.id}.webp`}
                alt=""
                width={36}
                height={36}
                loading="lazy"
              />
              <span className="cp-text">
                <span className="cp-name">
                  {/* Wraps between words only ("Homeguar-d" at 373px, round 3 sweep). */}
                  <NameWords kind="augments" id={a.id}>
                    {a.name}
                  </NameWords>
                </span>
                {ctx?.[a.id] && <AugmentChips c={ctx[a.id]} />}
                {destiny && a.id === destiny.augment && (() => {
                  const tip = `${td("Best item")}: ${names("items", destiny.item.id, destiny.item.name)}`;
                  // Not a <button>: the row is a link (the "+" and "Details" handle their own clicks the same way).
                  return (
                  <span
                    className="tip-btn cp-wod-item"
                    role="img"
                    tabIndex={0}
                    data-no-link
                    data-tip={tip}
                    title={tip}
                    aria-label={tip}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  >
                    <img src={destiny.item.icon} alt="" width={20} height={20} loading="lazy" />
                  </span>
                  );
                })()}
                {compact ? (
                  // the marks stay together when a long name pushes them onto a line of their own
                  <span className="cp-aug-marks">
                    {pairMark}
                    <span
                      className="cp-more-btn"
                      role="button"
                      tabIndex={0}
                      data-no-link
                      aria-expanded={opened === a.id}
                      aria-controls={`aug-more-${a.id}`}
                      aria-label={t("Details")}
                      title={t("Details")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setOpened(opened === a.id ? null : a.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        e.stopPropagation();
                        setOpened(opened === a.id ? null : a.id);
                      }}
                    >
                      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M8 7.2v4M8 4.6v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      </svg>
                    </span>
                  </span>
                ) : (
                  pills
                )}
              </span>
            </>
          );
          const reason = why(a);
          return (
            <div
              key={a.id}
              className={`cp-row cp-aug${compact ? " cp-aug-compact" : ""}${opened === a.id ? " open" : ""}`}
              data-cols={cols}
              draggable
              onDragStart={dragFrom(a.id)}
            >
              <span className="cp-rk">#{i + 1}</span>
              {a.href ? (
                <RowLink className="cp-what" href={a.href}>
                  {body}
                </RowLink>
              ) : (
                <div className="cp-what">{body}</div>
              )}
              {cells}
              {compact ? (
                <div className="cp-aug-more" id={`aug-more-${a.id}`}>
                  <span className="cp-aug-pills">{pills}</span>
                  {reason && <p className="cp-why">{reason}</p>}
                </div>
              ) : (
                reason && <p className="cp-why">{reason}</p>
              )}
            </div>
          );
        })}
      </div>
      {pages > 1 && (
        <nav className="cp-pages" aria-label={t("Augment pages")}>
          <button
            type="button"
            disabled={at === 0}
            onClick={() => turn(at - 1)}
            aria-label={t("Previous page")}
          >
            ‹
          </button>
          {pageList(at, pages).map((p, k) =>
            p === null ? (
              <span key={`gap${k}`} aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-current={p === at ? "page" : undefined}
                onClick={() => turn(p)}
              >
                {p + 1}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={at === pages - 1}
            onClick={() => turn(at + 1)}
            aria-label={t("Next page")}
          >
            ›
          </button>
        </nav>
      )}
      {shown.length === 0 && (
        <p className="cp-empty-line cp-filter-note">
          {q && ranked.length > 0
            ? t("No ranked augment on this champion matches that name.")
            : t("No augments match these filters.")}
        </p>
      )}
    </>
  );
}

/** Lower case without accents, so "Kleptomancy" matches "klepto" and "Éclair" matches "eclair". */
function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Page numbers to show: the first, the last and the current one with its neighbours, with gaps (null) between. */
function pageList(at: number, pages: number): (number | null)[] {
  const keep = [...new Set([0, at - 1, at, at + 1, pages - 1])]
    .filter((p) => p >= 0 && p < pages)
    .sort((a, b) => a - b);
  return keep.flatMap((p, k) =>
    k > 0 && p - keep[k - 1] > 1 ? [null, p] : [p],
  );
}

/** The filters in a closed fold on the card's compact box; as they were elsewhere. */
function FoldIf({ on, label, children }: { on: boolean; label: string; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <details className="cp-filter-fold">
      <summary>{label}</summary>
      {children}
    </details>
  );
}
