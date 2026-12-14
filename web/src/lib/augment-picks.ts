import "server-only";
import championIds from "@/data/champion-ids.json";
import { augmentSynergy } from "./augment-synergy";
import { augmentTiers } from "./augment-tiers";
import { readRepoJson } from "./repo-data";
import { championPage } from "./champion-page";
import { champList } from "./champions";
import { championEstimates } from "./estimates";
import { augmentLeadErrors, augmentLeads, augmentScores, byScore } from "./champion-augments";
import { livePatch } from "./highlights";
import { patchName } from "./patch-name";

// Every champion's augments in the champion page's order, for the desktop app's augment panel (apps/desktop
// companion.html): ranked like the champion page (real games: DeepScore order), else by the estimated boost, else by its
// DeepScore, with the confirmed synergy pairs so the panel can re-rank once the player marks what they took.
// The panel shows the ranking and each augment's DeepScore on this champion (Nico 2026-11-20), never raw win
// rates. Public data only.

/** Nico 2026-11-30: a lean-in niche build may be up to 4 win-rate points below the main build (taking the augment shows
 *  intent; the mode is for fun and variety) ... */
export const NICHE_WR_GAP = 0.04;
/** ... and the simulator may project at most this % loss against it (data/estimates/niche_sim.json). */
export const NICHE_SIM_LOSS = 30;

export type AugmentPicks = {
  /** id -> [name, rarity] */
  augments: Record<string, [string, string]>;
  /** alias -> augment ids, best first: [id, ranking score (boost, as a fraction), DeepScore on this champion (as on
   *  the champion page; -1 when there's none), 1 when the score is the estimated boost, 0 when it stands in from
   *  DeepScore, 2 for a new augment with no games on the champion yet (label it Projected; DeepScore -1 when
   *  nothing projects it yet, ranked last), the win rate's standard error in win-rate points (real games only, else -1), pick rate on the champion,
   *  the ranking score's own standard error in win-rate points (the shrunk lead's, card-score priorLeadErrors; real
   *  games only, else -1)]
   *  The win rate's error and pick rate let the engine's Feeling lucky tilt tell near-ties apart (lib/engine
   *  luckyOrder); the score's error is what nearTies compares two cards with. */
  champions: Record<string, [number, number, number, number, number, number, number][]>;
  /** alias -> [a, b, points] synergy pairs (points: estimated win-rate points; order-dependent pairs use the larger) */
  pairs: Record<string, [number, number, number][]>;
  /** augment id -> the build styles it points to (crit, onhit, ap, lethality, fighter, tank, enchanter) */
  styles: Record<string, string[]>;
  /** alias -> the champion's builds by style (public live stats, data/estimates/build_archetypes.json), most played
   *  first: [style, share of games, boots, core, later] (item ids). Niche builds (data/estimates/niche_builds.json) come
   *  after, with a 6th entry: the augments that switch to them. */
  builds: Record<string, [string, number, number[], number[], number[], number[]?][]>;
  /** alias -> the same rows as `champions`, ranked on the live patch's games alone ("16.23 only"); only champions
   *  where pooling earlier patches changes something. `champions` is the pooled default ("16.23+"). */
  only: Record<string, [number, number, number, number, number, number, number][]>;
  /** The live patch's name ("16.23"), for the switch's labels. */
  patch: string | null;
};

type Archetype = {
  style: string;
  share: number;
  boots?: number[];
  core?: number[];
  later?: number[];
  win_rate?: number;
  games?: number;
};

