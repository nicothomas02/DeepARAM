"use client";

import RowLink from "./RowLink";
import { textMatches } from "@/lib/fold";
import { championForQuery } from "@/lib/champion-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { compareRows } from "@/lib/table-sort";
import { KEPT, useKept } from "@/lib/kept";
import championNames from "@/data/champion-names.json";
import { setParams } from "@/lib/url-state";
import championIds from "@/data/champion-ids.json";
import { hintFor } from "@/lib/glossary";
import { T, useNames, useT } from "./I18n";
import BuildBadges from "./BuildBadges";
import { Mark, type TipPart } from "./TipButton";
import { ARCH_LABEL, STYLE_ICON } from "@/lib/build-labels";
import { EmptyState } from "@/components/EmptyState";
import DeepScore from "./DeepScore";
import WinRate, { NextPatch, Sampled } from "./WinRate";
import { useAdvanced } from "./Advanced";
import ArchetypeTags from "./ArchetypeTags";
import { openRankings, RANKINGS_ID } from "./HowRankings";
import type { TagInfo } from "@/lib/tag-info";
import RoleIcon from "./RoleIcon";

export type Column = {
  key: string;
  label: string;
  format?: "pct" | "pts" | "spread" | "num" | "num2" | "int" | "sec" | "text" | "champion" | "champion-icon" | "augment" | "item" | "items" | "ability" | "tier" | "deepscore" | "tags" | "mates" | "role";
  sortable?: boolean;
  /** For "augment" columns: the row key holding the augment id, for its icon; for "item" and "ability" columns, the
   *  icon's address. "items" columns hold several items: names, icons (iconKey) and pages (hrefKey), each joined by "|". */
  iconKey?: string;
  /** The row key holding a page to open from this cell (an augment's own page, a build's replay; for "champion"
   *  columns, a page other than the champion's own, such as your own games on it in My Stats). */
  hrefKey?: string;
  /** Sort by this row key instead (a tier letter sorts by its score). */
  sortKey?: string;
  /** Explains the column; shown on hover and to screen readers. */
  hint?: string;
  /** Row key that, when set, marks this number amber: few games behind it (the Tier List's pick rate). */
  fewKey?: string;
  /** For "pct" win-rate and "pts" win-rate-boost columns: the row key holding the estimated games behind it, for
   *  its 95% range and a low-sample tag (components/WinRate.tsx). */
  gamesKey?: string;
  /** For "pct" expected next-patch columns: the row keys holding the low and high end of its 80% range. */
  rangeKeys?: [string, string];
  /** For "champion" columns: the row key holding a patch-day mark ("buff" or "nerf"), shown after the name. */
  markKey?: string;
  /** For "champion" columns: the row key holding a build style (the Tier List's build rows, "ap"): its name shows after
   *  the champion's, and the link opens the champion page on that build's tab (?build=). */
  buildKey?: string;
  /** For "champion" columns: the row key holding the build style every row names after the champion ("tank"); a split
   *  build row's is its build. Without it, only build rows name a style. */
  styleKey?: string;
  /** For "champion" columns: the row key holding "AP" or "AD" when the style doesn't already say it (tank Mordekaiser). */
  damageKey?: string;
  /** For "item" columns: the row key holding the reason for a Projected mark after the name (its text on hover), for a
   *  row only the simulator's model backs. */
  estKey?: string;
  /** For "champion" columns: the row key holding its build badges, comma-separated ("tech", "low"; lib/build-badges.ts). */
  badgeKey?: string;
  /** For "champion" columns: the row key holding a score trend ("up" or "down"), shown as an arrow after the name, and
   *  the row key holding its hover text. Its own outlined look, so it never reads as a win-rate change. */
  trendKey?: string;
  trendTipKey?: string;
  /** For "champion" columns: the row key holding how a Simulator build was found, shown as a marker icon after the name:
   *  "projected" (the Simulator's own best build) or "simulated" (players' own build, simulated). */
  simKey?: string;
  /** For "tags" columns: the colour and meaning of each tag (the cell holds them comma-separated). */
  tags?: TagInfo;
  /** Phones (globals.css): "hide" drops the column below 640px, "wide" only below 360px, so the main numbers fit
   *  without sideways scrolling. A table with any of these gets a sort menu there instead. */
  phone?: "hide" | "wide";
};

export type Row = Record<string, string | number | null>;

const NAMES = championNames as Record<string, string>;
/** Columns of names, icons and labels: they don't break ties between rows (lib/table-sort.ts). */
const NAME_FORMATS: string[] = ["text", "champion", "champion-icon", "augment", "item", "items", "ability", "tags", "mates", "role"];

