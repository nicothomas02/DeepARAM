import { describe, expect, it } from "vitest";
import { cardGaps, cardRowIndex } from "@/lib/card-vs-table";
import type { ItemRow } from "@/lib/card-score";

// The Full build card against the Full builds table (site review 2026-12-12): display only.
const row = (items: number[], pickRate: number, deepScore: number, extra: Partial<ItemRow> = {}): ItemRow => ({ items, pickRate, deepScore, winRate: 0.52, lift: 0, games: pickRate * 300_000, ...extra });
const isBoots = (i: number) => i === 3020 || i === 3008;
const card: ItemRow = { items: [2503, 4645, 3089], boots: 3020, full: [row([4646], 0.3, 60), row([3135], 0.3, 60)], winRate: 0.53, pickRate: 0.006, lift: 0.02, deepScore: 71 };

describe("card vs Full builds table", () => {
  it("finds the card's own row whatever the order", () => {
    const rows = [row([3020, 3089, 3157, 4645, 4646, 6655], 0.05, 80), row([3135, 4646, 3089, 3020, 4645, 2503], 0.02, 70)];
    expect(cardRowIndex(card, rows)).toBe(1);
    expect(cardRowIndex({ ...card, full: [] }, rows)).toBe(-1);
  });
  it("takes a row that differs only in its boots when no row holds the card's own boots", () => {
    const rows = [row([3008, 3089, 3135, 4645, 4646, 2503], 0.02, 70)];
    expect(cardRowIndex(card, rows)).toBe(-1);
    expect(cardRowIndex(card, rows, isBoots)).toBe(0);
  });
  it("names the reasons the card passes a higher row over", () => {
    const top = row([3020, 3089, 3157, 4645, 4646, 6655], 0.06, 60);
    expect(cardGaps(row([2503, 3020, 3089, 3102, 4645, 4646], 0.01, 73), card, [top], [], isBoots)).toEqual(["few"]);
    expect(cardGaps(row([3020, 3089, 3102, 4645, 4646, 6655], 0.05, 80), card, [top], [], isBoots)).toEqual(["core"]);
    expect(cardGaps(row([2503, 3020, 3089, 3102, 4645, 4646], 0.05, 73, { estimated: true }), card, [top], [], isBoots)).toEqual(["estimated"]);
    expect(cardGaps(row([2503, 3020, 3089, 3102, 4645, 6655], 0.05, 73), card, [top], [4646], isBoots)).toEqual(["must"]);
    expect(cardGaps(row([2503, 3020, 3089, 3102, 4645, 4646], 0.05, 73), card, [top], [], isBoots)).toEqual(["slots"]);
  });
});
