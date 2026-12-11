"use client";

import { useEffect, useState } from "react";
import type { AdviceCard, AdviceNames, AugCall, ItemCall, Side } from "@/lib/advice-scorecard";
import { LocalDate, useT } from "./I18n";

// "App vs you" on the owner's My Stats (Nico 2026-12-10, "measure the app against you"; lib/advice-scorecard.ts).
// Icons, colour and hover over text (Nico 2026-12-05): each kind of decision is one row with how often he followed
// the app and a bar for whose pick the players' data backs when he didn't (left = the app, right = him), the 95% noise
// band shaded; the details are in each row's hover. Then the biggest calls either way, as icons.

type Edge = Side["edge"];
const SPAN = 6; // the bar runs from 6 win-rate points for the app to 6 for you

const pts = (x: number) => `${x > 0 ? "+" : ""}${x.toFixed(1)}`;
const pos = (x: number) => `${50 + (Math.max(-SPAN, Math.min(SPAN, x)) / SPAN) * 50}%`;
const backs = (e: Edge) => (!e ? "none" : e.lo > 0 ? "you" : e.hi < 0 ? "app" : "even");

function EdgeBar({ e, title }: { e: Edge; title: string }) {
  if (!e) return <span className="adv-bar adv-none" title={title} />;
  return (
    <span className={`adv-bar adv-${backs(e)}`} title={title} role="img" aria-label={title}>
      <span className="adv-band" style={{ left: pos(e.lo), width: `calc(${pos(e.hi)} - ${pos(e.lo)})` }} />
      <span className="adv-dot" style={{ left: pos(e.mean) }} />
    </span>
  );
}

function Row({ label, s, followed, hint }: { label: string; s: Side; followed?: [number, number]; hint: string }) {
  const t = useT("stats");
  const e = s.edge;
  const who = backs(e);
  const verdict =
    who === "you" ? t("the data backs you") : who === "app" ? t("the data backs the app") : who === "even" ? t("too close to call") : t("no data yet");
  const title = e
    ? `${hint}: ${verdict}, ${pts(e.mean)} ${t("win-rate points")} (${pts(e.lo)} ${t("to")} ${pts(e.hi)}) ${t("over")} ${e.n}. ${t("You")} ${s.you_right} · ${t("App")} ${s.app_right} · ${t("close")} ${s.too_close}`
    : `${hint}: ${verdict}`;
  return (
    <div className="adv-row">
      <span className="adv-label">{label}</span>
      <span className="adv-follow" title={t("How often you did what the app said")}>
        {followed ? `${Math.round((100 * followed[0]) / Math.max(1, followed[1]))}%` : s.n}
        <small>{followed ? `${followed[0]}/${followed[1]}` : t("times")}</small>
      </span>
      <EdgeBar e={e} title={title} />
      <span className="adv-tally" title={title}>
        <b className="adv-you">{s.you_right}</b>
        <b className="adv-app">{s.app_right}</b>
        <b className="adv-close">{s.too_close}</b>
      </span>
    </div>
  );
}

function Call({ c, names }: { c: AugCall | ItemCall; names: AdviceNames }) {
  const t = useT("stats");
  const aug = "pick" in c;
  const mine = aug ? c.pick : c.bought;
  const icon = (id: number) => (aug ? `/icons/augments/${id}.webp` : names.item[String(id)]?.icon);
  const name = (id: number) => (aug ? names.aug[String(id)] : names.item[String(id)]?.name) ?? String(id);
  const title = `${c.champ ?? ""}: ${name(mine)} ${t("over the app's")} ${name(c.app)}, ${pts(c.gap[0])} ± ${(1.96 * c.gap[1]).toFixed(1)} ${t("win-rate points")}`;
  const img = (id: number, cls: string) => {
    const src = icon(id);
    // eslint-disable-next-line @next/next/no-img-element
    return src ? <img className={cls} src={src} alt={name(id)} width={28} height={28} loading="lazy" /> : <span className={cls}>{name(id)}</span>;
  };
  return (
    <li className="adv-call" title={title}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {c.champ && <img className="adv-champ" src={`/icons/champions/${c.champ}.webp`} alt={c.champ} width={28} height={28} loading="lazy" />}
      {img(mine, "adv-mine")}
      <span className="adv-over" aria-hidden>
        ›
      </span>
      {img(c.app, "adv-theirs")}
      <span className={c.gap[0] > 0 ? "adv-gap adv-you" : "adv-gap adv-app"}>{pts(c.gap[0])}</span>
    </li>
  );
}

