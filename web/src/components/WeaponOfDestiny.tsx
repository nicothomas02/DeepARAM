"use client";

import { useEffect, useState } from "react";
import DataTable, { type Column, type Row } from "@/components/DataTable";
import type { DestinyChampionRow } from "@/lib/weapon-of-destiny";
import { getParam, setParams } from "@/lib/url-state";
import { useNames, useT } from "./I18n";

// The Tier List's Weapon of Destiny tab (?tab=weapon-of-destiny): Legendary items ranked by how they do as the Weapon
// in real games with the augment (AramHex, lib/weapon-of-destiny.ts). "By champion" (?wview=champions) shows each
// champion's own item instead: the simulator's pick and how it shifts with the enemy team. Rows are built here so the item names and stats show in the page's language.

type Item = {
  id: number;
  slug: string | null;
  name: string;
  icon: string;
  perTakedown: Record<string, number>;
  share: number;
  games: number;
  score: number;
  tier: string;
  rank: number;
  best: string | null;
};

// Simulator stat keys, in the order a tooltip lists them; the true ones are shares shown as percentages.
const STATS: [string, string, boolean][] = [
  ["ad", "Attack Damage", false],
  ["ap", "Ability Power", false],
  ["as", "Attack Speed", true],
  ["crit", "Critical Strike Chance", true],
  ["crit_damage", "Critical Strike Damage", true],
  ["ah", "Ability Haste", false],
  ["hp", "Health", false],
  ["mana", "Mana", false],
  ["armor", "Armor", false],
  ["mr", "Magic Resist", false],
  ["lethality", "Lethality", false],
  ["armor_pen", "Armor Penetration", true],
  ["magic_pen", "Magic Penetration", false],
  ["magic_pen_pct", "Magic Penetration", true],
  ["lifesteal", "Life Steal", true],
  ["omnivamp", "Omnivamp", true],
  ["ms_pct", "Move Speed", true],
  ["heal_shield_power", "Heal and Shield Power", true],
];

// One decimal at most, none when it's whole.
const amount = (n: number) => String(Math.round(n * 10) / 10);

