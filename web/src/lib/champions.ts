import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import championIds from "@/data/champion-ids.json";
import { champName, livePatch } from "./highlights";
import { localAsset } from "./assets";
import { official } from "./dd-swap";
import { readRepoCsv, readRepoJson } from "./repo-data";
import { champStats, livePlusStats, type ChampStats, type PatchRow, type TierSplits } from "./tiers";
import { poolChanged } from "./pool-change";
import { statRanges, type RangeKey, type StatRange } from "./stat-ranges";
import { matchesByPatch } from "./sample";
import { radarFor, type RadarAxis } from "./radar";

export type { RadarAxis };

// One summary per champion for its own page (/champions/<Alias>) and the home page's movers:
// live-patch tier and rates, the change since the previous patch, top augments and best partners.

const IDS = championIds as Record<string, number>;
const ALIAS = Object.fromEntries(Object.entries(IDS).map(([alias, id]) => [id, alias]));

// champion-ids.json also lists another mode's "Jade_<Alias>" stand-ins (ids 60000+); they aren't champions of their own.
export const championAliases = () => Object.keys(IDS).filter((a) => !a.includes("_"));

const num = (v?: string) => (v === undefined || v === "" ? null : Number(v));

/** Every champion row of every patch, oldest patch first (data/cn/history/by_patch.csv). */
export function patchRows(): PatchRow[] {
  return (readRepoCsv("data/cn/history/by_patch.csv") ?? []).map((r) => ({
    patch: r.patch,
    days: Number(r.days),
    name: r.name,
    win_rate: Number(r.win_rate),
    pick_rate: Number(r.pick_rate),
    damage: num(r.avg_damage_ratio),
    tank: num(r.avg_tank_ratio),
    kp: num(r.avg_participation_rate),
    dead: num(r.avg_death_time),
    augs: r.augment_ids ?? "",
  }));
}

export const patchList = () => (readRepoCsv("data/cn/history/patches.csv") ?? []).map((p) => p.patch);

export type Mover = { id: string; name: string; tier: string; winRate: number; change: number };

/** Each champion's "{live}+" stats (lib/tiers.ts livePlusStats, the default since 2026-12-11) with its win-rate change
 *  since the previous patch on the live patch's own numbers (null if it wasn't there). `liveOnly`: the live patch
 *  alone, for the Biggest movers (a patch-to-patch comparison). */
let cache: {
  live: (ChampStats & { change: number | null; rank: number })[];
  liveOnly: (ChampStats & { change: number | null; rank: number })[];
  patch: string | null;
  prev: string | null;
} | null = null;
export function liveWithChange() {
  if (cache) return cache;
  const rows = patchRows();
  const patches = patchList();
  const patch = livePatch();
  const prev = patches.length > 1 ? patches[patches.length - 2] : null;
  const before = new Map(prev ? champStats(rows, new Set([prev])).map((c) => [c.name, c.win_rate]) : []);
  const own = new Map<string, number>();
  const withChange = (list: ChampStats[]) =>
    list.map((c, i) => {
      const was = before.get(c.name);
      const now = own.get(c.name) ?? c.win_rate;
      return { ...c, rank: i + 1, change: was === undefined ? null : now - was };
    });
  const liveOnly = patch ? withChange(champStats(rows, new Set([patch]), matchesByPatch())) : [];
  for (const c of liveOnly) own.set(c.name, c.win_rate);
  const live = patch ? withChange(livePlusStats(rows, patch, prev ?? undefined, matchesByPatch(), prev ? poolChanged(prev, patch) : [])) : [];
  cache = { live, liveOnly, patch, prev };
  return cache;
}

