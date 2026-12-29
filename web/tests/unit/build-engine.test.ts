// The one build engine (lib/engine/build-engine.ts) the site and both apps share (Nico 2026-11-23). Small made-up data
// pins each rule; the last tests run the engine over every champion's real data.
import { createHash } from "node:crypto";
import realLeadData from "@/data/item-real-lead.json";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET as overlayGET } from "@/app/data/overlay.json/route";
import { GET as kindsGET } from "@/app/data/damage-types.json/route";
import { GET as picksGET } from "@/app/data/augment-picks.json/route";

// The real data feeds are built once per file: rebuilding them in every test made the file run 70 s on CI, long enough
// for the vitest worker to time out reporting results.
// Each feed builds synchronously for seconds (overlay and augment picks about 10 s each locally, 1.7x that on CI). Loaded
// back to back they ran as one block past vitest's 60 s RPC limit ("Timeout calling onTaskUpdate") with every test
// green, so hand the worker its event loop back before and after each one.
const tick = () => new Promise((r) => setImmediate(r));
const once = (get: () => Response) => { let p: Promise<unknown> | null = null; return () => (p ??= (async () => { await tick(); const j = await get().json(); await tick(); return j; })()); };
const overlayJSON = once(overlayGET), kindsJSON = once(kindsGET), picksJSON = once(picksGET);
import {
  itemId,
  ownedId,
  heldForm,
  OwnedItems,
  TEAR_ITEMS,
  CRIT_AUGMENTS,
  FIRST_BUYS,
  cardBuyOrder,
  LATE_BUYS,
  lateBuyOrder,
  itemRules,
  LUCKY_TILT,
  luckyBuild,
  luckyOrder,
  whyBest,
  plan,
  rankAugments,
  TRUE_DAMAGE_ANVILS,
  rerollAdvice,
  RULES,
  CLEAR_LEAD_MARGIN,
  clearLead,
  augmentCloseCall,
  AUGMENT_CLOSE_MARGIN,
  oneBuild,
  nicheSignals,
  leadPick,
  situational,
  skillUp,
  slotCue,
  destinyBoundPoints,
  masterworkPick,
  masterworkOrder,
  MASTERWORK_VALUE,
  destinyFor,
  destinyContext,
  WEAPON_OF_DESTINY,
  UPGRADES,
  KING_ME,
  startFor,
  fillStart,
  picksLeft,
  partnerPicks,
  partnerOdds,
  nearTies,
  NEAR_TIE_Z,
  augmentConflict,
  tieBreak,
  TIER_ODDS,
  triggers,
  healerCount,
  attackerCount,
  type Fit,
  type Kinds,
  type OverlayChamp,
  type Picks,
  shiftOf,
  breakpoints,
  mustHave,
  itemWorth,
  AUGMENT_SHIFT,
  CONVERTERS,
  LEAN_IN,
  RUSH_Z_BUILD,
  RUSH_Z_EARLY,
  RUSH_LIFT,
  stickerValue,
  STICKERS,
  KIT_PAIR_RATE,
  laterPicks,
  AUGMENT_ITEMS,
  TYPE_MIN,
  minutesLeft,
  consumablePick,
  CONVERTER_TIMING,
  CONVERTER_FLIPS, STYLE_AUG_SHIFT, CONVERTER_BEATS, CONVERTER_REAL, AUGMENT_OPENS, dataVeto, itemScore, realClearlyBetter, rolePair, enemyAnswers, shieldCount, enemyStats, hasFightStats, ALLY_ATTACK_SPEED, allyAttackShift, roundPoints, ownedItemPoints, AUGMENT_ROUND, AUGMENT_ITEM_CHAMP } from "@/lib/engine/build-engine";
import { CPP_DIR, SERVED_ENGINE, engineOutputs } from "../../scripts/build-engine.mjs";
import augmentItemPoints from "@/data/augment-item-points.json";
import buySlot from "@/data/item-buy-slot.json";

const icon = (id: number) => `/icons/items/${220000 + id}.png`;
const item = (id: number, extra: object = {}) => ({ name: `#${id}`, icon: icon(id), ...extra });

const kinds: Kinds = {
  champions: { lux: 0.95, brand: 0.95, annie: 0.9, jinx: 0.05, ashe: 0.1, garen: 0.1 },
  items: {
    3031: ["ad", "crit"], 3046: ["as", "crit"], 3087: ["ad", "as", "crit"], 3094: ["as", "crit"], 3036: ["ad", "armorpen"],
    3302: ["armor", "mr", "as"], 6333: ["ad", "armor"], 3065: ["mr"], 3075: ["armor"], 3003: ["ap"],
  },
  boots: [3006],
  recipes: Object.fromEntries([3006, 3031, 3046, 3087, 3094, 3036, 3302, 6333, 3065, 3075, 3003, 3153, 3091, 3124].map((id) => [String(id), [`#${id}`, id === 3006 ? 1100 : 3000, []]])),
  limits: [[3036, 3033, 3302]],
  substitutes: [[3046, 3087]],
};
const fit: Fit = { champions: { Jinx: [0, ["Marksman"]], Ashe: [0, ["Marksman"]], Lux: [0, ["Burst"]], Brand: [0, ["Burst"]], Annie: [0, ["Burst"]] } };
const champ: OverlayChamp = {
  id: "Ashe",
  items: [item(3006), item(3031), item(3046)],
  laterSlots: [
    { slot: 4, items: [item(3036)] },
    { slot: 5, items: [item(3094)] },
    { slot: 6, items: [item(6333)] },
  ],
  situational: [
    item(3065, { when: "Vs magic damage" }),
    item(3302, { when: "Vs auto attacks" }),
    item(3087, { when: "Fits your augment", augments: [9001] }),
    item(3003, { when: "Vs healing" }),
  ],
  destiny: item(3036),
  // every item with a real row on Ashe counts as on her list (dataCounters picks only listed items)
  itemScores: Object.fromEntries(Object.keys((realLeadData as unknown as { champions: Record<string, Record<string, unknown>>; keys: Record<string, string> }).champions[(realLeadData as unknown as { keys: Record<string, string> }).keys.ashe]).map((i) => [i, 50])),
};
const picks: Picks = {
  augments: Object.fromEntries(Array.from({ length: 12 }, (_, n) => [String(100 + n), [`Aug ${n}`, "gold"]])),
  champions: { Ashe: Array.from({ length: 12 }, (_, n) => [100 + n, 1 - n * 0.05] as [number, number]) },
  pairs: { Ashe: [[100, 111, 20]] },
  styles: { 2018: ["ap"] },
  builds: { Ashe: [["crit", 0.8, [3006], [3031, 3046, 3094], [3036]], ["onhit", 0.2, [3006], [3153, 3091, 3124], [3046]]] },
};
const game = (enemies: string[], extra: object = {}) => ({ champ: "Ashe", items: [], enemies: enemies.map((c) => ({ champ: c, items: [] })), ...extra });
const ids = (list: { icon: string | null }[]) => list.map((x) => itemId(x.icon));

