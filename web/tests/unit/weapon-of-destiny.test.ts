// Weapon of Destiny tab: every ranked item is a Legendary item with a page, its per-takedown stats add up to the
// augment's 200 gold, and the tiers follow the DeepScore from real games with the augment (AramHex, 2026-11-23).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import championIds from "@/data/champion-ids.json";
import { itemPages } from "@/lib/item-pages";
import { destinyByChampion, destinyForOverlay, weaponOfDestiny } from "@/lib/weapon-of-destiny";
import { aramhexHistory, poolTables } from "@/lib/aramhex-real";

describe("Weapon of Destiny ranking", () => {
  const data = weaponOfDestiny()!;
  const pages = new Map(itemPages().map((i) => [i.id, i]));

  it("ranks the Legendary items players make their Weapon, with real games", () => {
    expect(data.gold).toBe(200);
    // AramHex lists each champion's Weapon items with 1,000+ games and 2%+ of its holders (16.23 seq 22, a two-day
    // window: 23 items; 16.22 had 30+).
    expect(data.rows.length).toBeGreaterThan(15);
    for (const r of data.rows) expect(r.games, r.name).toBeGreaterThan(0);
    // Items without a page (Mayhem's Hubris) are Legendary items only seen in core builds: some champion buys them first.
    for (const r of data.rows) if (r.slug) expect(pages.get(r.id)?.tier, r.name).toBe("legendary");
    else expect(r.share, r.name).toBeGreaterThan(0);
  });

  it("gives each item only upgradeable stats, shared equally", () => {
    // One takedown's worth of a single stat, from the augment's values (1,000 gold buys 30 AD, 375 Health ...;
    // 26.22 cut Lethality from 35 to 20 per 1,000 gold).
    const alone: Record<string, number> = { ad: 6, ap: 10, hp: 75, armor: 10, mr: 10, ah: 4, crit: 0.05, as: 0.08, lethality: 4, lifesteal: 0.05 };
    for (const r of data.rows) {
      const keys = Object.keys(r.perTakedown);
      for (const k of keys) if (k in alone) expect(r.perTakedown[k], `${r.name} ${k}`).toBeCloseTo(alone[k] / keys.length, 4);
    }
  });

  it("tiers a higher DeepScore at least as high, with shares that add up", () => {
    const order = ["S", "A", "B", "C", "D"];
    const scored = [...data.rows].sort((a, b) => b.rank - a.rank);
    for (let k = 1; k < scored.length; k++) {
      expect(order.indexOf(scored[k].tier)).toBeGreaterThanOrEqual(order.indexOf(scored[k - 1].tier));
      expect(scored[k].score).toBeLessThanOrEqual(scored[k - 1].score);
    }
    const total = data.rows.reduce((s, r) => s + r.share, 0);
    expect(total).toBeGreaterThan(0.95);
    expect(total).toBeLessThan(1.01);
    for (const r of data.rows) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      if (r.best) expect(championIds).toHaveProperty(r.best);
    }
  });

  it("ranks by win rate above each champion's own Weapon of Destiny average, not raw win rate", () => {
    // AramHex 16.23 sends no holder wins in its destiny table; with a zero baseline the list ranked raw win rate
    // (Yun Tal first at 59%, a marksman item on champions that win more anyway). The baseline now comes from the
    // champion's own augment row, so the order must not simply follow raw win rate.
    const real = JSON.parse(readFileSync(join(process.cwd(), "..", "data/aramhex/patches/16.23/destiny.json"), "utf8")) as Record<string, { items: Record<string, [number, number]> }>;
    const raw = new Map<number, [number, number]>();
    for (const c of Object.values(real)) for (const [id, [n, k]] of Object.entries(c.items)) {
      const t = raw.get(Number(id)) ?? [0, 0];
      raw.set(Number(id), [t[0] + n, t[1] + k]);
    }
    const wr = (r: (typeof data.rows)[number]) => { const t = raw.get(r.id >= 100000 ? r.id % 10000 : r.id) ?? [1, 0]; return t[1] / t[0]; };
    const byRank = [...data.rows].sort((a, b) => b.rank - a.rank).map((r) => r.id);
    const byRaw = [...data.rows].sort((a, b) => wr(b) - wr(a)).map((r) => r.id);
    expect(byRank).not.toEqual(byRaw);
    // Lifts are centred near zero (shrunk toward the average), not near a raw win rate of ~50%.
    const mean = data.rows.reduce((s, r) => s + r.rank * r.games, 0) / data.rows.reduce((s, r) => s + r.games, 0);
    expect(Math.abs(mean)).toBeLessThan(0.03);
  });

  it("puts the big Weapons near the top of the played list", () => {
    // Mage and fighter staples are the most made Weapons (AramHex 16.23: Shadowflame, Endless Hunger, Heartsteel).
    const byGames = [...data.rows].sort((a, b) => b.games - a.games).slice(0, 10).map((r) => r.name);
    expect(byGames.filter((n) => ["Shadowflame", "Endless Hunger", "Heartsteel", "Luden's Echo", "Blade of The Ruined King"].includes(n)).length).toBeGreaterThanOrEqual(3);
  });
});

