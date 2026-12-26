import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as fitGET } from "@/app/data/team-fit.json/route";
import * as E from "@/lib/engine/build-engine";
import type { Fit, Kinds, OverlayChamp, Picks } from "@/lib/engine/build-engine";
import { feed } from "./feed";

// Calls Nico marked bad in the self-play review (2026-11-29, thread "Run practice games automatically"), on the real
// site data. Each one is a rule from the reason behind it, checked here on the case he named.

const load = async () => ({
  champs: ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions,
  picks: (await feed(picksGET)) as Picks,
  k: (await feed(kindsGET)) as Kinds,
  fit: (await feed(fitGET)) as Fit,
});
let data: Awaited<ReturnType<typeof load>> | null = null;
const get = async () => (data ??= await load());
const aug = (p: Picks, name: string) => Number(Object.entries(p.augments).find(([, [n]]) => n === name)![0]);
const item = (k: Kinds, name: string) => Number(Object.entries(k.recipes).find(([, [n]]) => n === name)![0]);
async function path(champ: string, augs: string[], items: string[] = [], level = 9, style?: string) {
  const { champs, picks, k, fit } = await get();
  const found = champs.find((x) => x.id === champ)!;
  // `style`: plan from that build tab instead of the app's first build (the champion page's Recommended since #1391)
  const tab = style ? found.builds?.find((b) => b.style === style) : undefined;
  if (style && !tab) throw new Error(`${champ} has no ${style} tab`);
  const c = tab ? { ...found, ...tab } : found;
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
      await new Promise((r) => setImmediate(r));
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

  it("one stray Infinity Edge doesn't switch Karthus to AD: no AD style of his reaches 3% (test-case miner 2026-11-29)", async () => {
    const { champs } = await get();
    const c = champs.find((x) => x.id === "Karthus")!;
    expect(Math.max(c.styleShare?.lethality ?? 0, c.styleShare?.crit ?? 0, c.styleShare?.fighter ?? 0, c.styleShare?.onhit ?? 0)).toBeLessThan(E.TYPE_MIN);
    const { out, names } = await path("Karthus", [], ["Infinity Edge"]);
    expect(out.switched).toBeNull();
    for (const n of ["Axiom Arc", "Manamune", "Serpent's Fang", "Voltaic Cyclosword"]) expect(names).not.toContain(n);
  }, 120_000);

  it("is a switch", async () => {
    E.RULES.ownStyleBuild.on = false;
    try {
      // off: the AP build of other champions' games (Malignance until 2026-12-02; Shadowflame, Void Staff, Stormsurge since)
      const { names } = await path("XinZhao", ["Wooglet's Witchcap"]);
      expect(names).not.toContain("Statikk Shiv");
      expect(names.some((n) => ["Malignance", "Liandry's Torment", "Shadowflame", "Void Staff", "Stormsurge"].includes(n))).toBe(true);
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

describe("Double Tap's item only where the simulator says it pays (converterTiming, Nico 2026-11-29)", () => {
  const legs = (out: Awaited<ReturnType<typeof path>>["out"], k: Kinds) => out.path.map((x) => E.ownedId(E.itemId(x.icon))).filter((i) => !k.boots.includes(i));
  it("no Runaan's Hurricane rush on the marksmen it had been rushed on: Double Tap doesn't double its bolts", async () => {
    const { k } = await get();
    const runaan = item(k, "Runaan's Hurricane");
    for (const c of ["Xayah", "Sivir", "Smolder", "Samira", "Caitlyn", "Jhin", "Lucian", "Draven", "Graves", "Akshan", "Corki"]) {
      const before = legs((await path(c, [])).out, k), after = legs((await path(c, ["Double Tap"])).out, k);
      expect(after[0], c).not.toBe(runaan);
      // the converter alone never moves the first item; Double Tap's real results may (augmentCloseCall: Caitlyn's
      // Bloodthirster, 47.6% beside it, for Yun Tal Wildarrows, 46.4%, on 16.24)
      E.RULES.augmentCloseCall.on = false;
      try { expect(legs((await path(c, ["Double Tap"])).out, k)[0], c).toBe(before[0]); } finally { E.RULES.augmentCloseCall.on = true; }
    }
  }, 300_000);

  it("where it pays, the item waits for the slot the simulator gives (Blade of the Ruined King from a later slot)", async () => {
    const { k } = await get();
    const botrk = item(k, "Blade of The Ruined King");
    // every champion whose row clears the bar from a later slot (the 2026-12-06 rerun: Urgot from his 4th item, Gnar
    // from his 2nd; Jhin's moved to his 1st when Tear items began stacking Mana Charge)
    const late = Object.entries(E.CONVERTER_TIMING["2010"]).filter(([, rows]) => {
      const r = rows[String(botrk)];
      return r?.slot != null && r.slot >= 2 && r.gain !== null && r.gain >= E.simGainBar(r.se);
    });
    expect(late.length).toBeGreaterThan(0);
    for (const [ck, rows] of late) {
      const { out } = await path(ck[0].toUpperCase() + ck.slice(1), ["Double Tap"]);
      const at = legs(out, k).indexOf(botrk);
      // bought from that slot on, never before it
      if (at >= 0) expect(at, ck).toBeGreaterThanOrEqual(rows[String(botrk)].slot! - 1);
    }
  }, 120_000);

  it("no Runaan's on Ezreal or Miss Fortune: the simulator's kit is short of their real damage, so its gain doesn't count (simKitShort, Nico 2026-11-29)", async () => {
    const { k } = await get();
    const runaan = item(k, "Runaan's Hurricane");
    for (const c of ["Ezreal", "MissFortune"]) {
      expect(E.SIM_KIT_SHORT.has(c.toLowerCase()), c).toBe(true);
      expect(legs((await path(c, ["Double Tap"])).out, k), c).not.toContain(runaan);
    }
    // a champion the simulator matches keeps its timed item (Ashe: Runaan's, her players list it)
    expect(E.SIM_KIT_SHORT.has("ashe")).toBe(false);
  }, 120_000);

  it("simKitShort is a switch: off, Ezreal gets Runaan's again from the simulator's slot", async () => {
    const { k } = await get();
    const runaan = item(k, "Runaan's Hurricane");
    const row = E.CONVERTER_TIMING["2010"].ezreal[String(runaan)];
    // pairFdr off too: Double Tap's holders buy Runaan's earlier at early z 2.3, under the false-discovery bar
    E.RULES.simKitShort.on = false; E.RULES.pairFdr.on = false;
    // Ezreal's AD tab: the app's first build is his Recommended AP core since #1391, where buildMagic rightly drops the AD rush
    try { expect(legs((await path("Ezreal", ["Double Tap"], [], 9, "fighter")).out, k).indexOf(runaan)).toBe(row.slot! - 1); } finally { E.RULES.simKitShort.on = true; E.RULES.pairFdr.on = true; }
  }, 120_000);

  it("every listed item the table says doesn't pay stays out of the path on every champion", async () => {
    const { champs, picks, k, fit } = await get();
    const dt = aug(picks, "Double Tap");
    for (const [ck, rows] of Object.entries(E.CONVERTER_TIMING[String(dt)])) {
      const c = champs.find((x) => x.id.toLowerCase() === ck);
      if (!c) continue;
      const g = { champ: c.id, items: [], level: 9, t: 600 };
      const base = new Set(E.plan({ champ: c, kinds: k, picks, fit, game: g, taken: [] }).path.map((x) => E.ownedId(E.itemId(x.icon))));
      const out = E.plan({ champ: c, kinds: k, picks, fit, game: g, taken: [dt] });
      for (const [i, r] of Object.entries(rows)) {
        if (r.slot !== null && (r.gain === null || r.gain >= E.simGainBar(r.se))) continue;
        const at = out.path.findIndex((x) => E.ownedId(E.itemId(x.icon)) === Number(i));
        // (another rule may still list it, e.g. an augment swap from real holders; never as the converter's rush)
        if (at >= 0 && !base.has(Number(i))) expect(out.why[at], `${c.id} ${i}`).not.toContain("on-hit effects twice");
      }
    }
  }, 300_000);

  it("is a switch: off, Xayah rushes Runaan's again", async () => {
    const { k } = await get();
    E.RULES.converterTiming.on = false; E.RULES.pairFdr.on = false; // as above: early z 2.3 is under the false-discovery bar
    try {
      expect(legs((await path("Xayah", ["Double Tap"])).out, k)[0]).toBe(item(k, "Runaan's Hurricane"));
    } finally {
      E.RULES.converterTiming.on = true; E.RULES.pairFdr.on = true;
    }
  }, 120_000);
});

describe("Outlaw's Grit pairs count by the stacks the kit holds (gritStacks, Nico 2026-11-29; off since the points come from real games, 2026-12-22)", () => {
  it("the feed's points count as they are; the rule would scale them again", async () => {
    const { picks } = await get();
    expect(E.GRIT_STACKS.maokai.stacks).toBe(1.5);
    const grit = aug(picks, "Outlaw's Grit");
    const pairs = picks.pairs[E.keyIn(picks.pairs, "Maokai")!].filter(([a, b]) => a === grit || b === grit);
    expect(pairs.length).toBeGreaterThan(0);
    const [a, b, p] = pairs[0];
    const partner = a === grit ? b : a;
    const held = (r: E.RankedAugment[]) => r.find((x) => x.id === grit)?.held ?? 0;
    expect(held(E.rankAugments(picks, "Maokai", [partner]))).toBeCloseTo(p, 5);
    E.RULES.gritStacks.on = true;
    try {
      expect(held(E.rankAugments(picks, "Maokai", [partner]))).toBeCloseTo(p * 0.3, 2);
    } finally {
      E.RULES.gritStacks.on = false;
    }
  }, 120_000);

  it("a kit with 5+ stacks keeps the full points (Vayne's Tumble, 2 s)", () => {
    expect(E.GRIT_STACKS.vayne.stacks).toBe(5);
  });
});

describe("near-tied cards: the tie-break picks Take, synergy you hold first (tieBreakTake, Nico 2026-11-29)", () => {
  // 12 Gold augments 6.0 down to 0.5 points with a 0.5-point standard error; 201 pairs with 900, which you hold
  const g = Array.from({ length: 12 }, (_, n) => [200 + n, 0.06 - n * 0.005, 50, 0, 0.5, 0.05 + n * 0.001] as [number, number, number, number, number, number]);
  const picks = {
    augments: Object.fromEntries([...g.map(([id]) => [String(id), [`G${id}`, "gold"]]), ["900", ["Held", "gold"]]]),
    champions: { Ashe: g },
    pairs: { Ashe: [[201, 900, 0.3], [200, 205, 3]] },
    styles: {},
  } as unknown as Picks;
  const ranked = E.rankAugments(picks, "Ashe", [900]);
  const offered = [200, 201, 207].map((id) => ranked.find((a) => a.id === id)!);

  it("a pair with an augment you hold beats more combo potential", () => {
    expect(ranked.find((a) => a.id === 200)!.potential).toBeGreaterThan(0.05);
    expect(E.tieBreak(picks, "Ashe", [200, 201], ranked)).toEqual({ id: 201, why: "pairs with an augment you hold" });
  });

  it("Take is the tie-break pick and says so", () => {
    const rr = E.rerollAdvice(picks, ranked, offered, [900], { champ: "Ashe" })!;
    expect(rr.best).toBe(201);
    expect(rr.cards?.[201]).toBe("take");
    expect(rr.tie).toEqual({ id: 201, why: "pairs with an augment you hold", with: [200] });
    // without the champion there is no noise band, so no tie
    expect(E.rerollAdvice(picks, ranked, offered, [900])!.tie).toBeUndefined();
  });

  it("is a switch: off, Take stays the highest score and potential breaks the tie", () => {
    E.RULES.tieBreakTake.on = false; E.RULES.tieHeldOnly.on = false;
    try {
      expect(E.rerollAdvice(picks, ranked, offered, [900], { champ: "Ashe" })!.tie).toBeUndefined();
      expect(E.tieBreak(picks, "Ashe", [200, 201], ranked)?.id).toBe(200);
    } finally {
      E.RULES.tieBreakTake.on = true; E.RULES.tieHeldOnly.on = true;
    }
  });

  // tieHeldOnly (Nico 2026-12-07, Kalista: Take on Kill Secured 59 over Veil of Warding 62 and Deft 60 by combo potential)
  it("only a held pair moves Take: more combo potential alone leaves it on the higher score (tieHeldOnly)", () => {
    const none = E.rankAugments(picks, "Ashe", []);
    const off = [200, 201, 207].map((id) => none.find((a) => a.id === id)!);
    expect(none.find((a) => a.id === 200)!.potential).toBeGreaterThan(0.05);
    expect(E.tieBreak(picks, "Ashe", [201, 200], none)).toBeNull();
    const rr = E.rerollAdvice(picks, none, off, [], { champ: "Ashe" })!;
    expect(rr.best).toBe(off.reduce((a, b) => (b.score > a.score ? b : a)).id);
    expect(rr.tie).toBeUndefined();
    expect(rr.cards?.[rr.best]).toBe("take");
  });
});

describe("augment rushes only to items the champion's own players build (ownAugmentRush, Nico 2026-11-29)", () => {
  it("Ornn with Double Time rushes neither Rabadon's Deathcap nor Archangel's Staff (his players build neither)", async () => {
    const { out, names } = await path("Ornn", ["Double Time"]);
    for (const n of ["Rabadon's Deathcap", "Archangel's Staff"]) expect(names).not.toContain(n);
    expect(out.why.join(" ")).not.toContain("Double Time: players who take it rush this");
  }, 120_000);

  it("the item an Upgrade augment upgrades is still rushed (Rakan, Upgrade Zhonya's)", async () => {
    const { out, names } = await path("Rakan", ["Upgrade Zhonya's"]);
    expect(names).toContain("Zhonya's Hourglass");
    expect(out.why[out.path.findIndex((x) => x.name === "Zhonya's Hourglass")]).toContain("Upgrade Zhonya's");
  }, 120_000);

  it("is a switch", async () => {
    // pairFdr off too: Double Time -> Tear's early pull (z 2.5) no longer passes the false-discovery bar on its own
    // (the real-games gate, which can undo a rush its own way, is tested on its own: augmentRealGate)
    E.RULES.ownAugmentRush.on = false; E.RULES.pairFdr.on = false; E.RULES.augmentRealGate.on = false;
    try {
      // Sejuani, not Ornn: Ornn's Recommended core (2026-12-14) holds Winter's Approach, a Tear item, so Double Time's
      // Archangel's Staff can't join it either way. Malphite was the case until his tank path stopped taking the AP
      // players' Sorcerer's Shoes (2026-12-24, tank boots outside the simulator's boots veto): with Plated Steelcaps
      // the off switch no longer rushes Archangel's Staff there
      expect((await path("Sejuani", ["Double Time"])).out.why.join(" ")).toContain("Double Time: players who take it rush this");
    } finally {
      E.RULES.ownAugmentRush.on = true; E.RULES.pairFdr.on = true; E.RULES.augmentRealGate.on = true;
    }
  }, 120_000);
});

describe("Runaan's Hurricane is an on-hit item as well as a crit one (Nico 2026-11-29)", () => {
  it("its bolts apply on-hit, so it carries the onhit kind", async () => {
    const { k } = await get();
    expect(k.items["3085"]).toEqual(expect.arrayContaining(["crit", "onhit"]));
    expect(k.items["3031"]).not.toContain("onhit"); // Infinity Edge
  });
});

describe("the path after a sell tip (practice game self-play 2026-11-29)", () => {
  // Azir at 13 with a stray Kraken Slayer and Ice Cold; Akali at 14 with a stray Serpent's Fang: the tip sells it.
  // (Azir's case was Wit's End until the 2026-12-12 archive refresh gave Azir an on-hit played style that builds it.)
  // The tip waits until the sale buys Next (gold 2,500 since 2026-12-24: staleSkippedLast put Akali's Rabadon's ahead of
  // the Shadowflame she passed three items ago, and 1,500 + the sale didn't reach Rabadon's 3,500)
  const sold = async (champ: string, items: string[], augs: string[], level: number) => {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === champ)!;
    const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items: items.map((n) => item(k, n)), level, t: level * 55, gold: 2500, dead: true }, taken: augs.map((a) => aug(picks, a)) });
    return { out, k, owned: new Set(items) };
  };
  for (const [champ, items, augs, level, sell] of [
    ["Azir", ["Rite of Ruin", "Gluttonous Greaves", "Shadowflame", "Kraken Slayer"], ["Spin Me Right Round", "Stats on Stats!", "Ice Cold"], 13, "Kraken Slayer"],
    ["Akali", ["Cryptbloom", "Sorcerer's Shoes", "Unending Despair", "Serpent's Fang"], ["Prom Queen", "Lonely Warrior", "Ethereal Weapon"], 14, "Serpent's Fang"],
  ] as [string, string[], string[], number, string][]) {
    it(`${champ}: six items, "You have it." only on what you own, each line on its item`, async () => {
      const { out, owned } = await sold(champ, items, augs, level);
      expect(out.tips.some((t) => t.kind === "sell" && t.text.includes(sell))).toBe(true);
      expect(out.path.map((x) => x.name)).not.toContain(sell);
      expect(out.path).toHaveLength(6);
      out.path.forEach((p, i) => expect(out.why[i] === "You have it.").toBe(owned.has(p.name)));
    }, 120_000);
  }
});

