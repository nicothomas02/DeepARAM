// /data/overlay.json feeds the desktop app's in-game overlay (apps/desktop/ui/overlay.html). These checks keep
// it in step with the champion page's quick build (shared with /data/watch.json) and within Riot's overlay
// rules: static picks only, no augment win rates.
import { describe, expect, it } from "vitest";
import { GET } from "@/app/data/overlay.json/route";
import { GET as watch } from "@/app/data/watch.json/route";
import { feed } from "./feed";
import itemBuySlot from "@/data/item-buy-slot.json";

type Named = { name: string; icon: string | null };
type Champ = {
  id: string;
  name: string;
  icon: string;
  skills: string[];
  ranks?: number[];
  spells: Named[];
  items: Named[];
  augments: Record<"prismatic" | "gold" | "silver", Named[]>;
};

describe("overlay.json", async () => {
  const body = (await feed(GET)) as { patch: string | null; champions: Champ[] };
  const watchBody = (await feed(watch)) as { champions: { id: string; items: string[]; augments: Record<string, string[]> }[] };

  it("marks items players buy after the core (lateItems) for the ranked next-item list", () => {
    // Every late item is one of the champion's scored items whose median buy slot (its own players' where 30+, else all
    // champions') is after the 3-item core; an item its players buy within the core never is.
    const bs = itemBuySlot as { items: Record<string, number>; champions: Record<string, Record<string, number>> };
    const all = body.champions as (Champ & { itemScores?: Record<string, number>; lateItems?: number[]; lateSlots?: Record<string, number> })[];
    let n = 0;
    for (const c of all) {
      const own = bs.champions[c.id.toLowerCase().replace(/[^a-z]/g, "")] ?? {};
      const slot = (i: number) => own[String(i % 10000)] ?? bs.items[String(i % 10000)] ?? 0;
      const late = new Set(c.lateItems ?? []);
      for (const i of Object.keys(c.itemScores ?? {}).map(Number)) expect(late.has(i), `${c.id} ${i}`).toBe(slot(i) > 3);
      for (const i of late) expect(c.itemScores?.[i], `${c.id} ${i}`).toBeTypeOf("number");
      // lateSlots: every scored item its players buy 3rd or later (so every late item), with its median buy slot
      for (const i of Object.keys(c.itemScores ?? {}).map(Number)) expect(c.lateSlots?.[i], `${c.id} ${i}`).toBe(slot(i) >= 3 ? slot(i) : undefined);
      n += late.size;
    }
    expect(n).toBeGreaterThan(0);
  });

  it("lists the champion's other starts, best DeepScore first, without win rates", () => {
    // Nico 2026-12-24: "can app show other starting item options in list before buying it in game?"
    const all = body.champions as (Champ & { startOptions?: { start: { name: string; icon: string | null }[]; deepScore: number; patch?: string; augment?: number; to?: { name: string; icon: string | null } }[] })[];
    expect(all.filter((c) => (c.startOptions?.length ?? 0) > 1).length, "champions with a choice of starts").toBeGreaterThan(130);
    for (const c of all) {
      const ds = (c.startOptions ?? []).map((o) => o.deepScore);
      expect(ds, c.id).toEqual([...ds].sort((a, b) => b - a));
      for (const o of c.startOptions ?? []) {
        expect(Object.keys(o).filter((k) => !["start", "deepScore", "patch", "augment", "to"].includes(k)), c.id).toEqual([]);
        expect(o.start.length, c.id).toBeGreaterThan(0);
        for (const x of o.start) expect(x.icon, `${c.id} ${x.name}`).toBeTruthy();
      }
    }
    // Where nearly all of a start's buyers finish the same item first, it says which (Nico 2026-12-24, Jinx's list: the arrow
    // sent Dagger + Vampiric Scepter to Yun Tal; its buyers build Blade of the Ruined King)
    const scepter = all.flatMap((c) => (c.startOptions ?? []).filter((o) => o.start.map((x) => x.name).sort().join() === "Dagger,Vampiric Scepter").map((o) => o.to));
    expect(scepter.length).toBeGreaterThan(5);
    for (const to of scepter) {
      expect(to?.name).toMatch(/Ruined King/);
      expect(to?.icon).toBeTruthy();
    }
    // A start that wins because of an augment says which, so the app can keep it out until you hold it: Cloth Armor +
    // Chain Vest is Armored Impact's (research/starts-2026-12-24)
    const armor = all.flatMap((c) => (c.startOptions ?? []).filter((o) => o.start.map((x) => x.name).sort().join() === "Chain Vest,Cloth Armor").map((o) => o.augment));
    expect(armor.length).toBeGreaterThan(10);
    expect(armor.filter((a) => a === 3049).length / armor.length, "armor starts marked as Armored Impact's").toBeGreaterThan(0.9);
    // Guardian's Hammer, too rarely bought for a DeepScore, only where its holders keep up with Guardian's Blade's
    // ("Think some low pr high wr items like guardian's hammer should be considered"), and without the numbers
    const rare = (body.champions as (Champ & { rareStart?: { start: { name: string; icon: string | null }[]; ahead: boolean; than: string } })[]).filter((c) => c.rareStart);
    expect(rare.map((c) => c.id)).toContain("Zeri");
    expect(rare.map((c) => c.id)).not.toContain("Irelia");
    for (const c of rare) {
      expect(c.rareStart!.start.map((x) => x.name), c.id).toEqual(["Long Sword", "Guardian's Hammer"]);
      expect(Object.keys(c.rareStart!).sort(), c.id).toEqual(["ahead", "start", "than"]);
      for (const x of c.rareStart!.start) expect(x.icon, c.id).toBeTruthy();
    }
  });

  it("names the patch the way players do", () => {
    expect(body.patch).toMatch(/^2\d\.\d{1,2}$/);
  });

  it("has every champion with icons for the build", () => {
    expect(body.champions.length).toBeGreaterThan(150);
    for (const c of body.champions) {
      expect(c.icon).toBe(`/icons/champions/${c.id}.webp`);
      for (const r of ["prismatic", "gold", "silver"] as const) {
        expect(c.augments[r].length).toBeLessThanOrEqual(3);
        for (const a of c.augments[r]) expect(a.icon).toMatch(/^\/icons\/augments\/\d+\.webp$/);
      }
    }
  });

  it("carries non-standard max ranks, so Udyr's R is maxed like a basic ability", () => {
    const udyr = body.champions.find((c) => c.id === "Udyr")!;
    expect(udyr.ranks).toEqual([6, 6, 6, 6]);
    expect(udyr.skills).toContain("R");
    expect(body.champions.find((c) => c.id === "Garen")!.ranks).toBeUndefined();
    for (const c of body.champions) if (!c.ranks?.length || c.ranks[3] < c.ranks[0]) expect(c.skills).not.toContain("R");
  });

  it("matches the watch app's quick build", () => {
    const byId = new Map(watchBody.champions.map((c) => [c.id, c]));
    for (const c of body.champions) {
      const w = byId.get(c.id)!;
      expect(c.items.map((i) => i.name)).toEqual(w.items);
      expect(c.augments.gold.map((a) => a.name)).toEqual(w.augments.gold);
    }
  });

  it("carries no raw win rates or pick rates; augments carry DeepScore only", () => {
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/winRate|pickRate|"tier"/);
    // DeepScore on the champion is shown on the overlay (Nico 2026-11-20), as a 0-100 whole number.
    const scores = [...text.matchAll(/"deepScore":(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(scores.length).toBeGreaterThan(0);
    for (const s of scores) expect(Number.isInteger(s) && s >= 0 && s <= 100).toBe(true);
  });
});
