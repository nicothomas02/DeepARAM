import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Simulator's team page (simulator/viewer/team.js) finds items in its change-build panel by the site's item search
// words ("bf", "dcap"). It keeps its own copy beside the page so it also works when the viewer is served on its own
// (simulator/README.md); the two stay equal.
describe("Simulator team page item search words", () => {
  it("are the site's item search words", () => {
    const site = JSON.parse(readFileSync(join(__dirname, "../../src/data/item-keywords.json"), "utf8"));
    const sim = JSON.parse(readFileSync(join(__dirname, "../../../simulator/viewer/item-keywords.json"), "utf8"));
    expect(sim).toEqual(site);
  });
});
