import "server-only";
import data from "@/data/fun-builds.json";
import championIds from "@/data/champion-ids.json";
import augmentNames from "@/data/augment-names.json";
import { item } from "./items";
import { champName } from "./highlights";

// Fun builds and rare playstyles (Nico 2026-11-30): every playstyle of a champion (AP, on-hit, crit, lethality, bruiser,
// tank) with its best simulated build, judged by its average and by its best 5% of matchups against the champion's usual
// build at its own best (both get their best augments and 2 Gold stat anvils). research/fun-builds/README.md builds the
// data (web/src/data/fun-builds.json). Everything here is Projected: simulator only, no real games behind it.
// The comparison line is the champion's own playstyle with its items searched the same way; where no searched style
// matches the usual build (enchanters, mixed usual builds) the styles are "unrated": shown, with no numbers.

export type Verdict = "high-ceiling" | "close" | "behind" | "tech" | "unrated";
type RawStyle = {
  style: string;
  items: number[];
  augments: number[];
  anvils: string[];
  mean: number;
  best: number;
  bestLow: number;
  wins: number;
  verdict: string;
  flags: string[];
  cues: string[];
  usual: boolean;
  rare: number[];
  // combo playstyles (research/augment-pairs): the pair, its synergy beyond the two alone (% value, and its lower
  // bound), the build's average when only one of the pair shows up, and the share of games offering both
  combo?: number[];
  synergy?: number;
  synergyLow?: number;
  synergySim?: number;
  ifOnly?: Record<string, number>;
  bothOffered?: number;
};
type RawChamp = { id: number; role: string; noise: number; usual: { items: number[]; augments: number[]; anvils: string[] }; styles: RawStyle[] };

export type Icon = { id: number; name: string; icon: string | null };
export type FunStyle = Omit<RawStyle, "items" | "augments" | "verdict" | "combo"> & { verdict: Verdict; items: Icon[]; augments: Icon[]; label: string; key: string; combo?: Icon[] };
export type FunChampion = { alias: string; name: string; role: string; styles: FunStyle[] };

export const STYLE_LABEL: Record<string, string> = { ap: "AP", onhit: "On-hit", crit: "Crit", lethality: "Lethality", fighter: "Bruiser", tank: "Tank", combo: "Hybrid" };
export const CUE_LABEL: Record<string, string> = {
  tanky: "tanky teams",
  squishy: "squishy teams",
  "low-mr": "teams low on magic resist",
  "low-armor": "teams low on armor",
  "ad-heavy": "AD-heavy teams",
  "ap-heavy": "AP-heavy teams",
};

const ALIAS: Record<number, string> = Object.fromEntries(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
const NAMES = augmentNames as Record<string, string>;
const itemIcon = (id: number): Icon => ({ id, name: item(id)?.name ?? "", icon: item(id)?.icon ?? null });
const augIcon = (id: number): Icon => ({ id, name: NAMES[String(id)] ?? "", icon: NAMES[String(id)] ? `/icons/augments/${id}.webp` : null });

function shape(s: RawStyle): FunStyle {
  const combo = s.combo?.map(augIcon);
  return {
    ...s,
    verdict: s.verdict as Verdict,
    label: STYLE_LABEL[s.style] ?? s.style,
    // an augment-pair playstyle's tab is "Hybrid" (Nico 2026-12-07, was "Combo"); its old ?build=combo-… key still opens it
    key: combo ? `hybrid-${s.combo!.join("-")}` : s.style,
    items: s.items.map(itemIcon),
    augments: s.augments.map(augIcon),
    combo,
  };
}

/** A combo playstyle is shown only when its pair drives it (the same items without the pair score within noise:
 *  "theme unused") and its best matchups reach the usual build. */
const showCombo = (s: RawStyle) => !s.flags.includes("theme unused") && s.verdict !== "behind";

let cache: FunChampion[] | null = null;
function all(): FunChampion[] {
  if (cache) return cache;
  cache = Object.values((data as { champions: Record<string, RawChamp> }).champions)
    .filter((c) => ALIAS[c.id])
    .map((c) => ({
      alias: ALIAS[c.id],
      name: champName(ALIAS[c.id]),
      role: c.role,
      // A style whose best build is the champion's usual one isn't a new playstyle; a tank or support search that
      // gave up its job isn't shown either.
      styles: c.styles.filter((s) => !s.usual && !s.flags.includes("gives up its role job") && (!s.combo || showCombo(s))).map(shape),
    }));
  return cache;
}

/** A verdict's label (fun-builds namespace). */
export const VERDICT_LABEL: Record<Verdict, string> = {
  "high-ceiling": "High ceiling",
  close: "Close at its best",
  behind: "Behind even at its best",
  tech: "Simulator rates it higher",
  unrated: "Not compared",
};
const VERDICT_RANK: Verdict[] = ["high-ceiling", "close", "tech", "behind", "unrated"];

/** A champion's other playstyles, each a projected build tab on its page (Nico 2026-12-06: fun builds and More
 *  playstyles moved into the build tabs): highest ceiling first, then the best matchups' gain. */
export const championPlaystyles = (alias: string): FunStyle[] =>
  [...(all().find((c) => c.alias === alias)?.styles ?? [])].sort((a, b) => VERDICT_RANK.indexOf(a.verdict) - VERDICT_RANK.indexOf(b.verdict) || b.best - a.best);

/** "+4.9%" / "−15.6%" with a real minus sign. */
export const signedPct = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}%`;