// Search matches champion ids ("MonkeyKing"), display names ("Wukong") and names in the page's language alike.
function searchText(v: Row[string], local: (id: string, en: string) => string) {
  const raw = String(v ?? "");
  const names = raw.split(" ").map((w) => {
    const en = NAMES[w] ?? w.replace(/([a-z])([A-Z])/g, "$1 $2");
    return `${en} ${local(w, en)}`;
  });
  return `${raw} ${names.join(" ")}`.toLowerCase();
}

const PAGE = 50;
// Tables longer than this keep their column names in view while the page scrolls (useStickyHead).
const STICKY_ROWS = 12;

// A rate rounded for display; -0.0 shows as 0.0.
const tenths = (n: number) => (Math.round(n * 1000) / 10 || 0).toFixed(1);

function show(v: Row[string], format: Column["format"], pts: (n: string) => string) {
  // undefined: a column the row doesn't carry (an older cached copy of a table's data).
  if (v == null || v === "") return "–";
  const n = Number(v);
  switch (format) {
    case "pct":
      return `${tenths(n)}%`;
    case "pts":
      // Percentage points; the cell's ▲ or ▼ (cellClass) carries the sign.
      return pts(tenths(Math.abs(n)));
    case "spread":
      // A spread in percentage points: always positive, so no arrow or colour.
      return pts(tenths(n));
    case "num":
      return n.toFixed(1);
    case "num2":
      // Two decimals, for elasticities and correlations; −0.00 shows as 0.00.
      return (Math.round(n * 100) / 100 || 0).toFixed(2);
    case "int":
      // A fixed locale: the browser's own would differ from the server render and break hydration.
      return Math.round(n).toLocaleString("en-US");
    case "sec":
      return `${Math.round(n)}s`;
    default:
      return String(v);
  }
}

// A tier letter. When the row carries the previous patch's tier (<key>_was) and it differs, the chip
// slides in from the old letter, up or down (globals.css: on a new patch's first visit).
const ORDER = ["S", "A", "B", "C", "D"];
/** Hover on a patch-day mark (components/ChampionTiers.tsx patchDay). */
export const PATCH_MARK_WHY = "Changed in the new patch. Its numbers here are still from the last patch.";
/** Hover on a Tier List build row's label (lib/tiers.ts SPLIT_GAP). */
export const FEW_GAMES_WHY = "Fewer than 10,000 games behind this row, so its win rate could be off by about 1 point.";
export const MAIN_STYLE_WHY =
  "The style of this champion's recommended build, with AP or AD when the style doesn't say which damage it mostly deals.";
export const BUILD_ROW_WHY = "This champion's builds win so differently that each gets its own row. Estimated from the items each build's players finish.";

/** Hover on a borderline tier (lib/tiers.ts tierEdges). */
export const TIER_EDGE_WHY =
  "Borderline: close to the {tier} line. Champions this close to a line kept their tier only a little over half the time next patch.";

function TierChip({ tier, was, edge }: { tier: string; was: Row[string] | undefined; edge?: Row[string] }) {
  const t = useT("tables");
  const old = typeof was === "string" && was !== tier && ORDER.includes(was) ? was : null;
  const near = typeof edge === "string" && ORDER.includes(edge) ? edge : null;
  const tip = [old ? t("{tier} last patch", { tier: old }) : "", near ? t(TIER_EDGE_WHY, { tier: near }) : ""].filter(Boolean).join(" ");
  return (
    <span
      key={`${old}-${tier}`}
      className={`chip tier-${tier.toLowerCase()}${near ? " tier-edge" : ""}`}
      data-was={old ?? undefined}
      data-dir={old ? (ORDER.indexOf(tier) < ORDER.indexOf(old) ? "up" : "down") : undefined}
      data-edge={near ? (ORDER.indexOf(near) < ORDER.indexOf(tier) ? "up" : "down") : undefined}
      title={tip || undefined}
      aria-description={near ? t(TIER_EDGE_WHY, { tier: near }) : undefined}
    >
      {tier}
    </span>
  );
}

// Numbers get a colour where it means something: win rates above or below an even 50%, and changes up or down.
function cellClass(c: Column, v: Row[string]) {
  if (!c.format || ["text", "champion", "champion-icon", "augment", "item", "items", "ability", "tier", "tags", "mates", "role"].includes(c.format)) return "";
  const n = Number(v);
  if (v === null || v === "" || Number.isNaN(n)) return "num";
  if (c.format === "pct" && /win/.test(c.key)) return n >= 0.52 ? "num wr-high" : n <= 0.48 ? "num wr-low" : "num";
  // A change that rounds to zero gets no arrow or colour.
  const shown = c.format === "pts" ? Math.round(n * 1000) : n;
  if (c.format === "pts" || /change|delta/.test(c.key)) return shown > 0 ? "num delta-up" : shown < 0 ? "num delta-down" : "num";
  return "num";
}

