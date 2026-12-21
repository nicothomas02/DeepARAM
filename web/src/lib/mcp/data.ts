// What the DeepARAM MCP server (app/mcp) hands out, built once per deploy by scripts/mcp-data.ts into
// public/mcp-data/: the same public numbers the site's pages show, trimmed to what an assistant needs to answer.
// Public rules (lib/augment-policy.ts): augments are listed by pick rate with no win rate, DeepScore or tier letter;
// those stay owner-only (lib/mcp/owner.ts). Nothing here names where the numbers come from.
import { augmentPages } from "@/lib/augments";
import { championAliases } from "@/lib/champions";
import { championPage } from "@/lib/champion-page";
import { champName, livePatch, liveTiers } from "@/lib/highlights";
import { itemPages } from "@/lib/item-pages";
import { patchName } from "@/lib/patch-name";
import { quickBuild, RARITIES, type Named } from "@/lib/quick-build";
import { readRepoJson } from "@/lib/repo-data";
import { simLeaderboardsPacked } from "@/lib/sim-leaderboards";
import { LEADER_STATS, unpackBoards } from "@/lib/sim-leaderboards-pack";

const SITE = "https://deeparam.com";
const r3 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
const names = (list: Named[] | undefined) => (list ?? []).map((x) => x.name);

export type McpIndex = {
  patch: string | null;
  champions: { id: string; name: string; tier: string; deepScore: number; winRate: number | null; pickRate: number | null }[];
  augments: { id: number; slug: string; name: string; pickRate: number | null }[];
  items: { id: number; slug: string; name: string; tier: string; deepScore: number | null; cost: number }[];
};

export function mcpIndex(): McpIndex {
  return {
    patch: patchName(livePatch()) || null,
    champions: liveTiers()
      .sort((a, b) => b.deepScore - a.deepScore)
      .map((c) => ({ id: c.id, name: c.name, tier: c.tier, deepScore: Math.round(c.deepScore), winRate: r3(c.winRate), pickRate: r3(c.pickRate) })),
    augments: augmentPages()
      .sort((a, b) => b.pickRate - a.pickRate)
      .map((a) => ({ id: a.id, slug: a.slug, name: a.name, pickRate: r3(a.pickRate) })),
    items: itemPages().map((i) => ({ id: i.id, slug: i.slug, name: i.name, tier: String(i.tier), deepScore: i.deepScore === null ? null : Math.round(i.deepScore), cost: i.cost })),
  };
}

export function mcpChampion(alias: string) {
  const q = quickBuild(alias);
  const page = championPage(alias);
  if (!q || !page) return null;
  // Augments by pick rate, as the public champion page lists them.
  const augments = Object.fromEntries(
    RARITIES.map((rarity) => [
      rarity,
      page.augments
        .filter((a) => a.rarity === rarity)
        .sort((a, b) => b.pickRate - a.pickRate)
        .slice(0, 10)
        .map((a) => ({ name: a.name, pickRate: r3(a.pickRate) })),
    ]),
  );
  return {
    id: q.id,
    name: q.name,
    url: `${SITE}/champions/${q.id}`,
    tier: q.tier,
    deepScore: q.deepScore === null ? null : Math.round(q.deepScore),
    winRate: r3(q.winRate),
    skillOrder: q.skills,
    summonerSpells: names(q.spells),
    start: names(q.start),
    core: names(q.items),
    fullBuild: [...names(q.items), ...q.full.map((x) => x.name)],
    rushComponents: names(q.rush),
    situational: q.situational.map((s) => ({ item: s.name, when: s.when, ...(s.replaces ? { replaces: s.replaces.name } : {}), ...(s.why ? { why: s.why } : {}) })),
    augmentUpgrades: q.swaps.map((s) => ({ augment: s.augment.name, upgradesItem: s.item.name })),
    buildStyles: q.builds.map((b) => ({
      style: b.style,
      share: r3(b.share),
      deepScore: Math.round(b.deepScore),
      core: names(b.items),
      fullBuild: [...names(b.items), ...b.full.map((x) => x.name)],
    })),
    mostPickedAugments: augments,
    mayhemBalance: page.modifiers,
  };
}

export function mcpAugment(slug: string) {
  const a = augmentPages().find((x) => x.slug === slug);
  if (!a) return null;
  return {
    name: a.name,
    slug: a.slug,
    url: `${SITE}/augments/${a.slug}`,
    pickRate: r3(a.pickRate),
    pickRank: a.pickRank,
    of: a.of,
    topPickers: [...a.pickers].sort((x, y) => y.pickRate - x.pickRate).slice(0, 15).map((p) => ({ champion: p.name, pickRate: r3(p.pickRate) })),
  };
}

export function mcpItem(slug: string) {
  const i = itemPages().find((x) => x.slug === slug);
  if (!i) return null;
  return {
    name: i.name,
    slug: i.slug,
    url: `${SITE}/items/${i.slug}`,
    cost: i.cost,
    stats: i.stats,
    tier: String(i.tier),
    deepScore: i.deepScore === null ? null : Math.round(i.deepScore),
    buildsFrom: i.from.map((p) => (p.count > 1 ? `${p.count}x ${p.name}` : p.name)),
    buildsInto: i.into.map((p) => p.name),
    topBuilders: [...i.builders]
      .sort((x, y) => y.pickRate - x.pickRate)
      .slice(0, 15)
      .map((b) => ({ champion: b.name, pickRate: r3(b.pickRate), winRate: r3(b.winRate) })),
  };
}

type Tracker = { dataAsOf?: string; entries?: { kind: string; name: string; tag: string; set?: string; lines: { text: string; tag: string }[] }[] };

export function mcpPbe() {
  const t = readRepoJson<Tracker>("data/pbe/tracker.json");
  return {
    livePatch: patchName(livePatch()) || null,
    asOf: t?.dataAsOf ?? null,
    url: `${SITE}/pbe`,
    changes: (t?.entries ?? []).map((e) => ({ kind: e.kind, name: e.name, verdict: e.tag, lines: e.lines.map((l) => l.text) })),
  };
}

/** Simulator leaderboards per champion (lower-case alias): its numbers and its players' most common build, plus the
 *  best build the simulator found for each stat. */
export function mcpSim(): Record<string, unknown> {
  const packed = simLeaderboardsPacked();
  if (!packed) return {};
  const boards = unpackBoards(packed);
  // The board's damage is damage per second (simulator mean_dps); the other stats are per fight.
  const label = Object.fromEntries(LEADER_STATS.map((s) => [s.key, s.key === "dps" ? "Damage per second" : s.label]));
  // Small values (crowd control seconds) keep two decimals so 0.3 s doesn't read as none.
  const num = (v: number) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100);
  const out: Record<string, unknown> = {};
  for (const r of boards.rows) {
    const build = (p: { items: { name: string }[]; augments: { name: string }[] }) => ({ items: p.items.map((x) => x.name), augments: p.augments.map((x) => x.name) });
    out[r.champion.toLowerCase()] = {
      champion: champName(r.champion),
      role: r.role,
      patch: patchName(boards.patch) || boards.patch,
      url: `${SITE}/simulator`,
      commonBuild: build(r),
      stats: Object.fromEntries(Object.entries(r.stats).map(([k, v]) => [label[k] ?? k, num(v)])),
      bestBuildPerStat: Object.fromEntries(
        Object.entries({ ...r.peak, ...r.best }).map(([k, p]) => [label[k] ?? k, { value: num(p.v), ...build(p) }]),
      ),
    };
  }
  return out;
}

export const mcpAliases = () => championAliases();
