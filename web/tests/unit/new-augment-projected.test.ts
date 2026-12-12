import { beforeEach, describe, expect, it, vi } from "vitest";
import { augmentPrior, projectedLead, type LeadRow } from "@/lib/card-score";

// Patch day (16.24, 2026-12-10): a new augment arrives with no games while the champion's other augments keep theirs.
// One such row used to switch real-games DeepScore off for the champion's whole list; now the list ranks on the rows
// with games, a new augment the simulator projects gets a Projected DeepScore on the same scale, and one it can't
// (King Me) stays unscored and marked new.

const fit = { b: 0.95, k: 0, s0: 0.00866, s1: 0, q50: 0.42, q80: 0.96, q95: 1.99 };

describe("projectedLead", () => {
  it("takes the simulator's lead when there is one", () => {
    expect(projectedLead(0.01, 0.02, fit)).toBeCloseTo(0.95 * 0.02);
  });
  it("otherwise leans on the champions that have games with it", () => {
    expect(projectedLead(0.01, undefined, fit)).toBeCloseTo(0.95 * 0.01);
  });
  it("has nothing to say without a source", () => {
    expect(projectedLead(0, undefined, fit)).toBeNull();
  });
});

describe("augmentPrior for a champion without games for an augment", () => {
  const row = (id: number, winRate: number): LeadRow => ({ id, winRate, pickRate: 0.1, games: 20000 });
  const mu = augmentPrior({
    A: [row(1, 0.55), row(2, 0.5), row(3, 0.48)],
    B: [row(1, 0.56), row(2, 0.49), row(3, 0.5)],
    C: [row(2, 0.5), row(3, 0.5)],
  });
  it("uses every champion that has games with it", () => {
    expect(mu("C", 1)).toBeGreaterThan(0.02);
  });
  it("stays at 0 for an augment no champion has played", () => {
    expect(mu("C", 99)).toBe(0);
  });
});

// The real data with two game-less rows added to Yunara's list, as 101's patch-day rows carry them: Surge Field, which
// the simulator projects (augment_projected.json, mocked here: the file arrives with its own PR), and King Me, which it
// can't model. Once AramHex publishes the patch (16.24 on 2026-12-11) Surge Field has real games of its own, so the
// patch-day list is rebuilt from today's: both rows taken out of Yunara's list before and after.
const NEW = 2134;
const KING = 1337;
let inject = false;
vi.mock("@/lib/repo-data", async (orig) => {
  const real = await orig<typeof import("@/lib/repo-data")>();
  return {
    ...real,
    readRepoJson: (rel: string) =>
      rel === "data/estimates/augment_projected.json" ? (inject ? { champions: { "804": { [NEW]: 0.0194 } } } : null) : real.readRepoJson(rel),
  };
});
vi.mock("@/lib/champion-page", async (orig) => {
  const real = await orig<typeof import("@/lib/champion-page")>();
  return {
    ...real,
    championPage: (alias: string) => {
      const p = real.championPage(alias);
      if (!p || alias !== "Yunara") return p;
      const day = p.augments.filter((a) => a.id !== NEW && a.id !== KING);
      if (!inject) return { ...p, augments: day };
      return {
        ...p,
        augments: [
          ...day,
          { id: NEW, name: "Surge Field", rarity: "gold" as const, pickRate: 0.0066, grade: "C", tags: [] },
          { id: KING, name: "King Me", rarity: "prismatic" as const, pickRate: 0.0024, grade: "C", tags: [] },
        ],
      };
    },
  };
});

describe("a champion's list with a new augment", () => {
  beforeEach(() => vi.resetModules());
  it("keeps real-games DeepScore and labels the new augment Projected", async () => {
    inject = false;
    const before = (await import("@/lib/champion-augments")).augmentScores("Yunara");
    expect(before.real).toBe(true);
    vi.resetModules();
    inject = true;
    const after = (await import("@/lib/champion-augments")).augmentScores("Yunara");
    expect(after.real).toBe(true);
    expect([...(after.projected ?? [])]).toEqual([NEW]);
    expect(after.get(NEW)).toBeTypeOf("number");
    expect([...(after.unscored ?? [])]).toEqual([KING]);
    expect(after.has(KING)).toBe(false);
    // the projected row never moves a real one
    for (const [id, s] of before) expect(after.get(id)).toBe(s);
    expect(after.edges?.has(NEW)).toBe(false);
    const ranked = (await import("@/lib/champion-augments")).rankedAugments("Yunara");
    expect(ranked.find((a) => a.id === NEW)?.projected).toBe(true);
    expect(ranked.find((a) => a.id === KING)?.projected).toBe(true);
    expect(ranked.at(-1)?.id).toBe(KING);
    expect(ranked.filter((a) => a.projected)).toHaveLength(2);
  }, 60_000);
  it("flags it in the apps' augment picks", async () => {
    inject = true;
    const mod = await import("@/lib/augment-picks");
    // Yield once so the event loop drains before the heavy synchronous pass.
    await new Promise((r) => setImmediate(r));
    const d = mod.augmentPicks();
    const row = d.champions.Yunara.find((r) => r[0] === NEW);
    expect(row?.[3]).toBe(2);
    expect(row?.[2]).toBeGreaterThanOrEqual(0);
    const king = d.champions.Yunara.find((r) => r[0] === KING);
    expect(king?.[3]).toBe(2);
    expect(king?.[2]).toBe(-1);
    expect(d.champions.Yunara.at(-1)?.[0]).toBe(KING);
    expect(d.champions.Yunara.filter((r) => r[3] === 2)).toHaveLength(2);
  }, 60_000);
});
