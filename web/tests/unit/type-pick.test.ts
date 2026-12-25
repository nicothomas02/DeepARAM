import { describe, expect, it } from "vitest";
import { matchOptions, rankOption } from "@/components/TypePick";

// The type-to-pick box (Augment items' augment picker): exact names first, then names that start with the text, then
// names that hold it, in the page language or English, accents and punctuation ignored.
const list = [
  { id: "apex-inventor", name: "Inventor Ápice", en: "Apex Inventor" },
  { id: "quest-steel-your-heart", name: "Quest: Steel Your Heart", en: "Quest: Steel Your Heart" },
  { id: "inventor", name: "Inventor", en: "Inventor" },
  { id: "eureka", name: "Eureka", en: "Eureka" },
];
const ids = (q: string) => matchOptions(list, q).map((o) => o.id);

describe("type-to-pick matching", () => {
  it("lists everything, in order, with nothing typed", () => {
    expect(ids("")).toEqual(list.map((o) => o.id));
  });
  it("puts an exact name first, then names that start with the text, then names that hold it", () => {
    expect(ids("inventor")).toEqual(["inventor", "apex-inventor"]);
    expect(ids("inv")).toEqual(["apex-inventor", "inventor"]);
    expect(ids("vent")).toEqual(["apex-inventor", "inventor"]);
  });
  it("matches the English name too, and ignores accents, case and punctuation", () => {
    expect(ids("apex")).toEqual(["apex-inventor"]);
    expect(ids("inventor apice")).toEqual(["apex-inventor"]);
    expect(ids("quest steel")).toEqual(["quest-steel-your-heart"]);
    expect(rankOption(list[0], "apexinventor")).toBe(0);
  });
  it("shows nothing for text no name holds", () => {
    expect(ids("zzz")).toEqual([]);
  });
});
