import "server-only";
import buildWhoData from "@/data/build-who.json";
import championIds from "@/data/champion-ids.json";
import { byDeepScore, shrunkLifts } from "./aramhex-real";
import { livePatch } from "./highlights";
import { itemPages } from "./item-pages";
import { inMayhem, item, itemRecipe } from "./items";
import { readRepoJson } from "./repo-data";
// Serpent's Fang (Shield Reaver). No other item in the shop cuts shields (item text, 16.24).
import { SERPENTS_FANG } from "./team-fit-score";

// Tier List > Champions > Anti-heal & anti-shield (?cview=team, Nico 2026-12-11: "just keep anti-heal and anti-shield
// best users, full table, include similar items"). Who should build them is build-who.json (research/antiheal: how
// often a champion's damage reaches enemies before they die, 0-100); which item each champion should buy comes from
// its own players' finished items on the live patch (AramHex per-champion counts), DeepScore-style among the items its
// players commonly finish: the one whose buyers won most against the champion's own win rate, shrunk by games
// (lib/aramhex-real.ts).

/** Finished Grievous Wounds items (40% Wounds for 3 s, item text). Only those the Mayhem shop sells and players
 *  actually finish on the live patch are listed (Chemtech Putrifier: no buys on 16.24, so out). */
const ANTIHEAL = [3033, 6609, 3165, 3075, 3011];
/** The 800-gold Grievous Wounds parts: Executioner's Calling, Oblivion Orb, Bramble Vest. Shown with the finished item
 *  they build into, as the cheap early buy. */
const ANTIHEAL_PARTS = [3123, 3916, 3076];

type ItemsFile = Record<string, { all: [number, number]; items: Record<string, [number, number]> }>;
const BW = buildWhoData as { antiheal: Record<string, number>; fang: Record<string, number>; games: Record<string, number> };

export type BuildWhoItem = { id: number; name: string; icon: string; href: string | null };
export type AntihealRow = {
  champion: string;
  score: number;
  games: number;
  /** The anti-heal item this champion's players should finish (null: none of them finish one), and its cheap part. */
  item: number | null;
  part: number | null;
  /** Share of the champion's live games that finished that item. */
  buy: number | null;
};
export type FangRow = { champion: string; score: number; games: number; buy: number | null };
export type BuildWho = {
  patch: string | null;
  antiheal: AntihealRow[];
  fang: FangRow[];
  items: Record<number, BuildWhoItem>;
  /** The items in the order the page lists them. */
  order: number[];
};

const r4 = (n: number) => Math.round(n * 10000) / 10000;

let cache: BuildWho | null = null;
export function buildWho(): BuildWho {
  if (cache) return cache;
  const live = livePatch();
  const latest = readRepoJson<{ latest: string }>("data/aramhex/patches/index.json")?.latest ?? null;
  const patch = [live, latest].find((p) => p && readRepoJson<ItemsFile>(`data/aramhex/patches/${p}/items.json`)) ?? null;
  const file = (patch && readRepoJson<ItemsFile>(`data/aramhex/patches/${patch}/items.json`)) || {};
  const ids = championIds as Record<string, number>;
  // Mode variants (223033) count as the item.
  const counts = (alias: string) => {
    const h = file[String(ids[alias])];
    const c = new Map<number, [number, number]>();
    for (const [k, [g, w]] of Object.entries(h?.items ?? {})) {
      const id = Number(k) >= 100000 ? Number(k) % 10000 : Number(k);
      const o = c.get(id) ?? [0, 0];
      c.set(id, [o[0] + g, o[1] + w]);
    }
    return { all: h?.all ?? [0, 0], c };
  };
  const finished = new Set<number>();
  for (const h of Object.keys(ids)) for (const [id, [g]] of counts(h).c) if (g > 0 && ANTIHEAL.includes(id)) finished.add(id);
  const sold = ANTIHEAL.filter((id) => inMayhem(id) && finished.has(id));
  const partOf = (id: number) => ANTIHEAL_PARTS.find((p) => inMayhem(p) && itemRecipe(id)?.from.includes(p)) ?? null;

  /** The champion's options among `list`, best by DeepScore first. */
  const ranked = (alias: string, list: number[]) => {
    const { all, c } = counts(alias);
    if (!all[0]) return [];
    const base = all[1] / all[0];
    // Only items holding at least a third of the most-finished one's games can lead: anti-heal is bought against
    // healers, so every option's win rate sits below the champion's own, and a rare pick (Thornmail on Yuumi) would
    // otherwise lead on noise.
    const all0 = list.map((id) => ({ id, games: c.get(id)?.[0] ?? 0, wins: c.get(id)?.[1] ?? 0 }));
    const top = Math.max(0, ...all0.map((o) => o.games));
    const opts = all0.filter((o) => o.games > 0 && o.games * 3 >= top);
    const lifts = shrunkLifts(opts.map((o) => ({ games: o.games, wins: o.wins, base })));
    return byDeepScore(opts.map((o, i) => ({ ...o, lift: lifts[i], buy: o.games / all[0] })));
  };

  const antiheal: AntihealRow[] = Object.entries(BW.antiheal).map(([champion, score]) => {
    const best = ranked(champion, sold)[0];
    return {
      champion,
      score,
      games: BW.games?.[champion] ?? 0,
      item: best?.id ?? null,
      part: best ? partOf(best.id) : null,
      buy: best ? r4(best.buy) : null,
    };
  });
  const fang: FangRow[] = Object.entries(BW.fang).map(([champion, score]) => {
    const { all, c } = counts(champion);
    const g = c.get(SERPENTS_FANG)?.[0] ?? 0;
    return { champion, score, games: BW.games?.[champion] ?? 0, buy: all[0] ? r4(g / all[0]) : null };
  });
  const byScore = <T extends { score: number; champion: string }>(a: T, b: T) => b.score - a.score || a.champion.localeCompare(b.champion);
  antiheal.sort(byScore);
  fang.sort(byScore);

  const slug = new Map(itemPages().map((p) => [p.id, p.slug]));
  const items: Record<number, BuildWhoItem> = {};
  const order: number[] = [];
  // Each finished item followed by its cheap part (Mortal Reminder, Executioner's Calling, ...), the order the page lists them.
  const listed = sold.flatMap((id) => [id, partOf(id)]).filter((id): id is number => id !== null);
  for (const id of [...new Set(listed), SERPENTS_FANG]) {
    const it = item(id);
    if (!it) continue;
    items[id] = { id, name: it.name, icon: it.icon ?? "", href: slug.has(id) ? `/items/${slug.get(id)}` : null };
    order.push(id);
  }
  cache = { patch, antiheal, fang, items, order };
  return cache;
}

/** The Tier List's view: the same rows in the same order, without the score and the game counts. Both are measured in
 *  the owner's recorded lobbies (build-who.json), which stay off the public site (Nico 2026-12-14); the order stays. */
export type PublicBuildWho = Omit<BuildWho, "antiheal" | "fang"> & {
  antiheal: Omit<AntihealRow, "score" | "games">[];
  fang: Omit<FangRow, "score" | "games">[];
};
export function publicBuildWho(): PublicBuildWho {
  const w = buildWho();
  return {
    ...w,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    antiheal: w.antiheal.map(({ score, games, ...r }) => r),
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    fang: w.fang.map(({ score, games, ...r }) => r),
  };
}

/** Each champion's anti-heal item, for the desktop app's team-fit.json (alias -> item id). */
export const antihealItems = (): Record<string, number> =>
  Object.fromEntries(buildWho().antiheal.flatMap((r) => (r.item ? [[r.champion, r.item]] : [])));
