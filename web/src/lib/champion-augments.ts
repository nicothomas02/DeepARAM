import "server-only";
import championIds from "@/data/champion-ids.json";
import { SHOW_AUGMENT_SCORES } from "./augment-policy";
import { augmentPrior, priorLeadErrors, priorLeads, projectedLead, scoreRows, type AugmentPrior, type LeadRow } from "./card-score";
import { FIT, grade, gradeAgainst } from "./deepscore";
import { championPage } from "./champion-page";
import { champList } from "./champions";
import { championEstimates } from "./estimates";
import { REQUIRES } from "./engine/build-engine";
import { readRepoJson } from "./repo-data";

// One ranking of a champion's augments, shared by everything that names its best augments: the champion page's
// game card and augment table, the page's search description, and the build helper (Nico, 2026-11-20: the card
// and the rest of the site must agree). Augments rank by their letter grade on this champion first (S, A, B, C: the
// one measure the feed gives per champion), then by DeepScore: the estimated win rate with it here, trusted less
// when the champion rarely takes it, so a rare pick with a small boost (Icathia's Fall on Yasuo, 0.3% of games)
// can't top the list. The estimate leans on each augment's effect over all champions, so on its own it would put a
// generally strong augment over one this champion is graded S with. Ties fall back to pick rate. The timeframe
// card ranks past patches the same way (lib/timeframe.ts).
//
// With real games and wins per champion and augment (AramHex, Nico 2026-11-21), DeepScore comes straight from them:
// each augment's win rate shrunk toward the champion's list by its own sampling noise (lib/card-score.ts), and the
// letter grade no longer goes first. Backtest (AramHex 16.20-16.23, 173 champions, augments in at least 1% of the
// champion's games): the top 5 by real DeepScore led the champion by +3.9 / +4.5 / +4.8 pts on the next patch, vs
// +1.1 / +1.9 / +2.0 for grade-then-popularity and +3.8 / +4.4 / +4.7 for grade-then-real-DeepScore. Holding an
// augment and winning are correlated, not proof it causes the win (correlation rule).
//
// 2026-11-27: real-games DeepScore leans on how each augment does on the other champions (lib/card-score.ts
// priorLeads): one rule for the page, the card and the apps' augment panel (augmentLeads), ahead of the bound rule on
// top-5 lists and never worse on 3-card offers in the next-patch replay.
//
// 2026-12-10 (patch day, 16.24): a new patch's new augments come with no games while the champion's other augments
// still carry theirs. DeepScore ranks on the rows that have games; a row without them gets a Projected DeepScore on
// the same scale (card-score.ts projectedLead: the simulator's lead for it, data/estimates/augment_projected.json,
// regenerated each patch day; absent file = no projections), flagged so the page and the apps' panel label it. One the
// simulator can't model (King Me) stays unscored and marked new. Neither moves the real rows' scores. Before, one such
// row switched real-games DeepScore off for the whole list.

const IDS = championIds as Record<string, number>;

/** A score map built from real games (grade no longer leads, byScore). edges: each augment's lead over the champion's
 *  augment average in win-rate points (lib/deepscore.ts grade edge), for the DeepScore badge's hover. */
export type Scores = Map<number, number> & { real?: boolean; edges?: Map<number, number>; projected?: Set<number>; unscored?: Set<number> };

/** Augment id -> DeepScore on this champion; empty when there's no estimate. By default each augment's games pool in
 *  earlier patches where its result didn't change (Nico 2026-11-23; AugmentRow.pooled); thisPatch scores on the
 *  live patch's games alone (the augment table's "This patch only" switch). */
