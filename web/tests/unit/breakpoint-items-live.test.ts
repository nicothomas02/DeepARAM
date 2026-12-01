import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import penBreakpoints from "@/data/pen-breakpoints.json";
import { BREAKPOINT_ITEM_IDS } from "@/lib/engine/build-engine";

// Hard-coded item lists must only hold items you can buy on the live patch (Nico 2026-11-30: "Demonic embrace was
// removed a couple years ago. Why was it showing?" It sat in the breakpoints rule's list).
const DD = join(process.cwd(), "public", "assets", "dd");
const latest = readdirSync(DD)
  .filter((d) => /^\d+\.\d+\.\d+$/.test(d))
  .sort((a, b) => a.split(".").map(Number).reduce((t, x, i) => t || x - b.split(".").map(Number)[i], 0))
  .pop()!;
const items = JSON.parse(readFileSync(join(DD, latest, "data", "en_US", "item.json"), "utf8")).data as Record<
  string,
  { name: string; gold: { purchasable: boolean }; maps: Record<string, boolean> }
>;
const buyable = (id: number) => {
  const it = items[String(id)];
  return !!it && it.gold.purchasable && !!it.maps["12"];
};

describe("breakpoint item lists", () => {
  it("name only items you can buy in ARAM on the live patch", () => {
    expect(BREAKPOINT_ITEM_IDS.length).toBeGreaterThan(5);
    for (const id of BREAKPOINT_ITEM_IDS) expect(buyable(id), `${id} ${items[String(id)]?.name ?? "unknown"}`).toBe(true);
  });

  it("keep pen-breakpoints.json to buyable items", () => {
    const ids = new Set(Object.values((penBreakpoints as { champions: Record<string, Record<string, unknown>> }).champions).flatMap((r) => Object.keys(r).map(Number)));
    for (const id of ids) expect(buyable(id), String(id)).toBe(true);
  });
});
