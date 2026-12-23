import { describe, expect, it } from "vitest";
import { championForQuery } from "@/lib/champion-query";

describe("championForQuery", () => {
  it.each([
    ["Kai'Sa", "Kaisa"],
    ["kaisa", "Kaisa"],
    ["  KAISA ", "Kaisa"],
    ["wukong", "MonkeyKing"],
    ["MonkeyKing", "MonkeyKing"],
    ["mf", "MissFortune"],
    ["MF", "MissFortune"],
    ["miss fortune", "MissFortune"],
    ["j4", "JarvanIV"],
  ])("%s names %s", (q, id) => expect(championForQuery(q)).toBe(id));

  it.each([["kai"], ["jin"], ["xyz"], ["a"], [""]])("%s names no champion in full", (q) => expect(championForQuery(q)).toBeNull());

  it("matches the name in the page's language", () =>
    expect(championForQuery("징크스", (id, en) => (id === "Jinx" ? "징크스" : en))).toBe("Jinx"));

  it("matches a one-character name in the page's language", () =>
    expect(championForQuery("慎", (id, en) => (id === "Shen" ? "慎" : en))).toBe("Shen"));
});
