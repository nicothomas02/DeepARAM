/* eslint-disable @next/next/no-img-element -- small local icons */
"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "@/components/Link";
import { useRouter, useSearchParams } from "next/navigation";
import championIds from "@/data/champion-ids.json";
import championNames from "@/data/champion-names.json";
import { allies, allyStats, augmentPairs, augmentsTaken, badges, byDay, byMonth, byPatch, lobbyChamps, playstyle, PLAYSTYLE_AXES, champsFaced, championStats, currentStreak, scoreTrends, type ScoreTrend, CURVE_LABELS, deathFacts, funFacts, gameDetail, gameList, inSet, lifetime, castBoard, killSpots, learningCurve, trends, mateFun, recap, records, setsPlayed, summary, teamMakeup, type HistoryGame } from "@/lib/my-stats";
import { patchName } from "@/lib/patch-name";
import { setOf } from "@/lib/sets";
import type { TagInfo } from "@/lib/tag-info";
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
// Players you played with (Nico 2026-12-10: "ally stats, most played with, ... with you"): only from your own saved
// games, which keep your teammates' Riot IDs and a few of their stats. Nothing is looked up about them (no Riot API, no
// other accounts), so choosing one opens your games together here (?ally=) rather than their own account's stats.

const IDS = championIds as Record<string, number>;
const ALIAS = Object.fromEntries(Object.entries(IDS).map(([a, id]) => [id, a]));
const NAMES = championNames as Record<string, string>;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const wrClass = (n: number) => (n >= 0.52 ? "wr-high" : n <= 0.48 ? "wr-low" : "");
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
/** "3 days ago", "last month"... in the page's language (Intl.RelativeTimeFormat), for a past epoch-ms time. */
function ago(ms: number, lang: string, now = Date.now()): string {
  const days = Math.round((now - ms) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (days < 30) return rtf.format(-Math.max(0, days), "day");
  if (days < 365) return rtf.format(-Math.round(days / 30.4), "month");
  return rtf.format(-Math.round(days / 365), "year");
}
const ptsText = (d: number) => `${d > 0.05 ? "▲ " : d < -0.05 ? "▼ " : ""}${Math.abs(d).toFixed(1)}`;

/** The DeepScore column's hover on this page. */
export const MY_DEEPSCORE_HELP = `${DEEPSCORE_ONE_LINE} Here the list is your own picks: it starts from your win rate with each and trusts the ones you've played less.`;
/** The champion list's DeepScore hover: balanced thirds (lib/my-stats.ts blendedScores, Nico 2026-12-11). */
export const MY_CHAMP_DEEPSCORE_HELP = `${DEEPSCORE_ONE_LINE} Here the list is your own champions, in three even parts: your win rate with each, your takedowns and deaths, and your damage, damage taken and healing (leaning to what that champion usually does), the last two against other players on that champion. Champions you've played less are trusted less. A dashed arrow after a name (↗ ↘) means your DeepScore on that champion rose or fell in the newest set, beyond chance; it is not a win-rate change.`;
/** Item tiers My Stats lists, in order, and their labels (lib/items.ts itemTier; consumables and rewards left out). */
const TIER_LABEL: Record<string, string> = { legendary: "Legendary", boots: "Boots", epic: "Epic", basic: "Basic", starter: "Starter" };
/** A play-score gap (log-odds) as a win-chance difference from 50%, as a fraction for "pts" columns. */
const playPts = (logOdds: number) => 1 / (1 + Math.exp(-logOdds)) - 0.5;
const PICKED_HELP = "How often you picked this champion when you could have: it was one of your rolls or on the bench. Champions the bench offers often can pile up games without being favourites. Only games whose champion select the app recorded.";
const PLAY_HELP = "How you played compared with your usual game: takedowns, deaths, damage, damage taken and healing per minute, each against that champion's usual with the same kind of build, weighted by how much it moves wins. Strong or weak teammates sway it less than the win rate.";

type Names = {
  augments: Record<string, string>;
  augmentSlugs?: Record<string, string>;
  items: Record<string, { name: string; icon: string | null; tier?: string }>;
  classes?: Record<string, string>;
  classInfo?: TagInfo;
  spells?: Record<string, { name: string; icon: string }>;
};
type History = { puuid: string; games: HistoryGame[] };

export default function AppStats() {
  const [h, setH] = useState<History | null | undefined>(undefined);
  const params = useSearchParams();
  const champ = params.get("champ");
  const ally = params.get("ally");
  const set = params.get("set");
  const game = Number(params.get("game")) || null;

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

  const sets = useMemo(() => (h ? setsPlayed(h.games, h.puuid) : []), [h]);
  const scope = set && sets.some((s) => s.name === set) ? set : null;
  const scoped = useMemo(() => (h ? { ...h, games: inSet(h.games, scope) } : null), [h, scope]);
  if (!h || !scoped) return null;
  const id = champ && champ in IDS ? IDS[champ] : null;
  const view =
    game !== null ? (
      <GameView h={h} id={game} />
    ) : id !== null ? (
      <ChampionView h={scoped} alias={champ!} id={id} />
    ) : ally ? (
      <AllyView h={scoped} allyKey={ally.toLowerCase()} />
    ) : (
      <Overview h={scoped} all={h} />
    );
  return (
    <Scope.Provider value={scope}>
      {sets.length > 1 && <ScopeBar sets={sets} scope={scope} />}
      {view}
    </Scope.Provider>
  );
}

/** The Mayhem set the whole page shows (?set=), or null for all time. */
const Scope = createContext<string | null>(null);

/** A My Stats address that keeps the chosen set. */
function useHref() {
  const scope = useContext(Scope);
  return (q = "") => {
    const p = new URLSearchParams(q);
    if (scope) p.set("set", scope);
    const s = p.toString();
    return s ? `/account?${s}` : "/account";
  };
}

/** All time or one Mayhem set, for every section on the page (Nico 2026-12-10, per-set recaps). */
function ScopeBar({ sets, scope }: { sets: { name: string; n: number }[]; scope: string | null }) {
  const t = useT("stats");
  const router = useRouter();
  const params = useSearchParams();
  const pick = (name: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (name) p.set("set", name);
    else p.delete("set");
    const q = p.toString();
    router.replace(q ? `/account?${q}` : "/account", { scroll: false });
  };
  return (
    <div className="seg app-stats-scope" role="group" aria-label={t("Show")}>
      <button type="button" aria-pressed={!scope} onClick={() => pick(null)}>
        {t("All time")}
      </button>
      {sets.map((s) => (
        <button key={s.name} type="button" aria-pressed={scope === s.name} onClick={() => pick(s.name)} title={t("{n} games", { n: s.n.toLocaleString() })} data-tip={t("{n} games", { n: s.n.toLocaleString() })}>
          {t(s.name)}
        </button>
      ))}
    </div>
  );
}

/** A section folded to a small tile (icon + title); opening it shows the section across the row (globals.css
 *  .app-stats-fold). Open by default with `open`. */
function Fold({ icon, title, open = false, children }: { icon: string; title: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="app-stats-fold" open={open}>
      <summary>
        <span className="app-stats-fold-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="app-stats-fold-title">{title}</span>
      </summary>
      {children}
    </details>
  );
}

/** The trend arrow's cells for one champion's row: none when the table shows an older set than the trend's. */
function trendCells(x: ScoreTrend | undefined, scope: string | null, t: (k: string, v?: Record<string, string | number>) => string) {
  if (!x || (scope && scope !== x.set)) return { trend: null, trendTip: null };
  const v = { set: t(x.set), n: x.recent, m: x.before };
  return {
    trend: x.dir,
    trendTip:
      x.dir === "up"
        ? t("DeepScore trend: you play this champion better in {set} ({n} games) than in your {m} games before. Not a win rate change.", v)
        : t("DeepScore trend: you play this champion worse in {set} ({n} games) than in your {m} games before. Not a win rate change.", v),
  };
}

function Overview({ h, all }: { h: History; all: History }) {
  const href = useHref();
  const t = useT("stats");
  const lang = useLang();
  const scope = useContext(Scope);
  const s = useMemo(() => summary(h.games, h.puuid, (id) => ALIAS[id]), [h]);
  // Score trend per champion: newest set against before, from every game (Nico 2026-12-11: arrows next to the name,
  // never to be confused with a win-rate change). Shown on all time and on the newest set only.
  const trends = useMemo(() => scoreTrends(all.games, all.puuid), [all]);
  const [wall, setWall] = useState(false);
  if (!s) return null;
  const recentWins = s.recent.slice(0, RECENT).filter((g) => g.win).length;
  const recentN = Math.min(RECENT, s.recent.length);
  const streak = currentStreak(h.games, h.puuid);
  const columns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion", hrefKey: "open", trendKey: "trend", trendTipKey: "trendTip" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_CHAMP_DEEPSCORE_HELP },
    { key: "play", label: t("Play"), format: "pts", hint: t(PLAY_HELP), phone: "hide" },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
    { key: "picked", label: t("Picked"), format: "pct", hint: t(PICKED_HELP), phone: "hide" },
    { key: "kda", label: "KDA", format: "num2" },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
    { key: "lastPlayed", label: t("Last played"), format: "text", sortKey: "lastTs", phone: "hide" },
  ];
  const rows: Row[] = s.champions
    .filter((c) => c.alias)
    .map((c) => ({
      champion: c.alias,
      open: href(`champ=${c.alias}`),
      deepScore: c.deepScore,
      edge: c.edge,
      play: c.pn ? playPts(c.play / c.pn - s.playMean) : null,
      games: c.n,
      winRate: c.w / c.n,
      picked: c.had ? c.took / c.had : null,
      kda: c.kda,
      damage: Math.round(c.dmg / c.n),
      lastPlayed: ago(c.last, lang),
      lastTs: c.last,
      ...trendCells(trends.get(c.id), scope, t),
    }));
  return (
    <div className="app-stats">
      <p className="acct-hint">
        {t("From the DeepARAM app")} · {t("Last game")} <LocalDate iso={new Date(s.last).toISOString()} />
      </p>
      <Recap h={h} />
      <h3 className="app-stats-head">
        {t("Recent form")} <small className="muted">{`${recentWins}–${recentN - recentWins}`}</small>
        {streak && streak.n > 1 && (
          <small className={streak.win ? "wr-high" : "wr-low"}>{` · ${t("Current streak")}: ${streak.win ? t("{n} wins", { n: streak.n }) : t("{n} losses", { n: streak.n })}`}</small>
        )}
      </h3>
      <Matches h={h} playMean={s.playMean} />
      <h3 className="app-stats-head">{t("Champions")}</h3>
      <div className="seg app-stats-scope" role="group" aria-label={t("Champions")}>
        <button type="button" aria-pressed={!wall} onClick={() => setWall(false)}>
          {t("List")}
        </button>
        <button type="button" aria-pressed={wall} onClick={() => setWall(true)}>
          {t("Icon wall")}
        </button>
      </div>
      {wall ? (
        <IconWall champions={s.champions} />
      ) : (
        <DataTable columns={columns} rows={rows} initialSort={{ key: "games", desc: true }} pageSize={15} searchKey="champion" searchLabel={t("Find a champion")} />
      )}
      {/* Who you play with, right under your champions (Nico 2026-12-11: "most played with teammates moved up"). */}
      <Allies h={h} />
      {/* Everything else folds to small tiles; a tap opens one across the row (Nico 2026-12-11: "each card take up
          less space by default (have some expand)"). */}
      <div className="app-stats-folds">
        <Fold icon="📅" title={t("Activity")}>
          <Calendar h={h} />
        </Fold>
        <Fold icon="📈" title={t("Win rate")}>
          <Trends h={h} />
        </Fold>
        <Fold icon="🩹" title={t("Form by patch")}>
          <Patches h={h} />
        </Fold>
        <Fold icon="⚔️" title={t("Champions you face")}>
          <Faced h={h} />
        </Fold>
        <Fold icon="✨" title={t("Augments")}>
          <AugmentsAll h={h} />
        </Fold>
        <Fold icon="📚" title={t("Learning curve")}>
          <Curve h={h} />
        </Fold>
        <Fold icon="💀" title={t("How you die")}>
          <Deaths h={h} />
        </Fold>
        <Fold icon="🏆" title={t("Hall of fame")}>
          <Fun h={h} />
        </Fold>
        <Fold icon="🧩" title={t("Team makeup")}>
          <Makeup h={h} />
        </Fold>
      </div>
    </div>
  );
}

