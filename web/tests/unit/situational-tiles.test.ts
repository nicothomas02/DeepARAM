import { describe, expect, it } from "vitest";
import { baseItem, situationalTiles } from "@/lib/situational-tiles";

const rows = (...ids: number[]) => ids.map((id) => ({ items: [id] }));

describe("situationalTiles", () => {
  it("never shows an item twice", () => {
    // Amumu: Thornmail is the Armored Impact swap and the top pick against healing.
    const { tiles, joined } = situationalTiles(
      [{ item: 323075 }, { item: 223116 }],
      [
        { situation: "healing", options: rows(323075, 3165) },
        { situation: "magic", options: rows(328020) },
        { situation: "burst", options: rows(3116) },
      ],
    );
    expect(tiles.map((t) => t.item)).toEqual([3165, 328020]);
    expect(joined.get(baseItem(3116))).toEqual(["burst"]);
    const all = [323075, 223116, ...tiles.map((t) => t.item)].map(baseItem);
    expect(new Set(all).size).toBe(all.length);
  });

  it("keeps two situations from landing on the same item", () => {
    const { tiles } = situationalTiles([], [
      { situation: "tanks", options: rows(3036, 3302) },
      { situation: "healing", options: rows(223036, 3033) },
    ]);
    expect(tiles.map((t) => [t.situation, t.item])).toEqual([
      ["tanks", 3036],
      ["healing", 3033],
    ]);
  });
});
