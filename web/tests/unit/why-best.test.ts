import { describe, expect, it } from "vitest";
import { buildWhy } from "@/lib/why-best";
import { AUGMENT_ITEMS, MIN_HOLDERS } from "@/lib/engine/build-engine";
import augmentItems from "@/data/augment-items.json";

describe("buildWhy (champion card's Why these items)", () => {
  it("gives reasons only for items in the build, and no 'what it does' numbers on the public page", () => {
    // Ornn's usual items: Heartsteel and Warmog's are built by most Ornn players; Unending Despair has a mechanism.
    // Mechanism numbers are measured in the owner's recorded lobbies, so the public card never shows them (2026-12-14).
    const ids = [3084, 3083, 2502, 6665];
    const w = buildWhy("Ornn", ids);
    for (const id of [...w.follow, ...w.lines.map((l) => l.id)]) expect(ids).toContain(id);
    for (const l of w.lines) expect(l.effects ?? []).toEqual([]);
  });
});

describe("augment -> item tips", () => {
  it("drop pairs with too few holders for a with-vs-without comparison", () => {
    expect(AUGMENT_ITEMS.every((p) => p.holders >= MIN_HOLDERS)).toBe(true);
    expect(AUGMENT_ITEMS.length).toBe(augmentItems.pairs.filter((p) => p.holders >= MIN_HOLDERS).length);
  });
});
