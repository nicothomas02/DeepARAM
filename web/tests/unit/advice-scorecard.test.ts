import { describe, expect, it } from "vitest";
import { cleanAdviceCard } from "@/lib/advice-scorecard";

// The owner's "App vs you" card as the owner app sends it (lib/advice-scorecard.ts): kept as numbers, short plain
// strings and snake_case keys only.
const side = { n: 10, followed: 8, follow_ci: [49, 94], deviations: 2, judged: 2, edge: { mean: -2.3, lo: -3.3, hi: -1.3, n: 2 }, you_right: 0, app_right: 2, too_close: 0 };
const card = {
  updated: "2026-12-10T22:42:00+00:00",
  games: 69,
  augments: side,
  items: side,
  method: "Disagreements judged by the players' real win rates on that champion, a long sentence that is dropped because it is long",
  you_right: { augs: [{ champ: "Yuumi", game: "5693608525", pick: 1001, app: 1002, gap: [2.7, 0.25] }], items: [] },
  app_right: { augs: [{ champ: "<script>", game: "1", pick: 1, app: 2, gap: [-1, 0.1] }], items: [] },
  trend: Array.from({ length: 100 }, (_, i) => ({ week: `2026-${i}`, games: 1, augs: side, items: side })),
  "bad key": 1,
};

describe("cleanAdviceCard", () => {
  it("keeps the card's numbers and names and drops long text, markup and odd keys", () => {
    const c = cleanAdviceCard(card)!;
    expect(c.games).toBe(69);
    expect(c.augments.edge).toEqual({ mean: -2.3, lo: -3.3, hi: -1.3, n: 2 });
    expect(c.you_right.augs[0]).toMatchObject({ champ: "Yuumi", pick: 1001, gap: [2.7, 0.25] });
    expect(c.app_right.augs[0].champ).toBeUndefined();
    expect((c as Record<string, unknown>).method).toBeUndefined();
    expect((c as Record<string, unknown>)["bad key"]).toBeUndefined();
    expect(c.trend.length).toBe(60);
  });

  it("refuses anything that isn't a card", () => {
    expect(cleanAdviceCard(null)).toBeNull();
    expect(cleanAdviceCard({ games: 3 })).toBeNull();
    expect(cleanAdviceCard({ games: "3", augments: side, items: side })).toBeNull();
  });
});
