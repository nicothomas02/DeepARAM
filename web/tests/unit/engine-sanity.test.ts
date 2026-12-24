import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { plan, itemId, ownedId, typeSwitchAlone, BACK_TO_BASICS, type Fit, type Kinds, type OverlayChamp, type Picks, type GameState } from "@/lib/engine/build-engine";
import augmentItems from "@/data/augment-items.json";
import { feed } from "./feed";

// Sanity flags on real archived games (Nico 2026-11-28: "test all past matches to find issues"). Each check is a
// generic rule about the item, the kit and the augments, not a list of cases. ENGINE_SANITY_STEPS = the private steps file
// (tools/replay/engine_steps.py), or "synth" for a synthetic sweep that needs no private data: every champion x every
// augment in its pool x three item states (none at level 3; its first core item at 9; one legendary of the other damage
// type at 9, Infinity Edge or Rabadon's), against two fixed enemy teams. Without it the suite is skipped.
// ENGINE_SANITY_STRICT=1 fails on any flag. ENGINE_SANITY_ROWS = a JSONL file of every flagged moment (game, champion,
// minute, flag, item) plus each moment's Next, to join with what that player bought and how the game went (outside
// the repo: the steps are private).
const FILE = process.env.ENGINE_SANITY_STEPS;
type Raw = { g: number; champ: string; taken: number[]; game: GameState };
const JEWELED = new Set([1048, 48]);
/** Tear items: they stack and scale with mana spent, so a champion with no mana never fills them. */
const TEAR = new Set([3003, 3004, 3040, 3042, 3119, 3121]);
/** Flags Nico reviewed and called fine (/mnt/project-files/test-cases/nico-review.md): the check stops flagging these and
 *  counts them under "reviewed fine" instead, so a new kind of case still shows. kind: a part of the flag's name; champs:
 *  champion ids (empty = any champion); items: the flagged items. */
const REVIEWED_FINE: { kind: string; champs: string[]; items: number[]; why: string }[] = [
  { kind: "augment rush: Wooglet's Witchcap", champs: [], items: [3157], why: "Nico 2026-11-29 (2, 16): fine when the augment is taken on purpose" },
  { kind: "augment rush: Upgrade Zhonya's", champs: [], items: [3157], why: "Nico 2026-11-29 (2): fine when the augment is taken on purpose" },
  { kind: "off-type item (in a public build)", champs: ["Senna"], items: [4011, 6621, 3504, 6617], why: "Nico 2026-11-29 (13): her own utility build (Moonstone Renewer added 2026-12-03: the build's 5th item since the Dec 2 data)" },
  { kind: "crit item, no crit source", champs: ["Bard"], items: [3094], why: "Nico 2026-11-29 (15): Rapid Firecannon's first auto, like Twisted Fate's" },
  { kind: "crit item, no crit source", champs: [], items: [3430], why: "Nico 2026-12-03 (Rite of Ruin, keep it on real games): its own 25% crit drives its shield passive; Elise 51.8% over 3,532 games" },
  { kind: "(simulator): Gift of the Drowned", champs: ["Urgot"], items: [3073], why: "Nico 2026-11-29 (18): Hexplate gives health" },
  { kind: "(simulator): ADAPt", champs: ["Gragas", "Leblanc"], items: [3161], why: "Nico 2026-11-29 (11): Shojin is a universal item with ADAPt" },
  { kind: "(simulator): Tickle Monster", champs: ["Vi", "Gnar"], items: [3181], why: "Nico 2026-11-29 (21): Hullbreaker's 5th-attack passive" },
];
const reviewedFine = (kind: string, champ: string, item?: number) =>
  item !== undefined && REVIEWED_FINE.some((r) => kind.includes(r.kind) && (!r.champs.length || r.champs.includes(champ)) && r.items.includes(item % 10000));