export function augmentScores(alias: string, thisPatch = false): Scores {
  const p = championPage(alias);
  const { leads, projected, unscored } = ranked(alias, thisPatch);
  if (p && leads.size) {
    // Graded on the rows with games; projected rows are placed on their scale, so they never move a real score.
    const ids = p.augments.map((a) => a.id).filter((id) => leads.has(id) && !projected.has(id));
    const ref = ids.map((id) => leads.get(id)!);
    const g = grade(ref);
    const m: Scores = new Map(ids.map((id, i) => [id, g[i].deepScore]));
    m.real = true;
    m.edges = new Map(ids.map((id, i) => [id, g[i].edge]));
    if (projected.size) {
      const pIds = [...projected];
      gradeAgainst(pIds.map((id) => leads.get(id)!), ref).forEach((x, i) => m.set(pIds[i], x.deepScore));
      m.projected = projected;
    }
    if (unscored.size) m.unscored = unscored;
    return m;
  }
  const est = championEstimates(IDS[alias] ?? -1);
  if (!p || !est) return new Map();
  const rows = scoreRows(
    p.augments.flatMap((a) => {
      const e = est.augments.get(a.id);
      return e ? [{ id: a.id, winRate: e.winRate, pickRate: a.pickRate }] : [];
    }),
  );
  const m: Scores = new Map(rows.map((r) => [r.id, r.deepScore as number]));
  m.edges = new Map(rows.flatMap((r) => (typeof r.deepEdge === "number" ? [[r.id, r.deepEdge] as [number, number]] : [])));
  return m;
}

/** The rows real-games DeepScore ranks on: the augments with real games on this champion, earlier patches pooled in
 *  where nothing changed (AugmentRow.pooled) unless thisPatch. Null when none has games. Rows without games (a new
 *  patch's new augments) get a projected lead instead (ranked). */
function leadRows(alias: string, thisPatch: boolean): LeadRow[] | null {
  const p = pageOf(alias);
  const rows = (p?.augments ?? []).filter((a) => a.games && a.winRate !== undefined);
  if (!rows.length) return null;
  return rows.map((a) => ({ id: a.id, pickRate: a.pickRate, ...(!thisPatch && a.pooled ? { winRate: a.pooled.winRate, games: a.pooled.games } : { winRate: a.winRate!, games: a.games! }) }));
}

/** The simulator's projected lead (win-rate fraction) for augments no game records yet, per champion id
 *  (data/estimates/augment_projected.json, from the simulator; absent until it has one). */
const SIM_PROJECTED = readRepoJson<{ champions?: Record<string, Record<string, number>> }>("data/estimates/augment_projected.json")?.champions ?? {};


// The prior reads every champion's page for both switches; build each page once (championPage isn't cached).
const pages = new Map<string, ReturnType<typeof championPage>>();
function pageOf(alias: string) {
  if (!pages.has(alias)) pages.set(alias, championPage(alias));
  return pages.get(alias)!;
}

const priors = new Map<boolean, AugmentPrior>();
function prior(thisPatch: boolean): AugmentPrior {
  let f = priors.get(thisPatch);
  if (!f) {
    const lists: Record<string, LeadRow[]> = {};
    for (const { id } of champList()) {
      const rows = leadRows(id, thisPatch);
      if (rows) lists[id] = rows;
    }
    f = augmentPrior(lists);
    priors.set(thisPatch, f);
  }
  return f;
}

/** Augment id -> its real-games score on this champion as a win-rate lead (lib/card-score.ts priorLeads), the order
 *  DeepScore follows; empty without real games. Augments without games here carry a projected lead on the same scale
 *  (augmentScores' `projected`). The apps' augment panel adds synergy points on this scale. */
export function augmentLeads(alias: string, thisPatch = false): Map<number, number> {
  return ranked(alias, thisPatch).leads;
}

/** Augment id -> the standard error of its augmentLeads score (card-score priorLeadErrors), win-rate fraction; only
 *  augments with real games on this champion (projected leads have none). */
export function augmentLeadErrors(alias: string, thisPatch = false): Map<number, number> {
  return ranked(alias, thisPatch).errs;
}

