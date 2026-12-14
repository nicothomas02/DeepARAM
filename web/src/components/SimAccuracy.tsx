import { T } from "./I18n";

// On /account, for the site owner only (Nico 2026-11-30): the simulator's weekly accuracy against real games, so drift
// shows as fixes land. Data: simulator/analysis/accuracy-weekly.json, one point a week from
// .github/workflows/simulator-accuracy.yml (simulator/tools/validation.py weekly). The page reads it at build time.

export type AccuracyPoint = {
  date: string;
  commit: string | null;
  patch: string;
  n: number;
  spearman: number;
  ci95: [number, number] | null;
  role_adjusted: number;
  mae_points: number;
  taken: number | null;
  // The shared win-rate calibration graded on champions it was not fitted on (simulator/tools/calibration.py).
  win_gap?: {
    direction_agreement: number | null;
    clear_pairs: number;
    error_points: number;
    site_score_direction_agreement: number | null;
    // How often real win rates order the same pairs the same way in an independent sample (earlier patches): the most
    // any predictor could score (simulator/tools/reproducibility.py, Nico 2026-12-05).
    reachable?: { direction_agreement: number | null; clear_pairs: number } | null;
    // How many real games one held-out simulator call is worth, per kind and for all kinds (roadmap M0, Nico 2026-12-11).
    games_worth?: Partial<Record<"item" | "augment" | "core" | "all", GamesWorth>> | null;
  } | null;
};

export type GamesWorth = { games: number; ci95: [number, number] | null; pairs: number };

export type Disagreement = {
  champion: string;
  games: number | null;
  damage_factor: number | null;
  share_off: boolean;
  clear_pairs: number | null;
  wrong_calls: number | null;
  calls_off: boolean;
  worst: { kind: string; key: string; real_points: number; predicted_points: number } | null;
};

// Items and augments the shared calibration misses the same way on many champions, worst first (calibration.json
// option_misses): the owner's weekly questions start from these (Nico 2026-12-01).
export type OptionMiss = {
  kind: string;
  key: string;
  champions: number;
  same_way: number;
  miss_points: number;
  real_points: number;
  predicted_points: number;
  holder_games: number;
};

export type Readiness = {
  ready: boolean;
  checks: { calls: boolean; pairs: boolean; slope: boolean } | null;
  latest: { direction_agreement?: number | null; direction_ci95?: [number, number] | null; clear_pairs?: number | null; calibration_slope?: number | null };
  rule: { calls_low_ci: number; clear_pairs: number; slope: [number, number]; weeks: number };
  status: string;
};

export type AccuracyFile = { points: AccuracyPoint[]; disagreements?: { date: string; rows: Disagreement[]; options?: OptionMiss[] }; ready?: Readiness };

const WEEKS = 12;

