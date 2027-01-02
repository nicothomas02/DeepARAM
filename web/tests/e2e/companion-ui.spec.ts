import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The desktop app's companion screen, played like a game by a pretend player who reads only what's on screen
// (Nico 2026-12-03: "Include tests where you pretend to be human player reading off of app"). Each augment round
// the player looks at the cards, does what the screen says (reroll the cards marked Reroll, take the card marked
// Take) and buys the item ringed as next. After every screen apps/desktop/ui/ui-checks.js looks for parts of the
// screen that disagree or show junk: two cards both saying Take, a line that names a different card than the
// badges, an empty card, "#3172" or "NaN" on screen, a number on the public app's augment cards. The site's data
// comes from this build, so a data change that breaks the screen shows here before it ships.
//
// The same checks run on Nico's real games after they end (apps/desktop/tools/ui-review.mjs), never in a game.

const UI = join(__dirname, "../../../apps/desktop/ui");
const APP = "http://app.test";

// A spread of classes: enchanters, tanks, marksmen, mages, fighters, assassins, and champions with odd kits.
const OWNER_CHAMPS = ["Seraphine", "Malphite", "Jinx", "Lux", "Shaco", "Yunara", "Kayle", "Sylas", "Akshan", "Amumu", "Senna", "Zeri", "Katarina", "Blitzcrank", "Ornn", "Viego"];
const PUBLIC_CHAMPS = ["Seraphine", "Jinx", "Malphite", "Ahri", "Yasuo", "Soraka"];
// Augment rounds: the level each comes at and its rarity mix (silver/gold/prismatic).
const ROUNDS: { level: number; t: number; tiers: string[] }[] = [
  { level: 1, t: 5, tiers: ["silver", "gold"] },
  { level: 7, t: 420, tiers: ["gold", "prismatic"] },
  { level: 11, t: 780, tiers: ["silver", "gold", "prismatic"] },
  { level: 15, t: 1140, tiers: ["gold", "prismatic"] },
];

type Picks = { augments: Record<string, [string, string, ...unknown[]]>; champions: Record<string, [number, ...unknown[]][]> };
type Read = { cards: { name: string; labels: string[] }[]; decision: { take: string | null; reroll: string[] } | null; next: string | null; said: string[]; confused: string[] };
type Finding = { rule: string; level: string; text: string; where?: string };

const BOOTS = new Set<number>(); // finished boots (damage-types.json), filled before the games
const flags = new Map<string, { rule: string; level: string; text: string; where?: string; seen: number; example: string }>();
function note(f: Finding, at: string) {
  const key = `${f.rule}|${f.text.replace(/"[^"]*"/g, '"…"').replace(/\d+(\.\d+)?/g, "#")}`;
  const had = flags.get(key);
  if (had) had.seen++;
  else flags.set(key, { ...f, seen: 1, example: at });
}

// Seeded so a failure replays the same game.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

async function openCompanion(page: Page, baseURL: string, owner: boolean) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`script error: ${e.message}`));
  // The page reads the site's data and icons from deeparam.com: served by this build instead.
  await page.route("https://deeparam.com/**", async (r) => {
    const u = new URL(r.request().url());
    // A request still in flight when the test loads the page again (or ends) has its response disposed: nothing waits
    // for it any more, so it must not fail the test (PR #1467, owner app Take test: "Response has been disposed")
    const got = await page.request.get(baseURL + u.pathname + u.search)
      .then(async (res) => ({ status: res.status(), headers: res.headers(), body: await res.body() }))
      .catch(() => null);
    await r.fulfill(got ?? { status: 404, body: "" }).catch(() => {});
  });
  await page.route(`${APP}/**`, (r) => {
    const p = decodeURIComponent(new URL(r.request().url()).pathname).replace(/^\/+/, "");
    try {
      const body = readFileSync(join(UI, p));
      const type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".woff2") ? "font/woff2" : p.endsWith(".png") ? "image/png" : "application/octet-stream";
      return r.fulfill({ status: 200, body, contentType: type });
    } catch {
      return r.fulfill({ status: 404, body: "" });
    }
  });
  if (owner) await page.addInitScript(() => { (window as unknown as { DEEPARAM_OWNER: boolean }).DEEPARAM_OWNER = true; });
  // the companion window's own size (src-tauri/src/companion.rs inner_size 420 x 680)
  await page.setViewportSize({ width: 420, height: 680 });
  await page.goto(`${APP}/companion.html?replay`);
  await page.addScriptTag({ path: join(UI, "ui-checks.js") });
  return errors;
}

// Everything the page draws after a call settles (it ranks after its data loads).
async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(150);
}

const read = (page: Page) => page.evaluate(() => (window as unknown as { DeepUiChecks: { readAsPlayer: () => unknown } }).DeepUiChecks.readAsPlayer()) as Promise<Read>;
const check = (page: Page) => page.evaluate(() => (window as unknown as { DeepUiChecks: { check: () => unknown } }).DeepUiChecks.check()) as Promise<Finding[]>;

async function playGame(page: Page, picks: Picks, champ: string, seed: number, owner: boolean) {
  const r = rng(seed);
  const ck = Object.keys(picks.champions).find((k) => k.toLowerCase() === champ.toLowerCase());
  expect(ck, `${champ} has augment data`).toBeTruthy();
  const pool = picks.champions[ck!].map((row) => row[0]).filter((id) => picks.augments[id]);
  const name = (id: number) => picks.augments[id]?.[0] ?? `#${id}`;
  const problems: string[] = [];
  const log: string[] = [];
  const seen = new Set<number>();
  const taken: number[] = [];
  const items: number[] = [];
  const draw = (tier: string, not: number[]) => {
    const left = pool.filter((id) => picks.augments[id][1] === tier && !seen.has(id) && !not.includes(id) && !taken.includes(id));
    const id = left.length ? left[Math.floor(r() * left.length)] : null;
    if (id != null) seen.add(id);
    return id;
  };
  const state = (level: number, t: number, dead: boolean) => ({ t, champ, level, items: [...items], dead, gold: dead ? 1800 : 400, skills: [Math.ceil(level / 3), Math.floor(level / 3), Math.floor(level / 4)], kda: [2, 3, 5], headliner: null, enemies: [], allies: [] });
  const look = async (when: string) => {
    await settle(page);
    const found = await check(page);
    const me = await read(page);
    for (const f of found.filter((x) => x.level === "error")) problems.push(`${champ} ${when}: ${f.text}${f.where ? ` (${f.where})` : ""}`);
    // Possible issues (Nico 2026-12-03: "detecting possible flags even if it's false positive"): never fail the test,
    // listed for review in test-results/ui-flags-*.json, most common first.
    for (const f of found.filter((x) => x.level !== "error")) note(f, `${champ}${owner ? "" : " (public)"} ${when}`);
    log.push(`${when}: ${me.said.join("; ") || "(nothing to do)"}`);
    return me;
  };

  await page.evaluate((g) => (window as unknown as { showGame: (g: unknown) => void }).showGame(g), state(1, 3, false));
  await look("game start");
  for (const [k, round] of ROUNDS.entries()) {
    const tier = round.tiers[Math.floor(r() * round.tiers.length)];
    const dead = round.level > 1 && r() < 0.6; // Mayhem's later offers mostly come up while dead
    await page.evaluate((g) => (window as unknown as { showGame: (g: unknown) => void }).showGame(g), state(round.level, round.t, dead));
    let offer = [draw(tier, []), draw(tier, []), draw(tier, [])].filter((x): x is number => x != null);
    if (offer.length < 3) continue;
    const rolled = new Set<number>();
    await page.evaluate((ids) => (window as unknown as { showOffer: (i: number[]) => void }).showOffer(ids), offer);
    let me = await look(`round ${k + 1} (${tier}: ${offer.map(name).join(", ")})`);
    // Follow the screen: reroll each card it marks Reroll (each slot once), then take the card it marks Take.
    for (let guard = 0; guard < 3 && me.decision?.reroll.length; guard++) {
      const slot = offer.findIndex((id, i) => !rolled.has(i) && me.decision!.reroll.includes(name(id)));
      if (slot < 0) break;
      const fresh = draw(tier, offer);
      if (fresh == null) break;
      rolled.add(slot);
      offer = offer.map((id, i) => (i === slot ? fresh : id));
      await page.evaluate(() => (window as unknown as { showOffer: (i: number[]) => void }).showOffer([])); // the card flips
      await page.evaluate((ids) => (window as unknown as { showOffer: (i: number[]) => void }).showOffer(ids), offer);
      me = await look(`round ${k + 1} after a reroll (${offer.map(name).join(", ")})`);
    }
    const pick = owner ? offer.find((id) => name(id) === me.decision?.take) : offer[0];
    if (owner && pick == null) problems.push(`${champ} round ${k + 1}: the player couldn't tell which card to take (${offer.map(name).join(", ")}; screen: ${JSON.stringify(me.cards)})`);
    const took = pick ?? offer[0];
    taken.push(took);
    await page.evaluate((id) => (window as unknown as { autoTaken: (i: number) => void }).autoTaken(id), took);
    // Following the Take badge counts as following the app, also when a near tie's tie-break card isn't the top card
    // (PR #1430 review: the review logged the top card as the app's call)
    if (owner && pick != null) {
      const st = (await page.evaluate(() => (window as unknown as { companionState: () => { followed?: [number, number] } }).companionState())).followed;
      if (st && st[0] !== st[1]) problems.push(`${champ} round ${k + 1}: took ${name(pick)} as the screen said, but the review counts ${st[0]}/${st[1]} calls followed`);
    }
    await page.evaluate(() => (window as unknown as { showOffer: (i: number[]) => void }).showOffer([]));
    // Buy what the screen rings as next.
    me = await look(`after taking ${name(took)}`);
    if (me.next && items.length < 6) {
      // a finished boot uses up the plain Boots bought before it
      if (BOOTS.has(Number(me.next)) && items.includes(1001)) items.splice(items.indexOf(1001), 1);
      items.push(Number(me.next));
    }
    // Plain Boots early, as players often buy them (Nico's Akali game 2026-12-03: owning them faded the path's boots
    // as owned while the dead-shop box said to buy them, and nothing was ringed).
    if (k === 0 && !items.some((i) => BOOTS.has(i))) items.push(1001);
    await page.evaluate((g) => (window as unknown as { showGame: (g: unknown) => void }).showGame(g), state(round.level, round.t + 30, false));
    await look(`after buying (items ${items.join(", ")})`);
  }
  test.info().annotations.push({ type: "player", description: `${champ}: ${log.join(" | ")}` });
  return problems;
}