/** projected: game-less rows with a projected lead; unscored: game-less rows nothing projects yet. */
type Ranked = { leads: Map<number, number>; errs: Map<number, number>; projected: Set<number>; unscored: Set<number> };
function ranked(alias: string, thisPatch: boolean): Ranked {
  // Memoised per champion and switch, like the prior: the page, the card and the app feed each ask for it, and every
  // ask would otherwise rebuild the champion page (about 5 ms each, doubling /data/augment-picks.json's build time).
  const key = `${alias}:${thisPatch}`;
  let r = leadCache.get(key);
  if (!r) {
    r = { leads: new Map<number, number>(), errs: new Map<number, number>(), projected: new Set<number>(), unscored: new Set<number>() };
    const rows = leadRows(alias, thisPatch);
    const fit = FIT.augments;
    if (rows && fit) {
      const mu = prior(thisPatch);
      r.leads = priorLeads(rows, (id) => mu(alias, id), fit);
      r.errs = priorLeadErrors(rows, (id) => mu(alias, id), fit);
      const sim = SIM_PROJECTED[String(IDS[alias] ?? -1)] ?? {};
      for (const a of pageOf(alias)?.augments ?? []) {
        if (r.leads.has(a.id)) continue;
        const lead = projectedLead(mu(alias, a.id), sim[String(a.id)], fit);
        if (lead === null) {
          r.unscored.add(a.id);
          continue;
        }
        r.leads.set(a.id, lead);
        r.projected.add(a.id);
      }
    }
    leadCache.set(key, r);
  }
  return r;
}
const leadCache = new Map<string, Ranked>();

const GRADE: Record<string, number> = { S: 4, A: 3, B: 2, C: 1 };
type Row = { id: number; pickRate: number; grade?: string };

/** Compare two augment rows: better grade first (estimates only), then higher DeepScore, then higher pick rate. */
export const byScore = (scores: Scores) => (x: Row, y: Row) =>
  (scores.real ? 0 : (GRADE[y.grade ?? ""] ?? 0) - (GRADE[x.grade ?? ""] ?? 0)) ||
  (scores.get(y.id) ?? -1) - (scores.get(x.id) ?? -1) ||
  y.pickRate - x.pickRate;

/** Most picked first: the public site's augment order while augment DeepScores stay owner-only (lib/augment-policy.ts). */
export const byPicks = (x: Row, y: Row) => y.pickRate - x.pickRate;

/** The order the public site lists a champion's augments in: by DeepScore, or by pick rate in the pick rate view. */
export const publicOrder = (scores: Scores) => (SHOW_AUGMENT_SCORES ? byScore(scores) : byPicks);

/** Augments the game offers on one Mayhem map only (wiki augment text: "This augment is only available on the
 *  Butcher's Bridge map"). Mayhem rotates Howling Abyss, Butcher's Bridge and Koeshin's Crossing (wiki, ARAM: Mayhem),
 *  so Overextender was a top-3 gold pick on 13 cards (Velkoz, Malzahar, Zilean...) that most games never offer. */
export const MAP_ONLY: Record<number, string> = { 2119: "Butcher's Bridge" };

/** Whether the game can offer the augment in any game on its own: Flashbang only comes once you hold Flashy (wiki: it
 *  "cannot be rolled unless you have the Flashy augment"), so a best-picks list naming it (Karthus' third silver,
 *  champion review 2026-11-28) points at a pick most players never see; a one-map augment (MAP_ONLY) likewise. The
 *  full augment table still lists both. */
export const offeredAlone = (id: number) => !REQUIRES[id] && !MAP_ONLY[id];

/** The champion's augments, best first, with names and rarities; `projected`: no games with it yet (its DeepScore,
 *  if any, is projected). */
export function rankedAugments(alias: string) {
  const p = championPage(alias);
  if (!p) return [];
  const scores = augmentScores(alias);
  return [...p.augments].sort(byScore(scores)).map((a) => ({ ...a, deepScore: scores.get(a.id), projected: (scores.projected?.has(a.id) || scores.unscored?.has(a.id)) ?? false }));
}
