"use client";

import { useEffect, useMemo, useState } from "react";
import DataTable, { type Column, type Row } from "@/components/DataTable";
import type { AugmentItemList } from "@/lib/augment-item-tiers";
import { championName } from "@/lib/champion-query";
import { getParam, setParams } from "@/lib/url-state";
import { useNames, useT } from "./I18n";
import TipButton from "./TipButton";
import TypePick, { type TypePickOption } from "./TypePick";

// The Tier List's Augment items tab (?tab=augment-items, Nico 2026-11-30): pick an augment that changes what to build
// (Apex Inventor first) and see its items ranked S to D by what the augment adds to them, simulated for the champions
// who take it (lib/augment-item-tiers.ts). ?aug=<augment page slug> opens one; "By champion" (?aiview=champions) shows
// each of those champions' own best items with it. Weapon of Destiny keeps its own list under Headliners.

const pct = (n: number | null) => (n == null ? null : `${Math.round(n * 100)}%`);
const PROJECTED_WHY =
  "Projected: what it adds between fights, from how often its cooldown is back when real fights start. Not checked in real games yet.";

export const RIGHT_ITEMS_WHY =
  "Projected: its DeepScore if holders built the items it works with (shown), from how it does on the champions who usually build them. Most holders don't build them yet.";

/** The Projected icon, also for a row inside a link (augment pages' card): a span, its reason on hover (globals.css
 *  .est-mark). `why`: another English reason from this namespace (default: the between-fights one). */
