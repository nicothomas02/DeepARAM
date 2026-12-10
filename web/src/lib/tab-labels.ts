import "server-only";
import { buildTabStyles, labelFits, tabDeepCore, tabPath, type ChampionPage } from "./champion-page";
import { championPlaystyles } from "./fun-builds";
import { styleRoles } from "./items";

// The champion page's build tabs as their names and the items each opens on, read the way the page draws them
// (app/champions/[alias]/page.tsx): a check that every tab's name fits its build (Nico 2026-12-06: "make sure builds
// match. For example, only tank item in 'tank' Yunara build is titanic hydra").

export type TabPathRow = { key: string; style: string | null; kind: "recommended" | "main" | "style" | "niche" | "played" | "projected"; items: number[] };

export function pageTabPaths(alias: string, p: ChampionPage): TabPathRow[] {
  const rec = p.recommended;
  const out: TabPathRow[] = [];
  const popularOf = (core: ChampionPage["core"][number]) => (rec && p.popular && core === p.core[0] ? p.popular : core);
  if (p.builds.length > 1) {
    const t = buildTabStyles(p);
    for (const i of t.order) {
      const b = p.builds[i];
      const isRec = !!rec && i === t.recAt;
      const core = isRec ? rec!.core : b.main ? popularOf(b.core) : tabDeepCore(alias, b);
      const kind = isRec ? "recommended" : b.played ? "played" : b.niche ? "niche" : b.main ? "main" : "style";
      out.push({ key: b.style, style: t.shown[i] ?? b.style, kind, items: tabPath(core) });
    }
  } else if (p.core[0]) {
    out.push({ key: "build", style: rec?.style ?? p.popularStyle, kind: rec ? "recommended" : "main", items: tabPath(rec?.core ?? popularOf(p.core[0])) });
  }
  const covered = new Set(out.flatMap((x) => (x.style ? [x.style] : [])));
  if (out.length)
    for (const f of championPlaystyles(alias))
      if (!f.combo && !covered.has(f.style)) out.push({ key: f.key, style: f.style, kind: "projected", items: f.items.map((x) => x.id).filter((id) => !isBootsId(id)) });
  return out;
}

const isBootsId = (id: number) => tabPath({ items: [id] }).length === 0;

/** The tabs whose name doesn't fit their items (labelFits). */
export function tabLabelMismatches(alias: string, p: ChampionPage): TabPathRow[] {
  return pageTabPaths(alias, p).filter((t) => !labelFits(t.style, t.items, styleRoles));
}
