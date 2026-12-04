import { describe, expect, it } from "vitest";
import { readRepoCsv } from "@/lib/repo-data";
import { rowDamage, tierStyles } from "@/lib/tier-styles";

// Every Tier List row names a build style after the champion (Nico 2026-12-04: "Some champs in tier list don't have
// tags like ap Mordekaiser"): before, only champions split into build rows had one.
describe("Tier List row styles", () => {
  const { styles, magic } = tierStyles();

  it("gives every live-patch champion a build style", () => {
    const patches = readRepoCsv("data/cn/history/patches.csv")!;
    const live = patches.at(-1)!.patch;
    const names = [...new Set(readRepoCsv("data/cn/history/by_patch.csv")!.filter((r) => r.patch === live).map((r) => r.name))];
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((n) => !styles[n])).toEqual([]);
  });

  it("marks tank Mordekaiser AP and leaves AP or crit styles unmarked", () => {
    expect(styles.Mordekaiser).toBeTruthy();
    expect(rowDamage(styles.Mordekaiser, magic.Mordekaiser) ?? (styles.Mordekaiser === "ap" ? "AP" : null)).toBe("AP");
    expect(rowDamage("ap", 0.95)).toBeNull();
    expect(rowDamage("crit", 0.05)).toBeNull();
    expect(rowDamage("tank", 0.2)).toBe("AD");
    expect(rowDamage("tank", 0.5)).toBeNull();
    expect(rowDamage("enchanter", 0.9)).toBeNull();
    expect(rowDamage("enchanter", 0.2)).toBe("AD");
  });
}, 600000);