describe("build engine", () => {
  it("ships the same code to both apps", () => {
    for (const [f, js] of engineOutputs() as Map<string, string>) expect(readFileSync(f, "utf8"), `${f} is stale: run node scripts/build-engine.mjs`).toBe(js);
  });

  it("asks for the served wasm by its own hash, so a republish at the same version isn't paired with a cached one", () => {
    const hash = createHash("sha256").update(readFileSync(`${CPP_DIR}/deeparam_engine.wasm`)).digest("hex").slice(0, 12);
    expect(readFileSync(SERVED_ENGINE, "utf8")).toContain(`var hash = "${hash}";`);
  });

  it("keeps assumption rules off (Nico 2026-11-23: apply defaults, then test)", () => {
    for (const r of ["upgradeNext", "augmentReplan", "countTriggers", "stackingFirst", "attackSpeedNudge", "selfHealWeight", "wikiModifiers"])
      expect(RULES[r].on, r).toBe(false);
    for (const [name, r] of Object.entries(RULES)) if (r.on && r.source === "assumption") expect(r.why, name).toMatch(/Nico (decides|approved)/);
    // only the triggers that passed a test
    // (Lux W and Annie E shield a lot by the simulator's measure: "Vs shields" is shieldReaver's, a rule Nico approved)
    expect(Object.keys(triggers(kinds, fit, game(["Lux", "Brand", "Annie"]).enemies))).toEqual(["Vs magic damage", "Vs auto attacks", "Vs heavy crowd control", "Vs shields", "Vs high health"]);
  });

  it("counts who will fight with auto attacks by their champion's usual builds and what they hold (attackerCount)", () => {
    const n = (...l: [string, number[]][]) => attackerCount(l.map(([champ, items]) => ({ champ, items })), kinds);
    // before any legendary: champions whose players mostly build attack speed or crit, Marksman class or not
    expect(n(["Jinx", []], ["Ashe", []])).toBe(2);
    expect(n(["Yasuo", []], ["MasterYi", []])).toBe(2);
    expect(n(["Lux", []], ["Leona", []], ["Zoe", []], ["Sion", []])).toBe(0);
    // Nico 2026-12-11 (no class generalizations): a crit-built fighter counts, a marksman without attack items doesn't
    expect(n(["Garen", [3031, 3046]])).toBe(1);
    expect(n(["KogMaw", [3003, 3075]])).toBe(0);
    // one early item doesn't change a champion's usual build
    expect(n(["Jinx", [3003]], ["Jinx", []])).toBe(2);
    expect(attackerCount([], kinds)).toBe(0);
    expect(triggers(kinds, fit, [{ champ: "Garen", items: [3031, 3046] }, { champ: "Yasuo", items: [3046] }, { champ: "Lux", items: [] }])["Vs auto attacks"]).toBe("2 enemies fight with auto attacks.");
  });

  it("has every live champion's usual share of auto attackers", async () => {
    const { attackers, champions } = (await import("@/data/breakpoints.json")).default;
    expect(Object.keys(champions).filter((c) => !(c in attackers.habit))).toEqual([]);
  });

  it("counts shielders by measured shielding, not Riot's Enchanter class (shieldCount, Nico 2026-12-11)", () => {
    const ench = (c: string) => (["Soraka", "Nami", "Lulu", "Janna", "NewChamp"].includes(c) ? ["Enchanter"] : []);
    const none = () => false;
    const one = (c: string) => shieldCount([{ champ: c, items: [] }], ench, none);
    // Soraka and Nami heal, they don't shield; K'Sante, Riven and Sett shield a lot without the class
    expect([one("Soraka"), one("Nami")]).toEqual([0, 0]);
    expect([one("KSante"), one("Riven"), one("Sett"), one("Janna")]).toEqual([1, 1, 1, 1]);
    // a kit shield the simulator doesn't produce yet (Lulu E) and an unmeasured champion fall back to the class
    expect([one("Lulu"), one("NewChamp"), one("Shen")]).toEqual([1, 1, 0]);
    // a shield item counts whoever owns it
    expect(shieldCount([{ champ: "Soraka", items: [1] }], ench, (e) => e.items.length > 0)).toBe(1);
  });

  it("3+ enemies who crowd-control a lot make a tenacity or cleanse item a swap (ccCounters)", () => {
    // the counter rule itself, on a test champion: the clear-lead bar is tested on its own (clearLeadBar)
    RULES.clearLeadBar.on = false;
    try { ccCountersCase(); } finally { RULES.clearLeadBar.on = true; }
  });
  const ccCountersCase = () => {
    const f: Fit = { champions: { ...fit.champions, Leona: [0, ["Vanguard"]], Nautilus: [0, ["Vanguard"]], Blitzcrank: [0, ["Catcher"]] } };
    const c = { ...champ, situational: [...champ.situational!, item(3140, { when: "Vs healing" })] };
    const cc = plan({ champ: c, kinds, picks, fit: f, game: game(["Leona", "Nautilus", "Blitzcrank"]), taken: [] });
    expect(cc.swaps.map((s) => [itemId(s.item.icon), s.kind])).toEqual([[3140, "kit"]]);
    expect(cc.rules).toContain("ccCounters");
    // two catchers aren't heavy crowd control
    expect(plan({ champ: c, kinds, picks, fit: f, game: game(["Leona", "Nautilus", "Jinx"]), taken: [] }).swaps).toEqual([]);
    // who counts is measured CC (cc-profile.json), not Riot's class (Nico 2026-12-11): three Vanguards whose real CC per
    // minute is low don't light it, three high-CC mages and a catcher do; a champion without archive games counts by class
    const f2: Fit = { champions: { ...f.champions, Malphite: [0, ["Vanguard"]], Sejuani: [0, ["Vanguard"]], Ornn: [0, ["Vanguard"]], NewChamp: [0, ["Catcher"]] } };
    const swaps = (e: string[]) => plan({ champ: c, kinds, picks, fit: f2, game: game(e), taken: [] }).swaps.map((s) => itemId(s.item.icon));
    expect(swaps(["Malphite", "Sejuani", "Ornn"])).not.toContain(3140);
    expect(swaps(["Lux", "Morgana", "Nautilus"])).toContain(3140);
    expect(swaps(["NewChamp", "Leona", "Nautilus"])).toContain(3140);
  };

  it("2+ enemies whose kit heals a lot make the anti-heal item a swap unless an ally applies it often (kitHealers)", () => {
    // the counter rule itself, on a test champion: the real-data veto and the clear-lead bar are tested on their own
    RULES.dataVeto.on = false;
    RULES.clearLeadBar.on = false;
    try {
      const k2 = { ...kinds, recipes: { ...kinds.recipes, "3165": ["Morellonomicon", 2850, []] } } as Kinds;
      const c = { ...champ, situational: [item(3165, { when: "Vs healing" })] };
      // (the fixture borrows Ashe's name, whose real enemyAnswers would add Wit's End vs magic and whose real MR pick
      // would answer the magic-heavy team (dataCounters): off here)
      RULES.enemyAnswers.on = false;
      RULES.dataCounters.on = false;
      const swaps = (allies: { champ: string; items: number[]; antiHealSoon?: number }[] = []) =>
        plan({ champ: c, kinds: k2, picks, fit, game: game(["Sylas", "Illaoi", "Ziggs"], { allies }), taken: [] });
      // Nico 2026-12-06: Sylas W and Illaoi heal a lot with no healing augment or item
      const p = swaps();
      expect(p.swaps.map((s) => [itemId(s.item.icon), s.kind])).toEqual([[3165, "kit"]]);
      expect(p.rules).toContain("kitHealers");
      expect(healerCount(game(["Sylas", "Illaoi", "Ziggs"]).enemies)).toBe(2);
      // healAugments: Ahri heals 429 a minute (cut 708); with Vampirism (x2.19) she heals a lot, with Still Here (x1.48)
      // alone not yet
      expect(healerCount([{ champ: "Ahri", items: [], augments: [1346] }])).toBe(1);
      expect(healerCount([{ champ: "Ahri", items: [], augments: [3131] }])).toBe(0);
      expect(healerCount([{ champ: "Ahri", items: [], augments: [3131, 1346] }])).toBe(1);
      expect(healerCount([{ champ: "Ahri", items: [] }])).toBe(0);
      // an ally's Thornmail wounds only attackers, so it doesn't cover the team; Mortal Reminder does
      expect(swaps([{ champ: "Rammus", items: [3075] }]).swaps.map((s) => itemId(s.item.icon))).toEqual([3165]);
      expect(swaps([{ champ: "Jinx", items: [3033] }]).swaps).toEqual([]);
      // duoCover: a regular teammate who usually brings anti-heal on their champion counts before they buy it
      expect(swaps([{ champ: "Lillia", items: [], antiHealSoon: 0.75 }]).swaps).toEqual([]);
      expect(swaps([{ champ: "Lillia", items: [], antiHealSoon: 0.3 }]).swaps.map((s) => itemId(s.item.icon))).toEqual([3165]);
      // one healer isn't enough
      expect(plan({ champ: c, kinds: k2, picks, fit, game: game(["Sylas", "Ziggs", "Lux"]), taken: [] }).swaps).toEqual([]);
    } finally { RULES.dataVeto.on = true; RULES.enemyAnswers.on = true; RULES.clearLeadBar.on = true; RULES.dataCounters.on = true; }
  });

  it("a resist-multiplying augment puts the swap of that resist first (resistAugmentSwaps)", () => {
    const f: Fit = { champions: { ...fit.champions, Leona: [0, ["Vanguard"]], Nautilus: [0, ["Vanguard"]], Blitzcrank: [0, ["Catcher"]] } };
    const k2 = { ...kinds, items: { ...kinds.items, "3140": ["mr"], "3302": ["armor"] } };
    const c = { ...champ, situational: [item(3140, { when: "Vs heavy crowd control" }), item(3302, { when: "Vs auto attacks" })] };
    const swaps = (taken: number[]) => plan({ champ: c, kinds: k2, picks, fit: f, game: game(["Leona", "Nautilus", "Blitzcrank", "Jinx", "Ashe"]), taken }).swaps.map((s) => itemId(s.item.icon));
    // the ordering itself: the clear-lead bar would hold the kit answer Quicksilver Sash back (tested on its own,
    // clearLeadBar), and Ashe's real armor pick would replace the fixture's (dataCounters)
    RULES.clearLeadBar.on = false;
    RULES.dataCounters.on = false;
    try {
      expect(swaps([])).toEqual([3140, 3302]);
      expect(swaps([3265])).toEqual([3302, 3140]); // Fortified: armor first
    } finally { RULES.clearLeadBar.on = true; RULES.dataCounters.on = true; }
  });

  it("on death, buys the Stat Bonus and elixirs the simulator values most over the time left, per champion (fullBuildShop)", () => {
    const k2 = { ...kinds, recipes: { ...kinds.recipes, "2138": ["Elixir of Iron", 500, []], "2139": ["Elixir of Sorcery", 500, []], "2140": ["Elixir of Wrath", 500, []] } } as Kinds;
    const full = [3006, 3031, 3046, 3036, 3094, 6333];
    const shop = (gold: number, level: number, items = full, elixirs: number[] = [], who = "Ashe") => plan({ champ, kinds: k2, picks, fit, game: { champ: who, items, gold, level, dead: true, elixirs }, taken: [] }).tips.filter((t) => t.kind === "anvil" || t.kind === "elixir").map((t) => t.item);
    // Ashe at 12 with her build done (about 8 minutes left): the Stat Bonus is the plan; an elixir's 3 minutes are
    // charged the Stat Bonuses its gold pushes back (Nico 2026-12-06), so Wrath only comes with gold to spare
    expect(shop(800, 12)).toEqual([220000]);
    expect(shop(1250, 12)).toEqual([220000, 2140]);
    expect(shop(1000, 12)).toEqual([220000]);
    // at 18 (under 2 minutes left) Wrath beats the anvil, and with 1,000 gold two elixirs beat both; one already running
    // isn't offered again
    expect(shop(1000, 18)).toEqual([2138, 2140]);
    expect(shop(800, 18)).toEqual([2140]);
    expect(shop(800, 18, full, [2140])).toEqual([220000]);
    expect(shop(800, 8)).toEqual([]); // both need level 9
    expect(shop(400, 12)).toEqual([]);
    // build not done: no elixir either (Nico's card 2026-12-24, "Only after full build"); Ashe at 12 had Elixir of Iron
    // here while each buy was charged what its gold would add later
    expect(shop(800, 12, full.slice(0, 4))).toEqual([]);
    // never a Stat Bonus before the build is done (Nico 2026-12-24: "App keeps recommending anvils instead of items"), also
    // where the simulator puts the next item at zero (Akali at 15)
    for (const who of ["Ashe", "Akali", "Ekko", "Qiyana"]) for (const lv of [9, 12, 15, 18]) for (const gold of [800, 1300, 2000])
      expect(shop(gold, lv, full.slice(0, 3), [], who), `${who} ${lv} ${gold}`).not.toContain(220000);
    expect(shop(800, 15, full.slice(0, 3), [], "Akali")).toEqual([]);
    const mid = plan({ champ, kinds: k2, picks, fit, game: { champ: "Ashe", items: full.slice(0, 4), gold: 800, level: 12, dead: true }, taken: [] }).tips;
    expect(mid.some((t) => t.kind === "elixir" || t.kind === "anvil")).toBe(false);
    // Ahri at 12: her next item is worth more than any of them, so she saves
    expect(shop(1250, 12, full.slice(0, 4), [], "Ahri")).toEqual([]);
    // Soraka at 18 with her build done: the Stat Bonus, then Sorcery (her only elixir the simulator moves by 3% or more)
    expect(shop(1500, 18, full, [], "Soraka")).toEqual([220000, 2139]);
    expect(minutesLeft(9)).toBeGreaterThan(minutesLeft(15));
    expect(consumablePick([1, 1, 1, 1], 10, 1250)).toEqual([220000, 2138]);
    expect(consumablePick([1, 1, 1, 0.5], 2, 1250)).toEqual([2138, 2139]);
    expect(consumablePick([1, 1, 1, 1], 10, 1250, [], 0.01)).toEqual([220000]); // elixirs 3 < 5 their gold is worth; the anvil 10 > 7.5
  });

  it("lists situational items best DeepScore first (Nico 2026-11-24)", () => {
    const c = { ...champ, situational: [item(3065, { when: "Vs magic damage", deepScore: 40 }), item(3003, { when: "Vs healing", deepScore: 70 }), item(3302, { when: "Vs auto attacks" })] };
    expect(ids(situational(c, kinds, fit, [], [], new Set()))).toEqual([3003, 3065, 3302]);
  });

  it("knows item limits and substitutes", () => {
    const r = itemRules(kinds);
    expect(r.clash(3036, 223302)).toBe(true);
    expect(r.clash(3036, 3036)).toBe(false);
    expect(r.substitute(3087, 223046)).toBe(true);
  });

  it("lays out the full path: core, then one pick per later slot", () => {
    const p = plan({ champ, kinds, picks, fit, game: game([]), taken: [] });
    expect(ids(p.path)).toEqual([3006, 3031, 3046, 3036, 3094, 6333]);
    expect(p.coreLen).toBe(3);
    expect(ids(p.next)).toEqual([3006, 3031]);
    expect(p.swaps).toEqual([]);
  });

  it("swaps the champion's rare answer for the card item it was measured against vs that enemy team (enemyAnswers)", () => {
    // enemy-answers.json: Ashe [3091 Wit's End, "Vs magic damage", 4628 Horizon Focus] (circumstances.py + cond_sim.py)
    expect(enemyAnswers("Ashe").some(([i, w, c]) => i === 3091 && w === "Vs magic damage" && c === 4628)).toBe(true);
    const c = { ...champ, laterSlots: [{ slot: 4, items: [item(3036)] }, { slot: 5, items: [item(4628)] }, { slot: 6, items: [item(6333)] }] };
    const k2 = { ...kinds, recipes: { ...kinds.recipes, "4628": ["Horizon Focus", 2750, []] } } as Kinds;
    const p = plan({ champ: c, kinds: k2, picks, fit, game: game(["Lux", "Brand", "Annie"]), taken: [] });
    expect(p.swaps.map((s) => [itemId(s.item.icon), s.kind, itemId(s.replaces?.icon)])).toContainEqual([3091, "kit", 4628]);
    expect(p.rules).toContain("enemyAnswers");
    // not without the enemy team it answers
    expect(plan({ champ: c, kinds: k2, picks, fit, game: game(["Garen", "Darius"]), taken: [] }).swaps.map((s) => itemId(s.item.icon))).not.toContain(3091);
  });

  it("plans around the build's own damage type, not the champion's damage share (buildMagic)", () => {
    // the fixture's AD crit path on a champion whose share says magic (AP Miss Fortune, crit Sylas): the path decides
    const k2 = { ...kinds, champions: { ...kinds.champions, ashe: 0.9 } } as Kinds;
    const p = plan({ champ, kinds: k2, picks, fit, game: game(["Garen", "Darius"]), taken: [] });
    expect(p.rules).toContain("buildMagic");
    // the share agrees with the path: nothing to say
    expect(plan({ champ, kinds, picks, fit, game: game(["Garen", "Darius"]), taken: [] }).rules).not.toContain("buildMagic");
    // off: the champion's share as before
    RULES.buildMagic.on = false;
    try { expect(plan({ champ, kinds: k2, picks, fit, game: game(["Garen", "Darius"]), taken: [] }).rules).not.toContain("buildMagic"); } finally { RULES.buildMagic.on = true; }
  });

  it("counts enemy fight stats: Jak'Sho's combat resists and the enemy's augments (enemyFightStats)", () => {
    const plain = enemyStats([{ champ: "Garen", items: [3065], level: 18 }])!;
    const jak = enemyStats([{ champ: "Garen", items: [6665], level: 18 }])!;
    const forted = enemyStats([{ champ: "Garen", items: [3065], level: 18, augments: [3265] }])!;
    // Jak'Sho raises bonus armor and MR for the share of a fight it is up; an item is compared with what an
    // average enemy holds for the same gold, so a different item moves the usual team only by its price
    expect(jak.got[1]).toBeGreaterThan(enemyStats([{ champ: "Garen", items: [], level: 18 }])!.got[1]);
    expect(jak.usual[1]).toBeCloseTo(plain.usual[1], -1);
    // Force of Nature: +70 magic resist once its 8 stacks are up, for the rest of an average fight
    const fon = enemyStats([{ champ: "Garen", items: [4401], level: 18 }])!, bare = enemyStats([{ champ: "Garen", items: [], level: 18 }])!;
    expect(fon.got[2]).toBeGreaterThan(bare.got[2] + 55 + 30);
    // Fortified: +20 armor and 25% bonus armor; MR unchanged
    expect(forted.got[1]).toBeGreaterThan(plain.got[1] + 20);
    expect(forted.got[2]).toBeCloseTo(plain.got[2], 6);
    expect(hasFightStats([{ champ: "Garen", items: [], level: 18, augments: [3265] }])).toBe(true);
    expect(hasFightStats([{ champ: "Garen", items: [3065], level: 18 }])).toBe(false);
    RULES.enemyFightStats.on = false;
    try {
      expect(enemyStats([{ champ: "Garen", items: [3065], level: 18, augments: [3265] }])!.got).toEqual(plain.got);
      expect(hasFightStats([{ champ: "Garen", items: [6665], level: 18, augments: [3265] }])).toBe(false);
    } finally { RULES.enemyFightStats.on = true; }
  });

  it("swaps in a proven counter for the last open slot vs a magic-heavy team", () => {
    // (the fixture borrows Ashe's name, whose real enemyAnswers would add Wit's End: off here, tested below)
    RULES.enemyAnswers.on = false;
    let p: ReturnType<typeof plan>;
    try { p = plan({ champ, kinds, picks, fit, game: game(["Lux", "Brand", "Annie"]), taken: [] }); } finally { RULES.enemyAnswers.on = true; }
    expect(p.swaps.map((s) => [itemId(s.item.icon), s.kind, itemId(s.replaces?.icon)])).toEqual([[3065, "proven", 6333]]);
    // swapsInPath: it goes into the path itself, as the 3rd legendary (its buyers' median slot), the rest moving back
    expect(ids(p.path)).toEqual([3006, 3031, 3046, 3065, 3036, 3094]);
    expect(p.rules).toContain("swapsInPath");
    expect(p.why[3]).toMatch(/Instead of/);
    // already holding the first two legendaries: it's the next buy
    const later = plan({ champ, kinds, picks, fit, game: { ...game(["Lux", "Brand", "Annie"]), items: [3031, 3046, 3036] }, taken: [] });
    expect(ids(later.next)[0]).toBe(3065);
  });

  it("after a full build, a proven counter still takes an owned item's place, sold once gold covers it (fullBuildSwap)", () => {
    RULES.enemyAnswers.on = false;
    const full = [3006, 3031, 3046, 6333, 3036, 3094];
    // Mercurial Scimitar (AD + MR) is buyable: Ashe's real games score it above Spirit Visage (4.6 +- 0.31 vs 4.4 +- 0.37,
    // item-real-lead.json), so it is her MR answer (dataCounters: the best real score of her build's damage type, no
    // clear lead needed) and takes a damage item's place
    const k2 = { ...kinds, items: { ...kinds.items, 3139: ["ad", "mr"] }, recipes: { ...kinds.recipes, 3139: ["#3139", 3000, []] } } as Kinds;
    const at = (gold: number, foes: string[], kk: Kinds = k2) => plan({ champ, kinds: kk, picks, fit, game: { ...game(foes), items: full, gold, dead: true, level: 18 }, taken: [] });
    const ashe = (realLeadData as unknown as { keys: Record<string, string>; champions: Record<string, Record<string, [number, number]>> });
    const row = ashe.champions[ashe.keys.ashe];
    const saved = row["3139"];
    let poor: ReturnType<typeof plan>, rich: ReturnType<typeof plan>, quiet: ReturnType<typeof plan>, neutral: ReturnType<typeof plan>, close: ReturnType<typeof plan>;
    try {
      close = at(0, ["Lux", "Brand", "Annie"]);
      // a clear lead: Scimitar 6.6 +- 0.1 (made up) vs Spirit Visage 4.4 +- 0.37
      row["3139"] = [6.6, 0.1];
      poor = at(0, ["Lux", "Brand", "Annie"]); rich = at(3000, ["Lux", "Brand", "Annie"]); quiet = at(3000, ["Garen", "Darius", "Jax"]);
      neutral = at(3000, ["Lux", "Brand", "Annie"], kinds);
    } finally { RULES.enemyAnswers.on = true; row["3139"] = saved; }
    expect(ids(close.next)).toEqual([3139]);
    expect(close.rules).toContain("fullBuildSwap");
    // the best-scoring MR answer of the build's own damage type takes the place of the item her real games score lowest
    // (never Lord Dominik's Regards, her only penetration item) and is Next, not the card's Spirit Visage (neither type: an AD crit build keeps its damage); the path never changes with gold
    expect(ids(poor.next)).toEqual([3139]);
    const weakest = full.filter((i) => i !== 3006 && i !== 3036).reduce((a, b) => ((row[String(b)]?.[0] ?? Infinity) < (row[String(a)]?.[0] ?? Infinity) ? b : a));
    expect([...ids(poor.path)].sort()).toEqual([...full.filter((i) => i !== weakest), 3139].sort());
    expect(ids(rich.path)).toEqual(ids(poor.path));
    expect(poor.rules).toContain("fullBuildSwap");
    expect(poor.why[ids(poor.path).indexOf(3139)]).toMatch(/ Sell .+ for it\.$/);
    // no parts while short: selling first would drop a finished item for a part
    expect(poor.tips.filter((t) => t.kind === "sell" || t.kind === "buy")).toEqual([]);
    expect(rich.tips.filter((t) => t.kind === "sell").map((t) => t.item)).toEqual([weakest]);
    expect(rich.tips.filter((t) => t.kind === "buy").map((t) => t.item)).toEqual([3139]);
    // no MR item of the build's type to buy: Spirit Visage alone doesn't replace a damage item
    expect(neutral.rules).not.toContain("fullBuildSwap");
    expect(neutral.next).toEqual([]);
    // nothing lit: the build stays as it is
    expect(quiet.rules).not.toContain("fullBuildSwap");
    expect(quiet.next).toEqual([]);
  });

  it("with one item to go, names the counter that would replace it right away (counterLast)", () => {
    // Death's Dance is the last of the six and Mercurial Scimitar would take its place the moment it's bought (above)
    const five = [3006, 3031, 3046, 3036, 3094];
    const k2 = { ...kinds, items: { ...kinds.items, 3139: ["ad", "mr"] }, recipes: { ...kinds.recipes, 6333: ["#6333", 2800, []], 3139: ["#3139", 3200, []] } } as Kinds;
    const lead = realLeadData as unknown as { keys: Record<string, string>; champions: Record<string, Record<string, [number, number]>> };
    const row = lead.champions[lead.keys.ashe];
    const saved = row["3139"];
    const at = (items: number[], gold: number, foes = ["Lux", "Brand", "Annie"], dead = true) => plan({ champ, kinds: k2, picks, fit, game: { ...game(foes), items, gold, dead, level: 15 }, taken: [] });
    RULES.enemyAnswers.on = false;
    row["3139"] = [6.6, 0.1];
    try {
      const p = at(five, 0);
      expect(ids(p.next)).toEqual([3139]);
      expect(p.rules).toContain("counterLast");
      expect(ids(p.path)).not.toContain(6333);
      expect(p.why[ids(p.path).indexOf(3139)]).toMatch(/ It takes .+'s place\.$/);
      expect(p.tips.filter((t) => t.kind === "sell")).toEqual([]);
      expect(at(five, 3200).tips.filter((t) => t.kind === "buy").map((t) => t.item)).toEqual([3139]);
      // in the shop with gold for Death's Dance but not for the counter: a finished item now
      expect(ids(at(five, 2800).next)).toEqual([6333]);
      // out of the shop that gold buys nothing yet
      expect(ids(at(five, 2800, undefined, false).next)).toEqual([3139]);
      // two items to go, or nothing to counter: as planned
      expect(at(five.slice(0, 4), 0).rules).not.toContain("counterLast");
      expect(ids(at(five, 0, ["Garen", "Darius", "Jax"]).next)).toEqual([6333]);
      RULES.counterLast.on = false;
      expect(ids(at(five, 0).next)).toEqual([6333]);
    } finally { RULES.counterLast.on = true; RULES.enemyAnswers.on = true; row["3139"] = saved; }
  });

  it("a Tear bought first keeps its slot, and no elixir comes before the build is done (tearEarly, fullBuildShop)", async () => {
    const k2 = (await kindsJSON()) as Kinds;
    const ahri: OverlayChamp = { id: "Ahri", items: [item(6655), item(3003), item(3089)], laterSlots: [] };
    // four slots taken, none of them parts: the Tear takes the fifth, so one part still fits, never two
    const p = plan({ champ: ahri, kinds: k2, picks, fit, game: { champ: "Ahri", items: [1056, 1036, 1028, 1004], enemies: [], gold: 1550, level: 15, dead: true }, taken: [] });
    const buys = p.tips.filter((t) => t.kind === "buy");
    expect(buys[0]?.item).toBe(3070);
    expect(p.tips.some((t) => t.kind === "elixir" || t.kind === "anvil")).toBe(false);
    const parts = buys.reduce((n, t) => n + 1 + ((t as { also?: unknown }).also ? 1 : 0) + (/ and /.test(t.text) ? 1 : 0), 0);
    expect(4 + parts).toBeLessThanOrEqual(6);
  });

  it("parts worth 1,600+ gold keep Next on their item even over boots (heldPartSticky, HELD_OVER_BOOTS)", async () => {
    // Nico's Shaco game 2026-12-24: Haunting Guise and Fated Ashes (2,600 of Liandry's 3,000 gold) and Next said Sorcerer's Shoes
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds;
    const shaco = champs.find((c) => c.id === "Shaco")!;
    const enemies = ["Yorick", "Aurora", "Jinx", "Nami", "Blitzcrank"].map((e) => ({ champ: e, items: [], level: 10 }));
    const at = (items: number[]) => plan({ champ: shaco, kinds: k2, picks, fit, game: { champ: "Shaco", items, enemies, gold: 900, level: 10, t: 540, dead: true }, taken: [] });
    const bootsFirst = at([4005, 2503, 1001]);
    expect(k2.boots).toContain(ownedId(itemId(bootsFirst.next[0].icon)));
    const held = at([4005, 2503, 3147, 2508, 1001]);
    expect(ownedId(itemId(held.next[0].icon))).toBe(6653);
    expect(held.rules).toContain("heldPartSticky");
    // Imperial Mandate, off the path, takes the place of another later pick, not of the item those parts build
    // (ownedOffPath; the feed's order of the two late picks doesn't matter)
    const full = shaco.full!;
    for (const order of [full, [...full].reverse()]) {
      const p = plan({ champ: { ...shaco, full: order }, kinds: k2, picks, fit, game: { champ: "Shaco", items: [4005, 2503, 3147, 2508, 1001], enemies, gold: 900, level: 10, t: 540, dead: true }, taken: [] });
      expect(p.path.map((x) => ownedId(itemId(x.icon)))).toEqual(expect.arrayContaining([4005, 6653]));
      expect(p.path).toHaveLength(6);
    }
    // a small part (Amplifying Tome, 400) leaves the boots first
    const small = at([4005, 2503, 1052, 1001]);
    expect(k2.boots).toContain(ownedId(itemId(small.next[0].icon)));
  }, 60_000);

  it("a rarely built item an augment's holders win with is an option, not a path change (holderOptions: Ashe Archmage Rod of Ages)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const at = () => plan({ champ: champs.find((c) => c.id === "Ashe")!, kinds: k2, picks: p0, fit: null,
      game: { champ: "Ashe", items: [], level: 9, t: 600 }, taken: [2087] });
    const p = at();
    expect(p.pointers.map((x) => itemId(x.item.icon) % 10000)).toContain(6657);
    expect(p.path.map((x) => itemId(x.icon) % 10000)).not.toContain(6657);
    expect(p.rules).toContain("holderOptions");
    RULES.holderOptions.on = false;
    try { expect(at().pointers.map((x) => itemId(x.item.icon) % 10000)).not.toContain(6657); } finally { RULES.holderOptions.on = true; }
  }, 60_000);

  it("an augment's item swap must fit the build's damage type (augmentSwapType: Ashe Archmage + Dual Wield)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const at = (taken: number[]) => plan({ champ: champs.find((c) => c.id === "Ashe")!, kinds: k2, picks: p0, fit: null,
      game: { champ: "Ashe", items: [], level: 9, t: 600 }, taken });
    const ids = (p: ReturnType<typeof at>) => p.path.map((x) => itemId(x.icon) % 10000);
    const both = at([2087, 1225]);
    expect(ids(both)).not.toContain(6672);
    expect(ids(both)).not.toContain(3153);
    expect(both.rules).toContain("augmentSwapType");
    // Dual Wield alone on the AD build still offers Kraken Slayer (in the path or as a swap, as the card has room)
    const alone = at([1225]);
    expect([...ids(alone), ...alone.swaps.map((x) => itemId(x.item.icon) % 10000)]).toContain(6672);
    expect(alone.rules).not.toContain("augmentSwapType");
    // ADAPt converts AD into AP under either of its ids (Codex review 2026-12-25: 205 was not recognized)
    for (const adapt of [1205, 205]) expect(at([2087, 1225, adapt]).rules).not.toContain("augmentSwapType");
    RULES.augmentSwapType.on = false;
    try { expect(ids(at([2087, 1225]))).toContain(6672); } finally { RULES.augmentSwapType.on = true; }
  }, 60_000);

  it("a skipped Legendary that would land 4th or later is scored again against that slot's options (skippedRescore)", async () => {
    // Nico 2026-12-24, Zeri: Weapon of Destiny bound Blade of the Ruined King and Yun Tal moved to last
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds;
    const zeri = champs.find((c) => c.id === "Zeri")!;
    const at = (items: number[]) => plan({ champ: zeri, kinds: k2, picks, fit, game: { champ: "Zeri", items, enemies: [], gold: 500, level: 11, t: 600, dead: true }, taken: [] });
    const path = (p: ReturnType<typeof at>) => p.path.map((it) => ownedId(itemId(it.icon)));
    expect(path(at([]))).toContain(3032);
    const p = at([3153, 3008]);
    expect(path(p)).not.toContain(3032);
    expect(p.rules).toContain("skippedRescore");
    RULES.skippedRescore.on = false;
    try { expect(path(at([3153, 3008]))).toContain(3032); } finally { RULES.skippedRescore.on = true; }
  }, 60_000);

  it("an item that grows while you hold it is planned no more after two finished Legendaries (firstBuys, GROW_BY)", async () => {
    // Nico's Syndra game 2026-12-28: Rod of Ages planned as her 5th item at 17 minutes
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds;
    const path = (champ: string, items: number[]) => plan({ champ: champs.find((c) => c.id === champ)!, kinds: k2, picks, fit,
      game: { champ, items, enemies: [], gold: 500, level: 14, t: 900, dead: true }, taken: [] }).path.map((it) => ownedId(itemId(it.icon)));
    for (const [champ, items] of [["Syndra", [6655, 3020, 4646, 4645]], ["Orianna", [6655, 3020, 4645]], ["Hwei", [6655, 3020, 4645]]] as [string, number[]][]) {
      const p = path(champ, items);
      expect(p.filter((i) => [3084, 3032, 6657, 6697].includes(i)), champ).toEqual([]);
      expect(p, champ).toHaveLength(6);
    }
    // one you hold stays, and the rule is what took it out
    expect(path("Syndra", [6657, 3020, 4646, 4645])).toContain(6657);
    RULES.firstBuys.on = false;
    try { expect(path("Syndra", [6655, 3020, 4646, 4645])).toContain(6657); } finally { RULES.firstBuys.on = true; }
  }, 60_000);

  it("a late growing item stays when a held augment calls for it, and its replacement reaches the path (firstBuys)", async () => {
    // review of PR 1588: the later picks dropped an item an augment pulls for, and a later slot's replacement was undone
    // when the path was read from the slots again
    const k2 = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const run = (c: OverlayChamp, items: number[], taken: number[]) => plan({ champ: c, kinds: k2, picks: p0, fit: null,
      game: { champ: c.id, items, enemies: [], gold: 500, level: 14, t: 900, dead: true }, taken });
    const at = (p: ReturnType<typeof run>) => p.path.map((it) => ownedId(itemId(it.icon)));
    // Syndra's real data: Mind to Matter (1056) calls for Rod of Ages
    const syndra = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions.find((c) => c.id === "Syndra")!;
    expect(at(run(syndra, [6655, 3020, 4646], [1030, 1311]))).not.toContain(6657);
    expect(at(run(syndra, [6655, 3020, 4646], [1030, 1056, 1311]))).toContain(6657);
    const mage: OverlayChamp = { id: "Syndra", items: [item(3020), item(6655), item(4645), item(4646)],
      laterSlots: [{ slot: 5, items: [item(6657), item(3089), item(4628)] }, { slot: 6, items: [item(3089)] }] };
    const m = at(run(mage, [3020, 6655, 4645, 4646], []));
    expect(m).not.toContain(6657);
    expect(m).toHaveLength(6);
  }, 60_000);

  it("Next names the item you hold the most parts of (heldPartMost: Ashe's B.F. Sword + Cloak keep Infinity Edge)", async () => {
    // Nico's Ashe game 2026-12-24: buying Cloak of Agility (a part of Infinity Edge and Runaan's) flipped Next to Runaan's
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const at = (items: number[]) => plan({ champ: champs.find((c) => c.id === "Ashe")!, kinds: k2, picks: p0, fit: null,
      game: { champ: "Ashe", items, level: 11, gold: 212, t: 714 }, taken: [] });
    const first = (items: number[]) => itemId(at(items).next[0].icon) % 10000;
    expect(first([126697, 3032, 1038, 3008])).toBe(3031);
    const p = at([126697, 3032, 1038, 1018, 3008]);
    expect(itemId(p.next[0].icon) % 10000).toBe(3031);
    expect(p.rules).toContain("heldPartMost");
    RULES.heldPartMost.on = false;
    try { expect(first([126697, 3032, 1038, 1018, 3008])).not.toBe(3031); } finally { RULES.heldPartMost.on = true; }
  }, 60_000);

  it("held gold counts repeated parts (heldPartMost: Yasuo's two Long Swords go toward Death's Dance)", async () => {
    // Codex review 2026-12-24: two Long Swords are two parts to the shop (buyNow counts both); the de-duplicated owned
    // set counted one, so a Cloak of Agility's item led
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const first = (items: number[]) => itemId(plan({ champ: champs.find((c) => c.id === "Yasuo")!, kinds: k2, picks: p0, fit: null,
      game: { champ: "Yasuo", items, level: 11, gold: 212, t: 714 }, taken: [] }).next[0].icon) % 10000;
    // the part counting itself: from the 2026-12-28 data Rite of Ruin clearly leads Death's Dance on Yasuo's real games
    // and stays Next whatever parts he holds (clearLeadBar, tested on its own)
    RULES.clearLeadBar.on = false;
    try {
      expect(first([3006, 1036, 1018])).toBe(3430);
      expect(first([3006, 1036, 1036, 1018])).toBe(6333);
      RULES.heldPartMost.on = false;
      expect(first([3006, 1036, 1036, 1018])).toBe(3430);
    } finally { RULES.clearLeadBar.on = true; RULES.heldPartMost.on = true; }
  }, 60_000);

  it("gold in hand for the next Legendary puts it before boots that are Next (goldOverBoots)", async () => {
    // Nico 2026-12-24: "if I back with enough gold for a legendary it should be compared to boots for best gold use"
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds;
    const shaco = champs.find((c) => c.id === "Shaco")!;
    const enemies = ["Yorick", "Aurora", "Jinx", "Nami", "Blitzcrank"].map((e) => ({ champ: e, items: [], level: 10 }));
    const at = (gold: number) => plan({ champ: shaco, kinds: k2, picks, fit, game: { champ: "Shaco", items: [4005, 2503, 1001], enemies, gold, level: 10, t: 540, dead: true }, taken: [] });
    const poor = at(900);
    const boots = ownedId(itemId(poor.next[0].icon));
    expect(k2.boots).toContain(boots);
    expect(poor.rules).not.toContain("goldOverBoots");
    const rich = at(3600);
    const first = ownedId(itemId(rich.next[0].icon));
    expect(k2.boots).not.toContain(first);
    expect(k2.recipes[String(first)]?.[1] ?? 0).toBeGreaterThanOrEqual(2000);
    expect(ownedId(itemId(rich.next[1].icon))).toBe(boots);
    expect(rich.rules).toContain("goldOverBoots");
    // a few gold short of that item: boots stay first
    const short = at((k2.recipes[String(first)]?.[1] ?? 0) - 1);
    expect(ownedId(itemId(short.next[0].icon))).toBe(boots);
    RULES.goldOverBoots.on = false;
    try { expect(ownedId(itemId(at(3600).next[0].icon))).toBe(boots); } finally { RULES.goldOverBoots.on = true; }
  }, 60_000);

  it("attack speed for allies is worth what the team's attackers make of it (allyAttackers)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k2 = (await kindsJSON()) as Kinds;
    const ARDENT = 3504, STAFF = 6616;
    const [marksman, mage, tank] = [[3031, 3094], [3089, 4645], [3084, 3068]];
    const team = (n: number) => Array.from({ length: 4 }, (_, i) => ({ champ: ["Jinx", "Ashe", "Lux", "Ornn"][i], items: i < n ? marksman : i % 2 ? tank : mage, level: 14 }));
    const at = (id: string, allies: ReturnType<typeof team>, champ = champs.find((c) => c.id === id)!, taken: number[] = []) => {
      const p = plan({ champ, kinds: k2, picks, fit, game: { champ: id, items: [], enemies: [], allies, gold: 500, level: 6, t: 300, dead: true }, taken });
      return { ids: p.path.map((x) => ownedId(itemId(x.icon))), rules: p.rules, next: p.next.map((x) => ownedId(itemId(x.icon))), timing: p.timing.map((t) => ownedId(itemId(t.item.icon))) };
    };
    for (const id of ["Karma", "Lulu", "Nami", "Soraka", "Sona"]) {
      const none = at(id, team(0)).ids;
      // nobody attacks: Ardent Censer is behind Staff of Flowing Water or gone, and the path keeps six items
      expect(none, id).toContain(STAFF);
      if (none.includes(ARDENT)) expect(none.indexOf(ARDENT), id).toBeGreaterThan(none.indexOf(STAFF));
      expect(new Set(none).size, id).toBe(6);
      // one attacker is the usual team: the item's own score decides, so Staff still leads (Karma's and Lulu's most
      // played cores hold Ardent), and no item leaves the path
      const one = at(id, team(1)).ids, usual = at(id, []).ids;
      expect([...one].sort(), id).toEqual([...usual].sort());
      if (one.includes(ARDENT)) expect(one.indexOf(ARDENT), id).toBeGreaterThan(one.indexOf(STAFF));
    }
    // three attackers: ahead of the later pick it now leads
    const many = at("Soraka", team(3)).ids;
    expect(many.indexOf(ARDENT)).toBeLessThan(many.indexOf(STAFF));
    // an item a held augment timed keeps its slot: Ardent Censer as the Weapon of Destiny pick stays Next with no attackers
    const karma = champs.find((c) => c.id === "Karma")!, ardent = Object.values(karma).flat().find((x) => !!(x as { icon?: string })?.icon && ownedId(itemId((x as { icon: string }).icon)) === ARDENT) as OverlayChamp["destiny"];
    expect(ardent).toBeTruthy();
    const bound = at("Karma", team(0), { ...karma, destiny: ardent, destinyReal: undefined }, [WEAPON_OF_DESTINY]);
    expect(bound.timing).toContain(ARDENT);
    expect(bound.next[0]).toBe(ARDENT);
    expect(bound.ids[0]).toBe(ARDENT);
    // the item that takes its place never makes a same-role pair with one in the path (rolePairs)
    for (const c of champs) {
      const { ids, rules } = at(c.id, team(0));
      if (!rules.includes("allyAttackers")) continue;
      const usual = at(c.id, []).ids;
      for (const x of ids.filter((i) => !usual.includes(i))) expect(ids.filter((y) => y !== x && rolePair(c.id, x, y, k2.substitutes ?? [])), `${c.id} ${x}`).toEqual([]);
    }
    // each further attacker adds half as much as the one before
    expect(allyAttackShift(2) - allyAttackShift(1)).toBeCloseTo((allyAttackShift(1) - allyAttackShift(0)) / 2);
    expect(Math.abs(allyAttackShift(1))).toBeLessThan(1);
    // the list is what the live items say: every buyable item whose text gives allies attack speed
    const live = (await import("../../public/assets/cd/latest/plugins/rcp-be-lol-game-data/global/default/v1/items.json")).default as { id: number; description: string; priceTotal: number }[];
    const gives = live.filter((i) => i.id < 10000 && i.priceTotal >= 2000 && k2.recipes[i.id]).filter((i) => {
      const t = i.description.replace(/<[^>]+>/g, " ");
      return /\b(ally|allies)\b[^.]*\b(granting|gain)\b[^.]*attack\s*speed/i.test(t);
    }).map((i) => i.id);
    expect(gives.sort()).toEqual([...ALLY_ATTACK_SPEED].sort());
  }, 60_000);

  it("the app's feed carries Katarina's and Kayn's 3 points in Q (skillSplits)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const split = champs.filter((c) => c.skillSplit).map((c) => [c.id, c.skillSplit!.first, c.skillSplit!.points]);
    expect(split.sort()).toEqual([["Katarina", "Q", 3], ["Kayn", "Q", 3]]);
    // and the plan levels by it: Q again at 5 with Q, W, E and one more Q taken
    const kat = champs.find((c) => c.id === "Katarina")!;
    const p = plan({ champ: kat, kinds: (await kindsJSON()) as Kinds, picks, fit, game: { champ: "Katarina", items: [], enemies: [], level: 5 }, taken: [] });
    expect(p.skillSplit).toMatchObject({ first: "Q", points: 3 });
  }, 60_000);

  it("a part you hold keeps Next on the item it builds into, unless Next's item clearly leads it (heldPartSticky, clearLeadBar)", () => {
    // Last Whisper builds Lord Dominik's (2.6 +- 0.07 on Ashe's real games), Kircheis Shard Rapid Firecannon (0.2 +- 0.34);
    // the path's Next, Infinity Edge (2.4 +- 0.05), clearly leads only the second
    const k2 = { ...kinds, recipes: { ...kinds.recipes, 3036: ["#3036", 3000, [3035]], 3094: ["#3094", 3000, [2015]], 3035: ["#3035", 1300, []], 2015: ["#2015", 700, []] } } as Kinds;
    const at = (items: number[]) => plan({ champ, kinds: k2, picks, fit, game: { ...game([]), items }, taken: [] });
    expect(ids(at([3006]).next)[0]).toBe(3031);
    const lw = at([3006, 3035]);
    expect(ids(lw.next)[0]).toBe(3036);
    expect(lw.rules).toContain("heldPartSticky");
    const ks = at([3006, 2015]);
    expect(ids(ks.next)[0]).toBe(3031);
    expect(ks.rules).toContain("clearLeadBar");
    RULES.clearLeadBar.on = false;
    try { expect(ids(at([3006, 2015]).next)[0]).toBe(3094); } finally { RULES.clearLeadBar.on = true; }
    RULES.heldPartSticky.on = false;
    try { expect(ids(at([3006, 3035]).next)[0]).toBe(3031); } finally { RULES.heldPartSticky.on = true; }
  });

  it("an augment's or converter's item is the most-built one unless another has a clear real lead (augmentItemLead)", () => {
    // Armored Impact's items on Malphite: Thornmail (most built) gives way to Randuin's Omen only on a clear real lead
    const lead = clearLead("Malphite", 3143, 3075);
    expect(leadPick("Malphite", 3075, [3075, 3143])).toBe(lead ? 3143 : 3075);
    // no clear lead (or no data) keeps the list's first
    expect(leadPick("Ashe", 3031, [3031, 3046])).toBe(3031); // 3.0 vs 2.4: a lead, not a clear one
    expect(leadPick("Ashe", 3094, [3094, 3006])).toBe(3094);
    // the best-scored of the clear leaders wins
    expect(leadPick("Ashe", 3094, [3094, 3031])).toBe(3031);
    RULES.augmentItemLead.on = false;
    try { expect(leadPick("Ashe", 3094, [3094, 3031])).toBe(3094); } finally { RULES.augmentItemLead.on = true; }
  });

  it("an alternative leaves the default path only with a clear real lead (clearLead, clearLeadBar)", () => {
    // more than CLEAR_LEAD_MARGIN points past twice the combined error, on the champion's own real games
    expect(CLEAR_LEAD_MARGIN).toBe(1);
    expect(clearLead("Ashe", 3031, 3094)).toBe(true); // 2.4 +- 0.05 vs 0.2 +- 0.34
    expect(clearLead("Ashe", 3094, 3031)).toBe(false);
    expect(clearLead("Ashe", 3046, 3031)).toBe(false); // 3.0 vs 2.4: a lead, not a clear one
    expect(clearLead("Ashe", 3031, 3006)).toBe(false); // no data on one side: the default stays
    // a kit answer with no clear lead over the item it would replace is an option under the path, not a swap
    RULES.dataVeto.on = false;
    RULES.enemyAnswers.on = false;
    try {
      const k2 = { ...kinds, recipes: { ...kinds.recipes, "3165": ["Morellonomicon", 2850, []] } } as Kinds;
      const c = { ...champ, situational: [item(3165, { when: "Vs healing" })] };
      const p = plan({ champ: c, kinds: k2, picks, fit, game: game(["Sylas", "Illaoi", "Ziggs"]), taken: [] });
      expect(p.swaps).toEqual([]);
      expect(p.pointers.map((x) => itemId(x.item.icon))).toEqual([3165]);
      expect(p.rules).toContain("clearLeadBar");
      expect(ids(p.path)).not.toContain(3165);
    } finally { RULES.dataVeto.on = true; RULES.enemyAnswers.on = true; }
  });

  it("places a swap at the champion's own median slot when its own players bought it 30+ times (swapsInPath)", () => {
    // item-buy-slot.json champions: only where the champion's own median differs from all champions' (1st-6th)
    for (const [c, row] of Object.entries(buySlot.champions)) for (const [i, s] of Object.entries(row)) {
      expect(s >= 1 && s <= 6, `${c} ${i}`).toBe(true);
      expect(s, `${c} ${i}`).not.toBe((buySlot.items as Record<string, number>)[i]);
    }
    const own = buySlot.champions as Record<string, Record<string, number>>;
    const saved = own.ashe;
    RULES.enemyAnswers.on = false;
    own.ashe = { "3065": 4 };
    let p: ReturnType<typeof plan>;
    try { p = plan({ champ, kinds, picks, fit, game: game(["Lux", "Brand", "Annie"]), taken: [] }); }
    finally { RULES.enemyAnswers.on = true; if (saved) own.ashe = saved; else delete own.ashe; }
    // Ashe's own players' 4th legendary, not all champions' 3rd
    expect(ids(p.path)).toEqual([3006, 3031, 3046, 3036, 3065, 3094]);
  });

  it("replaces the item a counter can't be owned with, not the last slot", () => {
    // the card's armor answer (dataCounters off: the target choice itself)
    RULES.dataCounters.on = false;
    let p: ReturnType<typeof plan>;
    try { p = plan({ champ, kinds, picks, fit, game: game(["Jinx", "Ashe", "Garen"]), taken: [] }); } finally { RULES.dataCounters.on = true; }
    expect(p.swaps.map((s) => [itemId(s.item.icon), itemId(s.replaces?.icon)])).toEqual([[3302, 3036]]);
    // dataCounters: Ashe's own players' best armor legendary of her AD build is Death's Dance, already in her path, so
    // the card's Terminus is only an option
    const d = plan({ champ, kinds, picks, fit, game: game(["Jinx", "Ashe", "Garen"]), taken: [] });
    expect(d.swaps).toEqual([]);
    expect(ids(d.path)).toContain(6333);
    expect(d.pointers.map((x) => itemId(x.item.icon))).toEqual([3302]);
  });

  it("data-picked counters come from the champion's own item list, and an owned typed answer keeps the pick (dataCounters)", () => {
    const foes = game(["Jinx", "Ashe", "Garen"]).enemies;
    const pick = (c: OverlayChamp, owned: number[]) =>
      situational(c, kinds, fit, foes, [], new Set(owned)).filter((x) => x.proven && x.why).map((x) => itemId(x.icon));
    // Death's Dance: Ashe's best real armor legendary of her AD build
    expect(pick(champ, [])).toContain(6333);
    // an item missing from her list (under 2% of her games, however good its few games look) is never the pick: Nico's
    // Irelia game 2026-12-15, Knight's Vow (+2.7 +- 2.0, never on her list) replaced Wit's End
    const unlisted = { ...champ, itemScores: Object.fromEntries(Object.entries(champ.itemScores!).filter(([i]) => i !== "6333")) };
    expect(pick(unlisted, [])).not.toContain(6333);
    // owning it doesn't hand "Vs auto attacks" to an item of neither type (Terminus): the answer is held
    expect(pick(champ, [6333])).toEqual([]);
    const p = plan({ champ, kinds, picks, fit, game: { ...game(["Jinx", "Ashe", "Garen"]), items: [6333] }, taken: [] });
    expect(p.swaps.map((x) => itemId(x.item.icon))).not.toContain(3302);
  });

  it("an augment item replaces its role substitute", () => {
    const p = plan({ champ, kinds, picks, fit, game: game([]), taken: [9001] });
    expect(p.swaps.map((s) => [itemId(s.item.icon), s.kind, itemId(s.replaces?.icon)])).toEqual([[3087, "augment", 3046]]);
  });

  it("confirmed augment items keep their measured line; other augments' items come as estimated swaps", () => {
    const c = { ...champ, laterSlots: [{ slot: 4, items: [item(3036)] }, { slot: 5, items: [item(3094)] }] };
    const p = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [1134] });
    const dd = p.swaps.find((s) => itemId(s.item.icon) === 6333);
    expect(dd?.why).toMatch(/With Draw Your Sword, \d+% of players build Death's Dance/);
    // Armored Impact -> Thornmail became a confirmed pair 2026-11-24 (a tested outside synergy lead): the measured line
    const ai = plan({ champ, kinds, picks, fit, game: game([]), taken: [3049] }).swaps.find((s) => itemId(s.item.icon) === 3075);
    if (ai) expect(ai.why).toMatch(/With Armored Impact, \d+% of players build Thornmail/);
    // Overloaded -> Rod of Ages failed the checks: it may come (Nico 2026-11-24: all augments change the build), but only
    // labeled estimated, never with the confirmed "x% of players build" line
    const ol = plan({ champ, kinds, picks, fit, game: game([]), taken: [2123] }).swaps.find((s) => itemId(s.item.icon) === 6657);
    if (ol) expect(ol.why).toMatch(/\(estimated\)$/);
  });

  it("switches build only for measured augments (Ethereal Weapon -> on-hit)", () => {
    const on = plan({ champ, kinds, picks, fit, game: game([]), taken: [1029] });
    expect(on.switched?.style).toBe("On-hit");
    expect(ids(on.path)).toContain(3153);
    const off = plan({ champ, kinds, picks, fit, game: game([]), taken: [2018] });
    expect(off.switched).toBeNull();
  });

  it("counts a transformed item as the one you bought (Seraph's Embrace owns Archangel's Staff)", () => {
    const c: OverlayChamp = { ...champ, items: [item(3003), item(3031), item(3046)] };
    const before = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] });
    expect(itemId(before.next[0]?.icon)).toBe(3003);
    for (const seraph of [3040, 223040, 773040]) {
      const after = plan({ champ: c, kinds, picks, fit, game: game([], { items: [seraph] }), taken: [] });
      expect(itemId(after.next[0]?.icon)).not.toBe(3003);
      // the path shows the form you hold
      expect(after.path.map((it) => it.name)).toContain("Seraph's Embrace");
      expect(ids(after.path)).toContain(3040);
    }
    // the site's builds name the transformed item (Diadem of Songs, Fimbulwinter): owning either form fills it
    const d: OverlayChamp = { ...champ, items: [item(2530), item(3031), item(3046)] };
    const k2 = { ...kinds, recipes: { ...kinds.recipes, "2530": ["Diadem of Songs", 2250, []], "2526": ["Whispering Circlet", 2250, []] } } as Kinds;
    expect(itemId(plan({ champ: d, kinds: k2, picks, fit, game: game([]), taken: [] }).next[0]?.icon)).toBe(2530);
    for (const have of [2530, 2526, 222530]) expect(itemId(plan({ champ: d, kinds: k2, picks, fit, game: game([], { items: [have] }), taken: [] }).next[0]?.icon)).not.toBe(2530);
    expect(plan({ champ: d, kinds: k2, picks, fit, game: game([], { items: [2526] }), taken: [] }).path.map((it) => it.name)).toContain("Whispering Circlet");
    expect(ownedId(3042)).toBe(3004);
    expect(ownedId(223121)).toBe(3119);
    expect(ownedId(2530)).toBe(2526);
  });

  // moved from DeepARAM-PC tools/replay/regress.py (its Python app is being retired), so the site's CI guards them
  it("shows a path item in the form you hold (heldForm) and owns both forms (OwnedItems)", () => {
    const k = { recipes: { 3040: ["Seraph's Embrace", 2900] } } as unknown as Kinds;
    const h = heldForm({ name: "Archangel's Staff", icon: "https://x/item/3003.png" }, [3040], k);
    expect([h.name, h.icon]).toEqual(["Seraph's Embrace", "https://x/item/3040.png"]);
    // other items are untouched
    const n = heldForm({ name: "Rabadon's Deathcap", icon: "https://x/item/3089.png" }, [3040], k);
    expect(n.name).toBe("Rabadon's Deathcap");
    expect(n.icon).toBe("https://x/item/3089.png");
    // the Mayhem icon prefix (2230xx) stays
    expect(heldForm({ name: "Archangel's Staff", icon: "https://x/item/223003.png" }, [223040], k).icon).toBe("https://x/item/223040.png");
    // without recipes the built-in name still applies
    expect(heldForm({ name: "Tear item", icon: "https://x/item/3004.png" }, [3042], null).name).toBe("Muramana");
    const o = new OwnedItems([3040, 3020]);
    expect(o.has(3003)).toBe(true);
    expect(o.has(3040)).toBe(true);
    expect(o.has(3089)).toBe(false);
    expect(o.size).toBe(2);
    expect(ownedId(3040)).toBe(3003);
    expect(ownedId(223040)).toBe(3003);
  });

  it("levels like the switched build's own players (styleSkills)", () => {
    const c: OverlayChamp = { ...champ, skills: ["Q", "W", "E"], builds: [{ style: "crit", share: 0.9, skills: ["Q", "W", "E"] }, { style: "onhit", share: 0.1, skills: ["W", "Q", "E"] }] };
    const on = plan({ champ: c, kinds, picks, fit, game: game([], { level: 4, skills: [1, 1, 1, 0] }), taken: [1029] });
    expect(on.switched?.style).toBe("On-hit");
    expect(on.skills).toEqual(["W", "Q", "E"]);
    expect(on.rules).toContain("styleSkills");
    expect(on.tips.find((t) => t.kind === "skill")?.text).toBe("W");
    const off = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] });
    expect(off.skills).toEqual(["Q", "W", "E"]);
    expect(off.rules).not.toContain("styleSkills");
  });

  it("switches to a niche build when you take an augment that unlocks it", () => {
    const niche: Picks = { ...picks, builds: { Ashe: [...picks.builds!.Ashe, ["enchanter", 0.003, [3006], [3065, 3075, 3003], [3302], [4242, 4243]]] } };
    // nicheIntent: one trigger that isn't a type converter waits for a second signal (Nico 2026-11-30)
    expect(plan({ champ, kinds, picks: niche, fit, game: game([]), taken: [4242] }).switched).toBeNull();
    const on = plan({ champ, kinds, picks: niche, fit, game: game([]), taken: [4242, 4243] });
    expect(on.switched?.style).toBe("Enchanter");
    expect(ids(on.path)).toContain(3065);
    expect(on.rules).toContain("nicheBuilds");
    expect(plan({ champ, kinds, picks: niche, fit, game: game([]), taken: [2018] }).switched).toBeNull();
  });

  it("Weapon of Destiny's item follows the enemy team (destinyEnemy, simulator shifts, never past the tested size)", () => {
    const sim = { magic: 0.5, options: [{ item: item(3036), gain: 10, shift: { antiheal: -3 } }, { item: item(3031), gain: 9, shift: {} }] };
    const withSim = { ...champ, destinySim: sim };
    const anti = game([], { enemies: [{ champ: "Malphite", items: [3075] }] });
    const used: string[] = [];
    // Thornmail on an enemy: anti-heal costs the first option 3 points, so the second takes over
    expect(itemId(destinyFor(withSim, anti, [3081], kinds, (r) => used.push(r))?.destiny?.icon)).toBe(3031);
    expect(used).toEqual(["destinyEnemy"]);
    expect(destinyContext(anti, 0.5, kinds).antiheal).toBe(1);
    // no anti-heal: the usual pick; Weapon of Destiny neither offered nor taken: the champion unchanged
    expect(itemId(destinyFor(withSim, game([]), [3081], kinds, () => {})?.destiny?.icon)).toBe(3036);
    expect(destinyFor(withSim, anti, [], kinds, () => {})).toBe(withSim);
    expect(itemId(destinyFor(withSim, { ...anti, offer: [3081] }, [], kinds, () => {})?.destiny?.icon)).toBe(3031);
    // shifts are capped at the size the simulator tested
    const ctx = destinyContext(game([], { enemies: [{ champ: "Malphite", items: [3075, 3110, 3143, 3068, 6665, 4401], level: 18 }] }), 0.5, kinds);
    for (const v of Object.values(ctx)) expect(v).toBeLessThanOrEqual(1);
    // through plan: the enemy-team pick goes first and the rule is listed
    const p = plan({ champ: withSim, kinds, picks, fit, game: anti, taken: [3081] });
    expect(itemId(p.next[0].icon)).toBe(3031);
    expect(p.rules).toContain("destinyEnemy");
  });

  it("Weapon of Destiny moves the champion's best Weapon item first; measured augments move their item up", () => {
    const wod = plan({ champ, kinds, picks, fit, game: game([]), taken: [3081] });
    expect(itemId(wod.next[0].icon)).toBe(3036);
    // a best Weapon item the path lacks joins it first (Darius Endless Hunger case)
    const off = plan({ champ: { ...champ, destiny: item(3075) }, kinds, picks, fit, game: game([]), taken: [3081] });
    expect(itemId(off.next[0].icon)).toBe(3075);
    expect(ids(off.path)).toContain(3075);
    // not once a legendary is finished
    expect(ids(plan({ champ: { ...champ, destiny: item(3075) }, kinds, picks, fit, game: game([], { items: [3031] }), taken: [3081] }).next)).not.toContain(3075);
    // Upgrade Infinity Edge: IE is a 1st/2nd legendary for 83% of holders vs 52% without (augmentShift)
    const up = plan({ champ, kinds, picks, fit, game: game([]), taken: [1336] });
    expect(ids(up.next)).toEqual([3031, 3006]);
    expect(up.timing[0].because).toMatch(/rush this|buy this earlier/);
    expect(up.why[ids(up.path).indexOf(3031)]).toMatch(/upgrades it/);
    // a pull too small to matter (Ethereal Weapon -> Nashor's, shrunk) moves nothing on its own
    expect(Math.abs(shiftOf([1029], 3115).early)).toBeLessThan(0.05);
  });

  it("puts a finished item you own off the path into the first open later slot", () => {
    const p = plan({ champ, kinds, picks, fit, game: game([], { items: [3006, 3031, 3075] }), taken: [] });
    // what you bought comes first in inventory order (boughtFirst, Nico 2026-11-27); the open ones follow Next's order
    // (pathOrder), so the skipped 3rd item is last
    expect(ids(p.path)).toEqual([3006, 3031, 3075, 3094, 6333, 3046]);
    // Thornmail took the 3rd item's place: that one moves behind the rest (ownedReplan)
    expect(ids(p.next)[0]).toBe(3094);
  });

  it("plain Boots don't fill the build's boots: the build's boots stay next", () => {
    const k2 = { ...kinds, boots: [3006, 1001], recipes: { ...kinds.recipes, "1001": ["Boots", 300, []] } } as Kinds;
    const p = plan({ champ, kinds: k2, picks, fit, game: game([], { items: [1001, 3031] }), taken: [] });
    expect(ids(p.next)).toContain(3006);
    // two legendaries bought past them without the upgrade: the boots move behind (replay QA), still in the path
    const p2 = plan({ champ, kinds: k2, picks, fit, game: game([], { items: [1001, 3031, 3046] }), taken: [] });
    expect(ids(p2.next)).not.toContain(3006);
    expect(ids(p2.path)).toContain(3006);
  });

  it("passed boots go behind passed legendaries even when everything left was passed (Janna's Ionian Boots)", () => {
    const k2 = { ...kinds, boots: [3006, 1001], recipes: { ...kinds.recipes, "1001": ["Boots", 300, []] } } as Kinds;
    // owns the 1st, 5th and 6th items: the 2nd (boots), 3rd and 4th were all passed
    const p = plan({ champ: { ...champ, items: [item(3031), item(3006), item(3046)] }, kinds: k2, picks, fit, game: game([], { items: [3031, 3094, 6333] }), taken: [] });
    expect(ids(p.next)[0]).not.toBe(3006);
  });

  it("a passed item now 2+ slots past its usual one goes behind the other passed items, boots still last (staleSkippedLast)", () => {
    // Statikk Shiv is usually a 1st item (item-buy-slot.json), Infinity Edge a 3rd: with three Legendaries owned, both
    // were passed, and the 4th slot is IE's to fill, not Shiv's (build-prediction 2026-12-24)
    const c2 = { ...champ, items: [item(3087), item(3006), item(3031)] };
    const g = game([], { items: [3036, 3094, 6333] });
    const p = plan({ champ: c2, kinds, picks, fit, game: g, taken: [] });
    expect(ids(p.next).slice(0, 2)).toEqual([3031, 3087]);
    expect(p.rules).toContain("staleSkippedLast");
    RULES.staleSkippedLast.on = false;
    try { expect(ids(plan({ champ: c2, kinds, picks, fit, game: g, taken: [] }).next)[0]).toBe(3087); } finally { RULES.staleSkippedLast.on = true; }
  });

  it("off-path buys re-plan: an item you skip stops being Next; an off-path buy takes one slot, not the whole path", () => {
    // bought the 4th item first: the 2nd (the one it took the place of) moves behind the rest
    const p = plan({ champ, kinds, picks, fit, game: game([], { items: [3006, 3036] }), taken: [] });
    expect(ids(p.next)[0]).toBe(3046);
    expect(ids(p.next)).not.toContain(3031);
    expect(p.rules).toContain("ownedReplan");
    // one off-path buy passes only the first unbought item
    expect(ids(plan({ champ, kinds, picks, fit, game: game([], { items: [3006, 3003] }), taken: [] }).next)[0]).toBe(3046);
    // nothing bought: the plan as it is
    expect(ids(plan({ champ, kinds, picks, fit, game: game([]), taken: [] }).next)[0]).toBe(3006);
  });

  it("off-path buys of the other damage type switch the rest of the build to that style (AP Zeri)", () => {
    const ap = [3003, 3089, 3135, 4645];
    const k2 = { ...kinds, items: { ...kinds.items, ...Object.fromEntries(ap.map((i) => [String(i), ["ap"]])) },
      recipes: { ...kinds.recipes, ...Object.fromEntries(ap.map((i) => [String(i), [`#${i}`, 3000, []]])) } } as Kinds;
    const p2 = { ...picks, builds: { ...picks.builds, Lux: [["ap", 1, [3006], [3003, 3089, 3135], [4645]]] } } as Picks;
    // ownStyleBuild: the switched build is the champion's own AP items (its games), never another champion's build
    const zeri = { ...champ, bought: [[3031, 90000], [3003, 5000], [3089, 5000], [3135, 4000], [4645, 3000]] as [number, number][] };
    const p = plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003, 3089] }), taken: [] });
    expect(p.switched?.style).toBeTruthy();
    expect(p.rules).toContain("ownedReplan");
    expect(ids(p.path)).toEqual(expect.arrayContaining([3003, 3089, 3135]));
    expect([3135, 4645]).toContain(ids(p.next)[0]);
    // one off-path AP item as your first legendary switches too (Nico 2026-11-28: AP Zeri starting Malignance)
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003] }), taken: [] }).switched?.style).toBeTruthy();
    // an augment players build AP after counts too (augmentTypeSwitch: Witchful Thinking), with no AP item yet
    const byAug = plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006] }), taken: [1097] });
    expect(byAug.switched?.style).toBeTruthy();
    expect(byAug.rules).toContain("augmentTypeSwitch");
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3031] }), taken: [1097] }).switched).toBeNull();
    // alone, only an augment most of whose holders switched (Nico 2026-11-30): From Downtown (23 of 47) doesn't flip the
    // build by itself, but still counts next to an off-type item you bought
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006] }), taken: [2103] }).switched).toBeNull();
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3031, 3003] }), taken: [] }).switched).toBeNull();
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3031, 3003] }), taken: [2103] }).switched?.style).toBeTruthy();
    // never to a type the champion's own players don't build (typeShare under TYPE_MIN: IE on Ahri, Rabadon's on Camille)
    expect(plan({ champ: { ...zeri, typeShare: { ap: 0.005, ad: 0.995 } }, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003] }), taken: [] }).switched).toBeNull();
    expect(plan({ champ: { ...zeri, typeShare: { ap: 0.05, ad: 0.95 } }, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003] }), taken: [] }).switched?.style).toBeTruthy();
    // nor to a style they don't build, even when the damage type passes (styleShare: crit Karthus, lethality Twisted Fate)
    expect(plan({ champ: { ...zeri, styleShare: { ap: 0.01, crit: 0.5, onhit: 0.1, lethality: 0.1, fighter: 0.3 } }, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003] }), taken: [] }).switched).toBeNull();
    expect(plan({ champ: { ...zeri, styleShare: { ap: 0.05, crit: 0.5, onhit: 0.1, lethality: 0.1, fighter: 0.25 } }, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3003] }), taken: [] }).switched?.style).toBeTruthy();
    // after a path item it doesn't (the sell tip handles a stray buy)
    expect(plan({ champ: zeri, kinds: k2, picks: p2, fit, game: game([], { items: [3006, 3031, 3003] }), taken: [] }).switched).toBeNull();
  });

  it("an augment whose holders rush an item puts it in the core and makes it Next (augmentRush)", () => {
    const shift = Object.entries(AUGMENT_SHIFT).flatMap(([a, m]) => Object.entries(m).filter(([i, v]) => v[4] >= RUSH_Z_BUILD && v[5] >= RUSH_Z_EARLY && v[0] >= RUSH_LIFT && kinds.recipes[i] === undefined).map(([i]) => [Number(a), Number(i)]))
      .filter(([a, i]) => !AUGMENT_ITEMS.some((x) => x.augment === a && x.item === i && x.rate >= KIT_PAIR_RATE));
    expect(shift.length).toBeGreaterThan(0);
    const [aug, id] = shift[0];
    const k2 = { ...kinds, items: { ...kinds.items, [String(id)]: ["ad"] }, recipes: { ...kinds.recipes, [String(id)]: [`#${id}`, 3000, []] } } as Kinds;
    // the rush itself, on an item retyped for the test: the real-games gate is tested on its own (augmentRealGate)
    RULES.augmentRealGate.on = false;
    try {
    // ownAugmentRush: the champion's own players build it (1,000+ games); without that, no rush
    const mine = { ...champ, bought: [[id, 5000]] as [number, number][] };
    expect(plan({ champ, kinds: k2, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    const p = plan({ champ: mine, kinds: k2, picks, fit, game: game([], { items: [3006] }), taken: [aug] });
    expect(ids(p.next)[0]).toBe(id);
    expect(ids(p.path.slice(0, p.coreLen))).toContain(id);
    expect(p.path).toHaveLength(6);
    expect(p.rules).toContain("augmentRush");
    // kitFit: an item with no damage type joins only from the champion's own builds (Rejuvenation put Unending Despair on Jinx)
    const k3 = { ...k2, items: { ...k2.items, [String(id)]: ["armor"] } } as Kinds;
    expect(plan({ champ: mine, kinds: k3, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    const listed = { ...champ, rest: [...(champ.rest ?? []), { name: `#${id}`, icon: `${220000 + id}.png` }] };
    expect(plan({ champ: listed, kinds: k3, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).toContain("augmentRush");
    // nor a type its players don't build
    expect(plan({ champ: { ...mine, typeShare: { ap: 0.99, ad: 0.01 } }, kinds: k2, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    // nor a Tear item on a champion without mana (Tear items on Katarina, Zac, Rumble)
    const k4 = { ...k2, items: { ...k2.items, [String(id)]: ["ad", "mana"] }, recipes: { ...k2.recipes, [String(id)]: [`#${id}`, 3000, [3070]] }, manaless: [champ.id] } as Kinds;
    expect(plan({ champ: mine, kinds: k4, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    // another mana item only when the champion's own builds list it (Malignance: 40% of Kennen's builds, 34% of Rumble's)
    const k5 = { ...k2, items: { ...k2.items, [String(id)]: ["ad", "mana"] }, manaless: [champ.id] } as Kinds;
    expect(plan({ champ: mine, kinds: k5, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    expect(plan({ champ: listed, kinds: k5, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).toContain("augmentRush");
    expect(plan({ champ: listed, kinds: k4, picks, fit, game: game([], { items: [3006] }), taken: [aug] }).rules).not.toContain("augmentRush");
    } finally { RULES.augmentRealGate.on = true; }
  });

  it("Upgrade Sheen makes the Spellblade item Next where the simulator times it earlier (upgradeTiming)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const run = (c: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === c)!, kinds: k, picks: p0, fit: null, game: { champ: c, items: [3020], level: 9 }, taken });
    // Syndra, Orianna, Evelynn: Lich Bane. (Caitlyn's timed Essence Reaver is swapped for Trinity Force by its holders'
    // swap, which augmentItemsEarly then keeps out of the core: holders don't build Trinity earlier.)
    for (const c of ["Syndra", "Orianna", "Evelynn"]) {
      const p = run(c, [1996]);
      // Next is the Spellblade item, or one worth more to her with the augment (itemWorth, 2026-12-25: Orianna's Rod of
      // Ages), and then it comes right after
      const at = ids(p.next).findIndex((i) => UPGRADES[1996].includes(i));
      expect(at, `${c} ${p.rules} ${ids(p.path)}`).toBeGreaterThanOrEqual(0);
      if (at > 0) expect(itemWorth(c, [1996], ids(p.next)[0])!, c).toBeGreaterThan(itemWorth(c, [1996], ids(p.next)[at])!);
      expect(p.rules, c).toContain("upgradeTiming");
      expect(run(c, []).rules, c).not.toContain("upgradeTiming");
    }
    // a champion the simulator doesn't list keeps its path
    expect(run("Darius", [1996]).rules).not.toContain("upgradeTiming");
  }, 180_000); // ~45 s on main CI since the 16.24 data, ~60 s on a slow runner (2026-12-15)
  it("a later slot with nothing left to give passes its place to the next slot (laterPicks keeps six items)", () => {
    // slot 5's only options: one already in the path, one in its limit group (Zilean with Back To Basics, 2026-11-28 replay)
    const c: OverlayChamp = { id: "Ashe", items: [item(3006), item(3031), item(3046)], full: [item(3036)],
      laterSlots: [{ slot: 4, items: [item(3036)] }, { slot: 5, items: [item(3036), item(3302)] }, { slot: 6, items: [item(6333)] }] };
    const r = laterPicks(c, new Set(), itemRules(kinds));
    expect(r?.map((x) => itemId(x.it.icon))).toEqual([3036, 6333]);
    // an item that's too late to grow gives way too, but not when that leaves the path an item short
    const late = (i: number) => (id: number) => id === i;
    const c2 = { ...c, laterSlots: [{ slot: 4, items: [item(3036), item(3072)] }, ...c.laterSlots!.slice(1)] };
    expect(laterPicks(c2, new Set(), itemRules(kinds), late(3036))?.map((x) => itemId(x.it.icon))).not.toContain(3036);
    expect(laterPicks(c, new Set(), itemRules(kinds), late(6333))?.map((x) => itemId(x.it.icon))).toEqual([3036, 6333]);
  });

  it("an augment never adds an item that doesn't fit the kit (kitFit, 2026-11-28 replay of every archived moment)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const path = (c: string, taken: number[]) => ids(plan({ champ: champs.find((x) => x.id === c)!, kinds: k, picks: p0, fit: null, game: { champ: c, items: [], level: 9 }, taken }).path);
    const TEAR = [3003, 3004, 3040, 3042, 3119, 3121];
    expect(k.manaless).toEqual(expect.arrayContaining(["Katarina", "Zac", "Rumble", "Vladimir"]));
    expect(k.manaless).not.toContain("Lux");
    expect(path("Jinx", [1067])).not.toContain(2502); // Rejuvenation: Unending Despair
    for (const [c, a] of [["Katarina", 3059], ["Zac", 1205], ["Rumble", 1205], ["Katarina", 1205]] as const)
      expect(path(c, [a]).filter((i) => TEAR.includes(i)), `${c} ${a}`).toEqual([]);
    // a confirmed pair most holders follow only overrides the kit for an item with no damage type: Dual Wield -> Blade
    // of the Ruined King (54% of holders) stays off Orianna and Ahri (AD under 1% of their legendaries), and stays an
    // option for Lulu, whose players build AD
    const dw = AUGMENT_ITEMS.find((x) => x.augment === 1225 && x.item === 3153)!;
    expect(dw.rate).toBeGreaterThanOrEqual(KIT_PAIR_RATE);
    for (const c of ["Orianna", "Ahri"]) expect(path(c, [1225]), c).not.toContain(3153);
    expect(champs.find((x) => x.id === "Lulu")!.typeShare!.ad).toBeGreaterThanOrEqual(TYPE_MIN);
    // Steel Your Heart -> Heartsteel (no damage type, 99%) still joins any champion
    expect(path("Orianna", [1152])).toContain(3084);
  }, 30_000);

  it("a rushed item must fit the build's damage type unless ADAPt converts it", () => {
    const wooglets = Object.entries(AUGMENT_SHIFT).find(([, m]) => (m["3157"]?.[4] ?? 0) >= RUSH_Z_BUILD && (m["3157"]?.[5] ?? 0) >= RUSH_Z_EARLY)?.[0];
    expect(wooglets).toBeTruthy();
    const k2 = { ...kinds, items: { ...kinds.items, 3157: ["ap", "armor"] }, recipes: { ...kinds.recipes, 3157: ["#3157", 3000, []] } } as Kinds;
    expect(ids(plan({ champ, kinds: k2, picks, fit, game: game([]), taken: [Number(wooglets)] }).path)).not.toContain(3157);
    expect(ids(plan({ champ, kinds: k2, picks, fit, game: game([]), taken: [Number(wooglets), 1205] }).path)).toContain(3157);
  });

  it("a converter augment puts the item it re-prices into the core, if the damage type fits (converterItems)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const ori = champs.find((x) => x.id === "Orianna")!;
    const run = (taken: number[], items: number[] = []) => plan({ champ: ori, kinds: k, picks: p0, fit: null, game: { champ: "Orianna", items }, taken });
    // the core plus the places right after it
    const core = (taken: number[]) => { const p = run(taken); return p.path.slice(0, p.coreLen + 2).map((x) => itemId(x.icon)); };
    // Ethereal Weapon: the simulator gives Lich Bane nothing (Spellblade isn't on-hit; converterTiming), so the converter
    // doesn't add it; Orianna still gets it from what real holders build (With Ethereal Weapon, 26% of mages build Lich
    // Bane, 7% without: an augment swap, not the converter)
    const o = run([1029]);
    // (since pairFdr the early-buy check may stop it before converterTiming does)
    // (since the card slot swaps, 2026-12-04, Lich Bane is on Orianna's own card: then no augment rule needs to bring it)
    const onCard = (ori.full ?? []).some((x) => itemId(x.icon) === 3100);
    if (!onCard) expect(o.rules.some((r) => r === "converterTiming" || r === "augmentItemsEarly")).toBe(true);
    const lb = o.path.findIndex((x) => itemId(x.icon) === 3100);
    if (lb >= 0) expect(o.why[lb]).toMatch(onCard ? /With Ethereal Weapon/ : /With Ethereal Weapon, \d+% of players build Lich Bane/);
    // ADAPt: its holders finish Manamune and Hextech Gunblade more, but not earlier; Nico chose 2026-12-06 to follow the
    // simulator's slot anyway (simConverterSlot): on Orianna Manamune pays from the 3rd item, so it joins the core there
    const ad = run([1205]);
    expect(ad.rules).toContain("simConverterSlot");
    expect(core([1205])).toContain(3004);
    // the simulator's slot, Rod of Ages counted (Orianna's card opens with it since 2026-12-11; until 2026-12-25 items
    // most players keep held their core places, which pushed Manamune one slot later)
    const adLegs = ad.path.filter((x) => !(k.boots ?? []).includes(itemId(x.icon)!)).map((x) => itemId(x.icon) % 10000);
    expect(adLegs.indexOf(3004) + 1).toBe(CONVERTER_TIMING["1205"].orianna["3004"].slot!);
    // a swap whose buyers' slot is that one doesn't push it later (swapsInPath keeps simulator-timed converter slots;
    // 2026-12-26 item slots: Hextech Gunblade's ADAPt swap takes the 3rd legendary by its buyers' slot)
    if (adLegs.includes(3146)) expect(adLegs.indexOf(3146)).toBeGreaterThan(adLegs.indexOf(3004));
    RULES.simConverterSlot.on = false;
    try {
      // without it, the holders-build-it-earlier check keeps both out (augmentItemsEarly, Nico 2026-11-28). A swap may
      // still bring one (2026-12-26 item slots: Hextech Gunblade "Instead of Stormsurge", its holders' swap, placed at
      // the core's end by augmentItemsEarly): only the converter's own placement is judged here
      const off = run([1205]);
      const conv = off.path.slice(0, off.coreLen + 2).filter((x, i) => !/Instead of /.test(off.why[i] ?? "")).map((x) => itemId(x.icon));
      expect(conv.some((i) => CONVERTERS["1205"].items.includes(i))).toBe(false);
      expect(run([1205]).rules).toContain("augmentItemsEarly");
    } finally { RULES.simConverterSlot.on = true; }
    // No Mana, No Problem follows the simulator too (Nico 2026-12-06): Orianna's Rod of Ages pays from the 1st item, so
    // it goes first; without the rule her holders' early check keeps it out
    // (since 2026-12-11 Rod of Ages opens Orianna's own card, a card slot swap: then no augment rule needs to bring it)
    const legs = (taken: number[]) => run(taken).path.map((x) => itemId(x.icon)!).filter((i) => !(k.boots ?? []).includes(i));
    const rodOnCard = [...(ori.items ?? []), ...(ori.full ?? [])].some((x) => itemId(x.icon) % 10000 === 6657);
    if (!rodOnCard) expect(run([3059]).rules).toContain("simConverterSlot");
    expect(legs([3059]).findIndex((i) => i % 10000 === 6657) + 1).toBe(CONVERTER_TIMING["3059"].orianna["6657"].slot);
    RULES.simConverterSlot.on = false;
    try { if (!rodOnCard) expect(legs([3059])).not.toContain(6657); } finally { RULES.simConverterSlot.on = true; }
    // converterSimFlip (Nico 2026-12-06, 'Only when sim says it's not worse'): escAPADe alone no longer switches Vi to
    // AP where the simulator, both holding it, scores that switch clearly worse; Diana's AD switch with ADAPt (sim +19.6)
    // stays. With the rule off, Vi switches as before.
    const one = (id: string, taken: number[]) => { const c = champs.find((x) => x.id === id)!; return plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken }); };
    expect(CONVERTER_FLIPS["1206"].vi.ap[0]).toBeLessThan(-Math.max(1, 2 * CONVERTER_FLIPS["1206"].vi.ap[1]));
    expect(one("Vi", [1206]).switched).toBeNull();
    expect(one("Diana", [1205]).switched?.style).toBe("AD");
    // With the rule off, Vi switches as before, as long as her AP niche build still lists escAPADe as a trigger: the
    // niche keeps its triggers only while it isn't clearly worse than her best-winning usual build (augment-picks.ts
    // leans, NICHE_WR_GAP). Since the 2026-12-20 data her lethality build wins enough more that the AP niche lost its
    // triggers, so nothing switches her to AP with or without the rule.
    const viAp = p0.builds?.[Object.keys(p0.builds ?? {}).find((x) => x.toLowerCase() === "vi")!]?.find(([st]) => st === "ap");
    const viLeans = !!viAp?.[5]?.includes(1206);
    RULES.converterSimFlip.on = false;
    try { expect(one("Vi", [1206]).switched?.style ?? null).toBe(viLeans ? "AP" : null); } finally { RULES.converterSimFlip.on = true; }
    // converterRealFlip (Nico 2026-12-07, 'Follow real games (switch)'): real games override the block where the switched
    // style clearly beats the converter's holders (z >= 4): Qiyana AP (+7.3, z 18) switches, Vi (+1.4, z 2.2) stays
    expect(CONVERTER_REAL["1206"].qiyana.ap[1]).toBeGreaterThanOrEqual(4);
    expect(CONVERTER_REAL["1206"].vi.ap[1]).toBeLessThan(4);
    expect(one("Qiyana", [1206]).switched?.style).toBe("AP");
    RULES.converterRealFlip.on = false;
    try { expect(one("Qiyana", [1206]).switched).toBeNull(); } finally { RULES.converterRealFlip.on = true; }
    // Jeweled Gauntlet: Infinity Edge isn't built earlier by its holders either, with or without ADAPt
    expect(core([1048])).not.toContain(3031);
    // with ADAPt it's an augment swap (Jeweled Gauntlet + ADAPt, Nico 2026-11-24), placed after the core
    const both = run([1048, 1205]);
    expect(both.path.slice(0, both.coreLen).map((x) => itemId(x.icon))).not.toContain(3031);
    // nothing changes without a converter, and owned items never move
    expect(run([]).rules).not.toContain("converterItems");
  }, 30_000);

  it("no sell tip on an off-type item while ADAPt or EscAPADe makes it work (sellMismatch: Rengar's Lich Bane)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const c = champs.find((x) => x.id === "Rengar")!;
    const run = (taken: number[]) => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: "Rengar", items: [3145, 3100, 3158], gold: 1500, level: 11, t: 480 }, taken });
    expect(run([2083, 1237, 1205]).tips.some((t) => t.kind === "sell")).toBe(false);
    // without a converter the Lich Bane is off-type for Rengar and gets the tip
    expect(run([2083, 1237]).tips.some((t) => t.kind === "sell" && t.item === 3100)).toBe(true);
  }, 60_000);

  it("a tank build stays tank for an item an augment opens (tankConverter on augmentOpens: Ethereal Weapon on Zac)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // archive replay 2026-12-06: the pull search's Ethereal Weapon -> Blade of the Ruined King reached Zac's path at 3 minutes
    const game = { champ: "Zac", items: [1011, 1011], level: 5, gold: 903, t: 180, dead: false,
      allies: ["Fiddlesticks", "Nocturne", "Yasuo", "Ahri"].map((c) => ({ champ: c, level: 5 })),
      enemies: [["Maokai", [1011, 3070, 3801]], ["Draven", [1001, 6676]], ["Aurora", [3802, 1052, 1052]], ["Nautilus", [1033, 3119, 1001]], ["Renata", [3114, 3070, 1001, 3113]]].map(([c, items]) => ({ champ: c as string, items: items as number[], level: 5 })) };
    const p = plan({ champ: champs.find((x) => x.id === "Zac")!, kinds: k, picks: p0, fit: null, game, taken: [1029] });
    expect(p.path.map((x) => itemId(x.icon) % 10000)).not.toContain(3153);
    expect(p.rules).toContain("tankConverter");
  }, 60_000);

  it("a style switch with plain Boots held still plans the new style's boots (Kai'Sa AP with Ethereal Weapon)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // plain Boots are tier 1 (a part of every boots): the switched path kept them as its sixth item and never planned
    // Sorcerer's Shoes, as the unswitched path plans Gluttonous Greaves on top of them
    const ids = (items: number[]) => plan({ champ: champs.find((x) => x.id === "Kaisa")!, kinds: k, picks: p0, fit: null,
      game: { champ: "Kaisa", items, level: 9, gold: 1200, t: 500, dead: true, enemies: [] }, taken: [1029] }).path.map((x) => itemId(x.icon) % 10000);
    for (const held of [[1001], [1001, 3115]]) {
      const p = ids(held);
      expect(p).not.toContain(1001);
      expect(p.filter((i) => k.boots.includes(i))).toHaveLength(1);
    }
    expect(ids([1001])).toEqual(ids([]));
  }, 60_000);

  it("a high-health team gets the champion's own %-health counter even unfiled, with a slot (hpCounters: Lux)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico's Lux game 2026-12-06: Blackfire bought first (all core after that), enemy health ~36% over a typical team
    const e = (champ: string, items: number[]) => ({ champ, items, level: 12 });
    const game = { champ: "Lux", items: [2503, 3147, 2508, 3112, 3008], level: 12, gold: 750, t: 577, dead: false,
      allies: ["Udyr", "Morgana", "Maokai", "MonkeyKing"].map((c) => ({ champ: c, level: 12 })),
      enemies: [e("Kaisa", [6668]), e("TahmKench", [3084, 3070, 3111, 3083]), e("Thresh", [3084, 3121, 3158, 1033, 1033]), e("Shen", [3084, 1001, 3748]), e("Sett", [2031, 3111, 6631, 2501])] };
    // Lux's own enemyAnswers (Liandry's vs high health) would bring Liandry's in first: off here, this checks the counter
    // itself. dataVeto off too: the last open item is her passed-over Luden's Echo, which her own games put clearly above
    // Liandry's, so the live plan keeps it (replay 2026-12-26: moving such counters to another slot showed no gain)
    RULES.enemyAnswers.on = false;
    RULES.dataVeto.on = false;
    let p: ReturnType<typeof plan>;
    try { p = plan({ champ: champs.find((x) => x.id === "Lux")!, kinds: k, picks: p0, fit: null, game, taken: [1388, 3051, 1105] }); } finally { RULES.enemyAnswers.on = true; RULES.dataVeto.on = true; }
    expect(p.swaps.some((w) => itemId(w.item.icon) % 10000 === 6653 && w.kind === "proven" && w.replaces)).toBe(true);
    expect(p.path.map((x) => itemId(x.icon) % 10000)).toContain(6653);
  }, 60_000);

  it("an item an augment's holders adopt keeps a place after an off-path buy, over a kept item fewer players finish (holderKeptSlot: Lulu)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    // Nico 2026-12-25: Enchanting Butterflies (Dawncore 54% of holders, 36.5% without), Sword of Blossoming Dawn bought
    // off the path at 8 minutes: the path lost Dawncore and kept Staff of Flowing Water; he bought Dawncore 4th anyway
    const at = () => plan({ champ: champs.find((x) => x.id === "Lulu")!, kinds, picks, fit: null, game: { champ: "Lulu", items: [2530, 6617, 124011], enemies: [], level: 11 }, taken: [3163, 1388] } as never);
    const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => ownedId(itemId(x.icon ?? "")));
    const p = at();
    expect(ids(p)).toContain(6621);
    expect(ids(p)).not.toContain(6616);
    expect(p.rules).toContain("holderKeptSlot");
    RULES.holderKeptSlot.on = false;
    try { expect(ids(at())).not.toContain(6621); } finally { RULES.holderKeptSlot.on = true; }
  }, 120_000);

  it("a counter still gets a slot once the whole path is core (swapCoreFallback, every champion three items in)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const e = (champ: string, items: number[]) => ({ champ, items, level: 15 });
    const enemies = [e("Ornn", [3084, 3047, 3075, 3083]), e("Syndra", [6655, 3020, 4645, 3089]), e("Jinx", [3032, 3006, 3031, 3085]), e("Nautilus", [3084, 3111, 2502]), e("Soraka", [6617, 3158, 3504])];
    let seen = 0;
    for (const c of champs) {
      // three legendaries the path didn't plan first: its own later items
      const own = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: [] }, taken: [] }).path.map((x) => itemId(x.icon) % 10000).filter((i) => !k.boots.includes(i));
      const run = () => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: own.slice(-3), level: 15, t: 900, enemies }, taken: [] });
      const on = run();
      if (!on.rules.includes("swapCoreFallback")) continue;
      RULES.swapCoreFallback.on = false;
      try { if (on.swaps.filter((s) => s.replaces).length > run().swaps.filter((s) => s.replaces).length) seen++; } finally { RULES.swapCoreFallback.on = true; }
    }
    expect(seen).toBeGreaterThan(0);
  }, 120_000);

  it("an off-path buy pushes out the path's last unbought item, however many players finish the others (ownedOffPath: Lux)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // five items owned. Until 2026-12-25 the unbought item fewest players finish gave way (ownedDropLeast), which kept the
    // most popular item, not the best one: on recorded games its buyers won 7.6 +- 4.2 points less than the other pick's
    const e = (champ: string, items: number[]) => ({ champ, items, level: 18 });
    const game = { champ: "Lux", items: [3118, 3020, 4628, 3089, 3135, 1058], level: 17, gold: 564, t: 1080, dead: false,
      allies: ["Yunara", "Chogath", "Evelynn", "Rakan"].map((c) => ({ champ: c, level: 17 })),
      enemies: [e("Karma", [6617, 3158, 6620, 2524, 4005, 6032]), e("Shaco", [2503, 3158, 6653, 3916, 3089, 1058]), e("Yone", [3184, 3006, 3153, 3031, 6665, 6333]),
        e("MissFortune", [6676, 3031, 6696, 3006, 3072]), e("Ryze", [3020, 6657, 3089, 123430, 4630])] };
    const p = plan({ champ: champs.find((x) => x.id === "Lux")!, kinds: k, picks: p0, fit: null, game, taken: [2008, 1390, 2018, 1388] });
    const path = p.path.map((x) => itemId(x.icon) % 10000);
    expect(path).toHaveLength(6);
    expect(path).toEqual(expect.arrayContaining([3118, 3020, 4628, 3089, 3135]));
    expect(p.next.map((x) => itemId(x.icon) % 10000)).toEqual([path[5]]);
    expect(p.rules).toContain("ownedOffPath");
  }, 60_000);

  it("a held converter swaps planned boots for boots it makes strictly better (converterBeats: Purist - Caster)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico's Sona 2026-12-11: with Purist - Caster, Berserker's Greaves give 19.5 ability haste against Ionian Boots' 10
    const game = (champ: string, items: number[] = []) => ({ champ, items, level: 9, gold: 500, t: 600, dead: false });
    const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => itemId(x.icon) % 10000);
    const ionian = champs.filter((c) => (c.items ?? []).some((it) => itemId(it.icon) % 10000 === 3158));
    expect(ionian.length).toBeGreaterThan(5);
    let checked = 0;
    for (const c of ionian.slice(0, 12)) {
      const base = plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [] });
      if (!ids(base).includes(3158)) continue;
      checked++;
      const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [2018] });
      expect(ids(p), c.id).toContain(3006);
      expect(ids(p), c.id).not.toContain(3158);
      expect(p.rules).toContain("converterBeats");
      expect(p.why[ids(p).indexOf(3006)]).toMatch(/19\.5 ability haste instead of Ionian Boots of Lucidity's 10 ability haste \(gives up 10 summoner spell haste, costs 200 gold more\)/);
      // owned Ionian Boots stay (selling is the sell tips' call)
      expect(ids(plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id, [3158]), taken: [2018] }))).toContain(3158);
    }
    expect(checked).toBeGreaterThan(5);
    // other boots aren't beaten (Sorcerer's Shoes keep their pen)
    const sorc = champs.find((c) => (c.items ?? []).some((it) => itemId(it.icon) % 10000 === 3020))!;
    expect(plan({ champ: sorc, kinds: k, picks: p0, fit: null, game: game(sorc.id), taken: [2018] }).rules).not.toContain("converterBeats");
  }, 60_000);

  it("augment cards follow the planned build style (styleAugShift, Projected; off since 2026-12-24)", async () => {
    const p0 = (await picksJSON()) as Picks;
    // off: held out, the simulator's style shift picked worse cards than leaving it out (ownedItemAugments has real rows)
    expect(RULES.styleAugShift.on).toBe(false);
    {
      const [ck0, styles0] = Object.entries(STYLE_AUG_SHIFT)[0];
      const alias0 = Object.keys(p0.champions).find((a) => a.toLowerCase().replace(/[^a-z]/g, "") === ck0)!;
      expect(rankAugments(p0, alias0, [], { style: Object.keys(styles0)[0] }).every((r) => !r.styled)).toBe(true);
    }
    RULES.styleAugShift.on = true;
    try {
    // Nico 2026-12-11, enchanter Lux: card "Yes, by planned style"
    const [ck, styles] = Object.entries(STYLE_AUG_SHIFT)[0];
    const [style, shifts] = Object.entries(styles)[0];
    const alias = Object.keys(p0.champions).find((a) => a.toLowerCase().replace(/[^a-z]/g, "") === ck)!;
    const base = rankAugments(p0, alias, []);
    const styled = rankAugments(p0, alias, [], { style });
    let checked = 0;
    for (const [id, pts] of Object.entries(shifts)) {
      const a = base.find((r) => r.id === Number(id)), b = styled.find((r) => r.id === Number(id));
      if (!a || !b) continue;
      checked++;
      expect(b.styled).toBe(pts);
      expect(b.score - a.score).toBeCloseTo(pts, 6);
    }
    expect(checked).toBeGreaterThan(0);
    // the default style (the champion's first build) adds nothing
    const first = p0.builds?.[alias]?.[0]?.[0];
    if (first) expect(rankAugments(p0, alias, [], { style: first }).every((r) => !r.styled)).toBe(true);
    } finally {
      RULES.styleAugShift.on = false;
    }
  }, 60_000);

  it("Weapon of Destiny's card moves by the bound Legendary's points, and no other card does (destinyBound)", async () => {
    const p0 = (await picksJSON()) as Picks;
    const base = rankAugments(p0, "Zeri", []);
    const bound = rankAugments(p0, "Zeri", [], { destinyBound: -4.8 });
    const wod = (r: typeof base) => r.find((x) => x.id === WEAPON_OF_DESTINY)!;
    expect(wod(base)).toBeDefined();
    expect(wod(bound).score - wod(base).score).toBeCloseTo(-4.8, 6);
    expect(wod(bound).bound).toBe(-4.8);
    for (const a of base) if (a.id !== WEAPON_OF_DESTINY) expect(bound.find((r) => r.id === a.id)!.score).toBe(a.score);
    }, 30_000);

  it("True Damage's Stat Anvils shift augment cards once the headliner is known (headlinerAnvils)", async () => {
    const p0 = (await picksJSON()) as Picks;
    // Nico 2026-12-22: "True Damage provides anvils making stat conversion augments more valuable including protein shake"
    const alias = Object.keys(p0.champions).find((a) => a === "Sona")!;
    const base = rankAugments(p0, alias, []);
    const td = rankAugments(p0, alias, [], { headliner: "True Damage" });
    const other = rankAugments(p0, alias, [], { headliner: "K/DA" });
    let checked = 0;
    for (const a of base) {
      const b = td.find((r) => r.id === a.id)!;
      const pts = TRUE_DAMAGE_ANVILS[String(a.id)] ?? 0;
      expect(b.score - a.score).toBeCloseTo(pts, 6);
      expect(b.anvils ?? 0).toBe(pts);
      if (pts) checked++;
    }
    expect(checked).toBeGreaterThan(3);
    expect(TRUE_DAMAGE_ANVILS["1324"]).toBeGreaterThan(0); // Protein Shake
    // other headliners add nothing
    expect(other.every((r) => !r.anvils)).toBe(true);
  }, 60_000);

  it("the simulator tier of converterBeats swaps boots only for its champions (Projected)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico's card 2026-12-11 "Ship the 5": e.g. Armored Impact (3049) on Leona and Braum, Plated Steelcaps over Mercury's
    const game = (champ: string) => ({ champ, items: [], level: 9, gold: 500, t: 600, dead: false });
    const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => itemId(x.icon) % 10000);
    let checked = 0;
    for (const row of CONVERTER_BEATS.filter((r) => r.champions && r.source !== "converter_waste")) {
      expect(row.why).toMatch(/Projected\.$/);
      for (const id of row.champions!) {
        const c = champs.find((x) => x.id.toLowerCase().replace(/[^a-z]/g, "") === id);
        if (!c) continue;
        if (!ids(plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [] })).includes(row.replaces)) continue;
        checked++;
        const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [row.augment] });
        expect(ids(p), c.id).toContain(row.by);
        expect(ids(p), c.id).not.toContain(row.replaces);
        expect(p.why[ids(p).indexOf(row.by)]).toBe(row.why);
      }
      // another champion planning the same boots keeps them
      const other = champs.find((c) => !row.champions!.includes(c.id.toLowerCase().replace(/[^a-z]/g, ""))
        && ids(plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [] })).includes(row.replaces));
      // (with augmentCloseCall off: real games may still change them, Darius with Armored Impact)
      RULES.augmentCloseCall.on = false;
      try {
        if (other) expect(ids(plan({ champ: other, kinds: k, picks: p0, fit: null, game: game(other.id), taken: [row.augment] }))).toContain(row.replaces);
      } finally { RULES.augmentCloseCall.on = true; }
    }
    expect(checked).toBeGreaterThan(0);
  }, 60_000);

  it("after a converter switch, an item whose scaling the augment zeroes gives way where the simulator clearly favors another (converterBeats, Projected)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico 2026-12-13, Vayne with escAPADe was sent to Nashor's Tooth, whose on-hit ability power ratio the conversion
    // zeroes; card "Yes, by simulator": e.g. Liandry's Torment takes its place on Vayne's switched path
    const game = (champ: string) => ({ champ, items: [], level: 11, gold: 0, t: 600, dead: false });
    const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => itemId(x.icon) % 10000);
    const rows = CONVERTER_BEATS.filter((r) => r.source === "converter_waste");
    expect(rows.length).toBeGreaterThan(0);
    let checked = 0;
    for (const row of rows) {
      expect(row.why).toMatch(/scaling the augment zeroes.*Projected\.$/);
      for (const id of row.champions!) {
        const c = champs.find((x) => x.id.toLowerCase().replace(/[^a-z]/g, "") === id);
        if (!c) continue;
        // Nico 2026-12-13: only items the champion's own players build ("Liandry in Vayne is waste for her kit")
        expect((c.bought ?? []).some(([b]) => b % 10000 === row.by % 10000), `${c.id} builds ${row.by}`).toBe(true);
        const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: game(c.id), taken: [row.augment] });
        // a stats update can re-plan the switched path without the item (Cassiopeia's Death's Dance, 12-14 stats)
        if (!p.switched || (!ids(p).includes(row.replaces) && !ids(p).includes(row.by))) continue;
        checked++;
        expect(ids(p), c.id).toContain(row.by);
        expect(ids(p), c.id).not.toContain(row.replaces);
        expect(p.why[ids(p).indexOf(row.by)]).toBe(row.why);
        expect(p.rules).toContain("converterBeats");
      }
    }
    expect(checked).toBeGreaterThan(0);
    // the winner already bought: its first confirmed alternate takes the place (Vayne who owns Lord Dominik's Regards
    // had Nashor's Tooth back as her 6th item)
    let alts = 0;
    for (const row of rows.filter((r) => r.alts?.length)) for (const id of row.champions!) {
      const c = champs.find((x) => x.id.toLowerCase().replace(/[^a-z]/g, "") === id);
      if (!c) continue;
      const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { ...game(c.id), items: [row.by] }, taken: [row.augment] });
      // owning the winner can re-plan the rest; only paths that still hold the beaten item's place count
      if (!p.switched || (!ids(p).includes(row.replaces) && !ids(p).includes(row.alts![0].by))) continue;
      alts++;
      expect((c.bought ?? []).some(([b]) => b % 10000 === row.alts![0].by % 10000)).toBe(true);
      expect(ids(p), c.id).not.toContain(row.replaces);
      expect(ids(p), c.id).toContain(row.alts![0].by);
      expect(p.why[ids(p).indexOf(row.alts![0].by)]).toBe(row.alts![0].why);
    }
    expect(alts).toBeGreaterThan(0);
    const vayne = champs.find((x) => x.id === "Vayne")!;
    const v = plan({ champ: vayne, kinds: k, picks: p0, fit: null, game: game("Vayne"), taken: [1206] });
    if (v.switched) expect(ids(v)).not.toContain(3115);
  }, 60_000);

  it("an owned item in an earlier later-slot doesn't skip the full path's pick for good (laterPicks: Morgana's Rabadon's)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico's Morgana game 2026-12-06: Shadowflame bought for the 4th legendary, then the 6th became the full path's
    // 6th (Cryptbloom) and its 5th, Rabadon's Deathcap, left the path; he bought Rabadon's next
    const p = plan({ champ: champs.find((x) => x.id === "Morgana")!, kinds: k, picks: p0, fit: null,
      game: { champ: "Morgana", items: [2503, 6653, 3116, 4645, 3020], level: 16, gold: 500, t: 1062, dead: false }, taken: [] });
    expect(p.path.map((x) => itemId(x.icon) % 10000)).toContain(3089);
    expect(p.next.map((x) => itemId(x.icon) % 10000)[0]).toBe(3089);
  }, 60_000);

  it("Enchanting Butterflies puts heal and shield power items in place of utility items without it (augmentOpens, opensLaterSlot)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Nico 2026-12-07 (Yuumi game, card "Yes, marked Projected"): each volley scales with heal and shield power, so his
    // Mikael's Blessing beat the app's 6th item, Shurelya's Battlesong
    const ids = (c: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === c)!, kinds: k, picks: p0, fit: null,
      game: { champ: c, items: [], level: 9, gold: 0, t: 500, dead: false }, taken }).path.map((x) => itemId(x.icon) % 10000);
    // since the 12-08 stats Yuumi's own path already holds a heal and shield power item with no Shurelya's (Mikael's
    // Blessing, then since 2026-12-11 Echoes of Helia: a card slot swap, Nico's card "Swap when real + sim agree"; since
    // the 12-12 stats Dawncore, Ardent Censer and Staff of Flowing Water, the items the volleys' openings name)
    const hsp = new Set([3222, 6620, ...Object.values((AUGMENT_OPENS["3163"] ?? {}) as Record<string, { item: number; alts: number[] }>).flatMap((o) => [o.item, ...o.alts]).map((x) => x % 10000)]);
    // Since the 12-16 stats Yuumi's own path plans three of them (Dawncore, Ardent Censer, Staff of Flowing Water) with
    // Shurelya's Battlesong 6th; she has no opening of her own, so the augment leaves that path as it is (see below)
    const yuumi = ids("Yuumi", [3163]);
    expect(yuumi.filter((i) => hsp.has(i)).length).toBeGreaterThanOrEqual(2);
    expect(yuumi.findIndex((i) => hsp.has(i))).toBeLessThan(yuumi.includes(2065) ? yuumi.indexOf(2065) : 6);
    // Each opening is tied to the utility item it beat on the path it was tested on (vs). Where that item is on the
    // champion's path today it gives way to the heal and shield power item, in its slot, and the path keeps six items;
    // where today's path no longer plans it the opening changes nothing. (16.24's first day: Renata's 5th item became
    // Moonstone Renewer and Nami's Dawncore, so neither path has its vs item; on 16.23 both swapped. Since the 12-18
    // stats Senna's own path already plans her opening's item, Moonstone Renewer, beside its vs item Echoes of Helia, a
    // heal and shield power item itself: nothing is left to swap in, so the path keeps the same six items. Since the
    // 12-23 stats her path holds two of the opening's alternatives instead, Dawncore and Staff of Flowing Water, beside
    // Echoes of Helia: the engine counts the opening as planned when its item or any alternative is on the path.)
    // augmentCloseCall is off here, to see the openings alone: since each champion's own results count there, it gives
    // Yuumi Echoes of Helia for Ardent Censer (62.3% against 59.7% beside this augment on 16.24, the same on 16.23).
    // holderItems is off for the same reason: since the 12-27 stats Senna's own path plans Ardent Censer, and the items
    // her holders adopt put Dawncore in its place.
    const opens = (AUGMENT_OPENS["3163"] ?? {}) as Record<string, { item: number; vs: number; alts: number[] }>;
    expect(Object.keys(opens).length).toBeGreaterThan(0);
    RULES.augmentCloseCall.on = RULES.holderItems.on = false;
    try { for (const [key, o] of Object.entries(opens)) {
      const c = champs.find((x) => x.id.toLowerCase() === key)!.id;
      const base = ids(c, []), held = ids(c, [3163]);
      expect(held, c).toHaveLength(6);
      const ownItems = [o.item, ...o.alts].map((x) => x % 10000);
      if (ownItems.some((i) => base.includes(i)) && hsp.has(o.vs % 10000)) expect([...held].sort(), c).toEqual([...base].sort());
      else if (base.includes(o.vs % 10000)) {
        expect(held, c).not.toContain(o.vs % 10000);
        expect(held.some((i) => ownItems.includes(i)), c).toBe(true);
      } else expect(held, c).toEqual(base);
    } } finally { RULES.augmentCloseCall.on = RULES.holderItems.on = true; }
  }, 60_000);

  it("no sell tip on a support item of the champion's own enchanter style (sellMismatch: Senna's Moonstone Renewer)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const c = champs.find((x) => x.id === "Senna")!;
    // replay 2026-11-29 (engine 1.4.51): "Sell Moonstone Renewer for Whispering Circlet: it doesn't fit this build"
    const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: "Senna", items: [6617, 4011, 3158], gold: 1500, level: 13, t: 720 }, taken: [] });
    expect(p.tips.some((t) => t.kind === "sell" && t.item === 6617)).toBe(false);
  }, 60_000);

  it("two finished items of one damage type keep the rest of the path that type (stickToType: AP Miss Fortune)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const c = champs.find((x) => x.id === "MissFortune")!;
    const pure = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : ""; };
    // replay 2026-11-30 (engine 1.4.58): Liandry's and Luden's owned, then Lord Dominik's > Bloodthirster > Infinity Edge
    const game = { champ: "MissFortune", items: [6653, 6655, 1001], gold: 1500, level: 11, t: 480 };
    const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game, taken: [] });
    const open = p.path.map((x) => ownedId(itemId(x.icon))).filter((i) => ![6653, 6655].includes(i) && (k.recipes[String(i)]?.[1] ?? 0) >= 2000);
    expect(open.filter((i) => pure(i) === "ad")).toEqual([]);
    // the exceptions: ADAPt or escAPADe convert one type into the other, and Pandora's Box items are random
    for (const aug of [1206, 12317]) {
      const q = plan({ champ: c, kinds: k, picks: p0, fit: null, game, taken: [aug] });
      expect(q.rules).not.toContain("stickToType");
    }
  }, 60_000);

  it("an augment never adds a ranged-only item to a melee champion (kitFit: Double Tap -> Runaan's)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    expect(k.melee).toEqual(expect.arrayContaining(["Gangplank", "MasterYi", "Briar"]));
    expect(k.items["3085"]).toContain("ranged");
    const own = (c: OverlayChamp) => new Set([c, ...(c.builds ?? [])].flatMap((b) => [...(b?.items ?? []), ...(b?.rest ?? []), ...(b?.full ?? []), ...(b?.later ?? [])]).map((x) => itemId(x.icon)! % 220000));
    const hits: string[] = [];
    for (const c of champs.filter((x) => k.melee!.includes(x.id) && !own(x).has(3085)))
      for (const aug of [2010, 1029]) {
        const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: [] }, taken: [aug] });
        if (p.path.some((x) => itemId(x.icon)! % 220000 === 3085)) hits.push(`${c.id} ${aug}`);
      }
    expect(hits).toEqual([]);
  }, 60_000);

  it("ADAPt puts Manamune or Muramana into a mage's core only from the simulator's slot (augmentItemsEarly 2026-11-28, simConverterSlot 2026-12-06)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const magic = champs.filter((c) => (Object.entries(k.champions).find(([a]) => a.toLowerCase() === c.id.toLowerCase())?.[1] ?? 0) > 0.5);
    expect(magic.length).toBeGreaterThan(30);
    const hits: string[] = [];
    // The close item call is off here: it may bring Manamune in on real games (Warwick with ADAPt: Manamune +3.2 beside
    // Sundered Sky's +0.1, 2026-12-24), and this test is about the converter's own slot.
    const planOwnSlot = (c: OverlayChamp, aug: number) => {
      const was = RULES.augmentCloseCall.on;
      RULES.augmentCloseCall.on = false;
      try {
        return plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: [] }, taken: [aug] });
      } finally { RULES.augmentCloseCall.on = was; }
    };
    for (const c of magic) for (const aug of [1205, 205]) {
      const p = planOwnSlot(c, aug);
      const own = new Set([c, ...(c.builds ?? [])].flatMap((b) => [...(b?.items ?? []), ...(b?.rest ?? [])]).map((x) => itemId(x.icon)));
      // only where the champion's own build doesn't already have it, and with ADAPt not before the slot from which the
      // simulator says it pays (Nico chose to follow the simulator for ADAPt, 2026-12-06)
      const legs = p.path.filter((x) => !(k.boots ?? []).includes(itemId(x.icon)!));
      for (const [j, x] of legs.entries()) {
        const id = itemId(x.icon)!;
        if (![3004, 3042].includes(id) || own.has(id) || !p.path.slice(0, p.coreLen).includes(x)) continue;
        const slot = aug === 1205 ? CONVERTER_TIMING["1205"]?.[c.id.toLowerCase()]?.["3004"]?.slot : null;
        // or a holders' swap to it that is worth at least the weakest other item left in the core (itemWorth, 2026-12-25)
        const worth = (i: number) => itemWorth(c.id, [aug], i);
        const others = p.path.slice(0, p.coreLen).map((y) => itemId(y.icon)!).filter((i) => i !== id).flatMap((i) => worth(i) ?? []);
        const pays = p.swaps.some((s) => s.kind === "augment" && itemId(s.item.icon) === id) && (worth(id) ?? -99) >= Math.min(...others);
        if (!pays && (!slot || j + 1 < slot)) hits.push(`${c.id} ${aug}`);
      }
    }
    expect(hits).toEqual([]);
  }, 60_000);

  it("an augment whose number grows with a stat moves its item into the core only when its holders build it earlier (leanIn, augmentItemsEarly)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const lich = Object.entries(LEAN_IN).find(([, v]) => v.name === "Lich Brain")!;
    expect(lich[1].scaling).toBe(true);
    for (const id of ["Lux", "Ahri"]) {
      const p = plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken: [Number(lich[0])] });
      // Lich Brain holders finish Riftmaker more but not earlier (early z -0.3): it isn't pushed into the core
      // (it was until 2026-11-28; Nico: no item enters the path unless it improves the build at that point)
      expect(p.path.slice(0, p.coreLen).map((x) => itemId(x.icon))).not.toContain(4633);
      // held back by the holders' early bar, or (augmentRealGate) by the champion's own real games where Riftmaker is
      // clearly below its average item (Lux: -1.7 +- 0.5)
      const rift = itemScore(id, 4633);
      expect(p.rules.includes("augmentItemsEarly") || (!!rift && rift.score + 2 * rift.se < 0)).toBe(true);
    }
    // pairs that did clearly worse are out of every pull
    for (const [a, v] of Object.entries(LEAN_IN)) for (const i of v.blocked) expect(AUGMENT_SHIFT[a]?.[String(i)]).toBeUndefined();
  }, 30_000);

  it("a pair that did worse only vs squishy teams keeps its pull vs 2+ enemy frontliners (Dual Wield -> BotRK)", () => {
    const dw = Object.entries(LEAN_IN).find(([a, v]) => v.name === "Dual Wield" && v.blockedVsSquishy?.includes(3153) && a === "1225")!;
    expect(dw).toBeDefined();
    const f: Fit = { champions: { ...fit.champions, Leona: [0, ["Vanguard"]], Ornn: [0, ["Vanguard"]] } };
    plan({ champ, kinds, picks, fit: f, game: game(["Lux", "Brand"]), taken: [] });
    expect(AUGMENT_SHIFT[dw[0]]?.["3153"]).toBeUndefined();
    plan({ champ, kinds, picks, fit: f, game: game(["Leona", "Ornn"]), taken: [] });
    expect(AUGMENT_SHIFT[dw[0]]?.["3153"]).toBeDefined();
  });

  it("a headliner that feeds one situation lights that item as a pointer, not a swap (headlinerItems)", () => {
    const p = plan({ champ, kinds, picks, fit, game: game([], { headliner: "Cafe Cuties" }), taken: [] });
    expect(p.pointers.map((x) => itemId(x.item.icon))).toEqual([3003]);
    expect(p.swaps).toEqual([]);
    expect(plan({ champ, kinds, picks, fit, game: game([]), taken: [] }).pointers).toEqual([]);
  });

  it("the items most of a champion's players keep are listed for the site's build cards (mustHave)", () => {
    const must = mustHave("Aphelios");
    expect([...must]).toEqual(expect.arrayContaining([6676, 3031]));
    expect(mustHave("Irelia").has(3153)).toBe(true);
  });

  it("lights penetration and %-health picks when the enemy team is unusually tanky (breakpoints)", () => {
    const squishy = ["Lux", "Jinx", "Ahri", "Zed", "Ezreal"].map((c) => ({ champ: c, items: [3089, 3031], level: 14 }));
    const tanky = ["Ornn", "Malphite", "Rammus", "Sion", "Leona"].map((c) => ({ champ: c, items: [3075, 3143, 3110], level: 14 }));
    const known = new Set([3036, 3153, 3135]);
    const ad = (e: typeof squishy) => breakpoints(e, 14, false, known, new Set([1084]));
    expect(ad(squishy).filter((b) => b.passed)).toEqual([]);
    const lit = ad(tanky).filter((b) => b.passed).map((b) => [b.id, b.stat]);
    expect(lit).toEqual(expect.arrayContaining([[3036, "armor"]]));
    expect(ad(tanky).some((b) => b.id === 1084)).toBe(false); // augments stay off until data shows a clear edge (Nico 2026-11-25)
    expect(ad(tanky).some((b) => b.id === 3135)).toBe(false); // Void Staff is for AP champions
    // Firebrand isn't lit either, even vs a high-health team
    const beefy = ["Ornn", "Malphite", "Sion", "ChoGath", "Leona"].map((c) => ({ champ: c, items: [3083, 3084, 2502], level: 14 }));
    expect(breakpoints(beefy, 14, false, known, new Set([1036])).some((b) => b.id === 1036)).toBe(false);
    // the plan carries them
    const p = plan({ champ: { ...champ, situational: [...champ.situational!, item(3036)] }, kinds, picks, fit, game: { ...game([]), enemies: tanky }, taken: [] });
    expect(p.breakpoints.some((b) => b.id === 3036 && b.passed)).toBe(true);
  });

  it("a switched build's max-first ability takes the top Pentakill Empower (pentakillBuild)", () => {
    const p: Picks = { ...picks, augments: { ...picks.augments, 3170: ["HEAVY", "silver"], 3171: ["POWER", "silver"], 3172: ["THRASH", "silver"] }, champions: { Ashe: [[3170, 0.52], [3171, 0.5], [3172, 0.48]] }, pairs: {} };
    const top = (empower?: string) => rankAugments(p, "Ashe", [], { empower }).filter((a) => a.id >= 3170 && a.id <= 3172)[0].id;
    expect(top()).toBe(3170); // the real-game ranking for the usual build
    expect(top("W")).toBe(3171); // AP Ashe maxes W first
    expect(top("Q")).toBe(3170);
    expect(plan({ champ, kinds, picks, fit, game: game([]), taken: [] }).empower).toBeNull(); // usual build: data pick stands
  });

  it("a frontliner pledges Knight's Vow to the ally who deals the most damage, with 2+ enemy frontliners (vowPartner)", () => {
    const f: Fit = { champions: { ...fit.champions, Braum: [0, ["Warden"]], Leona: [0, ["Vanguard"]], Ornn: [0, ["Vanguard"]], Vayne: [0, ["Marksman"]] } };
    // shares of team damage (real games): the pick is by damage dealt, not a list of champions
    const k2 = { ...kinds, recipes: { ...kinds.recipes, "3109": ["Knight's Vow", 2300, []] }, dealt: { Lux: 0.24, Vayne: 0.27, Brand: 0.19, Janna: 0.08 } } as Kinds;
    // Braum on a tank path (magic resist and armor legendaries): a frontliner by what he builds, not his class
    const tank = { ...champ, id: "Braum", items: [item(3006), item(3065), item(3075)], laterSlots: [] };
    const vow = (allies: string[], enemies: string[], me: Parameters<typeof plan>[0]["champ"] = tank, enemyItems: Record<string, number[]> = {}) => {
      const g = game(enemies);
      return plan({ champ: me, kinds: k2, picks, fit: f, game: { ...g, enemies: g.enemies?.map((e) => ({ ...e, items: enemyItems[e.champ] ?? e.items })), champ: "Braum", allies: allies.map((c) => ({ champ: c, level: 10 })) }, taken: [] }).swaps.filter((s) => itemId(s.item.icon) === 3109);
    };
    expect(vow(["Lux", "Vayne"], ["Leona", "Ornn"])).toEqual([expect.objectContaining({ kind: "kit", why: expect.stringContaining("Vayne") })]);
    expect(vow(["Janna", "Lux"], ["Leona", "Ornn"])).toEqual([expect.objectContaining({ why: expect.stringContaining("Lux") })]);
    expect(vow(["Lux", "Vayne"], ["Leona", "Lux"])).toEqual([]); // one frontliner
    expect(vow(["Janna", "Brand"], ["Leona", "Ornn"])).toEqual([]); // no ally above an even fifth of the damage
    // Nico 2026-12-11 (no class generalizations): a crit Braum isn't a frontliner, and an enemy Leona who built damage
    // isn't one either; enemies with no legendary yet still count by class
    expect(vow(["Lux", "Vayne"], ["Leona", "Ornn"], { ...champ, id: "Braum" })).toEqual([]);
    expect(vow(["Lux", "Vayne"], ["Leona", "Ornn"], tank, { Leona: [3031, 3046] })).toEqual([]);
    expect(vow(["Lux", "Vayne"], ["Leona", "Ornn"], tank, { Leona: [3075] })).toHaveLength(1);
  });

  it("a crit item past 100% gives way only where the swap gains, even beyond its own slot's options (critCapAhead + critOvercapWorth: Jinx, Sivir, Yunara)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const jinx = champs.find((x) => x.id === "Jinx")!;
    const path = (taken: number[], stats?: number[]) => plan({ champ: jinx, kinds: k, picks: p0, fit: null, game: { champ: "Jinx", items: [], ...(stats ? { stats } : {}) }, taken });
    const crit = (ids: number[]) => ids.filter((i) => (k.items[String(i)] ?? []).includes("crit")).length;
    const base = path([]).path.map((x) => itemId(x.icon));
    const capped = path([1047], [0.5]);
    const ids = capped.path.map((x) => itemId(x.icon));
    // It's Critical's 50% plus four crit items would be 150%, but each of Jinx's crit items beats its best swap there
    // in the simulator (crit-overcap.json), so she keeps them all
    expect(capped.rules).toContain("critOvercapWorth");
    expect(crit(ids)).toBe(crit(base));
    // (every crit item of her path stays; her card core is Yun Tal + Runaan's + Infinity Edge since the play-rate balance swap)
    expect(ids).toEqual(expect.arrayContaining(base.filter((i) => (k.items[String(i)] ?? []).includes("crit"))));
    // Sivir: Navori past 100% gives way to Kraken Slayer only where the swap keeps burst and time alive (Nico 2026-11-29:
    // items count for more than damage per second). On the 30 Hz tick with the casters' own attack rates (2026-11-30
    // rerun) Kraken Slayer gains 13.1% and now keeps both within 1%, so the swap is made; before, it lost burst and
    // Navori stayed.
    const sivir = champs.find((x) => x.id === "Sivir")!;
    const sp = (taken: number[], stats?: number[]) => plan({ champ: sivir, kinds: k, picks: p0, fit: null, game: { champ: "Sivir", items: [], ...(stats ? { stats } : {}) }, taken });
    const sBase = sp([]).path.map((x) => itemId(x.icon)), sCap = sp([1047], [0.5]);
    // (since the 2026-12-04 play-rate balance swap her card has Yun Tal for Navori, so the crit item that gives way is
    // Infinity Edge: Kraken Slayer +2.0% for it in crit-overcap.json, keeping burst and time alive)
    const gives = sBase.includes(6675) ? 6675 : 3031;
    expect(sBase).toContain(gives);
    expect(sCap.path.map((x) => itemId(x.icon))).not.toContain(gives);
    expect(sCap.path.map((x) => itemId(x.icon))).toContain(6672);
    expect(sCap.rules).toContain("critOvercapWorth");
    // Every crit item competes, not only the last (Nico 2026-11-28): Zeri's Runaan's (3rd) gives way to Blade of the
    // Ruined King while Infinity Edge and the card's other crit items after it stay (Yunara was this case until the
    // 2026-12-24 card swaps put Hexoptics C44 in her Runaan's place, research/card-slots/new-swaps; Zeri's card has
    // Hexoptics for Lord Dominik's since then)
    const zeri = champs.find((x) => x.id === "Zeri")!;
    const zp = (taken: number[], stats?: number[]) => plan({ champ: zeri, kinds: k, picks: p0, fit: null, game: { champ: "Zeri", items: [], ...(stats ? { stats } : {}) }, taken }).path.map((x) => itemId(x.icon));
    const yBase = zp([]), yCap = zp([1047], [0.5]);
    expect(yBase).toContain(3085);
    expect(yCap).not.toContain(3085);
    const yCrit = yBase.filter((i) => i !== 3085 && (k.items[String(i)] ?? []).includes("crit"));
    expect(yCrit).toContain(3031);
    expect(yBase.indexOf(3085)).toBeLessThan(yBase.indexOf(3031));
    expect(yCap).toEqual(expect.arrayContaining([3153, ...yCrit]));
  }, 30_000);

  it("Aurora with Ethereal Weapon follows the generic rules, no owner pick: Lich Bane, not Nashor's Tooth (Nico 2026-11-30)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const aurora = champs.find((x) => x.id === "Aurora")!;
    const go = (taken: number[]) => plan({ champ: aurora, kinds: k, picks: p0, fit: null, game: { champ: "Aurora", items: [] }, taken });
    const path = (taken: number[]) => go(taken).path.map((x) => itemId(x.icon));
    // Ethereal Weapon's holders build Nashor's more but not earlier (augmentItemsEarly), and the simulator's gain for it on
    // her (+5.0) would not count anyway: her simulated kit falls short of her real damage share, so it comes from too
    // many basic attacks (simKitShort), and her players don't list it. The owner pick that placed it is gone.
    expect(path([1029])).not.toContain(3115);
    expect(path([1029])).toContain(3100);
    expect(go([1029]).rules).toContain("augmentItemsEarly");
    expect(path([1029])).not.toContain(2510); // not Dusk and Dawn
  }, 30_000);

  it("an augment's swap keeps the champion's own item of its limit group when the augment pulls both (clashSwapPull: Gwen's Dusk and Dawn with Ethereal Weapon)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const go = (id: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken });
    const path = (id: string, taken: number[]) => go(id, taken).path.map((x) => itemId(x.icon));
    // Ethereal Weapon pulls Lich Bane (+12.1 pts) and Dusk and Dawn (+8.7) both; Gwen's own Dusk and Dawn stays
    expect(path("Gwen", [])).toContain(2510);
    expect(path("Gwen", [1029])).toContain(2510);
    expect(path("Gwen", [1029])).not.toContain(3100);
    expect(go("Gwen", [1029]).rules).toContain("clashSwapPull");
    // a mage whose builds don't list Dusk and Dawn still takes Lich Bane (Aurora, above)
    expect(path("Aurora", [1029])).toContain(3100);
  }, 30_000);

  it("an augment opening that names a turned form opens the item you buy (Juiced: Muramana -> Manamune on Corki)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const go = (id: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken });
    const path = (id: string, taken: number[]) => go(id, taken).path.map((x) => itemId(x.icon));
    // Corki, not Akshan: the opening is against the card's Infinity Edge (augment-opens.json "vs"), and since 2026-12-12
    // Akshan's card swaps Infinity Edge for Voltaic Cyclosword (card-slot-swaps.json, real data only)
    expect(AUGMENT_OPENS["2016"]?.corki?.item).toBe(3004);
    expect(path("Corki", [])).not.toContain(3004);
    expect(path("Corki", [2016])).toContain(3004);
    expect(go("Corki", [2016]).rules).toContain("augmentOpens");
  }, 30_000);

  it("Jeweled Gauntlet's Infinity Edge only goes to champions who buy crit (pairCritFit: Braum, Leona, Lulu)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const go = (id: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken });
    const ie = (id: string) => [...go(id, [1048]).path, ...go(id, [1048]).swaps.map((s) => s.item)].some((x) => itemId(x.icon) === 3031);
    for (const c of ["Braum", "Leona", "Lulu", "Shen"]) expect(ie(c)).toBe(false);
    // the rule is what keeps it out: with it off, the pooled pattern swaps Infinity Edge in on Braum
    RULES.pairCritFit.on = false;
    try { expect(ie("Braum")).toBe(true); } finally { RULES.pairCritFit.on = true; }
  }, 30_000);

  it("a style vote that can't make a plan doesn't block a niche build; owned boots and items stay in the new build", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const go = (id: string, items: number[], taken: number[]) => plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items }, taken });
    // replay: Ethereal Weapon's on-hit vote (Akshan has no on-hit build) used to block escAPADe's AP niche build. The
    // niche entry is the replay's (niche_builds.json 2026-11-24): the 2026-12-05 refresh drops it, Shadowflame's edge on
    // him falling to z 1.44 with more games, so the test carries it rather than lean on the live data.
    // (a champion with one style has no builds entry, so the fixture brings his crit main build of that day too)
    const akMain = (p0.builds?.Akshan ?? []).filter(([s]) => s !== "ap");
    const akNiche: Picks["builds"] = { ...p0.builds, Akshan: [...(akMain.length ? akMain : [["crit", 1, [3006], [6676, 3031, 3036], [3032, 3094, 3033, 3085, 2512]] as [string, number, number[], number[], number[]]]),
      ["ap", 0.0017, [3006], [2510, 4645, 6676], [3031, 3036, 3032, 3094, 3033], [1206, 1211, 1048, 1133, 2009, 1113]]] };
    const ak = plan({ champ: champs.find((x) => x.id === "Akshan")!, kinds: k, picks: { ...p0, builds: akNiche }, fit: null, game: { champ: "Akshan", items: [3153, 3006, 2510] }, taken: [1029, 1206, 1027] });
    expect(ak.switched?.style).toBe("AP");
    expect(ak.rules).toContain("nicheBuilds");
    // replay: Senna with Windspeaker's Blessing holding Ionian Boots, Ardent Censer and Staff of Flowing Water. Since the
    // 2026-11-27 data refresh Senna has an Enchanter tab of her own (no switch needed there), so she plays her crit tab,
    // the card the replay started from.
    const senna = champs.find((x) => x.id === "Senna")!;
    const crit = senna.builds!.find((b) => b.style === "crit")!;
    const se = plan({ champ: { ...senna, ...crit, id: "Senna", builds: senna.builds!.filter((b) => b.style !== "enchanter") } as OverlayChamp, kinds: k, picks: p0, fit: null, game: { champ: "Senna", items: [3070, 4011, 3158, 3504, 6616, 3114] }, taken: [2104, 1029, 2010, 1095] });
    expect(se.switched?.style).toBe("Enchanter");
    const p = se.path.map((x) => itemId(x.icon));
    for (const i of [3158, 3504, 6616]) expect(p).toContain(i);
    expect(p.filter((i) => k.boots.includes(i))).toEqual([3158]);
  }, 30_000);

  it("the path's unbought places follow Next's order (pathOrder)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    for (const [id, aug] of [["Ahri", 3150], ["Lux", 2018], ["Orianna", 1205]] as const) {
      const p = plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [] }, taken: [aug] });
      expect(itemId(p.path[0].icon)).toBe(itemId(p.next[0].icon));
      expect(new Set(p.path.map((x) => itemId(x.icon))).size).toBe(p.path.length);
    }
  }, 30_000);

  it("pushes back with a sell tip on one item of the other damage type, when selling buys the next item (sellMismatch)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const ori = champs.find((x) => x.id === "Orianna")!;
    const sell = (items: number[], gold: number, taken: number[] = []) =>
      plan({ champ: ori, kinds: k, picks: p0, fit: null, game: { champ: "Orianna", items, gold, t: 30 }, taken }).tips.filter((t) => t.kind === "sell");
    // a stray Infinity Edge after a path item (as a first legendary it re-plans instead: ownedReplan, AP Zeri)
    const first = itemId(ori.items!.find((it) => (k.recipes[itemId(it.icon)]?.[1] ?? 0) >= 2000 && !k.boots.includes(itemId(it.icon)))!.icon);
    expect(sell([3020, first, 3031], 3000)).toEqual([expect.objectContaining({ item: 3031 })]);
    // the path no longer shows the item the tip says to sell (replay audit: 346 moments showed both)
    const tipped = plan({ champ: ori, kinds: k, picks: p0, fit: null, game: { champ: "Orianna", items: [3020, first, 3031], gold: 3000, t: 30 }, taken: [] });
    expect(tipped.path.map((x) => ownedId(itemId(x.icon)))).not.toContain(3031);
    expect(sell([3020, first, 3031], 0)).toHaveLength(0); // 70% of Infinity Edge alone doesn't buy the next legendary
    // as a first legendary too: Orianna's players don't build AD (typeShare), so no switch, the sell tip stays
    expect(sell([3020, 3031], 3000)).toEqual([expect.objectContaining({ item: 3031 })]);
    expect(sell([3031], 3000, [1205])).toHaveLength(0); // ADAPt turns its AD into AP
    // a crit augment (Jeweled Gauntlet) makes a crit item work on the kit: no sell tip (replay: Kai'Sa told to sell IE)
    expect(sell([3020, first, 3031], 3000, [...CRIT_AUGMENTS].slice(0, 1))).toHaveLength(0);
    expect(sell([3089], 3000)).toHaveLength(0); // on-type item
  }, 30_000);

  it("finished boots you own are the path's boots (replay audit: Kalista with Berserker's was shown other boots)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    for (const id of ["Kalista", "Veigar", "Orianna"]) {
      const c = champs.find((x) => x.id === id)!;
      const pathBoots = (c.items ?? []).map((it) => itemId(it.icon)).find((i) => k.boots.includes(i));
      const other = k.boots.find((b) => b !== pathBoots && b !== 1001 && b !== 2422 && (k.recipes[b]?.[1] ?? 0) > 900)!;
      const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: id, items: [other], gold: 0, t: 300 }, taken: [] });
      const ids0 = p.path.map((x) => ownedId(itemId(x.icon)));
      expect(ids0, id).toContain(other);
      expect(ids0.filter((i) => k.boots.includes(i)), id).toHaveLength(1);
    }
  }, 30_000);

  it("every finished item you own stays in the path, and the path never asks for more than six (ownedOffPath)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const fin = (i: number) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(i);
    // 2026-11-27 archive replay cases: Draven with Edge of Night off the path, Sylas with Rod of Ages, Karma with a
    // Whispering Circlet her path names as Diadem of Songs
    for (const [id, items] of [["Draven", [1001, 3814, 6696, 6676, 3036]], ["Sylas", [6657, 3111, 4633, 3157]], ["Karma", [2003, 6617, 2526]]] as const) {
      const p = plan({ champ: champs.find((x) => x.id === id)!, kinds: k, picks: p0, fit: null, game: { champ: id, items: [...items] }, taken: [] });
      const path = p.path.map((x) => ownedId(itemId(x.icon)));
      for (const i of items.filter(fin)) expect(path, id).toContain(ownedId(i));
      expect(new Set(path).size, id).toBe(path.length);
      expect(path.filter((i) => fin(i)).length, id).toBeLessThanOrEqual(6);
    }
    // six finished items and no boots: the boots give way, nothing is left to buy
    const mf = plan({ champ: champs.find((x) => x.id === "Graves")!, kinds: k, picks: p0, fit: null, game: { champ: "Graves", items: [126697, 6676, 3031, 3036, 6696, 6695] }, taken: [] });
    expect(mf.next).toEqual([]);
  }, 30_000);

  it("a first-buy item is Next before any legendary, and shows first once bought (firstBuys, boughtFirst: Briar's Hubris)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const briar0 = champs.find((x) => x.id === "Briar")!;
    // her build that leads with Hubris (the card this replay started from was crit; since the 2026-12-05 stats update
    // her crit build leads with The Collector and Hubris leads her lethality build)
    const crit = briar0.builds!.find((b) => b.items?.[0] && itemId(b.items[0].icon) === 6697)!;
    const briar = { ...briar0, ...crit, id: "Briar" } as OverlayChamp;
    const at = (items: number[]) => plan({ champ: briar, kinds: k, picks: p0, fit: null, game: { champ: "Briar", items, gold: 3000 }, taken: [] });
    expect(itemId(at([]).next[0].icon)).toBe(6697);
    const bought = at([6697]);
    expect(itemId(bought.path[0].icon)).toBe(6697);
    // buying Hubris first doesn't pass over the card's next item (boots may come first, in the slot players buy them;
    // The Collector until the 2026-12-04 play-rate balance swap put Navori in its place)
    const after = at([]).path.map((x) => itemId(x.icon)).find((i) => i !== 6697 && !k.boots.includes(i));
    expect(after).toBeDefined();
    expect(bought.next.map((x) => itemId(x.icon)).find((i) => !k.boots.includes(i))).toBe(after);
    // the sets come from what items do (Data Dragon text), and the archive's buy order backs them up
    const slots = JSON.parse(readFileSync(new URL("../../../data/estimates/item_slots.json", import.meta.url), "utf8")) as { all: Record<string, number[]> };
    const dd = JSON.parse(readFileSync(new URL(`../../public/assets/dd/${(JSON.parse(readFileSync(new URL("../../public/assets/manifest.json", import.meta.url), "utf8")) as { ddragon_version: string }).ddragon_version}/data/en_US/item.json`, import.meta.url), "utf8")) as { data: Record<string, { name: string; description: string; gold: { total: number; purchasable: boolean }; maps?: Record<string, boolean> }> };
    const text = (i: number) => dd.data[String(i)].description.replace(/<[^>]+>/g, " ");
    const pen = Object.entries(dd.data).filter(([i, v]) => Number(i) < 100000 && v.maps?.["12"] !== false && v.gold.purchasable && v.gold.total >= 2200 && /\d+%\s+(Magic|Armor) Penetration/.test(v.description.replace(/<[^>]+>/g, " "))).map(([i]) => Number(i));
    const share = (i: number, n: number) => { const v = slots.all[String(i)]; const t = v.reduce((a, b) => a + b, 0); return v.slice(0, n).reduce((a, b) => a + b, 0) / t; };
    // resist shred items join where the archive agrees they come late (Bloodletter's yes; Black Cleaver, Malignance no)
    const shred = Object.entries(dd.data).filter(([i, v]) => Number(i) < 100000 && v.maps?.["12"] !== false && v.gold.purchasable && v.gold.total >= 2200 && /reduc\w*\s+(their|the target.s)?\s*(Magic Resist|Armor)/i.test(v.description.replace(/<[^>]+>/g, " "))).map(([i]) => Number(i)).filter((i) => share(i, 2) <= 0.1);
    expect([...LATE_BUYS].sort()).toEqual([...new Set([...pen, ...shred])].sort());
    // cap 11% (Nico card 2026-12-26 "Raise cap to 11%"): LDR sat at 10.07% after the 12-26 buy-slot refresh
    for (const i of LATE_BUYS) expect(share(i, 2)).toBeLessThanOrEqual(0.11);
    // growing items: the text says they grow, and 80%+ of buyers make them the first legendary
    expect(text(3084)).toMatch(/max Health/);
    expect(text(3032)).toMatch(/permanently/);
    expect(text(6657)).toMatch(/every 60 seconds/);
    expect(text(6697)).toMatch(/per champion killed/);
    for (const i of FIRST_BUYS) expect(share(i, 1)).toBeGreaterThanOrEqual(0.8);
  }, 30_000);

  it("an off-type projected opening needs a converter, or a %-health item vs a high-health team (opensType, hpCounters)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    type Foes = Parameters<typeof triggers>[2];
    const tanky: Foes = ["Ornn", "Malphite", "Rammus", "Sion", "Leona"].map((c) => ({ champ: c, items: [3083, 3084, 6665], level: 14 }));
    const squishy: Foes = ["Lux", "Brand", "Annie", "Jinx", "Ashe"].map((c) => ({ champ: c, items: [], level: 14 }));
    const run = (enemies: Foes) => plan({ champ: champs.find((x) => x.id === "Ekko")!, kinds: k, picks: p0, fit: null, game: { champ: "Ekko", items: [3020], level: 9, enemies }, taken: [1029] });
    // Ethereal Weapon's projected Blade of the Ruined King on AP Ekko: off his build's damage type, so left out...
    const off = run(squishy);
    expect(off.rules).toContain("opensType");
    expect(ids(off.path)).not.toContain(3153);
    // ...unless the enemy team passes the health breakpoint (Nico 2026-12-04: not restrictive)
    const on = run(tanky);
    expect(on.rules).not.toContain("opensType");
    expect(triggers(k, null, tanky)["Vs high health"]).toMatch(/^Enemy health heading for about \d+ \(tanky from \d+\)\.$/);
    expect(triggers(k, null, squishy)["Vs high health"]).toBe("");
  }, 30_000);

  it("pen or shred takes the slot the simulator favours: earlier vs a tanky team, later vs a squishy one (penSecond)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const tanks = ["Galio", "Malphite", "Ornn", "Sion", "Braum"].map((c) => ({ champ: c, items: [2504, 3065, 3075, 3143], level: 9 }));
    const squishy = ["Lux", "Ezreal", "Jinx", "Ahri", "Sona"].map((c) => ({ champ: c, items: [], level: 9 }));
    const PENS = [3135, 3137, 8010, 3036, 3033, 6694, 3302, 3071];
    const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
    const seen = { earlier: 0, later: 0, mr: 0, armor: 0 };
    for (const c of champs) {
      const at = (enemies: typeof tanks, items: number[] = []) => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items, enemies, level: 9 }, taken: [] });
      const legs = (p: ReturnType<typeof at>) => p.path.map((x) => ownedId(itemId(x.icon))).filter((i) => !k.boots.includes(i));
      for (const [team, items] of [[tanks, []], [squishy, []], [tanks, [3802, 1052, 1001]]] as const) {
        const p = at(team as typeof tanks, items as unknown as number[]);
        if (!p.rules.includes("penSecond")) continue;
        // the rule is only reported when the moved item is in the path (archive replay 2026-11-28, Heimerdinger)
        const i = p.path.findIndex((x) => PENS.includes(ownedId(itemId(x.icon))) && /simulator, estimated/.test(p.why[p.path.indexOf(x)]));
        expect(i, `${c.id}`).toBeGreaterThanOrEqual(0);
        const why = p.why[i];
        // it sits in the slot its reason names
        const named = [...why.matchAll(/(1st|2nd|3rd|4th|5th|6th)/g)].map((m) => m[1]).at(-1)!;
        expect(legs(p).indexOf(ownedId(itemId(p.path[i].icon))) + 1, `${c.id}: ${why}`).toBe(ORD.indexOf(named) + 1);
        seen[/only about/.test(why) ? "later" : "earlier"]++;
        seen[/armor/.test(why) ? "armor" : "mr"]++;
      }
    }
    expect(seen.earlier).toBeGreaterThan(0);
    expect(seen.mr).toBeGreaterThan(0);
    expect(seen.armor).toBeGreaterThan(0);
  }, 60_000);

  it("flat pen your augments add counts against the enemy's resist before a pen item moves earlier (augmentPen)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    expect(k.flatPen?.["6697"]).toEqual([18, 0]); // Hubris: 18 lethality from its own stat lines
    const tanks = ["Galio", "Malphite", "Ornn", "Sion", "Braum"].map((c) => ({ champ: c, items: [2504, 3065, 3075, 3143], level: 9 }));
    let earlier = 0, after = 0, named = 0;
    for (const c of champs) {
      const at = (stats?: number[]) => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: [], enemies: tanks, level: 9, ...(stats ? { stats } : {}) }, taken: [] });
      const was = at();
      if (!was.rules.includes("penSecond") || was.why.every((w) => !/beats your planned item/.test(w))) continue;
      earlier++;
      // Tooth Fairy-sized flat pen with no item giving it: the tanks' resist left is too low to move it earlier
      const now = at([0, 1, 0, 300, 300]);
      if (now.why.some((w) => /beats your planned item/.test(w))) after++;
      if (now.rules.includes("augmentPen")) named++;
      // an app that sends three stats changes nothing
      expect(at([0, 1, 0]).path.map((x) => x.icon)).toEqual(was.path.map((x) => x.icon));
    }
    expect(earlier).toBeGreaterThan(0);
    expect(after).toBe(0);
    expect(named).toBe(earlier);
  }, 60_000);

  it("an item an augment you hold rushes keeps Next over a held part's item that only answers the game (rushBeatsParts)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const c = champs.find((x) => x.id === "Irelia")!;
    // Irelia 2026-12-13: Steel Your Heart taken, Vampiric Scepter + Dagger held, a tanky team lights BotRK (vs high health)
    const enemies = [["Leona", [3084, 3070, 3111, 1028]], ["Urgot", [3084, 3083, 1001, 1036]], ["TwistedFate", [6655, 1001, 3100]], ["Yasuo", [1038, 3006, 6673, 1018]], ["Seraphine", [3118, 3147]]]
      .map(([champ, items]) => ({ champ: champ as string, items: items as number[], level: 8 }));
    const at = () => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: "Irelia", items: [3074, 1053, 1042, 1001], enemies, level: 8 }, taken: [2140, 1152] });
    const p = at();
    expect(p.rules).toContain("augmentRush");
    expect(p.rules).toContain("rushBeatsParts");
    expect(p.next.map((x) => ownedId(itemId(x.icon)))).toEqual([3084, 3153]);
    RULES.rushBeatsParts.on = false;
    try { expect(ownedId(itemId(at().next[0].icon))).toBe(3153); } finally { RULES.rushBeatsParts.on = true; }
  }, 60_000);

  it("penetration items (Void Staff...) wait until two legendaries are finished, on every champion (lateBuys: Shaco)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    expect(lateBuyOrder([3135, 3020, 3089, 4645], (i) => i, (i) => i === 3020)).toEqual([3089, 3020, 4645, 3135]);
    const bad: string[] = [];
    for (const c of champs) {
      const p = plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items: [] }, taken: [] });
      const legs = p.path.map((x) => ownedId(itemId(x.icon))).filter((i) => !k.boots.includes(i));
      if (legs.filter((i) => !LATE_BUYS.has(i)).length >= 2 && legs.slice(0, 2).some((i) => LATE_BUYS.has(i))) bad.push(`${c.id}: ${legs}`);
    }
    expect(bad).toEqual([]);
    // Shaco's AP build: Void Staff after Rabadon's, not 2nd
    const shaco = champs.find((x) => x.id === "Shaco")!;
    const ap = shaco.builds?.find((b) => b.style === "ap");
    if (ap) {
      const p = plan({ champ: { ...shaco, ...ap, id: "Shaco" } as OverlayChamp, kinds: k, picks: p0, fit: null, game: { champ: "Shaco", items: [2503] }, taken: [] });
      expect(itemId(p.next[0].icon)).not.toBe(3135);
    }
  }, 60_000);

  it("a second, different Tear item follows only once the first has turned (Nico 2026-11-27, Ryze)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const ryze0 = champs.find((x) => x.id === "Ryze")!;
    // Fimbulwinter as a later pick, whichever list the day's data puts it in (the 2026-11-28 refresh moved it to rest)
    const lists = [...(ryze0.items ?? []), ...(ryze0.rest ?? []), ...(ryze0.later ?? []), ...(ryze0.laterSlots ?? []).flatMap((x) => x.items)];
    // (or nowhere: the build-first path ends on boots, so it's added here as a later pick)
    const rod = lists.find((it) => ownedId(itemId(it.icon)) === 6657)!;
    const fimb = lists.find((it) => ownedId(itemId(it.icon)) === 3119) ?? { ...rod, name: "Winter's Approach", icon: (rod.icon ?? "").replace(/\d+(?=\.png)/, String(220000 + 3119)) };
    expect(ownedId(itemId(fimb.icon))).toBe(3119);
    const inPath = [...(ryze0.items ?? []), ...(ryze0.full ?? [])].some((it) => ownedId(itemId(it.icon)) === 3119);
    const full0 = (ryze0.full ?? []).filter((it) => ownedId(itemId(it.icon)) !== 3119);
    const ryze = inPath ? ryze0 : { ...ryze0, full: [full0[0], fimb, ...full0.slice(1)] };
    const at = (items: number[]) => plan({ champ: ryze, kinds: k, picks: p0, fit: null, game: { champ: "Ryze", items, gold: 3000 }, taken: [] });
    const tear = new Set([3003, 3004, 3119, 2526]);
    // Archangel's Staff still stacking: Fimbulwinter stays in the path but isn't Next
    const stacking = at([6657, 3008, 3003, 3110]);
    expect(stacking.path.map((x) => ownedId(itemId(x.icon)))).toEqual(expect.arrayContaining([3003, 3119]));
    expect(stacking.next.some((x) => tear.has(ownedId(itemId(x.icon))))).toBe(false);
    // once it turned into Seraph's Embrace, the second Tear item can be Next
    // (with the rest of the core bought, so it's the next open item)
    const core = (ryze.items ?? []).map((it) => ownedId(itemId(it.icon))).filter((i) => !tear.has(i) && i !== 3040);
    const turned = at([...new Set([...core, 3040, 3110])]);
    expect(turned.next.map((x) => ownedId(itemId(x.icon)))).toContain(3119);
    // never the same Tear item twice
    const ids2 = turned.path.map((x) => ownedId(itemId(x.icon)));
    expect(ids2.filter((i) => i === 3003)).toHaveLength(1);
  }, 30_000);

  it("a full inventory sells a stray part or starter before a finished item (shopTips)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const brand = champs.find((x) => x.id === "Brand")!;
    const sells = (items: number[], gold: number) => plan({ champ: brand, kinds: k, picks: p0, fit: null, game: { champ: "Brand", items, gold, t: 600 }, taken: [] }).tips.filter((t) => t.kind === "sell");
    // archive replay: Brand full with Oblivion Orb and Kindlegem and 11,249 gold got no tip (only 2,000+ items counted).
    // Since the 12-12 evening stats Brand's path holds Morellonomicon, which is built from both, so those two are parts
    // of his next item and the case uses parts nothing on his path is built from (Hextech Alternator, Caulfield's).
    const path = plan({ champ: brand, kinds: k, picks: p0, fit: null, game: { champ: "Brand", items: [], t: 600 }, taken: [] }).path.map((x) => itemId(x.icon));
    const partOfPath = (i: number) => path.some((p) => (k.recipes[String(p)]?.[2] ?? []).includes(i));
    expect([3145, 3133].some(partOfPath)).toBe(false);
    const full = sells([2503, 6653, 3158, 3116, 3145, 3133], 11000);
    expect(full).toHaveLength(1);
    expect([3145, 3133]).toContain(full[0].item);
    expect(full[0].text).toMatch(/^Inventory full: sell /);
    // a stray part goes before a finished item off the path
    expect(sells([2503, 6653, 3158, 3116, 3031, 3133], 11000)).toEqual([expect.objectContaining({ item: 3133 })]);
    // the Stat Bonus anvil takes no slot
    expect(sells([2503, 6653, 3158, 3116, 3133, 6032], 11000)).toEqual([]);
    // parts of an item still on the path are never sold for room: buying that item uses them
    if (path.includes(3165)) expect(sells([2503, 6653, 3158, 3116, 3916, 3067], 11000)).toEqual([]);
  }, 30_000);

  it("a sell tip counts what the shop really pays back: Doran's items 40%, not 70% (sellValue)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    expect(k.sells?.["1056"]).toBe(160); // Doran's Ring: 400 gold, sells for 160
    expect(k.sells?.["3177"]).toBeUndefined(); // Guardian's Blade: the usual 70% (665 of 950)
    const brand = champs.find((x) => x.id === "Brand")!;
    const at = (gold: number) => plan({ champ: brand, kinds: k, picks: p0, fit: null, game: { champ: "Brand", items: [2503, 6653, 3158, 3116, 3145, 1056], gold, t: 600 }, taken: [] });
    const n0 = itemId(at(0).next[0].icon);
    const cost = k.recipes[String(n0)][1];
    const sells = (gold: number) => at(gold).tips.filter((t) => t.kind === "sell");
    // 250 short: Doran's Ring pays 160, so no tip (at 70% it read as 280 and the tip promised the item)
    expect(sells(cost - 250)).toEqual([]);
    expect(sells(cost - 150)).toEqual([expect.objectContaining({ item: 1056 })]);
  }, 30_000);

  it("a full inventory keeps your only anti-heal part while an enemy heals a lot: a starter goes first", async () => {
    // Nico's Morgana 2026-12-24: "sell Oblivion Orb" with Janna healing 38.7k; a part's Grievous Wounds is the full item's
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const morgana = champs.find((x) => x.id === "Morgana")!;
    const items = [2503, 6653, 3089, 3916, 3112, 3020];
    const sells = (enemies: { champ: string; items: number[] }[]) =>
      plan({ champ: morgana, kinds: k, picks: p0, fit: null, game: { champ: "Morgana", items, gold: 2300, t: 1050, enemies }, taken: [] }).tips.filter((t) => t.kind === "sell").map((t) => t.item);
    const foes = (healer: string) => [healer, "Garen", "Lux", "Ashe", "Malphite"].map((champ) => ({ champ, items: [] }));
    expect(sells(foes("Janna"))).toEqual([3112]);
    // with no healer the cheaper part goes, as before
    expect(sells(foes("Annie"))).toEqual([3916]);
  }, 30_000);

  // Nico 2026-12-06 (Morgana): "only sell tear if it doesn't build into anything".
  it("a full inventory sells Tear only when no item left to buy is made from it (shopTips)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const sells = (c: OverlayChamp, items: number[]) =>
      plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items, gold: 11000, t: 600 }, taken: [] }).tips.filter((t) => t.kind === "sell");
    // Brand builds nothing from Tear: it goes first, before a stray Kindlegem
    const brand = champs.find((x) => x.id === "Brand")!;
    expect(sells(brand, [2503, 6653, 3158, 3116, 3070, 3067])).toEqual([expect.objectContaining({ item: 3070 })]);
    // Ryze's path still holds Archangel's Staff: his Tear stays
    const ryze = champs.find((x) => x.id === "Ryze")!;
    const path = [...(ryze.items ?? []), ...(ryze.full ?? []), ...(ryze.rest ?? [])].map((it) => ownedId(itemId(it.icon)));
    expect(path.some((i) => i === 3003 || i === 3040)).toBe(true);
    expect(sells(ryze, [6657, 3158, 3070, 3067, 3916, 3116]).some((t) => t.item === 3070)).toBe(false);
  }, 30_000);

  // Nico 2026-12-06 (Qiyana): she held a Tear and nothing offered Manamune. A held stacking part opens the items built
  // from it as next-item options when no unbought path item uses it; a path that uses it keeps it there.
  it("a held Tear opens its Tear items as next-item options (nextAlts)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const tearItem = (i: number) => (k.recipes[String(i)]?.[2] ?? []).includes(3070) || [3004, 3003, 3119, 3042, 3040, 3121].includes(i);
    const run = (c: OverlayChamp, items: number[]) => plan({ champ: c, kinds: k, picks: p0, fit: null, game: { champ: c.id, items, gold: 400, t: 300 }, taken: [] });
    const qiyana = champs.find((x) => x.id === "Qiyana")!;
    const p = run(qiyana, [3070, 3047]);
    expect(p.path.some((it) => tearItem(ownedId(itemId(it.icon))))).toBe(false);
    expect(p.nextAlts.some((it) => tearItem(ownedId(itemId(it.icon))))).toBe(true);
    // without the Tear nothing opens a Tear item
    expect(run(qiyana, [3047]).nextAlts.some((it) => tearItem(ownedId(itemId(it.icon))))).toBe(false);
  }, 30_000);

  it("a rushed item that a later slot also lists shows once (Kai'Sa / Orianna with Upgrade Stormsurge)", () => {
    const [aug, id] = Object.entries(AUGMENT_SHIFT).flatMap(([a, m]) => Object.entries(m).filter(([, v]) => v[4] >= RUSH_Z_BUILD && v[5] >= RUSH_Z_EARLY && v[0] >= RUSH_LIFT).map(([i]) => [Number(a), Number(i)]))[0];
    const k2 = { ...kinds, recipes: { ...kinds.recipes, [String(id)]: [`#${id}`, 3000, []] } } as Kinds;
    const c = { ...champ, laterSlots: [{ slot: 4, items: [item(3036)] }, { slot: 5, items: [item(id)] }, { slot: 6, items: [item(6333)] }] };
    const p = plan({ champ: c, kinds: k2, picks, fit, game: game([], { items: [3006] }), taken: [aug] });
    expect(new Set(ids(p.path)).size).toBe(p.path.length);
    expect(ids(p.path.slice(0, p.coreLen))).toContain(id);
  });

  it("never says sell a legendary to upgrade boots you started", () => {
    const k2 = { ...kinds, boots: [3006, 1001], recipes: { ...kinds.recipes, "1001": ["Boots", 300, []] } } as Kinds;
    const p = plan({ champ, kinds: k2, picks, fit, game: game([], { items: [1001, 3031, 3036, 3094, 6333, 3075], gold: 5000, dead: true }), taken: [] });
    // a sell tip may free a slot for a legendary (Thornmail for #3046), never for the boots upgrade
    expect(p.tips.some((t) => t.kind === "sell" && t.text.includes("#3006"))).toBe(false);
  });

  it("never shows an item twice in the path", () => {
    const c = { ...champ, laterSlots: [{ slot: 4, items: [item(3036)] }, { slot: 5, items: [item(3036), item(3094)] }, { slot: 6, items: [item(3031), item(6333)] }] };
    const p = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] });
    expect(new Set(ids(p.path)).size).toBe(p.path.length);
    expect(ids(p.path)).toEqual([3006, 3031, 3046, 3036, 3094, 6333]);
  });

  it("real games decide augment item adds where the champion has a row (augmentRealGate, Nico's card 2026-12-10)", () => {
    // Katarina: Terminus (+2.3) clearly beats Lord Dominik's (-5.0) in her own real games, not the other way round
    expect(realClearlyBetter("Katarina", 3302, 3036)).toBe(true);
    expect(realClearlyBetter("Katarina", 3036, 3302)).toBe(false);
    // no row (under 300 games, or no such item): no say
    expect(realClearlyBetter("Katarina", 999999, 3302)).toBe(false);
    expect(itemScore("No Such Champion", 3302)).toBeNull();
    RULES.augmentRealGate.on = false;
    try { expect(realClearlyBetter("Katarina", 3302, 3036)).toBe(false); } finally { RULES.augmentRealGate.on = true; }
  });

  it("a close item call goes to the item that does better with a held augment (augmentCloseCall)", async () => {
    const o = (await overlayJSON()) as { champions: OverlayChamp[] }, K = (await kindsJSON()) as Kinds, P = (await picksJSON()) as Picks;
    const ids = (p: { path: { icon: string | null }[] }) => p.path.map((it) => ownedId(itemId(it.icon)));
    const TF = 2083; // Tooth Fairy, the augment Nico answered about
    const type = (i: number) => { const t = K.items[String(i)] ?? []; return `${t.includes("ad")}${t.includes("ap")}`; };
    let changed = 0;
    for (const c of o.champions) {
      // holderItems comes after and may trade a different item once a swap is in (Blitzcrank's Heartsteel): off, to see
      // the swaps alone
      const run = (items: number[], taken = [TF]) => {
        RULES.holderItems.on = false;
        try { return plan({ champ: c, kinds: K, picks: P, fit: null, game: { ...game([]), champ: c.id, items }, taken }); } finally { RULES.holderItems.on = true; }
      };
      RULES.augmentCloseCall.on = false;
      let off: number[];
      try { off = ids(run([])); } finally { RULES.augmentCloseCall.on = true; }
      // the boots half of the rule has its own test below
      const item = (i: number) => !(K.boots ?? []).includes(i);
      const on = ids(run([])), out = off.filter((i) => item(i) && !on.includes(i)), into = on.filter((i) => item(i) && !off.includes(i));
      if (!into.length) continue;
      changed++;
      expect(into.length, c.id).toBe(out.length);
      expect(new Set(on).size, c.id).toBe(on.length);
      // same damage type, and clearly ahead with the augment
      expect(into.map(type).sort(), c.id).toEqual(out.map(type).sort());
      for (const i of into) expect(out.some((x) => (augmentCloseCall(c.id, [TF], i, x)?.over ?? 0) > 0), `${c.id} ${i}`).toBe(true);
      // an item you already bought stays
      if (out.length === 1) expect(ids(run(out)), c.id).toContain(out[0]);
    }
    expect(changed).toBeGreaterThan(5);
    // close calls only: under half the champions (64 since 2026-12-25, when popular items stopped being kept whatever their worth)
    expect(changed).toBeLessThan(o.champions.length / 2);
    // no say without an augment, with an unknown one, or for an item the champion has no games on
    expect(augmentCloseCall("Vayne", [], 3072, 3046)).toBeNull();
    expect(augmentCloseCall("Vayne", [999999], 3072, 3046)).toBeNull();
    expect(augmentCloseCall("Vayne", [TF], 999999, 3046)).toBeNull();
  }, 60_000);

  it("the boots follow a held augment only where they fit the build being played (augmentCloseCall)", async () => {
    const o = (await overlayJSON()) as { champions: OverlayChamp[] }, K = (await kindsJSON()) as Kinds, P = (await picksJSON()) as Picks;
    const pairs = new Set(K.boots ?? []), TIER1 = [1001, 2422], RESIST = [3047, 3111];
    const boots = (p: { path: { icon: string | null }[] }) => p.path.map((it) => ownedId(itemId(it.icon))).filter((i) => pairs.has(i));
    const run = (c: OverlayChamp, taken: number[], items: number[] = [], enemies: string[] = [], on = true) => {
      RULES.augmentCloseCall.on = on;
      try {
        return plan({ champ: c, kinds: K, picks: P, fit: null, game: { ...game([]), champ: c.id, items, enemies: enemies.map((champ) => ({ ...game([]).enemies?.[0], champ, level: 6, items: [] })) } as never, taken });
      } finally { RULES.augmentCloseCall.on = true; }
    };
    let resist = 0, other = 0;
    // Armored Impact, Fortified, Tooth Fairy, With Haste, and every augment with its own boots rows on 30 or more champions:
    // a champion whose players already buy the boots its augment favours shows no change (Akali's Gluttonous Greaves with
    // Tooth Fairy from the 2026-12-26 data), so four augments alone left the count at the data's mercy
    const bootsOwn = (augmentItemPoints as unknown as { bootsOwn: Record<string, Record<string, unknown>> }).bootsOwn, wide = new Map<number, number>();
    for (const rows of Object.values(bootsOwn)) for (const a of Object.keys(rows)) wide.set(Number(a), (wide.get(Number(a)) ?? 0) + 1);
    const augs = [...new Set([3049, 3265, 2083, 1098, ...[...wide].filter(([, n]) => n >= 30).map(([a]) => a)])];
    for (const a of augs) for (const c of o.champions) {
      const [was] = boots(run(c, [a], [], [], false)), [now] = boots(run(c, [a]));
      if (was === now) continue;
      const both = RESIST.includes(was) && RESIST.includes(now);
      if (both) resist++; else { other++; expect(oneBuild(c.id, c.styleShare, c.builds), `${c.id} ${a}`).toBe(true); }
      expect(augmentCloseCall(c.id, [a], now, was, { pooled: both })!.over, `${c.id} ${a}`).toBeGreaterThan(0);
      // finished boots stay, plain Boots don't stop the change
      expect(boots(run(c, [a], [was])), `${c.id} ${a} owned`).toEqual([was]);
      for (const t of TIER1.slice(0, 1)) expect(boots(run(c, [a], [t])), `${c.id} ${a} with Boots`).toContain(now);
    }
    expect(resist).toBeGreaterThan(5);
    expect(other).toBeGreaterThan(5);
    // Ashe's caster players buy Ionian Boots with ADAPt, Karma has an enchanter build and an AP one, Diana a tank one
    for (const id of ["Ashe", "Karma", "Diana", "Malphite"]) { const c = o.champions.find((x) => x.id === id)!; expect(oneBuild(id, c.styleShare, c.builds), id).toBe(false); }
    // Dr. Mundo with Armored Impact: Steelcaps, but Mercury's Treads stay against five magic damage champions, and
    // take no swap place from the other answers
    const mundo = o.champions.find((c) => c.id === "DrMundo")!, ap = ["Syndra", "Lux", "Brand", "Karthus", "Veigar"];
    expect(boots(run(mundo, [3049]))).toEqual([3047]);
    const on = run(mundo, [3049], [], ap), off = run(mundo, [3049], [], ap, false);
    expect(boots(on)).toEqual([3111]);
    expect(on.swaps.map((s) => s.item.name)).toEqual(off.swaps.map((s) => s.item.name));
    expect(on.next.map((x) => x.name)).toEqual(off.next.map((x) => x.name)); // and keep their turn in the buy order
  }, 60_000);

  it("boots swapped for boots keep the replaced boots' turn past a simulator-timed converter item (swapsInPath)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    // Annie with ADAPt against five magic damage champions: Mercury's Treads replace Sorcerer's Shoes, and Manamune is
    // timed by the simulator (simConverterSlot). Boots take no legendary slot, so the converter guard leaves them where
    // the replaced boots were: the path and Next agree on when to buy them (Codex review of #1563)
    const enemies = ["Syndra", "Lux", "Brand", "Karthus", "Veigar"].map((champ) => ({ champ, level: 6, items: [] }));
    const p = plan({ champ: champs.find((c) => c.id === "Annie")!, kinds: k, picks: p0, fit: null, game: { champ: "Annie", items: [], enemies } as never, taken: [1205] });
    expect(p.rules).toContain("simConverterSlot");
    const swap = p.swaps.find((s) => s.replaces && (k.boots ?? []).includes(itemId(s.item.icon)! % 10000) && (k.boots ?? []).includes(itemId(s.replaces.icon)! % 10000));
    expect(swap, "a boots-for-boots swap").toBeDefined();
    const id = itemId(swap!.item.icon);
    const inPath = p.path.findIndex((x) => itemId(x.icon) === id), inNext = p.next.findIndex((x) => itemId(x.icon) === id);
    expect(inNext).toBeGreaterThanOrEqual(0);
    expect(inPath).toBe(inNext);
    const mana = p.path.findIndex((x) => itemId(x.icon)! % 10000 === 3004);
    if (mana >= 0) expect(inPath).toBeLessThan(mana);
  }, 60_000);

  it("a close item call never breaks up a held quest's set (Sett's own Titanic Hydra with Ultra Hydra)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const p = plan({ champ: champs.find((c) => c.id === "Sett")!, kinds: k, picks: p0, fit: null, game: { champ: "Sett", items: [] }, taken: [2141] });
    const path = p.path.map((x) => itemId(x.icon)! % 10000);
    expect(path).toEqual(expect.arrayContaining([3074, 6698, 3748]));
  }, 60_000);

  it("an item swapped into the core stays in the path when another augment item pushes it out (Aatrox)", async () => {
    const o = (await overlayJSON()) as { champions: OverlayChamp[] }, K = (await kindsJSON()) as Kinds, P = (await picksJSON()) as Picks;
    // augmentCloseCall fills a core place, then holderItems puts Heartsteel first: the swapped item is in neither the core
    // nor the later slots any more, and 34 of 39,098 plans had five items
    let both = 0;
    for (const id of ["Aatrox", "Darius", "Diana", "Nunu", "Pantheon", "Gnar"]) for (const a of [1001, 1015, 1041, 1181, 1353, 2102, 3086]) {
      const p = plan({ champ: o.champions.find((c) => c.id === id)!, kinds: K, picks: P, fit: null, game: { ...game([]), champ: id, items: [] }, taken: [a] });
      if (p.rules?.includes("augmentCloseCall") && p.rules.includes("holderItems")) both++;
      expect(p.path, `${id} ${a}`).toHaveLength(6);
    }
    expect(both).toBeGreaterThan(5);
  }, 60_000);

  it("a close item call reads the champion's own result beside the augment first, then all champions' (augmentCloseCall)", () => {
    type Rows = Record<string, Record<string, [number, number]>>;
    const { augments, champions } = augmentItemPoints as unknown as { augments: Rows; champions: Record<string, Rows> };
    let own = 0, mixed = 0;
    for (const [champ, augs] of Object.entries(champions)) for (const [a, rows] of Object.entries(augs)) {
      const all = augments[a];
      for (const i of Object.keys(rows)) expect(all[i], `${champ} ${a} ${i}`).toBeDefined(); // it stands in for a row, never adds one
      const row = (i: string) => rows[i] ?? all[i];
      const score = new Map(Object.keys(all).map((i) => [i, itemScore(champ, Number(i))]));
      const items = Object.keys(all).filter((i) => score.get(i));
      for (const i of items.filter((x) => rows[x])) for (const j of items.slice(0, 8)) {
        const [p, q] = [row(i), row(j)], gain = p[0] - q[0];
        const call = augmentCloseCall(champ, [Number(a)], Number(i), Number(j));
        if (gain <= 0) { expect(call, `${champ} ${a} ${i} ${j}`).toBeNull(); continue; }
        const x = score.get(i)!, y = score.get(j)!;
        const se = Math.sqrt(p[1] ** 2 + q[1] ** 2 + x.se ** 2 + y.se ** 2);
        if (Math.abs(call!.over - (gain - Math.max(0, y.score - x.score) - AUGMENT_CLOSE_MARGIN - 2 * se)) > 1e-9) throw new Error(`${champ} ${a} ${i} ${j}`);
        if (rows[j]) own++; else mixed++;
      }
    }
    expect(own).toBeGreaterThan(100);
    expect(mixed).toBeGreaterThan(100);
  }, 60_000);

  it("a close item call never brings in an item that would switch the build once bought (nicheSignals)", async () => {
    // Bard with Windspeaker's Blessing (2026-12-23 stats): Moonstone Renewer led his AP path, and buying it switched
    // him to his enchanter build. Every champion, every augment one of its own niche styles answers to.
    const o = (await overlayJSON()) as { champions: OverlayChamp[] }, K = (await kindsJSON()) as Kinds, P = (await picksJSON()) as Picks;
    const ids = (p: { path: { icon: string | null }[] }) => p.path.map((it) => ownedId(itemId(it.icon)));
    let checked = 0;
    for (const c of o.champions) {
      await new Promise((r) => setImmediate(r));
      const ck = Object.keys(P.builds ?? {}).find((x) => x.toLowerCase() === c.id.toLowerCase());
      const styles = ck ? P.builds![ck] : [];
      for (const a of new Set(styles.flatMap((x) => x[5] ?? []))) {
        const run = () => plan({ champ: c, kinds: K, picks: P, fit: null, game: { ...game([]), champ: c.id, items: [] }, taken: [a] });
        RULES.augmentCloseCall.on = false;
        let off: number[];
        try { off = ids(run()); } finally { RULES.augmentCloseCall.on = true; }
        const p = run();
        if (p.switched) continue;
        checked++;
        const base = (c.builds ?? []).find((b) => b.items?.[0] && c.items?.[0] && itemId(b.items[0].icon) === itemId(c.items[0].icon))?.style ?? null;
        const signals = nicheSignals(P, c.id, [a], base);
        expect(ids(p).filter((i) => !off.includes(i) && signals.has(i)), `${c.id} ${a}`).toEqual([]);
      }
    }
    expect(checked).toBeGreaterThan(20);
  }, 60_000);

  it("a counter swap gives way where the champion's own real games clearly favour the item it replaces (dataVeto, Nico 2026-12-10)", () => {
    // Katarina (AramHex 16.23): Lord Dominik's -5.0 +- 0.2 vs Terminus +2.3 +- 0.03 (item-real-lead.json)
    expect(dataVeto("Katarina", 3036, 3302)).toBe(true);
    expect(dataVeto("Katarina", 3302, 3036)).toBe(false);
    // an item without 300+ games on the champion, or a champion without data, has no say
    expect(dataVeto("Katarina", 999999, 3302)).toBe(false);
    expect(dataVeto("No Such Champion", 3036, 3302)).toBe(false);
    RULES.dataVeto.on = false;
    try { expect(dataVeto("Katarina", 3036, 3302)).toBe(false); } finally { RULES.dataVeto.on = true; }
  });

  it("caps the path at six items with boots, like the site's card", () => {
    const c = { ...champ, items: [item(3006), item(3031), item(3046), item(3065)] };
    expect(plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] }).path).toHaveLength(6);
  });

  it("an enemy Big Brain or Don't Change the Channel lights the champion's own Vs shields items (shieldAugments)", () => {
    // the counter rule itself, on a test champion: the real-data veto is tested on its own (dataVeto)
    RULES.dataVeto.on = false;
    try {
      expect(triggers(kinds, fit, [{ champ: "Lux", items: [], augments: [1180] }])["Vs shields"]).toMatch(/Big Brain/);
      expect(triggers(kinds, fit, [{ champ: "AurelionSol", items: [], augments: [2131] }, { champ: "Annie", items: [], augments: [1180] }])["Vs shields"]).toMatch(/Big Brain and Don't Change the Channel|Don't Change the Channel and Big Brain/);
      expect(triggers(kinds, fit, [{ champ: "Lux", items: [], augments: [1022] }])["Vs shields"]).toBeUndefined();
      const c = { ...champ, situational: [...champ.situational!, item(6695, { when: "Vs shields" })] };
      const p = plan({ champ: c, kinds, picks, fit, game: { ...game(["Lux"]), enemies: [{ champ: "Lux", items: [], augments: [1180] }] }, taken: [] });
      expect([...p.pointers.map((x) => ({ id: itemId(x.item.icon), why: x.why })), ...p.swaps.map((x) => ({ id: itemId(x.item.icon), why: x.why }))].some((x) => x.id === 6695 && /Shield Reaver/.test(x.why)), JSON.stringify(p.pointers)).toBe(true);
    } finally { RULES.dataVeto.on = true; }
  });

  it("Don't Change the Channel lights Vs shields only on champions with a strong channel shield (dctcStrength, Nico 2026-12-06)", () => {
    expect(triggers(kinds, fit, [{ champ: "AurelionSol", items: [], augments: [2131] }])["Vs shields"]).toMatch(/Don't Change the Channel/);
    expect(triggers(kinds, fit, [{ champ: "Xerath", items: [], augments: [2131] }])["Vs shields"]).toBeFalsy();
    expect(triggers(kinds, fit, [{ champ: "Lux", items: [], augments: [2131] }])["Vs shields"]).toBeFalsy();
  });

  it("an enemy Escape Plan lights Vs shields too, and the line counts its holders (shieldAugments, Nico 2026-12-07)", () => {
    expect(triggers(kinds, fit, [{ champ: "DrMundo", items: [], augments: [1333] }])["Vs shields"]).toMatch(/Enemy Escape Plan:/);
    const two = triggers(kinds, fit, [{ champ: "DrMundo", items: [], augments: [1333] }, { champ: "Yone", items: [], augments: [1333] }])["Vs shields"];
    expect(two).toMatch(/Escape Plan \(2 enemies\)/);
  });

  it("against shields, the champion's own anti-shield item is a real swap, even when winning (shieldReaver, Nico 2026-12-05)", () => {
    // the counter rule itself, on a test champion: the real-data veto is tested on its own (dataVeto)
    RULES.dataVeto.on = false;
    RULES.clearLeadBar.on = false;
    try {
      const c = { ...champ, situational: [...champ.situational!, item(6695, { when: "Vs shields" })] };
      const swaps = (g: Parameters<typeof plan>[0]["game"]) => plan({ champ: c, kinds, picks, fit, game: g, taken: [] }).swaps.map((x) => [itemId(x.item.icon), x.kind]);
      // an enemy Big Brain
      expect(swaps({ ...game(["Lux"]), enemies: [{ champ: "Lux", items: [], augments: [1180] }] })).toContainEqual([6695, "kit"]);
      // two enemies with shield items
      const shielding = [{ champ: "Garen", items: [6617] }, { champ: "Darius", items: [3190] }];
      expect(swaps({ ...game(["Garen", "Darius"]), enemies: shielding })).toContainEqual([6695, "kit"]);
      expect(triggers(kinds, fit, shielding)["Vs shields"]).toMatch(/2 enemies shield/);
      // La Ilusion's candles
      expect(swaps(game([], { headliner: "La Ilusion" }))).toContainEqual([6695, "kit"]);
      expect(plan({ champ: c, kinds, picks, fit, game: game([], { headliner: "La Ilusion" }), taken: [] }).rules).toContain("shieldReaver");
      // one shielder alone doesn't
      expect(swaps({ ...game(["Garen"]), enemies: [shielding[0]] })).toEqual([]);
    } finally { RULES.dataVeto.on = true; RULES.clearLeadBar.on = true; }
  });

  it("an AP build sees Serpent's Fang as an option, never a swap, against 4+ shielding enemies or La Ilusion with no teammate holding it (apShieldNote, Nico 2026-12-23)", () => {
    const ap = { ...champ, items: [item(3020), item(3089), item(4645), item(3135)], rest: [item(3157), item(3116)], full: [], situational: [] };
    const five = (n: number) => ["Garen", "Darius", "Ashe", "Jinx", "Zed"].map((c, i) => ({ champ: c, items: i < n ? [3190] : [] }));
    const apIds = [3089, 4645, 3135, 3157, 3116];
    const k = { ...kinds, items: { ...kinds.items, ...Object.fromEntries(apIds.map((id) => [String(id), ["ap"]])), 6695: ["ad"] },
      recipes: { ...kinds.recipes, ...Object.fromEntries([3020, ...apIds, 6695].map((id) => [String(id), [`#${id}`, id === 3020 ? 1100 : 3000, []]])) } } as Kinds;
    const run = (c: typeof ap, n: number, extra: object = {}) => plan({ champ: c as never, kinds: k, picks, fit, game: { ...game([]), enemies: five(n), ...extra } as never, taken: [] });
    const fang = (p: ReturnType<typeof run>) => p.pointers.filter((x) => itemId(x.item.icon) === 6695);
    const on = run(ap, 4), off = run(ap, 3);
    expect(fang(on)).toHaveLength(1);
    expect(fang(on)[0].why).toMatch(/^4 enemies shield themselves or allies, and no teammate has Serpent's Fang \(projected\)/);
    expect(fang(on)[0].offType).toBe(true);
    expect(on.rules).toContain("apShieldNote");
    // a note only: the path, Next and the swaps don't move
    RULES.apShieldNote.on = false;
    try {
      const without = run(ap, 4);
      expect(fang(without)).toHaveLength(0);
      expect([on.path, on.next, on.swaps].map((l) => JSON.stringify(l))).toEqual([without.path, without.next, without.swaps].map((l) => JSON.stringify(l)));
    } finally { RULES.apShieldNote.on = true; }
    // three shielding enemies: still behind in the simulator, so nothing
    expect(fang(off)).toHaveLength(0);
    // a shield augment counts its holder; La Ilusion's candles need no count
    expect(fang(run(ap, 3, { enemies: five(3).map((e) => (e.champ === "Zed" ? { ...e, augments: [1333] } : e)) }))).toHaveLength(1);
    expect(fang(run(ap, 0, { headliner: "La Ilusion" }))[0].why).toMatch(/La Ilusion/);
    // a teammate has it, or you do
    expect(fang(run(ap, 4, { allies: [{ champ: "Talon", items: [6695] }] }))).toHaveLength(0);
    expect(fang(run(ap, 4, { items: [6695] }))).toHaveLength(0);
    // an AD build gets no note (its own shield swap is shieldReaver's)
    expect(fang(run(champ as never, 4))).toHaveLength(0);
  });

  it("reads the enemy damage lean from the champions, not their items; haste is math only", () => {
    const apItems = { champ: "Garen", items: [3003, 3003, 3003, 3003] };
    expect(triggers(kinds, fit, [apItems, apItems, apItems])["Vs magic damage"]).toBe("");
    const p = plan({ champ, kinds, picks, fit, game: game([], { stats: [0, 1, 150] }), taken: [] });
    for (const t of p.tips) expect(t.text).not.toMatch(/adds less/);
  });

  it("Feeling lucky lets a rarer pick pass only options it roughly ties", () => {
    const rows = [
      { id: 1, score: 3.0, se: 0.3, pick: 0.3 },
      { id: 2, score: 2.9, se: 0.3, pick: 0.02 }, // near-tie and rare: passes 1
      { id: 3, score: 1.0, se: 0.3, pick: 0.01 }, // rare but clearly worse: stays last
      { id: 4, score: 2.0, se: 0.3, pick: 0.2 },
    ];
    const out = luckyOrder(rows, (r) => r.se, (r) => r.pick);
    expect(out.map((r) => r.id)).toEqual([2, 1, 4, 3]);
    expect(out.find((r) => r.id === 2)!.tilt).toBeLessThanOrEqual(LUCKY_TILT);
    // no uncertainty, no tilt
    expect(luckyOrder(rows, () => null, (r) => r.pick).map((r) => r.id)).toEqual([1, 2, 4, 3]);
  });

  it("Feeling lucky takes the less played build style when it wins about as often", () => {
    const off = { style: "ap", share: 0.2, nearBest: true, items: [item(3006), item(3003)] };
    const c = { ...champ, builds: [{ style: "crit", share: 0.8, items: champ.items }, off] };
    expect(luckyBuild(c)?.style).toBe("ap");
    expect(plan({ champ: c, kinds, picks, fit, game: game([]), taken: [], lucky: true }).luckyStyle).toBe("ap");
    expect(plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] }).luckyStyle).toBeNull();
    expect(luckyBuild({ ...c, builds: [c.builds[0], { ...off, nearBest: false }] })).toBeNull();
  });

  it("says why an item is there only from tested reasons", () => {
    const why = { follow: { Ashe: { "3031": 0.6 } }, kit: { "3036": "physical" as const, "3075": "tank" as const }, traits: { Ashe: { physical: true, tank: false, melee: false } } };
    expect(whyBest(3031, "Ashe", "Ashe", [], why)?.text).toBe("Built by most Ashe players.");
    expect(whyBest(3036, "Ashe", "Ashe", [], why)?.text).toBe("Fits Ashe's physical damage.");
    expect(whyBest(3075, "Ashe", "Ashe", [], why)).toBeNull(); // Ashe isn't a tank
    expect(whyBest(6333, "Ashe", "Ashe", [1134], why)?.kind).toBe("augment");
    const profiles = { items: { "3094": { damage: { change: 12, z: 4 }, healing: { change: 30, z: 1 } } } };
    expect(whyBest(3094, "Ashe", "Ashe", [], why, profiles)).toEqual({ text: "What it does: +12% damage to champions (estimated).", kind: "does", estimated: true });
    expect(whyBest(3046, "Ashe", "Ashe", [], why, profiles)).toBeNull();
    // A loss is no reason (Stormsurge -14% damage blocked); fewer deaths is a gain.
    const losses = { items: { "4646": { mitigated: { change: -14, z: -5 } }, "3026": { deaths: { change: -0.5, z: -4 } } } };
    expect(whyBest(4646, "Ashe", "Ashe", [], why, losses)).toBeNull();
    expect(whyBest(3026, "Ashe", "Ashe", [], why, losses)?.kind).toBe("does");
    const p = plan({ champ, kinds, picks, fit, game: game([]), taken: [], why });
    expect(p.reasons).toHaveLength(p.path.length);
    expect(p.reasons[1]?.kind).toBe("follow");
  });

  it("gives no % penetration tip and leaves stacking items where they are", () => {
    const c = { ...champ, laterSlots: [{ slot: 4, items: [item(3003)] }] };
    const p = plan({ champ: c, kinds, picks, fit, game: game(["Garen", "Jinx"], { dead: true, gold: 5000 }), taken: [] });
    expect(p.tips.map((t) => t.kind)).not.toContain("pen");
    // 5,000 gold finishes the path's first Legendary, so it goes before the boots (goldOverBoots); the stacking item stays put
    expect(ids(p.next).slice(0, 2)).toEqual([3031, 3006]);
  });

  it("leaves out augments already shown and cards already rerolled", () => {
    const seen = [111];
    const ranked = rankAugments(picks, "Ashe", [100], { seen });
    expect(ranked.find((a) => a.combo === 111)).toBeUndefined(); // ...but adds no combo potential
    const offered = [{ id: 109 }, { id: 110 }, { id: 108 }];
    const first = rerollAdvice(picks, ranked, offered, [100], { seen });
    expect(first?.action).toBe("reroll");
    const again = rerollAdvice(picks, ranked, offered, [100], { seen, rerolled: offered.map((o) => o.id) });
    expect(again?.card ?? null).toBeNull();
  });

  it("rerollAll: every card you won't take says reroll, the best says take unless its reroll beats it (Nico 2026-11-27)", () => {
    const ranked = rankAugments(picks, "Ashe", [100], {});
    const offered = [{ id: 109 }, { id: 110 }, { id: 108 }];
    const r = rerollAdvice(picks, ranked, offered, [100]);
    if (!r?.cards) return; // pool too small in this fixture
    const verdicts = Object.values(r.cards);
    expect(verdicts.filter((v) => v === "take").length).toBeLessThanOrEqual(1);
    for (const o of offered) if (o.id !== r.best) expect(r.cards[o.id]).toBe("reroll");
    const after = rerollAdvice(picks, ranked, offered, [100], { rerolled: offered.filter((o) => o.id !== r.best).map((o) => o.id) });
    for (const o of offered) if (o.id !== r.best) expect(after?.cards?.[o.id]).toBe("done");
  });

  it("rerollBurn: a best card far ahead says take now, since each reroll burns a card later rounds could offer (Nico 2026-12-06)", () => {
    const offered = [{ id: 100 }, { id: 110 }, { id: 111 }];
    // first round: nothing in the pool beats the best card, and every draw would be gone for the three rounds left
    const first = rerollAdvice(picks, rankAugments(picks, "Ashe", [], {}), offered, []);
    expect(first?.takeNow).toBe(true);
    expect(first?.cards).toEqual({ 100: "take", 110: "keep", 111: "keep" });
    expect(first?.action).toBe("keep");
    // last round: nothing left to burn, so the other cards' rerolls are free again
    const taken = [200, 201, 202];
    const last = rerollAdvice(picks, rankAugments(picks, "Ashe", taken, {}), offered, taken);
    expect(last?.takeNow).toBeUndefined();
    expect(last?.cards?.[110]).toBe("reroll");
    // rule off: the old free rerolls
    RULES.rerollBurn.on = false;
    try { expect(rerollAdvice(picks, rankAugments(picks, "Ashe", [], {}), offered, [])?.cards?.[110]).toBe("reroll"); } finally { RULES.rerollBurn.on = true; }
  });

  it("AP Ashe with Archmage follows the haste route for the loop augments taken, Hawkshot capped at its rank", () => {
    const c: OverlayChamp = {
      ...champ,
      skills: ["Q", "W", "E"],
      archmage: {
        augment: 2087,
        style: "ap",
        skills: ["W", "Q", "E"],
        routes: [
          { with: [], eRank: 4, need: 160, reach: false, items: [item(3006), item(3031), item(3046)], routeLen: 2 },
          { with: [1349], eRank: 1, need: 40, reach: true, items: [item(3006), item(3003), item(3036)], routeLen: 1 },
        ],
      },
    };
    expect(ids(plan({ champ: c, kinds, picks, fit, game: game([]), taken: [] }).path).slice(0, 3)).toEqual([3006, 3031, 3046]);
    // Archmage alone: its route can't reach the loop's haste, so Ashe keeps her own build (Nico 2026-12-03)
    const alone = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [2087] });
    expect(alone.rules).not.toContain("archmageRoute");
    expect(alone.switched?.style ?? "").not.toMatch(/^ap/);
    const p = plan({ champ: c, kinds, picks, fit, game: game([]), taken: [2087, 1349] });
    expect(ids(p.path)).toEqual([3006, 3003, 3036]);
    expect(p.coreLen).toBe(2);
    expect(p.rules).toContain("archmageRoute");
    expect(p.switched?.style).toMatch(/^ap/);
    expect(p.why[1]).toMatch(/40 Ability Haste.*rank 1/);
    // Hawkshot stays at rank 1: at level 4 with Q1 W1 E1, the point goes to W (the AP order), never E.
    const tip = plan({ champ: c, kinds, picks, fit, game: game([], { level: 4, skills: [1, 1, 1, 0] }), taken: [2087, 1349] }).tips.find((t) => t.kind === "skill");
    expect(tip?.text).toBe("W");
    expect(skillUp(["E", "Q", "W"], [2, 2, 1, 1], 7, [], "Ashe", 1)).toBe("Q");
  });

  it("statSkills: Aphelios buys lethality, then attack speed, then AD, and the tip names the stat", () => {
    const c: OverlayChamp = { ...champ, name: "Aphelios", skills: ["Q", "W", "E"], ranks: [6, 6, 6, 3] };
    const tip = (level: number, skills: number[]) =>
      plan({ champ: c, kinds, picks, fit, game: game([], { champ: "Aphelios", level, skills }), taken: [] }).tips.find((t) => t.kind === "skill");
    expect(tip(1, [0, 0, 0, 0])).toMatchObject({ text: "E", label: "Lethality" });
    expect(tip(4, [1, 1, 1, 0])).toMatchObject({ text: "E", label: "Lethality" });
    expect(tip(13, [0, 4, 6, 2])).toMatchObject({ text: "W", label: "AS" });
    expect(tip(15, [0, 6, 6, 2])).toMatchObject({ text: "Q", label: "AD" });
    expect(tip(6, [1, 2, 2, 0])).toEqual({ rank: 1, kind: "skill", text: "R" });
    RULES.statSkills.on = false;
    try {
      expect(tip(4, [1, 1, 1, 0])).toEqual({ rank: 1, kind: "skill", text: "Q" });
    } finally {
      RULES.statSkills.on = true;
    }
  });

  it("follows a split: Katarina Q to 3, then max E", () => {
    const split = { first: "Q", points: 3 };
    const seq: string[] = [];
    const pts = [0, 0, 0, 0];
    for (let lv = 1; lv <= 13; lv++) {
      const k = skillUp(["E", "Q", "W"], pts, lv, [], "Katarina", 5, split);
      seq.push(k);
      pts["QWER".indexOf(k)]++;
    }
    expect(seq.join("")).toBe("QEWQQREEEERQQ");
  });

  it("follows a W split: Ashe W to 3, then max Q", () => {
    const split = { first: "W", points: 3, weak: true };
    const seq: string[] = [];
    const pts = [0, 0, 0, 0];
    for (let lv = 1; lv <= 13; lv++) {
      const k = skillUp(["Q", "W", "E"], pts, lv, [], "Ashe", 5, split);
      seq.push(k);
      pts["QWER".indexOf(k)]++;
    }
    expect(seq.join("")).toBe("WQEWWRQQQQRWW");
  });

  // Data Dragon max ranks (wiki: each of Udyr's stances has six ranks, his R included; Jayce's R has one, Nidalee's four).
  const levelUps = (order: string[], ranks: number[] | undefined, champ: string, to = 18) => {
    const seq: string[] = [];
    const pts = [0, 0, 0, 0];
    for (let lv = 1; lv <= to; lv++) {
      const k = skillUp(order, pts, lv, [], champ, 5, undefined, ranks);
      seq.push(k);
      if (k) pts["QWER".indexOf(k)]++;
    }
    return { seq: seq.join(""), pts };
  };

  it("levels Udyr's R like a basic ability: six ranks, no 6/11/16 gates", () => {
    const { seq, pts } = levelUps(["R", "W", "E", "Q"], [6, 6, 6, 6], "Udyr");
    expect(seq).toBe("RWERRWRWRWRWWEEEEQ");
    expect(pts).toEqual([1, 6, 5, 6]);
    // Without the ranks (an old overlay), R stays an ultimate and only takes its three points.
    expect(levelUps(["Q", "W", "E"], undefined, "Udyr").pts[3]).toBe(3);
  });

  it("opens a one-rank R at level 1 and never asks for more (Jayce), and a four-rank R at 1/6/11/16 (Nidalee)", () => {
    const jayce = levelUps(["Q", "E", "W"], [6, 6, 6, 1], "Jayce");
    expect(jayce.seq[0]).toBe("R");
    expect(jayce.pts[3]).toBe(1);
    expect(jayce.pts.reduce((a, b) => a + b, 0)).toBe(18);
    expect(jayce.pts[0]).toBe(6);
    const nidalee = levelUps(["Q", "E", "W"], [5, 5, 5, 4], "Nidalee");
    expect(nidalee.seq[0]).toBe("R");
    expect(nidalee.pts).toEqual([5, 4, 5, 4]);
  });

  it("switches the skill order once an augment that changes it is taken (Gwen E>Q>W with Ethereal Weapon)", async () => {
    const c: OverlayChamp = { ...champ, skills: ["Q", "E", "W"], augmentSkills: [{ augment: 1029, skills: ["E", "Q", "W"] }] };
    const tip = (taken: number[]) =>
      plan({ champ: c, kinds, picks, fit, game: game([], { level: 4, skills: [1, 1, 1, 0] }), taken }).tips.find((t) => t.kind === "skill")?.text;
    expect(tip([])).toBe("Q");
    expect(tip([1029])).toBe("E");
    expect(plan({ champ: c, kinds, picks, fit, game: game([]), taken: [1029] }).rules).toContain("augmentSkills");
    // Gwen's Ethereal Weapon entry is gone, and so is her "always E>Q>W" pin (2026-11-29 rule review: the feed now
    // lists E first at 57.0% vs 57.4% for Q>E>W), so she follows an order her own players' data lists.
    const gwen = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions.find((x) => x.id === "Gwen");
    expect(gwen?.augmentSkills).toBeUndefined();
    const listed = (JSON.parse(readFileSync(new URL("../../../data/cn/builds/887.json", import.meta.url), "utf8")) as { skills: { max_order: string[] }[] }).skills.map((s) => s.max_order.join(""));
    expect(listed).toContain(gwen?.skills?.join(""));
    // The first overlay build of the run reads every champion's data (about 3 s here, past 5 s on CI runners).
  }, 30_000);

  it("switches the start to the first augment's own (Upgrade Stormsurge: Hextech Alternator on Ahri)", async () => {
    const ahri = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions.find((x) => x.id === "Ahri");
    const storm = ahri?.augmentStarts?.find((a) => a.augment === 3150);
    expect(storm?.start.map((s) => s.name)).toContain("Hextech Alternator");
    expect(startFor(ahri, [3150]).start.map((s) => s.name)).toContain("Hextech Alternator");
    expect(startFor(ahri, [3150]).augment).toBe(3150);
    // Only the first augment: taken later, the start is already bought.
    expect(startFor(ahri, [1030, 3150]).augment).toBeNull();
    expect(startFor(ahri, []).start).toEqual(ahri?.start);
    // Eureka: Ahri's players start Lost Chapter anyway, so it doesn't change her start.
    expect(ahri?.augmentStarts?.some((a) => a.augment === 1030)).toBe(false);
  });

  it("starts with the best start you can afford when you have extra gold (Debonair headliner)", () => {
    const n = (name: string) => ({ name, icon: null });
    const c = { start: [n("Long Sword"), n("Guardian's Blade")], richStarts: [{ start: [n("B. F. Sword"), n("Long Sword")], cost: 1650 }, { start: [n("Serrated Dirk"), n("Pickaxe")], cost: 1875 }] } as unknown as OverlayChamp;
    expect(startFor(c, [], 1400).start).toEqual(c.start);
    expect(startFor(c, [], 1700)).toMatchObject({ rich: true, start: c.richStarts![0].start });
    expect(startFor(c, [], 1600).rich).toBe(false);
    expect(startFor(c, []).rich).toBe(false);
  });

  it("spends extra gold on the first item's parts, or on the item the first augment leads to", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds;
    const names = (c: OverlayChamp | undefined, taken: number[], gold?: number) => startFor(c, taken, gold, k).start.map((s) => s.name);
    const ahri = champs.find((x) => x.id === "Ahri");
    // Normal gold: nothing changes.
    expect(startFor(ahri, [], 1400, k)).toMatchObject({ filled: false, start: ahri?.start });
    // Debonair +1,000: a part of the first core item (Lost Chapter for Luden's Echo, Fated Ashes for Blackfire Torch).
    // On 16.23 Guardian's Orb was kept; since 16.24's first day her players' own rich start (Aether Wisp + Hextech
    // Alternator, both toward Luden's Echo) takes its place, so the check is the first item's part. Since the
    // 2026-12-12 common-item card swaps her first item is Blackfire Torch in Luden's Echo's place (card-slot-swaps.json):
    // her players' rich start still goes toward Luden's Echo, so the parts of the item it replaced count too.
    const firstParts = new Set<number>([...(k.recipes[String(itemId(ahri!.items![0].icon))]?.[2] ?? []), ...(k.recipes["6655"]?.[2] ?? [])]);
    const richStart = startFor(ahri, [], 2400, k);
    const rich = richStart.start.map((s) => itemId(s.icon));
    expect(richStart.filled).toBe(true);
    expect(rich.some((i) => firstParts.has(i))).toBe(true);
    // Upgrade Stormsurge (+500) and Debonair (+1,000): the whole Stormsurge.
    expect(ahri?.augmentStarts?.find((a) => a.augment === 3150)?.toward).toBe(4646);
    expect(names(ahri, [3150], 2900)).toEqual(["Stormsurge"]);
    // Every champion, every gold step: never spends more than it has, never leaves the start behind unless it built into it.
    const cost = (ids: number[]) => ids.reduce((sum, i) => sum + k.recipes[i][1], 0);
    for (const c of champs)
      for (const gold of [1554, 1900, 2400, 2900]) {
        const st = startFor(c, [], gold, k);
        if (!st.filled) continue;
        const ids = st.start.map((s) => itemId(s.icon));
        expect(cost(ids), `${c.id} at ${gold}`).toBeLessThanOrEqual(gold);
        expect(cost(ids), `${c.id} at ${gold}`).toBeGreaterThan(cost((c.start ?? []).map((s) => itemId(s.icon))));
      }
  });

  it("counts a headliner's extra augments as picks left (K/DA, Superfans)", () => {
    expect(picksLeft(0)).toBe(3);
    expect(picksLeft(3)).toBe(0);
    expect(picksLeft(0, "K/DA")).toBeCloseTo(3.93);
    expect(picksLeft(3, "kda")).toBeCloseTo(0.93);
    expect(picksLeft(3, "Superfans")).toBeCloseTo(0.29);
    expect(picksLeft(3, "Pentakill")).toBe(0);
  });

  it("counts the screens left that can show a partner's tier (wiki: shared tier, first two never both Silver)", () => {
    expect(partnerPicks(0, "silver", { tier: "silver" })).toBe(2);
    expect(partnerPicks(0, "gold", { tier: "silver" })).toBe(3);
    expect(partnerPicks(1, "silver", { tier: "silver" })).toBe(2);
    expect(partnerPicks(0, "silver", { tier: "gold" })).toBe(3);
    // Headliners only once the app knows them.
    expect(partnerPicks(0, "prismatic", { headliner: "Command Line" })).toBe(0);
    expect(partnerPicks(0, "gold", { headliner: "Command Line" })).toBe(3);
    expect(partnerPicks(0, "gold", { headliner: "Maestro" })).toBe(4);
    // Combo potential: the chance the partner is offered again (tierOdds), from tier odds and the pool left.
    const silver = Object.fromEntries(Array.from({ length: 60 }, (_, n) => [String(100 + n), [`Aug ${n}`, "silver"]])) as Picks["augments"];
    const big: Picks = { ...picks, augments: silver, champions: { Ashe: Array.from({ length: 60 }, (_, n) => [100 + n, 1 - n * 0.005] as [number, number]) } };
    const at = (tier?: string) => rankAugments(big, "Ashe", [], { tier }).find((a) => a.id === 100)!.potential;
    expect(at("gold")).toBeCloseTo(20 * partnerOdds(0, "silver", 60, { tier: "gold" }));
    expect(at("silver")).toBeLessThan(at("gold"));
  });

  it("gives combo partners the chance they're offered again, by tier (archive tier odds, Nico 2026-11-24)", () => {
    for (const t of [...Object.values(TIER_ODDS.second), ...Object.values(TIER_ODDS.next), TIER_ODDS.later])
      expect(Object.values(t).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    // A Silver first screen: the second can't be Silver.
    expect(partnerOdds(0, "silver", 60, { tier: "silver" })).toBeCloseTo(1 - (1 - 0.296 * 0.1) ** 2);
    expect(partnerOdds(0, "silver", 60, { tier: "gold" })).toBeCloseTo(1 - (1 - 0.336 * 0.1) * (1 - 0.296 * 0.1) ** 2);
    // Prismatic rarely follows Prismatic.
    expect(partnerOdds(1, "prismatic", 60, { tier: "prismatic" })).toBeLessThan(partnerOdds(1, "prismatic", 60, { tier: "gold" }));
    // A smaller pool left at that tier: likelier to be shown.
    expect(partnerOdds(1, "gold", 20, {})).toBeGreaterThan(partnerOdds(1, "gold", 60, {}));
    expect(partnerOdds(3, "gold", 60)).toBe(0);
    expect(partnerOdds(3, "gold", 60, { headliner: "K/DA" })).toBeCloseTo(0.93 * 0.453 * 0.1);
    expect(partnerOdds(0, "prismatic", 60, { headliner: "Command Line" })).toBe(0);
    expect(partnerOdds(0, "gold", 60, { headliner: "Command Line" })).toBeGreaterThan(partnerOdds(0, "gold", 60));
    expect(partnerOdds(0, "gold", 60, { headliner: "Maestro" })).toBeGreaterThan(partnerOdds(0, "gold", 60));
  });

  it("counts a later round's rarity read off Tab as certain (knownTiers, Nico 2026-12-27)", () => {
    // Screen 2 (one pick taken) on offer at Gold; rounds 3 and 4 still to come, 10% of the pool shown a screen.
    const unknown = partnerOdds(1, "gold", 60, { tier: "gold" });
    // Round 3 known Gold: that screen surely comes at Gold, round 4 follows a Gold round
    expect(partnerOdds(1, "gold", 60, { tier: "gold", roundTiers: ["silver", "gold", "gold", ""] })).toBeCloseTo(1 - (1 - 0.1) * (1 - 0.478 * 0.1));
    expect(partnerOdds(1, "gold", 60, { tier: "gold", roundTiers: ["silver", "gold", "gold", ""] })).toBeGreaterThan(unknown);
    // Round 3 known Prismatic: no Gold there
    expect(partnerOdds(1, "gold", 60, { tier: "gold", roundTiers: ["", "", "prismatic", ""] })).toBeCloseTo(0.431 * 0.1);
    // both known, neither Gold: none
    expect(partnerOdds(1, "gold", 60, { tier: "gold", roundTiers: ["", "", "prismatic", "silver"] })).toBe(0);
    expect(partnerPicks(1, "gold", { tier: "gold", roundTiers: ["", "", "prismatic", "silver"] })).toBe(0);
    expect(partnerPicks(1, "gold", { tier: "gold", roundTiers: ["", "", "gold", ""] })).toBe(2);
    const was = RULES.knownTiers.on;
    try {
      RULES.knownTiers.on = false;
      expect(partnerOdds(1, "gold", 60, { tier: "gold", roundTiers: ["", "", "prismatic", "silver"] })).toBeCloseTo(unknown);
    } finally {
      RULES.knownTiers.on = was;
    }
  });

  it("puts augments that can't work with what you took last, with the reason (wiki)", () => {
    const aug = { ...picks.augments, "1004": ["Back To Basics", "prismatic"], "1349": ["Ultimate Awakening", "prismatic"], "1205": ["ADAPt", "silver"], "1206": ["EscAPADe", "silver"],
      "2088": ["Snowday", "silver"], "1006": ["Blade Waltz", "prismatic"], "3004": ["Get Jinxed", "gold"], "1401": ["Growth Spurt", "gold"] } as Picks["augments"];
    const p: Picks = { ...picks, augments: aug, champions: { Ashe: [[1349, 0.2], [1206, 0.1], [1401, 0.05], [100, 0.01]] }, pairs: {} };
    expect(augmentConflict(p, [1004], 1349)).toMatch(/Back to Basics/);
    expect(augmentConflict(p, [1349], 1004)).toMatch(/Ultimate Awakening/);
    expect(augmentConflict(p, [1205], 1206)).toMatch(/ADAPt/);
    expect(augmentConflict(p, [2088, 1006], 1401)).toMatch(/summoner spell/);
    expect(augmentConflict(p, [1006], 1401)).toBeNull();
    const r = rankAugments(p, "Ashe", [1004, 1205]);
    expect(r.map((a) => a.id).slice(-2)).toEqual([1349, 1206]);
    expect(r[r.length - 1].conflict).toBeTruthy();
  });

  it("breaks a near-tie by combo potential, else the less common pick", () => {
    const ranked = [{ id: 1, score: 5, boost: 5, potential: 0, combo: null, mate: null, deep: 50 }, { id: 2, score: 4.8, boost: 4.7, potential: 0.1, combo: 9, mate: null, deep: 50 }];
    const p: Picks = { ...picks, champions: { Ashe: [[1, 0.05, 50, 1, 0.5, 0.2], [2, 0.047, 50, 1, 0.5, 0.05]] } };
    // tieHeldOnly (Nico 2026-12-07): on, neither potential nor rarity moves Take off the higher score
    expect(tieBreak(p, "Ashe", [1, 2], ranked)).toBeNull();
    RULES.tieHeldOnly.on = false;
    try {
      expect(tieBreak(p, "Ashe", [1, 2], ranked)).toEqual({ id: 2, why: "more combo potential" });
      expect(tieBreak(p, "Ashe", [1, 2], ranked.map((a) => ({ ...a, potential: 0 })))).toEqual({ id: 2, why: "fewer players take it" });
    } finally { RULES.tieHeldOnly.on = true; }
  });

  it("an augment that works through teammates breaks a near-tie when the team has them (allyAugments)", () => {
    const ranked = [{ id: 1, score: 5, boost: 5, potential: 0, combo: null, mate: null, deep: 50 }, { id: 1076, score: 4.9, boost: 4.9, potential: 0, combo: null, mate: null, deep: 50 }];
    const p: Picks = { ...picks, champions: { Ashe: [[1, 0.05, 50, 1, 0.5, 0.05], [1076, 0.049, 50, 1, 0.5, 0.2]] } };
    const f: Fit = { champions: { Leona: [0, ["Vanguard"]], Darius: [0, ["Juggernaut"]], Lux: [0, ["Burst"]], Jinx: [0, ["Marksman"]] } };
    expect(tieBreak(p, "Ashe", [1, 1076], ranked, { allies: ["Leona", "Darius", "Lux"], fit: f })).toBeNull(); // tieHeldOnly
    RULES.tieHeldOnly.on = false;
    try {
      expect(tieBreak(p, "Ashe", [1, 1076], ranked, { allies: ["Leona", "Darius", "Lux"], fit: f })).toEqual({ id: 1076, why: "your team suits it" }); // Sonic Boom, 2 melee
      expect(tieBreak(p, "Ashe", [1, 1076], ranked, { allies: ["Leona", "Jinx", "Lux"], fit: f })).toEqual({ id: 1, why: "fewer players take it" });
    } finally { RULES.tieHeldOnly.on = true; }
  });

  it("calls cards within one standard error of the best a near-tie (held-out check)", () => {
    const p: Picks = { ...picks, champions: { Ashe: [[1, 0.05, 50, 1, 0.5], [2, 0.045, 50, 1, 0.5], [3, 0.03, 50, 1, 0.5], [4, 0.049, 50, 0, -1], [5, 0.041, 50, 1, 0.5]] } };
    // 5.0 vs 4.5 points, standard error 0.5 each: cut 0.71 (1 x combined), a tie; 4.1 (0.9 behind) no longer is (it
    // was inside the old 1.96 band, 1.39); 3.0 is not; an estimate is never a tie.
    expect(NEAR_TIE_Z).toBe(1);
    expect(nearTies(p, "Ashe", [{ id: 1, score: 5 }, { id: 2, score: 4.5 }, { id: 5, score: 4.1 }, { id: 3, score: 3 }])).toEqual([2]);
    expect(nearTies(p, "Ashe", [{ id: 1, score: 5 }, { id: 4, score: 4.9 }])).toEqual([]);
  });

  it("near ties use the score's own standard error when the data has it (tieScoreSe)", () => {
    // row[6], the shrunk score's error: 0.3 each -> cut 0.42, so 0.5 behind is not a tie even though row[4] says 0.5
    const p: Picks = { ...picks, champions: { Ashe: [[1, 0.05, 50, 1, 0.5, 0.1, 0.3], [2, 0.045, 50, 1, 0.5, 0.1, 0.3], [3, 0.047, 50, 1, 0.5, 0.1, 0.3]] } };
    expect(nearTies(p, "Ashe", [{ id: 1, score: 5 }, { id: 2, score: 4.5 }, { id: 3, score: 4.7 }])).toEqual([3]);
    RULES.tieScoreSe.on = false;
    try {
      expect(nearTies(p, "Ashe", [{ id: 1, score: 5 }, { id: 2, score: 4.5 }, { id: 3, score: 4.7 }])).toEqual([2, 3]);
    } finally { RULES.tieScoreSe.on = true; }
  });

  it("Command Line's first reroll draws a tier higher; Debonair's gold breaks a tie", () => {
    const aug = Object.fromEntries([
      ...Array.from({ length: 8 }, (_, n) => [String(200 + n), [`S${n}`, "silver"]]),
      ...Array.from({ length: 8 }, (_, n) => [String(300 + n), [`G${n}`, "gold"]]),
    ]) as Picks["augments"];
    const own = [...Array.from({ length: 8 }, (_, n) => [200 + n, 0.5 - n * 0.01]), ...Array.from({ length: 8 }, (_, n) => [300 + n, 0.6 - n * 0.01])] as [number, number][];
    const p: Picks = { ...picks, augments: aug, champions: { Ashe: own }, pairs: {} };
    const ranked = rankAugments(p, "Ashe", []);
    const offered = [{ id: 200 }, { id: 205 }, { id: 207 }];
    const plain = rerollAdvice(p, ranked, offered, []);
    const cl = rerollAdvice(p, ranked, offered, [], { headliner: "Command Line" });
    expect(plain?.hacked).toBeUndefined();
    expect(cl?.hacked).toBe(true);
    expect(cl?.action).toBe("reroll");
    expect(cl!.gain).toBeGreaterThan(plain!.gain);
    // One reroll used on this screen: the rest are normal again.
    expect(rerollAdvice(p, ranked, offered, [], { headliner: "Command Line", rerolled: [999, 207] })?.hacked).toBeUndefined();
    const tie = [{ id: 200, score: 50, gold: 200 }, { id: 201, score: 50, gold: 700 }, { id: 202, score: 40, gold: 500 }];
    expect(rerollAdvice(p, ranked, tie, [])?.best).toBe(200);
    expect(rerollAdvice(p, ranked, tie, [], { headliner: "Debonair" })?.best).toBe(201);
  });

  it("fills a start from the recipes: owned parts count, the biggest part that fits goes first", () => {
    const recipes = { 1: ["Part", 400, []], 2: ["Other", 300, []], 3: ["Mid", 900, [1, 1]], 4: ["Big", 2000, [3, 2]] } as unknown as Kinds["recipes"];
    expect(fillStart([1], [4], 1000, recipes)).toEqual([3]);
    expect(fillStart([1], [4], 700, recipes)).toEqual([1, 2]);
    expect(fillStart([], [4], 2000, recipes)).toEqual([4]);
    expect(fillStart([1], [4], 400, recipes)).toBeNull();
  });

  it("never plans two items one champion's players treat as either-or (rolePairs, Nico's card 2026-12-10)", async () => {
    // pooled archive pairs (role-pairs.json) and the role substitutes (Blackfire / Luden's), both ways round
    expect(rolePair("Seraphine", 6617, 6655)).toBe(true);
    expect(rolePair("Seraphine", 6655, 6617)).toBe(true);
    expect(rolePair("Ahri", 2503, 6655, [[2503, 6655]])).toBe(true);
    expect(rolePair("Ahri", 2503, 3089)).toBe(false);
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds;
    const pk = (await picksJSON()) as Picks;
    // Ahri who opened Blackfire Torch: the path doesn't add Luden's later (Nico 2026-12-10)
    const ahri = champs.find((c) => c.id === "Ahri")!;
    const p = plan({ champ: ahri, kinds: k, picks: pk, fit: null, game: { champ: "Ahri", items: [2503], level: 9 }, taken: [] });
    expect(ids(p.path).map((i) => i % 10000)).not.toContain(6655);
    RULES.rolePairs.on = false;
    try { expect(rolePair("Seraphine", 6617, 6655)).toBe(false); } finally { RULES.rolePairs.on = true; }
  }, 60_000);

  it("buying the Weapon of Destiny item the path put first doesn't count as skipping the path's first item (destinyFirst, ownedReplan: Akshan)", async () => {
    // Nico's Akshan game 2026-12-11: Weapon of Destiny made Blade of the Ruined King the first legendary; once bought, the
    // card's first item (Yun Tal) counted as skipped and went last, and Infinity Edge came next with no crit yet
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, pk = (await picksJSON()) as Picks;
    const c = champs.find((x) => x.id === "Akshan")!;
    const enemies = ["Belveth", "Sylas", "Sion", "Aurora", "Yasuo"].map((e) => ({ champ: e, items: [] as number[], level: 6 }));
    const run = (items: number[]) => plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: "Akshan", items, level: 9, enemies }, taken: [3081] });
    const d = run([]).next[0];
    expect(d).toBeTruthy();
    const destiny = itemId(d.icon)!;
    const before = ids(run([]).path).filter((i) => i !== destiny && !k.boots.includes(i!))[0];
    const after = run([destiny]);
    expect(itemId(after.next.find((x) => !k.boots.includes(itemId(x.icon)!))!.icon)).toBe(before);
    expect(after.rules).not.toContain("ownedReplan");
  }, 60_000);

  it("Weapon of Destiny's off-type Weapon switches to the champion's build of its type (destinySwitch, every champion's real data)", async () => {
    // Nico 2026-12-13 card "Switch build": the holders' own best Weapon of the other damage type than the path (Jax's
    // Endless Hunger on an AP path) was left out by destinyFirst's type check; the plan now takes the champion's own
    // build of the Weapon's type, and not once another legendary is finished
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, pk = (await picksJSON()) as Picks;
    const pure = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
    const typeOf = (list: number[]) => { const ap = list.filter((i) => pure(i) === "ap").length, ad = list.filter((i) => pure(i) === "ad").length; return ap > ad ? "ap" : ad > ap ? "ad" : ""; };
    const switched: string[] = [], bad: string[] = [];
    for (const c of champs) {
      const p = plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [] }, taken: [3081] });
      if (!p.rules.includes("destinySwitch")) continue;
      switched.push(c.id);
      const d = c.destinyReal!;
      if (!ids(p.path).map((i) => ownedId(i!)).includes(d)) bad.push(`${c.id}: ${d} not in ${ids(p.path)}`);
      if (typeOf(ids(p.path).map((i) => ownedId(i!))) !== pure(d)) bad.push(`${c.id}: path ${ids(p.path)} not ${pure(d)}`);
      // the path is one of the champion's own style tabs, before augmentCloseCall trades a core item for one that does
      // better with a held augment (its own test above): Miss Fortune's AP tab, Rabadon's for Banshee's Veil with
      // Weapon of Destiny from the 2026-12-26 data. Also before holderStyle fits the build to what the augment's holders
      // buy (tested on its own): Kog'Maw's on-hit tab from the 2026-12-28 data, Berserker's for Gluttonous Greaves
      RULES.augmentCloseCall.on = false;
      RULES.holderStyle.on = false;
      let tab: ReturnType<typeof plan>;
      try { tab = plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [] }, taken: [3081] }); } finally { RULES.augmentCloseCall.on = true; RULES.holderStyle.on = true; }
      if (!tab.rules.includes("destinySwitch")) bad.push(`${c.id}: no switch without augmentCloseCall and holderStyle`);
      if (!(c.builds ?? []).some((b) => ids(b.items ?? []).every((i) => ids(tab.path).includes(i)))) bad.push(`${c.id}: path ${ids(tab.path)} is not a tab's core`);
      // another legendary finished first: no switch
      const other = ids(c.items ?? []).find((i) => (k.recipes[i!]?.[1] ?? 0) >= 2000 && !k.boots.includes(i!) && ownedId(i!) !== d);
      if (other && plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [other] }, taken: [3081] }).rules.includes("destinySwitch")) bad.push(`${c.id}: switched after ${other}`);
      // without the augment, nothing changes
      if (plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [] }, taken: [] }).rules.includes("destinySwitch")) bad.push(`${c.id}: switched without the augment`);
    }
    expect(bad).toEqual([]);
    expect(switched.length).toBeGreaterThan(0);
  }, 60_000);

  it("Weapon of Destiny's item is Next with the augment held even when every core place is a must-have (destinyFirst, every champion's real data)", async () => {
    // Nico 2026-12-13: "Endless hunger item isn't recommended first when augment is taken first". With every core
    // place a must-have, the Weapon went after the core and a path reading its later slots from slotRows dropped it
    // (Zeri's Endless Hunger, Morgana's and Nidalee's Stormsurge were never Next)
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, pk = (await picksJSON()) as Picks;
    const lost: string[] = [];
    for (const c of champs) {
      if (!c.destiny) continue;
      const d = itemId(c.destiny.icon)!;
      const p = plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [] }, taken: [3081] });
      // the path holds it whenever the engine added it (an item of the other damage type is left out: wrongType)
      if (p.rules.includes("destinyFirst") && !ids(p.path).includes(d)) lost.push(`${c.id}: ${d} not in ${ids(p.path)}`);
      if (p.rules.includes("destinyFirst") && ids(p.next.filter((x) => !k.boots.includes(itemId(x.icon)!)))[0] !== d) lost.push(`${c.id}: Next ${ids(p.next)} not ${d}`);
    }
    expect(lost).toEqual([]);
    const zeri = champs.find((x) => x.id === "Zeri")!;
    if (zeri.destiny) expect(ids(plan({ champ: zeri, kinds: k, picks: pk, fit: null, game: { champ: "Zeri", items: [] }, taken: [3081] }).next)[0]).toBe(itemId(zeri.destiny.icon));
  }, 60_000);

  it("never plans two items of one limit group, on any champion's real data", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds;
    const pk = (await picksJSON()) as Picks;
    const rules = itemRules(k);
    const bad: string[] = [];
    for (const c of champs)
      for (const taken of [[], [3081], [1029], [1152]]) {
        const p = plan({ champ: c, kinds: k, picks: pk, fit: null, game: { champ: c.id, items: [] }, taken });
        const path = ids(p.path);
        if (path.length > 6) bad.push(`${c.id} [${taken}]: ${path.length} items`);
        // with no augments, the app shows the site card's path (both lead with a first-buy item, lib/engine/first-buys.ts)
        if (!taken.length && c.full?.length && path.join() !== cardBuyOrder([...ids(c.items ?? []), ...ids(c.full)], (i) => k.boots.includes(i)).join()) bad.push(`${c.id}: path differs from the site card: ${path} vs ${cardBuyOrder([...ids(c.items ?? []), ...ids(c.full)], (i) => k.boots.includes(i))}`);
        // two different Tear items may share a path: the game blocks only buying one while another stacks (plan)
        const tears = (a: number, b: number) => TEAR_ITEMS.has(ownedId(a)) && TEAR_ITEMS.has(ownedId(b)) && ownedId(a) !== ownedId(b);
        path.forEach((a, i) => path.slice(i + 1).forEach((b) => rules.clash(a, b) && !tears(a, b) && bad.push(`${c.id} [${taken}]: ${a} + ${b}`)));
      }
    expect(bad).toEqual([]);
    expect(champs.filter((c) => c.destiny).length).toBeGreaterThan(100);
  }, 60_000);
});

