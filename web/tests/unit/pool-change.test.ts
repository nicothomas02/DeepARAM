// Per-champion augment pools (lib/pool-change.ts): the Patches recap's "Champion pool changes" and the augment page's
// "Not offered to" list, checked on saved patches.
import { describe, expect, it } from "vitest";
import { augmentPool, globalMoves, poolMoves } from "@/lib/pool-change";

const ARMORED_IMPACT = "3049";
const ECHO_CAST = "2062";
const ETHEREAL_WEAPON = "1029";

describe("champion augment pools", () => {
  it("sees Armored Impact leave fighters' pools on 16.22 but stay for tanks", () => {
    const m = poolMoves("16.21", "16.22").find((x) => x.id === ARMORED_IMPACT);
    expect(m?.cut).toEqual(expect.arrayContaining(["Fiora", "Yasuo", "Hecarim"]));
    expect(augmentPool(ARMORED_IMPACT, "16.22")?.offered).toEqual(expect.arrayContaining(["Malphite", "Rammus"]));
  });

  it("sees Echo Cast come back to Morgana on 16.24", () => {
    expect(poolMoves("16.23", "16.24").find((x) => x.id === ECHO_CAST)?.back).toContain("Morgana");
  });

  it("finds nothing when a patch is compared with itself (a carried patch-day table)", () => {
    expect(poolMoves("16.24", "16.24")).toEqual([]);
  });

  it("lists Lux as not offered Ethereal Weapon on 16.24, with every champion on one side", () => {
    const p = augmentPool(ETHEREAL_WEAPON, "16.24")!;
    expect(p.notOffered).toContain("Lux");
    expect(p.offered).not.toContain("Lux");
    expect(new Set([...p.offered, ...p.notOffered]).size).toBe(p.offered.length + p.notOffered.length);
  });

  it("has no augment in a patch's pools that no champion is offered", () => {
    expect(augmentPool("999999", "16.24")).toBeNull();
  });
});

describe("augments switched off or back for every champion", () => {
  it("finds Spirit Bomb off on 16.21 and back on 16.23 (2104)", () => {
    expect(globalMoves("16.20", "16.21").off).toContain("2104");
    expect(globalMoves("16.22", "16.23").on).toContain("2104");
    expect(globalMoves("16.24", "16.24")).toEqual({ off: [], on: [] });
  });
});

