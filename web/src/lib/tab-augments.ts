import "server-only";
import converterData from "@/data/augment-converters.json";
import augmentNames from "@/data/augment-names.json";
import { DAMAGE_SHARE } from "./build-labels";
import { damageTypes } from "./damage-types";
import { behindAlone, unlocksFor } from "./unlocks";

// Build tabs whose style relies on holding certain augments (Nico 2026-12-07: "Maybe add an '!' in front of build tabs
// that rely on specific augment(s) like ap qiyana needing overloaded/escapade"). The page marks them with "!" and
// lists the augments. Read from data the page already has, for every champion alike:
// - a Hybrid tab: the augment pair it is built around (data/fun-builds.json `combo`), both needed;
// - a niche or played tab off the champion's damage type (an AP tab on a champion whose damage is mostly physical, a
//   crit, lethality or fighter tab on a mostly-magic one): its trigger augments, the ones after which its players
//   switch to that style (data/estimates/niche_builds.json, z >= 4), converters into that style first;
// - a niche or played tab in the champion's own damage type: only when the simulator has the style behind the usual
//   build on its own and one of its triggers closes the gap (lib/unlocks.ts, the panel's "Unlocks with");
// - a projected playstyle off the champion's damage type: the converters among its augments that turn the champion's
//   stats into that style (escAPADe for AP items on a physical champion, ADAPt for AD items on a magic one...).

export type NeededAugment = { id: number; name: string; icon: string };
export type TabNeeds = { all: boolean; augments: NeededAugment[] };

type Converter = { name: string; kind: string; champs: "ap" | "ad" | null; on?: boolean };
const CONVERTERS = (converterData as unknown as { pairs: Record<string, Converter> }).pairs;
const NAMES = augmentNames as Record<string, string>;
/** The build styles a converter's re-priced item tag feeds (augment_converters.py `kind`). */
const KIND_STYLES: Record<string, string[]> = {
  SpellDamage: ["ap", "enchanter"],
  Damage: ["fighter", "lethality", "crit", "onhit"],
  CriticalStrike: ["crit"],
  OnHit: ["onhit"],
  AttackSpeed: ["onhit"],
  Health: ["tank", "fighter"],
};
const AD_STYLES = new Set(["crit", "lethality", "fighter"]);
/** At most this many augments on a tab's marker, the strongest first. */
const MAX_SHOWN = 6;

const augment = (id: number): NeededAugment | null => (NAMES[String(id)] ? { id, name: NAMES[String(id)], icon: `/icons/augments/${id}.webp` } : null);
const listOf = (ids: number[]) => [...new Set(ids)].flatMap((id) => augment(id) ?? []).slice(0, MAX_SHOWN);

/** "ap" or "ad" when the champion's damage is mostly one type (lib/build-labels DAMAGE_SHARE), else null. */
export function championType(alias: string): "ap" | "ad" | null {
  const m = (damageTypes().champions as Record<string, number>)[alias];
  if (m === undefined) return null;
  return m >= DAMAGE_SHARE ? "ap" : m <= 1 - DAMAGE_SHARE ? "ad" : null;
}

/** A style off the champion's own damage type: AP on a physical champion, crit, lethality or fighter on a magic one. */
export function offType(alias: string, style: string | null | undefined): boolean {
  const t = championType(alias);
  return !!style && ((style === "ap" && t === "ad") || (AD_STYLES.has(style) && t === "ap"));
}

/** Converter augments that turn this champion's stats into the style. */
export function convertersInto(alias: string, style: string, ids: number[]): number[] {
  const t = championType(alias);
  return ids.filter((id) => {
    const c = CONVERTERS[String(id)];
    return !!c && c.on !== false && (c.champs === null || c.champs === t) && (KIND_STYLES[c.kind] ?? []).includes(style);
  });
}

/** A niche or played tab's augments (`style`: the style it shows; `own`: the build's style in the data). */
export function nicheNeeds(alias: string, style: string | null, own: string, triggers: number[]): TabNeeds | null {
  if (!triggers.length || !style) return null;
  if (offType(alias, style)) {
    const conv = convertersInto(alias, style, triggers);
    const ids = [...conv, ...triggers.filter((t) => !conv.includes(t))];
    return { all: false, augments: listOf(ids) };
  }
  if (style !== own || !behindAlone(alias, own)) return null;
  const ids = unlocksFor(alias, own, triggers).map((u) => u.augment);
  return ids.length ? { all: false, augments: listOf(ids) } : null;
}

/** A projected playstyle's augments: its pair for a Hybrid tab, converters into an off-type style otherwise. */
export function projectedNeeds(alias: string, style: string, augments: number[], combo?: number[]): TabNeeds | null {
  if (combo?.length) return { all: true, augments: listOf(combo) };
  if (!offType(alias, style)) return null;
  const ids = convertersInto(alias, style, augments);
  return ids.length ? { all: false, augments: listOf(ids) } : null;
}
