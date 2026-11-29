import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import * as E from "@/lib/engine/build-engine";
import type { Fit, Kinds, OverlayChamp, Picks } from "@/lib/engine/build-engine";

// Calls Nico marked bad in the self-play review (2026-11-29, thread "Run practice games automatically"), on the real
// site data. Each one is a rule from the reason behind it, checked here on the case he named.

const load = async () => ({
  champs: ((await overlayGET().json()) as { champions: OverlayChamp[] }).champions,
  picks: (await picksGET().json()) as Picks,
  k: (await kindsGET().json()) as Kinds,
  fit: (await fitGET().json()) as Fit,
});
let data: Awaited<ReturnType<typeof load>> | null = null;
const get = async () => (data ??= await load());
const aug = (p: Picks, name: string) => Number(Object.entries(p.augments).find(([, [n]]) => n === name)![0]);
const item = (k: Kinds, name: string) => Number(Object.entries(k.recipes).find(([, [n]]) => n === name)![0]);
async function path(champ: string, augs: string[], items: string[] = [], level = 9) {
  const { champs, picks, k, fit } = await get();
  const c = champs.find((x) => x.id === champ)!;
  const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items: items.map((n) => item(k, n)), level, t: 600 }, taken: augs.map((a) => aug(picks, a)) });
  return { out, names: out.path.map((x) => x.name) };
}

describe("a switched build uses the champion's own games only (ownStyleBuild)", () => {
  it("Xin Zhao with Wooglet's Witchcap keeps Statikk Shiv and Dusk and Dawn, no Malignance", async () => {
    const { names } = await path("XinZhao", ["Wooglet's Witchcap"]);
    expect(names).toEqual(expect.arrayContaining(["Statikk Shiv", "Dusk and Dawn"]));
    for (const n of ["Malignance", "Liandry's Torment", "Shadowflame"]) expect(names).not.toContain(n);
    // the quest's own items stay (Wooglet's needs Rabadon's and Zhonya's)
    expect(names).toEqual(expect.arrayContaining(["Rabadon's Deathcap", "Zhonya's Hourglass"]));
  }, 120_000);

  it("Twitch with Wooglet's Witchcap gets Nashor's Tooth (his E consumes the passive's stacks)", async () => {
    expect((await path("Twitch", ["Wooglet's Witchcap"])).names).toContain("Nashor's Tooth");
  }, 120_000);

  it("Teemo with Scopier Weapons stays AP: no Death's Dance from other champions' on-hit builds", async () => {
    const { names } = await path("Teemo", ["Scopier Weapons"]);
    expect(names).not.toContain("Death's Dance");
    const { k } = await get();
    const pureAd = names.filter((n) => { const t = k.items[String(item(k, n))] ?? []; return t.includes("ad") && !t.includes("ap"); });
    expect(pureAd).toEqual([]);
  }, 120_000);

  it("Volibear holding Navori stays on his own on-hit path, not a crit marksman build", async () => {
    const { out, names } = await path("Volibear", [], ["Navori Flickerblade"]);
    for (const n of ["Infinity Edge", "The Collector", "Lord Dominik's Regards", "Yun Tal Wildarrows"]) expect(names).not.toContain(n);
    expect(out.switched?.style ?? null).not.toBe("Crit");
  }, 120_000);

  it("on every champion, a build switched by a type-switch augment lists only items the champion's own players build", async () => {
    const { champs, picks, k, fit } = await get();
    const switchers = Object.keys(E.TYPE_SWITCH).map(Number).filter((a) => picks.augments[a]);
    const bad: string[] = [];
    for (const c of champs) {
      // its own games: items with 1,000+ games, its card lists, and its own style builds (picks.builds of this champion)
      const styles = picks.builds?.[E.keyIn(picks.builds, c.id) ?? ""] ?? [];
      const own = new Set([...(c.bought ?? []).map(([i]) => E.ownedId(i)), ...styles.flatMap(([, , b0, c3, rest]) => [...b0, ...c3, ...rest].map(E.ownedId)), ...[...(c.items ?? []), ...(c.rest ?? []), ...(c.later ?? []), ...(c.situational ?? [])].map((x) => E.ownedId(E.itemId(x.icon)))]);
      for (const a of switchers) {
        const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 9, t: 600 }, taken: [a] });
        if (!out.switched) continue;
        expect(out.switched.classWide).toBeFalsy();
        out.path.forEach((x, j) => {
          const id = E.ownedId(E.itemId(x.icon));
          if (/^Switched to/.test(out.why[j] ?? "") && (k.recipes[id]?.[1] ?? 0) >= 2000 && !k.boots.includes(id) && !own.has(id)) bad.push(`${c.id} + ${picks.augments[a][0]}: ${x.name}`);
        });
      }
    }
    if (bad.length) console.log(bad.join("\n"));
    expect(bad).toEqual([]);
  }, 600_000);

  it("is a switch", async () => {
    E.RULES.ownStyleBuild.on = false;
    try {
      expect((await path("XinZhao", ["Wooglet's Witchcap"])).names).toContain("Malignance");
    } finally {
      E.RULES.ownStyleBuild.on = true;
    }
  }, 120_000);
});

describe("the last pick counts only synergy with augments already held (Nico 2026-11-29, Diana's Biggest Snowball)", () => {
  it("no combo potential on the last regular pick, on every champion", async () => {
    const { picks } = await get();
    for (const ck of Object.keys(picks.champions)) {
      const own = picks.champions[ck].map(([id]) => id);
      if (own.length < 6) continue;
      const taken = own.slice(0, 3);
      expect(E.picksLeft(taken.length)).toBe(0);
      for (const a of E.rankAugments(picks, ck, taken)) expect(a.potential).toBe(0);
    }
  }, 120_000);

  it("a partner already shown, rerolled or taken never counts as potential (Kayle, Maestro, round 2)", async () => {
    const { picks } = await get();
    const ck = E.keyIn(picks.champions, "Kayle")!;
    const taken = [aug(picks, "ADAPt")];
    const mod = aug(picks, "Master of Duality");
    const ranked = E.rankAugments(picks, ck, taken, { headliner: "Maestro" });
    const partner = ranked.find((a) => a.id === mod)!.combo;
    expect(partner).not.toBeNull();
    // once the partner was seen (shown or rerolled), the potential moves to another partner or goes
    const seen = E.rankAugments(picks, ck, taken, { headliner: "Maestro", seen: [partner!] }).find((a) => a.id === mod)!;
    expect(seen.combo).not.toBe(partner);
    const gone = E.rankAugments(picks, ck, [...taken, partner!], { headliner: "Maestro" }).find((a) => a.id === mod)!;
    expect(gone.combo).not.toBe(partner);
  }, 120_000);
});
