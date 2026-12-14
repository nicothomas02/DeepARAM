import { T } from "./I18n";
import { dayOf, funnelTotals, type FunnelRow } from "@/lib/funnel";
import { addDays, compare, daysIn, releaseDays, seriesOf, weekdayFactors, WINDOW, type Release, type Series } from "@/lib/release-impact";

// Owner page (/account/edit) only: the visit -> download page -> download -> sharing funnel, and a before/after check
// for every site release day (owner request 2026-12-14). Counts come from lib/visits.ts; releases from
// scripts/releases.mjs at build time.

const SHOWN_RELEASE_DAYS = 20;
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (a: number, b: number) => (b > 0 ? `${((100 * a) / b).toFixed(a / b < 0.1 ? 1 : 0)}%` : "–");
const one = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1));

type Metric = { key: string; label: string; series: Series };

function Steps({ steps }: { steps: { label: string; n: number }[] }) {
  return (
    <div className="funnel-steps">
      {steps.map((s, i) => (
        <div key={s.label} className="funnel-step" data-tip={i ? `${pct(s.n, steps[i - 1].n)}` : undefined}>
          <span className="muted"><T ns="account">{s.label}</T></span>
          <b>{num(s.n)}</b>
          {i > 0 && (
            <small>
              {pct(s.n, steps[i - 1].n)} <T ns="account">of the step before</T>
            </small>
          )}
        </div>
      ))}
    </div>
  );
}

// 28 bars, the 14 days before the release day and the 14 from it; days not counted yet are left empty.
function Bars({ s, day, last }: { s: Series; day: string; last: string }) {
  const W = 168;
  const H = 36;
  const bw = W / (2 * WINDOW);
  const days = Array.from({ length: 2 * WINDOW }, (_, i) => addDays(day, i - WINDOW));
  const counted = new Set(s.start ? daysIn(s, days[0], last).map((d) => d.day) : []);
  const max = Math.max(1, ...days.map((d) => s.counts.get(d) ?? 0));
  return (
    <svg className="funnel-bars" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-hidden="true">
      {days.map((d, i) => {
        if (!counted.has(d)) return null;
        const n = s.counts.get(d) ?? 0;
        const h = Math.max(1, (n / max) * (H - 2));
        return (
          <rect key={d} className={i < WINDOW ? "before" : "after"} x={i * bw + 0.5} y={H - h} width={bw - 1} height={h}>
            <title>{`${d}: ${n}`}</title>
          </rect>
        );
      })}
      <line x1={WINDOW * bw} x2={WINDOW * bw} y1={0} y2={H} className="mark" />
    </svg>
  );
}

function Impact({ m, day, last, factors }: { m: Metric; day: string; last: string; factors: number[] }) {
  const c = compare(m.series, day, last, factors);
  return (
    <div className={`funnel-impact${c.status === "ok" && c.drop ? " drop" : ""}`}>
      <span className="muted"><T ns="account">{m.label}</T></span>
      <Bars s={m.series} day={day} last={last} />
      {c.status === "early" ? (
        <small className="muted"><T ns="account">Not enough data yet</T></small>
      ) : (
        <small data-tip={`± ${one(c.se)}`}>
          <T ns="account" v={{ b: one(c.before), a: one(c.after) }}>{"{b} → {a} a day"}</T>
          {c.drop && (
            <>
              {" · "}
              <b><T ns="account">Clearly lower after</T></b>
            </>
          )}
        </small>
      )}
    </div>
  );
}

export default function SiteFunnel({ hits, sharers, releases, now = new Date() }: { hits: FunnelRow[]; sharers: { day: string; n: number }[]; releases: Release[]; now?: Date }) {
  const today = dayOf(now);
  const last = addDays(today, -1); // the last complete day
  const t = funnelTotals(hits, sharers, addDays(today, -28), today);
  const views = seriesOf(hits.filter((h) => h.kind === "view"));
  const metrics: Metric[] = [
    { key: "views", label: "Page views", series: views },
    // Downloads started being counted with views, so their series starts on the same day even before the first click.
    { key: "downloads", label: "Download clicks", series: seriesOf(hits.filter((h) => h.kind === "download"), views.start) },
    { key: "sharers", label: "New sharers", series: seriesOf(sharers) },
  ];
  const factors = new Map(metrics.map((m) => [m.key, weekdayFactors(m.series, last)]));
  const days = releaseDays(releases).filter((r) => r.day <= today).slice(0, SHOWN_RELEASE_DAYS);
  return (
    <div id="site-funnel" className="acct-grid">
      <section className="card acct-card" style={{ gridColumn: "1 / -1" }}>
        <h2><T ns="account">Visitors, app and sharing</T></h2>
        <p className="acct-hint">
          <T ns="account">
            {"Last 28 days, counted without cookies. Visitors with Do Not Track or Global Privacy Control on, and your own visits, are not counted. New sharers: the first day a player's shared games arrived."}
          </T>
        </p>
        {views.start === null ? (
          <p className="acct-hint"><T ns="account">No visits counted yet. They start with the next visits.</T></p>
        ) : null}
        <Steps
          steps={[
            { label: "Page views", n: t.views },
            { label: "Download page views", n: t.downloadPage },
            { label: "Download clicks", n: t.downloads },
            { label: "New sharers", n: t.sharers },
          ]}
        />
        {t.pages.length > 0 && (
          <div className="research-table-wrap">
            <table className="research-table">
              <thead>
                <tr>
                  <th><T ns="account">Page</T></th>
                  <th><T ns="account">Views</T></th>
                  <th><T ns="account">From search</T></th>
                  <th><T ns="account">From social</T></th>
                  <th><T ns="account">Led to a download</T></th>
                </tr>
              </thead>
              <tbody>
                {t.pages.slice(0, 12).map((p) => (
                  <tr key={p.route}>
                    <td>{p.route}</td>
                    <td>{num(p.views)}</td>
                    <td>{num(p.search)}</td>
                    <td>{num(p.social)}</td>
                    <td>{num(p.downloads)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3><T ns="account">Before and after each release</T></h3>
        <p className="acct-hint">
          <T ns="account">
            {"Each day with site releases: daily counts for the 14 days before against the 14 days from that day, adjusted for the day of the week. Red means clearly lower after (more than two standard errors). Releases on the same day can't be told apart."}
          </T>
        </p>
        <div className="funnel-releases">
          {days.map((r) => (
            <details key={r.day} className="funnel-release">
              <summary>
                <b>{r.day}</b>{" "}
                <span className="muted">
                  <T ns="account" v={{ n: r.titles.length }}>{"{n} changes"}</T>
                </span>
                {metrics.some((m) => {
                  const c = compare(m.series, r.day, last, factors.get(m.key));
                  return c.status === "ok" && c.drop;
                }) && (
                  <span className="funnel-flag">
                    {" · "}
                    <T ns="account">Clearly lower after</T>
                  </span>
                )}
              </summary>
              <div className="funnel-impacts">
                {metrics.map((m) => (
                  <Impact key={m.key} m={m} day={r.day} last={last} factors={factors.get(m.key)!} />
                ))}
              </div>
              <ul className="funnel-titles">
                {r.titles.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