describe("items a held augment opens (augmentOpens, Nico 2026-11-29: Karthus and Twisted Fate with Infinity Edge)", () => {
  // The verdict is the open itself: Rite of Ruin in place of a 2nd-item Liandry's, a loss without the augment and a win
  // with it. Since the 2026-12-02 stats Annie's card builds Shadowflame 2nd and Rite of Ruin later on her own, so the
  // open has no Liandry's to replace (Nico flag 38: an open only replaces a planned item) and her path is her card's.
  it("Annie with Jeweled Gauntlet: Rite of Ruin replaces a 2nd-item Liandry's (team fights: beats it only with the augment)", async () => {
    const JG = 1048, o = E.AUGMENT_OPENS[String(JG)]?.annie;
    expect(o?.item % 100000).toBe(3430); // Rite of Ruin
    expect(o?.vs % 100000).toBe(6653); // Liandry's Torment
    expect(o?.slot).toBe(2);
    const { out, names } = await path("Annie", ["Jeweled Gauntlet"], [], 7);
    const at = names.indexOf("Rite of Ruin");
    // card slot swaps (2026-12-04): her card may plan a Liandry's as a 5th/6th item (Stormsurge's place), past the 2nd
    // item decision the open was tested at
    const annie = ((await feed(overlayGET)) as { champions: OverlayChamp[] }).champions.find((c) => c.id === "Annie")!;
    const cardLiandrys = (annie.full ?? []).some((x) => E.itemId(x.icon) % 100000 === 6653);
    // since 16.24's first day her core itself has Liandry's (Malignance, Sorcerer's Shoes, Liandry's, Shadowflame):
    // there the augment's Rite of Ruin takes its place
    const coreLiandrys = (annie.items ?? []).some((x) => E.itemId(x.icon) % 100000 === 6653);
    if (coreLiandrys) {
      expect(names).not.toContain("Liandry's Torment");
      expect(out.why[at] ?? "").toContain("Jeweled Gauntlet:");
      return;
    }
    // with the augment a Liandry's never stays on the path as her 2nd item; when Rite of Ruin is on it, it is her card's own item
    if (cardLiandrys) expect(names.indexOf("Liandry's Torment")).toBeGreaterThan(1);
    else expect(names).not.toContain("Liandry's Torment");
    if (at < 0) return;
    // when Rite of Ruin is on her path it is her card's own item, not the open's, unless her card plans a Liandry's for
    // it to replace
    if (!cardLiandrys) expect(out.why[at] ?? "").not.toContain("Jeweled Gauntlet:");
  }, 120_000);

  it("an opened item its holders buy later waits for the first slot after the core (holderTiming, Nico 2026-12-13 data first)", async () => {
    // Kalista: the simulator opens Jeweled Gauntlet's Infinity Edge at her 2nd item; its holders build it far more (z 15)
    // but later than other players (early z -3.1), so it comes after the core
    const o = E.AUGMENT_OPENS["1048"]?.kalista;
    if (!o || o.item !== 3031) return;
    const shift = E.AUGMENT_SHIFT["1048"]?.["3031"];
    expect(shift?.[5]).toBeLessThanOrEqual(-2);
    const { out, names } = await path("Kalista", ["Jeweled Gauntlet"], [], 9);
    const at = names.indexOf("Infinity Edge");
    if (at < 0) return;
    expect(at).toBeGreaterThanOrEqual(out.coreLen);
    expect(out.rules).toContain("holderTiming");
  }, 120_000);

  it("no Essence Reaver on mages with ADAPt alone (Nico 2026-11-29: 'Drop essence reaver')", async () => {
    for (const c of ["Annie", "Lux", "Anivia", "Taliyah", "Veigar", "Karthus", "Lillia"]) {
      expect((await path(c, ["ADAPt"], [], 7)).names, c).not.toContain("Essence Reaver");
      expect(E.AUGMENT_OPENS["1205"]?.[c.toLowerCase()]?.item, c).not.toBe(3508);
    }
  }, 300_000);

  it("an opened item you own is never a sell tip", async () => {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === "Annie")!;
    const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ: "Annie", items: [item(k, "Blackfire Torch"), item(k, "Rite of Ruin")], level: 11, t: 600, gold: 3000, dead: true }, taken: [aug(picks, "Jeweled Gauntlet")] });
    expect(out.tips.filter((t) => t.kind === "sell")).toEqual([]);
    expect(out.path.map((x) => x.name)).toContain("Rite of Ruin");
  }, 120_000);

  it("every entry is an item the champion's players don't build, at a 2nd-5th item decision", () => {
    for (const champs of Object.values(E.AUGMENT_OPENS)) for (const o of Object.values(champs)) {
      // 2nd-4th from opens_rule.py; one slot later each time an item the path buys anyway beats it (recheck_opens.py);
      // Nico's own calls may sit in the 6th (Enchanting Butterflies: Yuumi's Mikael's for Shurelya's, 2026-12-07)
      expect((o as { nico?: boolean }).nico ? [2, 3, 4, 5, 6] : [2, 3, 4, 5]).toContain(o.slot);
      // simNoise: past the 1% floor (and twice its seed noise, checked in recheck_opens.py)
      expect(o.gain).toBeGreaterThanOrEqual(E.SIM_GAIN_FLOOR);
    }
  });

  it("no mage gets Essence Reaver from a single augment (Nico 2026-11-29: drop it; no archive mage with ADAPt built it)", () => {
    for (const ck of ["annie", "lux", "veigar", "anivia", "karthus", "taliyah"])
      for (const champs of Object.values(E.AUGMENT_OPENS)) expect(champs[ck]?.item).not.toBe(3508);
  });

  it("an opened item needs the item it was compared with in the build (Nico 2026-11-30 flag 38: tank Rengar)", async () => {
    const o = E.AUGMENT_OPENS[String(aug((await get()).picks, "escAPADe"))]?.rengar;
    expect(o?.item).toBe(3115);
    const tank = await path("Rengar", ["escAPADe"], ["Heartsteel", "Unending Despair", "Overlord's Bloodmail"], 14);
    expect(tank.names).not.toContain("Nashor's Tooth");
    const usual = await path("Rengar", ["escAPADe"], [], 9);
    if (usual.out.path.some((x) => x.icon?.endsWith(`${220000 + o!.vs}.png`) || x.icon?.endsWith(`${o!.vs}.png`))) expect(usual.names).toContain("Nashor's Tooth");
  }, 120_000);

  it("an item the path buys later that beats the opened item goes first (Nico 2026-11-30: 'weigh opportunity cost')", async () => {
    // Tristana with Tickle Monster: Essence Reaver beat Navori by +3.9 but lost to Blade of the Ruined King (-31.9), her 6th
    // item; Lillia's Frozen Heart lost to Rabadon's, Kassadin's Eclipse to Malignance, Cassiopeia's Atma's to Blackfire
    const { picks } = await get();
    const at = (a: string, c: string) => E.AUGMENT_OPENS[String(aug(picks, a))]?.[c];
    expect(at("Tickle Monster", "tristana")?.item).not.toBe(3508);
    expect(at("No Mana, No Problem", "lillia")?.item).not.toBe(3110);
    expect(at("ADAPt", "kassadin")?.item).not.toBe(6692);
    expect(at("Jeweled Gauntlet", "cassiopeia")?.item).not.toBe(3039);
  });

  it("Karma with Critical Healing: Rite of Ruin in place of Ardent Censer (Nico 2026-12-04: 'Rite of ruin on karma was for critical healing')", async () => {
    const o = E.AUGMENT_OPENS["1118"]?.karma;
    expect(o?.item % 100000).toBe(3430);
    expect(o?.vs).toBe(3504);
    const without = (await path("Karma", [], [], 7)).names, withIt = (await path("Karma", ["Critical Healing"], [], 7)).names;
    expect(without).toContain("Ardent Censer");
    // in Ardent Censer's place, bought at its own decision slot, no later than Ardent Censer was (2026-12-14: the
    // Recommended core plans Ardent Censer 5th, the simulator's decision for Rite of Ruin is the 3rd item)
    expect(withIt).toContain("Rite of Ruin");
    expect(withIt).not.toContain("Ardent Censer");
    expect(withIt.indexOf("Rite of Ruin")).toBeLessThanOrEqual(without.indexOf("Ardent Censer"));
  }, 120_000);

  it("Critical Healing's entries: the augment's own gain beats the item's whole simulated lead without it", () => {
    for (const o of Object.values(E.AUGMENT_OPENS["1118"] ?? {}) as unknown as { none: number; shift: number }[]) expect(o.shift).toBeGreaterThanOrEqual(o.none);
  });

  it("an opened item already planned later trades places with the item it beats, so none drops out (Nami, Critical Healing)", async () => {
    const without = (await path("Nami", [], [], 7)).names, withIt = (await path("Nami", ["Critical Healing"], [], 7)).names;
    const vs = E.AUGMENT_OPENS["1118"]?.nami?.vs;
    const vsName = (await get()).k.recipes[vs!][0];
    expect(withIt.indexOf("Rite of Ruin")).toBeLessThanOrEqual(without.indexOf(vsName));
    expect(withIt).toContain(vsName);
  }, 120_000);

  it("is a switch", async () => {
    E.RULES.augmentOpens.on = false;
    try {
      expect((await path("Annie", ["Jeweled Gauntlet"], [], 7)).names).not.toContain("Rite of Ruin");
    } finally {
      E.RULES.augmentOpens.on = true;
    }
  }, 120_000);
});

