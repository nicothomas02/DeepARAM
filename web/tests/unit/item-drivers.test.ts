import { describe, expect, it } from "vitest";
import { CORR_MAX_PICK, CORR_MIN_LIFT, DRIVER_LABEL, driverItem, itemDrivers, MAX_DRIVERS, rareWinner, timesPart, timesText } from "@/lib/item-drivers";
import drivers from "@/data/item-drivers.json";
import { championPage } from "@/lib/champion-page";
import pools from "../../../simulator/data/augment_pools.json";
import simAugs from "../../../simulator/data/augments.json";

// Why players buy a situational item (data/item-drivers.json, Nico 2026-12-06): held augments from the champion's
// live pool and enemy or ally lineups, strongest first, correlation not cause.
const ALL_POOL = Object.values((drivers as { items: Record<string, { drivers: { aug?: number }[] }> }).items).flatMap((v) => v.drivers.flatMap((d) => (d.aug ? [d.aug] : [])));

describe("item drivers", () => {
  it("Kaenic Rookern: more enemy magic damage, unless the tile already says Vs magic damage", () => {
    expect(itemDrivers(2504, [])).toEqual([{ kind: "magic", rel: expect.any(Number) }]);
    expect(itemDrivers(2504, [], "magic")).toEqual([]);
  });

  it("Serpent's Fang: enemy shields (kits and items count once)", () => {
    const d = itemDrivers(6695, []);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: "shields" });
    expect(itemDrivers(6695, [], "shields")).toEqual([]);
  });

  it("Spirit Visage: Courage of the Colossus, then Rejuvenation, only from the champion's pool", () => {
    expect(itemDrivers(3065, ALL_POOL).map((d) => ("augment" in d ? d.augment : d.kind))).toEqual([1018, 1067]);
    expect(itemDrivers(3065, [1067]).map((d) => ("augment" in d ? d.augment : d.kind))).toEqual([1067]);
    expect(itemDrivers(3065, [])).toEqual([]);
  });

  it("keeps at most two, in the file's order", () => {
    for (const id of Object.keys((drivers as { items: object }).items)) expect(itemDrivers(Number(id), ALL_POOL).length).toBeLessThanOrEqual(MAX_DRIVERS);
    expect(itemDrivers(6653, ALL_POOL).map((d) => ("augment" in d ? d.augment : d.kind))).toEqual([1045, 2128]);
  });

  it("reads map variants and tear forms as the bought item", () => {
    expect(driverItem(223065)).toBe(3065);
    expect(driverItem(3040)).toBe(3003);
    expect(itemDrivers(223065, [1018])).toHaveLength(1);
  });

  it("shows the multiple, 1 + rel", () => {
    expect(timesText(1)).toBe("2");
    expect(timesText(0.49)).toBe("1.5");
    expect(timesText(15.57)).toBe("17");
    expect(timesPart(1)).toEqual({ t: "{n}× as likely", v: { n: "2" } });
    // capped: Protein Shake -> Locket of the Iron Solari is 47x on a tiny base rate
    expect(timesPart(19)).toEqual({ t: "{n}× as likely", v: { n: "20" } });
    expect(timesPart(46.5)).toEqual({ t: "{n}×+ as likely", v: { n: "20" } });
  });

  it("only rarely bought items that win a lot carry the icon", () => {
    expect(rareWinner({ lift: CORR_MIN_LIFT, pickRate: CORR_MAX_PICK })).toBe(true);
    expect(rareWinner({ lift: CORR_MIN_LIFT - 0.001, pickRate: 0.01 })).toBe(false);
    expect(rareWinner({ lift: 0.05, pickRate: CORR_MAX_PICK + 0.001 })).toBe(false);
  });

  it("names every lineup driver in the data", () => {
    for (const v of Object.values((drivers as { items: Record<string, { drivers: { kind?: string }[] }> }).items))
      for (const d of v.drivers) if (d.kind) expect(DRIVER_LABEL[d.kind as keyof typeof DRIVER_LABEL]).toBeTruthy();
  });

  it("keeps buyers' win rates out of the site's copy", () => {
    for (const v of Object.values((drivers as { items: Record<string, { drivers: object[] }> }).items))
      for (const d of v.drivers) {
        expect(Object.keys(d)).toEqual(expect.arrayContaining(["rel", "z"]));
        expect(Object.keys(d).some((k) => /win|n_/.test(k))).toBe(false);
      }
  });

  it("Yunara's Sword of the Blossoming Dawn: its only driver (Mercy's Strike) isn't in her live pool, so nothing", () => {
    const p = championPage("Yunara")!;
    const pool = p.augments.map((x) => x.id);
    const live = (pools as { pools: Record<string, string[]> }).pools["804"];
    // the simulator's live pool is her page's augments that it models (build_augment_pools.py): on a new patch's
    // carry-over days the page also lists new augments the simulator's live data doesn't have yet (16.24: Surge Field)
    const modeled = new Set(Object.values((simAugs as { augments: Record<string, { id: number }> }).augments).map((a) => a.id));
    expect(pool.filter((id) => modeled.has(id)).length).toBe(live.length);
    expect(pool).not.toContain(2133);
    expect(pool).not.toContain(1379); // Upgrade Sword of the Blossoming Dawn
    expect(live).not.toContain("upgrade_sword_of_blossoming_dawn");
    // her Sword of the Blossoming Dawn row was a rare winner until the 2026-12-13 stats push (lift now just under
    // CORR_MIN_LIFT); either way her live pool holds none of its drivers
    const row = p.items.find((r) => r.items[0] % 10000 === 4011)!;
    expect(row.pickRate).toBeLessThanOrEqual(CORR_MAX_PICK);
    expect(itemDrivers(row.items[0], pool)).toEqual([]);
    expect(itemDrivers(row.items[0], [2133])).toEqual([{ augment: 2133, rel: expect.any(Number) }]);
  });
});
