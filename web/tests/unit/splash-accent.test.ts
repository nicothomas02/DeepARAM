import { describe, expect, it } from "vitest";
import { lightAccent } from "@/components/SplashAccent";

describe("champion accent on the light theme", () => {
  it("goes darker for bright hues and keeps 34% where that already reads", () => {
    expect(lightAccent(230, 60)).toBe(34); // blue
    expect(lightAccent(67, 73)).toBeLessThan(30); // Zeri's yellow-green read at 2.8:1 at 34%
    for (let h = 0; h < 360; h += 15) for (const s of [55, 73, 90]) expect(lightAccent(h, s), `${h} ${s}`).toBeGreaterThan(16);
  });
});