describe("a pooled augment -> item pattern counts only where the champion's own kind builds it (pairOwnKind, self-play 2026-11-29)", () => {
  const offered = (out: unknown) => JSON.stringify(out).includes("Overlord's Bloodmail");
  it("Sylas and Amumu with Steel Your Heart aren't shown Overlord's Bloodmail (mages build it 4% with the augment)", async () => {
    for (const champ of ["Sylas", "Amumu"]) expect(offered((await path(champ, ["Steel Your Heart"])).out), champ).toBe(false);
  }, 120_000);
  it("physical-damage champions keep it (49% of their holders build it)", async () => {
    for (const champ of ["Darius", "Sett"]) expect(offered((await path(champ, ["Steel Your Heart"])).out), champ).toBe(true);
  }, 120_000);
  it("the reason line carries the kind's own numbers", () => {
    const p = E.AUGMENT_ITEMS.find((x) => x.augmentName === "Steel Your Heart" && x.itemName === "Overlord's Bloodmail")!;
    expect(E.pairFits(p, { ap: 0.99, ad: 0.01 })).toBe(false);
    expect(E.augmentItemWhy(E.pairOfKind(p, { ap: 0, ad: 1 }))).toMatch(/49% of players build Overlord's Bloodmail \(27% without it\)/);
  });
  it("is a switch: off, Sylas is shown it again", async () => {
    E.RULES.pairOwnKind.on = false;
    try { expect(offered((await path("Sylas", ["Steel Your Heart"])).out)).toBe(true); } finally { E.RULES.pairOwnKind.on = true; }
  }, 120_000);
});

describe("a thin card doesn't win a near-tie on 'fewer players' alone (thinTie, Nico 2026-11-29)", () => {
  // best: 6.0 points, 0.5 standard error, 10% pick rate; the rare card: 2.0 standard error, 1% pick rate
  const mk = (rare: number) => ({
    augments: { "300": ["Best", "gold"], "301": ["Rare", "gold"] },
    champions: { Ashe: [[300, 0.06, 60, 0, 0.5, 0.1], [301, rare, 50, 0, 2.0, 0.01]] },
    pairs: {}, styles: {},
  } as unknown as Picks);
  it("a 2-point gap is a tie only through the rare card's wide band: no tie-break pick", () => {
    const p = mk(0.04), ranked = E.rankAugments(p, "Ashe", []);
    expect(E.nearTies(p, "Ashe", ranked.filter((a) => a.id === 300 || a.id === 301))).toEqual([301]);
    expect(E.tieBreak(p, "Ashe", [300, 301], ranked)).toBeNull();
  });
  it("a gap inside the band at the best card's precision still goes to the rarer card", () => {
    const p = mk(0.055), ranked = E.rankAugments(p, "Ashe", []);
    E.RULES.tieHeldOnly.on = false;
    try { expect(E.tieBreak(p, "Ashe", [300, 301], ranked)).toEqual({ id: 301, why: "fewer players take it" }); } finally { E.RULES.tieHeldOnly.on = true; }
  });
  it("is a switch", () => {
    const p = mk(0.04), ranked = E.rankAugments(p, "Ashe", []);
    E.RULES.thinTie.on = false; E.RULES.tieHeldOnly.on = false;
    try { expect(E.tieBreak(p, "Ashe", [300, 301], ranked)?.id).toBe(301); } finally { E.RULES.thinTie.on = true; E.RULES.tieHeldOnly.on = true; }
  });
});

describe("augment rush bars come from a false-discovery control (pairFdr, rules audit 2026-11-29)", () => {
  it("bars are Benjamini-Hochberg cuts over all augment -> item pulls", () => {
    const rows = Object.values(E.AUGMENT_SHIFT).flatMap((m) => Object.values(m));
    expect(rows.length).toBeGreaterThan(1000);
    expect(E.FDR_Z_BUILD).toBeGreaterThan(2); expect(E.FDR_Z_BUILD).toBeLessThan(4);
    expect(E.FDR_Z_EARLY).toBeGreaterThan(2); expect(E.FDR_Z_EARLY).toBeLessThan(4);
    // BH on pure noise passes nothing; on a clear signal it does
    expect(E.bhBar(Array.from({ length: 1000 }, (_, i) => (i % 2 ? 0.5 : -0.5)))).toBe(Infinity);
    expect(E.bhBar([10, 0, 0, 0])).toBe(10);
  });

  it("the item an Upgrade augment upgrades skips the early test; others don't", () => {
    expect(E.rushBars(1320, 6676).early).toBe(-Infinity); // Upgrade Collector -> The Collector
    expect(E.rushBars(3036, 3003).early).toBe(E.FDR_Z_EARLY); // Double Time -> Tear
  });

  it("Ornn with Double Time gets no Tear rush, and is a switch", async () => {
    E.RULES.ownAugmentRush.on = false;
    try {
      expect((await path("Ornn", ["Double Time"])).out.why.join(" ")).not.toContain("Double Time: players who take it rush this");
      E.RULES.pairFdr.on = false;
      expect(E.rushBars(3036, 3003)).toEqual({ build: E.RUSH_Z_BUILD, early: E.RUSH_Z_EARLY });
    } finally {
      E.RULES.ownAugmentRush.on = true; E.RULES.pairFdr.on = true;
    }
  }, 120_000);
});

describe("own players' items need a share of the champion's games too (OWN_ITEM_SHARE, Nico 2026-11-29)", () => {
  it("Ezreal's Runaan's (about 0.3% of his games) is not one of his own bought items", async () => {
    const { champs, k } = await get();
    const ez = champs.find((x) => x.id === "Ezreal")!;
    expect((ez.bought ?? []).map(([i]) => E.ownedId(i))).not.toContain(item(k, "Runaan's Hurricane"));
    expect((ez.bought ?? []).length).toBeGreaterThan(0);
  });
});

// Nico 2026-11-29 (archive replay via thread "Auto-build app test cases from past matches"): "Heartsteel would make
// most sense for tank builds. For AP, lich bane", then "After the core" for Lich Bane on AP champions.
describe("Ethereal Weapon's Lich Bane: never on tanks, after the core on AP champions (tankConverter, converterLater)", () => {
  const EW = 1029;
  async function ids(champ: string, items: number[], taken: number[], level: number) {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === champ)!;
    const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items, level, t: 480, gold: 1500 }, taken });
    return { out, ids: out.path.map((x) => E.itemId(x.icon)) };
  }
  it("Nautilus and Braum get no Lich Bane, Braum keeps Heartsteel", { timeout: 60000 }, async () => {
    const n = await ids("Nautilus", [3020], [1156, EW], 10);
    expect(n.ids).not.toContain(3100);
    const b = await ids("Braum", [3084, 3083], [2102, EW], 10);
    expect(b.ids).not.toContain(3100);
    expect(b.ids).toContain(3084);
  });
  it("Lux keeps Lich Bane, right after the core", { timeout: 60000 }, async () => {
    const l = await ids("Lux", [3158, 1058], [2100, 1318, EW], 11);
    const at = l.ids.indexOf(3100);
    expect(at).toBeGreaterThanOrEqual(0);
    // after the core, or the core grew past it only to hold must-haves (mustCore with an augment: Rabadon's became a
    // must-have for Lux on 16.23 + 16.24, held by 64% at game end)
    const must = new Set((await import("@/data/core-strictness.json")).default.champions.Lux.must as number[]);
    expect(at >= l.out.coreLen || l.ids.slice(at + 1, l.out.coreLen).every((i) => must.has(i))).toBe(true);
    expect(l.out.rules).toContain("converterLater");
  });
  it("both are switches: tankConverter off, Lich Bane can come back on Braum; converterLater off, Lux has none", async () => {
    E.RULES.tankConverter.on = false;
    E.RULES.converterLater.on = false;
    try {
      expect((await ids("Lux", [3158, 1058], [2100, 1318, EW], 11)).ids).not.toContain(3100);
      E.RULES.converterLater.on = true;
      const b = await ids("Braum", [3084, 3083], [2102, EW], 10);
      expect(b.ids).toContain(3100);
    } finally {
      E.RULES.tankConverter.on = true;
      E.RULES.converterLater.on = true;
    }
  });
});

