import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { itemId, plan, RULES, type Kinds, type OverlayChamp, type Picks } from "@/lib/engine/build-engine";
import { feed, tick } from "./feed";

// 2026-12-31: offered Serpent's Fang against shields as the sixth item, then told to sell it for Death's Dance once it was
// bought. The full build keeps an item that answers this game, and that check never saw an owned item.
const TEAMS = [
  ["Lulu", "Karma", "Graves", "Lucian", "Sion"], // shields and auto attackers
  ["Swain", "Aatrox", "Soraka", "Vayne", "Malphite"], // healers and tanks
  ["Janna", "Annie", "Syndra", "Shen", "Lux"], // shields and magic damage
];

describe("the item a counter offer sold you is kept (answersOwned)", () => {
  it("buying a counter offered as the last item never makes the app sell it for another", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const kinds = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as never;
    const base = (i: number) => i % 10000;
    const run = (champ: OverlayChamp, items: number[], team: string[]) => plan({ champ, kinds, picks, fit, taken: [],
      game: { champ: champ.id, items, level: 18, gold: 300, t: 1100, dead: true, allies: [], enemies: team.map((c) => ({ champ: c, items: [], level: 18, augments: [] })) } });
    // the owned item leaves the path: the app names what to sell it for
    const dropped = (champ: OverlayChamp, items: number[], team: string[], i: number) => !run(champ, items, team).path.some((x) => base(itemId(x.icon)) === i);
    const sold: string[] = [], before: string[] = [];
    let offers = 0;
    for (const champ of champs.filter((_, n) => n % 4 === 0)) for (const team of TEAMS) {
      await tick();
      const items = run(champ, [], team).path.map((x) => base(itemId(x.icon))).slice(0, 5);
      const kit = run(champ, items, team).swaps.filter((s) => s.kind !== "augment" && (kinds.recipes[String(base(itemId(s.item.icon)))]?.[1] ?? 0) >= 2000);
      for (const s of kit) {
        const i = base(itemId(s.item.icon));
        if (items.includes(i) || kinds.boots.includes(i)) continue;
        offers++;
        if (dropped(champ, [...items, i], team, i)) sold.push(`${champ.id} ${i} vs ${team[0]}`);
        RULES.answersOwned.on = false;
        try { if (dropped(champ, [...items, i], team, i)) before.push(`${champ.id} ${i}`); } finally { RULES.answersOwned.on = true; }
      }
    }
    expect(offers).toBeGreaterThan(20);
    expect(before.length).toBeGreaterThan(3);
    expect(sold).toEqual([]);
  }, 240_000);
});