export function ProjectedMark({ why = PROJECTED_WHY }: { why?: string }) {
  const t = useT("augment-items");
  const text = t(why);
  return (
    <span className="est-mark" data-tip={text} role="img" aria-label={text}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M3 6.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0M3 10.2c1.3-1.4 2.7-1.4 4 0s2.7 1.4 4 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export default function AugmentItems({ lists }: { lists: AugmentItemList[] }) {
  const t = useT("augment-items");
  const names = useNames();
  const [slug, setSlug] = useState(lists[0]?.slug ?? "");
  const [view, setView] = useState<"items" | "champions">("items");
  // DeepScore first, Popular (most built by the augment's holders) a toggle (Nico 2026-12-06).
  const [order, setOrder] = useState<"deepscore" | "popular">("deepscore");
  useEffect(() => {
    const want = getParam("aug");
    if (want && lists.some((l) => l.slug === want)) setSlug(want);
    if (getParam("aiview") === "champions") setView("champions");
    if (getParam("sort") === "builtShare.desc") setOrder("popular");
  }, [lists]);
  const list = lists.find((l) => l.slug === slug) ?? lists[0];
  const pickAugment = (s: string) => {
    setSlug(s);
    setParams({ aug: s === lists[0]?.slug ? null : s, sort: null, q: null });
  };
  const pickOrder = (o: "deepscore" | "popular") => {
    setOrder(o);
    setParams({ sort: o === "popular" ? "builtShare.desc" : null });
  };
  const pickView = (v: "items" | "champions") => {
    setView(v);
    setParams({ aiview: v === "champions" ? v : null, sort: null, q: null });
  };

  const scoreHelp = t(
    "DeepScore rates each item from 0 to 100 against this augment's other items, where 50 is average: how much more the augment makes the item worth, simulated for the champions who take it. Tiers: S 70+, A 59+, B 44+, C 32+, D below.",
  );
  const projectedWhy = t(PROJECTED_WHY);
  const columns: Column[] = [
    { key: "name", label: t("Item"), format: "item", iconKey: "icon", hrefKey: "href", estKey: "est" },
    { key: "score", label: "DeepScore", format: "deepscore", sortKey: "rank", hint: scoreHelp },
    {
      key: "built",
      label: t("Holders build it"),
      format: "text",
      sortKey: "builtShare",
      phone: "wide",
      hint: t("Real games: the share of players with the augment who built the item, then the share of the same champions' players without it."),
    },
    {
      key: "fits",
      label: t("Fits"),
      format: "pct",
      phone: "hide",
      hint: t("Share of the augment's games whose champion builds this kind of item, among the champions checked."),
    },
  ];
  const rows: Row[] = useMemo(
    () =>
      (list?.items ?? []).map((i) => ({
        id: i.id,
        name: names("items", i.id, i.name),
        icon: i.icon,
        href: i.slug ? `/items/${i.slug}` : null,
        tier: i.tier,
        score: i.score,
        rank: i.rank,
        fits: i.fits,
        built: i.built == null ? null : `${pct(i.built)} ${t("vs")} ${pct(i.base)}${i.confirmed ? " ✓" : ""}`,
        builtShare: i.built,
        est: i.projected ? projectedWhy : null,
      })),
    [list, names, t, projectedWhy],
  );
  const championColumns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion" },
    { key: "items", label: t("Best items with it"), format: "items", iconKey: "icons", hrefKey: "hrefs", sortable: false },
    { key: "share", label: t("Share of its games"), format: "pct", phone: "hide", hint: t("This champion's share of the augment's games, among the champions checked.") },
  ];
  const championRows: Row[] = useMemo(
    () =>
      (list?.champions ?? []).map((c) => ({
        champion: c.champion,
        items: c.items.map((i) => names("items", i.id, i.name)).join("|"),
        icons: c.items.map((i) => i.icon).join("|"),
        hrefs: c.items.map((i) => (i.slug ? `/items/${i.slug}` : "")).join("|"),
        share: c.share,
      })),
    [list, names],
  );
  const options: TypePickOption[] = useMemo(
    () => lists.map((l) => ({ id: l.slug ?? "", name: names("augments", l.id, l.name), en: l.name, icon: `/icons/augments/${l.id}.webp` })),
    [lists, names],
  );
  if (!list) return null;

  return (
    <>
      <div className="subtab-note helper-threats" role="group" aria-label={t("Augment")}>
        <span className="ai-pick">
          <span aria-hidden="true">{t("Augment")}</span>
          {/* Type to pick (Nico 2026-12-25: one long dropdown was slow to search), as the Simulator's boxes. */}
          <TypePick
            options={options}
            value={list.slug ?? ""}
            onPick={pickAugment}
            label={t("Augment")}
            placeholder={t("Type an augment")}
            none={t("No augment matches")}
          />
        </span>{" "}
        {view === "items" && (
          <>
            {/* DeepScore | Most popular, as the champion pages' switch (ChoiceToggle, Nico 2026-12-06). */}
            <span className="ai-order" role="group" aria-label="DeepScore | Most popular">
              <TipButton named className={order === "deepscore" ? "on" : undefined} pressed={order === "deepscore"} parts={[t("The best by DeepScore: the items this augment adds the most to.")]} onClick={() => pickOrder("deepscore")}>
                DeepScore
              </TipButton>
              <TipButton named className={order === "popular" ? "on" : undefined} pressed={order === "popular"} parts={[t("What most of the augment's holders build.")]} onClick={() => pickOrder("popular")}>
                {t("Most popular")}
              </TipButton>
            </span>{" "}
          </>
        )}
        {list.champions.length > 0 && (
          <>
            <button type="button" className="chip-toggle" aria-pressed={view === "items"} onClick={() => pickView("items")}>
              {t("By item")}
            </button>
            <button type="button" className="chip-toggle" aria-pressed={view === "champions"} onClick={() => pickView("champions")}>
              {t("By champion")}
            </button>
          </>
        )}
      </div>
      <p className="patch-note subtab-note">
        {t(
          "The items {augment} makes better for the champions who take it, simulated: their usual build with and without each item, with and without the augment. ✓ marks items its holders really build far more often.",
          { augment: names("augments", list.id, list.name) },
        )}{" "}
        {t("An item can also rank high by feeding the rest of the usual build.")}{" "}
        {list.slug && (
          <a className="inline-link" href={`/augments/${list.slug}`}>
            {t("About the augment")}
          </a>
        )}
      </p>
      {view === "champions" ? (
        <DataTable
          key={`champions-${list.id}`}
          columns={championColumns}
          rows={championRows}
          initialSort={{ key: "share", desc: true }}
          searchKey="champion"
          searchLabel={t("Find a champion")}
          urlTab="augment-items"
          missing={(c) => (
            <>
              {/* data/estimates/augment_items.py simulates only the champions with the most games with the augment
                  (300+ games each, the most played until 80% of its games or 12 champions). */}
              {t("Only the champions who take {augment} the most are simulated, and {champion} doesn't take it often enough.", {
                augment: names("augments", list.id, list.name),
                champion: names("champions", c, championName(c)),
              })}{" "}
              <a className="inline-link" href={`/champions/${c}`}>
                {t("Open {champion}'s page", { champion: names("champions", c, championName(c)) })}
              </a>
            </>
          )}
        />
      ) : (
        <DataTable
          key={`items-${list.id}-${order}`}
          columns={columns}
          rows={rows}
          initialSort={order === "popular" ? { key: "builtShare", desc: true } : { key: "rank", desc: true }}
          searchKey="name"
          searchLabel={t("Find an item")}
          urlTab="augment-items"
        />
      )}
      {view === "items" && list.unranked.length > 0 && (
        <p className="subtab-note">
          {t("Also shortens these cooldowns, but the simulator doesn't model what that changes yet, so they aren't ranked:")}{" "}
          {list.unranked.map((i, k) => (
            <span key={i.id}>
              {k > 0 && ", "}
              {i.slug ? (
                <a className="inline-link" href={`/items/${i.slug}`}>
                  {names("items", i.id, i.name)}
                </a>
              ) : (
                names("items", i.id, i.name)
              )}
            </span>
          ))}
        </p>
      )}
      <p className="patch-note">
        {t(
          "Simulated estimates call the better of two options about 6 times in 10: use them to rank items, not to settle close calls. Real build shares are correlated with winning, not proof.",
        )}
      </p>
    </>
  );
}
