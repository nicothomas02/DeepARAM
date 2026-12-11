import "server-only";
import { buildTabStyles, labelFits, pathStyle, tabDeepCore, tabPath, type ChampionPage } from "./champion-page";
import { championPlaystyles, STYLE_LABEL, type FunStyle } from "./fun-builds";
import { labelRoles } from "./items";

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
    for (const f of projectedTabs(alias, covered, new Set(out.map((x) => x.key))))
      if (!f.combo) out.push({ key: f.key, style: f.style, kind: "projected", items: projectedPath(f) });
  return out;
}

const isBootsId = (id: number) => tabPath({ items: [id] }).length === 0;
const projectedPath = (f: FunStyle) => f.items.map((x) => x.id).filter((id) => !isBootsId(id));

/**
 * The projected tabs (the champion's other playstyles, lib/fun-builds.ts) a page shows beside its real tabs, each named
 * by its items: a playstyle whose items read as another style (labelFits, labelRoles) takes that style's name, and one
 * whose style a tab already shows (`covered`, real tabs first, then earlier projected ones) is left out. Hybrid (augment
 * pair) playstyles keep their own name. Nico 2026-12-07: Yasuo's "AP" playstyle held Riftmaker and on-hit items. `keys`:
 * the real tabs' keys; a projected tab whose style is one of them (Aatrox's "lethality" build reads as Fighter) takes
 * "<style>-projected", so no two tabs share a key.
 */
export function projectedTabs(alias: string, covered: Set<string>, keys: Set<string> = new Set()): FunStyle[] {
  const seen = new Set(covered);
  const out: FunStyle[] = [];
  for (const f of championPlaystyles(alias)) {
    if (f.combo) {
      out.push(f);
      continue;
    }
    const items = projectedPath(f);
    const style = labelFits(f.style, items, labelRoles) ? f.style : pathStyle(items, labelRoles, f.style);
    if (!style || seen.has(style) || !labelFits(style, items, labelRoles)) continue;
    seen.add(style);
    const key = keys.has(style) ? `${style}-projected` : style;
    out.push(style === f.style && key === f.key ? f : { ...f, style, key, label: STYLE_LABEL[style] ?? style });
  }
  return out;
}

/** The tabs whose name doesn't fit their items (labelFits). */
export function tabLabelMismatches(alias: string, p: ChampionPage): TabPathRow[] {
  return pageTabPaths(alias, p).filter((t) => !labelFits(t.style, t.items, labelRoles));
}
