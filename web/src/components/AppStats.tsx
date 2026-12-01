/* eslint-disable @next/next/no-img-element -- small local icons */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import championIds from "@/data/champion-ids.json";
import championNames from "@/data/champion-names.json";
import { LocalDate, useNames, useT } from "./I18n";

// My Stats on /account, from the games the DeepARAM app saved to this account (/api/history; only the owner's account
// can save them). A short summary of what the app shows: record, KDA, damage, recent results and top champions.
// Nothing renders while there are no saved games.

type Me = { championId: number; stats: { win: boolean; kills: number; deaths: number; assists: number; totalDamageDealtToChampions: number } };
type Game = { gameCreation: number; gameDuration: number; participants: ({ puuid?: string } & Partial<Me>)[] };

const ALIAS = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
const NAMES = championNames as Record<string, string>;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const RECENT = 20;
const TOP = 5;

function summary(games: Game[], me: string) {
  const mine = games
    .map((g) => ({ g, p: g.participants.find((p) => p.puuid === me) as Me | undefined }))
    .filter((x): x is { g: Game; p: Me } => !!x.p?.stats);
  if (!mine.length) return null;
  const sum = (f: (p: Me) => number) => mine.reduce((s, x) => s + f(x.p), 0);
  const champs = new Map<number, { n: number; w: number }>();
  for (const { p } of mine) {
    const c = champs.get(p.championId) ?? { n: 0, w: 0 };
    c.n++;
    if (p.stats.win) c.w++;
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
    top: [...champs]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, TOP)
      .map(([id, c]) => ({ alias: ALIAS[id] ?? "", ...c })),
  };
}

export default function AppStats() {
  const t = useT("stats");
  const names = useNames();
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
      <div className="app-stats-recent" aria-label={t("Recent games")}>
        {s.recent.map((g, i) => (
          <span key={i} className={g.win ? "win" : "loss"} title={g.win ? t("Win") : t("Loss")}>
            {g.champ && <img src={`/icons/champions/${g.champ}.webp`} alt="" width={28} height={28} loading="lazy" />}
          </span>
        ))}
      </div>
      <ol className="app-stats-top">
        {s.top.map((c) => (
          <li key={c.alias}>
            {c.alias && <img src={`/icons/champions/${c.alias}.webp`} alt="" width={24} height={24} loading="lazy" />}
            {c.alias ? <Link href={`/champions/${c.alias}`}>{names("champions", c.alias, NAMES[c.alias] ?? c.alias)}</Link> : <span>?</span>}
            <small>{t("{n} games", { n: c.n })}</small>
            <b className={c.w / c.n >= 0.52 ? "wr-high" : c.w / c.n <= 0.48 ? "wr-low" : ""}>{pct(c.w / c.n)}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}