// Nico 2026-11-29 (review flag 9): escAPADe's Lich Bane on Jhin, Nashor's Tooth on Graves and Kha'Zix: "the ap scaling
// passive can be hard to justify ... don't attack often enough to make nashor viable (unless purist caster)".
describe("escAPADe opens no on-hit AP item on kit-short marksmen and assassins (simKitShort)", () => {
  const ESCAPADE = 1206, PURIST = 2018;
  async function ids(champ: string, taken: number[], items: number[] = [], level = 11) {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === champ)!;
    return E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items, level, t: 600 }, taken }).path.map((x) => E.itemId(x.icon));
  }
  it("Jhin gets no Lich Bane, Graves and Kha'Zix no Nashor's Tooth", { timeout: 60000 }, async () => {
    expect(await ids("Jhin", [ESCAPADE])).not.toContain(3100);
    expect(await ids("Jhin", [ESCAPADE], [3006, 6676, 3031], 13)).not.toContain(3100);
    expect(await ids("Graves", [ESCAPADE])).not.toContain(3115);
    expect(await ids("Khazix", [ESCAPADE])).not.toContain(3115);
  });
  // The verdict is the open itself: Nashor's Tooth for Kha'Zix only with Purist - Caster beside escAPADe, in place of
  // Voltaic Cyclosword. Since the 2026-12-02 stats his card holds no Voltaic, so the open has nothing to replace (Nico
  // flag 38: an open only replaces a planned item) and no Nashor's comes in either way.
  it("with Purist - Caster, Nashor's Tooth can come back (in place of Voltaic Cyclosword)", async () => {
    const o = E.AUGMENT_OPENS[String(ESCAPADE)]?.khazix;
    expect(o?.item % 100000).toBe(3115);
    expect(o?.vs % 100000).toBe(6699);
    const both = await ids("Khazix", [ESCAPADE, PURIST]);
    if (both.includes(6699) || both.includes(3115)) expect(both).toContain(3115);
    else expect(await ids("Khazix", [ESCAPADE])).not.toContain(3115);
  });
});

