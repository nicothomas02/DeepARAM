// Automatic champion page review, step 1 (thread "Review every champion's build automatically", Nico 2026-12-05):
// dump what each champion page shows (card tabs, Recommended, Most popular, build styles, More playstyles, skill
// order, Tier List row style) plus the item rows behind it, so review.py can read every page the way Nico does.
// Run from web/:  npx vite-node --config vitest.config.ts ../research/page-review/dump.ts [out.json]
import { writeFileSync } from "node:fs";
import { championPage, pathStyle, buildStyles } from "../../web/src/lib/champion-page";
import { champList } from "../../web/src/lib/champions";
import { itemRoles, item } from "../../web/src/lib/items";
import { tierStyles } from "../../web/src/lib/tier-styles";
import { championPlaystyles } from "../../web/src/lib/fun-builds";
import championIds from "../../web/src/data/champion-ids.json";

const out = process.argv[2] ?? "/tmp/page-review/pages.json";
const ids = championIds as Record<string, number>;
const row = (r: any) =>
  r && {
    items: r.items,
    boots: r.boots ?? null,
    bootsAt: r.bootsAt ?? null,
    winRate: r.winRate,
    pickRate: r.pickRate,
    games: r.games ?? null,
    deepScore: r.deepScore ?? null,
    rest: r.rest ?? null,
    picks: (r.full ?? []).map((x: any) => x.items[0]),
    later: (r.later ?? []).map((x: any) => ({ items: x.items, winRate: x.winRate, pickRate: x.pickRate, games: x.games ?? null, deepScore: x.deepScore ?? null })),
  };
const single = (r: any) => ({ items: r.items, winRate: r.winRate, pickRate: r.pickRate, games: r.games ?? null, deepScore: r.deepScore ?? null, tier: r.tier ?? null });

const tiers = tierStyles();
const roles: Record<number, string[]> = {};
const names: Record<number, string> = {};
const note = (ids: number[]) => ids.forEach((i) => ((roles[i] ??= itemRoles(i)), (names[i] ??= item(i)?.name ?? String(i))));
const champs: any[] = [];
for (const { id: alias, name } of champList()) {
  const p = championPage(alias);
  if (!p) continue;
  const c = {
    alias,
    name,
    id: ids[alias],
    winRate: p.winRate,
    styleShare: p.styleShare,
    critShare: p.critShare,
    typeShare: p.typeShare,
    tierStyle: tiers.styles[alias] ?? null,
    magicShare: tiers.magic[alias] ?? null,
    coreStyle: p.coreStyle,
    popular: row(p.popular),
    core: p.core.slice(0, 5).map(row),
    full: p.full.slice(0, 5).map(row),
    recommended: p.recommended && { core: row(p.recommended.core), style: p.recommended.style, start: p.recommended.start?.items ?? null },
    cardStart: p.cardStart?.items ?? null,
    builds: p.builds.map((b) => ({ style: b.style, main: b.main, niche: !!b.niche, share: b.share, games: b.games, winRate: b.winRate, deepScore: b.deepScore, core: row(b.core), pathStyle: pathStyle(b.core.items, itemRoles), skills: b.skills.slice(0, 2).map((s) => ({ max: s.max, levels: s.levels, winRate: s.winRate, pickRate: s.pickRate, games: s.games ?? null })) })),
    skills: p.skills.slice(0, 4).map((s) => ({ max: s.max, levels: s.levels, winRate: s.winRate, pickRate: s.pickRate, games: s.games ?? null, deepScore: (s as any).deepScore ?? null })),
    items: p.items.map(single),
    augments: p.augments.map((a) => ({ id: a.id, rarity: a.rarity, pickRate: a.pickRate, winRate: a.winRate ?? null, games: a.games ?? null, pooled: a.pooled ?? null })),
    playstyles: championPlaystyles(alias).map((s) => ({ style: s.style, verdict: s.verdict, items: s.items.map((i) => i.id), mean: s.mean, best: s.best })),
  };
  note([...(p.popular?.items ?? []), ...p.core.flatMap((r) => [...r.items, ...(r.rest ?? []), ...(r.full ?? []).map((x: any) => x.items[0]), ...(r.later ?? []).flatMap((x) => x.items)]), ...p.full.flatMap((r) => r.items), ...(p.recommended?.core.items ?? []), ...p.builds.flatMap((b) => [...b.core.items, ...(b.core.full ?? []).map((x) => x.items[0])]), ...(p.recommended?.core.full ?? []).map((x) => x.items[0]), ...(p.popular?.full ?? []).map((x) => x.items[0]), ...p.items.flatMap((r) => r.items), ...c.playstyles.flatMap((s) => s.items)]);
  champs.push(c);
}
const itemsOut = Object.fromEntries(Object.keys(roles).map((i) => [i, { name: names[+i], roles: roles[+i], styles: buildStyles(roles[+i]) }]));
writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), champions: champs, items: itemsOut }));
console.log(`page-review dump: ${champs.length} champions, ${Object.keys(itemsOut).length} items -> ${out}`);
