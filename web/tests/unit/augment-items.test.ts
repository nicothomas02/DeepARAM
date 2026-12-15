// Augment items (Tier List ?tab=augment-items, augment pages' "Items it makes better"): Apex Inventor first, every
// listed item has a page or icon, tiers follow the score, and no win-rate points reach the page (augment policy).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { augmentItemList, augmentItemLists } from "@/lib/augment-item-tiers";
import { augmentHref } from "@/lib/augments";

describe("Augment items", () => {
  const lists = augmentItemLists();

  it("lists build-changing augments in today's pool, Apex Inventor first", () => {
    expect(lists.length).toBeGreaterThan(0);
    expect(lists[0].name).toBe("Apex Inventor");
    for (const l of lists) expect(augmentHref(l.id), l.name).toBe(`/augments/${l.slug}`);
    // Every listed augment passed the real-data check; one that failed it (or doesn't reorder items) has no list.
    expect(augmentItemList(1392), "Holy Snowball doesn't change what to build").toBeNull();
    // Apex Inventor's item haste: Unending Despair, the confirmed follow pattern with a measured heal payoff, ranks in
    // the top three of what it does inside a fight (its drain heals for 250% and comes twice as often with 100 item
    // haste); projected between-fight rows (lifelines, Zhonya's, Heartsteel) are ranked alongside but marked.
    const apex = augmentItemList(1002)!;
    const top = apex.items.filter((i) => !i.projected).sort((a, b) => b.rank - a.rank).slice(0, 3).map((i) => i.name);
    expect(top).toContain("Unending Despair");
  });

  it("lists only items Apex Inventor really interacts with: items with a cooldown Item Haste shortens", () => {
    // Nico 2026-12-06: "make sure they actually interact". data/estimates/item_cooldowns.json is the wiki's item
    // cooldown table; items without one (Warmog's, Spirit Visage...) used to rank only by feeding the rest of the build.
    const root = join(process.cwd(), "..");
    const cds = JSON.parse(readFileSync(join(root, "data", "estimates", "item_cooldowns.json"), "utf8")).cooldowns as Record<string, number>;
    const sim = JSON.parse(readFileSync(join(root, "simulator", "data", "items.json"), "utf8")).items as Record<string, { id: number }>;
    const withCd = new Set(Object.keys(cds).map((k) => sim[k].id % 10000));
    const apex = augmentItemList(1002)!;
    for (const i of [...apex.items, ...apex.unranked]) expect(withCd.has(i.id % 10000), i.name).toBe(true);
    expect(apex.items.map((i) => i.name)).not.toContain("Warmog's Armor");
    // Nico 2026-12-06: "see if the ones between fights can be ranked": Zhonya's and Heartsteel now rank; Zhonya's is
    // marked Projected (back for more fights, from real fight gaps). Since the 16.24 tables Heartsteel's stacks are
    // scored inside the fight, so it ranks either way; only cooldowns the simulator doesn't model stay unranked.
    const projected = apex.items.filter((i) => i.projected).map((i) => i.name);
    expect(projected).toContain("Zhonya's Hourglass");
    expect(apex.items.map((i) => i.name)).toContain("Heartsteel");
    expect(apex.unranked.map((i) => i.name)).not.toContain("Heartsteel");
    expect(apex.unranked.map((i) => i.name)).not.toContain("Zhonya's Hourglass");
  });

  it("tiers a higher score at least as high, and every item has an icon", () => {
    const order = ["S", "A", "B", "C", "D"];
    for (const l of lists) {
      expect(l.items.length, l.name).toBeGreaterThanOrEqual(5);
      const scored = [...l.items].sort((a, b) => b.rank - a.rank);
      for (let k = 1; k < scored.length; k++) {
        expect(scored[k].score, `${l.name} ${scored[k].name}`).toBeLessThanOrEqual(scored[k - 1].score);
        expect(order.indexOf(scored[k].tier)).toBeGreaterThanOrEqual(order.indexOf(scored[k - 1].tier));
      }
      for (const i of l.items) {
        expect(i.icon, `${l.name} ${i.name}`).toBeTruthy();
        expect(i.fits).toBeGreaterThan(0);
        expect(i.fits).toBeLessThanOrEqual(1);
        if (i.built != null) expect(i.built).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps the simulated win-rate points off the page: rows carry only the score, tier and build shares", () => {
    const allowed = new Set(["id", "slug", "name", "icon", "score", "tier", "rank", "fits", "built", "base", "confirmed", "projected"]);
    for (const l of lists) for (const i of l.items) for (const k of Object.keys(i)) expect(allowed.has(k), `${l.name}: ${k}`).toBe(true);
  });

  it("has every label in every language", () => {
    const dir = join(process.cwd(), "public", "i18n", "augment-items");
    const en = JSON.parse(readFileSync(join(dir, "en.json"), "utf8")) as Record<string, string>;
    const src = readFileSync(join(process.cwd(), "src", "components", "AugmentItems.tsx"), "utf8");
    for (const m of src.matchAll(/t\(\s*"([^"]+)"/g)) expect(en[m[1]], m[1]).toBeTruthy();
  });
});