describe("HEARTSTEEL stickers (estimated)", () => {
  const icon = (id: number) => ({ name: String(id), icon: `/x/${id}.png` });
  const kinds = { champions: { Mage: 1, Marksman: 0 }, items: { "1": ["ap", "haste"], "2": ["ad", "as"] }, boots: [], recipes: {} } as unknown as Kinds;
  const mage = { id: "Mage", items: [icon(1)] } as OverlayChamp;
  const adc = { id: "Marksman", items: [icon(2)] } as OverlayChamp;
  const picks = { augments: {}, champions: { Mage: [[1404, -0.005, 50, 1]] }, pairs: {}, styles: {} } as unknown as Picks;

  it("values only stats the champion uses", () => {
    const yMage = stickerValue("Yone", mage, kinds, picks)!;
    const yAdc = stickerValue("Yone", adc, kinds, picks)!;
    expect(yMage.parts.find((p) => p.stat === "attack speed")!.used).toBe(0);
    expect(yAdc.parts.find((p) => p.stat === "attack speed")!.used).toBe(1);
    expect(yMage.gold).toBe(1000); // 20 haste only
    expect(stickerValue("Ezreal", mage, kinds, picks)!.parts.find((p) => p.stat === "attack damage")!.used).toBe(0);
    expect(yAdc.why).toMatch(/estimated/);
  });

  it("per-level bonuses use the average level from the pick to 18; Aphelios follows Stats!", () => {
    expect(stickerValue("Sett", adc, kinds, picks, 1)!.gold).toBe(Math.round(30 * 9.5 * 400 / 150 * 0.5));
    expect(stickerValue("Aphelios", mage, kinds, picks)!.points).toBeCloseTo(0.5, 5);
    expect(stickerValue("Nobody", mage, kinds, picks)).toBeNull();
    expect(Object.keys(STICKERS)).toHaveLength(6);
  });

  it("adds the sticker's points to that augment's ranking", () => {
    // ids with no augmentRound row (augment-round-lift.json), so only the sticker moves them
    const p = { augments: {}, champions: { Mage: [[990001, 0.01, 50, 1], [990002, 0.005, 50, 1]] }, pairs: {}, styles: {} } as unknown as Picks;
    expect(rankAugments(p, "Mage", [])[0].id).toBe(990001);
    expect(rankAugments(p, "Mage", [], { stickers: { 990002: 1 } })[0].id).toBe(990002);
  });
});