// Long tables keep their header row in view: it slides down under the site header while the table
// scrolls past (a transform, since the sideways-scrolling wrapper stops position: sticky working).
function useStickyHead(on: boolean) {
  const ref = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const table = ref.current;
    const wrap = table?.parentElement;
    if (!on || !table || !wrap) return;
    // A table that fits its width (most on phones) lets the browser stick the header itself, which moves with the
    // scroll exactly; one that scrolls sideways needs the transform, which follows a frame behind.
    const canClip = typeof CSS !== "undefined" && CSS.supports("overflow", "clip");
    let raf = 0;
    const headerBottom = () => Math.max(0, document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
    const update = () => {
      raf = 0;
      const head = table.tHead;
      if (!head) return;
      const top = headerBottom();
      const box = table.getBoundingClientRect();
      if (wrap.hasAttribute("data-sticky")) {
        // The site header is shorter once the page scrolls on some screens.
        const px = `${top}px`;
        if (wrap.style.getPropertyValue("--sticky-top") !== px) wrap.style.setProperty("--sticky-top", px);
        table.toggleAttribute("data-stuck", box.top < top && box.bottom > top + head.offsetHeight);
        return;
      }
      const off = Math.round(Math.min(Math.max(0, top - box.top), box.height - head.offsetHeight * 2));
      table.style.setProperty("--head-off", `${Math.max(0, off)}px`);
      table.toggleAttribute("data-stuck", off > 0);
    };
    const fit = () => {
      wrap.toggleAttribute("data-sticky", false);
      const sticky = canClip && wrap.scrollWidth <= wrap.clientWidth + 1;
      wrap.toggleAttribute("data-sticky", sticky);
      if (sticky) table.style.removeProperty("--head-off");
      update();
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    fit();
    const seen = new ResizeObserver(() => fit());
    seen.observe(table);
    seen.observe(wrap);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", fit);
      table.style.removeProperty("--head-off");
      table.removeAttribute("data-stuck");
      wrap.removeAttribute("data-sticky");
      wrap.style.removeProperty("--sticky-top");
    };
  }, [on]);
  return ref;
}

// On phones a one-word label in two parts (DeepScore) may break between them, so its column needs no more room than its cells.
function breakable(label: string) {
  const parts = label.replace(/([a-z])([A-Z])/g, "$1\n$2").split("\n");
  return parts.length < 2 ? label : <span className="th-split">{parts.flatMap((p, i) => (i ? [<wbr key={i} />, p] : [p]))}</span>;
}

// Champion and augment icons come from the League client (web/scripts/fetch_icons.py).
// An ability as "Q · Orb of Deception": phones keep the icon and the key, the name only shows on wider screens.
function Ability({ src, text }: { src: string; text: string }) {
  const [slot, ...rest] = text.split(" · ");
  return (
    <span className="champ ability-cell" title={text}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img key={src} src={src} alt="" width={24} height={24} loading="lazy" />}
      <span className="nm">
        {slot}
        {rest.length > 0 && <span className="ability-name"> · {rest.join(" · ")}</span>}
      </span>
    </span>
  );
}

function Named({ src, name }: { src: string; name: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="champ">
      {!broken && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={24} height={24} loading="lazy" onError={() => setBroken(true)} />
      )}
      <span className="nm" title={name}>
        {name}
      </span>
    </span>
  );
}

// Several items in one cell (a starting set, a full build): icons only, each opening its item page; a single item
// keeps its name beside the icon.
function ItemSet({ names, icons, hrefs }: { names: string; icons: string; hrefs: string }) {
  const n = names.split("|");
  const src = icons.split("|");
  const href = hrefs.split("|");
  if (n.length === 1)
    return href[0] ? (
      <RowLink className="cell-link" href={href[0]}>
        <Named src={src[0]} name={n[0]} />
      </RowLink>
    ) : (
      <Named src={src[0]} name={n[0]} />
    );
  return (
    <span className="item-set">
      {n.map((name, i) => {
        // eslint-disable-next-line @next/next/no-img-element
        const img = <img src={src[i]} alt={name} title={name} width={24} height={24} loading="lazy" />;
        return href[i] ? (
          <RowLink key={i} className="cell-link" href={href[i]}>
            {img}
          </RowLink>
        ) : (
          <span key={i}>{img}</span>
        );
      })}
    </span>
  );
}

// The Simulator leaderboards' peak builds (Nico 2026-12-06): the Simulator's own best build, or its players' own build
// when that is already the best it found.
const SIM_MARK: Record<string, TipPart[]> = {
  projected: [{ t: "Projected" }, { t: "The Simulator's best build for this stat, not tested in real games yet." }],
  simulated: [{ t: "Simulated" }, { t: "Its players' most-used build is already the best the Simulator found." }],
};