function synth(champs: OverlayChamp[], k: Kinds, picks: Picks): Raw[] {
  const ids = (l?: { icon: string | null }[]) => (l ?? []).map((x) => itemId(x.icon)).filter((i) => i > 0);
  const teams = [["Malphite", "Leona", "Jinx", "Lux", "Darius"], ["Soraka", "Ahri", "Ezreal", "Garen", "Brand"]];
  const byId = new Map(champs.map((c) => [c.id, c]));
  const pure = (i: number) => { const t = k.items[String(i % 10000)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : (t.includes("ad") || t.includes("crit")) && !t.includes("ap") ? "ad" : ""; };
  const out: Raw[] = [];
  for (const c of champs) {
    const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === c.id.toLowerCase());
    const pool = (ck ? picks.champions[ck] : []).map((r) => r[0]);
    const core = ids(c.items);
    const first = core.find((i) => !k.boots.includes(i % 10000));
    const own = core.map(pure).filter(Boolean);
    const off = own.filter((x) => x === "ap").length >= own.length / 2 ? 3031 : 3089;
    const states: [number[], number][] = [[[], 3], [first ? [first] : [], 9], [[off], 9]];
    pool.forEach((aug, ai) => {
      for (const [items, level] of states) {
        const team = teams[ai % 2].filter((e) => byId.has(e));
        out.push({ g: 0, champ: c.id, taken: [aug], game: { champ: c.id, items, level, gold: 1500, t: level * 60, dead: true, allies: [],
          enemies: team.map((e) => ({ champ: e, items: ids(byId.get(e)!.items).slice(0, level > 5 ? 2 : 0), level })) } as GameState });
      }
    });
  }
  return out;
}