describe("Weapon of Destiny by champion", () => {
  const rows = destinyByChampion();
  const pages = new Map(itemPages().map((i) => [i.id, i]));

  it("gives most champions a Legendary item with a page: players' best, the simulator's only where there is none", () => {
    expect(rows.length).toBeGreaterThan(150);
    for (const r of rows) {
      expect(championIds, r.champion).toHaveProperty(r.champion);
      expect(pages.get(r.item.id)?.tier, r.champion).toBe("legendary");
      if (r.real) {
        expect(r.real.score, r.champion).toBeGreaterThanOrEqual(0);
        expect(r.real.score, r.champion).toBeLessThanOrEqual(100);
        expect(r.real.games, r.champion).toBeGreaterThan(0);
        // hybrid (Nico 2026-12-03): against usual enemies the item is always players' best
        expect(r.item.id, r.champion).toBe(r.real.item.id);
        expect(r.estimated, r.champion).toBe(false);
      } else expect(r.estimated, r.champion).toBe(true);
    }
    expect(rows.filter((r) => r.real).length).toBeGreaterThan(140);
  });

  it("lists Weapons only an earlier patch's table has, marked, never as the pick (Nico 2026-12-11: all situational picks)", () => {
    // AramHex lists each champion's top few Weapons per patch (16.22 three, since then mostly one): Jhin's Lord
    // Dominik's Regards is in 16.22's table only
    const jhin = rows.find((r) => r.champion === "Jhin")!;
    const ldr = jhin.options.find((o) => o.item.id % 10000 === 3036);
    expect(ldr?.patch).toBe("16.22");
    expect(rows.filter((r) => r.options.some((o) => o.patch)).length).toBeGreaterThan(50);
  });

  it("picks the best by DeepScore, not the most made, among items with enough games (Nico 2026-12-06)", () => {
    let notMostMade = 0;
    for (const r of rows) {
      if (!r.real) {
        expect(r.options, r.champion).toEqual([]);
        continue;
      }
      const [first] = r.options;
      expect(first.item.id, r.champion).toBe(r.real.item.id);
      expect(first.score, r.champion).toBe(r.real.score);
      expect(first.lead, r.champion).toBe(true);
      expect(first.patch, r.champion).toBeUndefined();
      // then leaders first, each group by DeepScore; a low-sample item never ranks above one that may lead (the pick
      // is the newest patch's best: an earlier patch's Weapon can score higher and still comes after it)
      const rest = r.options.slice(1), lead = rest.filter((o) => o.lead);
      expect(rest.slice(0, lead.length), r.champion).toEqual(lead);
      for (let k = 1; k < lead.length; k++) expect(lead[k].score, r.champion).toBeLessThanOrEqual(lead[k - 1].score);
      if (r.options.some((o) => o.games > first.games)) notMostMade++;
      expect(r.options.reduce((t, o) => t + o.share, 0), r.champion).toBeCloseTo(1, 5);
    }
    // some champions' best item is not their most made one
    expect(notMostMade).toBeGreaterThan(0);
  });

  it("switches against other enemy teams only to items players also make their Weapon, each a Legendary with a page", () => {
    for (const r of rows)
      for (const x of r.shifts) {
        expect(x.item.id, `${r.champion} ${x.when}`).not.toBe(r.item.id);
        expect(pages.get(x.item.id)?.tier, `${r.champion} ${x.when}`).toBe("legendary");
      }
    // the enemy team changes the pick for some champions, not for all (class shifts that are clear only)
    const moved = rows.filter((r) => r.shifts.length).length;
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(rows.length);
  });

  it("feeds the overlay the same pick, with the options the engine weighs only where the enemy team can change it", () => {
    for (const r of rows) {
      const o = destinyForOverlay(r.champion);
      expect(o.destiny?.name, r.champion).toBe(r.item.name);
      if (!o.destinySim) continue;
      const [first, ...rest] = o.destinySim.options;
      expect(first.item.name, r.champion).toBe(r.item.name);
      // the default holds against usual enemies: no other option's simulated gain is above it
      for (const x of rest) expect(x.gain, r.champion).toBeLessThanOrEqual(first.gain);
    }
    expect(rows.filter((r) => r.shifts.length).every((r) => destinyForOverlay(r.champion).destinySim)).toBe(true);
  });

  // Nico 2026-12-14 ("Weapon of Destiny options didn't show"): a champion with no simulator options gets its players'
  // own Weapons for the apps' list, the pick first (the item the engine makes the Weapon), the Tier List's scores.
  it("lists players' own Weapons for the apps where the simulator has no options", () => {
    const rows = destinyByChampion();
    let listed = 0;
    for (const r of rows) {
      const o = destinyForOverlay(r.champion);
      if (o.destinySim) {
        expect(o.destinyOptions, r.champion).toBeUndefined();
        continue;
      }
      if (!o.destinyOptions) continue;
      listed++;
      expect(o.destinyOptions.length, r.champion).toBeGreaterThan(1);
      expect(o.destinyOptions[0].item.name, r.champion).toBe(o.destiny?.name);
      const lead = r.options.filter((x) => x.lead);
      expect(o.destinyOptions.map((x) => [x.item.name, x.score]), r.champion).toEqual(lead.map((x) => [x.item.name, x.score]));
    }
    expect(listed).toBeGreaterThan(50);
  });

  it("gives the simulator's options their real DeepScore, never the simulator's gain in its place", () => {
    let scored = 0;
    for (const r of destinyByChampion()) {
      const o = destinyForOverlay(r.champion);
      if (!o.destinySim) continue;
      for (const opt of o.destinySim.options) {
        const real = r.options.find((x) => x.item.name === opt.item.name);
        expect(opt.score, `${r.champion} ${opt.item.name}`).toBe(real?.score);
        if (opt.score !== undefined) scored++;
      }
    }
    expect(scored).toBeGreaterThan(40);
  });
});

