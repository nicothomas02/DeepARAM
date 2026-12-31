import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { itemId, plan, RULES, type Kinds, type OverlayChamp, type Picks } from "@/lib/engine/build-engine";
import { feed, tick } from "./feed";

// Nico's Kai'Sa game 2026-12-30: with Wooglet's Witchcap the app planned AP, he bought Blackfire Torch and it went back to
// Gluttonous Greaves and Terminus, because her AP build's list doesn't hold Blackfire. One more item of the type an
// augment moved you to is more of the same evidence, whichever item it is.
const WOOGLETS = 1156, CAP = 8002;
const AP_ITEMS = [6655, 2503, 3003, 6653, 4645];

describe("a build switch goes by damage type (styleByType)", () => {
  it("one more AP item never undoes the AP plan Wooglet's Witchcap set", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const kinds = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as never;
    const type = (i: number) => { const t = kinds.items[String(i % 10000)] ?? []; return t.includes("ap") && !t.includes("ad") ? 1 : t.includes("ad") && !t.includes("ap") ? -1 : 0; };
    // how AP the Legendaries still to buy are
    const lean = (champ: OverlayChamp, items: number[], taken: number[]) => {
      const p = plan({ champ, kinds, picks, fit, game: { champ: champ.id, items, level: 11, gold: 300, t: 640 }, taken });
      return p.path.filter((x) => x?.icon && !items.includes(itemId(x.icon) % 10000)).reduce<number>((n, x) => n + type(itemId(x.icon)), 0);
    };
    let switched = 0;
    const undone: string[] = [], before: string[] = [];
    for (const c of champs) {
      await tick();
      if (lean(c, [1001], []) >= 0 || lean(c, [1001, CAP], [WOOGLETS]) <= 0) continue;
      switched++;
      for (const i of AP_ITEMS) {
        if (lean(c, [1001, CAP, i], [WOOGLETS]) < 0) undone.push(`${c.id} ${i}`);
        RULES.styleByType.on = false;
        try { if (lean(c, [1001, CAP, i], [WOOGLETS]) < 0) before.push(`${c.id} ${i}`); } finally { RULES.styleByType.on = true; }
      }
    }
    expect(switched).toBeGreaterThan(5);
    expect(before.length).toBeGreaterThan(10);
    expect(undone).toEqual([]);
  }, 240_000);
});
