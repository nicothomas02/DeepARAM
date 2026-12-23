import "server-only";
import { readdirSync } from "node:fs";
import championIds from "@/data/champion-ids.json";
import { livePatch } from "./highlights";
import { readRepoJson, repoHas, repoPath } from "./repo-data";

// What holding one augment adds to another on each champion, in win-rate points, from real games
// (data/cn/pair_points.py; Nico 2026-12-22, "Real results first"). lib/augment-synergy.ts uses these for every pair
// they cover; hand rules only fill in the pairs with too few games.
const DIR = "data/cn/pair_points";
const IDS = championIds as Record<string, number>;

type File = { version: string; champions: Record<string, [number, number, number][]> };

const parts = (v: string) => v.split(".").map(Number);
const order = (a: string, b: string) => parts(a)[0] - parts(b)[0] || (parts(a)[1] ?? 0) - (parts(b)[1] ?? 0);

/** The newest version at or before the live patch: a new patch keeps the last one's until it has the games. */
export function pairPointsVersion(versions: string[], live: string | null): string | undefined {
  return versions.filter((v) => !live || order(v, live) <= 0).sort(order).at(-1);
}

let file: File | null | undefined;
function load(): File | null {
  if (file === undefined) {
    const versions = repoHas(DIR) ? readdirSync(repoPath(DIR)).flatMap((f) => (/^\d+\.\d+\.json$/.test(f) ? [f.slice(0, -5)] : [])) : [];
    const v = pairPointsVersion(versions, livePatch());
    file = v ? readRepoJson<File>(`${DIR}/${v}.json`) : null;
  }
  return file;
}

/** The champion's pairs real games speak for: [a, b, points], a < b. A pair near 0 is there when a hand rule covers it. */
export const pairPoints = (alias: string): [number, number, number][] => load()?.champions[String(IDS[alias] ?? -1)] ?? [];