// "{live}+" pooling for the AramHex tabs (lib/aramhex-real.ts poolTables, the same as data/aramhex/common.py pool).
describe("AramHex tables pooled with earlier patches", () => {
  it("pools a steady row, keeps the newest patch first and drops a row that changed", () => {
    const now: Record<string, [number, number]> = { a: [1_000, 560], b: [1_000, 440] };
    const before: Record<string, [number, number]> = { a: [50_000, 27_500], b: [50_000, 22_500] };
    const p = poolTables([now, before]);
    expect(p.get("a")!.patches).toBe(2);
    expect(p.get("a")!.games).toBeGreaterThan(1_000);
    // b's lead went from -5 to -6 pts on 1,000 games: well inside 4 standard errors, pooled.
    expect(p.get("b")!.patches).toBe(2);
    const moved = poolTables([now, { a: [50_000, 20_000], b: [50_000, 30_000] }]);
    expect(moved.get("a")!.patches).toBe(1);
    expect(moved.get("a")!.winRate).toBeCloseTo(0.56, 4);
  });

  it("reads each table from its own patch, newest first, skipping copies AramHex carried over", () => {
    const h = aramhexHistory<Record<string, unknown>>("destiny");
    expect(h.length).toBeGreaterThan(0);
    const meta = (p: string) => JSON.parse(readFileSync(join(process.cwd(), "..", "data", "aramhex", "patches", p, "meta.json"), "utf8"));
    for (const { patch } of h) expect(meta(patch).carried_from_earlier_patch ?? []).not.toContain("destiny");
    const order = h.map((x) => x.patch.split(".").map(Number)).map(([a, b]) => a * 100 + b);
    expect([...order].sort((x, y) => y - x)).toEqual(order);
  });
});
