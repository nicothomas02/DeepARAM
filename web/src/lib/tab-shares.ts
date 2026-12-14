// The champion card's build tabs' play shares (Nico 2026-12-11: "adding build tabs is over 100% play rate"). Each tab
// reads the share of the champion's legendary buys of the style it displays (each buy split across its item's styles,
// so the styles add up to 100%): a niche or played tab too, and a tab whose path reads as another style than its build
// (Ornn's card tab reads Tank, his 89%, not the 4% of the fighter build it came from). A style no tab displays counts
// toward the biggest tab of its kind (AP, tank or AD), and what is left shows as "Other". A played variant (Yunara's
// on-hit build around Sword of the Blossoming Dawn) is a slice of its base style's tab, not added on top.
// Display only: the apps and the engine keep the builds' own shares.

export type ShareTab = {
  key: string;
  /** The style the tab displays (its name). */
  style: string | null;
  /** A played variant's own share of buys and its base style. */
  variant?: { base: string; share: number };
  /** A projected (simulator-only) tab: no share. */
  projected?: boolean;
};

const kindOf = (x: string) => (x === "ap" || x === "enchanter" ? "ap" : x === "tank" ? "tank" : "ad");

export function tabShares(split: Record<string, number>, tabs: ShareTab[]): { share: Record<string, number>; other: number } {
  const real = tabs.filter((t) => !t.projected && t.style);
  const share: Record<string, number> = {};
  // the tab that holds each style: a variant only where no other tab displays its base style
  const holder = new Map<string, string>();
  for (const t of real) if (!t.variant && !holder.has(t.style!)) holder.set(t.style!, t.key);
  for (const t of real) if (t.variant && !holder.has(t.variant.base)) holder.set(t.variant.base, t.key);
  for (const [style, v] of Object.entries(split)) {
    const at =
      holder.get(style) ??
      [...holder.entries()].filter(([s]) => kindOf(s) === kindOf(style)).sort((a, b) => (split[b[0]] ?? 0) - (split[a[0]] ?? 0))[0]?.[1];
    if (at) share[at] = (share[at] ?? 0) + v;
  }
  // a variant beside its base tab: its own share, taken out of the base tab's
  for (const t of real) {
    if (!t.variant || holder.get(t.variant.base) === t.key) continue;
    const base = holder.get(t.variant.base);
    const s = Math.min(t.variant.share, base ? (share[base] ?? 0) : t.variant.share);
    share[t.key] = s;
    if (base) share[base] = (share[base] ?? 0) - s;
  }
  for (const t of real) share[t.key] ??= 0;
  const sum = Object.values(share).reduce((a, b) => a + b, 0);
  return { share, other: Math.max(0, 1 - sum) };
}

/** Tabs under this share hide behind the row's "See more" (Nico 2026-12-11: "Projected + under 1%"). */
export const SHOWN_MIN_SHARE = 0.01;

/**
 * Which tabs the row shows by default: the tab the card opens on (always, even projected or under 1%), and every real
 * tab with at least SHOWN_MIN_SHARE of play; projected tabs and real ones under it wait behind "See more". Display only:
 * the tabs keep their keys and order.
 */
export function shownTabs<T extends { key: string; projected?: boolean; share?: number }>(tabs: T[], open?: string): { shown: Set<string>; hidden: number } {
  const shown = new Set(tabs.filter((t, i) => t.key === open || (!open && i === 0) || (!t.projected && (t.share ?? 0) >= SHOWN_MIN_SHARE)).map((t) => t.key));
  return { shown, hidden: tabs.length - shown.size };
}
