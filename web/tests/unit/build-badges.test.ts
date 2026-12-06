import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { styleBadges, LOW_GAMES } = await import("@/lib/build-badges");

type B = Parameters<typeof styleBadges>[0][number];
const build = (style: string, share: number, games: number, niche = false) => ({ style, share, games, niche }) as unknown as B;

// Less played (was Tech, renamed by Nico 2026-12-04) and few-games badges on a champion's build styles (Nico 2026-11-30).
describe("build badges", () => {
  it("marks the default build Less played when another build is played more", () => {
    expect(styleBadges([build("crit", 0.07, 77927), build("ap", 0.68, 429432)])).toEqual({ crit: ["tech"] });
  });
  it("no Less played badge when the default is the most played, or when a niche build is the bigger one", () => {
    expect(styleBadges([build("ap", 0.6, 50000), build("crit", 0.4, 50000)])).toEqual({});
    expect(styleBadges([build("ap", 0.3, 50000), build("onhit", 0.2, 50000), build("enchanter", 0.5, 50000, true)])).toEqual({});
  });
  it("marks every build with few games", () => {
    expect(styleBadges([build("fighter", 0.27, 8041), build("crit", 0.35, LOW_GAMES)])).toEqual({ fighter: ["tech", "low"] });
  });
});