// Nico 2026-11-29 (review flag 23): "Armored impact makes sense with thornmail". 38 self-play moments held Armored
// Impact with no Thornmail: mixed-kind tanks read "doesn't hold" from 10 of 17 holders (unproven, not contradicted), so
// the augment's tip fell through to Randuin's Omen.
describe("Armored Impact brings Thornmail on mixed-kind tanks (augment-items false rule)", () => {
  const ARMORED = 3049, THORNMAIL = 3075;
  async function ids(champ: string) {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === champ)!;
    return E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items: [], level: 11, t: 600 }, taken: [ARMORED] }).path.map((x) => E.itemId(x.icon));
  }
  it("Leona, Gnar, Shen and Braum build Thornmail with it", { timeout: 60000 }, async () => {
    for (const c of ["Leona", "Gnar", "Shen", "Braum"]) expect(await ids(c), c).toContain(THORNMAIL);
  });
  it("Armored Impact's own lean-in item (Jak'Sho) doesn't keep its confirmed pair out (swapOwnAugment)", { timeout: 60000 }, async () => {
    const { champs, picks, k, fit } = await get();
    // Which tank's card shows it moves with the stats: Leona until the 2026-12-12 archive refresh, then Braum until the
    // 2026-12-18 stats (his card now builds Thornmail with these four either way). So check a few tanks: the rule never
    // takes Thornmail away, and on at least one of them it is what brings it in (in place of Jak'Sho).
    const tanks = ["Braum", "Alistar", "Nautilus", "Rell", "Chogath", "Malphite"];
    const run = (champ: string) => {
      const c = champs.find((x) => x.id === champ)!;
      const game = { champ, items: [3084, 3083, 2502, 3047], level: 12, t: 600 };
      return E.plan({ champ: c, kinds: k, picks, fit, game, taken: [ARMORED, 1404, 1375] }).path.map((x) => E.itemId(x.icon));
    };
    // swapOwnAugment on its own: holderItems brings Thornmail itself where Armored Impact's holders build it (70% of
    // these tanks' holders, real games)
    E.RULES.holderItems.on = false;
    let on: boolean[], off: boolean[];
    try {
      on = tanks.map((c) => run(c).includes(THORNMAIL));
      E.RULES.swapOwnAugment.on = false;
      off = tanks.map((c) => run(c).includes(THORNMAIL));
    } finally {
      E.RULES.swapOwnAugment.on = true;
      E.RULES.holderItems.on = true;
    }
    tanks.forEach((c, i) => { if (off[i]) expect(on[i], c).toBe(true); });
    expect(tanks.filter((_, i) => on[i] && !off[i]).length).toBeGreaterThan(0);
  });
  it("...but the augment's confirmed pair still isn't swapped out for its estimated pull (Taric keeps Thornmail)", { timeout: 60000 }, async () => {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === "Taric")!;
    const ids = E.plan({ champ: c, kinds: k, picks, fit, game: { champ: "Taric", items: [], level: 10, t: 600 }, taken: [ARMORED] }).path.map((x) => E.itemId(x.icon));
    expect(ids).toContain(THORNMAIL);
  });
  it("Thornmail joins the core when it answers this game (counterInCore, Nico 2026-11-30 flag 34)", { timeout: 120000 }, async () => {
    const { champs, picks, k, fit } = await get();
    // Every champion offered Armored Impact, not one by name: a data update can give the core place on a single champion
    // to another armor item that answers the same enemies (Leona 2026-12-12, Braum 2026-12-24: Randuin's Omen).
    const holders = champs.filter((x) => (picks.champions[E.keyIn(picks.champions, x.id) ?? ""] ?? []).some(([id]) => id === ARMORED));
    const foe = (champ: string, items: number[] = []) => ({ champ, items, level: 11 });
    const quiet = [foe("Lux"), foe("Annie"), foe("Malphite"), foe("Zed"), foe("Ahri")];
    const mk = Object.keys(fit!.champions).filter((x) => fit!.champions[x][1].includes("Marksman")).slice(0, 2);
    const marks = [...mk.map((x) => foe(x)), foe("Lux"), foe("Malphite"), foe("Ahri")];
    // two whose kits heal a lot (kitHealers), without attack items: those would light the armor half of the rule too
    const heals = [foe("Soraka"), foe("Vladimir"), foe("Lux"), foe("Malphite"), foe("Zed")];
    const run = (c: OverlayChamp, enemies: ReturnType<typeof foe>[], allies?: { champ: string; level: number; items?: number[] }[]) => {
      const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ: c.id, items: [], level: 11, t: 600, enemies, allies }, taken: [ARMORED] });
      const legs = out.path.map((x) => E.itemId(x.icon)).filter((i) => !k.boots.includes(i));
      return { at: legs.indexOf(THORNMAIL), out };
    };
    // counterInCore on its own: with Armored Impact held, augmentCloseCall already favours armor items in the core, and
    // holderItems places the Thornmail its holders build
    E.RULES.augmentCloseCall.on = false;
    E.RULES.holderItems.on = false;
    try {
      const late = holders.map((c) => ({ c, at: run(c, quiet).at })).filter((x) => x.at >= 3);
      expect(late.length).toBeGreaterThan(5);
      const early = new Map<string, OverlayChamp[]>();
      for (const [name, team] of [["marksmen", marks], ["healers", heals]] as const) {
        const now = late.map(({ c, at }) => ({ c, was: at, r: run(c, team) }));
        const sooner = now.filter((x) => x.r.at < x.was);
        for (const { c, was, r } of now) {
          expect(r.at, `${c.id} vs ${name}`).toBeGreaterThanOrEqual(0);
          expect(r.at, `${c.id} vs ${name}: never later than in a quiet game`).toBeLessThanOrEqual(was);
        }
        for (const { c, r } of sooner) expect(r.out.rules, `${c.id} vs ${name}`).toContain("counterInCore");
        // earlier on most of them (on the rest their own path already holds Thornmail, or another answer has the place)
        early.set(name, sooner.map((x) => x.c));
        expect(early.get(name)!.length, name).toBeGreaterThan(late.length / 2);
      }
      // the rule itself does it: without it Thornmail sits later vs the same team, on every champion it moved
      const off = (c: OverlayChamp, team: ReturnType<typeof foe>[]) => {
        E.RULES.counterInCore.on = false;
        try { return run(c, team).at; } finally { E.RULES.counterInCore.on = true; }
      };
      const moved = early.get("healers")!.filter((c) => run(c, heals).at < off(c, heals));
      expect(moved.length).toBeGreaterThan(late.length / 2);
      expect(early.get("marksmen")!.filter((c) => run(c, marks).at < off(c, marks)).length).toBeGreaterThan(late.length / 2);
      for (const c of moved) {
        // an ally's Morellonomicon already cuts the healing: the same place as without the rule
        const covered = run(c, heals, [{ champ: "Brand", level: 11, items: [3165] }]);
        expect(covered.out.rules, c.id).not.toContain("counterInCore");
        expect(covered.at, c.id).toBe(off(c, heals));
        // ...but an ally's Thornmail wounds only enemies who attack its holder, so it doesn't cover the team (Nico 2026-12-04)
        expect(run(c, heals, [{ champ: "Rammus", level: 11, items: [3075] }]).at, c.id).toBe(run(c, heals).at);
      }
    } finally { E.RULES.augmentCloseCall.on = true; E.RULES.holderItems.on = true; }
  });
  it("Mercury's Treads stays an option, not a swap, where it costs the champion damage even vs five mages (bootsTradeoff)", { timeout: 120000 }, async () => {
    const { champs, picks, k, fit } = await get();
    const foe = (champ: string) => ({ champ, items: [], level: 11 });
    // mages who don't shield (Lux W and Annie E do: 2 shielders would light Serpent's Fang, which takes the swap place)
    const mages = ["Brand", "Syndra", "Veigar", "Ziggs", "Velkoz"].map(foe);
    const run = (champ: string) => {
      const c = champs.find((x) => x.id === champ)!;
      const out = E.plan({ champ: c, kinds: k, picks, fit, game: { champ, items: [], level: 11, t: 600, enemies: mages }, taken: [] });
      return { swap: out.swaps.some((x) => E.itemId(x.item.icon) === 3111), pointer: out.pointers.some((x) => E.itemId(x.item.icon) === 3111), rules: out.rules };
    };
    // Xerath (Sorcerer's Shoes) loses 7% damage per fight with Mercury's; Camille gains 3% (Aatrox gains 6%, but since
    // his tank style took the default, 2026-12-11 styleContender, his path holds Mercury's already)
    expect(E.bootsCost("Xerath", 3111)!).toBeLessThan(-1);
    expect(E.bootsCost("Camille", 3111)!).toBeGreaterThan(1);
    const x = run("Xerath");
    expect(x.swap).toBe(false);
    expect(x.rules).toContain("bootsTradeoff");
    expect(run("Camille").swap).toBe(true);
    E.RULES.bootsTradeoff.on = false;
    try { expect(run("Xerath").swap).toBe(true); } finally { E.RULES.bootsTradeoff.on = true; }
  });
  it("a mixed-kind verdict of false needs a contradiction, not a missing proof", () => {
    const p = E.AUGMENT_ITEMS.find((x) => x.augment === ARMORED && x.item === THORNMAIL)!;
    expect(E.pairFits(p, { ap: 0.67, ad: 0.33 })).toBeNull();
    const purist = E.AUGMENT_ITEMS.find((x) => x.augmentName === "Purist - Caster" && x.itemName === "Nashor's Tooth")!;
    expect(E.pairFits(purist, { ap: 0.05, ad: 0.95 })).toBe(false);
  });
});

