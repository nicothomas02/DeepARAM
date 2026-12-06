/* eslint-disable @next/next/no-img-element -- small local icons */
"use client";

import { useEffect, useState } from "react";
import championIds from "@/data/champion-ids.json";
import DataTable, { type Column, type Row } from "./DataTable";
import { LocalDate, useT } from "./I18n";

// My Stats on /account, from the games the DeepARAM app saved to this account (/api/history; only the owner's account
// can save them). Stats are the page's focus (Nico 2026-12-04: "one page that just shows my stats... like full champ
// list"): record, KDA, damage, recent form and every champion played, sortable. Nothing renders while there are no
// saved games.

type Me = { championId: number; stats: { win: boolean; kills: number; deaths: number; assists: number; totalDamageDealtToChampions: number } };
type Game = { gameCreation: number; gameDuration: number; participants: ({ puuid?: string } & Partial<Me>)[] };

const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const RECENT = 20;

function summary(games: Game[], me: string) {
  const mine = games
    .map((g) => ({ g, p: g.participants.find((p) => p.puuid === me) as Me | undefined }))
    .filter((x): x is { g: Game; p: Me } => !!x.p?.stats);
  if (!mine.length) return null;
  const sum = (f: (p: Me) => number) => mine.reduce((s, x) => s + f(x.p), 0);
  const champs = new Map<number, { n: number; w: number; k: number; d: number; a: number; dmg: number; last: number }>();
  for (const { g, p } of mine) {
    const c = champs.get(p.championId) ?? { n: 0, w: 0, k: 0, d: 0, a: 0, dmg: 0, last: 0 };
    c.n++;
    if (p.stats.win) c.w++;
    c.k += p.stats.kills;
    c.d += p.stats.deaths;
    c.a += p.stats.assists;
    c.dmg += p.stats.totalDamageDealtToChampions;
    c.last = Math.max(c.last, g.gameCreation);
    champs.set(p.championId, c);
  }
  return {
    games: mine.length,
    wins: sum((p) => (p.stats.win ? 1 : 0)),
    kda: (sum((p) => p.stats.kills) + sum((p) => p.stats.assists)) / Math.max(1, sum((p) => p.stats.deaths)),
    damage: Math.round(sum((p) => p.stats.totalDamageDealtToChampions) / mine.length),
    last: Math.max(...mine.map((x) => x.g.gameCreation)),
    recent: mine
      .slice()
      .sort((a, b) => b.g.gameCreation - a.g.gameCreation)
      .slice(0, RECENT)
      .map((x) => ({ win: x.p.stats.win, champ: ALIAS[x.p.championId] ?? "" })),
    champions: [...champs].map(([id, c]) => ({ alias: ALIAS[id] ?? "", ...c })),
  };
}

export default function AppStats() {
  const t = useT("stats");
  const [s, setS] = useState<ReturnType<typeof summary> | undefined>(undefined);

  useEffect(() => {
    let live = true;
    fetch("/api/history", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { puuid: string; games: Game[] } | null) => live && setS(d?.games?.length ? summary(d.games, d.puuid) : null))
      .catch(() => live && setS(null));
    return () => {
      live = false;
    };
  }, []);

  if (!s) return null;
  const rate = s.wins / s.games;
  const recentWins = s.recent.filter((g) => g.win).length;
  const columns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion" },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
    { key: "kda", label: "KDA", format: "num2" },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
  ];
  const rows: Row[] = s.champions
    .filter((c) => c.alias)
    .map((c) => ({
      champion: c.alias,
      games: c.n,
      winRate: c.w / c.n,
      kda: (c.k + c.a) / Math.max(1, c.d),
      damage: Math.round(c.dmg / c.n),
    }));
  return (
    <div className="app-stats">
      <p className="acct-hint">
        {t("From the DeepARAM app")} · {t("Last game")} <LocalDate iso={new Date(s.last).toISOString()} />
      </p>
      <div className="stat-row">
        <div>
          <b>{s.games.toLocaleString()}</b>
          <span>{t("Games")}</span>
        </div>
        <div>
          <b className={rate >= 0.52 ? "wr-high" : rate <= 0.48 ? "wr-low" : ""}>{pct(rate)}</b>
          <span>
            {t("Win rate")} · {s.wins}–{s.games - s.wins}
          </span>
        </div>
        <div>
          <b>{s.kda.toFixed(2)}</b>
          <span>KDA</span>
        </div>
        <div>
          <b>{s.damage.toLocaleString()}</b>
          <span>{t("Damage")}</span>
        </div>
      </div>
      <h3 className="app-stats-head">
        {t("Recent form")} <small className="muted">{`${recentWins}–${s.recent.length - recentWins}`}</small>
      </h3>
      <div className="app-stats-recent" aria-label={t("Recent games")}>
        {s.recent.map((g, i) => (
          <span key={i} className={g.win ? "win" : "loss"} title={g.win ? t("Win") : t("Loss")}>
            {g.champ && <img src={`/icons/champions/${g.champ}.webp`} alt="" width={28} height={28} loading="lazy" />}
          </span>
        ))}
      </div>
      <h3 className="app-stats-head">{t("Champions")}</h3>
      <DataTable columns={columns} rows={rows} initialSort={{ key: "games", desc: true }} searchKey="champion" searchLabel={t("Find a champion")} />
    </div>
  );
}
