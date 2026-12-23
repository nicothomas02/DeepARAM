import { readFileSync } from "node:fs";
import { join } from "node:path";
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

// The Simulator's team page (simulator/viewer/team.js) finds champions by the same nicknames. It keeps its own copy
// beside the page so it also works when the viewer is served on its own (simulator/README.md); the two stay equal.
describe("Simulator team page nicknames", () => {
  it("are the site's nicknames", () => {
    const site = JSON.parse(readFileSync(join(__dirname, "../../src/data/champion-nicknames.json"), "utf8"));
    const sim = JSON.parse(readFileSync(join(__dirname, "../../../simulator/viewer/champion-nicknames.json"), "utf8"));
    expect(sim).toEqual(site);
  });
});
