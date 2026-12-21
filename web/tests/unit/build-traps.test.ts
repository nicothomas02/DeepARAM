// Trap tag on champion build tabs (lib/build-traps.ts).
import { describe, expect, it } from "vitest";
import { buildTrap } from "@/lib/build-traps";

const main = { share: 0.6, games: 200_000, winRate: 0.52 };

describe("build traps", () => {
  it("tags a popular real style that wins clearly less than the default", () => {
    expect(buildTrap({ share: 0.3, games: 50_000, winRate: 0.47 }, main)?.points).toBeCloseTo(0.05);
  });
  it("leaves a style whose gap could be under 2 points", () => {
    expect(buildTrap({ share: 0.3, games: 2_000, winRate: 0.5 }, main)).toBeNull();
  });
  it("leaves rare styles, estimated niche styles and the default itself", () => {
    expect(buildTrap({ share: 0.03, games: 50_000, winRate: 0.4 }, main)).toBeNull();
    expect(buildTrap({ niche: true, share: 0.3, games: 50_000, winRate: 0.4 }, main)).toBeNull();
    expect(buildTrap(main, main)).toBeNull();
  });
  it("leaves a tab whose own DeepScore is S tier (Kayle On-hit, 77)", () => {
    expect(buildTrap({ share: 0.3, games: 50_000, winRate: 0.47 }, main, 77)).toBeNull();
    expect(buildTrap({ share: 0.3, games: 50_000, winRate: 0.47 }, main, 60)?.points).toBeCloseTo(0.05);
  });
});