describe.skipIf(!FILE)("engine sanity on real archived games", () => {
  it("flags nonsensical recommendations", async () => {
    const champs = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions;
    const k = (await feed(kindsGET)) as Kinds, picks = (await feed(picksGET)) as Picks & { styles?: Record<string, string[]>; builds?: Record<string, [string, number, number[], number[], number[], number[]?][]> }, fit = (await feed(fitGET)) as Fit;
    const byId = new Map(champs.map((c) => [c.id.toLowerCase(), c]));
    // each champion's resource (Data Dragon partype: Mana, Energy, Fury, None...)
    const ddDir = join(process.cwd(), "public/assets/dd");
    const ddVer = existsSync(ddDir) ? (JSON.parse(readFileSync(join(process.cwd(), "src/data/dd-version.json"), "utf8")) as { version?: string }).version : undefined;
    const ddChamps = ddVer && existsSync(join(ddDir, ddVer, "data/en_US/champion.json")) ? (JSON.parse(readFileSync(join(ddDir, ddVer, "data/en_US/champion.json"), "utf8")) as { data: Record<string, { partype: string }> }).data : {};
    const resource = new Map(Object.entries(ddChamps).map(([kk, v]) => [kk.toLowerCase(), v.partype]));
    const raw = FILE === "synth" ? synth(champs, k, picks) : (JSON.parse(readFileSync(FILE!, "utf8")) as Raw[]);
    const tags = (id: number) => new Set(k.items[String(ownedId(id))] ?? []);
    const dmg = (id: number) => { const t = tags(id); const ad = t.has("ad") || t.has("crit") || t.has("armorpen"); const ap = t.has("ap") || t.has("magicpen"); return ad && !ap ? "ad" : ap && !ad ? "ap" : ad && ap ? "hybrid" : "none"; };
    const legend = (id: number) => (k.recipes[String(ownedId(id))]?.[1] ?? 0) >= 2000 && !k.boots.includes(ownedId(id));
    // augments after which players build the other damage type (engine 1.4.20, data/augment-type-switch.json), when present
    const swFile = join(process.cwd(), "src/data/augment-type-switch.json");
    const sw = (existsSync(swFile) ? JSON.parse(readFileSync(swFile, "utf8")).augments : {}) as Record<string, { to: string; name: string }>;
    const pairs = (augmentItems as { pairs: { augment: number; item: number; rate: number; base: number; augmentName: string; itemName: string }[] }).pairs.filter((p) => p.rate >= 0.5 && p.rate - p.base >= 0.2);
    const known = new Map<string, Set<number>>();
    const knownOf = (c: OverlayChamp) => {
      let s = known.get(c.id);
      if (s) return s;
      s = new Set<number>();
      const add = (l?: { icon: string | null }[]) => (l ?? []).forEach((x) => s!.add(ownedId(itemId(x.icon))));
      add(c.items); add(c.rest); add(c.full); add(c.later); (c.laterSlots ?? []).forEach((x) => add(x.items)); add(c.situational as { icon: string | null }[]);
      const ck = Object.keys(picks.builds ?? {}).find((x) => x.toLowerCase() === c.id.toLowerCase());
      for (const b of ck ? picks.builds![ck] : []) for (const l of [b[2], b[3], b[4]]) for (const i of l ?? []) s.add(ownedId(i));
      known.set(c.id, s);
      return s;
    };
    const flags = new Map<string, { n: number; champs: Map<string, number>; ex: string[] }>();
    const rows: string[] = [];
    let cur: Raw | null = null;
    const flag = (kind: string, champ: string, ex: string, item?: number) => {
      if (reviewedFine(kind, champ, item)) kind = "reviewed fine";
      if (cur) rows.push(JSON.stringify({ g: cur.g, champ, t: cur.game.t, kind, item: item ?? null }));
      const f = flags.get(kind) ?? { n: 0, champs: new Map<string, number>(), ex: [] as string[] };
      f.n++; f.champs.set(champ, (f.champs.get(champ) ?? 0) + 1); if (f.ex.length < 6 && !f.ex.some((e) => e.startsWith(champ + " "))) f.ex.push(`${champ} ${ex}`);
      flags.set(kind, f);
    };
    let n = 0;
    for (const [i, s] of raw.entries()) {
      // let vitest's worker report progress now and then: a self-play night (180k moments) runs over its 60 s RPC timeout
      if (i % 2000 === 1999) await new Promise((res) => setImmediate(res));
      const champ = byId.get(s.champ.toLowerCase());
      if (!champ) continue;
      const out = plan({ champ, kinds: k, picks, fit, game: { ...s.game, champ: champ.id }, taken: s.taken });
      n++;
      cur = s;
      if (process.env.ENGINE_SANITY_ROWS && out.next[0]) rows.push(JSON.stringify({ g: s.g, champ: champ.id, t: s.game.t, kind: "next", item: ownedId(itemId(out.next[0].icon)) }));
      const owned = new Set(s.game.items.map((i) => ownedId(i)));
      const ownedLeg = [...owned].filter(legend);
      const path = out.path.map((x) => ownedId(itemId(x.icon)));
      const open = path.filter((i) => !owned.has(i));
      const apShare = k.champions[Object.keys(k.champions).find((x) => x.toLowerCase() === champ.id.toLowerCase()) ?? ""] ?? 0.5;
      const kind = apShare >= 0.75 ? "ap" : apShare <= 0.25 ? "ad" : "mixed";
      const augStyles = new Set(s.taken.flatMap((a) => picks.styles?.[String(a)] ?? []));
      const switchTo = new Set(s.taken.map((a) => sw[String(a)]?.to).filter(Boolean));
      const ownedTypes = new Set(ownedLeg.map(dmg));
      const kn = knownOf(champ);
      const at = `t${s.game.t} lv${s.game.level} items ${[...owned]} taken ${s.taken} path ${path}`;
      // 1. off-kit damage: an unbought item of the other damage type, not in any of the champion's builds, with nothing
      //    (an owned item of that type, an augment pointing there, a re-plan) to explain it
      for (const i of open) {
        const d = dmg(i);
        if (!legend(i) || d === "none" || d === "hybrid" || kind === "mixed" || d === kind) continue;
        const explained = ownedTypes.has(d) || switchTo.has(d) || out.switched || (d === "ad" && [...augStyles].some((x) => ["crit", "onhit", "lethality", "fighter"].includes(String(x)))) || (d === "ap" && augStyles.has("ap"));
        if (!explained) flag(kn.has(i) ? "off-type item (in a public build)" : "off-type item (in no public build)", champ.id, `${i} ${at}`, i);
      }
      // 2. crit items on an ability champion with no crit source (Jeweled Gauntlet, a crit augment, owned crit)
      // (an on-hit crit item, Runaan's, on an on-hit champion is an on-hit buy: Nico 2026-11-29, AP Kog'Maw)
      const onhitChamp = (champ.styleShare?.onhit ?? 0) >= 0.03;
      if (apShare >= 0.6) for (const i of open) if (tags(i).has("crit") && !(onhitChamp && tags(i).has("onhit")) && legend(i) && !s.taken.some((a) => JEWELED.has(a)) && !augStyles.has("crit") && !ownedLeg.some((o) => tags(o).has("crit"))) flag("crit item, no crit source", champ.id, `${i} ${at}`, i);
      // 3. any unbought item that no public build of the champion uses and that no rule explains (lit, swap, timing)
      const lit = new Set([...out.lit.map((l) => ownedId(itemId(l.item.icon))), ...out.swaps.map((x) => ownedId(itemId(x.item.icon)))]);
      for (const i of open) if (legend(i) && !kn.has(i) && !lit.has(i)) {
        const w = out.why[path.indexOf(i)] ?? "";
        // augmentOpens and converterTiming (simulator breakpoints, Nico-approved 2026-11-29) get their own labels, so a
        // jump in them reads as those rules at work and not as noise
        const rule = /quest needs it/.test(w) ? "a quest" : /it pays from the \w+ item \(simulator/.test(w) ? `an augment opening (simulator): ${w.match(/^(?:Earlier: [^.]*\. )?([^:]+):/)?.[1]}` : /^Earlier: [^:]+: [^.]*\(simulator, estimated\)/.test(w) ? `an augment timing (simulator): ${w.match(/^Earlier: ([^:]+):/)?.[1]}` : /^Switched to/.test(w) ? `a style switch: ${w.match(/^Switched to (\w+)/)?.[1]}` : /^Earlier: /.test(w) ? `an augment rush: ${w.match(/^Earlier: ([^:]+):/)?.[1]}` : /players usually buy it|most played build/.test(w) ? "the card's own order" : /^With /.test(w) ? "an augment swap" : "other";
        // an item a taken augment's quest asks for (Ultra Hydra: build a Hydra) is the augment's own requirement, not noise
        if (rule === "a quest") continue;
        flag(`item in no public build (from ${rule})`, champ.id, `${i} why "${w.slice(0, 90)}" ${at}`, i);
      }
      // 4. sell tips: selling your only finished legendary, or a sell tip while the plan could re-plan around it
      for (const t of out.tips) if (t.kind === "sell" && path.includes(ownedId(t.item!))) flag("sell tip for an item the path keeps", champ.id, `${t.item} ${at}`, t.item);
      for (const t of out.tips) if (t.kind === "sell") {
        if (ownedLeg.length === 1) flag("sell tip on your only legendary", champ.id, `${t.item} ${at}`, t.item);
        else flag("sell tip", champ.id, `${t.item} ${at}`, t.item);
      }
      // 5. Back To Basics: an unbought item that leans on the ultimate
      if (s.taken.some((a) => BACK_TO_BASICS.has(a))) for (const i of open) if (tags(i).has("ult")) flag("ult item with Back To Basics", champ.id, `${i} ${at}`, i);
      // 8. Tear items on a champion without mana
      const res = resource.get(champ.id.toLowerCase());
      if (res !== undefined && res !== "Mana") for (const i of open) if (TEAR.has(i)) flag(`mana item on a ${res || "resourceless"} champion`, champ.id, `${i} ${at}`, i);
      // 6. an augment whose players nearly all build one item (Steel Your Heart -> Heartsteel), item missing, with a
      //    slot free (a full inventory needs a sell first, the sell tips' call: 31 of 41 real moments 2026-11-28)
      for (const p of pairs) if (s.game.items.length < 6 && s.taken.includes(p.augment) && !path.includes(p.item) && !owned.has(p.item) && open.length > 0 && kn.has(p.item)) flag(`augment item missing (${p.augmentName} -> ${p.itemName})`, champ.id, at, p.item);
      // 7. an augment after which players build the other damage type, and the path still has none of it
      //    (only to a type the champion's own players build, 3%+ of their legendaries: the switch data is pooled across
      //    champions, and Nico 2026-11-28 rules out borrowing; Diana builds AD in 1.4%, Caitlyn AP in 0.2%)
      // (only an augment that flips the build alone: most holders switched, typeSwitchAlone; the weaker ones need an
      // off-type item you bought, Nico 2026-11-30)
      const switchAlone = new Set(s.taken.filter(typeSwitchAlone).map((a) => sw[String(a)]?.to).filter(Boolean));
      for (const to of switchAlone) if (kind !== "mixed" && to !== kind && (champ.typeShare?.[to as "ap" | "ad"] ?? 1) >= 0.03 && open.length >= 2 && !open.some((i) => dmg(i) === to) && !ownedTypes.has(kind)) flag("type-switch augment, path didn't switch", champ.id, at);
    }
    const summary = Object.fromEntries([...flags].sort((a, b) => b[1].n - a[1].n).map(([kd, f]) => [kd, { moments: f.n, champions: f.champs.size, top: [...f.champs].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, x]) => `${c} ${x}`), examples: f.ex }]));
    console.log(JSON.stringify({ plans: n, flags: summary }, null, 1));
    if (process.env.ENGINE_SANITY_ROWS) writeFileSync(process.env.ENGINE_SANITY_ROWS, rows.join("\n") + "\n");
    // the same summary as the log (top champions and examples), so a --silent run's file says where each flag comes from
    if (process.env.ENGINE_SANITY_OUT) writeFileSync(process.env.ENGINE_SANITY_OUT, JSON.stringify({ plans: n, flags: summary }));
    expect(n).toBeGreaterThan(0);
    if (process.env.ENGINE_SANITY_STRICT) expect([...flags.keys()].filter((x) => x !== "reviewed fine")).toEqual([]);
  }, 7_200_000);   // 2 h: on the XPS the run is suspended during League games and the clock keeps going
});