/** Games the match history shows before "See more". */
const RECENT = 10;

/** Match history (Nico 2026-12-15, "summary of last 10 games ... with see more to view all"): one row per game, newest
 *  first, each opening the game in full (?game=). Its heading carries the last ten's record and the current streak. */
function Matches({ h, playMean }: { h: History; playMean: number }) {
  const t = useT("stats");
  const names = useNames();
  const lang = useLang();
  const href = useHref();
  const [dict, setDict] = useState<Names | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  const list = useMemo(() => gameList(h.games, h.puuid, (item) => !!dict?.items[item]?.icon), [h, dict]);
  const shown = all ? list : list.slice(0, RECENT);
  const champ = (id: number) => names("champions", ALIAS[id] ?? "", NAMES[ALIAS[id]] ?? "");
  const augName = (a: number) => names("augments", String(a), dict?.augments[a] ?? t("Augment {id}", { id: a }));
  const itemName = (i: number) => names("items", i, dict?.items[i]?.name ?? String(i));
  return (
    <div className="app-stats-matches">
      {shown.map((g) => {
        const result = t(g.win ? "Win" : "Loss");
        const play = g.play === null ? null : playPts(g.play - playMean) * 100;
        return (
          <Link key={g.id} href={href(`game=${g.id}`)} scroll={false} className={`app-stats-match ${g.win ? "win" : "loss"}`}>
            {ALIAS[g.championId] ? <img className="app-stats-match-champ" src={`/icons/champions/${ALIAS[g.championId]}.webp`} alt="" width={40} height={40} loading="lazy" /> : <span className="app-stats-match-champ" />}
            <span className="app-stats-match-what">
              <b>{champ(g.championId)}</b>
              <small>
                <span className={g.win ? "wr-high" : "wr-low"}>{result}</span> · {mmss(g.duration)} · {ago(g.played, lang)}
              </small>
            </span>
            <span className="app-stats-match-kda">
              <b>{`${g.kills} / ${g.deaths} / ${g.assists}`}</b>
              <small>
                {`${((g.kills + g.assists) / Math.max(1, g.deaths)).toFixed(1)} KDA`}
                {play !== null && (
                  <>
                    {" · "}
                    <span className={play > 3 ? "wr-high" : play < -3 ? "wr-low" : ""} title={t(PLAY_HELP)}>
                      {t("Play")} {ptsText(play)}
                    </span>
                  </>
                )}
              </small>
            </span>
            <span className="app-stats-match-icons" aria-label={t("Augments")}>
              {g.augments.map((a) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={a} className="aug" src={`/icons/augments/${a}.webp`} alt={augName(a)} title={augName(a)} width={22} height={22} loading="lazy" />
              ))}
            </span>
            <span className="app-stats-match-icons" aria-label={t("Items")}>
              {g.items.map((i, k) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={k} src={dict?.items[i]?.icon ?? ""} alt={itemName(i)} title={itemName(i)} width={22} height={22} loading="lazy" />
              ))}
            </span>
          </Link>
        );
      })}
      {list.length > shown.length && (
        <button type="button" className="show-more" onClick={() => setAll(true)}>
          {t("See more ({n} left)", { n: (list.length - shown.length).toLocaleString() })}
        </button>
      )}
    </div>
  );
}

