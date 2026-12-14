/** Build style names as the card's build tabs show them (data/estimates/build_archetypes.json styles). */
export const ARCH_LABEL: Record<string, string> = { crit: "Crit", onhit: "On-hit", ap: "AP", lethality: "Lethality", fighter: "Fighter", tank: "Tank", enchanter: "Enchanter" };

/** A build tab's label: "Niche: Enchanter" for a niche build, else the style's name. */
export const buildLabel = (style: string, niche?: boolean) => (niche ? `Niche: ${ARCH_LABEL[style] ?? style}` : (ARCH_LABEL[style] ?? style));

// The damage type a Tier List row shows next to its build style (lib/tier-styles.ts; Nico 2026-12-04: "ap Mordekaiser").
/** "AP" when at least this share of the champion's damage is magic, "AD" at or below 1 minus it; between: no type. */
export const DAMAGE_SHARE = 0.6;

/** Styles whose name already says the damage type, so the row doesn't repeat it (AP Kayle, crit Bel'Veth). */
const IMPLIED: Record<string, "AP" | "AD"> = { ap: "AP", crit: "AD", onhit: "AD", lethality: "AD" };

/** The damage type a row shows next to its style: null when the style names it or the champion's damage is mixed. */
export function rowDamage(style: string | null, magicShare: number | undefined): "AP" | "AD" | null {
  if (style && IMPLIED[style]) return null;
  if (magicShare === undefined) return null;
  const type = magicShare >= DAMAGE_SHARE ? "AP" : magicShare <= 1 - DAMAGE_SHARE ? "AD" : null;
  // Enchanters are AP unless said otherwise (an AD enchanter like Senna still shows AD).
  return style === "enchanter" && type === "AP" ? null : type;
}


// A small stat icon per build style on build tabs, Tier List rows and fun builds
// (Nico 2026-12-04: "see if build path tabs can use icons like that"; 12-05: "icon next to champ tag in tier list too"):
// the game's own crit icon and rune stat-shard icons, self-hosted.
const SHARD = "/assets/cd/latest/game/assets/perks/statmods/statmods";
// Nico's picks (2026-12-11): fighter the AD sword, lethality armor penetration and enchanter heal and shield power (the
// game's stat text icons), tank plain health.
export const STYLE_ICON: Record<string, string> = {
  crit: "/assets/ux/floatingtext/criticon.png",
  onhit: `${SHARD}attackspeedicon.png`,
  lethality: "/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/assets/ux/fonts/texticons/lol/statsicon/scaleapen.png",
  fighter: `${SHARD}attackdamageicon.png`,
  ap: `${SHARD}abilitypowericon.png`,
  tank: `${SHARD}healthscalingicon.png`,
  enchanter: "/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/assets/ux/fonts/texticons/lol/statsicon/scalehealshield.png",
};

/** The Stat Anvil's icon (the crit picker's shards, a projected playstyle's two anvils). */
export const ANVIL_ICON = "/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/assets/items/icons2d/220000_statanvil.png";