export default function AdviceScorecard() {
  const t = useT("stats");
  const [d, setD] = useState<{ card: AdviceCard; names: AdviceNames } | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/advice", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && setD(j?.card ? j : null))
      .catch(() => live && setD(null));
    return () => {
      live = false;
    };
  }, []);

  if (!d) return null;
  const { card, names } = d;
  const r = card.rerolls;
  const res = card.results;
  const you = [...(card.you_right?.augs ?? []), ...(card.you_right?.items ?? [])].slice(0, 6);
  const app = [...(card.app_right?.augs ?? []), ...(card.app_right?.items ?? [])].slice(0, 6);
  const tile = (o: AdviceCard["results"]["followed_all"], label: string) =>
    o?.games ? (
      <div title={o.win_ci ? `${t("95% range")} ${o.win_ci[0]}–${o.win_ci[1]}% · ${t("damage place")} ${o.dmg_rank ?? "-"}` : undefined}>
        <b>{`${o.wins}–${o.games - o.wins}`}</b>
        <span>{label}</span>
      </div>
    ) : null;
  return (
    <div className="app-stats adv">
      <h3 className="app-stats-head">
        {t("App vs you")}{" "}
        <small className="muted">
          {card.games} {t("games")}
          {card.last_ms ? (
            <>
              {" · "}
              <LocalDate iso={new Date(card.last_ms).toISOString()} />
            </>
          ) : null}
        </small>
      </h3>
      <div className="adv-key" aria-hidden>
        <span />
        <span>{t("Followed")}</span>
        <span className="adv-axis">
          <span className="adv-app">{t("App right")}</span>
          <span className="adv-you">{t("You right")}</span>
        </span>
        <span />
      </div>
      <Row label={t("Augments")} s={card.augments} followed={[card.augments.followed ?? 0, card.augments.n]} hint={t("Augments you picked over the app's")} />
      <Row label={t("Items")} s={card.items} followed={[card.items.followed ?? 0, card.items.n]} hint={t("Finished items you bought over the app's next")} />
      {card.off_path_items && <Row label={`· ${t("off its path")}`} s={card.off_path_items} hint={t("Items the app's path never had")} />}
      {r?.gain_against && (
        <div className="adv-row" title={t("What your rerolls drew over the card they replaced, in win-rate points")}>
          <span className="adv-label">{t("Rerolls")}</span>
          <span className="adv-follow">
            {Math.round((100 * r.marked) / Math.max(1, r.made))}%<small>{`${r.marked}/${r.made}`}</small>
          </span>
          <EdgeBar
            e={r.gain_against}
            title={`${t("Rerolls against the app's advice")} (${r.other_card + r.said_take}): ${pts(r.gain_against.mean)} (${pts(r.gain_against.lo)} ${t("to")} ${pts(r.gain_against.hi)}); ${t("skipped")} ${r.skipped}`}
          />
          <span className="adv-tally" />
        </div>
      )}
      {res && (
        <div className="stat-row adv-results">
          {tile(res.followed_all, t("Followed every augment"))}
          {tile(res.deviated, t("Went your own way"))}
        </div>
      )}
      {card.trend?.length > 1 && (
        <div className="adv-trend" aria-label={t("By week")}>
          {card.trend.slice(-8).map((w) => {
            const e = w.augs?.edge;
            const f = w.augs?.n ? Math.round((100 * (w.augs.followed ?? 0)) / w.augs.n) : null;
            return (
              <span
                key={w.week}
                className={`adv-week adv-${backs(e)}`}
                title={`${t("Week of")} ${w.week}: ${w.games} ${t("games")}, ${t("augments followed")} ${w.augs?.followed ?? 0}/${w.augs?.n ?? 0}${e ? `, ${t("edge")} ${pts(e.mean)} (${pts(e.lo)} ${t("to")} ${pts(e.hi)})` : ""}`}
              >
                <small>{w.week.slice(5)}</small>
                {f !== null ? `${f}%` : "-"}
              </span>
            );
          })}
        </div>
      )}
      {(you.length > 0 || app.length > 0) && (
        <div className="adv-calls">
          <div>
            <h4 className="adv-you">{t("Data backs you")}</h4>
            <ul>{you.map((c, i) => <Call key={i} c={c} names={names} />)}</ul>
          </div>
          <div>
            <h4 className="adv-app">{t("Data backs the app")}</h4>
            <ul>{app.map((c, i) => <Call key={i} c={c} names={names} />)}</ul>
          </div>
        </div>
      )}
    </div>
  );
}