// A champion's name opens its page (on one build's tab for a build row).
// What follows a champion's name, on one wrapping line: its build style (with AP or AD when the style doesn't say it),
// then its build badges and patch-day mark. Each mark is one chip, so Less played no longer pushes the style onto a line
// of its own on phones (Nico 2026-12-04).
function NameMarks({ row: r, col: c }: { row: Row; col: Column }) {
  const t = useT("tables");
  const style = (c.styleKey && r[c.styleKey]) || (c.buildKey && r[c.buildKey]) || null;
  const split = !!(c.buildKey && r[c.buildKey]);
  const dmg = c.damageKey && r[c.damageKey] ? String(r[c.damageKey]) : null;
  const badges = c.badgeKey && r[c.badgeKey] ? String(r[c.badgeKey]) : null;
  const mark = c.markKey && (r[c.markKey] === "buff" || r[c.markKey] === "nerf") ? String(r[c.markKey]) : null;
  const sim = c.simKey && (r[c.simKey] === "projected" || r[c.simKey] === "simulated") ? String(r[c.simKey]) : null;
  const trend = c.trendKey && (r[c.trendKey] === "up" || r[c.trendKey] === "down") ? String(r[c.trendKey]) : null;
  const trendTip = trend && c.trendTipKey && r[c.trendTipKey] ? String(r[c.trendTipKey]) : undefined;
  if (!style && !dmg && !badges && !mark && !sim && !trend) return null;
  return (
    <span className="name-marks">
      {(style || dmg) && (
        <small className="build-mark" title={t(split ? BUILD_ROW_WHY : MAIN_STYLE_WHY)}>
          {style && STYLE_ICON[String(style)] && (
            // eslint-disable-next-line @next/next/no-img-element -- a small local icon
            <img className="mark-style" src={STYLE_ICON[String(style)]} alt="" width={12} height={12} />
          )}
          {dmg && <T ns="champions">{dmg}</T>}
          {dmg && style && " "}
          {style && <T ns="champions">{ARCH_LABEL[String(style)] ?? String(style)}</T>}
        </small>
      )}
      {badges && <BuildBadges badges={badges} />}
      {mark && (
        <small className={`patch-mark patch-mark-${mark}`} title={t(PATCH_MARK_WHY)}>
          {t(mark === "buff" ? "Buffed" : "Nerfed")}
        </small>
      )}
      {sim && <Mark kind={sim === "projected" ? "estimated" : "sim"} parts={SIM_MARK[sim]} />}
      {trend && (
        <small className={`score-trend score-trend-${trend}`} title={trendTip} aria-label={trendTip} role="img">
          {trend === "up" ? "↗" : "↘"}
        </small>
      )}
    </span>
  );
}

function Champion({ id, build, href }: { id: string; build?: string; href?: string }) {
  const name = useNames()("champions", id, NAMES[id] ?? id.replace(/([a-z])([A-Z])/g, "$1 $2"));
  const named = <Named key={id} src={`/icons/champions/${id}.webp`} name={name} />;
  return href ? (
    <RowLink className="cell-link" href={href} scroll={false}>
      {named}
    </RowLink>
  ) : id in championIds ? (
    <RowLink className="cell-link" href={build ? `/champions/${id}?build=${build}#build` : `/champions/${id}`}>
      {named}
    </RowLink>
  ) : (
    named
  );
}

