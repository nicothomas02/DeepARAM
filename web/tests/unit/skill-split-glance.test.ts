import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Keys } from "@/components/champion/Ranked";
import { CHAMPION_SPLITS } from "@/lib/augment-skills";
import { championSplit } from "@/lib/quick-build";

// Nico 2026-11-28: champions who split their ability levels (Katarina: Q to 3, then max E) show it on the card at the
// top of the page too, not only in the skill order tile.
describe("split skill orders on the champion page", () => {
  it("Katarina's split reaches the page", () => {
    expect(championSplit("Katarina")).toEqual({ first: "Q", points: 3 });
    expect(championSplit("Ahri")).toBeNull();
    for (const alias of Object.keys(CHAMPION_SPLITS)) {
      const s = championSplit(alias);
      if (s) expect(s).toEqual(CHAMPION_SPLITS[alias]);
    }
  });

  it("Keys leads with the split's first points", () => {
    const html = renderToStaticMarkup(createElement(Keys, { keys: ["E", "Q", "W"], split: { first: "Q", points: 3 } }));
    expect(html).toContain("cp-key-split");
    expect(html).toContain("×3");
    expect(html).toContain('title="First Q to 3 points, then E › Q › W"');
    // the split key comes first, then the max order
    expect(html.indexOf('data-k="Q"')).toBeLessThan(html.indexOf('data-k="E"'));
    const plain = renderToStaticMarkup(createElement(Keys, { keys: ["E", "Q", "W"] }));
    expect(plain).not.toContain("cp-key-split");
    expect(plain).not.toContain("title=");
  });
});