test.afterAll(async ({}, info) => {
  if (!flags.size) return;
  const order: Record<string, number> = { warn: 0, flag: 1 };
  const list = [...flags.values()].sort((a, b) => (order[a.level] ?? 2) - (order[b.level] ?? 2) || b.seen - a.seen);
  mkdirSync(join(__dirname, "../../test-results"), { recursive: true });
  writeFileSync(join(__dirname, `../../test-results/ui-flags-${info.workerIndex}.json`), JSON.stringify(list, null, 1));
});

test.describe("companion screen, read by a pretend player", () => {
  // one window size is enough: the companion is a desktop window
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop"));
  test.setTimeout(240_000);

  let picks: Picks;
  test.beforeAll(async ({ request }) => {
    picks = await (await request.get("/data/augment-picks.json")).json();
    const kinds = await (await request.get("/data/damage-types.json")).json();
    for (const b of (kinds.boots ?? []) as number[]) if (b !== 1001) BOOTS.add(b);
  });

  test("owner app: every screen gives one clear call, and the player can follow it", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    const problems: string[] = [];
    for (const [i, champ] of OWNER_CHAMPS.entries()) {
      await page.goto(`${APP}/companion.html?replay`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      problems.push(...(await playGame(page, picks, champ, 1000 + i, true)));
    }
    expect(errors, "script errors").toEqual([]);
    expect(problems, "screens a player can't follow").toEqual([]);
  });

  test("loading screen: the build is planned against the enemy team before the game's data answers", async ({ page, baseURL }) => {
    // Nico 2026-12-06: "See if build can already adjust based on enemy loading screen" (companion.rs loading_game)
    const errors = await openCompanion(page, baseURL!, true);
    const fit = await (await page.request.get(`${baseURL}/data/team-fit.json`)).json();
    const id = (c: string) => fit.ids[c] as number;
    type W = { showLoading: (a: unknown) => Promise<void>; showGame: (g: unknown) => void };
    await page.evaluate((a) => (window as unknown as W).showLoading(a), { mine: id("Jinx"), allies: [id("Lux")], enemies: ["Soraka", "Aatrox", "Vladimir", "Malphite", "Brand"].map(id) });
    await settle(page);
    // your champion, the enemy team and a build already showing
    await expect(page.locator("#foes .mates img")).toHaveCount(5);
    const loading = await read(page);
    expect(loading.next, "a next item during the loading screen").toBeTruthy();
    expect((await check(page)).filter((f) => f.level === "error"), "loading-screen view").toEqual([]);
    // the first in-game read takes over without counting the loading view as a game read
    await page.evaluate((g) => (window as unknown as W).showGame(g), { t: 2, champ: "Jinx", level: 1, items: [1055], dead: false, gold: 0, enemies: [], allies: [] });
    await settle(page);
    expect((await check(page)).filter((f) => f.level === "error"), "first in-game view").toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("a second game on the same champion starts with no build changes from the last one", async ({ page, baseURL }) => {
    // The change log was kept by champion only: a Malphite game right after a Malphite game opened with "9 changes"
    // (the last game's 6 plus 3 from its final plan against the new one), 4 slots marked New and a "Build changed" cue.
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void; showOver: () => void };
    await playGame(page, picks, "Malphite", 1001, true);
    await page.evaluate(() => (window as unknown as W).showOver());
    await settle(page);
    await page.evaluate((g) => (window as unknown as W).showGame(g), { t: 3, champ: "Malphite", level: 1, items: [], dead: false, gold: 500, skills: [0, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [] });
    await settle(page);
    await expect(page.locator("#bchgN")).toHaveText("");
    await expect(page.locator("#bchgL")).toHaveText("");
    expect(await page.locator("#items .slot.moved, #items .bchg").count(), "slots or cues marked as just changed").toBe(0);
    expect(errors, "script errors").toEqual([]);
  });

  /** Steers the engine's plan in the page, for tests that must not depend on what today's data picks. The bundle's exports
   *  can't be reassigned, so its global is wrapped as it loads. Call it before openCompanion. */
  type Plan = { next: unknown[]; path: unknown[] };
  type PlanIn = { game: { level?: number; stats?: number[]; enemies?: { items: number[] }[] } };
  const steerPlan = (page: Page, steer: (plan: Plan, a: PlanIn) => Plan) => page.addInitScript(`{
    const steer = ${steer.toString()};
    let engine;
    Object.defineProperty(window, "DeepEngine", { configurable: true, get: () => engine,
      set: (e) => { engine = { ...e, plan: (a) => steer(e.plan(a), a) }; } });
  }`);

  /** The first plan's build all game, with its first two open items swapped while an enemy holds Warmog's Armor (3083). */
  const swapOnWarmogs = (p: Plan, a: PlanIn): Plan => {
    const first = ((window as { firstPlan?: Plan }).firstPlan ??= p);
    const [x, y] = first.next;
    return { ...p, path: first.path, next: (a.game.enemies ?? []).some((e) => e.items.includes(3083)) ? [y, x] : [x, y] };
  };

  test("a changed next item says what it took over from and what caused it", async ({ page, baseURL }) => {
    // Nico's Katarina game 5704571316 (2026-12-24): Next moved from Death's Dance to Blade of The Ruined King because Tahm
    // Kench bought health, the screen said only "buy Recurve Bow", and Nico kept building Death's Dance. The engine's own
    // choices change with the data, so its plan is steered here.
    await steerPlan(page, swapOnWarmogs);
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const foe = (champ: string, items: number[]) => ({ champ, items, level: 9 });
    const g = { champ: "Katarina", level: 9, skills: [3, 1, 3], kda: [2, 2, 2], headliner: null, allies: [], items: [6672, 3111], stats: [0, 0.9, 25, 0, 0] };
    const calm = [foe("Syndra", [6655]), foe("TahmKench", [3801])], tanky = [foe("Syndra", [6655, 1052]), foe("TahmKench", [3801, 3083])];
    const show = async (x: object) => { await page.evaluate((y) => (window as unknown as W).showGame(y), { ...g, ...x }); await settle(page); };
    const line = page.locator("#items .chg");
    await show({ t: 400, dead: true, gold: 100, enemies: calm });
    await expect(line).toHaveCount(0);
    const before = (await read(page)).next;
    // alive when it changes: the line is there at once, with the enemy who did it and nobody else
    await show({ t: 440, dead: false, gold: 300, enemies: tanky });
    await expect(line).toBeVisible();
    const after = (await read(page)).next;
    expect(after).not.toBe(before);
    expect(await line.getAttribute("data-chg")).toBe(`${Number(after) % 10000},${Number(before) % 10000}`);
    await expect(line.locator(".by img.round")).toHaveCount(1);
    await expect(line.locator(".by img.round")).toHaveAttribute("src", /TahmKench/i);
    await expect(line).toHaveAttribute("title", /Tahm Kench bought Warmog's Armor/);
    // still there minutes later at the next shop, and gone once that visit has shown it
    await show({ t: 700, dead: true, gold: 900, enemies: tanky });
    await expect(line).toBeVisible();
    expect((await read(page)).confused).toEqual([]);
    for (const t of [704, 708, 712]) await show({ t, dead: true, gold: 900, enemies: tanky });
    await show({ t: 716, dead: false, gold: 900, enemies: tanky }); // respawned on the fountain: the shop is still open
    await expect(line).toBeVisible();
    await show({ t: 760, dead: false, gold: 900, enemies: tanky });
    await expect(line).toHaveCount(0);
    await expect(page.locator("#bchgL")).toContainText("Tahm Kench bought Warmog's Armor");
    expect(errors, "script errors").toEqual([]);
  });

  test("a next item that goes back before you could shop isn't announced", async ({ page, baseURL }) => {
    await steerPlan(page, swapOnWarmogs);
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const g = { champ: "Katarina", level: 9, skills: [3, 1, 3], kda: [2, 2, 2], headliner: null, allies: [], items: [6672, 3111], stats: [0, 0.9, 25, 0, 0], dead: false, gold: 300 };
    const tahm = (items: number[]) => ({ enemies: [{ champ: "TahmKench", items, level: 9 }] });
    const show = async (x: object) => { await page.evaluate((y) => (window as unknown as W).showGame(y), { ...g, ...x }); await settle(page); };
    await show({ t: 400, ...tahm([3801]) });
    await show({ t: 420, ...tahm([3801, 3083]) });
    await expect(page.locator("#items .chg")).toHaveCount(1);
    await show({ t: 440, ...tahm([3801]) });
    await expect(page.locator("#items .chg")).toHaveCount(0);
    await expect(page.locator("#bchgL")).not.toContainText("Next:");
    expect(errors, "script errors").toEqual([]);
  });

  test("a finished build has no change line left over", async ({ page, baseURL }) => {
    // the build is done (nothing next) while a change is still waiting to be seen: level 18 stands for that here
    await steerPlan(page, (p, a) => {
      const w = window as { firstPlan?: Plan };
      const first = (w.firstPlan ??= p);
      const [x, y] = first.next;
      return { ...p, path: first.path, next: a.game.level === 18 ? [] : a.game.level === 10 ? [y, x] : [x, y] };
    });
    const errors = await openCompanion(page, baseURL!, true);
    const show = async (x: object) => {
      await page.evaluate((y) => (window as unknown as { showGame: (g: unknown) => void }).showGame(y), { champ: "Katarina", skills: [3, 1, 3], kda: [2, 2, 2], headliner: null, allies: [], enemies: [], items: [6672, 3111], stats: [0, 0.9, 25, 0, 0], dead: false, gold: 300, ...x });
      await settle(page);
    };
    await show({ t: 400, level: 9 });
    await show({ t: 420, level: 10 });
    await expect(page.locator("#items .chg")).toHaveCount(1);
    await show({ t: 440, level: 18 });
    await expect(page.locator("#items .chg")).toHaveCount(0);
    expect(errors, "script errors").toEqual([]);
  });

  test("a plan that moves again after you read the first change is a change of its own", async ({ page, baseURL }) => {
    await steerPlan(page, swapOnWarmogs);
    const errors = await openCompanion(page, baseURL!, true);
    const show = async (t: number, dead: boolean, items: number[]) => {
      await page.evaluate((y) => (window as unknown as { showGame: (g: unknown) => void }).showGame(y), { t, dead, champ: "Katarina", level: 9, skills: [3, 1, 3], kda: [2, 2, 2], headliner: null, allies: [], enemies: [{ champ: "TahmKench", items, level: 9 }], items: [6672, 3111], stats: [0, 0.9, 25, 0, 0], gold: 300 });
      await settle(page);
    };
    const line = page.locator("#items .chg");
    await show(400, false, [3801]);
    for (const t of [420, 424, 428, 432]) await show(t, true, [3801, 3083]);
    const [to, from] = (await line.getAttribute("data-chg"))!.split(",");
    // read for 12 seconds in the shop; out of it, the enemy sells the item and the first plan is back
    await show(436, false, [3801, 3083]);
    await show(480, false, [3801]);
    await expect(line).toHaveAttribute("data-chg", `${from},${to}`);
    expect(errors, "script errors").toEqual([]);
  });

  test("the first read after a respawn with every stat at zero doesn't change the plan's stats", async ({ page, baseURL }) => {
    // Zeri 5703303663 at 8:23: 75% crit read as 0 for one update, and Next moved with it
    await steerPlan(page, (p, a) => { ((window as { seenCrit?: number[] }).seenCrit ??= []).push(a.game.stats?.[0] ?? -1); return p; });
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void; seenCrit?: number[] };
    const g = { champ: "Zeri", level: 10, skills: [5, 1, 3], kda: [2, 2, 2], headliner: null, allies: [], enemies: [], items: [3032, 3085, 3111], gold: 200 };
    const show = async (x: object) => { await page.evaluate((y) => (window as unknown as W).showGame(y), { ...g, ...x }); await settle(page); };
    await show({ t: 490, dead: true, stats: [0.75, 1.3, 15, 0, 0] });
    await show({ t: 503, dead: false, stats: [0, 0.66, 0, 0, 0] });
    expect(new Set(await page.evaluate(() => (window as unknown as W).seenCrit))).toEqual(new Set([0.75]));
    expect(errors, "script errors").toEqual([]);
  });

  test("start items in a big labelled box, and what to buy when dead in a labelled green box", async ({ page, baseURL }) => {
    // Nico 2026-12-06: "Not sure if app was showing item components to go. Also starting items were still too small and
    // could be confused for components showing before purchased"
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const g = { champ: "Jinx", level: 1, skills: [1, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [] };
    await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 2, items: [], dead: false, gold: 1400 });
    await settle(page);
    const start = page.locator("#items .startbox");
    await expect(start).toBeVisible();
    await expect(start.locator(".lbl")).toHaveText("Start");
    expect(await start.locator("img").count(), "start items").toBeGreaterThan(0);
    expect((await start.locator("img").first().boundingBox())!.width, "start icons as big as the path's").toBeGreaterThanOrEqual(40);
    await expect(page.locator("#quick")).not.toContainText("Start");
    // and nothing else tells you to buy at the same time
    expect(await page.locator("#items .deadshop, #items .do.gold, #items .cue[data-buy], #items .parts").count(), "a second buy list beside the start").toBe(0);
    // the start leads into this game's first item, which isn't always the build's usual one (Nico 2026-12-24: Jinx showed
    // Serrated Dirk with Yun Tal next)
    const jinx = (await (await page.request.get(`${baseURL}/data/overlay.json`)).json()).champions.find((c: { id: string }) => c.id === "Jinx");
    const itemOf = (u: string | null) => Number(/(\d+)\.png/.exec(u ?? "")?.[1]) % 10000;
    const next = itemOf(await page.locator("#items .slot.nx > img").first().getAttribute("src"));
    const led = (jinx.startByFirst ?? []).find((x: { first: number }) => x.first === next)?.start ?? jinx.start;
    expect(await start.locator("img").evaluateAll((els) => els.map((e) => e.getAttribute("src"))).then((l) => l.map(itemOf)), "start for the item bought first")
      .toEqual(led.map((x: { icon: string }) => itemOf(x.icon)));
    // the other starts under it (Nico 2026-12-24): not the one above again, best score first like the
    // item lists ("should still sort by DeepScore like full items do"), and nothing in the list counts as something the screen says to buy
    const others = page.locator("#items .starts .rk");
    expect(await others.count(), "other starts").toBeGreaterThan(0);
    expect(await others.count()).toBeLessThanOrEqual(5);
    expect(await page.locator("#items .starts [data-buy]").count()).toBe(0);
    const rows = await others.evaluateAll((els) => els.map((e) => ({
      imgs: [...e.querySelectorAll(".sti img")].map((i) => (i as HTMLImageElement).src.replace(/.*\//, "")).sort().join(),
      ds: Number(e.querySelector(".ds")?.textContent ?? -1), name: e.querySelector(".nm")?.textContent ?? "" })));
    const main = await start.locator("img").evaluateAll((els) => els.map((i) => (i as HTMLImageElement).src.replace(/.*\//, "")).sort().join());
    expect(rows.map((r) => r.imgs)).not.toContain(main);
    expect(new Set(rows.map((r) => r.imgs)).size, "each start once").toBe(rows.length);
    const ds = rows.map((r) => r.ds).filter((x) => x >= 0);
    expect(ds, "best score first").toEqual([...ds].sort((a, b) => b - a));
    // Guardian's Hammer has no score: it stands right above Guardian's Blade, whose players win less on Jinx
    const at = rows.findIndex((r) => r.name.includes("Guardian's Hammer")), blade = rows.findIndex((r) => r.name === "Long Sword + Guardian's Blade");
    expect(at, "Guardian's Hammer listed").toBeGreaterThanOrEqual(0);
    if (blade >= 0) expect(at, "Hammer right above Blade").toBe(blade - 1);
    // a start nearly all its buyers take into an item outside this build says so, and which item
    const blade3153 = page.locator("#items .starts .rk", { hasText: "Dagger + Vampiric Scepter" });
    if (await blade3153.count() && !(await page.locator("#items .path img").evaluateAll((els) => els.some((e) => /3153\.png/.test((e as HTMLImageElement).src))))) {
      await expect(blade3153).toContainText("Other build");
      await expect(blade3153.locator(".to img")).toHaveAttribute("src", /3153\.png/);
    }
    // a start that wins because of an augment only shows when that augment is the first (Thresh's Cloth Armor + Chain
    // Vest with Armored Impact)
    for (const first of [[], [3049]]) {
      await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, champ: "Thresh", t: 20, level: 3, items: [], gold: 1400 });
      for (const id of first) await page.evaluate((i) => (window as unknown as { autoTaken: (i: number) => void }).autoTaken(i), id);
      await settle(page);
      await expect(page.locator("#items .starts .rk", { hasText: "Cloth Armor + Chain Vest" })).toHaveCount(first.length);
      if (first.length) await expect(page.locator("#items .starts .rk", { hasText: "Cloth Armor + Chain Vest" })).toContainText("Your augment");
    }
    // after the first buy the start is gone; dead with gold for a part, the green box says Buy now with the part
    await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 300, level: 6, items: [1055, 1036], dead: true, gold: 900 });
    await settle(page);
    await expect(page.locator("#items .startbox, #items .starts")).toHaveCount(0);
    const shop = page.locator("#items .deadshop");
    await expect(shop).toBeVisible();
    await expect(shop.locator(".lbl")).toContainText("Buy now");
    expect(await shop.locator("img").count()).toBeGreaterThan(0);
    // the small buy cue doesn't repeat it
    expect(await page.locator("#items .cue.gold", { hasText: /^Buy/ }).count(), "repeated buy cue").toBe(0);
    expect((await check(page)).filter((f) => f.level === "error"), "screen checks").toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  // 2026-12-26 (Shaco at respawn): an item picture that fails every fallback removes itself, and the green box was left
  // saying "Buy now" with nothing after it. The box hides once it has no picture, and the screen check catches a bare label.
  test("a Buy now box whose pictures all failed hides instead of showing the bare label", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const g = { champ: "Jinx", level: 6, skills: [1, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [] };
    await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 300, items: [1055, 1036], dead: true, gold: 900 });
    await settle(page);
    const shop = page.locator("#items .deadshop");
    await expect(shop).toBeVisible();
    await page.evaluate(() => document.querySelectorAll("#items .deadshop > img").forEach((i) => i.remove()));
    await expect(shop).toBeHidden();
    expect((await check(page)).filter((f) => f.level === "error"), "screen checks").toEqual([]);
    expect(errors, "script errors").toEqual([]);
    // the check itself: a visible box with its word and no picture is an error, one with its picture isn't
    const bare = async (html: string) => {
      await page.setContent(`<main><section id="items">${html}</section></main>`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      return (await check(page)).filter((f) => f.rule === "label-no-item");
    };
    expect(await bare(`<div class="deadshop"><span class="lbl">Buy now</span></div>`)).toHaveLength(1);
    expect(await bare(`<div class="deadshop"><span class="lbl">Buy now</span><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" alt=""></div>`)).toEqual([]);
  });

  test("shopping: what the screen says to buy is one list that fits the gold and six slots", async ({ page, baseURL, request }) => {
    // Nico 2026-12-22: "a thread pretend to use app as a player relying on app to make decisions". His recorded games had
    // two different start lists (60 of 60), the same gold spent twice (215 of 764 shop visits) and a part that a full
    // inventory can't hold (243). This player owns only what the screen told them to buy.
    const errors = await openCompanion(page, baseURL!, true);
    const recipes = (await (await request.get("/data/damage-types.json")).json()).recipes as Record<string, [string, number, number[]]>;
    type Shop = { findings: Finding[]; did: { do: string; id: number }[]; inv: number[]; gold: number };
    type W = { showGame: (g: unknown) => void; DeepUiChecks: { shop: (g: unknown, r: unknown) => Shop } };
    const problems: string[] = [];
    // elixirs and Stat Bonuses go in the green box with the rest of the purchase (Nico's card, 2026-12-22)
    const extras = new Set([2138, 2139, 2140, 6032, 220000]);
    let boxed = 0;
    for (const champ of ["Jinx", "Ahri", "Riven", "Malphite", "Soraka", "Zeri", "Kayn", "Ryze"]) {
      let items: number[] = [], gold = 1400, bought = 0;
      for (let visit = 0; visit < 16; visit++) {
        const t = visit === 0 ? 5 : 60 + visit * 75, level = Math.min(18, 3 + visit);
        for (let step = 0; step < 6; step++) {
          const g = { t, champ, level, skills: [1, 1, 1, 0], kda: [0, 0, 0], headliner: null, items, gold, dead: visit > 0,
            enemies: ["Soraka", "Aatrox", "Vladimir", "Malphite", "Brand"].map((c) => ({ champ: c, level, items: [] })), allies: [] };
          await page.evaluate((x) => (window as unknown as W).showGame(x), g);
          if (!visit && !step) await settle(page);
          const s = await page.evaluate(([x, r]) => (window as unknown as W).DeepUiChecks.shop(x, r), [g, recipes] as const);
          const green = await page.evaluate(() => {
            const box = document.querySelector("#items .deadshop");
            return box && { ids: (box.getAttribute("data-buy") ?? "").split(",").map(Number), loose: document.querySelectorAll("#items .cue[data-buy]").length };
          });
          if (green?.loose) problems.push(`${champ} ${t} s: a Buy line repeats beside the green box`);
          if (green?.ids.some((id) => extras.has(id))) boxed++;
          for (const f of s.findings) problems.push(`${champ} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}: ${f.text}`);
          items = s.inv;
          gold = s.gold;
          bought += s.did.length;
          if (!s.did.length) break;
        }
        gold += 1100;
      }
      expect(bought, `${champ}: purchases the screen named`).toBeGreaterThan(8);
    }
    expect(problems).toEqual([]);
    expect(boxed, "green boxes with an elixir or Stat Bonus").toBeGreaterThan(0);
    expect(errors, "script errors").toEqual([]);
  });

  test("public app: the same, with no numbers on augment cards (Riot's rules)", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, false);
    const problems: string[] = [];
    for (const [i, champ] of PUBLIC_CHAMPS.entries()) {
      await page.goto(`${APP}/companion.html?replay`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      problems.push(...(await playGame(page, picks, champ, 2000 + i, false)));
    }
    expect(errors, "script errors").toEqual([]);
    expect(problems, "screens a player can't follow").toEqual([]);
  });

  // Fresh-eyes pass 2026-12-05: champion select said "Belveth" (Aurora's game, 2026-12-04). Champions whose id isn't
  // their name show the game's spelling, in select and in game.
  test("champion names read as the game writes them (Bel'Veth, not Belveth)", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    for (const champ of ["Belveth", "KSante", "Kaisa", "MonkeyKing", "DrMundo"]) {
      await page.goto(`${APP}/companion.html?replay`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      await page.evaluate((c) => (window as unknown as { showGame: (g: unknown) => void }).showGame({ t: 3, champ: c, level: 1, items: [], dead: false, gold: 500, skills: [1, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [] }), champ);
      await settle(page);
      const found = await check(page);
      expect(found.filter((f) => f.rule === "champion-id-shown"), `${champ}'s screen`).toEqual([]);
    }
    expect(errors, "script errors").toEqual([]);
  });

  // Nico 2026-12-03: enchanter stats showed after a game on champions they don't fit (Shaco, Zeri, Blitzcrank).
  // The review's "What mattered" may list healing only for champions whose typical player heals allies.
  test("post-game review: healing stats only on champions that heal allies", async ({ page, baseURL, request }) => {
    const rs = await (await request.get("/data/role-scores.json")).json();
    const healLabels = [rs.labels?.heal_share, rs.labels?.units_healed].filter(Boolean) as string[];
    expect(healLabels.length, "role-scores.json labels its healing stats").toBeGreaterThan(0);
    const norms = Object.entries(rs.norms ?? {}) as [string, { stats?: Record<string, [number, number]> }][];
    const healsOf = (s: { stats?: Record<string, [number, number]> }) => s.stats?.units_healed?.[0] ?? 0;
    const nonHealers = norms.filter(([, s]) => healsOf(s) < 1).slice(0, 4).map(([id]) => Number(id));
    expect(nonHealers.length).toBeGreaterThan(0);
    const errors = await openCompanion(page, baseURL!, true);
    for (const cid of nonHealers) {
      await page.goto(`${APP}/companion.html?replay`);
      const parts = Array.from({ length: 10 }, (_, i) => ({
        participantId: i + 1, teamId: i < 5 ? 100 : 200, championId: i === 0 ? cid : 1 + i,
        stats: { win: i < 5, kills: 5, deaths: 4, assists: 8, totalDamageDealtToChampions: 30000, totalHeal: i === 0 ? 9000 : 3000, timeCCingOthers: 20, totalDamageTaken: 25000, damageSelfMitigated: 15000, totalUnitsHealed: i === 0 ? 1 : 2 },
      }));
      const shown = await page.evaluate(async ([g]) => {
        const w = window as unknown as { showReview: (r: unknown) => void; whatMattered: (g: unknown, pid: number) => Promise<void> };
        w.showReview({ points: [[60, 0.5], [600, 0.55], [1200, 0.6]], turns: [], ffFrom: null, result: "win" });
        await w.whatMattered(g, 1);
        return document.getElementById("mattered")?.innerText ?? "";
      }, [{ gameDuration: 1200, participants: parts }] as const);
      for (const l of healLabels) expect(shown, `champion ${cid} (${rs.champions?.[cid]}) is shown "${l}"`).not.toContain(l);
    }
    expect(errors, "script errors").toEqual([]);
  });

  // Fresh-eyes pass 2026-12-05. "Pick now" only while cards are on screen (Aurora 0:23 right after a pick; Janna 18:50
  // with all four taken). A card whose reroll is spent carries a small "rerolled" mark (Aurora 7:50). Items show their
  // pictures: the dead-shop box and "Buy" are never empty (Janna 0:05 and 8:09).
  test("augment heading follows the cards, spent rerolls are marked, item tiles are never blank", async ({ page, baseURL, request }) => {
    const errors = await openCompanion(page, baseURL!, true);
    const w = <T,>(fn: string, arg: T) => page.evaluate(([f, a]) => (window as unknown as Record<string, (x: unknown) => void>)[f as string](a), [fn, arg] as const);
    const champ = "Janna";
    const ck = Object.keys(picks.champions).find((k) => k.toLowerCase() === champ.toLowerCase())!;
    const pool = picks.champions[ck].map((r) => r[0]).filter((id) => picks.augments[id]);
    const head = () => page.locator("#augHead").innerText();
    const game = (level: number, t: number, dead: boolean, items: number[] = []) => ({ t, champ, level, items, dead, gold: dead ? 1800 : 400, skills: [Math.ceil(level / 3), Math.floor(level / 3), Math.floor(level / 4)], kda: [2, 3, 5], headliner: null, enemies: [], allies: [] });
    await w("showGame", game(1, 3, false));
    await w("showOffer", pool.slice(0, 3));
    await settle(page);
    expect(await head()).toBe("Pick now");
    // A reroll: one card swaps while two stay; the new card's reroll is spent.
    await w("showOffer", []);
    await w("showOffer", [pool[0], pool[1], pool[3]]);
    await settle(page);
    const marks = await page.locator("#augs .offer .card").evaluateAll((cs) => cs.map((c) => !!c.querySelector(".rr-used")));
    expect(marks, "only the rerolled card is marked").toEqual(expect.arrayContaining([true]));
    expect(marks.filter(Boolean).length).toBe(1);
    // Taken: the cards close, the heading stops saying "Pick now".
    await w("autoTaken", pool[0]);
    await w("showOffer", []);
    await settle(page);
    expect(await head()).not.toBe("Pick now");
    expect((await check(page)).filter((f) => f.rule === "pick-now-empty")).toEqual([]);
    // Level 18 with all four taken, dead in the shop: nothing is owed.
    for (const id of [pool[4], pool[5], pool[6]]) await w("autoTaken", id);
    await w("showGame", game(18, 1130, true, [6617, 3158]));
    await settle(page);
    expect(await head()).toBe("Augments");
    const found = await check(page);
    expect(found.filter((f) => ["pick-now-empty", "empty-dead-shop", "action-without-item"].includes(f.rule))).toEqual([]);
    // Every shop item's exact icon is on the site, so no tile has to guess a path.
    const kinds = await (await request.get("/data/damage-types.json")).json();
    const icons = Object.entries((kinds.icons ?? {}) as Record<string, string>);
    expect(icons.length, "damage-types.json lists item icons").toBeGreaterThan(100);
    expect(Object.keys(kinds.recipes).filter((id) => !kinds.icons[id]), "shop items without an icon").toEqual([]);
    const missing: string[] = [];
    for (const [id, u] of icons) if ((await request.get(u)).status() !== 200) missing.push(`${id} ${u}`);
    expect(missing, "item icons that don't load").toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Command Line: Best augments keeps the screen's rarity and adds only the higher card a hacked reroll drew", async ({ page, baseURL }) => {
    // Nico 2026-12-23: "for command line I'd rather augment rarity stay filtered and only show higher rarity augment with
    // them rather than all the higher rarity ones"
    const errors = await openCompanion(page, baseURL!, true);
    const w = <T,>(fn: string, arg: T) => page.evaluate(([f, a]) => (window as unknown as Record<string, (x: unknown) => void>)[f as string](a), [fn, arg] as const);
    const champ = "Jinx";
    const of = (tier: string) => picks.champions[champ].map((r) => r[0]).filter((id) => picks.augments[id]?.[1] === tier);
    const listed = () => page.locator("#bestRows .row").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.r));
    for (const [low, high] of [["silver", "gold"], ["gold", "prismatic"]]) {
      const cards = of(low).slice(0, 3);
      // the upgraded card in each place on the screen, the first one too
      for (const at of [0, 1, 2]) {
        await w("showOffer", []);
        await w("showGame", { t: 3, champ: "Ornn", level: 1, items: [], dead: false, gold: 400, skills: [1, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [] }); // a fresh game
        await w("showGame", { t: 5, champ, level: 1, items: [], dead: false, gold: 400, skills: [1, 0, 0], kda: [0, 0, 0], headliner: "Command Line", enemies: [], allies: [] });
        await w("showOffer", cards);
        await settle(page);
        const before = await listed();
        expect(before.length, `${low} screen lists augments`).toBeGreaterThan(3);
        expect(new Set(before), `${low} screen, nothing rerolled`).toEqual(new Set([low]));
        const up = of(high)[at];
        await w("showOffer", cards.map((id, i) => (i === at ? up : id)));
        await settle(page);
        const after = await listed();
        expect(after.filter((r) => r !== low), `${low} screen, card ${at + 1} upgraded`).toEqual([high]);
        await expect(page.locator("#bestRows .row.offered")).toHaveCount(3);
        await expect(page.locator("#bestHead")).toContainText(`Best ${low} augments`, { ignoreCase: true });
      }
    }
    expect((await check(page)).filter((f) => f.level === "error"), "screen checks").toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Weapon of Destiny: its options show while on offer, and once taken its Weapon pick leads the Next list", async ({ page, baseURL, request }) => {
    // Nico's Ekko game 2026-12-13, "Wod not indicating item options in app": with the augment taken, Nashor's Tooth's
    // real lead over Stormsurge (without the augment) put it first on the Next list and the path, so nothing said to
    // finish Stormsurge first, and while the card was on screen the options didn't show at all.
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void; showOffer: (i: number[]) => void; autoTaken: (i: number) => void };
    const overlay = await (await request.get("/data/overlay.json")).json();
    const champs = (overlay.champions as { id: string; destinySim?: unknown }[]).filter((c) => c.destinySim).map((c) => c.id);
    expect(champs.length, "champions with Weapon of Destiny options").toBeGreaterThan(10);
    const rows = (sel: string) => page.locator(`#items .rank:has(.rankh:text-is("${sel}")) .rk`).evaluateAll((ls) => ls.map((l) => ({ name: l.querySelector(".nm .nmt, .nm")?.firstChild?.textContent?.trim() ?? "", tag: l.querySelector(".tg")?.textContent ?? "" })));
    const bad: string[] = [];
    // one window, champion after champion (a new champion starts a new game: nothing taken, no offer)
    for (const champ of champs) {
      const g = { champ, level: 1, skills: [1, 0, 0], kda: [0, 0, 0], headliner: null, enemies: [], allies: [], items: [], dead: false, gold: 1400 };
      await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 3 });
      await page.evaluate(() => (window as unknown as W).showOffer([3081, 1315, 1308]));
      await settle(page);
      if (!(await rows("If you take Weapon of Destiny")).length) bad.push(`${champ}: no options while Weapon of Destiny is on offer`);
      await page.evaluate(() => (window as unknown as W).autoTaken(3081));
      await page.evaluate(() => (window as unknown as W).showOffer([]));
      await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 20 });
      await settle(page);
      const weapon = (await rows("Weapon of Destiny, best first"))[0]?.name;
      const next = await rows("Next item");
      if (!weapon) { bad.push(`${champ}: no options with Weapon of Destiny taken`); continue; }
      // the engine plans the Weapon pick as the first Legendary (destinyFirst): the list leads with it
      const planned = next.find((r) => r.tag === "Planned");
      if (planned?.name === weapon && next[0]?.name !== weapon) bad.push(`${champ}: Next leads with ${next[0]?.name}, not the Weapon pick ${weapon}`);
    }
    expect(bad).toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Weapon of Destiny planned from its card is never said as taken when Next changes", async ({ page, baseURL, request }) => {
    // Codex review of #1513: with the card saying Take, the plan holds Weapon of Destiny before you pick it, and a Next it
    // changed was explained as "you took Weapon of Destiny"; taking another card then read "you took " (nothing).
    const errors = await openCompanion(page, baseURL!, true);
    // Weapon of Destiny's card says Take: the engine's tie-break is steered to the second card (as in the Take test
    // below), and Weapon of Destiny is that card. engine.js's exports are read-only, so the page gets a copy.
    await page.addInitScript(() => {
      let eng: unknown;
      Object.defineProperty(window, "DeepEngine", {
        configurable: true,
        get: () => eng,
        set: (v: Record<string, unknown>) => {
          eng = { ...v, rerollAdvice: () => null, nearTies: (_d: unknown, _c: unknown, off: { id: number }[]) => (off.length >= 2 ? [off[1].id] : []), tieBreak: (_d: unknown, _c: unknown, ids: number[], ranked: { id: number }[]) => ranked.find((a) => a.id === ids[1]) ?? { id: ids[1] } };
        },
      });
    });
    await page.goto(`${APP}/companion.html?replay`);
    await page.addScriptTag({ path: join(UI, "ui-checks.js") });
    type W = { showGame: (g: unknown) => void; showOffer: (i: number[]) => void; autoTaken: (i: number) => void };
    const overlay = await (await request.get("/data/overlay.json")).json();
    const champs = (overlay.champions as { id: string; destinySim?: unknown }[]).filter((c) => c.destinySim).map((c) => c.id).slice(0, 30);
    const said: string[] = [];
    let planned = 0;
    for (const [n, champ] of champs.entries()) {
      const g = { champ, level: 7, skills: [3, 2, 2], kda: [0, 0, 0], headliner: null, enemies: [], allies: [], items: [], dead: true, gold: 300 };
      await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 300 + n });
      await settle(page);
      const ck = Object.keys(picks.champions).find((x) => x.toLowerCase() === champ.toLowerCase());
      const gold = (ck ? picks.champions[ck] : []).map((row) => row[0]).filter((id) => id !== 3081 && picks.augments[id]?.[1] === "gold");
      if (gold.length < 2) continue;
      await page.evaluate((ids) => (window as unknown as W).showOffer(ids), [gold[0], 3081, gold[1]]);
      await settle(page);
      if (await page.locator("#items .cue:has-text('Planned with Weapon of Destiny')").count()) planned++;
      const line = page.locator("#items .chg");
      if (await line.count()) { said.push(`${champ}: ${(await line.first().getAttribute("title")) ?? ""}`); }
      // another card taken: the preview goes, and nothing says an augment was taken
      await page.evaluate((id) => (window as unknown as W).autoTaken(id), gold[0]);
      await page.evaluate(() => (window as unknown as W).showOffer([]));
      await page.evaluate((x) => (window as unknown as W).showGame(x), { ...g, t: 308 + n });
      await settle(page);
      if (await line.count()) said.push(`${champ} after: ${(await line.first().getAttribute("title")) ?? ""}`);
      said.push(`${champ} log: ${(await page.locator("#bchgL").textContent()) ?? ""}`);
    }
    expect(planned, "offers where the plan holds Weapon of Destiny from its card").toBeGreaterThan(0);
    expect(said.filter((x) => /you took Weapon of Destiny|you took (,|;|\)|$)/.test(x))).toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Next list: planned item first, scores never rise down the list, Mayhem-only items have one", async ({ page, baseURL, request }) => {
    // Nico 2026-12-22: "sorted with best fitting one in build ... DeepScore to be descending". Also that day: Hubris, Rite
    // of Ruin and Sword of Blossoming Dawn (keyed by their full id in the feed) showed a dash on every champion.
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const overlay = await (await request.get("/data/overlay.json")).json();
    type C = { id: string; itemScores?: Record<string, number>; items?: { id?: number; icon?: string }[] };
    const champs = (overlay.champions as C[]).filter((c) => c.itemScores);
    const mayhem = champs.filter((c) => Object.keys(c.itemScores!).some((k) => Number(k) >= 100000)).slice(0, 12);
    const list = [...new Set([...mayhem, ...champs.filter((c) => [...OWNER_CHAMPS, "Riven", "Akali", "Vayne"].includes(c.id))])];
    expect(mayhem.length, "champions with a Mayhem-only item").toBeGreaterThan(5);
    const bad: string[] = [];
    let extra = 0, named = 0;
    for (const [n, c] of list.entries()) {
      // the first legendary and boots bought, so the list plans the second
      const first = (c.items ?? []).map((x) => (x.id ?? 0) % 10000).filter((i) => i && !BOOTS.has(i))[0];
      for (const items of [[], [first, 3020]]) {
        await page.evaluate((x) => (window as unknown as W).showGame(x), { champ: c.id, t: 420 + n, level: 9, skills: [5, 3, 1], kda: [0, 0, 0], headliner: null, enemies: [], allies: [], items, dead: true, gold: 1800 });
        if (!n) await page.locator("#items .rk").first().waitFor({ timeout: 90_000 }); // the site's data is in
        await settle(page);
        const rows = await page.locator('#items .rank:has(.rankh:text-is("Next item")) .rk').evaluateAll((ls) => ls.map((l) => ({ name: l.querySelector(".nm .nmt, .nm")?.firstChild?.textContent?.trim() ?? "", tag: l.querySelector(".tg")?.textContent ?? "", ds: l.querySelector(".ds")?.textContent ?? "" })));
        const at = `${c.id} (${items.length} items)`;
        if (rows.length > 6) extra++;
        if (rows.length > 8) bad.push(`${at}: ${rows.length} rows`);
        if (rows.length && !/Planned|Swap/.test(rows[0].tag)) bad.push(`${at}: the list leads with ${rows[0].name}, not the planned item`);
        const ds = rows.map((r) => (r.ds === "–" ? -1 : Number(r.ds)));
        if (ds.some((d, i) => i && d > ds[i - 1])) bad.push(`${at}: scores rise down the list: ${rows.map((r) => `${r.name} ${r.ds}`).join(", ")}`);
        for (const r of rows) if (/^(Hubris|Rite of Ruin|Sword of Blossoming Dawn)$/.test(r.name)) { named++; if (r.ds === "–") bad.push(`${at}: ${r.name} has no score`); }
      }
    }
    expect(named, "lists that hold a Mayhem-only item").toBeGreaterThan(0);
    expect(extra, "lists with extra rows").toBeGreaterThan(0);
    expect(bad).toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Next list: the first row says why it's first when a later row scores a tier higher, and only then", async ({ page, baseURL, request }) => {
    // Nico card 2026-12-26 "Add a short why": Collector 41 on top of Nashor's Tooth 74 on Shaco read like a mistake. The
    // order stays the engine's; row 1 gets a few words from the plan's own reason ("First: planned core") when its
    // score, or its item's own DeepScore, is a whole tier below a later row's (card 2026-12-27 "Only on big gaps").
    const tier = (d: number) => (d >= 70 ? 4 : d >= 59 ? 3 : d >= 44 ? 2 : d >= 32 ? 1 : 0);
    const tierUp = (hi?: number, lo?: number) => typeof hi === "number" && typeof lo === "number" && tier(Math.round(hi)) > tier(Math.round(lo));
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const overlay = await (await request.get("/data/overlay.json")).json();
    type C = { id: string; itemScores?: Record<string, number>; items?: { id?: number }[] };
    const champs = (overlay.champions as C[]).filter((c) => c.itemScores && [...OWNER_CHAMPS, "Riven", "Akali", "Vayne", "Lulu", "Ahri", "Garen", "Ezreal", "Nami", "Brand", "Zed"].includes(c.id));
    const bad: string[] = [];
    let said = 0, quiet = 0;
    for (const [n, c] of champs.entries()) {
      const own = Object.fromEntries(Object.entries(c.itemScores!).map(([i, d]) => [Number(i) % 10000, d]));
      const first = (c.items ?? []).map((x) => (x.id ?? 0) % 10000).filter((i) => i && !BOOTS.has(i))[0];
      for (const items of [[], [first, 3020]]) {
        await page.evaluate((x) => (window as unknown as W).showGame(x), { champ: c.id, t: 900 + n, level: 9, skills: [5, 3, 1], kda: [0, 0, 0], headliner: null, enemies: [], allies: [], items, dead: true, gold: 1800 });
        if (!n) await page.locator("#items .rk").first().waitFor({ timeout: 90_000 });
        await settle(page);
        const rows = await page.locator('#items .rank:has(.rankh:text-is("Next item")) .rk').evaluateAll((ls) => ls.map((l) => ({
          id: Number((l as HTMLElement).dataset.item ?? -1),
          ds: Number(l.querySelector(".ds")?.textContent) || -1,
          why: l.querySelector(".fw")?.textContent ?? "",
          wl: (l.querySelector(".wl") as HTMLElement | null)?.innerText ?? "",
          tag: l.querySelector(".tg")?.textContent ?? "",
        })));
        if (rows.length < 2 || rows[0].tag !== "Planned") continue;
        const at = `${c.id} (${items.length} items)`;
        const lower = rows.slice(1).some((r) => (rows[0].ds >= 0 && tierUp(r.ds, rows[0].ds)) || tierUp(own[r.id], own[rows[0].id]));
        if (lower && !/^First\b/.test(rows[0].why)) bad.push(`${at}: a later row scores a tier higher, but row 1 says nothing about why it's first`);
        if (!lower && rows[0].why) bad.push(`${at}: row 1 says "${rows[0].why}" with nothing a tier higher below it`);
        if (rows.slice(1).some((r) => r.why)) bad.push(`${at}: a row other than the first says why it's first`);
        if (rows[0].why && !rows[0].wl.startsWith(rows[0].why)) bad.push(`${at}: the why isn't at the start of row 1's line: ${rows[0].wl}`);
        if (lower) said++;
        else quiet++;
      }
    }
    expect(said, "lists where a later row scores a tier higher").toBeGreaterThan(0);
    expect(quiet, "lists where nothing below scores a tier higher").toBeGreaterThan(0);
    expect(bad).toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  test("Next list: an AP build sees Serpent's Fang below the planned item against 4+ shielding enemies, not against 3", async ({ page, baseURL }) => {
    // Nico 2026-12-23, card "Show it as a note" (engine apShieldNote). The list drops items of the other damage type,
    // so the engine's note must be let through, and it must never lead the list.
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    const LOCKET = 3190, FANG = 6695;
    const rows = async (t: number, shields: number, ally: number[]) => {
      const enemies = ["Ashe", "Jinx", "Zed", "Darius", "Garen"].map((champ, i) => ({ champ, level: 11, items: i < shields ? [LOCKET] : [] }));
      const allies = ["Caitlyn", "Malphite", "Ornn", "Vayne"].map((champ, i) => ({ champ, level: 11, items: i ? [] : ally }));
      await page.evaluate((x) => (window as unknown as W).showGame(x), { champ: "Lux", t, level: 11, skills: [5, 3, 2], kda: [0, 0, 0], headliner: null, enemies, allies, items: [], dead: true, gold: 1800 });
      await page.locator("#items .rk").first().waitFor({ timeout: 90_000 });
      await settle(page);
      return page.locator('#items .rank:has(.rankh:text-is("Next item")) .rk').evaluateAll((ls) => ls.map((l) => (l as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
    };
    const four = await rows(600, 4, []);
    expect(four.findIndex((r) => r.includes("Serpent's Fang")), four.join(" | ")).toBeGreaterThan(0);
    expect(four.find((r) => r.includes("Serpent's Fang"))).toContain("Vs shields");
    const three = await rows(610, 3, []);
    expect(three.join(" | ")).not.toContain("Serpent's Fang");
    expect(three[0], "the planned item doesn't move").toBe(four[0]);
    expect((await rows(620, 4, [FANG])).join(" | "), "a teammate has it").not.toContain("Serpent's Fang");
    expect(errors, "script errors").toEqual([]);
  });

  // PR #1430 review: when a near tie's tie-break (or the per-card advice) puts Take on a card other than the top one,
  // the review logged the top card as the app's call, so following the Take badge read as ignoring the app. Offers
  // here are near ties whose tie-break is the second card; taking the card that says Take must count as followed.
  test("owner app: taking the card that says Take counts as following the app, also when it isn't the top card", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    // No per-card reroll advice (the engine gives none with fewer than 5 augments left to draw), and the top two cards
    // a near tie whose tie-break is the second: Take goes to the second card. Real near ties are rare in a random
    // draw, so the engine says so here. engine.js's exports are read-only, so the page gets a copy.
    await page.addInitScript(() => {
      let eng: unknown;
      Object.defineProperty(window, "DeepEngine", {
        configurable: true,
        get: () => eng,
        set: (v: Record<string, unknown>) => {
          eng = { ...v, rerollAdvice: () => null, nearTies: (_d: unknown, _c: unknown, off: { id: number }[]) => (off.length >= 2 ? [off[1].id] : []), tieBreak: (_d: unknown, _c: unknown, ids: number[], ranked: { id: number }[]) => ranked.find((a) => a.id === ids[1]) ?? { id: ids[1] } };
        },
      });
    });
    await page.goto(`${APP}/companion.html?replay`);
    await page.addScriptTag({ path: join(UI, "ui-checks.js") });
    expect(await page.evaluate(() => (window as unknown as { DeepEngine: { rerollAdvice: () => unknown } }).DeepEngine.rerollAdvice()), "engine stub took").toBeNull();
    const r = rng(77);
    const game = (champ: string) => ({ t: 420, champ, level: 7, items: [], dead: true, gold: 1800, skills: [3, 2, 1], kda: [2, 3, 5], headliner: null, enemies: [], allies: [] });
    const show = (g: unknown) => page.evaluate((x) => (window as unknown as { showGame: (g: unknown) => void }).showGame(x), g);
    let found = 0;
    const wrong: string[] = [];
    for (const champ of OWNER_CHAMPS) {
      const ck = Object.keys(picks.champions).find((k) => k.toLowerCase() === champ.toLowerCase())!;
      const name = (id: number) => picks.augments[id]?.[0] ?? `#${id}`;
      for (const tier of ["silver", "gold", "prismatic"]) {
        const pool = picks.champions[ck].map((row) => row[0]).filter((id) => picks.augments[id]?.[1] === tier);
        for (let n = 0; n < 12 && found < 6 && pool.length >= 3; n++) {
          const offer: number[] = [];
          while (offer.length < 3) { const id = pool[Math.floor(r() * pool.length)]; if (!offer.includes(id)) offer.push(id); }
          await show(game(champ === "Amumu" ? "Ornn" : "Amumu")); // a new champion: a fresh game, no calls yet
          await show(game(champ));
          await page.evaluate((ids) => (window as unknown as { showOffer: (i: number[]) => void }).showOffer(ids), offer);
          await settle(page);
          const me = await read(page);
          const take = me.decision?.take;
          if (!take) continue;
          const id = offer.find((x) => name(x) === take);
          if (id == null) continue;
          found++;
          await page.evaluate((x) => (window as unknown as { autoTaken: (i: number) => void }).autoTaken(x), id);
          const st = (await page.evaluate(() => (window as unknown as { companionState: () => { followed?: [number, number] } }).companionState())).followed;
          if (!st || st[0] !== 1 || st[1] !== 1) wrong.push(`${champ}: took ${take} (the tie-break card, not the top one); followed ${JSON.stringify(st)}`);
        }
      }
      if (found >= 6) break;
    }
    expect(errors, "script errors").toEqual([]);
    expect(found, "offers with a card that says Take").toBeGreaterThan(0);
    expect(wrong, "Take followed, counted as not following the app").toEqual([]);
  });

  // Little-known augments (Nico 2026-12-24, card "Hover reminder plus tie note"): dead, the page asks for a hover on one
  // you hold until its totals are read; a card about even with the top one says it is little known, and Take never moves.
  test("little-known augments: a hover reminder until the total is read, and a note on a near tie only", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    await page.goto(`${APP}/companion.html?replay`);
    type W = { showGame: (g: unknown) => void; autoTaken: (i: number) => void; tipRead: (i: number) => void; showOffer: (i: number[]) => void };
    const show = (over: object) => page.evaluate((x) => (window as unknown as W).showGame(x), { t: 600, champ: "Lux", level: 11, items: [], dead: true, gold: 900, skills: [3, 2, 1], kda: [2, 3, 5], headliner: null, enemies: [], allies: [], ...over });
    const hint = page.locator("#learn");
    await show({ dead: false });
    await page.evaluate(() => (window as unknown as W).autoTaken(1373)); // Shrink Engine
    await expect(hint).toBeEmpty(); // alive: nothing asked
    await show({ t: 610 });
    await expect(hint).toHaveText(/Hover Shrink Engine: we don't know its usual stacks yet\./);
    await show({ t: 300 });
    await expect(hint).toBeEmpty(); // too early for a usual total
    await show({ t: 620 });
    await expect(hint).toContainText("Shrink Engine");
    await page.evaluate(() => (window as unknown as W).tipRead(1373));
    await expect(hint).toBeEmpty(); // read: not asked again this game
    await page.evaluate(() => (window as unknown as W).tipRead(1373)); // the same game counts once
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("learnReads")!)["1373"].n)).toBe(1);
    // read in enough games: never asked again
    await page.evaluate(() => localStorage.setItem("learnReads", JSON.stringify({ 1373: { n: 5, start: 0 } })));
    await show({ t: 630 });
    await expect(hint).toBeEmpty();
    await page.evaluate(() => localStorage.removeItem("learnReads"));

    // Offers of a little-known card with two others near it, each card's reroll spent (a card that says Reroll gets no
    // note): the note shows on some, and only where it belongs.
    let noted = 0;
    const wrong: string[] = [];
    for (const champ of ["Lux", "Amumu", "Jinx", "Sylas", "Katarina", "Seraphine"]) {
      const rows = picks.champions[Object.keys(picks.champions).find((k) => k.toLowerCase() === champ.toLowerCase())!];
      for (const lk of [1373, 1214, 1319, 1005, 2083, 1390, 3052, 2129]) {
        const at = rows.findIndex((x) => x[0] === lk);
        if (at < 0) continue;
        const tier = picks.augments[lk]?.[1];
        const near = rows.map((x) => x[0]).filter((id) => id !== lk && picks.augments[id]?.[1] === tier).sort((a, b) => Math.abs(rows.findIndex((x) => x[0] === a) - at) - Math.abs(rows.findIndex((x) => x[0] === b) - at));
        await show({ champ: champ === "Amumu" ? "Ornn" : "Amumu", t: 5, level: 1 });
        await show({ champ, t: 600 });
        const last = [lk, near[0], near[1]], screen = near.slice(-3);
        for (const k of [-1, 0, 1, 2]) {
          if (k >= 0) screen[k] = last[k];
          await page.evaluate((ids) => (window as unknown as W).showOffer(ids), [...screen]);
        }
        await settle(page);
        const cards = await page.locator("#augs .offer .row.aug").evaluateAll((els) => els.map((e) => ({ text: (e.textContent ?? "").replace(/\s+/g, " "), score: Number((e.querySelector(".num")?.textContent ?? "").replace(/\D/g, "")), badge: e.querySelector(".badge")?.textContent?.trim() ?? "" })));
        const top = Math.max(...cards.map((c) => c.score));
        for (const c of cards.filter((x) => x.text.includes("Little known"))) {
          noted++;
          if (top - c.score > 2 || c.badge) wrong.push(`${champ}: ${JSON.stringify(c)} top ${top}`);
        }
        if (cards.filter((c) => /Take$/.test(c.badge)).length > 1) wrong.push(`${champ}: two Takes`);
      }
    }
    expect(errors, "script errors").toEqual([]);
    expect(wrong, "note where it doesn't belong").toEqual([]);
    expect(noted, "near ties with a little-known card").toBeGreaterThan(0);
  });

  // Exactly one card says Take (Nico 2026-12-19). The after-game review flagged "Blade Waltz says both Take and
  // Reroll" and "2 cards say Take (Dashing, Blade Waltz)" on Riven 2026-12-13: Blade Waltz said Reroll, and its synergy
  // tag named Take'em Down Down Down. A tag isn't a call; two Take badges are an error even under an "Either" line.
  test("one card says Take: a synergy tag naming Take'em Down Down Down isn't a Take, two Take badges are", async ({ page }) => {
    const offer = (cards: string, line = "") => `<main><section id="augs"><div class="offer">${line}${cards}</div></section></main>`;
    const card = (name: string, badge: string, tag = "", n = "60") =>
      `<div class="row aug card"><div><div class="name">${name}</div>${tag ? `<div class="cue sm green">${tag}</div>` : ""}${badge ? `<span class="badge">${badge}</span>` : ""}</div><div class="num big">${n}</div></div>`;
    const confusedBy = async (html: string) => {
      await page.setContent(html);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      return (await read(page)).confused;
    };
    const riven = await confusedBy(offer(card("Dashing", "Take", "", "62") + card("Blade Waltz", "Reroll", "Take'em Down Down Down", "55") + card("Flashy", "", "", "50")));
    expect(riven, "a synergy tag is not a call").toEqual([]);
    const two = await confusedBy(offer(card("Dashing", "Take") + card("Blade Waltz", "Take") + card("Flashy", ""), `<div class="cue gold">Either</div>`));
    expect(two.some((c) => /2 cards say Take/.test(c)), `two Take badges flagged even with "Either": ${JSON.stringify(two)}`).toBe(true);
    const both = await confusedBy(offer(card("Dashing", "Take") + `<div class="row aug card"><div><div class="name">Blade Waltz</div><span class="badge">Take</span><span class="badge">Reroll</span></div><div class="num big">50</div></div>`));
    expect(both.some((c) => /"Blade Waltz" says both Take and Reroll/.test(c))).toBe(true);
  });

  // Nico 2026-12-22: "sometimes an item is highlighted that isn't leftmost unbought which is confusing"
  test("the item ringed as next is the first one not bought yet", async ({ page }) => {
    const confusedBy = async (slots: string[]) => {
      await page.setContent(`<main><section id="items"><div class="path">${slots.map((c, i) => `<div class="slot ${c}"><img src="/icons/items/${3001 + i}.png" alt=""><span>x</span></div>`).join("")}</div></section></main>`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      return (await read(page)).confused.filter((c) => /first one I haven't bought/.test(c));
    };
    expect(await confusedBy(["own", "nx", "", ""])).toEqual([]);
    expect(await confusedBy(["own", "", "nx", ""])).toHaveLength(1);
  });

  // Nico's Janna game 2026-12-29: a full build told to swap boots said "Sell [Ionian Boots]" with the new pair greyed out
  // as if bought (any finished pair stood for every pair), nothing ringed, and a bare "Buy now" above another item's line.
  test("a full build told to swap boots rings the new pair and shows what to buy", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    // six finished items with Ionian Boots, against a magic team with crowd control
    const builds: [string, number[]][] = [
      ["Janna", [4011, 6617, 3087, 3504, 2530, 3158]], ["Sona", [6617, 3504, 2065, 6620, 4011, 3158]], ["Nami", [6617, 3504, 2065, 6620, 4011, 3158]],
      ["Lux", [6655, 4645, 3089, 3135, 3157, 3158]], ["Seraphine", [6617, 3504, 2065, 6620, 4011, 3158]], ["Soraka", [6617, 3504, 2065, 6620, 4011, 3158]],
    ];
    const enemies = ["Morgana", "Lissandra", "Amumu", "Leona", "Veigar"].map((champ) => ({ champ, level: 18, items: [3089, 3135, 4645] }));
    const allies = ["Ashe", "Jinx", "Garen", "Darius"].map((champ) => ({ champ, level: 18, items: [] }));
    const bad: string[] = [];
    let swaps = 0;
    for (const [n, [champ, items]] of builds.entries()) {
      await page.evaluate((x) => (window as unknown as W).showGame(x), { champ, t: 1040 + n, level: 18, skills: [5, 5, 5], kda: [3, 6, 20], headliner: null, enemies, allies, items, dead: true, gold: 1300 });
      if (!n) await page.locator("#items .slot").first().waitFor({ timeout: 90_000 }); // the site's data is in
      await settle(page);
      const next = await page.locator("#items .rk").first().evaluateAll((l) => Number((l[0] as HTMLElement)?.dataset.item ?? -1) % 10000);
      if (!BOOTS.has(next) || !/\bSell\b/.test(await page.locator("#items").innerText())) continue;
      swaps++;
      const ringed = await page.locator("#items .path .slot.nx img").evaluateAll((l) => l.map((i) => (i as HTMLImageElement).src));
      if (ringed.length !== 1 || !ringed[0].includes(String(next))) bad.push(`${champ}: ${next} is next, ringed: ${JSON.stringify(ringed)}`);
      const buys = await page.locator("#items .cue").evaluateAll((l) => l.filter((c) => /^\s*Buy\b/.test(c.textContent ?? "")).map((c) => ({ text: c.textContent, icon: !!c.querySelector("img") })));
      for (const b of buys) if (!b.icon) bad.push(`${champ}: "${b.text}" doesn't show the item`);
      for (const c of (await read(page)).confused) bad.push(`${champ}: ${c}`);
    }
    expect(swaps, "full builds told to swap boots").toBeGreaterThan(0);
    expect(bad).toEqual([]);
    expect(errors, "script errors").toEqual([]);
  });

  // Site sweep 2026-12-06: names split into one element per word ("Infinity" of "Infinity Edge"), two names on their
  // own lines ("Double Tap" over "Tap Dancer") and a name that repeats on purpose ("Take'em Down Down Down") were
  // flagged, and so was the call "Take Take'em Down Down Down now" (ui-flags, 2026-12-19). Real junk and a real doubled
  // label still are.
  test("checks don't flag item and augment names, and still flag real junk", async ({ page }) => {
    await page.setContent(`<main>
      <p><span class="w">Infinity</span> <span class="w">Edge</span></p>
      <button><div>Double Tap</div><div>Tap Dancer</div></button>
      <button>BEES!!! Take'em Down Down Down</button>
      <div class="cue">Take Take'em Down Down Down now, no rerolls</div>
      <p>Win rate <span>NaN</span>%</p>
      <button>Take Take</button>
      <h2 style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">My Stats</h2>
      <button style="width:40px;overflow:hidden;white-space:nowrap">Reroll marked cards now</button>
    </main>`);
    await page.addScriptTag({ path: join(UI, "ui-checks.js") });
    const found = (await check(page)).map((f) => `${f.rule}: ${f.text}`);
    expect(found.filter((f) => /^(junk-text|doubled-word)/.test(f) && /Infinity|Tap|Down/.test(f)), "names flagged as junk or doubled").toEqual([]);
    expect(found.some((f) => f.startsWith("junk-text") && f.includes("NaN")), "NaN still flagged").toBe(true);
    expect(found.some((f) => f.startsWith("doubled-word") && f.includes("Take Take")), "Take Take still flagged").toBe(true);
    expect(found.filter((f) => f.startsWith("text-cut") && f.includes("My Stats")), "screen-reader-only heading flagged as cut").toEqual([]);
    expect(found.some((f) => f.startsWith("text-cut") && f.includes("Reroll marked")), "a really cut label still flagged").toBe(true);
  });

  // Vayne 2026-12-30: "First for The Boom and the Bass" is cut with "…" before the Planned tag, and was reported as drawn
  // over it: the check measured the part that doesn't show. Words that really share a place still count.
  test("a line cut with … isn't drawn over the label beside it, words in one place are", async ({ page }) => {
    const overlaps = async (html: string) => {
      await page.setContent(`<main style="position:relative;width:300px;font:14px sans-serif">${html}</main>`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      return (await check(page)).filter((f) => f.rule === "overlap").map((f) => f.text);
    };
    const row = (style: string) => `<div style="display:flex;gap:8px;white-space:nowrap"><span style="flex:1;min-width:0;${style}"><span>First for The Boom and the Bass, a long reason</span></span><em>Planned</em></div>`;
    expect(await overlaps(row("overflow:hidden;text-overflow:ellipsis")), "the hidden part doesn't count").toEqual([]);
    expect(await overlaps(row("")), "the same line spilling out does").toHaveLength(1);
    expect(await overlaps(`<div style="height:4px;overflow:hidden"><b style="position:absolute;top:40px;left:0">Take this one</b></div><i style="position:absolute;top:40px;left:0">Reroll this one</i>`), "a box placed outside its parent isn't cut by it").toHaveLength(1);
  });

  // Weekly screen review 2027-01-02: the enlarged next tile and its arrow covered "Full build" and the changes button, and
  // the parts line under the first row was cut off mid-word ("Amplifying Tome A").
  test("the next tile covers no words, and the parts line is never cut off mid-word", async ({ page, baseURL }) => {
    const errors = await openCompanion(page, baseURL!, true);
    type W = { showGame: (g: unknown) => void };
    let parts = 0;
    for (const width of [420, 1360]) {
      await page.setViewportSize({ width, height: 680 });
      for (const [champ, items] of [["Syndra", [3802]], ["Yunara", [3087, 3006, 1037]], ["Aurora", []]] as [string, number[]][]) {
        for (const dead of [false, true]) {
          await page.evaluate((x) => (window as unknown as W).showGame(x), { t: 500, champ, level: 9, items, dead, gold: 900, skills: [4, 3, 1], kda: [2, 3, 5], headliner: null, enemies: [], allies: [] });
          await settle(page);
          await expect(page.locator("#items .slot.nx")).toHaveCount(1);
          parts += await page.locator(".rank .parts").count();
          expect((await check(page)).filter((f) => f.rule === "next-covers-text" || (f.rule === "text-cut" && /parts/.test(f.where ?? ""))).map((f) => f.text), `${champ}, ${width} wide, ${dead ? "dead" : "alive"}`).toEqual([]);
        }
      }
    }
    expect(parts, "parts lines seen").toBeGreaterThan(0);
    expect(errors).toEqual([]);
    // and the checks do catch both
    await page.setViewportSize({ width: 420, height: 680 });
    await page.evaluate((x) => (window as unknown as W).showGame(x), { t: 530, champ: "Aurora", level: 9, items: [], dead: false, gold: 900, skills: [4, 3, 1], kda: [2, 3, 5], headliner: null, enemies: [], allies: [] });
    await settle(page);
    await page.addStyleTag({ content: "#items .deadshop { display: none; } .path:has(.slot.nx) { padding-top: 0 !important; margin-top: -8px; } .rank .rk .parts { width: 40px; } .rank .rk .parts span { flex: none; }" });
    const rules = new Set((await check(page)).map((f) => f.rule));
    expect([...rules]).toEqual(expect.arrayContaining(["next-covers-text", "text-cut"]));
  });
});