/** The span on screen summed up (all time or one set), with a shareable image (Nico 2026-12-10). */
function Recap({ h }: { h: History }) {
  const t = useT("stats");
  const names = useNames();
  const scope = useContext(Scope);
  const href = useHref();
  const [dict, setDict] = useState<Names | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  const r = useMemo(() => recap(h.games, h.puuid), [h]);
  if (!r) return null;
  const rate = r.wins / r.games;
  const champ = (id: number) => names("champions", ALIAS[id] ?? "", NAMES[ALIAS[id]] ?? "");
  const augment = r.augment ? (dict?.augments[r.augment.id] ?? null) : null;
  const title = scope ? t("{set} at a glance", { set: t(scope) }) : t("All time at a glance");
  const tiles: [string, string, string?][] = [
    [r.games.toLocaleString(), t("Games"), t("{h} hours played", { h: Math.round(r.hours).toLocaleString() })],
    [pct(rate), t("Win rate"), `${r.wins}–${r.games - r.wins}`],
    [r.kda.toFixed(2), "KDA", t("{n} kills", { n: r.kills.toLocaleString() })],
    [String(r.streak), t("Best win streak")],
    [String(r.pentas), t("Pentakills"), t("{n} quadra kills", { n: r.quadras })],
  ];
  const share = async () => {
    setBusy(true);
    try {
      const me = h.games.flatMap((g) => g.participants).find((p) => p.puuid === h.puuid) as { riotIdGameName?: string } | undefined;
      const blob = await recapImage({
        title,
        who: me?.riotIdGameName ?? "",
        tiles: tiles.map(([v, l]) => [v, l]),
        champs: r.champions.map((c) => ({ alias: ALIAS[c.id] ?? "", line: `${c.n} · ${pct(c.w / c.n)}` })),
        footer: [
          r.best && `${t("Best champion")}: ${champ(r.best.id)}`,
          r.mate && `${t("Top teammate")}: ${r.mate.name}`,
          augment && `${t("Most taken augment")}: ${augment}`,
        ].filter(Boolean) as string[],
        good: rate >= 0.5,
      });
      await shareFile(blob, `deeparam-${(scope ?? "all-time").toLowerCase().replace(/\s+/g, "-")}-recap.png`, title);
    } catch {
      // Share sheet closed or canvas unavailable: nothing to do.
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="app-stats-recap" aria-label={title}>
      <div className="app-stats-recap-head">
        <h3>{title}</h3>
        <small className="muted">
          <LocalDate iso={new Date(r.first).toISOString()} /> – <LocalDate iso={new Date(r.last).toISOString()} />
        </small>
        <button type="button" className="btn ghost app-stats-share" onClick={share} disabled={busy} title={t("Save or share this recap as an image")} data-tip={t("Save or share this recap as an image")} aria-label={t("Save or share this recap as an image")}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" />
          </svg>
        </button>
      </div>
      <div className="stat-row">
        {tiles.map(([v, label, sub], i) => (
          <div key={label}>
            <b className={i === 1 ? wrClass(rate) : undefined}>{v}</b>
            <span>
              {label}
              {sub && ` · ${sub}`}
            </span>
          </div>
        ))}
      </div>
      <div className="app-stats-highlights">
        <div className="app-stats-hl" title={t("Most played")}>
          <span className="muted">{t("Most played")}</span>
          <span className="app-stats-hl-icons">
            {r.champions.map((c) =>
              ALIAS[c.id] ? (
                <Link key={c.id} href={href(`champ=${ALIAS[c.id]}`)} scroll={false} title={`${champ(c.id)} · ${c.n} · ${pct(c.w / c.n)}`} data-tip={`${champ(c.id)} · ${c.n} · ${pct(c.w / c.n)}`}>
                  <img src={`/icons/champions/${ALIAS[c.id]}.webp`} alt={champ(c.id)} width={36} height={36} loading="lazy" />
                </Link>
              ) : null,
            )}
          </span>
        </div>
        {r.best && ALIAS[r.best.id] && (
          <Link className="app-stats-hl" href={href(`champ=${ALIAS[r.best.id]}`)} scroll={false} title={`${r.best.n} · ${pct(r.best.w / r.best.n)}`} data-tip={`${r.best.n} · ${pct(r.best.w / r.best.n)}`}>
            <span className="muted">{t("Best champion")}</span>
            <span>
              <img src={`/icons/champions/${ALIAS[r.best.id]}.webp`} alt="" width={24} height={24} loading="lazy" /> {champ(r.best.id)}{" "}
              <b className="app-stats-hl-score">{r.best.deepScore}</b>
            </span>
          </Link>
        )}
        {r.mate && (
          <Link className="app-stats-hl" href={href(`ally=${encodeURIComponent(r.mate.key)}`)} scroll={false} title={`${r.mate.n} · ${pct(r.mate.w / r.mate.n)}`} data-tip={`${r.mate.n} · ${pct(r.mate.w / r.mate.n)}`}>
            <span className="muted">{t("Top teammate")}</span>
            <span>
              {r.mate.name} <small className={wrClass(r.mate.w / r.mate.n)}>{pct(r.mate.w / r.mate.n)}</small>
            </span>
          </Link>
        )}
        {augment && r.augment && (
          <div className="app-stats-hl" title={`${r.augment.n} · ${pct(r.augment.w / r.augment.n)}`}>
            <span className="muted">{t("Most taken augment")}</span>
            <span>
              {augment} <small className="muted">×{r.augment.n}</small>
            </span>
          </div>
        )}
        {ALIAS[r.topDamage.championId] && (
          <div className="app-stats-hl">
            <span className="muted">{t("Most damage in a game")}</span>
            <span>
              <img src={`/icons/champions/${ALIAS[r.topDamage.championId]}.webp`} alt="" width={24} height={24} loading="lazy" /> {r.topDamage.damage.toLocaleString()}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

/** Draws a recap as a 1200×630 PNG (the size link previews use) with the page's own fonts and champion icons. */
async function recapImage(d: { title: string; who: string; tiles: [string, string][]; champs: { alias: string; line: string }[]; footer: string[]; good: boolean }): Promise<Blob> {
  const W = 1200;
  const H = 630;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const css = getComputedStyle(document.body);
  const font = css.fontFamily || "sans-serif";
  const accent = css.getPropertyValue("--accent").trim() || "#f0913a";
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0d1117");
  bg.addColorStop(1, "#1b2230");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = accent;
  g.fillRect(0, 0, W, 8);
  g.fillStyle = "#e9edf3";
  g.font = `700 52px ${font}`;
  g.fillText(d.title, 60, 100);
  g.fillStyle = "#9aa4b2";
  g.font = `500 28px ${font}`;
  g.fillText(d.who ? `${d.who} · ARAM Mayhem` : "ARAM Mayhem", 60, 145);
  const colW = (W - 120) / d.tiles.length;
  d.tiles.forEach(([v, l], i) => {
    const x = 60 + i * colW;
    g.fillStyle = i === 1 ? (d.good ? "#4cc38a" : "#e5484d") : "#e9edf3";
    g.font = `700 56px ${font}`;
    g.fillText(v, x, 250);
    g.fillStyle = "#9aa4b2";
    g.font = `500 24px ${font}`;
    g.fillText(l, x, 285);
  });
  const icons = await Promise.all(
    d.champs.map(
      (ch) =>
        new Promise<HTMLImageElement | null>((ok) => {
          if (!ch.alias) return ok(null);
          const im = new Image();
          im.onload = () => ok(im);
          im.onerror = () => ok(null);
          im.src = `/icons/champions/${ch.alias}.webp`;
        }),
    ),
  );
  d.champs.forEach((ch, i) => {
    const x = 60 + i * 260;
    const im = icons[i];
    if (im) {
      g.save();
      g.beginPath();
      g.roundRect(x, 340, 96, 96, 14);
      g.clip();
      g.drawImage(im, x, 340, 96, 96);
      g.restore();
    }
    g.fillStyle = "#e9edf3";
    g.font = `600 26px ${font}`;
    g.fillText(ch.line, x + 110, 400);
  });
  g.fillStyle = "#c5ccd6";
  g.font = `500 26px ${font}`;
  d.footer.forEach((line, i) => g.fillText(line, 60, 500 + i * 36));
  g.fillStyle = accent;
  g.font = `700 26px ${font}`;
  g.textAlign = "right";
  g.fillText("deeparam.com", W - 60, H - 40);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("no image"))), "image/png"));
}

// The Howling Abyss in game units, as its minimap image spans it (dashboard/app.js MAP12).
const MAP12 = { minX: -28, minY: -19, maxX: 12849, maxY: 12858 };

/** One game in full (?game=): result, your stats, augments and items, both teams, a kill timeline and kill map, and a
 *  shareable image (Nico 2026-12-10). Always from all your games, whatever set is on. */
function GameView({ h, id }: { h: History; id: number }) {
  const href = useHref();
  const t = useT("stats");
  const names = useNames();
  const lang = useLang();
  const [dict, setDict] = useState<Names | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const el = box.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }, [id]);
  const g = useMemo(() => gameDetail(h.games, h.puuid, id), [h, id]);
  const back = (
    <Link className="inline-link app-stats-back" href={href()} scroll={false}>
      ← {t("Back to My Stats")}
    </Link>
  );
  if (!g) {
    return (
      <div className="app-stats" ref={box}>
        {back}
        <p className="acct-hint">{t("This game isn't in your saved games.")}</p>
      </div>
    );
  }
  const alias = ALIAS[g.championId] ?? "";
  const champ = (cid: number) => names("champions", ALIAS[cid] ?? "", NAMES[ALIAS[cid]] ?? "");
  const augName = (a: number) => names("augments", String(a), dict?.augments[a] ?? t("Augment {id}", { id: a }));
  const itemName = (i: number) => names("items", i, dict?.items[i]?.name ?? String(i));
  const patch = /^(\d+\.\d+)/.exec(g.version)?.[1];
  const when = new Date(g.played).toLocaleString(lang === "en" ? "en-US" : lang, { dateStyle: "medium", timeStyle: "short" });
  const s = g.stats;
  const maxDmg = Math.max(1, ...[...g.allies, ...g.enemies].map((x) => x.damage ?? 0));
  const share = async () => {
    setBusy(true);
    try {
      const blob = await gameImage({
        win: g.win,
        result: t(g.win ? "Victory" : "Defeat"),
        champion: alias,
        title: champ(g.championId),
        sub: `${patch ? `${t("Patch {patch}", { patch: patchName(patch) })} · ` : ""}${mmss(g.duration)} · ${when}`,
        tiles: [
          [`${s.kills} / ${s.deaths} / ${s.assists}`, "KDA"],
          [s.totalDamageDealtToChampions.toLocaleString(), t("Damage")],
          [(s.totalDamageTaken ?? 0).toLocaleString(), t("Damage taken")],
          [(s.totalHeal ?? 0).toLocaleString(), t("Healing")],
        ],
        augments: g.augments.map((a) => `/icons/augments/${a}.webp`),
        items: g.items.map((i) => dict?.items[i]?.icon ?? "").filter(Boolean),
      });
      await shareFile(blob, `deeparam-game-${g.id}.png`, champ(g.championId));
    } catch {
      // Share sheet closed or canvas unavailable: nothing to do.
    } finally {
      setBusy(false);
    }
  };
  const team = (list: typeof g.allies, ours: boolean) => (
    <div className={`app-stats-team ${ours === g.win ? "win" : "loss"}`}>
      <h4>{ours ? t("Your team") : t("Enemy team")}</h4>
      {list.map((x, i) => (
        <div key={i} className={`app-stats-player${x.me ? " me" : ""}`}>
          {ALIAS[x.championId] && <img src={`/icons/champions/${ALIAS[x.championId]}.webp`} alt="" width={28} height={28} loading="lazy" />}
          <span className="app-stats-player-name">
            {x.me ? (
              <b>{t("You")}</b>
            ) : x.key ? (
              <Link href={href(`ally=${encodeURIComponent(x.key)}`)} scroll={false}>
                {x.name}
              </Link>
            ) : (
              champ(x.championId)
            )}
          </span>
          <span className="app-stats-player-kda">{x.kills === null ? "–" : `${x.kills} / ${x.deaths ?? "–"}${x.assists === null ? "" : ` / ${x.assists}`}`}</span>
          <span className="app-stats-player-dmg" title={x.damage === null ? undefined : x.damage.toLocaleString()}>
            {x.damage !== null && <span style={{ width: `${(x.damage / maxDmg) * 100}%` }} />}
          </span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="app-stats" ref={box}>
      {back}
      <div className={`app-stats-game-head ${g.win ? "win" : "loss"}`}>
        {alias && <img src={`/icons/champions/${alias}.webp`} alt="" width={56} height={56} />}
        <div>
          <h3>
            <span className={g.win ? "wr-high" : "wr-low"}>{t(g.win ? "Victory" : "Defeat")}</span> · {champ(g.championId)}
          </h3>
          <p className="acct-hint">
            {when} · {mmss(g.duration)}
            {patch && ` · ${t("Patch {patch}", { patch: patchName(patch) })} · ${t(setOf(patch).name)}`}
          </p>
        </div>
        <button type="button" className="btn ghost app-stats-share" onClick={share} disabled={busy} title={t("Save or share this game as an image")} data-tip={t("Save or share this game as an image")} aria-label={t("Save or share this game as an image")}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" />
          </svg>
        </button>
      </div>
      <div className="stat-row">
        <div>
          <b>{`${s.kills} / ${s.deaths} / ${s.assists}`}</b>
          <span>KDA · {((s.kills + s.assists) / Math.max(1, s.deaths)).toFixed(2)}</span>
        </div>
        <div>
          <b>{s.totalDamageDealtToChampions.toLocaleString()}</b>
          <span>{t("Damage")}</span>
        </div>
        <div>
          <b>{(s.totalDamageTaken ?? 0).toLocaleString()}</b>
          <span>{t("Damage taken")}</span>
        </div>
        <div>
          <b>{(s.totalHeal ?? 0).toLocaleString()}</b>
          <span>{t("Healing")}</span>
        </div>
        {(s.pentaKills ?? 0) + (s.quadraKills ?? 0) > 0 && (
          <div>
            <b>{s.pentaKills ? `${s.pentaKills}×` : `${s.quadraKills}×`}</b>
            <span>{t(s.pentaKills ? "Pentakills" : "Quadra kills")}</span>
          </div>
        )}
      </div>
      {g.augments.length > 0 && (
        <div className="app-stats-build">
          {g.augments.map((a, i) => (
            dict?.augmentSlugs?.[a] ? (
              <Link key={i} href={`/augments/${dict.augmentSlugs[a]}`} className="app-stats-chip" title={augName(a)} data-tip={augName(a)}>
                <img src={`/icons/augments/${a}.webp`} alt="" width={28} height={28} loading="lazy" />
                <span>{augName(a)}</span>
              </Link>
            ) : (
              <span key={i} className="app-stats-chip" title={augName(a)}>
                <img src={`/icons/augments/${a}.webp`} alt="" width={28} height={28} loading="lazy" />
                <span>{augName(a)}</span>
              </span>
            )
          ))}
        </div>
      )}
      {g.items.length > 0 && dict && (
        <div className="app-stats-build">
          {g.items
            .filter((i) => dict.items[i])
            .map((i, k) => (
              <span key={k} className="app-stats-item" title={itemName(i)}>
                {dict.items[i].icon && <img src={dict.items[i].icon!} alt={itemName(i)} width={32} height={32} loading="lazy" />}
              </span>
            ))}
        </div>
      )}
      <div className="app-stats-teams">
        {team(g.allies, true)}
        {team(g.enemies, false)}
      </div>
      {g.kills.length > 0 && (
        <>
          <h3 className="app-stats-head">{t("Kill timeline")}</h3>
          <svg className="app-stats-timeline" viewBox="0 0 1000 120" role="img" aria-label={t("Kill timeline")}>
            <line x1="0" x2="1000" y1="60" y2="60" />
            {Array.from({ length: Math.floor(g.duration / 300) }, (_, i) => (
              <line key={i} className="tick" x1={((i + 1) * 300 * 1000) / g.duration} x2={((i + 1) * 300 * 1000) / g.duration} y1="52" y2="68" />
            ))}
            {g.kills.map((k, i) => (
              <circle key={i} className={k.died ? "died" : k.mine ? "mine" : k.ours ? "ours" : "theirs"} cx={(k.secs * 1000) / Math.max(1, g.duration)} cy={k.ours ? 30 : 90} r={k.mine || k.died ? 7 : 4}>
                <title>{`${mmss(k.secs)} · ${k.died ? t("You died") : k.mine ? t("Your kill") : k.ours ? t("Your team") : t("Enemy team")}`}</title>
              </circle>
            ))}
          </svg>
          <div className="app-stats-killmap">
            <img src="/assets/cd/latest/game/assets/maps/info/map12/2dlevelminimap.png" alt="" width={320} height={320} loading="lazy" />
            <svg viewBox="0 0 100 100" role="img" aria-label={t("Where you got kills and died on the map")}>
              {g.kills.map((k, i) => (
                <circle
                  key={i}
                  className={k.died ? "died" : k.mine ? "mine" : k.ours ? "ours" : "theirs"}
                  cx={((k.x - MAP12.minX) / (MAP12.maxX - MAP12.minX)) * 100}
                  cy={(1 - (k.y - MAP12.minY) / (MAP12.maxY - MAP12.minY)) * 100}
                  r={k.mine || k.died ? 2.4 : 1.4}
                >
                  <title>{mmss(k.secs)}</title>
                </circle>
              ))}
            </svg>
            <ul className="app-stats-legend">
              <li className="mine">{t("Your kill")}</li>
              <li className="died">{t("You died")}</li>
              <li className="ours">{t("Your team")}</li>
              <li className="theirs">{t("Enemy team")}</li>
            </ul>
          </div>
        </>
      )}
      {alias && (
        <Link className="inline-link" href={href(`champ=${alias}`)} scroll={false}>
          {t("Your games on {name}", { name: champ(g.championId) })} →
        </Link>
      )}
    </div>
  );
}

/** Shares a file where the browser can (phones), else downloads it. */
async function shareFile(blob: Blob, name: string, title: string) {
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title });
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    im.src = src;
  });

