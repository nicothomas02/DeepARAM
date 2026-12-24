import { describe, expect, it } from "vitest";
import { fitText, labelLines } from "@/lib/canvas-text";

// 10 px a character at 24 px, scaled with the font size.
const fake = () => {
  const drawn: { text: string; x: number; y: number; font: string }[] = [];
  const g = {
    font: "",
    measureText(s: string) {
      return { width: s.length * 10 * (Number(/(\d+)px/.exec(this.font)?.[1]) / 24) } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      drawn.push({ text, x, y, font: this.font });
    },
  };
  return { g, drawn };
};

describe("share image labels", () => {
  const w = (s: string) => s.length * 10;
  it("keeps a label that fits on one line", () => {
    expect(labelLines("Win rate", w, 200)).toEqual(["Win rate"]);
  });
  it("breaks a long label where its longer line is shortest", () => {
    expect(labelLines("Leghosszabb győzelmi sorozat", w, 200)).toEqual(["Leghosszabb", "győzelmi sorozat"]);
    expect(labelLines("Mejor racha de victorias", w, 200)).toEqual(["Mejor racha", "de victorias"]);
  });
  it("leaves a single word on one line", () => {
    expect(labelLines("Pentakills", w, 50)).toEqual(["Pentakills"]);
  });
  it("draws two lines inside the column, smaller only when a line still doesn't fit", () => {
    const { g, drawn } = fake();
    const below = fitText(g, "Cea mai lungă serie de victorii", 60, 285, 200, { weight: 500, size: 24, font: "x" });
    expect(drawn.map((d) => d.text)).toEqual(["Cea mai lungă", "serie de victorii"]);
    expect(drawn.every((d) => d.font === "500 24px x")).toBe(true);
    expect(drawn[1].y - drawn[0].y).toBe(below);
    const { g: g2, drawn: d2 } = fake();
    fitText(g2, "Unbreakablelongword", 0, 0, 100, { weight: 700, size: 24, font: "x" });
    expect(d2).toHaveLength(1);
    expect(g2.measureText("Unbreakablelongword").width).toBeLessThanOrEqual(100 + 1e-9);
  });
  it("one-line text shrinks instead of breaking", () => {
    const { g, drawn } = fake();
    expect(fitText(g, "12 / 10 / 35", 0, 0, 100, { weight: 700, size: 24, font: "x", two: false })).toBe(0);
    expect(drawn).toHaveLength(1);
  });
});
