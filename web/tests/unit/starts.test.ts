import { describe, expect, it } from "vitest";
import ids from "@/data/champion-ids.json";
import { championPage, STARTING_GOLD } from "@/lib/champion-page";
import { itemParts, itemRecipe, itemTier } from "@/lib/items";

// Nico 2026-11-24: the default start mustn't come from an augment rush, and no card or build style is left without
// a start (data/estimates/first_item_starts.py fills the ones the feeds don't cover, marked estimated).
describe("starting items on the cards", () => {
  const pages = Object.keys(ids)
    .filter((a) => !a.startsWith("Jade_"))
    .flatMap((a) => {
      const p = championPage(a);
      return p ? [[a, p] as const] : [];
    });

  it("give every card and every build style a start", () => {
    const missing = pages.flatMap(([a, p]) => [
      ...(p.core.length && !p.cardStart ? [`${a} card`] : []),
      ...p.builds.filter((b) => !b.start).map((b) => `${a} ${b.style}`),
    ]);
    expect(missing).toEqual([]);
  }, 600000);

  it("never default to a start an augment drives", () => {
    const driven = pages.flatMap(([a, p]) => (p.cardStart?.augment ? [a] : []));
    expect(driven).toEqual([]);
  }, 600000);

  // Nico 2026-11-24: a start above the starting gold needs extra gold (the Debonair headliner, Upgrade augments).
  it("never default to a start above the starting gold", () => {
    const cost = (items: number[]) => items.reduce((s, i) => s + (itemRecipe(i)?.price ?? 0), 0);
    const over = pages.flatMap(([a, p]) => [p.cardStart, ...p.builds.map((b) => b.start)].flatMap((r) => (r && cost(r.items) > STARTING_GOLD ? [`${a}: ${r.items.join("+")}`] : [])));
    expect(over).toEqual([]);
  }, 600000);

  // Nico 2026-12-06 (Morgana): no Tear start unless an item of the build is made from it, or the champion really needs
  // the early mana (a Tear start wins more than every start without it, beyond noise).
  it("start with Tear only when the build makes something of it or the champion needs the mana", () => {
    const tearless = pages.flatMap(([a, p]) =>
      [[p.cardStart, p.core[0]] as const, ...p.builds.map((b) => [b.start, b.core] as const)].flatMap(([st, c]) => {
        if (!st?.items.some((i) => i % 10000 === 3070) || p.earlyMana) return [];
        const path = [...(c?.items ?? []), ...(c?.rest ?? []), ...(c?.boots !== undefined ? [c.boots] : [])];
        return path.some((i) => itemParts(i).includes(3070)) ? [] : [`${a}: ${st.items.join("+")}`];
      }),
    );
    expect(tearless).toEqual([]);
  }, 600000);

  // Nico 2026-12-24 (Ashe, Jinx): the start leads into the item bought first, on the path as listed and when the app
  // opens it with another of its items (startByFirst).
  it("changes the start with the first item only to one that builds into it", () => {
    let n = 0;
    const standalone = (i: number) => ["starter", "consumable"].includes(itemTier(i));
    for (const [a, p] of pages) {
      for (const [core, list] of [[p.core[0], p.startByFirst], [p.recommended?.core, p.recommended?.startByFirst]] as const) {
        for (const x of list ?? []) {
          const parts = [...itemParts(x.first), x.first, ...(core?.boots !== undefined ? [core.boots, ...itemParts(core.boots)] : [])];
          expect(x.start.items.filter((i) => !parts.includes(i) && !standalone(i)), `${a} ${x.first}`).toEqual([]);
          expect(x.start.augment ?? x.start.earlier ?? null, `${a} ${x.first}`).toBeNull();
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(0);
  }, 600000);

  // Nico's card 2026-12-24 (Zilean): the Recommended path's start is picked for its own first item, not the card core's.
  it("gives the Recommended path the best followed start that builds its first item", () => {
    const z = championPage("Zilean")!;
    const best = z.starting.filter((r) => !r.augment && !r.earlier && (r.games ?? 0) >= 2000 && r.items.every((i) => i % 10000 === 3070 || itemParts(z.recommended?.core.items[0] ?? z.core[0].items[0]).includes(i)))
      .sort((x, y) => (y.deepScore ?? 0) - (x.deepScore ?? 0))[0];
    if (best) expect((z.recommended?.start ?? z.cardStart)?.items).toEqual(best.items);
  }, 600000);
});