/** One game as a 1200×630 PNG: champion, result, KDA and damage, augments and items. */
async function gameImage(d: { win: boolean; result: string; champion: string; title: string; sub: string; tiles: [string, string][]; augments: string[]; items: string[] }): Promise<Blob> {
  const W = 1200;
  const H = 630;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#4aa8e0";
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0d1117");
  bg.addColorStop(1, d.win ? "#10291f" : "#2a1416");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.fillStyle = d.win ? "#4cc38a" : "#e5484d";
  g.fillRect(0, 0, W, 8);
  const [icon, augs, items] = await Promise.all([d.champion ? loadImage(`/icons/champions/${d.champion}.webp`) : null, Promise.all(d.augments.map(loadImage)), Promise.all(d.items.map(loadImage))]);
  if (icon) {
    g.save();
    g.beginPath();
    g.roundRect(60, 60, 140, 140, 20);
    g.clip();
    g.drawImage(icon, 60, 60, 140, 140);
    g.restore();
  }
  g.fillStyle = d.win ? "#4cc38a" : "#e5484d";
  g.font = `700 56px ${font}`;
  g.fillText(d.result, 230, 120);
  g.fillStyle = "#e9edf3";
  g.font = `600 36px ${font}`;
  g.fillText(d.title, 230, 168);
  g.fillStyle = "#9aa4b2";
  g.font = `500 22px ${font}`;
  g.fillText(d.sub, 230, 202);
  const colW = (W - 120) / d.tiles.length;
  d.tiles.forEach(([v, l], i) => {
    const x = 60 + i * colW;
    g.fillStyle = "#e9edf3";
    g.font = `700 44px ${font}`;
    g.fillText(v, x, 300);
    g.fillStyle = "#9aa4b2";
    g.font = `500 22px ${font}`;
    g.fillText(l, x, 332);
  });
  const row = (list: (HTMLImageElement | null)[], y: number, size: number) =>
    list.forEach((im, i) => {
      if (!im) return;
      g.save();
      g.beginPath();
      g.roundRect(60 + i * (size + 14), y, size, size, 10);
      g.clip();
      g.drawImage(im, 60 + i * (size + 14), y, size, size);
      g.restore();
    });
  row(augs, 380, 72);
  row(items, 480, 64);
  g.fillStyle = accent;
  g.font = `700 26px ${font}`;
  g.textAlign = "right";
  g.fillText("deeparam.com", W - 60, H - 40);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("no image"))), "image/png"));
}

/** Win-rate bars, as the app's stats window draws them. */
function WrBars({ rows }: { rows: { label: string; n: number; w: number }[] }) {
  const t = useT("stats");
  const shown = rows.filter((r) => r.n);
  if (!shown.length) return <p className="acct-hint">{t("No games in this view.")}</p>;
  return (
    <div className="app-stats-bars">
      {shown.map((r) => {
        const rate = r.w / r.n;
        return (
          <div key={r.label} className="app-stats-bar" title={`${r.w}–${r.n - r.w}`}>
            <span className="app-stats-bar-label">{r.label}</span>
            <span className="app-stats-bar-track">
              <span className={wrClass(rate)} style={{ width: `${(rate * 100).toFixed(1)}%` }} />
            </span>
            <b className={wrClass(rate)}>{pct(rate)}</b>
            <small className="muted">{r.n.toLocaleString()}</small>
          </div>
        );
      })}
    </div>
  );
}

type TrendView = "month" | "time" | "day" | "session" | "length" | "share";

/** Win rate by month, time of day, weekday, place in a session, game length and share of the team, one at a time
 *  (the app's stats window charts, Nico 2026-12-10: one stats page). */