const pct = (x: number) => `${Math.round(100 * x)}%`;
const pts = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}`;
const words = (k: string) => k.replace(/_/g, " ");

// Whether the simulator is trusted for choices it makes alone (the overlay's augment advisor waits on it).
function Ready({ r }: { r: Readiness }) {
  const l = r.latest;
  return (
    <p className="acct-hint">
      <strong>{r.ready ? <T ns="account">Ready to lean on</T> : <T ns="account">Not ready to lean on yet</T>}</strong>
      {" · "}
      <T ns="account">{"Augment calls on champions it wasn't fitted on"}</T>
      {": "}
      {l.direction_agreement == null ? "–" : pct(l.direction_agreement)}
      {l.direction_ci95 ? ` (${pct(l.direction_ci95[0])}–${pct(l.direction_ci95[1])})` : ""}
      {l.clear_pairs != null ? `, ${l.clear_pairs} ` : ""}{l.clear_pairs != null && <T ns="account">clear pairs</T>}
      {". "}
      <T ns="account">Ready means</T>{`: ${pct(r.rule.calls_low_ci)}+ `}
      <T ns="account">at the low end of the range, on</T>{` ${r.rule.clear_pairs}+ `}
      <T ns="account">pairs, gap sizes about right, for</T>{` ${r.rule.weeks} `}<T ns="account">weeks in a row</T>
      {r.status === "proposed" ? <> (<T ns="account">proposed</T>)</> : null}.
    </p>
  );
}

// Marks from the roadmap (2026-12-11): the simulator's call starts to help where an option has under ~300 real games,
// and is trusted on thin data at ~1,000.
const WORTH_USEFUL = 300;
const WORTH_TRUSTED = 1000;
const worthText = (w?: GamesWorth) => (w ? `${w.games.toLocaleString("en-US")}${w.ci95 ? ` (${w.ci95[0]}–${w.ci95[1]})` : ""}` : "–");

// The latest week's games-worth per kind of option, against the two marks.
function Worth({ w }: { w: NonNullable<NonNullable<AccuracyPoint["win_gap"]>["games_worth"]> }) {
  const kinds: [keyof typeof w, string][] = [["item", "Items"], ["augment", "Augments"], ["core", "Whole cores"]];
  return (
    <p className="acct-hint">
      <strong><T ns="account">Real games one simulator call is worth</T></strong>
      {": "}
      {kinds.filter(([k]) => w[k]).map(([k, label], i) => (
        <span key={k}>
          {i ? " · " : ""}<T ns="account">{label}</T>{` ${worthText(w[k])}`}
        </span>
      ))}
      {". "}
      <T ns="account">{"How many real games of an option would tell as much about its win-rate lead as the simulator's call does, on champions it was not fitted on (95% range in brackets). Useful on thin data from about"}</T>
      {` ${WORTH_USEFUL.toLocaleString("en-US")}, `}
      <T ns="account">trusted from about</T>
      {` ${WORTH_TRUSTED.toLocaleString("en-US")}. `}
      <T ns="account">Augment combos are not graded yet.</T>
    </p>
  );
}

// Where the simulator and real games disagree most, most played first: where accuracy work should look next.
function Disagreements({ rows }: { rows: Disagreement[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h3><T ns="account">Where it disagrees with real games</T></h3>
      <p className="acct-hint">
        <T ns="account">
          {"Most played first. Damage share: real share over what the simulator's fit expects (above 1 = the simulator underrates the champion). Build calls: clear pairs of the champion's own items or augments it calls the wrong way, and the option it misses most (real gap vs predicted, in win-rate points)."}
        </T>
      </p>
      <div className="research-table-wrap">
        <table className="research-table">
          <thead>
            <tr>
              <th><T ns="account">Champion</T></th>
              <th><T ns="account">Games</T></th>
              <th><T ns="account">Damage share</T></th>
              <th><T ns="account">Build calls wrong</T></th>
              <th><T ns="account">Biggest miss</T></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.champion}>
                <td>{r.champion}</td>
                <td>{r.games == null ? "–" : r.games.toLocaleString("en-US")}</td>
                <td className={r.share_off ? "sim-acc-off" : undefined}>{r.damage_factor == null ? "–" : `×${r.damage_factor.toFixed(2)}`}</td>
                <td className={r.calls_off ? "sim-acc-off" : undefined}>{r.clear_pairs ? `${r.wrong_calls} / ${r.clear_pairs}` : "–"}</td>
                <td>{r.worst ? `${words(r.worst.key)}: ${pts(r.worst.real_points)} real, ${pts(r.worst.predicted_points)} sim` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// The same item or augment missed the same way across champions: a general cause, so the week's questions come from here.
function OptionMisses({ rows }: { rows: OptionMiss[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h3><T ns="account">Missed the same way on many champions</T></h3>
      <p className="acct-hint">
        <T ns="account">
          {"Worst first: the real win-rate gap of holding it minus the simulator's, averaged over the champions that hold it. A miss shared by many champions points to a general cause, not a champion."}
        </T>
      </p>
      <div className="research-table-wrap">
        <table className="research-table">
          <thead>
            <tr>
              <th><T ns="account">Item or augment</T></th>
              <th><T ns="account">Champions</T></th>
              <th><T ns="account">Same way</T></th>
              <th><T ns="account">Real vs simulator</T></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.kind}:${r.key}`}>
                <td>{words(r.key)} <small>({r.kind})</small></td>
                <td>{r.champions}</td>
                <td>{r.same_way}</td>
                <td>{`${pts(r.real_points)} real, ${pts(r.predicted_points)} sim`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// Change from the week before, signed, with whether it is better (higher agreement, lower error).
function Delta({ now, before, lowerIsBetter = false, digits = 3 }: { now: number | null; before?: number | null; lowerIsBetter?: boolean; digits?: number }) {
  if (now == null || before == null) return null;
  const d = now - before;
  if (Math.abs(d) < 0.5 * 10 ** -digits) return <small className="sim-acc-delta"> ±0</small>;
  const better = lowerIsBetter ? d < 0 : d > 0;
  return <small className={`sim-acc-delta ${better ? "up" : "down"}`}> {d > 0 ? "+" : "−"}{Math.abs(d).toFixed(digits)}</small>;
}

export default function SimAccuracy({ points, disagreements, ready }: { points: AccuracyPoint[]; disagreements?: AccuracyFile["disagreements"]; ready?: Readiness }) {
  if (!points.length) return null;
  const rows = points.slice(-WEEKS).reverse();
  return (
    <div id="sim-accuracy" className="acct-grid">
      <section className="card acct-card" style={{ gridColumn: "1 / -1" }}>
        <h2><T ns="account">Simulator accuracy</T></h2>
        <p className="acct-hint">
          <T ns="account">
            {"Each week the simulator plays every champion's most-played real build and is compared with real games. Rank agreement: how close the simulated damage order is to the real damage share order (1 = the same). Share error: the role-adjusted fit's average miss, in points of team damage share. Win-gap calls: on pairs of a champion's own items or augments whose real win-rate gap is clear, how often the simulator (through the shared calibration, on champions it was not fitted on) picks the better one; the current site score is in brackets, and after 'of' the most any predictor could reach (how often real win rates agree with themselves in earlier patches). Worth: how many real games one simulator call is worth, all kinds together (hover for items, augments and cores). A move can come from a simulator change or from new real data."}
          </T>
        </p>
        <div className="research-table-wrap">
          <table className="research-table">
            <thead>
              <tr>
                <th><T ns="account">Week</T></th>
                <th><T ns="account">Patch</T></th>
                <th><T ns="account">Rank agreement</T></th>
                <th><T ns="account">Role-adjusted</T></th>
                <th><T ns="account">Share error</T></th>
                <th><T ns="account">Damage taken</T></th>
                <th><T ns="account">Win-gap calls</T></th>
                <th><T ns="account">Worth (games)</T></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => {
                const prev = rows[i + 1];
                return (
                  <tr key={p.date}>
                    <td title={p.commit ?? undefined}>{p.date}</td>
                    <td>{p.patch}</td>
                    <td>{p.spearman.toFixed(3)}<Delta now={p.spearman} before={prev?.spearman} /></td>
                    <td>{p.role_adjusted.toFixed(3)}<Delta now={p.role_adjusted} before={prev?.role_adjusted} /></td>
                    <td>{p.mae_points.toFixed(2)}<Delta now={p.mae_points} before={prev?.mae_points} lowerIsBetter digits={2} /></td>
                    <td>{p.taken == null ? "–" : p.taken.toFixed(3)}<Delta now={p.taken} before={prev?.taken} /></td>
                    <td title={p.win_gap ? `${p.win_gap.clear_pairs} clear pairs, average miss ${p.win_gap.error_points.toFixed(2)} win-rate points` : undefined}>
                      {p.win_gap?.direction_agreement == null ? "–" : `${Math.round(100 * p.win_gap.direction_agreement)}%`}
                      <Delta now={p.win_gap?.direction_agreement ?? null} before={prev?.win_gap?.direction_agreement} />
                      {p.win_gap?.site_score_direction_agreement != null && <small> ({Math.round(100 * p.win_gap.site_score_direction_agreement)}%)</small>}
                      {p.win_gap?.reachable?.direction_agreement != null && <small> <T ns="account">of</T> {Math.round(100 * p.win_gap.reachable.direction_agreement)}%</small>}
                    </td>
                    <td title={p.win_gap?.games_worth ? `items ${worthText(p.win_gap.games_worth.item)}, augments ${worthText(p.win_gap.games_worth.augment)}, cores ${worthText(p.win_gap.games_worth.core)}` : undefined}>
                      {worthText(p.win_gap?.games_worth?.all)}
                      <Delta now={p.win_gap?.games_worth?.all?.games ?? null} before={prev?.win_gap?.games_worth?.all?.games} digits={0} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {ready && <Ready r={ready} />}
        {points[points.length - 1].win_gap?.games_worth && <Worth w={points[points.length - 1].win_gap!.games_worth!} />}
        {disagreements && <Disagreements rows={disagreements.rows} />}
        {disagreements?.options && <OptionMisses rows={disagreements.options} />}
      </section>
    </div>
  );
}
