import "server-only";
import augmentNames from "@/data/augment-names.json";
import championNames from "@/data/champion-names.json";
import championNicknames from "@/data/champion-nicknames.json";
import itemTransforms from "@/data/item-transforms.json";
import type { SearchItem } from "@/components/SearchPalette";
import languages from "@/i18n/languages.json";
import { augmentHref } from "./augments";
import { foldName } from "./fold";
import { SHOW_AUGMENT_SCORES } from "./augment-policy";
import { augmentTiers } from "./augment-tiers";
import { itemPages } from "./item-pages";
import { items as allItems } from "./items";
import { itemWords } from "./item-keywords";
import { readRepoCsv, readRepoJson } from "./repo-data";
import { navPages } from "./tabs";
import { patchName } from "./patch-name";
import { recapPatches } from "./patches";
import { champStats, livePlusStats, type PatchRow } from "./tiers";
import { matchesByPatch } from "./sample";
import { poolChanged } from "./pool-change";

// Small summaries of each section's data, read from the repo at build time.
// Used by the home page highlights and the header search.

const CHAMPS = championNames as Record<string, string>;
const AUGS = augmentNames as Record<string, string>;

// Aliases differ in case between data files (FiddleSticks / Fiddlesticks), so fall back to a case-blind match.
const CHAMPS_LOWER = new Map(Object.entries(CHAMPS).map(([k, v]) => [k.toLowerCase(), v]));
export const champName = (id: string) => CHAMPS[id] ?? CHAMPS_LOWER.get(id.toLowerCase()) ?? id.replace(/([a-z])([A-Z])/g, "$1 $2");

export type Ranked = { id: string; name: string; winRate: number; pickRate: number; tier?: string };

export function topChampions(n = 6): Ranked[] {
  const rows = readRepoCsv("data/cn/champions.csv") ?? [];
  return rows
    .map((r) => ({ id: r.name, name: champName(r.name), winRate: Number(r.win_rate), pickRate: Number(r.pick_rate) }))
    .sort((a, b) => b.winRate - a.winRate)
    .slice(0, n);
}

/** The best augments by DeepScore, the same score and order as the Tier List's Augments tab; the most picked ones in the
 *  public pick rate view (lib/augment-policy.ts SHOW_AUGMENT_SCORES). */
export function topAugments(n = 6) {
  return [...augmentTiers()].sort((a, b) => (SHOW_AUGMENT_SCORES ? b.deepScore - a.deepScore : b.pickRate - a.pickRate)).slice(0, n);
}

/** The best legendary items by DeepScore (item scores compare within a tier, so legendaries are ranked together). */
export function topItems(n = 6) {
  return itemPages()
    .filter((i) => i.tier === "legendary" && i.deepScore !== null)
    .sort((a, b) => (b.deepScore ?? 0) - (a.deepScore ?? 0))
    .slice(0, n);
}

