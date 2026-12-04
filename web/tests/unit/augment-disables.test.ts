import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import augmentNames from "@/data/augment-names.json";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, ownedId, DISABLES, type Fit, type Kinds, type OverlayChamp, type Picks } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// Augments that switch an item kind off for good (DISABLES): every champion whose pool has one plays it on an empty
// inventory and with its first core item owned, and no unbought item of the dead kind may stay in the path
// (augment deep review 2026-11-28: Draw Your Sword kept Runaan's Hurricane in 8 of 31 paths; Nico asked for a
// checker of what each augment disables).

const WIKI = JSON.parse(readFileSync("../data/wiki/mayhem_augments.json", "utf8")) as Record<string, string>;
const NAMES = augmentNames as Record<string, string>;
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const byKey = new Map(Object.entries(WIKI).map(([n, t]) => [key(n), t]));
/** The wiki words each dead kind rests on. */
const BECAUSE: Record<string, RegExp> = { ult: /ultimate ability is permanently sealed/, ranged: /Become melee/ };

describe("augments that switch an item kind off", () => {
  it("each one's wiki text says so", () => {
    for (const [id, d] of Object.entries(DISABLES)) expect(byKey.get(key(NAMES[id] ?? "")) ?? "", NAMES[id]).toMatch(BECAUSE[d.kind]);
  });

  it("the shop data tags items of each dead kind", async () => {
    const k = (await feed(kindsGET)) as Kinds;
    const of = (kind: string) => Object.entries(k.items).filter(([, t]) => t.includes(kind)).map(([i]) => Number(i));
    expect(of("ranged")).toContain(3085); // Runaan's Hurricane
    expect(of("ult")).toContain(6696); // Axiom Arc
  });

  it("no unbought item of a dead kind stays in any champion's path", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const k = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as Fit;
    const bad: string[] = [];
    let n = 0;
    for (const [aug, d] of Object.entries(DISABLES)) {
      const a = Number(aug);
      for (const c of champs) {
        await new Promise((r) => setImmediate(r));
        const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
        if (!ck || !picks.champions[ck].some((x) => x[0] === a)) continue;
        const first = itemId(c.items?.[0]?.icon);
        for (const items of [[], first > 0 ? [first] : []]) {
          const out = plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items, level: 7, gold: 0, t: 400 }, taken: [a] });
          n++;
          for (const x of out.path) {
            const id = ownedId(itemId(x.icon));
            if (!items.includes(id) && (k.items[String(id)] ?? []).includes(d.kind)) bad.push(`${c.id} + ${NAMES[aug]}: ${x.name}`);
          }
        }
      }
    }
    expect(n).toBeGreaterThan(100);
    expect([...new Set(bad)]).toEqual([]);
  }, 300_000);
});
