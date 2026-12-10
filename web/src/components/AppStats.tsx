/* eslint-disable @next/next/no-img-element -- small local icons */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import championIds from "@/data/champion-ids.json";
import championNames from "@/data/champion-names.json";
import { championStats, summary, type HistoryGame } from "@/lib/my-stats";
import { DEEPSCORE_ONE_LINE } from "@/lib/deepscore-scale";
import DataTable, { type Column, type Row } from "./DataTable";
import { LocalDate, useLang, useNames, useT } from "./I18n";

// My Stats on /account, from the games the DeepARAM app saved to this account (/api/history; only the owner's account
// can save them). Stats are the page's focus (Nico 2026-12-04: "one page that just shows my stats... like full champ
// list"): record, KDA, damage, recent form and every champion played, sortable. Nothing renders while there are no
// saved games.
// Choosing a champion opens your own games on it in place (?champ=, Nico 2026-12-07: "clicking on champ can show more
// stats on that particular champ for self rather than default page"), with a link on to the champion's public page.
// DeepScore leads and is the default order: your own DeepScore, each champion against your other champions (and each
// augment or item against your others on that champion), since the site's champion DeepScore says how a champion does
// for everyone, not for you.

const IDS = championIds as Record<string, number>;
const ALIAS = Object.fromEntries(Object.entries(IDS).map(([a, id]) => [id, a]));
const NAMES = championNames as Record<string, string>;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const wrClass = (n: number) => (n >= 0.52 ? "wr-high" : n <= 0.48 ? "wr-low" : "");
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const ptsText = (d: number) => `${d > 0.05 ? "▲ " : d < -0.05 ? "▼ " : ""}${Math.abs(d).toFixed(1)}`;

/** The DeepScore column's hover on this page. */
export const MY_DEEPSCORE_HELP = `${DEEPSCORE_ONE_LINE} Here the list is your own picks: it starts from your win rate with each and trusts the ones you've played less.`;

type Names = { augments: Record<string, string>; items: Record<string, { name: string; icon: string | null }> };
type History = { puuid: string; games: HistoryGame[] };

export default function AppStats() {
  const [h, setH] = useState<History | null | undefined>(undefined);
  const champ = useSearchParams().get("champ");

  useEffect(() => {
    let live = true;
    fetch("/api/history", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: History | null) => live && setH(d?.games?.length ? d : null))
      .catch(() => live && setH(null));
    return () => {
      live = false;
    };
  }, []);

  if (!h) return null;
  const id = champ && champ in IDS ? IDS[champ] : null;
  return id !== null ? <ChampionView h={h} alias={champ!} id={id} /> : <Overview h={h} />;
}