const ymd = (d?: string) => (d && d.length === 8 ? new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T00:00:00Z`) : null);

export function statsDate() {
  return ymd(readRepoJson<{ meta: { champion_stat_date?: string } }>("data/cn/champions.json")?.meta?.champion_stat_date);
}

/** The last day of games behind augments, items, builds and spells, only when it is 2+ days older than the champion
 *  numbers (data/aramhex/merge.py mark_detail_date), so the site can say builds lag behind. */
export function detailDate() {
  return ymd(readRepoJson<{ meta: { detail_date?: string } }>("data/cn/champions.json")?.meta?.detail_date);
}

/** The live patch the current stats cover, like "16.20". PBE data stays on the PBE tab. */
// Repo files exist at build time only; per-request routes on the Worker use the patch next.config.ts stamped in.
export const livePatch = () => readRepoCsv("data/cn/history/patches.csv")?.at(-1)?.patch ?? (process.env.DEEPARAM_LIVE_PATCH || null);

type Builds = { builds: { champion: string; title: string; augments: string[]; why: string }[] };

type Leaderboards = {
  champions: {
    champion: string;
    dps: number;
    items: string[];
    augments: string[];
    builds?: { items: string[]; augments: string[] }[];
    peak?: Record<string, { v: number; b: number; from: string }>;
  }[];
};
type SimNamed = Record<string, { id: number; name: string }>;
export type BuildPiece = { id: number; name: string; icon: string; href: string | null };

/** The simulator's item and augment keys as the site's names, icons and pages (simulator/data). */
export function simPieces() {
  const items = readRepoJson<{ items: SimNamed }>("simulator/data/items.json")?.items ?? {};
  const augs = readRepoJson<{ augments: SimNamed }>("simulator/data/augments.json")?.augments ?? {};
  const pages = new Map(itemPages().map((p) => [p.id, p]));
  const client = allItems();
  const item = (k: string): BuildPiece => {
    const id = items[k]?.id ?? 0;
    const page = pages.get(id);
    return {
      id,
      name: page?.name ?? client.get(id)?.name ?? items[k]?.name ?? k,
      icon: page?.icon ?? client.get(id)?.icon ?? "",
      href: page ? `/items/${page.slug}` : null,
    };
  };
  const augment = (k: string): BuildPiece => {
    const id = augs[k]?.id ?? 0;
    return { id, name: AUGS[String(id)] ?? augs[k]?.name ?? k, icon: `/icons/augments/${id}.webp`, href: augmentHref(id) };
  };
  return { item, augment };
}

/** Home's "Most simulated damage": each champion's peak damage per second (the Simulator's best build for damage, from
 *  its live Mayhem augments; Nico 2026-12-06), in Mayhem teamfights against enemy teams drawn by pick rate
 *  (simulator/tools/build_sim_leaderboards.py), with that build. `from` is "popular" when its players' most-played
 *  build is already the best. Older files without a peak fall back to the most-played build. */
export function topDps(n = 5) {
  const lb = readRepoJson<Leaderboards>("simulator/viewer/replay-data/leaderboards.json");
  const { item, augment } = simPieces();
  return (lb?.champions ?? [])
    .map((c) => {
      const p = c.peak?.dps;
      const b = (p && c.builds?.[p.b]) || { items: c.items, augments: c.augments };
      return { id: c.champion, name: champName(c.champion), dps: p?.v ?? c.dps, items: b.items.map(item), augments: b.augments.map(augment), popular: !p || p.from === "popular" };
    })
    .sort((a, b) => b.dps - a.dps)
    .slice(0, n);
}

export function counts() {
  return {
    champions: readRepoCsv("data/cn/champions.csv")?.length ?? 0,
    augments: (readRepoCsv("data/cn/augments.csv") ?? []).filter((r) => r.tier).length,
  };
}

export const searchPages = (): SearchItem[] => [
  { group: "Pages", name: "Home", hint: "Page", href: "/" },
  ...[...navPages(), { href: "/download", label: "Desktop app" }, { href: "/simulator?tab=leaderboards", label: "Simulator leaderboards" }].map((t) => ({ group: "Pages", name: t.label, hint: "Page", href: t.href })),
];

// Every champion's name in each site language, folded, so search finds a champion typed in any language
// (阿狸 or Ари on the English site). Only names that differ from the English one are kept. Chinese players call
// a champion by the short name the client shows as its title (阿狸, 金克丝), so the Chinese titles count as names too.
function championNamesEverywhere(): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const { code } of languages) {
    if (code === "en") continue;
    const d = readRepoJson<{ champions?: Record<string, string>; titles?: Record<string, string> }>(`web/public/i18n/names/${code}.json`);
    const names = [d?.champions ?? {}, code.startsWith("zh") ? (d?.titles ?? {}) : {}];
    for (const list of names) for (const [alias, name] of Object.entries(list)) (out[alias] ??= new Set()).add(foldName(name));
  }
  // The short names English players use that aren't the start of a word in the name (TF, MF, J4); "Kat" or "Yi"
  // already find their champion, so they need no entry (data/champion-nicknames.json).
  for (const [alias, nicks] of Object.entries(championNicknames as Record<string, string[]>)) for (const n of nicks) (out[alias] ??= new Set()).add(foldName(n));
  return Object.fromEntries(
    Object.entries(out).map(([alias, set]) => {
      set.delete(foldName(champName(alias)));
      return [alias, [...set]];
    }),
  );
}

export function searchItems(): SearchItem[] {
  const pct = (v: number) => `${(v * 100).toFixed(1)}% win`;
  const everywhere = championNamesEverywhere();
  const pages = searchPages();
  const champs = (readRepoCsv("data/cn/champions.csv") ?? []).map((r) => ({
    group: "Champions",
    name: champName(r.name),
    hint: pct(Number(r.win_rate)),
    href: `/champions/${r.name}`,
    icon: `/icons/champions/${r.name}.webp`,
    ref: ["champions", r.name] as SearchItem["ref"],
    alt: everywhere[r.name]?.length ? everywhere[r.name] : undefined,
  }));
  const augs = (readRepoCsv("data/cn/augments.csv") ?? [])
    .filter((r) => AUGS[r.augment_id])
    .map((r) => ({
      group: "Augments",
      name: AUGS[r.augment_id],
      hint: r.tier || "Augment",
      href: augmentHref(r.augment_id) ?? `/tier-list?tab=augments&q=${encodeURIComponent(AUGS[r.augment_id])}`,
      icon: `/icons/augments/${r.augment_id}.webp`,
      ref: ["augments", r.augment_id] as SearchItem["ref"],
    }));
  const builtItems = itemPages().map((i) => {
    const words = itemWords(i.id);
    return { group: "Items", name: i.name, hint: i.cost ? `${i.cost} gold` : "Item", href: `/items/${i.slug}`, icon: i.icon, ref: ["items", String(i.id)] as SearchItem["ref"], ...(words.length ? { words } : {}) };
  });
  // One entry per patch recap, found only by its number ("26.24", "patch 16.24"; lib/search-rank.ts patchQuery).
  const patches = recapPatches().map((p) => ({ group: "Patches", name: `Patch ${patchName(p)}`, hint: "Page", href: `/patches/${patchName(p)}` }));
  return [
    ...pages,
    ...patches,
    ...champs.sort((a, b) => a.name.localeCompare(b.name)),
    ...augs.sort((a, b) => a.name.localeCompare(b.name)),
    ...builtItems,
  ];
}

/** next: expected win rate next patch (fitted DeepScore settings), else the live win rate. */
export type HomeChamp = { id: string; name: string; tier: string; winRate: number; pickRate: number; deepScore: number; next: number };

/** Live-patch tiers for every champion (same DeepScore tiers as the Tier List's default view); pass a patch for an earlier one. */
export function liveTiers(patch: string | null = livePatch(), bracket?: { matches: number; champs: Record<string, [number, number]> }): HomeChamp[] {
  const num = (v?: string) => (v === undefined || v === "" ? null : Number(v));
  const patches = (readRepoCsv("data/cn/history/patches.csv") ?? []).map((p) => p.patch);
  // The live patch, all players: "{live}+" with the patch before (lib/tiers.ts livePlusStats), as the Tier List.
  const prev = !bracket && patch === livePatch() && patch && patches.indexOf(patch) > 0 ? patches[patches.indexOf(patch) - 1] : undefined;
  const all: PatchRow[] = (readRepoCsv("data/cn/history/by_patch.csv") ?? [])
    .filter((r) => r.patch === patch || r.patch === prev)
    .map((r) => ({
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
  const rows = all.filter((r) => r.patch === patch);
  if (!patch || !rows.length) return [];
  // A skill bracket (lib/brackets.ts): the same swap as the Tier List's bracket picker, that bracket's win and pick
  // rates and its games for the ranges. Champions the bracket has no games for drop out.
  if (bracket) {
    const inB = rows.flatMap((r) => (bracket.champs[r.name] ? [{ ...r, win_rate: bracket.champs[r.name][0], pick_rate: bracket.champs[r.name][1] }] : []));
    return champStats(inB, new Set([patch]), { [patch]: bracket.matches }).map((c) => ({ id: c.name, name: champName(c.name), tier: c.tier, winRate: c.win_rate, pickRate: c.pick_rate, deepScore: c.deepScore, next: c.next ?? c.win_rate }));
  }
  const stats = prev ? livePlusStats(all, patch, prev, matchesByPatch(), poolChanged(prev, patch)) : champStats(rows, new Set([patch]));
  return stats.map((c) => ({ id: c.name, name: champName(c.name), tier: c.tier, winRate: c.win_rate, pickRate: c.pick_rate, deepScore: c.deepScore, next: c.next ?? c.win_rate }));
}

export const kitchenBuilds = () => readRepoJson<Builds>("data/cook-builds/builds.json")?.builds ?? [];

// The Lab's Chef's Special: one unusual build a day (data/cook-builds/chefs-special.json, null on days without one).
type RawSpecial = {
  id?: string;
  title: string;
  chef?: string;
  champion: string;
  champion_name: string;
  tier?: string;
  core_win_rate?: number;
  champion_win_rate?: number;
  why: string;
  play?: string;
  items?: string[];
  augments?: { name: string; rarity: string; core: boolean; win_rate?: number; icon?: string }[];
  href?: string;
};
const nyDate = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);

const TRANSFORMS = itemTransforms as Record<string, number>;
/** An upgraded item (item-transforms.json) by its English name, the Mayhem copy first. */
function upgradedItem(name: string) {
  const all = [...allItems().values()].filter((i) => i.name === name && TRANSFORMS[String(i.id % 10000)] && i.icon);
  return all.find((i) => Math.floor(i.id / 10000) === 22) ?? all.find((i) => i.id < 10000) ?? null;
}

export function chefsSpecial() {
  const s = readRepoJson<RawSpecial | null>("data/cook-builds/chefs-special.json");
  if (!s?.title || !s.champion) return null;
  const pages = new Map(itemPages().map((i) => [i.name, i]));
  return {
    id: s.id || `${s.chef ?? ""}-${s.champion}`,
    title: s.title,
    date: /^\d{4}-\d{2}-\d{2}$/.test(s.chef ?? "") ? s.chef! : null,
    // "This week's" only while the special is under a week old (New York dates, like The Kitchen's own label);
    // older, Home calls it the latest one (specials paused when the Claude plan ended, 2026-12-23).
    fresh: /^\d{4}-\d{2}-\d{2}$/.test(s.chef ?? "") && s.chef! > nyDate(Date.now() - 7 * 86400000),
    champion: s.champion,
    name: s.champion_name || champName(s.champion),
    tier: s.tier ?? "",
    winRate: s.core_win_rate ?? null,
    champWinRate: s.champion_win_rate ?? null,
    why: s.why,
    play: s.play ?? "",
    items: (s.items ?? []).map((name) => {
      const page = pages.get(name);
      if (page) return { name, icon: page.icon, href: `/items/${page.slug}` };
      // An upgraded item with no page of its own (Seraph's Embrace, Fimbulwinter...): its own icon, linking to the
      // item it upgrades from.
      const it = upgradedItem(name);
      const from = it ? itemPages().find((p) => p.id % 10000 === TRANSFORMS[String(it.id % 10000)]) : undefined;
      return { name, icon: it?.icon, href: from ? `/items/${from.slug}` : null };
    }),
    augments: (s.augments ?? []).map((a) => ({ name: a.name, rarity: a.rarity.toLowerCase(), core: a.core, icon: a.icon })),
    href: s.href || "/kitchen#chefs-special",
  };
}
