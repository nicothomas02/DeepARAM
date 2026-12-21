import "server-only";
import championIds from "@/data/champion-ids.json";
import { livePatch } from "./highlights";
import { itemPages } from "./item-pages";
import { readRepoJson } from "./repo-data";

// What players who hold an augment build differently (Nico 2026-12-21, idea 3 of his VOD notes: augment-conditional
// item builds; data/cn/augment_items.py): per champion and common augment, each item's share of the holders' games
// against its share in all of the champion's games. "Build for your augments" shows the items holders build clearly
// more (at least SHIFT_POINTS more of their games, MIN_GAMES games), beside the Simulator's best items with it, so the
// real habit and the simulated best sit side by side. Pick shares only: item win rates with an augment are augment
// information, kept off the public page (lib/augment-policy.ts).
export const SHIFT_POINTS = 0.05; // data/cn/augment_items.py applies it (and MIN_GAMES 300, the top 4) when it saves

type File = { version: string; champions: Record<string, Record<string, [number, number, number][]>> };
export type RealItem = { id: number; name: string; icon: string; slug: string; share: number; usual: number };

const IDS = championIds as Record<string, number>;
let cache: { patch: string | null; file: File | null } | null = null;

function file(): File | null {
  const patch = livePatch();
  if (!cache || cache.patch !== patch) cache = { patch, file: patch ? readRepoJson<File>(`data/cn/augment_items/${patch}.json`) : null };
  return cache.file;
}

/** Augment id -> the finished items its holders on this champion build clearly more than the champion's players overall. */
export function augmentRealItems(alias: string): Record<number, RealItem[]> {
  const c = file()?.champions[String(IDS[alias] ?? -1)];
  if (!c) return {};
  const pages = new Map(itemPages().map((p) => [p.id, p]));
  // Items the augment itself hands out (Wooglet's Witchcap's free Needlessly Large Rod) say nothing about the build.
  const granted = new Set(
    (readRepoJson<{ grantedItems?: { id: number; augmentId: number }[] }>("guide/augment_rules.json")?.grantedItems ?? []).map((g) => `${g.augmentId}-${g.id}`),
  );
  const out: Record<number, RealItem[]> = {};
  for (const [aug, rows] of Object.entries(c)) {
    const more = rows.flatMap(([id, share, usual]) => {
      const p = pages.get(id);
      // Finished items only: a component held more just means the holders are partway to something.
      return p?.icon && !p.into.length && !granted.has(`${aug}-${id}`) && share - usual >= SHIFT_POINTS ? [{ id, name: p.name, icon: p.icon, slug: p.slug, share, usual }] : [];
    });
    if (more.length) out[Number(aug)] = more;
  }
  return out;
}