describe("a pen item's own timing beats an augment's soft pull (Nico 2026-12-04: 'void staff and ldr were recommended early or against teams with little resistances')", () => {
  // Aurora 2026-12-04: Wooglet's holders buy Void Staff earlier (augmentShift), which used to switch penSecond and
  // lateBuys off, so Void Staff came 2nd against Syndra, Graves, Lucian, Vel'Koz and Orianna (magic resist about 40)
  const game = (items: number[], level: number) => ({
    champ: "Aurora", items, level, t: 600,
    enemies: ["Syndra", "Graves", "Lucian", "Velkoz", "Orianna"].map((champ) => ({ champ, items: [] as number[], level })),
  });
  it("Aurora with Wooglet's vs a squishy team: Void Staff is not next, and waits for a later slot", async () => {
    const { champs, picks, k, fit } = await get();
    const c = champs.find((x) => x.id === "Aurora")!;
    const out = E.plan({ champ: c, kinds: k, picks, fit, game: game([228002, 3008], 10), taken: [1156, 1195, 3059] });
    const ids = out.path.map((x) => E.itemId(x.icon) % 100000 % 10000);
    expect(E.itemId(out.next[0]?.icon ?? "") % 100000 % 10000).not.toBe(3135);
    const legs = ids.filter((i) => ![3008, 3020, 3158, 3111, 3047, 3006, 3009].includes(i));
    if (legs.includes(3135)) expect(legs.indexOf(3135)).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(out.tips ?? [])).not.toMatch(/Void Staff next: .*players who take it buy this earlier/);
  }, 120_000);
});
