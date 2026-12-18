import { describe, expect, it, vi } from "vitest";
import { heartsteel } from "@/lib/heartsteel";
import { quickBuilds } from "@/lib/quick-build";
import { augmentPicks } from "@/lib/augment-picks";

// heartsteel() builds the augment-picks and quick-build feeds synchronously (about 45 s together on CI), long enough
// to cross vitest's fixed 60 s RPC limit ("Timeout calling onTaskUpdate", PR #1419 2026-12-18) with every test green.
// Keep each feed's first result and build them one at a time, handing the worker its event loop back in between.
vi.mock("@/lib/quick-build", async (orig) => {
  const m = await orig<typeof import("@/lib/quick-build")>();
  let v: ReturnType<typeof m.quickBuilds> | null = null;
  return { ...m, quickBuilds: () => (v ??= m.quickBuilds()) };
});
vi.mock("@/lib/augment-picks", async (orig) => {
  const m = await orig<typeof import("@/lib/augment-picks")>();
  let v: ReturnType<typeof m.augmentPicks> | null = null;
  return { ...m, augmentPicks: () => (v ??= m.augmentPicks()) };
});
const tick = () => new Promise((r) => setImmediate(r));

// HEARTSTEEL tab (lib/heartsteel.ts): one best sticker per champion from the shared engine's estimate, and all six
// stickers summarised.
describe("heartsteel", () => {
  it("ranks every sticker and gives each champion a best one", async () => {
    await tick();
    augmentPicks();
    await tick();
    quickBuilds();
    await tick();
    const { champions, stickers } = heartsteel();
    expect(stickers).toHaveLength(6);
    expect(champions.length).toBeGreaterThan(150);
    for (const c of champions) {
      expect(c.best.why).toMatch(/estimated/);
      if (c.next) expect(c.best.points).toBeGreaterThanOrEqual(c.next.points);
    }
    expect(stickers.reduce((t, s) => t + s.bestFor, 0)).toBe(champions.length);
    // each sticker's champion list (Nico 2026-11-30): most points first, and its "best" marks match the table
    for (const s of stickers) {
      expect(s.champions.length).toBeGreaterThan(0);
      for (let i = 1; i < s.champions.length; i++) expect(s.champions[i - 1].points).toBeGreaterThanOrEqual(s.champions[i].points);
      expect(s.champions.filter((c) => c.best).length).toBe(s.bestFor);
    }
  }, 120_000);
});
