import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAP_ONLY, offeredAlone, rankedAugments } from "@/lib/champion-augments";
import NAMES from "@/data/augment-names.json";
import { REQUIRES } from "@/lib/engine/build-engine";
import { quickBuilds } from "@/lib/quick-build";
import { whatToBuildData } from "@/lib/what-to-build";

// Flashbang "cannot be rolled unless you have the Flashy augment" (wiki): best-picks lists never name it, since most
// players are never offered it (champion review 2026-11-28: it was Karthus' third silver pick). The full table keeps it.
describe("best augment picks are augments the game offers on their own", () => {
  // These tests are synchronous and together run ~70 s on CI; without a macrotask turn between them vitest's worker
  // can't answer its 60 s "onTaskUpdate" RPC (red main 2026-12-18, d9b599b1). Let the worker breathe between tests.
  afterEach(() => new Promise<void>((r) => setImmediate(r)));
  it("knows Flashbang needs Flashy", () => {
    expect(offeredAlone(1187)).toBe(false);
    expect(offeredAlone(1116)).toBe(true);
  });

  it("leaves locked augments out of every champion's quick-build picks (apps and overlay)", () => {
    for (const q of quickBuilds())
      for (const list of Object.values(q.augments)) for (const a of list) expect(REQUIRES[a.id!], `${q.name}: ${a.name}`).toBeUndefined();
  }, 60_000);

  it("leaves them out of the What to build helper too", () => {
    for (const c of whatToBuildData().champions)
      for (const ids of Object.values(c.augs)) for (const id of ids) expect(REQUIRES[id], `${c.name}: ${id}`).toBeUndefined();
  }, 60_000);

  it("leaves one-map augments out of best picks, every wiki one included", () => {
    // data/wiki/mayhem_augments.json is the wiki's augment text: "This augment is only available on the <map> map."
    const wiki = JSON.parse(readFileSync(join(__dirname, "../../../data/wiki/mayhem_augments.json"), "utf8")) as Record<string, string>;
    const idOf = new Map(Object.entries(NAMES as Record<string, string>).map(([id, n]) => [n, Number(id)]));
    const oneMap = Object.entries(wiki).filter(([, t]) => / only available on the .+? map/.test(t)).map(([n]) => idOf.get(n));
    expect(oneMap).toContain(2119);
    for (const id of oneMap) expect(MAP_ONLY[id!], String(id)).toBeTruthy();
    expect(offeredAlone(2119)).toBe(false);
    for (const q of quickBuilds())
      for (const b of [q, ...(q.builds ?? [])])
        for (const list of Object.values(b.augments)) for (const a of list) expect(MAP_ONLY[a.id!], `${q.name}: ${a.name}`).toBeUndefined();
  }, 60_000);

  it("still lists Flashbang in Karthus' full augment ranking", () => {
    expect(rankedAugments("Karthus").some((a) => a.id === 1187)).toBe(true);
  });
});