function Trends({ h }: { h: History }) {
  const t = useT("stats");
  const lang = useLang();
  const [view, setView] = useState<TrendView>("month");
  const months = useMemo(() => byMonth(h.games, h.puuid), [h]);
  const tr = useMemo(() => trends(h.games, h.puuid), [h]);
  const loc = lang === "en" ? "en-US" : lang;
  const hourName = (x: number) => new Intl.DateTimeFormat(loc, { hour: "numeric" }).format(new Date(2024, 0, 1, x));
  const views: [TrendView, string][] = [
    ["month", t("By month")],
    ["time", t("Time of day")],
    ["day", t("Day of week")],
    ["session", t("Sessions")],
    ["length", t("Game length")],
    ["share", t("Your share")],
  ];
  return (
    <>
      <h3 className="app-stats-head">{t("Win rate")}</h3>
      <div className="seg app-stats-scope" role="group" aria-label={t("Win rate")}>
        {views.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
      </div>
      {view === "month" && <MonthChart rows={months} />}
      {view === "time" && <WrBars rows={tr.hours.map((r) => ({ ...r, label: `${hourName(r.h)}–${hourName((r.h + 3) % 24)}` }))} />}
      {view === "day" && <WrBars rows={tr.days.map((r) => ({ ...r, label: new Intl.DateTimeFormat(loc, { weekday: "long" }).format(new Date(2024, 0, 1 + r.d)) }))} />}
      {view === "session" && (
        <>
          <p className="acct-hint">{t("{n} sessions, {avg} games each on average", { n: tr.sessions.toLocaleString(), avg: tr.perSession.toFixed(1) })}</p>
          <WrBars rows={tr.session.map((r) => ({ ...r, label: t(r.label) }))} />
          <WrBars rows={tr.after.map((r) => ({ ...r, label: t(r.label) }))} />
        </>
      )}
      {view === "length" && <WrBars rows={tr.length.map((r) => ({ ...r, label: t(r.label) }))} />}
      {view === "share" && (
        <>
          <p className="acct-hint">{t("Kill participation")}</p>
          <WrBars rows={tr.kp.map((r) => ({ ...r, label: t(r.label) }))} />
          <p className="acct-hint">{t("Your share of the team")} · {t("Damage")}</p>
          <WrBars rows={tr.damageShare.map((r) => ({ ...r, label: t(r.label) }))} />
        </>
      )}
    </>
  );
}

/** Win rate by month as bars with a 50% line; hover or tap a bar for its record. */
function MonthChart({ rows }: { rows: { key: string; n: number; w: number }[] }) {
  const t = useT("stats");
  const [hot, setHot] = useState<number | null>(null);
  if (!rows.length) return null;
  const W = 960;
  const H = 240;
  const L = 44;
  const R = 8;
  const T = 10;
  const B = 28;
  const pw = (W - L - R) / rows.length;
  const bw = Math.max(2, Math.min(40, pw - 4));
  const y = (v: number) => T + (1 - v) * (H - T - B);
  const every = Math.ceil(rows.length / 12);
  const cur = hot === null ? null : rows[hot];
  return (
    <div className="app-stats-month">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("Win rate by month")} onMouseLeave={() => setHot(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line className={v === 0.5 ? "ref" : "grid"} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
            <text className="axis" x={L - 6} y={y(v) + 4} textAnchor="end">{`${v * 100}%`}</text>
          </g>
        ))}
        {rows.map((m, i) => {
          const x = L + i * pw + (pw - bw) / 2;
          const r = m.w / m.n;
          return (
            <g key={m.key} onMouseEnter={() => setHot(i)} onClick={() => setHot(i)}>
              <rect className={`bar ${wrClass(r)}${hot === i ? " hot" : ""}`} x={x} y={y(r)} width={bw} height={Math.max(0, y(0) - y(r))} rx={Math.min(4, bw / 2)} />
              <rect x={L + i * pw} y={T} width={pw} height={H - T - B} fill="transparent">
                <title>{`${m.key} · ${pct(r)} · ${m.w}–${m.n - m.w}`}</title>
              </rect>
              {i % every === 0 && (
                <text className="axis" x={x + bw / 2} y={H - 8} textAnchor="middle">
                  {m.key}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="acct-hint app-stats-month-note" aria-live="polite">
        {cur ? `${cur.key} · ${pct(cur.w / cur.n)} · ${cur.w}–${cur.n - cur.w}` : t("Hover or tap a month")}
      </p>
    </div>
  );
}

/** Champions you faced and played with: your DeepScore and record against or alongside each (Nemesis first). */
function Faced({ h }: { h: History }) {
  const t = useT("stats");
  const [side, setSide] = useState<"enemy" | "ally" | "lobby">("enemy");
  const rows = useMemo(() => (side === "lobby" ? lobbyChamps(h.games, h.puuid) : champsFaced(h.games, h.puuid, side)), [h, side]);
  const min = rows.reduce((s, r) => s + r.n, 0) / Math.max(1, rows.length) >= 20 ? 5 : 2;
  const data: Row[] = rows
    .filter((r) => ALIAS[r.id] && r.n >= min)
    .map((r) => ({ champion: ALIAS[r.id], deepScore: r.deepScore, edge: r.edge, games: r.n, winRate: r.w / r.n, seen: "seen" in r ? (r.seen as number) : null }));
  if (!rows.length) return null;
  const columns: Column[] = [
    { key: "champion", label: side === "enemy" ? t("Enemy") : side === "ally" ? t("Teammate") : t("Champion"), format: "champion" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: side === "lobby" ? t("How each champion's team did in your games, on DeepScore's 0-100 scale") : MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: side === "lobby" ? t("Its team won") : t("Win rate"), format: "pct" },
    ...(side === "lobby" ? [{ key: "seen", label: t("In your games"), format: "pct" } as Column] : []),
  ];
  return (
    <>
      <h3 className="app-stats-head">
        {t("Champions you face")} <small className="muted">{t("At least {n} games", { n: min })}</small>
      </h3>
      <div className="seg app-stats-scope" role="group" aria-label={t("Champions you face")}>
        <button type="button" aria-pressed={side === "enemy"} onClick={() => setSide("enemy")}>
          {t("Against")}
        </button>
        <button type="button" aria-pressed={side === "ally"} onClick={() => setSide("ally")}>
          {t("With")}
        </button>
        <button type="button" aria-pressed={side === "lobby"} onClick={() => setSide("lobby")} title={t("Every champion in your games, either team")} data-tip={t("Every champion in your games, either team")}>
          {t("All players")}
        </button>
      </div>
      <DataTable key={side} columns={columns} rows={data} initialSort={side === "lobby" ? { key: "games", desc: true } : { key: "deepScore", desc: side === "ally" }} searchKey="champion" searchLabel={t("Find a champion")} />
    </>
  );
}

/** Every augment you took across all champions, and pairs you held together. */
function AugmentsAll({ h }: { h: History }) {
  const t = useT("stats");
  const names = useNames();
  const [view, setView] = useState<"one" | "pairs">("one");
  const [dict, setDict] = useState<Names | null>(null);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  const one = useMemo(() => augmentsTaken(h.games, h.puuid), [h]);
  const pairs = useMemo(() => augmentPairs(h.games, h.puuid), [h]);
  if (!one.length) return null;
  const augName = (a: number) => names("augments", String(a), dict?.augments[a] ?? t("Augment {id}", { id: a }));
  const href = (a: number) => (dict?.augmentSlugs?.[a] ? `/augments/${dict.augmentSlugs[a]}` : "");
  const columns: Column[] =
    view === "one"
      ? [
          { key: "augment", label: t("Augment"), format: "augment", hrefKey: "open" },
          { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
          { key: "games", label: t("Games"), format: "int" },
          { key: "winRate", label: t("Win rate"), format: "pct" },
          { key: "main", label: t("Champions"), format: "champion-icon", sortable: false, phone: "hide" },
        ]
      : [
          { key: "pair", label: t("Augments"), format: "text" },
          { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
          { key: "games", label: t("Games"), format: "int" },
          { key: "winRate", label: t("Win rate"), format: "pct" },
        ];
  const rows: Row[] =
    view === "one"
      ? one.map((a) => ({ id: a.id, augment: augName(a.id), open: href(a.id), deepScore: a.deepScore, edge: a.edge, games: a.n, winRate: a.w / a.n, main: ALIAS[a.champs[0]] ?? "" }))
      : pairs.map((p) => ({ pair: `${augName(p.a)} + ${augName(p.b)}`, deepScore: p.deepScore, edge: p.edge, games: p.n, winRate: p.w / p.n }));
  return (
    <>
      <h3 className="app-stats-head">{t("Augments")}</h3>
      <div className="seg app-stats-scope" role="group" aria-label={t("Augments")}>
        <button type="button" aria-pressed={view === "one"} onClick={() => setView("one")}>
          {t("All augments")}
        </button>
        <button type="button" aria-pressed={view === "pairs"} onClick={() => setView("pairs")}>
          {t("Augment pairs")}
        </button>
      </div>
      <DataTable key={view} columns={columns} rows={rows} initialSort={{ key: "games", desc: true }} searchKey={view === "one" ? "augment" : "pair"} searchLabel={t("Find an augment")} />
    </>
  );
}

/** How you improved on each champion with 10+ games (the app's learning curve). */
function Curve({ h }: { h: History }) {
  const t = useT("stats");
  const href = useHref();
  const rows = useMemo(() => learningCurve(h.games, h.puuid), [h]);
  if (!rows.length) return null;
  const columns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion", hrefKey: "open" },
    { key: "games", label: t("Games"), format: "int" },
    ...CURVE_LABELS.map((label, i): Column => ({ key: `s${i}`, label: t(label), format: "pct", phone: i === 1 || i === 2 ? "hide" : undefined })),
    { key: "change", label: t("Change"), format: "pts" },
  ];
  const data: Row[] = rows
    .filter((r) => ALIAS[r.id])
    .map((r) => ({ champion: ALIAS[r.id], open: href(`champ=${ALIAS[r.id]}`), games: r.n, ...Object.fromEntries(r.spans.map((s, i) => [`s${i}`, s.rate])), change: r.change }));
  return (
    <>
      <h3 className="app-stats-head">
        {t("Learning curve")} <small className="muted">{t("Champions with 10+ games")}</small>
      </h3>
      <DataTable columns={columns} rows={data} initialSort={{ key: "change", desc: true }} searchKey="champion" searchLabel={t("Find a champion")} />
    </>
  );
}

// Smooths points into a square grid with a small Gaussian kernel (dashboard/app.js kill map).
const KM_GRID = 128;
function density(points: [number, number][]) {
  const grid = new Float32Array(KM_GRID * KM_GRID);
  const R = 3;
  const sigma2 = 2 * 1.6 * 1.6;
  for (const [gx, gy] of points) {
    const cx = Math.round(gx);
    const cy = Math.round(gy);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= KM_GRID || y >= KM_GRID) continue;
        grid[y * KM_GRID + x] += Math.exp(-(dx * dx + dy * dy) / sigma2);
      }
  }
  return grid;
}

/** Where you get kills and die over all your games, as a heat map on the Howling Abyss. */
function KillHeat({ h }: { h: History }) {
  const t = useT("stats");
  const [mode, setMode] = useState<"kills" | "deaths">("deaths");
  const spots = useMemo(() => killSpots(h.games, h.puuid), [h]);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const pts = (mode === "kills" ? spots.kills : spots.deaths).map(([x, y]): [number, number] => [
      ((x - MAP12.minX) / (MAP12.maxX - MAP12.minX)) * KM_GRID,
      (1 - (y - MAP12.minY) / (MAP12.maxY - MAP12.minY)) * KM_GRID,
    ]);
    if (!pts.length) return;
    const grid = density(pts);
    let max = 0;
    for (const v of grid) if (v > max) max = v;
    const css = getComputedStyle(c);
    const hex = css.getPropertyValue(mode === "kills" ? "--good" : "--bad").trim();
    const n = parseInt(hex.replace("#", ""), 16) || 0xe5484d;
    const off = document.createElement("canvas");
    off.width = off.height = KM_GRID;
    const octx = off.getContext("2d")!;
    const im = octx.createImageData(KM_GRID, KM_GRID);
    for (let i = 0; i < grid.length; i++) {
      const v = Math.sqrt(grid[i] / max);
      im.data[i * 4] = n >> 16;
      im.data[i * 4 + 1] = (n >> 8) & 255;
      im.data[i * 4 + 2] = n & 255;
      im.data[i * 4 + 3] = v < 0.08 ? 0 : Math.round(40 + v * 200);
    }
    octx.putImageData(im, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, c.width, c.height);
  }, [spots, mode]);
  if (!spots.games) return null;
  return (
    <>
      <h3 className="app-stats-head">
        {t("Kill map")} <small className="muted">{t("{n} games with their kill list", { n: spots.games.toLocaleString() })}</small>
      </h3>
      <div className="seg app-stats-scope" role="group" aria-label={t("Kill map")}>
        <button type="button" aria-pressed={mode === "deaths"} onClick={() => setMode("deaths")}>
          {t("Deaths")} <small className="muted">{spots.deaths.length.toLocaleString()}</small>
        </button>
        <button type="button" aria-pressed={mode === "kills"} onClick={() => setMode("kills")}>
          {t("Kills")} <small className="muted">{spots.kills.length.toLocaleString()}</small>
        </button>
      </div>
      <div className="app-stats-killmap app-stats-heat">
        <img src="/assets/cd/latest/game/assets/maps/info/map12/2dlevelminimap.png" alt="" width={360} height={360} loading="lazy" />
        <canvas ref={canvas} width={512} height={512} role="img" aria-label={t("Where you got kills and died on the map")} />
      </div>
    </>
  );
}

/** A year of games as a calendar: brighter means more games that day, green or red the day's record. */
function Calendar({ h }: { h: History }) {
  const t = useT("stats");
  const lang = useLang();
  const days = useMemo(() => byDay(h.games, h.puuid), [h]);
  const [hot, setHot] = useState<string | null>(null);
  if (!days.size) return null;
  const loc = lang === "en" ? "en-US" : lang;
  const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // 53 weeks ending this week, Monday first.
  const start = new Date(today);
  start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - 52 * 7);
  const most = Math.max(...[...days.values()].map((d) => d.n));
  const C = 13;
  const cells: { x: number; y: number; key: string; d: Date }[] = [];
  const months: { x: number; label: string }[] = [];
  for (let i = 0; i < 53 * 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (d > today) break;
    const x = Math.floor(i / 7);
    if (d.getDate() === 1 || (i === 0 && d.getDate() <= 14)) months.push({ x, label: d.toLocaleDateString(loc, { month: "short" }) });
    cells.push({ x, y: i % 7, key: keyOf(d), d });
  }
  const played = cells.filter((c) => days.has(c.key));
  const total = played.reduce((s, c) => s + days.get(c.key)!.n, 0);
  const cur = hot ? days.get(hot) : null;
  return (
    <>
      <h3 className="app-stats-head">
        {t("Activity")} <small className="muted">{t("{n} games on {d} days this year", { n: total.toLocaleString(), d: played.length })}</small>
      </h3>
      <div className="app-stats-calendar">
        <svg viewBox={`0 0 ${53 * C + 2} ${7 * C + 16}`} role="img" aria-label={t("Activity")} onMouseLeave={() => setHot(null)}>
          {months.map((m, i) => (
            <text key={i} className="axis" x={m.x * C + 1} y={9}>
              {m.label}
            </text>
          ))}
          {cells.map((c) => {
            const v = days.get(c.key);
            const rate = v ? v.w / v.n : 0;
            return (
              <rect
                key={c.key}
                className={v ? `day ${rate >= 0.52 ? "wr-high" : rate <= 0.48 ? "wr-low" : "even"}${hot === c.key ? " hot" : ""}` : "day none"}
                x={c.x * C + 1}
                y={c.y * C + 14}
                width={C - 3}
                height={C - 3}
                rx={2}
                style={v ? { opacity: 0.35 + 0.65 * (v.n / most) } : undefined}
                onMouseEnter={() => setHot(c.key)}
                onClick={() => setHot(c.key)}
              >
                <title>{`${c.d.toLocaleDateString(loc, { dateStyle: "medium" })}${v ? ` · ${v.w}–${v.n - v.w}` : ""}`}</title>
              </rect>
            );
          })}
        </svg>
        <p className="acct-hint app-stats-month-note" aria-live="polite">
          {hot ? `${new Date(`${hot}T12:00:00`).toLocaleDateString(loc, { dateStyle: "medium" })} · ${cur ? t("{w} W · {l} L", { w: cur.w, l: cur.n - cur.w }) : t("No games")}` : t("Hover or tap a day")}
        </p>
      </div>
    </>
  );
}

/** Every champion you played as an icon: bigger for more games, ringed green or red by your win rate. */
function IconWall({ champions }: { champions: { id: number; alias: string; n: number; w: number; deepScore: number }[] }) {
  const href = useHref();
  const names = useNames();
  const list = champions.filter((c) => c.alias).sort((a, b) => b.n - a.n);
  const most = Math.max(1, ...list.map((c) => c.n));
  return (
    <div className="app-stats-wall">
      {list.map((c) => {
        const size = Math.round(32 + 40 * Math.sqrt(c.n / most));
        const rate = c.w / c.n;
        return (
          <Link key={c.id} href={href(`champ=${c.alias}`)} scroll={false} className={wrClass(rate)} style={{ width: size, height: size }} title={`${names("champions", c.alias, NAMES[c.alias] ?? c.alias)} · ${c.n} · ${pct(rate)} · DeepScore ${c.deepScore}`} data-tip={`${names("champions", c.alias, NAMES[c.alias] ?? c.alias)} · ${c.n} · ${pct(rate)} · DeepScore ${c.deepScore}`}>
            <img src={`/icons/champions/${c.alias}.webp`} alt={names("champions", c.alias, NAMES[c.alias] ?? c.alias)} width={size} height={size} loading="lazy" />
          </Link>
        );
      })}
    </div>
  );
}

/** How you play one champion against your own average (per minute), as a radar. */
function Radar({ h, id }: { h: History; id: number }) {
  const t = useT("stats");
  const axes = useMemo(() => playstyle(h.games, h.puuid, id), [h, id]);
  if (!axes) return null;
  const R = 80;
  const cx = 130;
  const cy = 105;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    return [cx + Math.cos(a) * R * (v / 2), cy + Math.sin(a) * R * (v / 2)];
  };
  const ring = (v: number) => axes.map((_, i) => pt(i, v).join(",")).join(" ");
  return (
    <>
      <h3 className="app-stats-head">
        {t("Playstyle")} <small className="muted">{t("vs your average (the inner ring)")}</small>
      </h3>
      <svg className="app-stats-radar" viewBox="0 0 260 210" role="img" aria-label={t("Playstyle")}>
        <polygon className="ring" points={ring(2)} />
        <polygon className="ring avg" points={ring(1)} />
        {axes.map((_, i) => {
          const [x, y] = pt(i, 2);
          return <line key={i} className="ring" x1={cx} y1={cy} x2={x} y2={y} />;
        })}
        <polygon className="shape" points={axes.map((a, i) => pt(i, a.value).join(",")).join(" ")} />
        {axes.map((a, i) => {
          const [x, y] = pt(i, 2.35);
          return (
            <text key={a.label} className="axis" x={x} y={y + 4} textAnchor={Math.abs(x - cx) < 5 ? "middle" : x > cx ? "start" : "end"}>
              {t(a.label)} <title>{`${Math.round(a.value * 100)}%`}</title>
            </text>
          );
        })}
      </svg>
    </>
  );
}

