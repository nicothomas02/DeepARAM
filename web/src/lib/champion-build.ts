// One champion's build-engine inputs (app/data/champion-build/<Alias>): the same data the apps plan from (the overlay,
// damage types, augment picks, why-best and mechanism feeds), cut to what plan() reads for this champion, so the
// champion page's crit picker (components/champion/CritPicker.tsx) plans with the shared engine from a small file.
// tests/unit/crit-build.test.ts checks it plans the same as the full feeds.
import { augmentPicks } from "@/lib/augment-picks";
import { damageTypes } from "@/lib/damage-types";
import { keyIn, type Kinds, type OverlayChamp, type Picks, type Profiles, type WhyData } from "@/lib/engine/build-engine";
import { mechanismProfiles } from "@/lib/mechanisms";
import { overlayChampion } from "@/lib/overlay-champion";
import { quickBuild } from "@/lib/quick-build";
import { destinyByChampion } from "@/lib/weapon-of-destiny";
import { whyBestData } from "@/lib/why-best";

export type ChampionBuildData = {
  champ: OverlayChamp;
  kinds: Kinds;
  picks: Picks;
  why: WhyData;
  profiles: Profiles | null;
};

// Built once per worker: every champion's file reads the same feeds.
let feeds: { picks: Picks; kinds: Kinds; why: WhyData; profiles: Profiles | null; destiny: Map<string, { name: string; icon: string | null }> } | null = null;
const shared = () =>
  (feeds ??= {
    picks: augmentPicks() as unknown as Picks,
    kinds: damageTypes() as unknown as Kinds,
    why: whyBestData(),
    profiles: mechanismProfiles() ? { items: mechanismProfiles()!.items } : null,
    destiny: new Map(destinyByChampion().map((r) => [r.champion, { name: r.item.name, icon: r.item.icon || null }])),
  });

/** Only this champion's rows of a champion-keyed table (the engine looks them up by the champion's key). */
const one = <T,>(table: Record<string, T> | undefined, alias: string): Record<string, T> => {
  const k = keyIn(table, alias);
  return k && table ? { [k]: table[k] } : {};
};

export function championBuildData(alias: string): ChampionBuildData | null {
  const q = quickBuild(alias);
  if (!q) return null;
  const f = shared();
  return {
    champ: overlayChampion(q, f.destiny.get(q.id) ?? null) as unknown as OverlayChamp,
    kinds: f.kinds,
    // builds stays whole: a build switch can borrow another champion's class build (engine classBuild)
    picks: { augments: f.picks.augments, styles: f.picks.styles, builds: f.picks.builds, champions: one(f.picks.champions, alias), pairs: one(f.picks.pairs, alias) },
    why: { kit: f.why.kit, follow: one(f.why.follow, alias), traits: one(f.why.traits, alias) },
    profiles: f.profiles,
  };
}
