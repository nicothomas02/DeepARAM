import skinData from "@/data/profile-banner.json";

// The site owner's profile picture and banner, picked from his own games (Nico 2026-12-14: "automatically set
// deeparam profile picture to my most played champion's illustration icon. Same with banner but for skin splash I use
// most"). The picture is his most played champion's icon; the banner is the splash of the skin he plays most, counted
// as that champion's games times the share of them recorded in that skin (the app has recorded the skin of each game
// since late November, so a champion's older games count in the skin he uses on it now). Skins and their self-hosted
// splashes come from scripts/owner_skins.py. Only the owner's own pages show skins.

/** Per champion alias: [skin num, skin name, games recorded in it], most used first. */
export type OwnerSkins = Record<string, [number, string, number][]>;
export type Ranked = { alias: string; n: number }[];
export type OwnerArt = { icon: string | null; banner: { alias: string; num: number; name: string; path: string } | null };

export const OWNER_SKINS = (skinData as unknown as { skins: OwnerSkins }).skins;

/** `ranked`: the owner's champions with games played, most first. */
export function pickArt(ranked: Ranked, skins: OwnerSkins = OWNER_SKINS): OwnerArt {
  let best: { alias: string; num: number; name: string; score: number } | null = null;
  for (const { alias, n } of ranked) {
    const list = skins[alias];
    if (!list?.length) continue;
    const recorded = list.reduce((a, s) => a + s[2], 0);
    for (const [num, name, games] of list) {
      const score = (n * games) / recorded;
      if (!best || score > best.score) best = { alias, num, name, score };
    }
  }
  return {
    icon: ranked[0]?.alias ?? null,
    banner: best ? { alias: best.alias, num: best.num, name: best.name, path: `/assets/profile/${best.alias}_${best.num}.webp` } : null,
  };
}
