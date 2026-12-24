"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DataTable, { type Column, type Row } from "./DataTable";
import { useNames, useT } from "./I18n";
import type { BuildWho as Data } from "@/lib/build-who";
import { SERPENTS_FANG } from "@/lib/team-fit-score";
import { getParam, setParams } from "@/lib/url-state";

// Tier List > Champions > Anti-heal & anti-shield (ChampionsPanel, ?cview=team; it replaced Best pick, Nico
// 2026-12-11): every champion with data, ranked by how often its damage reaches enemies before they die in real games
// (build-who.json), with the Grievous Wounds item its own players should finish (lib/build-who.ts). Home's anti-heal
// card links here (#build-who).

export default function BuildWho({ data }: { data: Data }) {
  const t = useT("tier-list");
  const tt = useT("tables");
  const tc = useT("champions");
  const names = useNames();
  // One search box for both tables (they list the same champions), kept in the address as ?q= like the main Tier List
  // search (Nico 2026-12-23), so a filtered view can be shared. Typing replaces the address (no Back step per letter,
  // as on the other tables); the address leads: on load, on Back and Forward, and when switching views clears it.
  const [query, setQuery] = useState("");
  const typed = useRef("");
  useEffect(() => {
    const sync = () => {
      if (getParam("cview")?.toLowerCase() !== "team") return;
      const q = getParam("q") ?? "";
      // The address holds the trimmed search: "miss " being typed stays as typed.
      if (q !== typed.current.trim()) {
        typed.current = q;
        setQuery(q);
      }
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("deeparam-url", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("deeparam-url", sync);
    };
  }, []);
  // How many rows each table shows for the search (DataTable onShown), for the counts beside the headings.
  const [ahShown, setAhShown] = useState<number | null>(null);
  const [fangShown, setFangShown] = useState<number | null>(null);
  const filtering = !!query.trim();
  // "· 148 champions", or "· 1 of 148 shown" while a search narrows the table (Nico 2026-12-23).
  const count = (shown: number | null, n: number) =>
    filtering && shown !== null ? t("{shown} of {n} shown", { shown: shown.toLocaleString(), n: n.toLocaleString() }) : t("{n} champions", { n: n.toLocaleString() });
  const search = (q: string) => {
    typed.current = q;
    setQuery(q);
    setParams({ q: q.trim() || null });
  };
  // Home links straight here (#build-who).
  useEffect(() => {
    if (location.hash === "#build-who") document.getElementById("build-who")?.scrollIntoView({ block: "start" });
  }, []);
  const it = (id: number | null, prefix: string): Row => {
    const i = id !== null ? data.items[id] : undefined;
    return {
      [prefix]: i ? names("items", i.id, i.name) : null,
      [`${prefix}Icon`]: i?.icon ?? null,
      [`${prefix}Href`]: i?.href ?? null,
    };
  };
  const antiheal: Row[] = useMemo(
    () =>
      data.antiheal.map((r) => ({
        champion: r.champion,
        score: r.score,
        ...it(r.item, "item"),
        ...it(r.part, "part"),
        buy: r.buy,
        games: r.games,
      })),
    [data, names], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const fang: Row[] = useMemo(
    () => data.fang.map((r) => ({ champion: r.champion, score: r.score, buy: r.buy, games: r.games })),
    [data],
  );
  const scoreHint = t("How often this champion's damage reaches enemies before they die in real games, 0 to 100 against the other champions.");
  const gamesHint = t("Games the score is measured on.");
  const ahCols: Column[] = [
    { key: "champion", label: tt("Champion"), format: "champion" },
    { key: "score", label: t("Score"), format: "int", hint: scoreHint },
    { key: "item", label: t("Item to buy"), format: "item", iconKey: "itemIcon", hrefKey: "itemHref", hint: t("The anti-heal item this champion's players do best with this patch, among the ones they finish often.") },
    { key: "part", label: t("Early part"), format: "item", iconKey: "partIcon", hrefKey: "partHref", phone: "hide", hint: t("The cheap part with the same anti-heal, to buy first.") },
    { key: "buy", label: t("Bought in"), format: "pct", phone: "hide", hint: t("Share of this champion's games this patch that finished the item.") },
    { key: "games", label: tt("Games"), format: "int", phone: "hide", hint: gamesHint },
  ];
  const fangName = names("items", SERPENTS_FANG, data.items[SERPENTS_FANG]?.name ?? "Serpent's Fang");
  const fangCols: Column[] = [
    { key: "champion", label: tt("Champion"), format: "champion" },
    { key: "score", label: t("Score"), format: "int", hint: scoreHint },
    { key: "buy", label: t("Bought in"), format: "pct", hint: t("Share of this champion's games this patch that finished {item}.", { item: fangName }) },
    { key: "games", label: tt("Games"), format: "int", phone: "hide", hint: gamesHint },
  ];
  const listed = (ids: number[]) =>
    ids
      .map((id) => data.items[id])
      .filter(Boolean)
      .map((i) => (
        <span key={i.id} className="bw-tag">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={i.icon} alt="" width={20} height={20} loading="lazy" />
          {names("items", i.id, i.name)}
        </span>
      ));
  // Object keys would come back in number order; the server's order pairs each item with its cheap part.
  const ahItems = data.order.filter((id) => id !== SERPENTS_FANG);
  return (
    <div className="build-who" id="build-who">
      <p className="patch-note subtab-note">
        {t("Who should build anti-heal and Serpent's Fang: every champion ranked by how often its damage reaches enemies before they die in real games.")}
      </p>
      <input
        className="table-search bw-search"
        type="search"
        placeholder={tc("Search champions")}
        aria-label={tc("Search champions")}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {/* How many champions the table lists, like the Serpent's Fang heading (Nico 2026-12-23); a search says how many
          of them it shows. */}
      <h3 className="bw-h">
        {t("Anti-heal")}
        <small className="bw-h-note">· {count(ahShown, antiheal.length)}</small>
      </h3>
      <p className="bw-items">{listed(ahItems)}</p>
      <DataTable
        columns={ahCols}
        rows={antiheal}
        initialSort={{ key: "score", desc: true }}
        searchKey="champion"
        query={query}
        onClearQuery={() => search("")}
        onShown={setAhShown}
      />
      {/* Who the table lists, beside its name (Nico 2026-12-23): the rule and the count come from the data, so missing
          mages are explained before anyone searches for one. */}
      <h3 className="bw-h">
        {fangName}
        <small className="bw-h-note">
          {data.fangMinPhysical === null
            ? `· ${count(fangShown, fang.length)}`
            : filtering && fangShown !== null
              ? t("AD champions only (at least {p}% of their damage physical) · {shown} of {n} shown", {
                  p: String(Math.round(data.fangMinPhysical * 100)),
                  shown: fangShown.toLocaleString(),
                  n: fang.length.toLocaleString(),
                })
              : t("AD champions only (at least {p}% of their damage physical) · {n} champions", {
                  p: String(Math.round(data.fangMinPhysical * 100)),
                  n: fang.length.toLocaleString(),
                })}
        </small>
        {/* A muted note, not a recommendation (Nico 2026-12-24, "Show it as a note"): projected fights only lean toward
            Serpent's Fang on AP builds against very heavy shields, and only slightly. The table stays AD only. */}
        <small className="bw-h-note bw-ap-note">
          {t("AP builds: only worth a look against 4+ shielding enemies or La Ilusión, when no teammate has it (projected).")}
        </small>
      </h3>
      <p className="bw-items">
        {listed([SERPENTS_FANG])}
        <span className="patch-note">{t("No other item cuts shields.")}</span>
      </p>
      <p className="patch-note">
        {t("Melee champions cut shields more (50% against 35%); Draw Your Sword makes a ranged champion count as melee.")}
      </p>
      <DataTable
        columns={fangCols}
        rows={fang}
        initialSort={{ key: "score", desc: true }}
        searchKey="champion"
        query={query}
        onClearQuery={() => search("")}
        onShown={setFangShown}
      />
    </div>
  );
}
