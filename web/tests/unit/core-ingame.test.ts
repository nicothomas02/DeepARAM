import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import * as today from "@/lib/engine/build-engine";
// CORE_SIM_VARIANT = absolute path of an uncommitted engine copy with one line changed, e.g. the "loose core" run:
//   const coreLen = Math.min(<today>, picked.list.filter((x) => owned.has(ownedId(itemId(x.icon)))).length + 1);
import type { OverlayChamp, Kinds, Picks, Fit, GameState } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// In-game behavior with and without a fixed core (Nico 2026-11-28: "any other aspects of core items?"). Simulated
// games follow the engine: augments at levels 1/7/11/15 drawn from the champion's pool, a buy of Next at levels
// 6/9/12/14/16/18, fixed enemy teams. Counted per game: path churn after a buy and after an augment (unbought path
// items that changed), reversals (an item dropped from the plan, later back), rush delay (buys until an item the
// augment moved up is bought), boots/legendaries. CORE_SIM=1 runs it; output research/build-path/core_ingame.json.
const rnd = (s: number) => () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
describe.skipIf(!process.env.CORE_SIM)("core in-game behavior", () => {
  it("compares variants", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const k = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks, fit = (await feed(fitGET)) as Fit;
    const variants: Record<string, typeof today.plan> = { today: today.plan };
    if (process.env.CORE_SIM_VARIANT) variants.loose = (await import(/* @vite-ignore */ process.env.CORE_SIM_VARIANT)).plan;
    const byId = new Map(champs.map((c) => [c.id, c]));
    const ids = (l?: { icon: string | null }[]) => (l ?? []).map((x) => today.itemId(x.icon)).filter((i) => i > 0);
    const teams = [["Malphite", "Leona", "Jinx", "Lux", "Darius"], ["Soraka", "Ahri", "Ezreal", "Garen", "Brand"]];
    const boots = new Set(k.boots);
    const out: Record<string, Record<string, number>> = {};
    const per: Record<string, Record<string, string>> = {};
    for (const [vn, plan] of Object.entries(variants)) {
      const m = { games: 0, churnBuy: 0, buys: 0, churnAug: 0, augs: 0, reversals: 0, rushes: 0, rushDelay: 0, rushNever: 0, nextChangedByAug: 0, errors: 0 };
      per[vn] = {};
      for (const c of champs) {
        const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
        const pool = (ck ? picks.champions[ck] : []).map((r) => r[0]);
        if (pool.length < 4) continue;
        for (let g = 0; g < 4; g++) {
          const r = rnd(1000 * g + c.id.length * 7 + c.id.charCodeAt(0));
          const taken: number[] = [], items: number[] = [];
          const team = teams[g % 2].filter((e) => byId.has(e) && e !== c.id);
          let prev: Set<number> | null = null; const dropped = new Set<number>(); const sig: string[] = [];
          const pending: { item: number; at: number }[] = [];
          let buys = 0;
          const state = (level: number): GameState => ({ champ: c.id, items: [...items], level, gold: 3000, t: level * 60, dead: true, allies: [],
            enemies: team.map((e) => ({ champ: e, items: ids(byId.get(e)!.items).slice(0, Math.floor(level / 4)), level })) } as GameState);
          for (let level = 1; level <= 18; level++) {
            const ev: string[] = [];
            if ([1, 7, 11, 15].includes(level)) { let a; do a = pool[Math.floor(r() * pool.length)]; while (taken.includes(a)); taken.push(a); ev.push("aug"); }
            let p;
            try { p = plan({ champ: c, kinds: k, picks, fit, game: state(level), taken: [...taken] }); } catch { m.errors++; break; }
            const unb = new Set(p.path.map((x) => today.ownedId(today.itemId(x.icon))).filter((i) => !items.includes(i)));
            if (ev.includes("aug")) {
              for (const t of p.timing ?? []) { const i = today.ownedId(today.itemId(t.item.icon)); if (!items.includes(i) && !pending.some((x) => x.item === i)) pending.push({ item: i, at: buys }); }
            }
            if (prev) {
              const ch = [...prev].filter((i) => !unb.has(i)).length;
              for (const i of prev) if (!unb.has(i)) dropped.add(i);
              for (const i of unb) if (dropped.has(i) && !prev.has(i)) { m.reversals++; dropped.delete(i); }
              if (ev.includes("aug")) { m.churnAug += ch; m.augs++; }
            }
            if ([6, 9, 12, 14, 16, 18].includes(level) && p.next[0]) {
              const i = today.ownedId(today.itemId(p.next[0].icon));
              if (!items.includes(i)) { items.push(i); buys++; sig.push(String(i)); }
              for (const x of pending.filter((x) => x.item === i)) { m.rushes++; m.rushDelay += buys - 1 - x.at; }
              pending.splice(0, pending.length, ...pending.filter((x) => x.item !== i));
              const after = plan({ champ: c, kinds: k, picks, fit, game: state(level), taken: [...taken] });
              const unb2 = new Set(after.path.map((x) => today.ownedId(today.itemId(x.icon))).filter((q) => !items.includes(q)));
              const ch = [...unb].filter((q) => q !== i && !unb2.has(q)).length; m.churnBuy += ch; m.buys++;
              for (const q of unb) if (q !== i && !unb2.has(q)) dropped.add(q);
              prev = unb2;
            } else prev = unb;
          }
          m.rushNever += pending.length; m.games++;
          per[vn][`${c.id}#${g}`] = sig.join(",");
        }
      }
      out[vn] = m;
    }
    if (per.loose) {
      const keys = Object.keys(per.today); out.diff = { games: keys.length, sameBuys: keys.filter((x) => per.today[x] === per.loose[x]).length,
        sameFirst3: keys.filter((x) => per.today[x].split(",").slice(0, 3).join() === (per.loose[x] ?? "").split(",").slice(0, 3).join()).length };
    }
    writeFileSync("../research/build-path/core_ingame.json", JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1));
  }, 1_800_000);
});