/** Your record on each patch, newest first (Nico 2026-12-10, idea 5: form by patch). */
function Patches({ h }: { h: History }) {
  const t = useT("stats");
  const rows = useMemo(() => byPatch(h.games, h.puuid), [h]);
  if (rows.length < 2) return null;
  const columns: Column[] = [
    { key: "patch", label: t("Patch"), format: "text", sortKey: "order" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
    { key: "kda", label: "KDA", format: "num2", phone: "hide" },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
  ];
  const data: Row[] = rows.map((r, i) => ({
    patch: patchName(r.patch),
    order: rows.length - i,
    deepScore: r.deepScore,
    edge: r.edge,
    games: r.n,
    winRate: r.w / r.n,
    kda: r.kda,
    damage: Math.round(r.dmg / r.n),
  }));
  return (
    <>
      <h3 className="app-stats-head">{t("Form by patch")}</h3>
      <DataTable columns={columns} rows={data} initialSort={{ key: "patch", desc: true }} />
    </>
  );
}

/** How you die, from each saved game's kill list (Nico 2026-12-10, idea 4), as the app's dashboard shows it. */
function Deaths({ h }: { h: History }) {
  const t = useT("stats");
  const f = useMemo(() => deathFacts(h.games, h.puuid), [h]);
  if (!f.withMap) return null;
  // At least 20 games against (5 while the history is small), so one bad night doesn't top the list.
  const min = f.withMap >= 300 ? 20 : 5;
  const columns: Column[] = [
    { key: "champion", label: t("Enemy"), format: "champion" },
    { key: "perGame", label: t("Kills you per game"), format: "num2" },
    { key: "faced", label: t("Games against"), format: "int" },
  ];
  const rows: Row[] = f.killers
    .filter((k) => k.faced >= min && ALIAS[k.id])
    .map((k) => ({ champion: ALIAS[k.id], perGame: k.perGame, faced: k.faced }));
  const share = (n: number | null) => (n === null ? "–" : pct(n));
  return (
    <>
      <h3 className="app-stats-head">
        {t("How you die")} <small className="muted">{t("{n} games with their kill list", { n: f.withMap.toLocaleString() })}</small>
      </h3>
      <div className="stat-row">
        <div>
          <b>{f.deathsPerGame.toFixed(1)}</b>
          <span>
            {t("Deaths per game")} · {t("{m} min per death", { m: f.minutesPerDeath === null ? "–" : f.minutesPerDeath.toFixed(1) })}
          </span>
        </div>
        <div title={t("deaths with no kill back by your team within 10 s")}>
          <b>{share(f.notTraded)}</b>
          <span>{t("Not traded")}</span>
        </div>
        <div title={t("of fights you died in (2+ deaths)")}>
          <b>{share(f.diedFirst)}</b>
          <span>{t("Died first")}</span>
        </div>
      </div>
      <KillHeat h={h} />
      {rows.length > 0 && (
        <>
          <h3 className="app-stats-head">
            {t("Champions that kill you most")} <small className="muted">{t("At least {n} games against", { n: min })}</small>
          </h3>
          <DataTable columns={columns} rows={rows} initialSort={{ key: "perGame", desc: true }} searchKey="champion" searchLabel={t("Find a champion")} />
        </>
      )}
    </>
  );
}

/** Your record by the champion classes on each team (Nico 2026-12-10, idea 3: teammate types you win with). */
function Makeup({ h }: { h: History }) {
  const t = useT("stats");
  const [dict, setDict] = useState<Names | null>(null);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  const m = useMemo(() => (dict?.classes ? teamMakeup(h.games, h.puuid, (id) => dict.classes![id]) : null), [h, dict]);
  if (!m || !dict?.classInfo) return null;
  const against = new Map(m.enemies.map((r) => [r.cls, r]));
  const columns: Column[] = [
    { key: "cls", label: t("Class"), format: "tags", tags: dict.classInfo, sortable: false },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games with"), format: "int", phone: "hide" },
    { key: "winRate", label: t("Win rate with"), format: "pct" },
    { key: "gap", label: t("vs without"), format: "pts", hint: t("Your win rate with this class on your team, minus your games without it") },
    { key: "enemyRate", label: t("Win rate against"), format: "pct" },
    { key: "enemyGap", label: t("vs not facing"), format: "pts", hint: t("Your win rate against this class, minus your games without it on the other team") },
  ];
  const rows: Row[] = m.allies.map((r) => {
    const e = against.get(r.cls);
    return {
      cls: r.cls,
      deepScore: r.deepScore,
      edge: r.edge,
      games: r.n,
      winRate: r.w / r.n,
      gap: r.gap,
      enemyRate: e ? e.w / e.n : null,
      enemyGap: e ? e.gap : null,
    };
  });
  return (
    <>
      <h3 className="app-stats-head">{t("Team makeup")}</h3>
      <DataTable columns={columns} rows={rows} initialSort={{ key: "deepScore", desc: true }} />
    </>
  );
}

/** Hall of fame, fun facts and badges (Nico 2026-12-10: "fun stats ... as many ideas as you can think of"). */
/** Ability cast leaderboards (Nico 2026-12-17): lifetime casts by key, skillshots, pings, time dead, then your
 * champions by casts per minute. Only games saved with cast counts. */
function Casts({ c, games }: { c: NonNullable<ReturnType<typeof castBoard>>; games: number }) {
  const t = useT("stats");
  // both orders (Nico 2026-12-17): most played first, like every profile table, or the leaderboard by casts per minute
  const [order, setOrder] = useState<"games" | "perMin">("games");
  const hm = (secs: number) => t("{h} h {m} min", { h: Math.floor(secs / 3600), m: Math.floor((secs % 3600) / 60) });
  const tiles: [string, string, string, string?][] = [
    ["✨", t("Ability casts"), c.total.toLocaleString(), t("{n} per minute", { n: c.perMin.toFixed(1) })],
    ["⌨️", "Q / W / E / R", c.keys.map((v) => v.toLocaleString()).join(" / "), t("Casts of each ability")],
    ["⚡", t("Summoner spells"), c.summoners.toLocaleString()],
    ["🎯", t("Skillshots hit"), c.skillshotsHit.toLocaleString(), t("{n} dodged", { n: c.dodged.toLocaleString() })],
    ["📣", t("Pings"), c.pings.toLocaleString()],
    ["⏱️", t("Time dead"), hm(c.dead)],
  ];
  const columns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion" },
    { key: "games", label: t("Games"), format: "int" },
    { key: "perMin", label: t("Casts per minute"), format: "num", hint: t("Q, W, E and R casts per minute played") },
    { key: "q", label: "Q", format: "int", hint: t("Casts per game"), phone: "hide" },
    { key: "w", label: "W", format: "int", hint: t("Casts per game"), phone: "hide" },
    { key: "e", label: "E", format: "int", hint: t("Casts per game"), phone: "hide" },
    { key: "r", label: "R", format: "int", hint: t("Casts per game"), phone: "hide" },
    { key: "best", label: t("Most in a game"), format: "int" },
    { key: "hit", label: t("Skillshots hit"), format: "num", hint: t("Per game"), phone: "hide" },
  ];
  const rows: Row[] = c.champions
    .filter((r) => ALIAS[r.championId])
    .map((r) => ({ champion: ALIAS[r.championId], games: r.games, perMin: r.perMin, q: r.keys[0], w: r.keys[1], e: r.keys[2], r: r.keys[3], best: r.best, hit: r.skillshotsHit }));
  return (
    <>
      <h3 className="app-stats-head">
        {t("Ability casts")}
        {c.games < games && <small className="muted">{` · ${t("from {n} games", { n: c.games.toLocaleString() })}`}</small>}
      </h3>
      <div className="app-stats-grid">
        {tiles.map(([icon, label, value, note]) => (
          <div key={label} className="app-stats-hl" title={note} data-tip={note}>
            <span className="muted">
              <span aria-hidden="true">{icon}</span> {label}
            </span>
            <b>{value}</b>
            {note && <small className="muted">{note}</small>}
          </div>
        ))}
      </div>
      {rows.length > 0 && (
        <>
          <div className="seg app-stats-scope" role="group" aria-label={t("Ability casts")}>
            <button type="button" aria-pressed={order === "games"} onClick={() => setOrder("games")}>
              {t("Games")}
            </button>
            <button type="button" aria-pressed={order === "perMin"} onClick={() => setOrder("perMin")}>
              {t("Casts per minute")}
            </button>
          </div>
          <DataTable key={order} columns={columns} rows={rows} initialSort={{ key: order, desc: true }} pageSize={10} searchKey="champion" searchLabel={t("Find a champion")} />
        </>
      )}
    </>
  );
}

