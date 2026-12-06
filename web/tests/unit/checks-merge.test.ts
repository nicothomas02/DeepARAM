import { describe, expect, it } from "vitest";
import { checks, mergeSimTraps, type Finding } from "@/lib/checks";

const trap = (champ: string, pts: string): Finding => ({
  id: `sim-${champ}-berserkers`,
  kind: "sim",
  status: "trap",
  title: `Berserker's Greaves on ${champ}`,
  champions: [{ id: champ, name: champ, icon: "", href: null }],
  augments: [],
  items: [{ id: "3006", name: "Berserker's Greaves", icon: "", href: null }],
  theory: "",
  practice: `In real games, ${champ}'s builds with Berserker's Greaves win ${pts} points less often than their builds without it.`,
  test: null,
});

describe("Kitchen traps", () => {
  it("merges the same simulator trap on several champions into one card, each champion keeping its own line", () => {
    const out = mergeSimTraps([trap("Draven", "4.5"), trap("Kayle", "3.5"), trap("Yunara", "5.9")]);
    expect(out).toHaveLength(1);
    expect(out[0].champions.map((c) => c.id)).toEqual(["Draven", "Kayle", "Yunara"]);
    expect(out[0].practice).toContain("3.5 to 5.9 points");
    expect(out[0].perChampion?.Kayle).toContain("3.5 points");
  });

  it("leaves no two trap cards about the same items and augments", () => {
    const sim = checks().traps.filter((f) => f.kind === "sim");
    const keys = sim.map((f) => `${f.status}|${f.items.map((i) => i.id)}|${f.augments.map((a) => a.id)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