// A champion's best teammates (the Duos tab's default view): each "id:boost" in the cell, joined by "|", shown as the
// teammate's icon and name (icon only on phones) with its win rate boost; each opens the teammate's page.
function Mates({ cell, pts }: { cell: string; pts: (n: string) => string }) {
  const names = useNames();
  return (
    <span className="mates">
      {cell
        .split("|")
        .filter(Boolean)
        .map((m) => {
          const [id, d] = m.split(":");
          const name = names("champions", id, NAMES[id] ?? id.replace(/([a-z])([A-Z])/g, "$1 $2"));
          const boost = show(Number(d), "pts", pts);
          const body = (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/icons/champions/${id}.webp`} alt="" width={24} height={24} loading="lazy" />
              <span className="nm">{name}</span>
              <span className={Number(d) >= 0 ? "mate-boost delta-up" : "mate-boost delta-down"}>
                <span className="mate-full">{boost}</span>
                <span className="mate-short">{tenths(Math.abs(Number(d)))}</span>
              </span>
            </>
          );
          return id in championIds ? (
            <RowLink key={id} className="cell-link mate" href={`/champions/${id}`} title={`${name}: ${boost}`}>
              {body}
            </RowLink>
          ) : (
            <span key={id} className="mate" title={`${name}: ${boost}`}>
              {body}
            </span>
          );
        })}
    </span>
  );
}

// Just the champion's icon, named for screen readers and on hover; it opens their page too.
function ChampionIcon({ id }: { id: string }) {
  const name = useNames()("champions", id, NAMES[id] ?? id.replace(/([a-z])([A-Z])/g, "$1 $2"));
  // eslint-disable-next-line @next/next/no-img-element
  const icon = <img key={id} className="champ-icon" src={`/icons/champions/${id}.webp`} alt={name} title={name} width={28} height={28} loading="lazy" />;
  return id in championIds ? (
    <RowLink className="cell-link" href={`/champions/${id}`}>
      {icon}
    </RowLink>
  ) : (
    icon
  );
}

// Sortable, searchable table. Rows are shown a page at a time.
export default function DataTable({
  columns: standardColumns,
  advancedColumns,
  rows,
  initialSort,
  searchKey,
  searchLabel = "Search",
  urlTab,
  urlParam = "tab",
  pageSize = PAGE,
  query: sharedQuery,
  onClearQuery,
  onShown,
  missing,
}: {
  /** Rows shown before "Show more"; a large number shows every row (the Tier List, Nico 2026-12-05: "default tier list to
   *  loading everything"). */
  pageSize?: number;
  columns: Column[];
  /** Columns for the tier list's Advanced view; the standard columns are used when absent. */
  advancedColumns?: Column[];
  rows: Row[];
  initialSort: { key: string; desc: boolean };
  searchKey?: string;
  searchLabel?: string;
  // Fill the search and sort from ?q= and ?sort= when the page's ?tab= names this table's tab
  // ("" = the default tab), and keep them there as they change so the address can be shared.
  urlTab?: string;
  /** The address's key that names the open tab, when the table sits in tabs that keep their own (?stat=). */
  urlParam?: string;
  /** A search typed in a box the page owns, shared by several tables (Anti-heal & anti-shield): the table filters by
   *  it (on searchKey) and shows no box of its own. onClearQuery empties that box from the "Clear search" button. */
  query?: string;
  onClearQuery?: () => void;
  /** Told how many rows match the search (all of them with none), for a count the page shows beside the table. */
  onShown?: (n: number) => void;
  /** Why a champion the search names in full isn't on this list, under "{champion} isn't on this list." (the Augment
   *  items tab's By champion view: only the champions who take the augment the most are simulated). */
  missing?: (champion: string) => ReactNode;
}) {
  // Every stat in one table: the advanced columns, when given, are the table's columns (Nico 2026-10-20).
  // On phones the extra ones drop out so the main numbers fit, unless Settings > Page detail is "Detailed".
  // Since 2026-11-20 (Nico: niche stats folded until opened) the extra columns are hidden on every screen until
  // the table's "More columns" button or Settings > Page detail = "Detailed" opens them.
  const detailedSetting = useAdvanced();
  const [more, setMore] = useState(false);
  const detailed = detailedSetting || more;
  const extraCount = advancedColumns ? advancedColumns.filter((c) => !standardColumns.some((s) => s.key === c.key)).length : 0;
  const columns = useMemo(() => {
    if (!advancedColumns) return standardColumns;
    if (!detailed) {
      const keys = new Set(standardColumns.map((c) => c.key));
      return advancedColumns.filter((c) => keys.has(c.key)).map((c) => ({ ...c, phone: standardColumns.find((s) => s.key === c.key)?.phone ?? c.phone }));
    }
    // A column in the standard set keeps its phone setting from there.
    const standard = new Map(standardColumns.map((c) => [c.key, c]));
    return advancedColumns.map((c) => {
      const std = standard.get(c.key);
      if (std) return { ...c, phone: std.phone ?? c.phone };
      return detailed ? c : { ...c, phone: c.phone ?? ("hide" as const) };
    });
  }, [advancedColumns, standardColumns, detailed]);
  // The first champion or augment column stays pinned on phones while the table scrolls sideways.
  const pin = columns.find((c) => c.format === "champion" || c.format === "augment" || c.format === "item")?.key;
  // Column labels, hints and the table's own wording live in the "tables" namespace.
  const t = useT("tables");
  const pts = (n: string) => t("{n} pts", { n });
  const names = useNames();
  const hint = (c: Column) => {
    const h = hintFor(c.label, c.hint);
    return h && t(h);
  };
  const [sort, setSort] = useState(initialSort);
  const [ownQuery, setQuery] = useState("");
  const query = sharedQuery ?? ownQuery;
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useKept(pageSize, box);
  // The column hints link to the "How rankings work" panel when the page has one (HowRankings.tsx).
  const [hasRankings, setHasRankings] = useState(false);
  useEffect(() => setHasRankings(!!document.getElementById(RANKINGS_ID)), []);

  // Read once on load; the columns' keys say which ?sort= values are real.
  const allColumns = useRef([...standardColumns, ...(advancedColumns ?? [])]);
  useEffect(() => {
    if (urlTab === undefined) return;
    const p = new URLSearchParams(location.search);
    // Duos sit inside the Champions tab (?cview=duos), which is also the page's first tab. Its other sub-views (Full
    // teams, Anti-heal & anti-shield) keep their own ?q=, so the single-champion table doesn't take theirs.
    const cview = p.get("cview")?.toLowerCase();
    const first = !p.get("tab") || p.get("tab") === "champions";
    const tab =
      urlParam !== "tab"
        ? (p.get(urlParam) ?? "")
        : cview === "duos"
          ? "duos"
          : first
            ? cview === "team" || cview === "teams"
              ? `cview:${cview}`
              : ""
            : (p.get("tab") ?? "");
    if (tab !== urlTab) return;
    const q = p.get("q");
    if (q) setQuery(q);
    const s = p.get("sort")?.match(/^(\w+)\.(asc|desc)$/);
    if (s && allColumns.current.some((c) => c.sortable !== false && (c.sortKey ?? c.key) === s[1])) setSort({ key: s[1], desc: s[2] === "desc" });
  }, [urlTab, urlParam]);
  const share = (values: Record<string, string | null>) => urlTab !== undefined && setParams(values);

  // Names and other text open A to Z; numbers open biggest first.
  const byName = useCallback(
    (key: string) => {
      const col = columns.find((c) => !c.sortKey && c.key === key);
      return key === searchKey || (!!col && ["text", "champion", "augment", "item", "ability"].includes(col.format ?? ""));
    },
    [columns, searchKey],
  );
  // The champion a search names in full, nicknames included ("mf"), in a table searched by champion: its rows match
  // too, and when there are none the empty list says the champion isn't on it rather than "Check the spelling".
  const champSearch = !!searchKey && columns.some((c) => c.key === searchKey && c.format === "champion");
  const named = useMemo(
    () => (champSearch && query.trim() ? championForQuery(query.trim(), (id, en) => names("champions", id, en)) : null),
    [champSearch, query, names],
  );
  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const local = (id: string, en: string) => names("champions", id, en);
    const filtered =
      q && searchKey
        ? rows.filter(
            (r) =>
              (named !== null && String(r[searchKey] ?? "").split(" ").includes(named)) ||
              textMatches(`${searchText(r[searchKey], local)} ${r.id === undefined ? "" : names("augments", String(r.id), "")}`.toLowerCase(), q),
          )
        : rows;
    // Ties on the chosen column fall to the shown number columns, left to right (lib/table-sort.ts).
    const ties = columns.filter((c) => c.sortable !== false && (c.sortKey || !NAME_FORMATS.includes(c.format ?? "text"))).map((c) => c.sortKey ?? c.key);
    const natural = sort.desc !== byName(sort.key);
    return [...filtered].sort((a, b) => compareRows(a, b, sort.key, sort.desc, ties, natural));
  }, [rows, sort, query, searchKey, names, columns, byName, named]);

  useEffect(() => onShown?.(sorted.length), [sorted.length, onShown]);

  // A stable key per row: its id, else its name column, with a counter for repeats (two duo rows can share a name).
  const rowKeys = useMemo(() => {
    const seen = new Map<string, number>();
    const keys = new Map<Row, string>();
    const keyCol = searchKey ?? columns[0]?.key;
    for (const r of rows) {
      const base = String(r.id ?? (keyCol ? r[keyCol] : "") ?? "");
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      keys.set(r, n ? `${base}#${n}` : base);
    }
    return keys;
  }, [rows, searchKey, columns]);

  const toggle = (key: string) => {
    const next = sort.key === key ? { key, desc: !sort.desc } : { key, desc: !byName(key) };
    setSort(next);
    share({ sort: `${next.key}.${next.desc ? "desc" : "asc"}` });
  };

  const tableRef = useStickyHead(Math.min(sorted.length, shown) > STICKY_ROWS);
  // On phones a DeepScore in the last column needs room for its tier letter, which the table's edge cut off.
  const lastOnPhone = columns.filter((c) => c.phone !== "hide").at(-1);
  // Below 360px the "wide" columns go too, so another one can be last there.
  const lastOnNarrow = columns.filter((c) => !c.phone).at(-1);
  const cls = (c: Column, base: string) =>
    [base, c.key === pin && "pin", c === lastOnPhone && c.format === "deepscore" && "ph-last", c === lastOnNarrow && c.format === "deepscore" && "ph-last-narrow", c.phone && `ph-${c.phone}`, c.format === "augment" && "aug-col"].filter(Boolean).join(" ");

  // Phones: a table that trims columns (Column.phone) fits the screen, and a tap anywhere on a row opens the
  // row's page when the row has just one. Column headers sort, both ways, on every screen.
  const fit = columns.some((c) => c.phone);
  const rowLink = fit && columns.filter((c) => c.format === "champion" || c.format === "augment" || c.format === "item").length === 1;
  const openRow = (e: React.MouseEvent<HTMLTableSectionElement>) => {
    const target = e.target as Element;
    if (!rowLink || target.closest("a, button") || !matchMedia("(max-width: 640px)").matches) return;
    target.closest("tr")?.querySelector<HTMLAnchorElement>("td.pin a")?.click();
  };
  // A new shared search starts again from the first page (not on load, where a kept "Show more" comes back).
  const lastShared = useRef(sharedQuery);
  useEffect(() => {
    if (sharedQuery === lastShared.current) return;
    lastShared.current = sharedQuery;
    setShown(pageSize);
  }, [sharedQuery, pageSize, setShown]);
  const search = searchKey && sharedQuery === undefined && (
    <input
      className="table-search"
      type="search"
      placeholder={t(searchLabel)}
      aria-label={t(searchLabel)}
      value={query}
      onChange={(e) => {
        setQuery(e.target.value);
        setShown(pageSize);
        share({ q: e.target.value.trim() || null });
      }}
    />
  );

  return (
    <div className={fit ? "data-table fit" : "data-table"} ref={box} {...KEPT}>
      {extraCount > 0 && !detailedSetting ? (
        <div className="table-tools">
          {search}
          <button type="button" className="table-more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? t("Fewer columns") : t("More columns ({n})", { n: extraCount })}
          </button>
        </div>
      ) : fit ? (
        search && <div className="table-tools">{search}</div>
      ) : (
        search
      )}
      {/* A search that matches nothing hides the table: its header row alone sat over the empty box. */}
      <div className="table-scroll" hidden={sorted.length === 0 && !!query.trim()}>
        <table ref={tableRef}>
          <thead>
            <tr>
              <th className="num rank-col">#</th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cls(c, c.format && !["text", "champion", "champion-icon", "augment", "item", "items", "ability", "tier", "tags", "mates", "role"].includes(c.format) ? "num" : "")}
                  aria-sort={c.sortable !== false && sort.key === (c.sortKey ?? c.key) ? (sort.desc ? "descending" : "ascending") : undefined}
                >
                  {c.sortable === false ? (
                    breakable(t(c.label))
                  ) : (
                    <button type="button" onClick={() => toggle(c.sortKey ?? c.key)} data-tip={hint(c)} aria-description={hint(c)}>
                      {breakable(t(c.label))}
                      {hint(c) && (
                        <span className="col-hint" aria-hidden="true">
                          ?
                        </span>
                      )}
                      <span className="sort-mark">{sort.key === (c.sortKey ?? c.key) ? (sort.desc ? "↓" : "↑") : ""}</span>
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody onClick={openRow}>
            {sorted.slice(0, shown).map((r, i) => (
              // Keyed by the row's own identity, not its position: after a sort or search a reused row would show
              // the previous row's icons until the new ones load.
              <tr key={rowKeys.get(r) ?? i}>
                <td className="num muted-cell rank-col">{i + 1}</td>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cls(c, cellClass(c, r[c.key])) + (c.fewKey && r[c.fewKey] ? " few-games" : "")}
                    title={c.fewKey && r[c.fewKey] ? t(FEW_GAMES_WHY) : undefined}
                  >
                    {c.format === "champion" ? (
                      <>
                        <Champion
                          id={String(r[c.key])}
                          build={c.buildKey && r[c.buildKey] ? String(r[c.buildKey]) : undefined}
                          href={c.hrefKey && r[c.hrefKey] ? String(r[c.hrefKey]) : undefined}
                        />
                        <NameMarks row={r} col={c} />
                      </>
                    ) : c.format === "mates" ? (
                      <Mates cell={String(r[c.key] ?? "")} pts={pts} />
                    ) : c.format === "champion-icon" ? (
                      r[c.key] ? <ChampionIcon id={String(r[c.key])} /> : "–"
                    ) : c.format === "item" ? (
                      // The row carries the item's name in the page's language already; items without a page aren't links.
                      <>
                        {r[c.hrefKey ?? "href"] ? (
                          <RowLink className="cell-link" href={String(r[c.hrefKey ?? "href"])}>
                            <Named key={String(r[c.iconKey ?? "icon"] ?? "")} src={String(r[c.iconKey ?? "icon"] ?? "")} name={String(r[c.key] ?? "")} />
                          </RowLink>
                        ) : (
                          <Named key={String(r[c.iconKey ?? "icon"] ?? "")} src={String(r[c.iconKey ?? "icon"] ?? "")} name={String(r[c.key] ?? "")} />
                        )}
                        {c.estKey && r[c.estKey] ? <Mark kind="estimated" parts={[String(r[c.estKey])]} /> : null}
                      </>
                    ) : c.format === "items" ? (
                      <ItemSet names={String(r[c.key] ?? "")} icons={String(r[c.iconKey ?? "icon"] ?? "")} hrefs={String(r[c.hrefKey ?? "href"] ?? "")} />
                    ) : c.format === "ability" ? (
                      r[c.key] ? <Ability src={String(r[c.iconKey ?? "icon"] ?? "")} text={String(r[c.key])} /> : "–"
                    ) : c.format === "augment" ? (
                      c.hrefKey && r[c.hrefKey] ? (
                        <RowLink className="cell-link" href={String(r[c.hrefKey])}>
                          <Named
                            key={String(r[c.iconKey ?? "id"])}
                            src={`/icons/augments/${r[c.iconKey ?? "id"]}.webp`}
                            name={names("augments", String(r[c.iconKey ?? "id"]), String(r[c.key] ?? ""))}
                          />
                        </RowLink>
                      ) : (
                        <Named
                          key={String(r[c.iconKey ?? "id"])}
                          src={`/icons/augments/${r[c.iconKey ?? "id"]}.webp`}
                          name={names("augments", String(r[c.iconKey ?? "id"]), String(r[c.key] ?? ""))}
                        />
                      )
                    ) : c.hrefKey && r[c.hrefKey] ? (
                      <a className="cell-link" href={String(r[c.hrefKey])}>
                        {show(r[c.key], c.format, pts)}
                      </a>
                    ) : c.format === "deepscore" && typeof r[c.key] === "number" ? (
                      <DeepScore value={r[c.key] as number} help={c.hint} edge={typeof r.edge === "number" ? r.edge : typeof r.deepEdge === "number" ? r.deepEdge : undefined} />
                    ) : c.format === "tags" && c.tags ? (
                      <ArchetypeTags names={String(r[c.key] ?? "").split(",")} info={c.tags} compact />
                    ) : c.format === "role" && r[c.key] ? (
                      <RoleIcon role={String(r[c.key])} />
                    ) : c.format === "tier" && r[c.key] ? (
                      <TierChip tier={String(r[c.key])} was={r[`${c.key}_was`]} edge={r[`${c.key}_edge`]} />
                    ) : c.format === "pct" && c.rangeKeys && typeof r[c.key] === "number" && typeof r[c.rangeKeys[0]] === "number" && typeof r[c.rangeKeys[1]] === "number" ? (
                      <NextPatch p={r[c.key] as number} lo={r[c.rangeKeys[0]] as number} hi={r[c.rangeKeys[1]] as number} />
                    ) : c.format === "pct" && c.gamesKey && typeof r[c.key] === "number" && typeof r[c.gamesKey] === "number" ? (
                      <WinRate p={r[c.key] as number} n={r[c.gamesKey] as number} />
                    ) : c.format === "pts" && c.gamesKey && typeof r[c.gamesKey] === "number" ? (
                      <Sampled n={r[c.gamesKey] as number}>{show(r[c.key], c.format, pts)}</Sampled>
                    ) : (
                      show(r[c.key], c.format, pts)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length === 0 &&
        (query.trim() ? (
          <EmptyState
            title={
              named
                ? t("{champion} isn't on this list.", { champion: names("champions", named, NAMES[named] ?? named) })
                : t("Nothing matches “{q}”.", { q: query.trim() })
            }
            action={
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setQuery("");
                  onClearQuery?.();
                  share({ q: null });
                }}
              >
                {t("Clear search")}
              </button>
            }
          >
            {named ? missing?.(named) : t("Check the spelling, or search for part of the name.")}
          </EmptyState>
        ) : (
          <EmptyState title={t("Nothing to show here yet.")}>{t("There's no data for this view on the chosen patches.")}</EmptyState>
        ))}
      {(() => {
        const terms = columns.flatMap((c) => {
          const h = hint(c);
          return h ? [[t(c.label), h] as const] : [];
        });
        return terms.length ? (
          <details className="table-glossary">
            <summary>{t("What do these columns mean?")}</summary>
            <dl>
              {terms.map(([t, h]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd>{h}</dd>
                </div>
              ))}
            </dl>
            {hasRankings && (
              <a className="rankings-link" href={`#${RANKINGS_ID}`} onClick={openRankings}>
                {t("How rankings work")} →
              </a>
            )}
          </details>
        ) : null;
      })()}
      {sorted.length > shown && (
        <button type="button" className="show-more" onClick={() => setShown(sorted.length)}>
          {t("Show more ({n} left)", { n: sorted.length - shown })}
        </button>
      )}
    </div>
  );
}
