// Next-list ranking variants on the archive (step 1 of the Next-list rebuild, Nico card 2026-12-13 "Step by step").
// States: after each finished legendary k = 0-4 (like before_after.ts). For each, the companion's candidate list
// (port of apps/desktop/ui/companion.html on main 0cb5b2228) and its top under each ranking variant.
import { it } from "vitest";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import { GET as whyGET } from "@/app/data/why-best.json/route";
import { GET as mechGET } from "@/app/data/mechanism-profiles.json/route";
import * as E from "@/lib/engine/build-engine";
import { championPage, slotDeepScores } from "@/lib/champion-page";
import championIds from "@/data/champion-ids.json";
type Row = { game: number; champion_id: number; win: boolean; augments: number[]; items_in_order?: number[] };
type Team = { game: number; champions: number[]; win: boolean };
it("rank", async () => {
  const all = JSON.parse(readFileSync(process.env.PLAYERS!, "utf8")) as Row[];
  const par = process.env.PAR; // evaluate only games of this parity (slot leads fitted on the other half)
  const rows = all.filter((r) => (r.items_in_order?.length ?? 0) >= 2 && (par == null || r.game % 2 === Number(par)));
  const teams = JSON.parse(readFileSync(process.env.TEAMS!, "utf8")) as Team[];
  const byGame = new Map<number, Team[]>();
  for (const t of teams) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);
  const byPlayer = new Map(all.map((r) => [`${r.game} ${r.champion_id}`, r]));
  const alias = new Map(Object.entries(championIds as Record<string, number>).map(([a, id]) => [id, a]));
  const champs = (await overlayGET().json()).champions as any[];
  const byAlias = new Map(champs.map((c) => [c.id, c]));
  const k = await kindsGET().json() as any, picks = await picksGET().json(), fit = await fitGET().json();
  const whyData = await whyGET().json(), mechData = await mechGET().json();
  const legend = (i: number) => (k.recipes[String(i)]?.[1] ?? 0) >= 2000 && !k.boots.includes(i);
  const id = (x: any) => (x?.icon ? E.itemId(x.icon) % 10000 : -1);
  const slotMemo = new Map<string, Map<number, number | undefined>[]>();
  const slotDs = (a: string) => { if (!slotMemo.has(a)) { const pg = championPage(a); slotMemo.set(a, pg ? slotDeepScores(a, pg.items) : []); } return slotMemo.get(a)!; };
  const one = (a: string, champ: any, game: any, taken: number[]): Record<string, number[]> | null => {
      let p: any;
      try { p = E.plan({ champ, kinds: k, picks, fit, game, taken, why: whyData, profiles: mechData } as any); } catch { return null; }
      if (!p.next?.[0]?.icon) return null;
      const planStyle = p.switched?.style ?? p.luckyStyle ?? null;
      const owned = new Set<number>(game.items.map((i: number) => i % 10000));
      const bootIds = new Set<number>(k.boots ?? []);
      const ruleSet = (E as any).itemRules ? (E as any).itemRules(k, taken) : null;
      const pathIds = new Set<number>(p.path.map(id));
      const tagsOf = (i: number) => (k.items?.[String(i)] ?? []) as string[];
      const pureOf = (i: number) => (tagsOf(i).includes("ap") && !tagsOf(i).includes("ad") ? "ap" : tagsOf(i).includes("ad") && !tagsOf(i).includes("ap") ? "ad" : "");
      const optNext = id(p.next[0]);
      const planned = [...new Set([...owned, ...pathIds])];
      const legs = planned.filter((i) => legend(i));
      const nAp = legs.filter((i) => pureOf(i) === "ap").length, nAd = legs.filter((i) => pureOf(i) === "ad").length;
      const buildType = nAp >= nAd + 2 ? "ap" : nAd >= nAp + 2 ? "ad" : "";
      const manaless = (k.manaless ?? []).some((c: string) => c.toLowerCase() === a!.toLowerCase());
      const subs = k.substitutes ?? [];
      const fitsBuild = (i: number) => {
        if (buildType && pureOf(i) && pureOf(i) !== buildType) return false;
        if (manaless && tagsOf(i).includes("mana")) return false;
        const others = planned.filter((o) => o !== optNext && o !== i);
        if (ruleSet && others.some((o) => ruleSet.clash(o, i) || ruleSet.substitute(o, i))) return false;
        if ((E as any).rolePair && others.some((o) => (E as any).rolePair(a, o, i, subs))) return false;
        return true;
      };
      const builds = champ.builds ?? [];
      const sb = planStyle ? builds.find((b: any) => b.style === planStyle || (E as any).STYLE_NAMES[b.style] === planStyle) ?? null : null;
      const row: any = !planStyle || (sb && sb === builds[0]) ? champ : sb;
      const ranked: number[] = [];
      const add = (x: any) => {
        if (!x?.icon || ranked.length >= 6) return;
        const i = id(x);
        if (ranked.includes(i)) return;
        if (ranked.length && (pathIds.has(i) || owned.has(i))) return;
        if (ranked.length && ruleSet && [...owned].some((o) => ruleSet.clash(o, i))) return;
        if (ranked.length && !fitsBuild(i)) return;
        ranked.push(i);
      };
      add(p.next[0]);
      for (const x of p.nextAlts ?? []) add(x);
      for (const x of p.pointers ?? []) add(x.item);
      for (const b of p.breakpoints ?? []) if (b.passed && b.kind === "item" && k.recipes?.[b.id % 10000]) add({ icon: `${b.id < 10000 ? 220000 + b.id : b.id}.png` });
      for (const x of row?.later ?? []) add(x);
      const itemDs = champ.itemScores ?? {}, coreDs: [number[], number][] = champ.coreScores ?? [];
      const ownedLeg = [...owned].filter((i) => legend(i));
      const slot = ownedLeg.length + 1;
      const mainCore = (row?.items ?? []).map(id).filter((i: number) => !bootIds.has(i));
      const rareIds = new Set(champ.rareItems ?? []), lateIds = new Set(champ.lateItems ?? []);
      const lateSlotOf = champ.lateSlots ?? {};
      const litIds = new Set([...(p.pointers ?? []).map((x: any) => id(x.item)), ...(p.breakpoints ?? []).filter((b: any) => b.passed && b.kind === "item").map((b: any) => b.id % 10000)]);
      const reasoned = (i: number) => litIds.has(i) || (E as any).whyBest?.(i, champ.id, "", taken, whyData, mechData, champ.typeShare)?.kind === "augment";
      const usual = Object.entries(itemDs).filter(([i]) => !rareIds.has(Number(i))).map(([, d]) => d as number).sort((x, y) => x - y);
      const med = usual.length ? usual[Math.floor(usual.length / 2)] : -Infinity;
      const plannedId = optNext;
      // tier 1 = scored on the build scale (a core holding it and what you own / its row after the core), 0 = fallback
      const combo = (i: number): number | null => {
        if (slot <= 3) { const f = coreDs.filter(([it]) => it.includes(i) && ownedLeg.every((o) => it.includes(o))); if (f.length) return Math.max(...f.map(([, d]) => d)); }
        else if (mainCore.length && mainCore.every((x: number) => owned.has(x))) {
          const rr = (row?.laterSlots ?? []).find((x: any) => x.slot === slot); const h = rr?.items?.find((x: any) => id(x) === i);
          if (typeof h?.deepScore === "number") return Math.round(h.deepScore);
        }
        return null;
      };
      const capped = (i: number, caps: boolean): number => {
        if (typeof itemDs[i] !== "number") return -Infinity;
        if (!caps || i === plannedId || reasoned(i)) return itemDs[i];
        if (rareIds.has(i)) return Math.min(itemDs[i], med);
        if (slot <= 3 && lateIds.has(i)) return Math.min(itemDs[i], med);
        if (slot > 3 && (lateSlotOf[i] ?? 0) > slot) return Math.min(itemDs[i], med);
        return itemDs[i];
      };
      const today = (i: number) => {
        const c = combo(i); let s = c ?? capped(i, true);
        const early = (lateSlotOf[i] ?? 0) - slot >= 2 && i !== plannedId && !reasoned(i);
        if (early) { const pc = combo(plannedId) ?? capped(plannedId, true); const cap = Math.min(med, pc); if (s > cap) s = cap; }
        return s;
      };
      const sd = slotDs(a!)[Math.min(slot, 6) - 1];
      const slotScale = (i: number) => sd?.get(i) ?? -Infinity;
      const order = (f: (i: number) => number | [number, number]) => {
        const key = (i: number) => { const v = f(i); return Array.isArray(v) ? v : [0, v]; };
        return ranked.map((i, j) => ({ i, j, s: key(i) })).sort((x, y) => (y.s[0] - x.s[0]) || (y.s[1] - x.s[1]) || (x.j - y.j)).map((x) => x.i);
      };
      const keepTop = (lst: number[]) => {
        const top = lst[0];
        if (plannedId >= 0 && !bootIds.has(plannedId) && top !== plannedId && !reasoned(top) && !((E as any).clearLead && (E as any).clearLead(a, top, plannedId))) {
          const j = lst.indexOf(plannedId); if (j > 0) lst = [plannedId, ...lst.filter((x) => x !== plannedId)];
        }
        return lst;
      };
      const V: Record<string, number[]> = {
        today: keepTop(order(today)),
        today_raw: order(today),
        tiered: keepTop(order((i) => { const c = combo(i); return c != null ? [1, c] : [0, capped(i, true)]; })),
        tiered_nocap: keepTop(order((i) => { const c = combo(i); return c != null ? [1, c] : [0, capped(i, false)]; })),
        slot: keepTop(order(slotScale)),
        slot_raw: order(slotScale),
        engine: ranked,
      };
      return V;
  };
  const out = process.env.OUT!; writeFileSync(out, "");
  if (process.env.MOMENTS) {
    const byLow = new Map(champs.map((c) => [c.id.toLowerCase(), c]));
    for (const s of JSON.parse(readFileSync(process.env.MOMENTS, "utf8"))) {
      const champ = byLow.get(String(s.game.champ).toLowerCase()); if (!champ) continue;
      const V = one(champ.id, champ, { ...s.game, champ: champ.id }, s.taken); if (!V) continue;
      appendFileSync(out, JSON.stringify({ g: s.g, min: s.min, items: s.game.items, lists: V }) + "\n");
    }
    return;
  }
  for (const r of rows) {
    const a = alias.get(r.champion_id); const champ = a && byAlias.get(a);
    if (!champ) continue;
    const mine = (byGame.get(r.game) ?? []).find((t) => t.champions.includes(r.champion_id) && t.win === r.win);
    const foes = (byGame.get(r.game) ?? []).filter((t) => t !== mine).flatMap((t) => t.champions);
    const foeRows = foes.map((x) => byPlayer.get(`${r.game} ${x}`)).filter((x): x is Row => !!x && !!alias.get(x.champion_id));
    const leg = r.items_in_order!.map((i) => i % 10000).filter(legend);
    for (let kk = 0; kk < Math.min(leg.length, 5); kk++) {
      const game = { champ: a, items: leg.slice(0, kk), level: 6 + 3 * kk,
        enemies: foeRows.map((e) => ({ champ: alias.get(e.champion_id)!, items: (e.items_in_order ?? []).map((i) => i % 10000).filter(legend).slice(0, kk), level: 6 + 3 * kk, augments: e.augments.slice(0, kk + 1) })) };
      const taken = r.augments.slice(0, kk + 1);
      const V = one(a!, champ, game, taken); if (!V) continue;
      appendFileSync(out, JSON.stringify({ g: r.game, c: a, k: kk, win: r.win, real: leg[kk], n: ranked.length, top: Object.fromEntries(Object.entries(V).map(([kx, v]) => [kx, v[0]])) }) + "\n");
    }
  }
}, 7_200_000);
