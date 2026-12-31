import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { itemId, plan, RULES, type Kinds, type OverlayChamp, type Picks } from "@/lib/engine/build-engine";
import { feed, tick } from "./feed";

// An item you've mostly paid for is Next, so the rest of the plan should already be the one you get once it's finished:
// Nasus with Lost Chapter and Fated Ashes was told Blackfire Torch, then Trinity Force and Plated Steelcaps.
// [parts held, the item they finish]
const HELD: [number[], number][] = [[[3802, 2508], 2503], [[3802, 3145], 6655], [[1038, 1037, 1018], 3031], [[3134, 1037], 6676]];

describe("an item you've mostly paid for switches the build (paidEvidence)", () => {
  it("the plan with the parts leans the way it does once the item is finished", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const kinds = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as never;
    const type = (i: number) => { const t = kinds.items[String(i % 10000)] ?? []; return t.includes("ap") && !t.includes("ad") ? 1 : t.includes("ad") && !t.includes("ap") ? -1 : 0; };
    const run = (champ: OverlayChamp, items: number[]) => plan({ champ, kinds, picks, fit, game: { champ: champ.id, items, level: 8, gold: 300, t: 400 }, taken: [] });
    // which type the Legendaries after `skip` are
    const lean = (p: ReturnType<typeof run>, skip: number) => Math.sign(p.path.filter((x) => x?.icon && itemId(x.icon) % 10000 !== skip).reduce<number>((n, x) => n + type(itemId(x.icon)), 0));
    let cases = 0, off = 0;
    const wrong: string[] = [];
    for (const c of champs) {
      await tick();
      for (const [parts, item] of HELD) {
        const p = run(c, parts);
        const next = p.next.map((x) => itemId(x.icon) % 10000).find((i) => !kinds.boots!.includes(i));
        const done = lean(run(c, [item]), item);
        if (next !== item || done !== type(item)) continue;
        cases++;
        if (lean(p, item) === -done) wrong.push(`${c.id} ${item}`);
        RULES.paidEvidence.on = false;
        try { if (lean(run(c, parts), item) === -done) off++; } finally { RULES.paidEvidence.on = true; }
      }
    }
    expect(cases).toBeGreaterThan(20);
    expect(off).toBeGreaterThan(3);
    expect(wrong).toEqual([]);
  }, 240_000);
});