export default function WeaponOfDestiny({
  items,
  gold,
  champions,
}: {
  items: Item[];
  gold: number;
  champions: DestinyChampionRow[];
}) {
  const t = useT("destiny");
  const names = useNames();
  const [view, setView] = useState<"items" | "champions">("items");
  useEffect(() => {
    if (getParam("wview") === "champions" && champions.length)
      setView("champions");
  }, [champions.length]);
  const pick = (v: "items" | "champions") => {
    setView(v);
    setParams({ wview: v === "champions" ? v : null, sort: null, q: null });
  };
  const perTakedown = (s: Item["perTakedown"]) =>
    STATS.filter(([k]) => s[k])
      .map(
        ([k, label, pct]) =>
          `+${amount(pct ? s[k] * 100 : s[k])}${pct ? "%" : ""} ${t(label)}`,
      )
      .join(", ");

  const scoreHelp = t(
    "DeepScore rates each item from 0 to 100 against the others, where 50 is average: its win rate in games where it was the Weapon of Destiny, above what its champions usually win with the augment, trusted more the more games it has. Tiers: S 70+, A 59+, B 44+, C 32+, D below.",
  );
  const gamesHelp = t("Games with Weapon of Destiny where this was the first Legendary item, so the Weapon.");
  const columns: Column[] = [
    { key: "tier", label: t("Tier"), format: "tier", sortKey: "rank", hint: scoreHelp },
    { key: "name", label: t("Item"), format: "item", iconKey: "icon", hrefKey: "href" },
    { key: "score", label: "DeepScore", format: "deepscore", sortKey: "rank", hint: scoreHelp },
    { key: "games", label: t("Games"), format: "int", hint: gamesHelp },
    {
      key: "stats",
      label: t("Each takedown"),
      format: "text",
      sortable: false,
      phone: "hide",
      hint: t("What one takedown adds to the item: {gold} gold worth of its own stats, shared equally.", { gold }),
    },
    {
      key: "best",
      label: t("Best with"),
      format: "champion-icon",
      sortable: false,
      hint: t("The champion who makes it their Weapon of Destiny most often."),
    },
  ];
  const rows: Row[] = items.map((i) => ({
    id: i.id,
    name: names("items", i.id, i.name),
    icon: i.icon,
    href: i.slug ? `/items/${i.slug}` : null,
    tier: i.tier,
    score: i.score,
    rank: i.rank,
    games: i.games,
    stats: perTakedown(i.perTakedown),
    best: i.best,
  }));

  const why = t(
    "From real games with Weapon of Destiny. A high score means the item did well as the Weapon, which can also come from the games and players who pick it: correlated, not proof it causes the wins.",
  );

  // By champion (Nico 2026-12-01: "Use sim for weapon of destiny ... consider how rankings may shift depending on
  // enemy team"): the simulator's pick, the items that take over against other enemy teams, then players' best.
  const championColumns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion" },
    {
      key: "item",
      label: t("Best item"),
      format: "item",
      iconKey: "icon",
      hrefKey: "href",
      sortable: false,
      hint: t(
        "Estimated: the item whose Weapon of Destiny stats do the most for this champion's role in the simulator (damage, healing and shielding, or damage soaked) against usual enemies, among the Legendary items it builds. It scores only the Destiny stats, not the item itself.",
      ),
    },
    {
      key: "gain",
      label: t("Simulated gain"),
      format: "text",
      sortKey: "gainSort",
      phone: "hide",
      hint: t("How much 10 takedowns of its Destiny stats add to the champion's role result in the simulator."),
    },
    {
      key: "shifts",
      label: t("Vs enemy team"),
      format: "text",
      sortable: false,
      hint: t(
        "Items that take over against another enemy team in the simulator: high or low armor or magic resist, high Health, mostly physical or mostly magic damage, or anti-heal. The overlay checks the enemy team in your game. Estimated.",
      ),
    },
    {
      key: "real",
      label: t("Players' best"),
      format: "text",
      hrefKey: "realHref",
      sortable: false,
      phone: "hide",
      hint: t(
        "From real games with the augment: among the items the champion often makes its Weapon, the one that wins most above its usual.",
      ),
    },
    {
      key: "score",
      label: "DeepScore",
      format: "deepscore",
      phone: "hide",
      hint: t(
        "How players' best item does on this champion, 0 to 100 against every champion's: its win rate as the Weapon above the champion's usual win rate with the augment, trusted more the more games it has.",
      ),
    },
    { key: "games", label: t("Games"), format: "int", phone: "hide", hint: gamesHelp },
  ];
  const championRows: Row[] = champions.map((c) => ({
    champion: c.champion,
    item: names("items", c.item.id, c.item.name),
    icon: c.item.icon,
    href: `/items/${c.item.slug}`,
    gain: c.gain === null ? null : `+${Math.round(c.gain * 100)}%`,
    gainSort: c.gain,
    shifts: c.shifts.length ? c.shifts.map((x) => `${t(x.when)}: ${names("items", x.item.id, x.item.name)}`).join(" · ") : null,
    real: c.real ? names("items", c.real.item.id, c.real.item.name) : null,
    realHref: c.real ? `/items/${c.real.item.slug}` : null,
    score: c.real?.score ?? null,
    games: c.real?.games ?? null,
  }));

  return (
    <>
      {/* Outside the fine print, so Simple view shows it too. */}
      <div
        className="subtab-note helper-threats"
        role="group"
        aria-label={t("View")}
      >
        {champions.length > 0 && (
          <>
            <button
              type="button"
              className="chip-toggle"
              aria-pressed={view === "items"}
              onClick={() => pick("items")}
            >
              {t("By item")}
            </button>
            <button
              type="button"
              className="chip-toggle"
              aria-pressed={view === "champions"}
              onClick={() => pick("champions")}
            >
              {t("By champion")}
            </button>
          </>
        )}
      </div>
      {view === "champions" ? (
        <>
          <p className="patch-note subtab-note">
            {t(
              "Each champion's item to make its Weapon of Destiny, from the simulator (estimated): the one whose Destiny stats do most for its role against usual enemies, and the items that take over against other enemy teams. Players' best from real games is alongside.",
            )}
          </p>
          <DataTable
            key="champions"
            columns={championColumns}
            rows={championRows}
            initialSort={{ key: "gainSort", desc: true }}
            searchKey="champion"
            searchLabel={t("Find a champion")}
            urlTab="weapon-of-destiny"
          />
          <p className="patch-note">
            {t(
              "Simulated with each champion's popular build and 10 takedowns of each stat, so estimated. Players' best and its DeepScore come from real games: correlated, not proof it causes the wins.",
            )}
          </p>
        </>
      ) : (
        <>
          <p className="patch-note subtab-note">
            {t(
              "Weapon of Destiny makes your first Legendary item your Weapon of Destiny. Every champion takedown adds {gold} gold worth of that item's own stats, shared equally between them, so an item with fewer stats puts more into each one.",
              { gold },
            )}
          </p>
          <DataTable
            key="items"
            columns={columns}
            rows={rows}
            initialSort={{ key: "rank", desc: true }}
            searchKey="name"
            searchLabel={t("Find an item")}
            urlTab="weapon-of-destiny"
          />
          <p className="patch-note">{why}</p>
        </>
      )}
    </>
  );
}