const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function augmentPicks(): AugmentPicks {
  const scores = new Map(augmentTiers().map((a) => [a.id, a.deepScore]));
  const ids0 = championIds as Record<string, number>;
  const ids = championIds as Record<string, number>;
  const tiers = augmentTiers();
  const out: AugmentPicks = {
    augments: {},
    champions: {},
    pairs: {},
    styles: {},
    builds: {},
    only: {},
    patch: patchName(livePatch()) || null,
  };
  for (const a of tiers) if (a.styles.length) out.styles[a.id] = a.styles;
  const arch =
    readRepoJson<{ champions: Record<string, Archetype[]> }>(
      "data/estimates/build_archetypes.json",
    )?.champions ?? {};
  const niche =
    readRepoJson<{ champions: Record<string, (Archetype & { triggers?: number[]; played?: boolean })[]> }>("data/estimates/niche_builds.json")?.champions ?? {};
  const nicheSim = readRepoJson<{ champions: Record<string, Record<string, { sim: number }>> }>("data/estimates/niche_sim.json")?.champions ?? {};
  for (const { id: alias } of champList()) {
    const p = championPage(alias);
    if (!p?.augments.length) continue;
    const est = championEstimates(ids[alias] ?? -1);
    // thisPatch: the "16.23 only" switch (Nico 2026-11-24), the live patch's games alone, as on the champion page.
    const rank = (thisPatch: boolean) => {
      const deep = augmentScores(alias, thisPatch);
      const use = (a: (typeof p.augments)[number]) =>
        !thisPatch && a.pooled ? a.pooled : a.winRate !== undefined && a.games ? { winRate: a.winRate, games: a.games } : null;
      // Real games and wins on this champion (AramHex): rank by the same lead the champion page's DeepScore grades
      // (augmentLeads, earlier patches pooled in where nothing changed), so the app and the page agree (2026-11-23: the
      // old estimated boost disagreed with the page's #1 in 63% of champion x rarity lists). Shown as DeepScore only.
      const real = deep.real ? augmentLeads(alias, thisPatch) : new Map<number, number>();
      const realErr = deep.real ? augmentLeadErrors(alias, thisPatch) : new Map<number, number>();
      // Without real games (a new patch's first days, before its counts arrive) the page ranks by letter grade, then
      // DeepScore (byScore). The app follows the same order: each augment's estimated boost, capped just under the one
      // ranked above it (patch-day rehearsal 2026-11-28: ranking by the boost alone put another augment first in 20%
      // of champion x rarity lists).
      const cap = new Map<number, number>();
      if (!deep.real) {
        let prev = Infinity;
        for (const a of [...p.augments].sort(byScore(deep))) {
          const lift = est?.augments.get(a.id)?.lift;
          const own = lift ?? ((scores.get(a.id) ?? 50) - 50) / 1000;
          prev = Math.min(own, prev - 0.0001);
          cap.set(a.id, prev);
        }
      }
      // A new augment nothing projects yet (deep.unscored) ranks last, with no DeepScore.
      const floor = Math.min(0, ...real.values()) - 0.0001;
      return p.augments.map((a) => {
        out.augments[a.id] = [a.name, a.rarity];
        const lead = real.get(a.id);
        const unscored = !!deep.unscored?.has(a.id);
        const lift = lead === undefined && !unscored ? est?.augments.get(a.id)?.lift : undefined;
        // No estimate: fall back to DeepScore around its middle (50), scaled to about the same size as a boost.
        const score = lead ?? (unscored ? floor : undefined) ?? cap.get(a.id) ?? lift ?? ((scores.get(a.id) ?? 50) - 50) / 1000;
        const g = use(a);
        const se = lead !== undefined && g && g.games > 0 ? Math.round(Math.sqrt((g.winRate * (1 - g.winRate)) / g.games) * 10000) / 100 : -1;
        const kind = deep.projected?.has(a.id) || unscored ? 2 : lift === undefined ? 0 : 1;
        const err = lead !== undefined ? realErr.get(a.id) : undefined;
        const scoreSe = err !== undefined ? Math.round(err * 10000) / 100 : -1;
        return [a.id, r4(score), deep.get(a.id) ?? -1, kind, se, r4(a.pickRate), scoreSe] as [number, number, number, number, number, number, number];
      });
    };
    const rows = rank(false);
    // Only where pooling changed something, so the app shows the switch only when the two differ (like the page).
    if (p.augments.some((a) => a.pooled)) {
      const only = rank(true).sort((x, y) => y[1] - x[1]);
      const pooled = [...rows].sort((x, y) => y[1] - x[1]);
      if (only.some((r, i) => r[0] !== pooled[i][0] || r[2] !== pooled[i][2])) out.only[alias] = only;
    }
    out.champions[alias] = rows.sort((x, y) => y[1] - x[1]);
    const usual = arch[String(ids0[alias])] ?? [];
    // An augment switches to a niche build only when it isn't clearly worse than the main build (Nico 2026-11-30, lean
    // into builds: at most NICHE_WR_GAP win-rate points below the best-winning usual build (the default card's, not the most played), and the simulator projects no loss
    // over NICHE_SIM_LOSS%, data/estimates/niche_sim.json): Amumu's Heavy Hitter build (1.5 points below) stays; Ashe's
    // ADAPt build (simulator -65%) and Senna's It's Critical lethality build (8.6 points below) don't.
    const sims = nicheSim[String(ids0[alias])] ?? {};
    const main = usual.reduce<Archetype | undefined>((m, b) => (!m || (b.win_rate ?? 0) > (m.win_rate ?? 0) ? b : m), undefined);
    // the simulator decides only where the real games can't: a niche that clearly wins more (1.96 standard errors over
    // the main build, Qiyana's escAPADe build +7.8 points) stays whatever the simulator says (Nico 2026-11-30: use the
    // simulator to fill low samples)
    const se = (b: Archetype) => ((b.win_rate ?? 0.5) * (1 - (b.win_rate ?? 0.5))) / Math.max(1, b.games ?? 0);
    const clearlyBetter = (n: Archetype) => !!main && (n.win_rate ?? 0) - (main.win_rate ?? 0) > 1.96 * Math.sqrt(se(n) + se(main));
    const leans = (n: Archetype) => !main || ((n.win_rate ?? 0) >= (main.win_rate ?? 0) - NICHE_WR_GAP && (clearlyBetter(n) || (sims[n.style]?.sim ?? 0) >= -NICHE_SIM_LOSS));
    // Played styles (niche_builds.json `played`, Nico 2026-12-05: a tab for every real playstyle) are page tabs only: the
    // apps don't switch to them (their items needn't win more, and their win rates lean on late buys).
    const rare = usual.length ? (niche[String(ids0[alias])] ?? []).filter((n) => !n.played && !usual.some((a) => a.style === n.style)).map((n) => (leans(n) ? n : { ...n, triggers: [] })) : [];
    if (usual.length + rare.length > 1)
      out.builds[alias] = [
        ...usual.map((b): [string, number, number[], number[], number[]] => [b.style, r4(b.share), b.boots ?? [], b.core ?? [], b.later ?? []]),
        ...rare.map((b): [string, number, number[], number[], number[], number[]] => [b.style, r4(b.share), b.boots ?? [], b.core ?? [], b.later ?? [], b.triggers ?? []]),
      ];
    out.pairs[alias] = augmentSynergy(
      alias,
      rows.map((r) => r[0]),
    ).map((s) => [s.a, s.b, r4(s.order ? Math.max(...s.order) : s.points)]);
  }
  return out;
}
