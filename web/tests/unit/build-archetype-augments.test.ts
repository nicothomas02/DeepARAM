import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { quickBuilds } from "@/lib/quick-build";

// A build style's augments (data/estimates/build_archetypes.py): the champion's augments whose official build tags fit
// the style, where a tag naming a style the champion has no build of doesn't count. The card then takes the three
// best by DeepScore from all of them, not from the six most picked.
const TAG_STYLES: Record<string, string> = { crit: "crit", attack_speed: "onhit", on_hit: "onhit", ap: "ap", ability_power: "ap",
  pen: "lethality", lethality: "lethality", tank: "tank", support: "enchanter", fighter: "fighter" };
type Arch = { style: string; augments: Record<string, number[]> };
const ARCH = JSON.parse(readFileSync(join(process.cwd(), "..", "data", "estimates", "build_archetypes.json"), "utf8")).champions as Record<string, Arch[]>;
const TAGS = JSON.parse(readFileSync(join(process.cwd(), "..", "data", "official", "augment-build-tags.json"), "utf8")) as Record<string, string[]>;

describe("build style augments", () => {
  it("sends a tagged augment only to builds of a style it names, when the champion has one", () => {
    for (const [cid, rows] of Object.entries(ARCH)) {
      const present = new Set(rows.map((r) => r.style));
      for (const r of rows)
        for (const id of Object.values(r.augments).flat()) {
          const named = (TAGS[String(id)] ?? []).map((t) => TAG_STYLES[t]).filter((s) => present.has(s));
          if (named.length) expect(named, `${cid} ${r.style} ${id}`).toContain(r.style);
        }
    }
  });

  it("keeps crit Samira's most picked prismatic, Draw Your Sword (tagged attack speed; she has no on-hit build)", () => {
    const samira = quickBuilds().find((q) => q.id === "Samira")!;
    expect(samira.builds.map((b) => b.style)).not.toContain("onhit");
    expect(samira.augments.prismatic.map((a) => a.id)).toContain(1134);
  }, 60_000);
});
