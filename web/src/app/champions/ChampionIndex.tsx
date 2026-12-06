"use client";

import { useEffect, useState } from "react";
import RowLink from "@/components/RowLink";
import { useNames, useT } from "@/components/I18n";
import { getParam, setParams } from "@/lib/url-state";
import { tagStyle } from "@/lib/tag-info";

export type IndexChamp = { id: string; name: string; tier?: string; classes: string[] };

// /champions, A to Z: a search box and a class filter over every champion. Every link is in the page from the start
// (search engines and the footer find each champion page); the filter only hides tiles. On phones the tiles are icons
// with the tier on the corner, like Home's tier card (Nico 2026-12-05: "compact icon grid + search").
export default function ChampionIndex({ champs, classes }: { champs: IndexChamp[]; classes: [string, string][] }) {
  const t = useT("champions");
  const tags = useT("tags");
  const names = useNames();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  useEffect(() => {
    const r = getParam("role") ?? "";
    if (classes.some(([c]) => c === r)) setRole(r);
    setQuery(getParam("q") ?? "");
  }, [classes]);
  const q = query.trim().toLowerCase();
  const shows = (c: IndexChamp) =>
    (!role || c.classes.includes(role)) &&
    (!q || [c.name, c.id, names("champions", c.id, c.name)].some((s) => s.toLowerCase().includes(q)));
  const n = champs.filter(shows).length;
  const pickRole = (r: string) => {
    setRole(r);
    setParams({ role: r || null });
  };
  return (
    <>
      <div className="champ-index-bar">
        <input
          type="search"
          className="table-search"
          placeholder={t("Search champions")}
          aria-label={t("Search champions")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setParams({ q: e.target.value.trim() || null });
          }}
        />
        <div className="seg champ-index-roles" role="group" aria-label={t("Class")}>
          <button type="button" aria-pressed={!role} onClick={() => pickRole("")}>
            {t("All")}
          </button>
          {classes.map(([c, color]) => (
            <button key={c} type="button" aria-pressed={role === c} onClick={() => pickRole(role === c ? "" : c)} style={tagStyle(color)}>
              <span className="champ-index-dot" aria-hidden="true" />
              {tags(c)}
            </button>
          ))}
        </div>
      </div>
      <ul className="champ-index">
        {champs.map((c) => (
          <li key={c.id} hidden={!shows(c)}>
            <RowLink href={`/champions/${c.id}`} title={names("champions", c.id, c.name)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/icons/champions/${c.id}.webp`} alt="" width={40} height={40} loading="lazy" />
              <span className="champ-index-name">{names("champions", c.id, c.name)}</span>
              {c.tier && (
                <span className="champ-index-tier" data-tier={c.tier}>
                  {c.tier}
                </span>
              )}
            </RowLink>
          </li>
        ))}
      </ul>
      {n === 0 && <p className="champ-index-none">{t("No champion matches.")}</p>}
    </>
  );
}