function Overview({ h }: { h: History }) {
  const t = useT("stats");
  const s = useMemo(() => summary(h.games, h.puuid, (id) => ALIAS[id]), [h]);
  if (!s) return null;
  const rate = s.wins / s.games;
  const recentWins = s.recent.filter((g) => g.win).length;
  const columns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion", hrefKey: "open" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
    { key: "kda", label: "KDA", format: "num2" },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
  ];
  const rows: Row[] = s.champions
    .filter((c) => c.alias)
    .map((c) => ({
      champion: c.alias,
      open: `/account?champ=${c.alias}`,
      deepScore: c.deepScore,
      edge: c.edge,
      games: c.n,
      winRate: c.w / c.n,
      kda: c.kda,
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
          <b className={wrClass(rate)}>{pct(rate)}</b>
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
      <Form games={s.recent} label={t("Recent games")} />
      <h3 className="app-stats-head">{t("Champions")}</h3>
      <DataTable columns={columns} rows={rows} initialSort={{ key: "deepScore", desc: true }} searchKey="champion" searchLabel={t("Find a champion")} />
    </div>
  );
}

function Form({ games, label }: { games: { win: boolean; champ: string }[]; label: string }) {
  const t = useT("stats");
  return (
    <div className="app-stats-recent" aria-label={label}>
      {games.map((g, i) => (
        <span key={i} className={g.win ? "win" : "loss"} title={g.win ? t("Win") : t("Loss")}>
          {g.champ && <img src={`/icons/champions/${g.champ}.webp`} alt="" width={28} height={28} loading="lazy" />}
        </span>
      ))}
    </div>
  );
}

let namesCache: Promise<Names | null> | null = null;
const loadNames = () =>
  (namesCache ??= fetch("/data/game-names.json")
    .then((r) => (r.ok ? (r.json() as Promise<Names>) : null))
    .catch(() => null));

function ChampionView({ h, alias, id }: { h: History; alias: string; id: number }) {
  const t = useT("stats");
  const names = useNames();
  const lang = useLang();
  const [dict, setDict] = useState<Names | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  // Opening a champion from far down the table lands on its view, not mid-page.
  useEffect(() => {
    const el = box.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }, [alias]);

  const s = useMemo(() => championStats(h.games, h.puuid, id, (item) => !!dict?.items[item]), [h, id, dict]);
  const name = names("champions", alias, NAMES[alias] ?? alias);
  const back = (
    <Link className="inline-link app-stats-back" href="/account" scroll={false}>
      ← {t("Back to My Stats")}
    </Link>
  );
  const pageLink = (
    <Link className="inline-link" href={`/champions/${alias}`}>
      {t("Builds and augments for {name}", { name })} →
    </Link>
  );
  if (!s) {
    return (
      <div className="app-stats" ref={box}>
        {back}
        <p className="lede">{t("You haven't played {name} yet", { name })}</p>
        {pageLink}
      </div>
    );
  }
  const rate = s.wins / s.games;
  const date = (ms: number) => new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : lang, { month: "short", day: "numeric", ...(new Date(ms).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const itemName = (item: number) => names("items", item, dict?.items[item]?.name ?? "");
  const itemIcon = (item: number) => dict?.items[item]?.icon ?? "";

  const augColumns: Column[] = [
    { key: "augment", label: t("Augment"), format: "augment" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "picks", label: t("Picks"), format: "int", phone: "hide" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  const augRows: Row[] = s.augments.map((a) => ({ id: a.id, augment: dict?.augments[a.id] ?? t("Augment {id}", { id: a.id }), deepScore: a.deepScore, edge: a.edge, picks: a.n, winRate: a.w / a.n }));
  const itemColumns: Column[] = [
    { key: "item", label: t("Item"), format: "item" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "picks", label: t("Games"), format: "int", phone: "hide" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  const itemRows: Row[] = s.items.map((i) => ({ id: i.id, item: itemName(i.id), icon: itemIcon(i.id), deepScore: i.deepScore, edge: i.edge, picks: i.n, winRate: i.w / i.n }));
  const gameColumns: Column[] = [
    { key: "date", label: t("Date"), format: "text", sortKey: "played" },
    { key: "result", label: t("Result"), format: "text", sortKey: "won" },
    { key: "kda", label: t("K / D / A"), format: "text", sortKey: "kdaRatio" },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
    { key: "length", label: t("Length"), format: "text", sortKey: "duration", phone: "hide" },
    { key: "items", label: t("Items"), format: "items", sortable: false, phone: "hide" },
  ];
  const gameRows: Row[] = s.list.map((g) => ({
    id: g.id,
    date: date(g.played),
    played: g.played,
    result: t(g.win ? "Win" : "Loss"),
    won: g.win ? 1 : 0,
    kda: `${g.kills} / ${g.deaths} / ${g.assists}`,
    kdaRatio: (g.kills + g.assists) / Math.max(1, g.deaths),
    damage: g.damage,
    length: mmss(g.duration),
    duration: g.duration,
    items: g.items.map(itemName).join("|"),
    icon: g.items.map(itemIcon).join("|"),
    href: g.items.map(() => "").join("|"),
  }));
  const formGames = s.list.slice(0, 20).map((g) => ({ win: g.win, champ: alias }));
  const formWins = formGames.filter((g) => g.win).length;

  return (
    <div className="app-stats app-stats-champ" ref={box}>
      {back}
      <div className="app-stats-champ-head">
        <img src={`/icons/champions/${alias}.webp`} alt="" width={56} height={56} />
        <div>
          <h3>{name}</h3>
          <p className="acct-hint">
            {t(s.games === 1 ? "1 game" : "{n} games", { n: s.games.toLocaleString() })} · {t("{w} W · {l} L", { w: s.wins, l: s.games - s.wins })} ·{" "}
            {t("Your #{rank} most played", { rank: s.rank })}
          </p>
          {pageLink}
        </div>
      </div>
      <div className="stat-row">
        <div>
          <b className={wrClass(rate)}>{pct(rate)}</b>
          <span>
            {t("Win rate")}
            {s.otherRate !== null && <> · {t("{d} pts vs all your games", { d: ptsText((rate - s.otherRate) * 100) })}</>}
          </span>
        </div>
        <div>
          <b>{s.kda.toFixed(2)}</b>
          <span>
            KDA · {s.kills.toFixed(1)} / {s.deaths.toFixed(1)} / {s.assists.toFixed(1)}
          </span>
        </div>
        <div>
          <b>{s.damage.toLocaleString()}</b>
          <span>
            {t("Damage to champions")} · {t("per game")}
          </span>
        </div>
        <div>
          <b>{mmss(s.duration)}</b>
          <span>
            {t("Game length")} · {t("average")}
          </span>
        </div>
      </div>
      <h3 className="app-stats-head">
        {t("Recent form")} <small className="muted">{`${formWins}–${formGames.length - formWins}`}</small>
      </h3>
      <Form games={formGames} label={t("Latest {n} games, newest first", { n: formGames.length })} />
      {augRows.length > 0 && (
        <>
          <h3 className="app-stats-head">{t("Augments")}</h3>
          <DataTable columns={augColumns} rows={augRows} initialSort={{ key: "deepScore", desc: true }} />
        </>
      )}
      {itemRows.length > 0 && (
        <>
          <h3 className="app-stats-head">
            {t("Items")} <small className="muted">{t("In your final items")}</small>
          </h3>
          <DataTable columns={itemColumns} rows={itemRows} initialSort={{ key: "deepScore", desc: true }} />
        </>
      )}
      <h3 className="app-stats-head">{t("Games")}</h3>
      <DataTable columns={gameColumns} rows={gameRows} initialSort={{ key: "played", desc: true }} />
    </div>
  );
}