describe("split skill orders", () => {
  it("never split into the ability the champion maxes first", async () => {
    const { CHAMPION_SPLITS, CHAMPION_SKILLS } = await import("@/lib/augment-skills");
    for (const [champ, split] of Object.entries(CHAMPION_SPLITS)) {
      const order = CHAMPION_SKILLS[champ];
      if (order) expect(order[0], champ).not.toBe(split.first);
    }
  });
});

describe("crit cap (critCap)", () => {
  it("swaps a crit pick for the slot's non-crit one at 100% crit, never for Yasuo", async () => {
    const { plan, CRIT_CONVERTERS } = await import("@/lib/engine/build-engine");
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ0 = {
      id: "KogMaw",
      skills: ["Q", "E", "W"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Yun Tal Wildarrows", icon: icon(3032) }],
      laterSlots: [{ slot: 2, items: [{ name: "Infinity Edge", icon: icon(3031), deepScore: 70, tie: true }, { name: "Lord Dominik's Regards", icon: icon(3036), deepScore: 68, tie: true }] }],
    };
    const kinds = {
      champions: { KogMaw: 0.1, Tristana: 0.1, Yasuo: 0.1 },
      items: { "3031": ["ad", "crit"], "3036": ["ad"], "3032": ["ad", "crit", "as"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "3036": ["Lord Dominik's Regards", 3100, []], "3032": ["Yun Tal Wildarrows", 3000, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    const g = (champ: string, crit: number) => ({ champ, items: [3006, 3032], stats: [crit, 1.5, 0], level: 11 });
    const at = (champ: string, crit: number) => plan({ champ: { ...champ0, id: champ }, kinds, picks: null, fit: null, game: g(champ, crit), taken: [] } as never);
    expect(at("KogMaw", 0.6).path.map((x) => x.name)).toContain("Infinity Edge");
    const capped = at("KogMaw", 1);
    expect(capped.path.map((x) => x.name)).toContain("Lord Dominik's Regards");
    expect(capped.rules).toContain("critCap");
    // critOvercapWorth (Nico 2026-11-28: "allow overcapping if it's worth it"): Kindred keeps Infinity Edge past 100%,
    // it beats the non-crit swap in the simulator table (crit-overcap.json) and her full builds back a 4th crit item
    // (critFourthData); Tristana's full builds don't (too few 4-crit games), so her Infinity Edge gives way
    const kin = plan({ champ: { ...champ0, id: "Kindred" }, kinds: { ...(kinds as object), champions: { Kindred: 0.1 } } as never, picks: null, fit: null, game: g("Kindred", 1), taken: [] } as never);
    expect(kin.path.map((x) => x.name)).toContain("Infinity Edge");
    expect(kin.rules).toContain("critOvercapWorth");
    expect(at("Tristana", 1).path.map((x) => x.name)).not.toContain("Infinity Edge");
    expect(CRIT_CONVERTERS.has("yasuo")).toBe(true);
    expect(at("Yasuo", 1).path.map((x) => x.name)).toContain("Infinity Edge");
    // Nico 2026-11-27: a firm swap, also when the non-crit option is clearly behind (no near tie)
    const far = { ...champ0, laterSlots: [{ slot: 2, items: [{ name: "Infinity Edge", icon: icon(3031), deepScore: 70 }, { name: "Lord Dominik's Regards", icon: icon(3036), deepScore: 55 }] }] };
    const atFar = (crit: number) => plan({ champ: far, kinds, picks: null, fit: null, game: g("KogMaw", crit), taken: [] } as never).path.map((x) => x.name);
    expect(atFar(0.6)).toContain("Infinity Edge");
    expect(atFar(1)).toContain("Lord Dominik's Regards");
    expect(atFar(1)).not.toContain("Infinity Edge");
    // critCapAhead (Nico 2026-11-28): with a crit augment, unbought crit items ahead count (25% each)
    const ahead = (taken: number[]) => plan({ champ: champ0, kinds, picks: null, fit: null, game: { champ: "KogMaw", items: [3006], stats: [0.75, 1.5, 0], level: 9 }, taken } as never);
    expect(ahead([]).path.map((x) => x.name)).toContain("Infinity Edge");
    const it = ahead([1047]);
    expect(it.path.map((x) => x.name)).toContain("Lord Dominik's Regards");
    expect(it.rules).toContain("critCapAhead");
    expect(plan({ champ: champ0, kinds, picks: null, fit: null, game: { champ: "KogMaw", items: [3006], stats: [0.5, 1.5, 0], level: 9 }, taken: [1047] } as never).path.map((x) => x.name)).toContain("Infinity Edge");
  });

  it("swaps a card-core crit item too at 100% live crit, never only ahead (critCapPath)", async () => {
    // All-player replay 2026-12-24: Draven at 100% crit (Collector, Rapid Firecannon, Infinity Edge, Jeweled Bracelet)
    // was told to buy his core Essence Reaver; critCap only walks the later slots
    const { plan } = await import("@/lib/engine/build-engine");
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ = {
      id: "KogMaw",
      skills: ["Q", "E", "W"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Yun Tal Wildarrows", icon: icon(3032) }, { name: "Infinity Edge", icon: icon(3031) }],
      laterSlots: [{ slot: 1, items: [{ name: "Lord Dominik's Regards", icon: icon(3036), deepScore: 70 }, { name: "Bloodthirster", icon: icon(3072), deepScore: 66 }] }],
    };
    const kinds = {
      champions: { KogMaw: 0.1 },
      items: { "3031": ["ad", "crit"], "3036": ["ad"], "3072": ["ad"], "3032": ["ad", "crit", "as"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "3036": ["Lord Dominik's Regards", 3100, []], "3072": ["Bloodthirster", 3400, []], "3032": ["Yun Tal Wildarrows", 3000, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    const at = (crit: number, taken: number[] = []) => plan({ champ, kinds, picks: null, fit: null, game: { champ: "KogMaw", items: [3006, 3032], stats: [crit, 1.5, 0], level: 13 }, taken } as never);
    expect(at(0.6).path.map((x) => x.name)).toContain("Infinity Edge");
    const capped = at(1);
    expect(capped.path.map((x) => x.name)).not.toContain("Infinity Edge");
    expect(capped.path.map((x) => x.name)).toEqual(expect.arrayContaining(["Lord Dominik's Regards", "Bloodthirster"]));
    expect(capped.rules).toContain("critCapPath");
    // only ahead (75% live with a crit augment): a core Infinity Edge still pays
    expect(at(0.75, [1047]).path.map((x) => x.name)).toContain("Infinity Edge");
  });

  it("past 100% live crit, real games still swap a crit item the overcap table keeps (critOvercapData: Lucian)", async () => {
    // Lucian's real leads (item-real-lead.json): Edge of Night clearly ahead of The Collector; the simulator's table
    // keeps The Collector past 100% (its one tested swap gained nothing)
    const { plan, clearLead } = await import("@/lib/engine/build-engine");
    expect(clearLead("Lucian", 3814, 6676)).toBe(true);
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ = {
      id: "Lucian",
      skills: ["Q", "E", "W"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Navori Flickerblade", icon: icon(6675) }, { name: "Infinity Edge", icon: icon(3031) }],
      laterSlots: [{ slot: 1, items: [{ name: "The Collector", icon: icon(6676), deepScore: 70 }, { name: "Edge of Night", icon: icon(3814), deepScore: 60 }] }],
    };
    const kinds = {
      champions: { Lucian: 0.1 },
      items: { "3031": ["ad", "crit"], "6675": ["ad", "crit", "as"], "6676": ["ad", "crit"], "3814": ["ad"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "6675": ["Navori Flickerblade", 2650, []], "6676": ["The Collector", 3000, []], "3814": ["Edge of Night", 2800, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    const at = (crit: number) => plan({ champ, kinds, picks: null, fit: null, game: { champ: "Lucian", items: [3006, 6675, 3031], stats: [crit, 1.5, 0], level: 14 }, taken: [] } as never);
    expect(at(0.5).path.map((x) => x.name)).toContain("The Collector");
    const capped = at(1);
    expect(capped.path.map((x) => x.name)).toContain("Edge of Night");
    expect(capped.path.map((x) => x.name)).not.toContain("The Collector");
    expect(capped.rules).toContain("critOvercapData");
  });

  it("past 100% live crit, a crit item's data swap keeps its damage type (critOvercapData: Nico's Ashe 2026-12-24)", async () => {
    // Ashe's real leads put Lich Bane (her AP style's item, 6.2) clearly ahead of Infinity Edge (2.0); on her AD path it
    // took Infinity Edge's slot and stickToType turned it back into Infinity Edge. Now an AP item never replaces a crit item.
    const { plan, clearLead } = await import("@/lib/engine/build-engine");
    expect(clearLead("Ashe", 3100, 3031)).toBe(true);
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ = {
      id: "Ashe",
      skills: ["Q", "W", "E"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Yun Tal Wildarrows", icon: icon(3032) }, { name: "Runaan's Hurricane", icon: icon(3085) }],
      laterSlots: [{ slot: 1, items: [{ name: "Infinity Edge", icon: icon(3031), deepScore: 70 }, { name: "Lich Bane", icon: icon(3100), deepScore: 66 }] }],
    };
    const kinds = {
      champions: { Ashe: 0.1 },
      items: { "3031": ["ad", "crit"], "3032": ["ad", "crit", "as"], "3085": ["ad", "crit", "as", "onhit"], "3100": ["ap"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "3032": ["Yun Tal Wildarrows", 3000, []], "3085": ["Runaan's Hurricane", 2650, []], "3100": ["Lich Bane", 3200, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    const capped = plan({ champ, kinds, picks: null, fit: null, game: { champ: "Ashe", items: [3006, 3032, 3085], stats: [1, 1.5, 0], level: 16 }, taken: [] } as never);
    expect(capped.path.map((x) => x.name)).not.toContain("Lich Bane");
    expect(capped.rules).not.toContain("critOvercapData");
  });

  it("past 100% live crit, a 4th crit item needs the champion's own full builds (critFourthData: Ashe gives way, Zeri keeps)", async () => {
    // Ashe's 4-crit full builds are too few to back a 4th crit item, and her real games tie Infinity Edge with Blade of the
    // Ruined King (no clear lead), so only critFourthData swaps the Infinity Edge the overcap table keeps
    const { plan, clearLead, critFourthBacked, RULES } = await import("@/lib/engine/build-engine");
    expect(clearLead("Ashe", 3153, 3031)).toBe(false);
    expect(critFourthBacked("Ashe")).toBe(false);
    expect(critFourthBacked("Zeri")).toBe(true);
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ = {
      id: "Ashe",
      skills: ["Q", "W", "E"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Yun Tal Wildarrows", icon: icon(3032) }, { name: "Runaan's Hurricane", icon: icon(3085) }],
      laterSlots: [{ slot: 1, items: [{ name: "Infinity Edge", icon: icon(3031), deepScore: 70 }, { name: "Blade of The Ruined King", icon: icon(3153), deepScore: 68 }] }],
    };
    const kinds = {
      champions: { Ashe: 0.1 },
      items: { "3031": ["ad", "crit"], "3032": ["ad", "crit", "as"], "3085": ["ad", "crit", "as", "onhit"], "3153": ["ad", "as", "onhit"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "3032": ["Yun Tal Wildarrows", 3000, []], "3085": ["Runaan's Hurricane", 2650, []], "3153": ["Blade of The Ruined King", 3200, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    const at = () => plan({ champ, kinds, picks: null, fit: null, game: { champ: "Ashe", items: [3006, 3032, 3085], stats: [1, 1.5, 0], level: 16 }, taken: [] } as never);
    const on = at();
    expect(on.path.map((x) => x.name)).toContain("Blade of The Ruined King");
    expect(on.path.map((x) => x.name)).not.toContain("Infinity Edge");
    expect(on.rules).toContain("critFourthData");
    // Zeri's full builds back a 4th crit item: the simulator table's own Infinity Edge swap waits too
    const zeri = plan({ champ: { ...champ, id: "Zeri" }, kinds: { ...(kinds as object), champions: { Zeri: 0.1 } } as never, picks: null, fit: null, game: { champ: "Zeri", items: [3006, 3032, 3085], stats: [1, 1.5, 0], level: 16 }, taken: [] } as never);
    expect(zeri.path.map((x) => x.name)).toContain("Infinity Edge");
    RULES.critFourthData.on = false;
    try {
      expect(at().path.map((x) => x.name)).toContain("Infinity Edge");
    } finally {
      RULES.critFourthData.on = true;
    }
  });

  it("looks ahead with Stat Anvil crit as with a crit augment (critCapAhead, anvilCrit)", async () => {
    const { plan } = await import("@/lib/engine/build-engine");
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ = {
      id: "KogMaw",
      skills: ["Q", "E", "W"],
      items: [{ name: "Berserker's Greaves", icon: icon(3006) }, { name: "Yun Tal Wildarrows", icon: icon(3032) }],
      laterSlots: [{ slot: 2, items: [{ name: "Infinity Edge", icon: icon(3031), deepScore: 70, tie: true }, { name: "Lord Dominik's Regards", icon: icon(3036), deepScore: 68, tie: true }] }],
    };
    const kinds = {
      champions: { KogMaw: 0.1 },
      items: { "3031": ["ad", "crit"], "3036": ["ad"], "3032": ["ad", "crit", "as"], "3006": ["as"] },
      boots: [3006],
      recipes: { "3031": ["Infinity Edge", 3500, []], "3036": ["Lord Dominik's Regards", 3100, []], "3032": ["Yun Tal Wildarrows", 3000, []], "3006": ["Berserker's Greaves", 1100, []] },
    } as never;
    // 75% crit from three Gold crit shards, nothing bought: Yun Tal (25%) lands at 100%, so Infinity Edge after it gives way
    const at = (anvilCrit?: number) => plan({ champ, kinds, picks: null, fit: null, game: { champ: "KogMaw", items: [], stats: [0.75], ...(anvilCrit !== undefined ? { anvilCrit } : {}) }, taken: [] } as never);
    expect(at().path.map((x) => x.name)).toContain("Infinity Edge");
    const anvil = at(0.75);
    expect(anvil.path.map((x) => x.name)).toContain("Lord Dominik's Regards");
    expect(anvil.path.map((x) => x.name)).not.toContain("Infinity Edge");
    expect(anvil.rules).toContain("critCapAhead");
  });
});

describe("a switch to the most played style when the card shows another (baseStyle)", () => {
  it("Ashe's crit card with Marksmage switches to her own AP build (AP is 92% of her games)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const k = (await kindsJSON()) as Kinds, p0 = (await picksJSON()) as Picks;
    const ashe = champs.find((x) => x.id === "Ashe")!;
    const r = plan({ champ: ashe, kinds: k, picks: p0, fit: null, game: { champ: "Ashe", items: [] }, taken: [1129] });
    expect(r.switched?.style).toBe("AP");
    expect(r.switched?.classWide).toBe(false);
    expect(plan({ champ: ashe, kinds: k, picks: p0, fit: null, game: { champ: "Ashe", items: [] }, taken: [] }).switched).toBeNull();
  }, 30_000);
});

describe("Back To Basics seals ultimate items (sealedUlt)", () => {
  it("drops Axiom Arc from core and later slots once Back To Basics is taken, keeps one you own", async () => {
    const { plan } = await import("@/lib/engine/build-engine");
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const champ0 = {
      id: "Zed", skills: ["Q", "E", "W"],
      items: [{ name: "Gluttonous Greaves", icon: icon(3008) }, { name: "Axiom Arc", icon: icon(6696) }, { name: "Voltaic Cyclosword", icon: icon(6699) }],
      laterSlots: [{ slot: 3, items: [{ name: "Malignance", icon: icon(3118) }, { name: "Serylda's Grudge", icon: icon(6694) }] },
        { slot: 4, items: [{ name: "Edge of Night", icon: icon(3814) }, { name: "Youmuu's Ghostblade", icon: icon(3142) }] }],
    };
    const kinds = {
      champions: { Zed: 0.1 },
      items: { "6696": ["ad", "haste", "armorpen", "ult"], "6699": ["ad", "armorpen"], "3118": ["ap", "haste", "ult"], "6694": ["ad", "armorpen"], "3814": ["ad", "armorpen"], "3142": ["ad", "armorpen"] },
      boots: [3008],
      recipes: { "6696": ["Axiom Arc", 3000, []], "6699": ["Voltaic Cyclosword", 3000, []], "3118": ["Malignance", 2700, []], "6694": ["Serylda's Grudge", 3200, []], "3814": ["Edge of Night", 2900, []], "3142": ["Youmuu's Ghostblade", 2800, []], "3008": ["Gluttonous Greaves", 1100, []] },
    } as never;
    const at = (taken: number[], items: number[] = []) => plan({ champ: champ0, kinds, picks: null, fit: null, game: { champ: "Zed", items, level: 9 }, taken } as never);
    expect(at([]).path.map((x) => x.name)).toContain("Axiom Arc");
    const b = at([1004]);
    expect(b.path.map((x) => x.name)).not.toContain("Axiom Arc");
    expect(b.path.map((x) => x.name)).not.toContain("Malignance");
    expect(b.path.map((x) => x.name)).toContain("Serylda's Grudge");
    expect(b.rules).toContain("sealedUlt");
    // already bought: it stays
    expect(at([1004], [6696]).path.map((x) => x.name)).toContain("Axiom Arc");
  });
});

describe("a magic kit's crit build waits for a crit augment (jgCrit)", () => {
  it("Sylas without Jeweled Gauntlet takes his AP style; with it keeps Infinity Edge", async () => {
    const { plan } = await import("@/lib/engine/build-engine");
    const icon = (id: number) => `/assets/dd/16.23.1/img/item/${220000 + id}.png`;
    const crit = [{ name: "Void Staff", icon: icon(3135) }, { name: "Infinity Edge", icon: icon(3031) }];
    const ap = [{ name: "Lich Bane", icon: icon(3100) }, { name: "Shadowflame", icon: icon(4645) }];
    const champ0 = { id: "Sylas", skills: ["W", "Q", "E"], items: crit, builds: [{ style: "crit", share: 0.12, deepScore: 71, items: crit }, { style: "ap", share: 0.88, deepScore: 38, items: ap }] };
    const kinds = {
      champions: { Sylas: 0.7 },
      items: { "3135": ["ap", "magicpen"], "3031": ["ad", "crit"], "3100": ["ap", "haste"], "4645": ["ap", "magicpen"] },
      boots: [],
      recipes: { "3135": ["Void Staff", 3000, []], "3031": ["Infinity Edge", 3500, []], "3100": ["Lich Bane", 3200, []], "4645": ["Shadowflame", 3200, []] },
    } as never;
    const why = { follow: {}, kit: {}, traits: { Sylas: { physical: false, tank: false, melee: true } } };
    const at = (taken: number[], physical = false) => plan({ champ: champ0, kinds, picks: null, fit: null, game: { champ: "Sylas", items: [], level: 3 }, taken,
      why: { ...why, traits: { Sylas: { ...why.traits.Sylas, physical } } } } as never);
    const no = at([]);
    expect(no.path.map((x) => x.name)).toEqual(expect.arrayContaining(["Lich Bane", "Shadowflame"]));
    expect(no.path.map((x) => x.name)).not.toContain("Infinity Edge");
    expect(no.rules).toContain("jgCrit");
    expect(at([1048]).path.map((x) => x.name)).toContain("Infinity Edge");
    expect(at([], true).path.map((x) => x.name)).toContain("Infinity Edge");
  });
});

describe("augments tip a weaker split (splitAugments)", () => {
  it("is off (Nico 2026-11-28): a Bread augment leaves the split and order alone", async () => {
    const { splitFor, RULES } = await import("@/lib/engine/build-engine");
    expect(RULES.splitAugments.on).toBe(false);
    const weak = { first: "Q", points: 3, weak: true };
    expect(splitFor(["W", "Q", "E"], weak, [1103])).toMatchObject({ order: ["W", "Q", "E"], split: weak, tipped: false });
  });
  it("when switched on, maxes the favored ability and keeps the split otherwise", async () => {
    const { splitFor, RULES } = await import("@/lib/engine/build-engine");
    RULES.splitAugments.on = true;
    const weak = { first: "Q", points: 3, weak: true };
    expect(splitFor(["W", "Q", "E"], weak, []).split).toEqual(weak);
    expect(splitFor(["W", "Q", "E"], weak, [1103])).toMatchObject({ order: ["Q", "W", "E"], split: undefined, tipped: true });
    expect(splitFor(["W", "Q", "E"], weak, [3171])).toMatchObject({ order: ["W", "Q", "E"], split: undefined, tipped: true });
    expect(splitFor(["W", "Q", "E"], weak, [1103, 1150]).split).toEqual(weak);
    expect(splitFor(["W", "Q", "E"], weak, [1151]).split).toEqual(weak);
    // Katarina and Kayn's splits aren't weak: augments don't move them.
    expect(splitFor(["E", "Q", "W"], { first: "Q", points: 3 }, [1103]).tipped).toBe(false);
    RULES.splitAugments.on = false;
  });
});

describe("transmuteDraw", () => {
  // 10 Prismatics scored 0.10 down to 0.01, 10 Silvers at 0.02, and the two random-draw cards.
  const aug = Object.fromEntries([
    ...Array.from({ length: 10 }, (_, n) => [String(500 + n), [`P${n}`, "prismatic"]]),
    ...Array.from({ length: 10 }, (_, n) => [String(600 + n), [`S${n}`, "silver"]]),
    ["1238", ["Transmute: Prismatic", "gold"]],
    ["12317", ["Pandora's Box", "prismatic"]],
  ]) as Picks["augments"];
  const own = [
    ...Array.from({ length: 10 }, (_, n) => [500 + n, 0.1 - n * 0.01]),
    ...Array.from({ length: 10 }, (_, n) => [600 + n, -0.02]),
    [1238, 0], [12317, -0.03],
  ] as [number, number][];
  const p: Picks = { ...picks, augments: aug, champions: { Ashe: own }, pairs: {} };
  const at = (id: number, taken: number[] = [], seen: number[] = []) => rankAugments(p, "Ashe", taken, { seen }).find((a) => a.id === id)!;

  it("a Transmute is worth more once weak augments of its tier are gone", () => {
    expect(at(1238).draw).toBeUndefined();
    // The 4 weakest Prismatics were shown: the pool's average rises from 5.5 to 7.5 points; x 0.61.
    const later = at(1238, [], [506, 507, 508, 509]);
    expect(later.draw).toBeCloseTo(0.61 * 2, 5);
    expect(later.score).toBeCloseTo(1.22 + (later.round ?? 0), 5); // + its real lift at round 1 (augmentRound)
    // The strongest ones gone: worth less.
    expect(at(1238, [], [500, 501, 502, 503]).draw!).toBeLessThan(0);
  });

  it("Pandora's Box gains from weak augments held and loses their synergy", () => {
    const weak = at(12317, [600, 601]);
    // Each held Silver (-2) becomes a random Prismatic (avg 5.5): 0.61 x 7.5 each.
    expect(weak.draw).toBeCloseTo(2 * 0.61 * 7.5, 5);
    const paired: Picks = { ...p, pairs: { Ashe: [[600, 601, 3]] } };
    const lost = rankAugments(paired, "Ashe", [600, 601]).find((a) => a.id === 12317)!;
    expect(lost.draw).toBeCloseTo(2 * 0.61 * 7.5 - 3, 5);
    // Holding strong Prismatics instead: a loss.
    expect(at(12317, [500, 501]).draw!).toBeLessThan(0);
  });
});

describe("slotFirst", () => {
  const path = [3006, 3031, 3036, 3094].map((id) => ({ name: `#${id}`, icon: `${id}.png` }));
  const name = (id: number) => `#${id}`;
  const g = (o: Partial<Parameters<typeof slotCue>[0]>) => ({ champ: "Ashe", items: [3094, 3031, 3006], ...o });

  it("Weapon of Destiny on offer: move the champion's best Weapon item to slot 1", () => {
    expect(slotCue(g({ offer: [WEAPON_OF_DESTINY] }), [], path, 3031, kinds, name)).toMatchObject({ item: 3031, estimated: false });
    // Already first, or only one Legendary: nothing to say.
    expect(slotCue(g({ items: [3031, 3094], offer: [WEAPON_OF_DESTINY] }), [], path, 3031, kinds, name)).toBeNull();
    expect(slotCue(g({ items: [3094, 3006], offer: [WEAPON_OF_DESTINY] }), [], path, 3094, kinds, name)).toBeNull();
    // slotAlways: while Weapon of Destiny can still come (not taken, under two augments), its item stays the pick.
    expect(slotCue(g({}), [], path, 3031, kinds, name)).toMatchObject({ item: 3031, estimated: true });
    expect(slotCue(g({}), [1, 2], path, 3094, kinds, name)).toMatchObject({ item: 3031 });
    // K/DA's extra screen between the 2nd and 3rd can still offer it (Nico 2026-12-24, his K/DA Zeri game)
    expect(slotCue(g({ headliner: "K/DA" }), [1, 2], path, 3031, kinds, name)).toMatchObject({ item: 3031, why: expect.stringContaining(`#${WEAPON_OF_DESTINY}`) });
    expect(slotCue(g({}), [1, 2], path, 3031, kinds, name)).toMatchObject({ item: 3031, why: expect.stringContaining(`#${KING_ME}`) });
    expect(slotCue(g({ headliner: "K/DA" }), [1, 2, 3], path, 3031, kinds, name)).toMatchObject({ item: 3031, why: expect.stringContaining(`#${KING_ME}`) });
  });

  it("destinyBound: Weapon of Destiny's offer moves by the bound Legendary's real lift as the champion's Weapon", () => {
    const lift = { destinyLift: { "3031": 2.5, "3094": -4 } };
    // the first finished Legendary in slot order binds; boots and parts don't count
    expect(destinyBoundPoints(lift, [3006, 3094, 3031], kinds)).toBe(-4);
    expect(destinyBoundPoints(lift, [1036, 3031, 3094], kinds)).toBe(2.5);
    // none finished (the Weapon is still yours to pick) or no data for the item: no change
    expect(destinyBoundPoints(lift, [3006, 1036], kinds)).toBe(0);
    expect(destinyBoundPoints(lift, [3036], kinds)).toBe(0);
    expect(destinyBoundPoints(null, [3094], kinds)).toBe(0);
  });

  it("King Me and an ally Ornn at 13-17: your earliest path item goes to slot 1 (estimated)", () => {
    expect(slotCue(g({}), [KING_ME], path, null, kinds, name)).toMatchObject({ item: 3031, estimated: true });
    expect(slotCue(g({ allies: [{ champ: "Ornn", level: 14 }] }), [], path, null, kinds, name)?.item).toBe(3031);
    expect(slotCue(g({ champ: "Ornn", level: 12 }), [], path, null, kinds, name)?.item).toBe(3031);
  });

  it("slotAlways: with 2+ Legendaries the cue always names a slot-1 item from what you own; nothing with one", () => {
    expect(slotCue(g({ allies: [{ champ: "Ornn", level: 12 }] }), [], path, null, kinds, name)).toMatchObject({ item: 3031, why: expect.stringContaining("Ornn") });
    expect(slotCue(g({}), [], path, null, kinds, name)).toMatchObject({ item: 3031, why: expect.stringContaining(`#${KING_ME}`) });
    expect(slotCue(g({ items: [3094, 3006] }), [], path, null, kinds, name)).toBeNull();
    expect(slotCue(g({ items: [3031, 3094, 3006] }), [], path, null, kinds, name)).toBeNull();
    RULES.slotAlways.on = false;
    try {
      expect(slotCue(g({}), [], path, 3031, kinds, name)).toBeNull();
    } finally {
      RULES.slotAlways.on = true;
    }
  });

  it("masterworkOrder: playing Ornn at 13-17, teammates by their slot-1 item's simulated Masterwork gain", () => {
    MASTERWORK_VALUE.alpha = { "3031": [3, 0.2] };
    MASTERWORK_VALUE.bravo = { "3094": [8, 0.2] };
    try {
      const allies = [
        { champ: "Alpha", level: 12, items: [3006, 3031, 3094] },
        { champ: "Charlie", level: 12, items: [3036] },
        { champ: "Bravo", level: 12, items: [3094, 3031] },
        { champ: "Delta", level: 12, items: [3006] },
      ];
      const ornn = (level: number) => masterworkOrder({ champ: "Ornn", items: [], level, allies }, kinds);
      expect(ornn(14)?.map((r) => [r.champ, r.item, r.gain])).toEqual([["Bravo", 3094, 8], ["Alpha", 3031, 3], ["Charlie", 3036, null]]);
      expect(ornn(12)).toBeNull();
      expect(ornn(18)).toBeNull();
      expect(masterworkOrder({ champ: "Ashe", items: [], level: 14, allies }, kinds)).toBeNull();
      expect(masterworkOrder({ champ: "Ornn", items: [], level: 14, allies: allies.slice(1, 2) }, kinds)).toBeNull();
    } finally {
      delete MASTERWORK_VALUE.alpha;
      delete MASTERWORK_VALUE.bravo;
    }
  });

  it("masterworkValue: the owned item the simulator gains most on wins only past the noise bar", () => {
    MASTERWORK_VALUE.testchamp = { "3031": [5, 0.5], "3094": [9, 0.5], "3036": [5.5, 1] };
    const was = RULES.masterworkValue.on;
    // Off until Nico decides: the path's earliest owned item
    RULES.masterworkValue.on = false;
    expect(masterworkPick("Test Champ", [3094, 3031], 3031)).toBe(3031);
    RULES.masterworkValue.on = true;
    try {
      expect(masterworkPick("Test Champ", [3094, 3031], 3031)).toBe(3094);
      expect(masterworkPick("Test Champ", [3036, 3031], 3031)).toBe(3031); // +0.5: inside the noise
      expect(masterworkPick("Test Champ", [3094, 3006], 3006)).toBe(3006); // no row for the path's pick
      expect(masterworkPick("Test Champ", [3094, 3031], null)).toBe(3094);
      expect(masterworkPick("Ashe", [3094, 3031], 3031)).toBe(3031);
      expect(slotCue(g({ champ: "Test Champ" }), [KING_ME], path, null, kinds, name)?.item).toBeUndefined(); // 3094 already first
      expect(slotCue(g({ champ: "Test Champ", items: [3031, 3094] }), [KING_ME], path, null, kinds, name)?.item).toBe(3094);
    } finally {
      RULES.masterworkValue.on = was;
      delete MASTERWORK_VALUE.testchamp;
    }
  });
});

describe("itemId", () => {
  it("names the game's id when the icon file is another mode's copy", () => {
    // Overlord's Bloodmail's only image is Arena's 447111: an owned Bloodmail (2501) must not be offered again
    expect(itemId("/assets/dd/16.23.1/img/item/447111.png")).toBe(2501);
    expect(itemId("/assets/dd/16.23.1/img/item/667666.png")).toBe(6676);
    expect(itemId("/assets/dd/16.23.1/img/item/223084.png")).toBe(3084);
  });
});

describe("augment holders' builds (holderStyle, holderItems, ownedTypeEvidence)", () => {
  // Nico 2026-12-24: the app kept Kai'Sa's on-hit build with Ethereal Weapon and after AP items, and offered no Jak'Sho
  // to Senna after Protein Shake. Real games: Kai'Sa's Ethereal holders build Deathcap 76% (33% without) and Kraken 5%;
  // Senna's Protein Shake holders build Jak'Sho 51% (3% without).
  it("Kai'Sa goes AP with Ethereal Weapon or owned AP items; Senna with Protein Shake builds Jak'Sho at its usual slot", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    const id = (x: { icon: string | null }) => ownedId(itemId(x.icon ?? ""));
    const at = (c: string, taken: number[], items: number[] = []) =>
      plan({ champ: champs.find((x) => x.id === c)!, kinds, picks, fit: null, game: { champ: c, items, enemies: [], level: 6 + 3 * items.length }, taken } as never);
    const base = at("Kaisa", []);
    const eth = at("Kaisa", [1029]);
    expect(base.path.map(id)).toContain(6672);
    expect(eth.path.map(id)).not.toContain(6672);
    expect(eth.path.map(id)).toContain(3089);
    expect(eth.rules).toContain("holderStyle");
    expect(at("Kaisa", [], [3115, 3089]).path.map(id)).not.toContain(6672);
    const senna = at("Senna", [1324]);
    // at the legendary slot Jak'Sho's buyers usually buy it in (4th), not pulled forward by how many holders own it
    expect(senna.path.map(id).filter((i) => !kinds.boots.includes(i)).indexOf(6665)).toBe(3);
    expect(senna.rules).toContain("holderItems");
  }, 120_000);

  // Nico 2026-12-24 (Ezreal, 5703686339): one Lich Bane re-planned his whole build to AP, though holders of The Boom and
  // the Bass, BEES!!! and Still Here win 2 to 5 points more with AD items.
  it("one off-type item keeps the build the held augments' holders win more with; a second item, or no such augment, switches (styleWorth)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    const at = (c: string, taken: number[], items: number[]) =>
      plan({ champ: champs.find((x) => x.id === c)!, kinds, picks, fit: null, game: { champ: c, items, enemies: [], level: 9 }, taken } as never);
    const ids = (p: ReturnType<typeof plan>) => p.path.map((x) => ownedId(itemId(x.icon ?? "")));
    const held = [3078, 3086, 3131];
    const kept = at("Ezreal", held, [3100]);
    expect(ids(kept)).toContain(3004);
    expect(ids(kept)).not.toContain(3089);
    expect(kept.rules).toContain("styleWorth");
    expect(kept.rules).not.toContain("ownStyleBuild");
    // your own switch stands: a second AP item, no augment that says otherwise, or an augment that moves the build itself
    for (const p of [at("Ezreal", held, [3100, 3089]), at("Ezreal", [], [3100])]) {
      expect(ids(p)).toContain(3118);
      expect(p.rules).not.toContain("styleWorth");
    }
    expect(ids(at("Kaisa", [1029], [3089]))).not.toContain(6672);
    RULES.styleWorth.on = false;
    try {
      expect(ids(at("Ezreal", held, [3100]))).toContain(3089);
    } finally {
      RULES.styleWorth.on = true;
    }
  }, 120_000);
});

describe("augment items real games decide (opensRealGate, questItems vs Upgrade augments)", () => {
  it("Zeri with Juiced keeps Runaan's Hurricane: the simulator-only Muramana opening loses to her real games", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    const id = (x: { icon: string | null }) => ownedId(itemId(x.icon ?? ""));
    const at = (c: string, taken: number[]) => plan({ champ: champs.find((x) => x.id === c)!, kinds, picks, fit: null, game: { champ: c, items: [], level: 9 }, taken } as never);
    const zeri = at("Zeri", [2016]);
    expect(zeri.path.map(id)).not.toContain(3004);
    expect(zeri.rules).toContain("opensRealGate");
    RULES.opensRealGate.on = false;
    try {
      expect(at("Zeri", [2016]).path.map(id)).toContain(3004);
    } finally {
      RULES.opensRealGate.on = true;
    }
  }, 120_000);

  it("a tanky enemy team doesn't reopen what the augment's own holders contradict (Yasuo with Double Tap: Blade of the Ruined King)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    const enemies = ["Ornn", "Sion", "Chogath", "Maokai", "TahmKench"].map((champ) => ({ champ, level: 14, items: [3084, 3068, 3083] }));
    const s = enemyStats(enemies)!;
    expect(s.got[0]).toBeGreaterThan(1.3 * s.usual[0]);
    expect(AUGMENT_OPENS["2010"].yasuo.item).toBe(3153);
    const p = plan({ champ: champs.find((x) => x.id === "Yasuo")!, kinds, picks, fit: null, game: { champ: "Yasuo", items: [], level: 9, enemies }, taken: [2010] } as never);
    expect(p.rules).toContain("opensRealGate");
  }, 120_000);

  it("a quest's set never pushes out the item another held augment upgrades (Jinx: Ultra Hydra and Upgrade Infinity Edge)", async () => {
    const champs = ((await overlayJSON()) as { champions: OverlayChamp[] }).champions;
    const kinds = (await kindsJSON()) as Kinds, picks = (await picksJSON()) as Picks;
    const id = (x: { icon: string | null }) => ownedId(itemId(x.icon ?? ""));
    const at = (items: number[]) => plan({ champ: champs.find((x) => x.id === "Jinx")!, kinds, picks, fit: null, game: { champ: "Jinx", items, level: 12 }, taken: [1336, 2141] } as never);
    expect(at([]).path.map(id)).toContain(3031);
    // boots, two Hydras, Rapid Firecannon and Phantom Dancer held: the third Hydra no longer fits beside Infinity Edge
    const full = at([3006, 3074, 3748, 3085, 3046]);
    expect(full.path.map(id)).toContain(3031);
    expect(full.path.map(id)).not.toContain(6698);
  }, 120_000);
});

describe("augment cards follow the game (augmentRound, ownedItemAugments)", () => {
  it("scores a card at the pick on offer: With Haste low early, high late; nothing on an extra screen", () => {
    const wh = AUGMENT_ROUND["1098"];
    expect(wh[0]!).toBeLessThan(-2);
    expect(wh[3]!).toBeGreaterThan(1);
    expect(roundPoints(1098, 1)).toBe(wh[0]);
    expect(roundPoints(98, 4)).toBe(wh[3]);
    expect(roundPoints(1098, null)).toBe(0);
    expect(roundPoints(999999, 2)).toBe(0);
  });
  it("gives a pick the card is rarely taken at its nearest usual pick's points (the Breads at pick 2)", () => {
    for (const bread of ["1103", "1150", "1151"]) {
      const r = AUGMENT_ROUND[bread]!;
      expect(r, bread).toBeDefined();
      expect(Math.abs(r[1]!), bread).toBeLessThan(1);
      expect(r[1], bread).toBe(r[2]);
    }
  });
  it("counts each owned finished item once, only clear rows", () => {
    // Skilled Sniper with Infinity Edge: clearly worse in real games (augment-item-points.json)
    const ie = ownedItemPoints(1113, [3031]);
    expect(ie).toBeLessThan(-0.5);
    expect(ownedItemPoints(1113, [3031, 3031])).toBe(ie);
    expect(ownedItemPoints(1113, [])).toBe(0);
    expect(ownedItemPoints(1113, [1001])).toBe(0);
  });
  it("uses the champion's own augment x item row where it has one (Archmage on an attack-speed Ashe)", () => {
    // Nico 2026-12-24: an Archmage offered to an attack-speed Ashe; her Archmage holders who end on Runaan's win about
    // what Runaan's buyers usually win, so the card's caster-build lift doesn't come with it
    const runaans = ownedItemPoints(2087, [3085], "Ashe");
    expect(runaans).toBeLessThan(-10);
    expect(runaans).toBe(AUGMENT_ITEM_CHAMP.ashe["2087"]["3085"]);
    expect(ownedItemPoints(2087, [3085])).toBeGreaterThan(-5);
    // several owned items: their mean
    const ie = AUGMENT_ITEM_CHAMP.ashe["2087"]["3031"];
    expect(ownedItemPoints(2087, [3085, 3031], "Ashe")).toBeCloseTo((runaans + ie) / 2, 2);
  });
  it("rankAugments carries both into the card's score", async () => {
    const picks = await picksJSON();
    const early = rankAugments(picks, "Morgana", [], {}).find((a) => a.id === 1098)!;
    const late = rankAugments(picks, "Morgana", [1030, 1113, 1133], {}).find((a) => a.id === 1098)!;
    expect(early.round).toBe(roundPoints(1098, 1));
    expect(late.round).toBe(roundPoints(1098, 4));
    expect(late.score - late.potential - (late.held ?? 0) - late.round!).toBeCloseTo(early.score - early.potential - early.round!, 6);
    const withIE = rankAugments(picks, "Jinx", [], { items: [3031] }).find((a) => a.id === 1113);
    if (withIE) expect(withIE.owned).toBe(ownedItemPoints(1113, [3031], "Jinx"));
  }, 120_000);
});
