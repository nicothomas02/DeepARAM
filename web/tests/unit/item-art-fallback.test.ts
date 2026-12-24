import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import points from "@/data/augment-item-points.json";

// The engine names an item it swaps in by its 22xxxx art. Some items only have art under another mode's id, so the app
// tries the ids in companion.html's list. Sword of Blossoming Dawn (664011) and Overlord's Bloodmail (447111) were missing.
describe("item art fallback in the app", () => {
  it("reaches a picture for every item an augment can swap in", () => {
    const html = readFileSync("../apps/desktop/ui/companion.html", "utf8");
    const list = html.match(/const next = \[(.+)\]\.map\(String\)/)![1];
    const prefixes = list.split(",").map((x) => Number(x.match(/\d{6}/)?.[0] ?? 0));
    const pairs = (text: string) => [...text.matchAll(/(\d+): (\d+)/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
    const odd = new Map(pairs(html.match(/const ODD_ART = \{([^}]+)\}/)![1]));
    // the app's list is the engine's, the other way round
    const engine = pairs(readFileSync("src/lib/engine/build-engine.ts", "utf8").match(/const ICON_ID[^{]*\{([^}]+)\}/)![1]);
    expect(odd).toEqual(new Map(engine.map(([art, id]) => [id, art])));
    const dir = "public/assets/dd";
    const patch = readdirSync(dir).filter((x) => /^\d+\.\d+\.\d+$/.test(x)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
    const art = new Set(readdirSync(`${dir}/${patch}/img/item`));
    const items = [...new Set(Object.values(points.augments).flatMap((rows) => Object.keys(rows)))];
    expect(items.length).toBeGreaterThan(50);
    const ids = (i: number) => [...prefixes.map((p) => p + i), odd.get(i) ?? i];
    expect(items.filter((i) => !ids(Number(i)).some((id) => art.has(`${id}.png`)))).toEqual([]);
  });
});
