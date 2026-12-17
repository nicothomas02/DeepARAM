// English names, icons and tiers of every augment and finished item, plus each champion's Riot class, for My Stats
// (components/AppStats.tsx): the saved games only carry ids. Built once per deploy.
import augmentNames from "@/data/augment-names.json";
import championIds from "@/data/champion-ids.json";
import { augmentPages } from "@/lib/augments";
import { championTagData } from "@/lib/champion-tags";
import { spell } from "@/lib/fill";
import { builtItems, item, itemTier } from "@/lib/items";
import type { TagInfo } from "@/lib/tag-info";

export const dynamic = "force-static";

export function GET() {
  // tier: legendary, boots, epic, basic, starter... so My Stats ranks items only against their own tier (Nico 12-11)
  const items: Record<number, { name: string; icon: string | null; tier: string }> = {};
  for (const id of builtItems()) {
    const it = item(id);
    if (it?.name) items[id] = { name: it.name, icon: it.icon ?? null, tier: itemTier(id) };
  }
  // Each champion's first class tag (Mage, Tank…), keyed by champion id, and how those classes look.
  const { tags, info } = championTagData();
  const classes: Record<number, string> = {};
  const classInfo: TagInfo = {};
  for (const [alias, id] of Object.entries(championIds as Record<string, number>)) {
    const cls = (tags[alias] ?? tags[alias.replace(/^Jade_/, "")] ?? []).find((t) => info[t]?.kind === "class");
    if (!cls) continue;
    classes[id] = cls;
    classInfo[cls] = info[cls];
  }
  // Each augment's page address, for links from a saved game.
  const augmentSlugs = Object.fromEntries(augmentPages().map((a) => [a.id, a.slug]));
  // Summoner spells Mayhem offers (My Stats' spell picks, Nico 2026-12-17).
  const spells: Record<number, { name: string; icon: string }> = {};
  for (const id of [1, 3, 4, 6, 7, 13, 14, 21, 32]) {
    const sp = spell(id);
    if (sp) spells[id] = { name: sp.name, icon: sp.icon };
  }
  return Response.json({ augments: augmentNames, augmentSlugs, items, classes, classInfo, spells });
}
