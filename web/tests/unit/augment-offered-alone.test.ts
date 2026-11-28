import { describe, expect, it } from "vitest";
import { offeredAlone, rankedAugments } from "@/lib/champion-augments";
import { REQUIRES } from "@/lib/engine/build-engine";
import { quickBuilds } from "@/lib/quick-build";
import { whatToBuildData } from "@/lib/what-to-build";

// Flashbang "cannot be rolled unless you have the Flashy augment" (wiki): best-picks lists never name it, since most
// players are never offered it (champion review 2026-11-28: it was Karthus' third silver pick). The full table keeps it.
describe("best augment picks are augments the game offers on their own", () => {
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

  it("still lists Flashbang in Karthus' full augment ranking", () => {
    expect(rankedAugments("Karthus").some((a) => a.id === 1187)).toBe(true);
  });
});