/** Biggest win-rate gains and drops since the previous patch, on the live patch's own numbers. */
export function movers(n = 4): { up: Mover[]; down: Mover[]; prev: string | null } {
  const { liveOnly: live, prev } = liveWithChange();
  const withChange = live
    .filter((c) => c.change !== null)
    .map((c) => ({ id: c.name, name: champName(c.name), tier: c.tier, winRate: c.win_rate, change: c.change! }));
  const sorted = [...withChange].sort((a, b) => b.change - a.change);
  return { up: sorted.slice(0, n), down: sorted.slice(-n).reverse(), prev };
}

type ClientChampion = { title?: string; shortBio?: string; skins?: { splashPath?: string; uncenteredSplashPath?: string; tilePath?: string }[] };
const GAME_DATA = "plugins/rcp-be-lol-game-data/global/default";

// The client's own champion file, mirrored in public/assets/ (title, bio, splash).
function clientChampion(id: number): ClientChampion | null {
  const file = join(process.cwd(), "public", "assets", "cd", "latest", GAME_DATA, "v1", "champions", `${id}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as ClientChampion) : null;
}

const clientAsset = (p?: string) =>
  p ? official(localAsset(`https://raw.communitydragon.org/latest/${GAME_DATA}/${p.replace(/^\/lol-game-data\/assets\//i, "")}`)) : undefined;

/** A champion's splash art, from the default skin. */
export function championSplash(alias: string): string | undefined {
  const skin = IDS[alias] ? clientChampion(IDS[alias])?.skins?.[0] : undefined;
  return clientAsset(skin?.uncenteredSplashPath || skin?.splashPath);
}

/** The splash as WebP (public/assets/splash-lite/, written by scripts/fetch_assets.py), about a third of the JPEG's
 * bytes, for art shown faint behind text. The JPEG when no copy exists yet. Keep the JPEG for share images. */
export function championSplashLite(alias: string): string | undefined {
  const jpg = championSplash(alias);
  const m = jpg?.match(/^\/assets\/dd\/img\/champion\/splash\/([^/]+)\.jpg$/);
  if (!m) return jpg;
  const lite = `/assets/splash-lite/${m[1]}.webp`;
  return existsSync(join(process.cwd(), "public", lite)) ? lite : jpg;
}

/** The small square crop of a champion's splash: about a fifth of the bytes, enough for phones. */
export function championTile(alias: string): string | undefined {
  const skin = IDS[alias] ? clientChampion(IDS[alias])?.skins?.[0] : undefined;
  return clientAsset(skin?.tilePath);
}

export type ChampionSummary = {
  alias: string;
  name: string;
  title: string;
  bio: string;
  splash?: string;
  /** The same art as a small square tile (about a third of the splash's size), for phones. */
  splashSmall?: string;
  patch: string | null;
  prev: string | null;
  tier?: string;
  /** The champion's Tier List DeepScore on the live patch. */
  deepScore?: number;
  rank?: number;
  of: number;
  winRate?: number;
  pickRate?: number;
  /** Estimated live-patch games behind winRate (lib/sample.ts), for its 95% range. */
  games?: number;
  change: number | null;
  partners: { id: string; name: string; winRate: number }[];
  patches: string[];
  history: { patch: string; winRate: number; pickRate: number }[];
  /** Live-patch profile: each stat's percentile among all champions (0 to 1), its rank and value. */
  radar: RadarAxis[];
};

/** Every champion's id and name, by name, for pickers. */
export const champList = () => championAliases().map((id) => ({ id, name: champName(id) })).sort((a, b) => a.name.localeCompare(b.name));

type Champs = { champions: { name: string; best_partners?: { champion_id: number; win_rate: number }[] }[] };

export function championSummary(alias: string): ChampionSummary | null {
  const id = IDS[alias];
  if (id === undefined) return null;
  const { live, patch, prev } = liveWithChange();
  const me = live.find((c) => c.name === alias);
  const client = clientChampion(id);
  const skin = client?.skins?.[0];
  const partners = (readRepoJson<Champs>("data/cn/champions.json")?.champions.find((c) => c.name === alias)?.best_partners ?? [])
    .slice(0, 3)
    .map((p) => ({ id: ALIAS[p.champion_id], name: champName(ALIAS[p.champion_id] ?? ""), winRate: p.win_rate }))
    .filter((p) => p.id);
  return {
    alias,
    name: champName(alias),
    title: client?.title ?? "",
    bio: client?.shortBio ?? "",
    splash: clientAsset(skin?.uncenteredSplashPath || skin?.splashPath),
    splashSmall: clientAsset(skin?.tilePath),
    patch,
    prev,
    tier: me?.tier,
    deepScore: me?.deepScore,
    rank: me?.rank,
    of: live.length,
    winRate: me?.win_rate,
    pickRate: me?.pick_rate,
    games: me?.sample,
    change: me?.change ?? null,
    partners,
    patches: patchList(),
    history: patchRows()
      .filter((r) => r.name === alias)
      .map((r) => ({ patch: r.patch, winRate: r.win_rate, pickRate: r.pick_rate })),
    radar: radarFor(alias, live),
  };
}

export type ChampionRangeStats = {
  key: RangeKey;
  label: string;
  patches: string[];
  tier: string;
  rank: number;
  of: number;
  winRate: number;
  pickRate: number;
  /** Estimated games behind winRate over the range. */
  games?: number;
  radar: RadarAxis[];
};

let rangeCache: { range: StatRange; stats: ChampStats[] }[] | null = null;
/** A champion's tier, rates, rank and profile over each range (live patch, last patch, this set, all
 *  time), scored the same way as the Tier List for that range. */
export function championRanges(alias: string): ChampionRangeStats[] {
  if (!rangeCache) {
    const rows = patchRows();
    rangeCache = statRanges(patchList()).map((range) => ({ range, stats: champStats(rows, new Set(range.patches), matchesByPatch()) }));
  }
  return rangeCache.flatMap(({ range: r, stats }) => {
    const at = stats.findIndex((c) => c.name === alias);
    if (at < 0) return [];
    const me = stats[at];
    return [{ ...r, tier: me.tier, rank: at + 1, of: stats.length, winRate: me.win_rate, pickRate: me.pick_rate, games: me.sample, radar: radarFor(alias, stats) }];
  });
}

/**
 * DeepScores on the Tier List's scale for a champion's build styles (Nico 2026-12-05: Braum's tabs read Tank 35 while
 * his Tier List row read 38; Ahri's 34 vs 63). Each style is scored like a Tier List build row (lib/tiers.ts): the
 * champion's live-patch win rate plus the style's lead over the champion's average build, on the style's share of its
 * games, graded against every champion so no champion's own score moves. A style the Tier List already splits off
 * (data/estimates/tier_splits.json) takes that row's lead and share, so the two pages agree.
 */
export function styleDeepScores(alias: string, styles: { style: string; share: number; winRate: number }[]): Record<string, number> {
  const patch = livePatch();
  if (!patch || !styles.length) return {};
  const shared = styles.reduce((t, b) => t + b.share, 0);
  const avg = shared > 0 ? styles.reduce((t, b) => t + b.share * b.winRate, 0) / shared : 0;
  const split = readRepoJson<{ patch: string; champions: TierSplits }>("data/estimates/tier_splits.json");
  const listed = split?.patch === patch ? (split.champions[String(IDS[alias])] ?? []) : [];
  const builds = styles.map((b) => listed.find((x) => x.style === b.style) ?? { style: b.style, share: Math.min(1, Math.max(b.share, 1e-4)), lead: b.winRate - avg });
  const rows = champStats(patchRows(), new Set([patch]), matchesByPatch(), false, undefined, { [alias]: builds }, 0);
  return Object.fromEntries(rows.filter((r) => r.name === alias && r.build).map((r) => [r.build!, r.deepScore]));
}

/**
 * The DeepScore each build tab shows, one function for the champion page and the apps' builds[].deepScore (hidden-issue
 * sweep 2026-12-14: the app feed still carried the page's older style scores, Jax Fighter 41 in the app vs 52 on the
 * site, Enchanter 86 vs 69). The champion's own build: its Tier List build row where the Tier List splits the champion,
 * else the champion's Tier List score; another style: its Tier List row, else scored like one (styleDeepScores), else
 * the style's own score.
 */
export function buildTabScores<B extends { style: string; share: number; winRate: number; main?: boolean; deepScore?: number }>(
  alias: string,
  builds: B[],
): (b: B) => number | undefined {
  const listed = tierListBuildScores(alias);
  const scored = styleDeepScores(alias, builds.map((b) => ({ style: b.style, share: b.share, winRate: b.winRate })));
  const champ = championSummary(alias)?.deepScore;
  return (b) => (b.main ? (listed[b.style] ?? champ) : (listed[b.style] ?? scored[b.style])) ?? b.deepScore;
}

/** The Tier List's own rows for a champion's builds when it splits them (data/estimates/tier_splits.json), by style. */
export function tierListBuildScores(alias: string): Record<string, number> {
  const patch = livePatch();
  const split = readRepoJson<{ patch: string; champions: TierSplits }>("data/estimates/tier_splits.json");
  const mine = split?.patch === patch ? split.champions[String(IDS[alias])] : undefined;
  if (!patch || !mine) return {};
  const rows = champStats(patchRows(), new Set([patch]), matchesByPatch(), false, undefined, { [alias]: mine });
  return Object.fromEntries(rows.filter((r) => r.name === alias && r.build).map((r) => [r.build!, r.deepScore]));
}

/**
 * Projected DeepScores for simulator-only build tabs (Nico 2026-12-06: "include extrapolated deepscores for even low
 * play rate builds"). Estimated, lower confidence. For each projected style:
 *   1. its average simulated gain over the champion's usual build at its own best (fun-builds `mean`, %) becomes a win
 *      rate lead: BETA x ln(1 + mean / 100), BETA being the fitted slope of real win-rate lift on simulated gain for
 *      single augments (data/estimates/champion_upgrades.json method.beta, 0.071 on 2026-12-06: +10% simulated is
 *      about +0.7 points of win rate);
 *   2. it is scored like any other style (styleDeepScores) at the reference build's win rate plus that lead, on the
 *      smallest share of games (nobody plays it yet), so DeepScore's play-rate weighting counts it as unproven;
 *   3. that score is moved onto the page's scale: the reference tab's shown score plus (projected - reference) from
 *      the same scoring call (one call for all of a champion's projected tabs), clamped to 0-100.
 * `rows`: the champion's real styles (share, win rate); `ref`: the reference style among them and its shown score.
 */
export function projectedStyleScores(
  alias: string,
  rows: { style: string; share: number; winRate: number }[],
  ref: { style: string; score: number },
  projected: { key: string; mean: number }[],
): Record<string, number> {
  const beta = readRepoJson<{ method?: { beta?: number } }>("data/estimates/champion_upgrades.json")?.method?.beta;
  const base = rows.find((r) => r.style === ref.style);
  if (!beta || !base || !projected.length) return {};
  // one scoring call for all of them (each call grades every champion; one row at the minimum share barely moves the
  // others, and each is read against the reference from the same call)
  const key = (k: string) => `projected:${k}`;
  const extra = projected.map((x) => ({ style: key(x.key), share: 0, winRate: base.winRate + beta * Math.log(Math.max(0.01, 1 + x.mean / 100)) }));
  const s = styleDeepScores(alias, [...rows, ...extra]);
  const out: Record<string, number> = {};
  if (s[ref.style] === undefined) return out;
  for (const x of projected) if (s[key(x.key)] !== undefined) out[x.key] = Math.max(0, Math.min(100, Math.round(ref.score + s[key(x.key)] - s[ref.style])));
  return out;
}
