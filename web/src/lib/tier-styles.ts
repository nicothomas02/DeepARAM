import "server-only";
import { championPage } from "./champion-page";
import { damageTypes } from "./damage-types";
import { readRepoJson } from "./repo-data";
import championIds from "@/data/champion-ids.json";
export { rowDamage, DAMAGE_SHARE } from "./build-labels";

// The build style and damage type every Tier List row shows after the champion's name (Nico 2026-12-04: "Some champs
// in tier list don't have tags like ap Mordekaiser"). Before, only champions split into build rows had a style.

type Archetype = { style: string; share: number };

/** Each champion's main style (its champion page's leading build, as the card's first tab shows it) and magic share. */
export function tierStyles(): { styles: Record<string, string>; magic: Record<string, number> } {
  const arch = readRepoJson<{ champions: Record<string, Archetype[]> }>("data/estimates/build_archetypes.json")?.champions ?? {};
  const magic = damageTypes().champions as Record<string, number>;
  const styles: Record<string, string> = {};
  for (const [alias, id] of Object.entries(championIds as Record<string, number>)) {
    const p = championPage(alias);
    // The card's first tab (Recommended when shown, else the main path); champions without a card path take their
    // most played style from the public build estimates.
    const most = [...(arch[String(id)] ?? [])].sort((a, b) => b.share - a.share)[0]?.style;
    const style = p?.recommended?.style ?? p?.coreStyle ?? most;
    if (style) styles[alias] = style;
  }
  return { styles, magic: Object.fromEntries(Object.entries(magic).filter(([a]) => a in championIds)) };
}