function Fun({ h }: { h: History }) {
  const href = useHref();
  const t = useT("stats");
  const names = useNames();
  const lang = useLang();
  const recs = useMemo(() => records(h.games, h.puuid), [h]);
  const f = useMemo(() => funFacts(h.games, h.puuid), [h]);
  const b = useMemo(() => badges(h.games, h.puuid), [h]);
  const life = useMemo(() => lifetime(h.games, h.puuid), [h]);
  const cast = useMemo(() => castBoard(h.games, h.puuid), [h]);
  const [dict, setDict] = useState<Names | null>(null);
  useEffect(() => {
    let live = true;
    loadNames().then((d) => live && setDict(d));
    return () => {
      live = false;
    };
  }, []);
  if (!f) return null;
  const champ = (id: number) => names("champions", ALIAS[id] ?? "", NAMES[ALIAS[id]] ?? "");
  const date = (ms: number) => new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : lang, { month: "short", day: "numeric", year: "numeric" });
  const show = (v: number, k: "int" | "num2" | "time") => (k === "time" ? mmss(v) : k === "num2" ? v.toFixed(2) : Math.round(v).toLocaleString());
  const rate = h.games.length ? summary(h.games, h.puuid, () => "")!.wins / f.games : 0;
  const vs = (r: number) => ptsText((r - rate) * 100);
  const facts: { icon: string; label: string; value: string; note?: string; hint?: string; good?: boolean | null }[] = [];
  if (f.firstBlood !== null) facts.push({ icon: "🩸", label: t("First blood"), value: pct(f.firstBlood), hint: t("Games where you got the first kill") });
  if (f.firstDeath !== null) facts.push({ icon: "🎯", label: t("First to die"), value: pct(f.firstDeath), hint: t("Games where you were the first death") });
  if (f.revenge !== null) facts.push({ icon: "⚔️", label: t("Revenge"), value: pct(f.revenge), hint: t("Deaths you paid back by killing your killer within 90 s") });
  if (f.firstDeathAt !== null) facts.push({ icon: "⏱️", label: t("First death at"), value: mmss(f.firstDeathAt), hint: t("Average time of your first death") });
  facts.push({ icon: "🛡️", label: t("Deathless games"), value: f.deathless.toLocaleString() });
  if (ALIAS[f.loyal.championId] && f.loyal.n > 1) facts.push({ icon: "❤️", label: t("Longest run on one champion"), value: `${f.loyal.n}×`, note: champ(f.loyal.championId) });
  facts.push({ icon: "🎲", label: t("Champions played"), value: f.variety.toLocaleString(), note: t("{n} games per night", { n: f.gamesPerSession.toFixed(1) }) });
  if (f.lateNight && f.lateNight.n >= 5) facts.push({ icon: "🦉", label: t("Late night (midnight–5 AM)"), value: pct(f.lateNight.rate), note: `${vs(f.lateNight.rate)} · ${t("{n} games", { n: f.lateNight.n })}`, good: f.lateNight.rate >= rate });
  if (f.lastGame && f.lastGame.n >= 5) facts.push({ icon: "🌙", label: t("Last game of the night"), value: pct(f.lastGame.rate), note: vs(f.lastGame.rate), hint: t("Your win rate in the last game before a break of an hour or more"), good: f.lastGame.rate >= rate });
  if (f.comeback && f.comeback.n >= 5) facts.push({ icon: "🔥", label: t("Comebacks"), value: pct(f.comeback.rate), note: t("{n} games behind at 10 min", { n: f.comeback.n }), hint: t("Games you won after your team was behind on kills at 10 minutes"), good: null });
  if (f.bigComeback && f.bigComeback.n >= 5) facts.push({ icon: "🎢", label: t("Big comebacks"), value: pct(f.bigComeback.rate), note: t("{n} games 5+ kills behind", { n: f.bigComeback.n }), hint: t("Games you won after your team was 5 or more kills behind at any point"), good: null });
  if (f.throws && f.throws.n >= 5) facts.push({ icon: "🫠", label: t("Throws"), value: pct(f.throws.rate), note: t("{n} games 5+ kills ahead", { n: f.throws.n }), hint: t("Games you lost after your team was 5 or more kills ahead at any point"), good: null });
  if (f.tilt && f.tilt.afterLoss.n >= 5 && f.tilt.afterWin.n >= 5) facts.push({ icon: "🧊", label: t("After a loss"), value: pct(f.tilt.afterLoss.rate), note: t("{wr} after a win", { wr: pct(f.tilt.afterWin.rate) }), hint: t("Your win rate in the next game of a session after a loss, against after a win"), good: f.tilt.afterLoss.rate >= f.tilt.afterWin.rate });
  if (f.fastestTriple) facts.push({ icon: "⚡", label: t("Fastest triple"), value: t("{s} s", { s: f.fastestTriple.secs < 1 ? "<1" : Math.round(f.fastestTriple.secs) }), note: ALIAS[f.fastestTriple.championId] ? champ(f.fastestTriple.championId) : undefined, hint: t("Shortest time you took to get three kills in a game") });
  if (f.clutch && f.clutch.kills > 0) facts.push({ icon: "⏳", label: t("Clutch kills"), value: pct(f.clutch.rate), note: t("{n} kills", { n: f.clutch.kills }), hint: t("Share of your kills in won games that came in the last 2 minutes") });
  // Year-in-review additions (Nico 2026-12-17): damage by type, surrenders, summoner spells.
  if (life?.mix) {
    const parts = [
      ["physical", t("physical"), life.mix.physical],
      ["magic", t("magic"), life.mix.magic],
      ["true", t("true"), life.mix.true],
    ] as const;
    const [top, ...rest] = [...parts].sort((a, b) => b[2] - a[2]);
    facts.push({ icon: "💥", label: t("Damage mix"), value: `${pct(top[2])} ${top[1]}`, note: rest.map((r) => `${pct(r[2])} ${r[1]}`).join(" · "), hint: t("Your damage to champions by type, over the games that record it") });
  }
  if (life?.surrenders && life.surrenders.games >= 5) {
    const sv = life.surrenders;
    facts.push({ icon: "🏳️", label: t("Ended by surrender"), value: pct((sv.theyGaveUp + sv.youGaveUp) / sv.games), note: t("{a} times they gave up · {b} times your team did", { a: sv.theyGaveUp, b: sv.youGaveUp }), hint: t("Games that ended in a surrender vote, over the games that record it") });
  }
  if (life?.spells && life.spells.games >= 5) {
    const sp = life.spells;
    const nm = (id: number) => dict?.spells?.[id]?.name ?? t("Spell {id}", { id });
    const [first, ...more] = sp.list;
    facts.push({ icon: "✨", label: t("Favourite spell"), value: `${nm(first.id)} ${pct(first.n / sp.games)}`, note: more.slice(0, 2).map((x) => `${nm(x.id)} ${pct(x.n / sp.games)}`).join(" · "), hint: t("Summoner spells by share of games taken, over the games that record them") });
  }
  const totals: [string, string, string, string?][] = life
    ? ([
        ["⚔️", t("Kills"), life.kills.toLocaleString()],
        ["💀", t("Deaths"), life.deaths.toLocaleString()],
        ["🤝", t("Assists"), life.assists.toLocaleString()],
        ["🔥", t("Damage to champions"), life.damage.toLocaleString()],
        ["🛡️", t("Damage taken"), life.taken.toLocaleString()],
        ["💚", t("Healing"), life.healing.toLocaleString()],
        ...(life.known
          ? ([
              ["💰", t("Gold earned"), life.gold.toLocaleString()],
              ["🧱", t("Damage mitigated"), life.mitigated.toLocaleString()],
              ["🌀", t("Crowd control"), t("{h} h {m} min", { h: Math.floor(life.cc / 3600), m: Math.floor((life.cc % 3600) / 60) }), t("Time you held enemies in crowd control")],
              ["🗼", t("Turrets destroyed"), life.turrets.toLocaleString()],
              ["🎯", t("Multi-kills"), life.multi.map((v) => v.toLocaleString()).join(" / "), t("Double / triple / quadra / penta kills")],
            ] as [string, string, string, string?][])
          : []),
      ] as [string, string, string, string?][])
    : [];
  const done = b.filter((x) => x.done).length;
  return (
    <>
      {totals.length > 0 && life && (
        <>
          <h3 className="app-stats-head">
            {t("Totals")}
            {life.known > 0 && life.known < life.games && <small className="muted">{` · ${t("gold, mitigation, crowd control, turrets and multi-kills from {n} games", { n: life.known.toLocaleString() })}`}</small>}
          </h3>
          <div className="app-stats-grid">
            {totals.map(([icon, label, value, hint]) => (
              <div key={label} className="app-stats-hl" title={hint} data-tip={hint}>
                <span className="muted">
                  <span aria-hidden="true">{icon}</span> {label}
                </span>
                <b>{value}</b>
              </div>
            ))}
          </div>
        </>
      )}
      {cast && <Casts c={cast} games={life?.games ?? cast.games} />}
      {recs.length > 0 && (
        <>
          <h3 className="app-stats-head">{t("Hall of fame")}</h3>
          <div className="app-stats-grid">
            {recs.map((r) => (
              <Link key={r.label} href={href(`game=${r.game.id}`)} scroll={false} className={`app-stats-hl app-stats-record ${r.game.win ? "win" : "loss"}`} title={`${champ(r.game.championId)} · ${date(r.game.played)} · ${r.game.win ? t("Win") : t("Loss")}`} data-tip={`${champ(r.game.championId)} · ${date(r.game.played)} · ${r.game.win ? t("Win") : t("Loss")}`}>
                <span className="muted">{t(r.label)}</span>
                <b>{show(r.value, r.shown)}</b>
                <span className="app-stats-record-game">
                  {ALIAS[r.game.championId] && <img src={`/icons/champions/${ALIAS[r.game.championId]}.webp`} alt="" width={20} height={20} loading="lazy" />}
                  <small className="muted">{date(r.game.played)}</small>
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
      <h3 className="app-stats-head">{t("Fun facts")}</h3>
      <div className="app-stats-grid">
        {facts.map((x) => (
          <div key={x.label} className="app-stats-hl" title={x.hint}>
            <span className="muted">
              <span aria-hidden="true">{x.icon}</span> {x.label}
            </span>
            <b className={x.good === true ? "wr-high" : x.good === false ? "wr-low" : undefined}>{x.value}</b>
            {x.note && <small className="muted">{x.note}</small>}
          </div>
        ))}
      </div>
      <h3 className="app-stats-head">
        {t("Badges")} <small className="muted">{`${done}/${b.length}`}</small>
      </h3>
      <div className="app-stats-grid app-stats-badges">
        {b.map((x) => (
          <div key={x.name} className={`app-stats-hl app-stats-badge${x.done ? " done" : ""}`} title={t(x.how)}>
            <span>
              <span aria-hidden="true">{x.done ? "🏅" : "🔒"}</span> {t(x.name)}
            </span>
            <small className="muted">{t(x.how)}</small>
            {!x.done && (
              <span className="app-stats-progress" role="progressbar" aria-valuemin={0} aria-valuemax={x.need} aria-valuenow={x.have}>
                <span style={{ width: `${(x.have / x.need) * 100}%` }} />
              </span>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/** Fun teammate facts: lucky charm, jinx, who carries you, the kill race, your bodyguard and your favourite squad. */
function MateFun({ h }: { h: History }) {
  const t = useT("stats");
  const href = useHref();
  const m = useMemo(() => mateFun(h.games, h.puuid), [h]);
  if (!m) return null;
  type Card = { icon: string; label: string; who: { key: string; name: string } | null; value: string; hint: string };
  const cards: Card[] = [
    m.lucky && { icon: "🍀", label: t("Lucky charm"), who: m.lucky, value: pct(m.lucky.w / m.lucky.n), hint: t("Best win rate together (5+ games)") },
    m.jinx && m.jinx.key !== m.lucky?.key && { icon: "🐈‍⬛", label: t("Jinx"), who: m.jinx, value: pct(m.jinx.w / m.jinx.n), hint: t("Worst win rate together (5+ games)") },
    m.outDamages && { icon: "💪", label: t("Carries you"), who: m.outDamages, value: pct(m.outDamages.outDmg), hint: t("Out-damages you most often") },
    m.killRace && { icon: "🏁", label: t("Kill race"), who: m.killRace, value: pct(m.killRace.outKills), hint: t("Gets more kills than you most often") },
    m.bodyguard && m.bodyguard.guard !== null && { icon: "🛡️", label: t("Bodyguard"), who: m.bodyguard, value: pct(m.bodyguard.guard), hint: t("Kills the enemy who just killed you, within 10 s") },
  ].filter(Boolean) as Card[];
  return (
    <div className="app-stats-grid">
      {cards.map((c) => (
        <Link key={c.label} className="app-stats-hl" href={href(`ally=${encodeURIComponent(c.who!.key)}`)} scroll={false} title={c.hint} data-tip={c.hint}>
          <span className="muted">
            <span aria-hidden="true">{c.icon}</span> {c.label}
          </span>
          <span className="app-stats-mate-name">{c.who!.name}</span>
          <b>{c.value}</b>
        </Link>
      ))}
      {m.squad && (
        <div className="app-stats-hl" title={t("The same friends together most often (3+ games)")}>
          <span className="muted">
            <span aria-hidden="true">👥</span> {t("Favourite squad")}
          </span>
          <span className="app-stats-mate-name">{m.squad.names.join(", ")}</span>
          <b className={wrClass(m.squad.w / m.squad.n)}>
            {pct(m.squad.w / m.squad.n)} <small className="muted">{`${m.squad.w}–${m.squad.n - m.squad.w}`}</small>
          </b>
        </div>
      )}
    </div>
  );
}

/** Teammates you met at least twice, most games together first (a one-off random teammate says little). */
function Allies({ h }: { h: History }) {
  const href = useHref();
  const t = useT("stats");
  const a = useMemo(() => allies(h.games, h.puuid), [h]);
  if (!a?.rows.length) return null;
  const columns: Column[] = [
    { key: "player", label: t("Player"), format: "text", hrefKey: "open" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games together"), format: "int" },
    { key: "winRate", label: t("Win rate together"), format: "pct" },
    { key: "main", label: t("Their champions"), format: "champion-icon", sortable: false },
    { key: "kda", label: t("Their KDA"), format: "num2", phone: "hide" },
    { key: "damage", label: t("Their damage"), format: "int", phone: "hide" },
  ];
  const rows: Row[] = a.rows.map((r) => ({
    player: r.name,
    open: href(`ally=${encodeURIComponent(r.key)}`),
    deepScore: r.deepScore,
    edge: r.edge,
    games: r.n,
    winRate: r.w / r.n,
    main: ALIAS[r.champs[0]] ?? "",
    kda: r.kda,
    damage: r.damage,
    last: r.last,
  }));
  return (
    <>
      <h3 className="app-stats-head">
        {t("Teammates")}{" "}
        <small className="muted" title={t("Only from games you played together, saved in your own history.")}>
          {t("{n} players met once not shown", { n: a.once.toLocaleString() })}
        </small>
      </h3>
      <MateFun h={h} />
      <DataTable columns={columns} rows={rows} initialSort={{ key: "games", desc: true }} pageSize={10} searchKey="player" searchLabel={t("Find a player")} />
    </>
  );
}

function Form({ games, label }: { games: { id?: number; win: boolean; champ: string }[]; label: string }) {
  const t = useT("stats");
  const href = useHref();
  return (
    <div className="app-stats-recent" aria-label={label}>
      {games.map((g, i) => {
        const img = g.champ && <img src={`/icons/champions/${g.champ}.webp`} alt="" width={28} height={28} loading="lazy" />;
        return g.id ? (
          <Link key={i} href={href(`game=${g.id}`)} scroll={false} className={g.win ? "win" : "loss"} title={g.win ? t("Win") : t("Loss")} data-tip={g.win ? t("Win") : t("Loss")}>
            {img}
          </Link>
        ) : (
          <span key={i} className={g.win ? "win" : "loss"} title={g.win ? t("Win") : t("Loss")}>
            {img}
          </span>
        );
      })}
    </div>
  );
}

let namesCache: Promise<Names | null> | null = null;
const loadNames = () =>
  (namesCache ??= fetch("/data/game-names.json")
    .then((r) => (r.ok ? (r.json() as Promise<Names>) : null))
    .catch(() => null));

function ChampionView({ h, alias, id }: { h: History; alias: string; id: number }) {
  const href = useHref();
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

  const s = useMemo(
    () => championStats(h.games, h.puuid, id, (item) => !!dict?.items[item] && TIER_LABEL[dict.items[item].tier ?? "legendary"] !== undefined, (item) => dict?.items[item]?.tier ?? "legendary"),
    [h, id, dict],
  );
  const [tierPick, setTierPick] = useState<string | null>(null);
  const name = names("champions", alias, NAMES[alias] ?? alias);
  const back = (
    <Link className="inline-link app-stats-back" href={href()} scroll={false}>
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
    { key: "picks", label: t("Picks"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  const augRows: Row[] = s.augments.map((a) => ({ id: a.id, augment: dict?.augments[a.id] ?? t("Augment {id}", { id: a.id }), deepScore: a.deepScore, edge: a.edge, picks: a.n, winRate: a.w / a.n }));
  const itemColumns: Column[] = [
    { key: "item", label: t("Item"), format: "item" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "picks", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  // Items by tier (Nico 2026-12-11: "so legendaries aren't being compared to epic components"): one tier at a time,
  // each scored against its own tier, legendaries first.
  const tiers = Object.keys(TIER_LABEL).filter((k) => s.items.some((i) => i.tier === k));
  const tier = tierPick && tiers.includes(tierPick) ? tierPick : tiers[0];
  const itemRows: Row[] = s.items
    .filter((i) => i.tier === tier)
    .map((i) => ({ id: i.id, item: itemName(i.id), icon: itemIcon(i.id), deepScore: i.deepScore, edge: i.edge, picks: i.n, winRate: i.w / i.n }));
  const gameColumns: Column[] = [
    { key: "date", label: t("Date"), format: "text", sortKey: "played", hrefKey: "open" },
    { key: "result", label: t("Result"), format: "text", sortKey: "won" },
    { key: "kda", label: t("K / D / A"), format: "text", sortKey: "kdaRatio" },
    { key: "play", label: t("Play"), format: "pts", hint: t(PLAY_HELP) },
    { key: "damage", label: t("Damage"), format: "int", phone: "hide" },
    { key: "length", label: t("Length"), format: "text", sortKey: "duration", phone: "hide" },
    { key: "items", label: t("Items"), format: "items", sortable: false, phone: "hide" },
  ];
  const gameRows: Row[] = s.list.map((g) => ({
    id: g.id,
    open: href(`game=${g.id}`),
    date: date(g.played),
    played: g.played,
    result: t(g.win ? "Win" : "Loss"),
    won: g.win ? 1 : 0,
    kda: `${g.kills} / ${g.deaths} / ${g.assists}`,
    kdaRatio: (g.kills + g.assists) / Math.max(1, g.deaths),
    play: g.play === null ? null : playPts(g.play - s.playMean),
    damage: g.damage,
    length: mmss(g.duration),
    duration: g.duration,
    items: g.items.map(itemName).join("|"),
    icon: g.items.map(itemIcon).join("|"),
    href: g.items.map(() => "").join("|"),
  }));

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
        {s.play !== null && (
          <div title={t(PLAY_HELP)}>
            <b className={s.play - s.playMean > 0.08 ? "wr-high" : s.play - s.playMean < -0.08 ? "wr-low" : ""}>{ptsText(playPts(s.play - s.playMean) * 100)}</b>
            <span>
              {t("Play")} · {t("pts vs your usual game")}
            </span>
          </div>
        )}
        <div>
          <b>{mmss(s.duration)}</b>
          <span>
            {t("Game length")} · {t("average")}
          </span>
        </div>
      </div>
      <Radar h={h} id={id} />
      {augRows.length > 0 && (
        <>
          <h3 className="app-stats-head">{t("Augments")}</h3>
          <DataTable columns={augColumns} rows={augRows} initialSort={{ key: "picks", desc: true }} />
        </>
      )}
      {s.items.length > 0 && (
        <>
          <h3 className="app-stats-head">
            {t("Items")} <small className="muted">{t("In your final items")}</small>
          </h3>
          {tiers.length > 1 && (
            <div className="seg app-stats-scope" role="group" aria-label={t("Items")}>
              {tiers.map((k) => (
                <button key={k} type="button" aria-pressed={k === tier} onClick={() => setTierPick(k)}>
                  {t(TIER_LABEL[k])}
                </button>
              ))}
            </div>
          )}
          <DataTable key={tier} columns={itemColumns} rows={itemRows} initialSort={{ key: "picks", desc: true }} />
        </>
      )}
      <h3 className="app-stats-head">{t("Games")}</h3>
      <DataTable columns={gameColumns} rows={gameRows} initialSort={{ key: "played", desc: true }} />
    </div>
  );
}

function AllyView({ h, allyKey }: { h: History; allyKey: string }) {
  const href = useHref();
  const t = useT("stats");
  const names = useNames();
  const lang = useLang();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }, [allyKey]);
  const s = useMemo(() => allyStats(h.games, h.puuid, allyKey), [h, allyKey]);
  const back = (
    <Link className="inline-link app-stats-back" href={href()} scroll={false}>
      ← {t("Back to My Stats")}
    </Link>
  );
  if (!s) {
    return (
      <div className="app-stats" ref={box}>
        {back}
      </div>
    );
  }
  const champName = (id: number) => names("champions", ALIAS[id] ?? "", NAMES[ALIAS[id]] ?? "");
  const date = (ms: number) => new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : lang, { month: "short", day: "numeric", ...(new Date(ms).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  const rate = s.wins / s.games;
  const champColumns: Column[] = [
    { key: "champion", label: t("Champion"), format: "champion" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  const champRows = (list: { key: number; n: number; w: number; deepScore: number; edge: number }[], open: boolean): Row[] =>
    list
      .filter((c) => ALIAS[c.key])
      .map((c) => ({ champion: ALIAS[c.key], ...(open && { open: href(`champ=${ALIAS[c.key]}`) }), deepScore: c.deepScore, edge: c.edge, games: c.n, winRate: c.w / c.n }));
  const duoColumns: Column[] = [
    { key: "duo", label: t("Duos"), format: "text" },
    { key: "deepScore", label: "DeepScore", format: "deepscore", hint: MY_DEEPSCORE_HELP },
    { key: "games", label: t("Games"), format: "int" },
    { key: "winRate", label: t("Win rate"), format: "pct" },
  ];
  const duoRows: Row[] = s.duos.map((d) => {
    const [a, b] = d.key.split("-").map(Number);
    return { duo: `${champName(a)} + ${champName(b) || "?"}`, deepScore: d.deepScore, edge: d.edge, games: d.n, winRate: d.w / d.n };
  });
  const gameColumns: Column[] = [
    { key: "date", label: t("Date"), format: "text", sortKey: "played", hrefKey: "open" },
    { key: "result", label: t("Result"), format: "text", sortKey: "won" },
    { key: "mine", label: t("Champion"), format: "champion-icon", sortable: false },
    { key: "kda", label: t("K / D / A"), format: "text", sortKey: "kdaRatio" },
    { key: "theirs", label: t("Their champions"), format: "champion-icon", sortable: false },
    { key: "theirKda", label: t("Their KDA"), format: "text", sortable: false, phone: "hide" },
    { key: "length", label: t("Length"), format: "text", sortKey: "duration", phone: "hide" },
  ];
  const gameRows: Row[] = s.list.map((g) => ({
    id: g.id,
    open: href(`game=${g.id}`),
    date: date(g.played),
    played: g.played,
    result: t(g.win ? "Win" : "Loss"),
    won: g.win ? 1 : 0,
    mine: ALIAS[g.mine] ?? "",
    kda: `${g.kills} / ${g.deaths} / ${g.assists}`,
    kdaRatio: (g.kills + g.assists) / Math.max(1, g.deaths),
    theirs: ALIAS[g.theirs] ?? "",
    theirKda: g.theirKda,
    length: mmss(g.duration),
    duration: g.duration,
  }));
  const form = s.list.slice(0, 20).map((g) => ({ win: g.win, champ: ALIAS[g.theirs] ?? "" }));
  const formWins = form.filter((g) => g.win).length;
  return (
    <div className="app-stats app-stats-champ" ref={box}>
      {back}
      <div className="app-stats-champ-head">
        <span className="acct-avatar" aria-hidden="true">
          {s.name.slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h3>{s.name}</h3>
          <p className="acct-hint">
            {t(s.games === 1 ? "1 game together" : "{n} games together", { n: s.games.toLocaleString() })} · {t("{w} W · {l} L", { w: s.wins, l: s.games - s.wins })} ·{" "}
            <LocalDate iso={new Date(s.first).toISOString()} /> – <LocalDate iso={new Date(s.last).toISOString()} />
          </p>
          <p className="acct-hint">{t("Only from games you played together, saved in your own history.")}</p>
        </div>
      </div>
      <div className="stat-row">
        <div>
          <b className={wrClass(rate)}>{pct(rate)}</b>
          <span>
            {t("Win rate together")}
            {s.otherRate !== null && <> · {t("{wr} in your other games", { wr: pct(s.otherRate) })}</>}
          </span>
        </div>
        <div>
          <b>{s.theirKda.toFixed(2)}</b>
          <span>
            {t("Their KDA")} · {s.theirKills.toFixed(1)} / {s.theirDeaths.toFixed(1)} / {s.theirAssists.toFixed(1)}
          </span>
        </div>
        <div>
          <b>{s.myKda.toFixed(2)}</b>
          <span>
            {t("Your KDA with them")} · {t("{kda} in all your games", { kda: s.myKdaAll.toFixed(2) })}
          </span>
        </div>
        <div>
          <b>{s.theirDamage.toLocaleString()}</b>
          <span>
            {t("Their damage per game")} · {t("Out-damaged you")} {pct(s.outDamaged)}
          </span>
        </div>
      </div>
      <h3 className="app-stats-head">
        {t("Recent games together")} <small className="muted">{`${formWins}–${form.length - formWins}`}</small>
      </h3>
      <Form games={form} label={t("Their champions, newest first")} />
      <h3 className="app-stats-head">{t("Their champions")}</h3>
      <DataTable columns={champColumns} rows={champRows(s.theirs, false)} initialSort={{ key: "games", desc: true }} pageSize={10} />
      <h3 className="app-stats-head">{t("Your champions with them")}</h3>
      <DataTable columns={champColumns.map((c) => (c.key === "champion" ? { ...c, hrefKey: "open" } : c))} rows={champRows(s.mine, true)} initialSort={{ key: "games", desc: true }} pageSize={10} />
      {duoRows.length > 1 && (
        <>
          <h3 className="app-stats-head">
            {t("Duos")} <small className="muted">{t("Your champion + theirs")}</small>
          </h3>
          <DataTable columns={duoColumns} rows={duoRows} initialSort={{ key: "games", desc: true }} pageSize={10} />
        </>
      )}
      <h3 className="app-stats-head">{t("Games together")}</h3>
      <DataTable columns={gameColumns} rows={gameRows} initialSort={{ key: "played", desc: true }} pageSize={10} />
    </div>
  );
}
