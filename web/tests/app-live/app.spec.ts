import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The desktop app against the LIVE site, the way Nico's app sees it (Nico 2026-12-11: "See if you can automatically
// find all issues like this before I have to point it out", after 16.24's first day showed broken pictures, no
// spells, a 2-item build, Pentakill/HEARTSTEEL rounds and a dead "Import games from client" button). The page tests
// in companion-ui.spec.ts read this build's own data, so a live data problem never showed there.
//
// What it does, with no Claude session (workflow app-live-check.yml: after each deploy, daily, and by hand):
//   - every champion's in-game screen, owner app: a full six-item path, two summoner spells, every picture loads;
//   - champion select, the loading screen, headliner games (Pentakill's own cards, HEARTSTEEL, K/DA, Superfans) and
//     the after-game review: every picture loads, no script error, no junk on screen (ui-checks.js errors);
//   - every button on those screens and on the main site pages in the app's window does something when clicked
//     (the page changes, it navigates or it asks the network); a button that does nothing is a finding;
//   - the site's main pages in the app's window: every picture loads.
// Each finding names the champion or page, so the "Stale or failing automation" issue links to a run that says
// exactly what broke. npx playwright test -c playwright.live.config.ts (LIVE_SITE=<origin> to test another deploy).

const UI = join(__dirname, "../../../apps/desktop/ui");
const APP = "http://app.test";
const LIVE = (process.env.LIVE_SITE ?? "https://deeparam.nico-ac-thomas.workers.dev").replace(/\/+$/, "");
// the bot check (Turnstile) only accepts deeparam.com itself: on the workers.dev mirror it always errors
const ON_MAIN_HOST = /^(www\.)?deeparam\.com$/.test(new URL(LIVE).hostname);

type W = Record<string, (...a: unknown[]) => unknown> & { __deepNow: Record<string, { path?: number[]; next?: number }> };
type Finding = { rule: string; level: string; text: string; where?: string };

const SHOTS = join(__dirname, "../../test-results/app-live-screens");
const findings: string[] = [];
const say = (s: string) => { if (!findings.includes(s)) findings.push(s); };

test.afterAll(async ({}, info) => {
  mkdirSync(join(__dirname, "../../test-results"), { recursive: true });
  writeFileSync(join(__dirname, `../../test-results/app-live-${info.workerIndex}.json`), JSON.stringify(findings, null, 1));
});

/** Opens the app's companion page with the live site behind it, and collects pictures and requests that fail. */
async function openCompanion(page: Page, owner = true) {
  const bad: string[] = [];
  page.on("pageerror", (e) => bad.push(`script error: ${e.message}`));
  await page.route("https://deeparam.com/**", async (r) => {
    const u = new URL(r.request().url());
    const res = await page.request.get(LIVE + u.pathname + u.search).catch(() => null);
    if (!res) return r.fulfill({ status: 404, body: "" });
    if (res.status() >= 400 && r.request().resourceType() === "image") bad.push(`picture ${res.status()}: ${u.pathname}`);
    return r.fulfill({ status: res.status(), headers: res.headers(), body: await res.body() });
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
  await page.addInitScript((o) => {
    const w = window as unknown as { DEEPARAM_OWNER: boolean; __deepNow: object; __deepShown: (v: { kind: string }) => void };
    if (o) w.DEEPARAM_OWNER = true;
    w.__deepNow = {};
    w.__deepShown = (v) => { (w.__deepNow as Record<string, unknown>)[v.kind] = v; };
  }, owner);
  await page.setViewportSize({ width: 420, height: 680 });
  await page.goto(`${APP}/companion.html?replay`);
  await page.addScriptTag({ path: join(UI, "ui-checks.js") });
  return bad;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  // embedded pages (the Simulator's fight frames) load after the page: wait for each, so a button that talks to a
  // frame isn't pressed before the frame can answer
  for (const f of page.frames().slice(1)) await f.waitForLoadState("load", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(200);
}

/** Visible pictures that didn't load (their file is missing or empty). */
const brokenPictures = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("img")]
      .filter((i) => i.getClientRects().length && getComputedStyle(i).visibility !== "hidden" && i.getAttribute("src"))
      .filter((i) => i.complete && i.naturalWidth === 0)
      .map((i) => i.getAttribute("src") ?? ""),
  );

const screenErrors = (page: Page) =>
  page.evaluate(() => (window as unknown as { DeepUiChecks: { check: () => Finding[] } }).DeepUiChecks.check().filter((f) => f.level === "error")) as Promise<Finding[]>;

/** Pictures, script errors and junk on the screen now, each named after `at`. */
async function look(page: Page, bad: string[], at: string, shot = true) {
  await settle(page);
  const before = findings.length;
  for (const src of await brokenPictures(page)) say(`${at}: picture didn't load (${src})`);
  for (const f of await screenErrors(page)) say(`${at}: ${f.text}${f.where ? ` (${f.where})` : ""}`);
  for (const b of bad.splice(0)) say(`${at}: ${b}`);
  // a screenshot of every screen checked (and of any champion with a problem) goes in the run's artifact
  if (shot || findings.length > before) await page.screenshot({ path: join(SHOTS, `${at.replace(/[^\w-]+/g, "-")}.png`), fullPage: true }).catch(() => {});
}

/**
 * Clicks every visible, enabled button (and summary) on the page, one at a time, and lists those that change nothing:
 * no element, attribute or text changes, no navigation, no request, no new window, within 800 ms.
 */
async function deadButtons(page: Page, at: string, max = 40) {
  // Already chosen (a selected tab, a pressed toggle) and tip buttons (their tip shows on hover or focus, in CSS) are
  // skipped: pressing them is meant to change nothing.
  const sel = "button:visible:not([disabled]):not([aria-pressed=true]):not([aria-selected=true]):not([aria-current]):not([aria-checked=true]):not([data-tip]):not(.tip-btn), summary:visible, [role=button]:visible:not([data-tip])";
  const start = page.url();
  const fresh = async () => {
    await page.goto(start, { waitUntil: "load" });
    await settle(page);
  };
  const dead: string[] = [];
  const n = Math.min(await page.locator(sel).count(), max);
  let dirty = false;
  for (let i = 0; i < n; i++) {
    try {
      // each button is tried on the page as it first was: a menu or dialog left open by the last one would cover it
      if (dirty && start.startsWith(LIVE)) await fresh();
      dirty = false;
      await page.keyboard.press("Escape").catch(() => {});
      const el = page.locator(sel).nth(i);
      if (!(await el.isVisible().catch(() => false))) continue;
      const label = ((await el.evaluate((e) => (e.getAttribute("aria-label") || (e as HTMLElement).innerText || e.getAttribute("title") || e.id || e.className).toString())) || "").replace(/\s+/g, " ").trim().slice(0, 40);
      // never press anything that could change an account (the check runs signed out, but to be safe)
      if (/delete|sign ?out|log ?out|remove|reset/i.test(label)) continue;
      // a form's send button with its required boxes empty only shows the browser's own "fill this in" bubble
      if (await el.evaluate((e) => !!(e as HTMLButtonElement).form && !(e as HTMLButtonElement).form!.checkValidity())) continue;
      await page.evaluate(() => {
        const w = window as unknown as { __changes: number; __mo?: MutationObserver };
        w.__changes = 0;
        w.__mo?.disconnect();
        w.__mo = new MutationObserver((m) => { w.__changes += m.length; });
        const opts = { subtree: true, childList: true, attributes: true, characterData: true };
        w.__mo.observe(document, opts);
        // a button may change only what an embedded same-site page shows (the Simulator's Random)
        for (const f of document.querySelectorAll("iframe")) {
          try { if (f.contentDocument) w.__mo.observe(f.contentDocument, opts); } catch { /* another site's frame */ }
        }
      });
      let asked = 0;
      const onReq = () => { asked++; };
      page.on("request", onReq);
      const popup = page.context().waitForEvent("page", { timeout: 600 }).then((p) => { p.close().catch(() => {}); return true; }).catch(() => false);
      // a button something else covers can't be pressed here: not counted (a real click there would miss it too,
      // but the cover is usually a menu this sweep opened)
      const pressed = await el.click({ timeout: 2000, noWaitAfter: true }).then(() => true).catch(() => false);
      const opened = await popup;
      page.off("request", onReq);
      if (!pressed) { dirty = true; continue; }
      const moved = page.url() !== start;
      const changes = moved ? 1 : await page.evaluate(() => (window as unknown as { __changes: number }).__changes).catch(() => 1);
      if (!changes && !asked && !opened) dead.push(label || "(no label)");
      else dirty = true;
    } catch {
      dirty = true; // the page navigated mid-check: that button did something
    }
  }
  if (page.url() !== start && start.startsWith(LIVE)) await fresh().catch(() => {});
  for (const d of dead) say(`${at}: the button "${d}" does nothing when clicked`);
}

const game = (champ: string, level: number, t: number, extra: object = {}) => ({
  t, champ, level, items: [], dead: false, gold: 1400, skills: [Math.ceil(level / 3), Math.floor(level / 3), Math.floor(level / 4)],
  kda: [2, 3, 5], headliner: null, enemies: [], allies: [], ...extra,
});

test.describe("the desktop app on the live site", () => {
  let before = 0;
  test.beforeEach(() => { before = findings.length; });
  // each test fails on what it found, with the list in its error (the run's summary on GitHub)
  test.afterEach(async ({}, info) => {
    const mine = findings.slice(before);
    if (mine.length) console.log(`\nApp check findings, ${info.title} (${mine.length}):\n- ${mine.join("\n- ")}`);
    expect(mine, "what the app check found").toEqual([]);
  });

  test("every champion: a full six-item path, two spells, every picture", async ({ page, request }) => {
    test.setTimeout(900_000);
    const fit = await (await request.get(`${LIVE}/data/team-fit.json`)).json();
    // real champions only (the ids list also carries other modes' stand-ins, e.g. Jade_Ahri 60103)
    const champs = Object.entries(fit.ids ?? {}).filter(([, v]) => (v as number) < 10000).map(([k]) => k).sort();
    expect(champs.length, "champions in team-fit.json").toBeGreaterThan(150);
    const bad = await openCompanion(page);
    const short: string[] = [], nospell: string[] = [];
    for (const champ of champs) {
      await page.evaluate((g) => (window as unknown as W).showGame(g), game(champ, 9, 600, { dead: true }));
      await look(page, bad, `${champ} in game`, false);
      const path = await page.evaluate(() => (window as unknown as W).__deepNow.items?.path ?? []);
      const unique = new Set(path.map((x) => Math.abs(x)).filter(Boolean));
      if (unique.size < 6) short.push(`${champ} (${unique.size})`);
      const spells = await page.locator("#quick .spell img").count();
      if (spells < 2) nospell.push(`${champ} (${spells})`);
      await page.evaluate(() => { (window as unknown as W).__deepNow = {}; });
    }
    // every champion counts: Nico's "2-item build" was one champion on one patch
    if (short.length) say(`${short.length} champions show fewer than 6 items in their path: ${short.slice(0, 30).join(", ")}`);
    if (nospell.length) say(`${nospell.length} champions show fewer than 2 summoner spells: ${nospell.slice(0, 30).join(", ")}`);
  });

  test("champion select, loading screen, headliner rounds and the review: pictures, buttons, no junk", async ({ page, request }) => {
    test.setTimeout(600_000);
    const fit = await (await request.get(`${LIVE}/data/team-fit.json`)).json();
    const picks = await (await request.get(`${LIVE}/data/augment-picks.json`)).json();
    const id = (c: string) => fit.ids[c] as number;
    const bad = await openCompanion(page);

    // Champion select: your champion, a bench and four teammates.
    await page.evaluate((a) => (window as unknown as W).showPick(a), { mine: id("Jinx"), allies: ["Lux", "Malphite", "Ahri", "Yasuo"].map(id), bench: ["Seraphine", "Sylas", "Akshan"].map(id), rerolls: 1, playable: [] });
    await look(page, bad, "champion select");
    if ((await page.locator(".spells img").count()) < 2) say("champion select: the plan shows no summoner spells");
    await deadButtons(page, "champion select");

    // Loading screen against a known enemy team.
    await page.goto(`${APP}/companion.html?replay`);
    await page.addScriptTag({ path: join(UI, "ui-checks.js") });
    await page.evaluate((a) => (window as unknown as W).showLoading(a), { mine: id("Jinx"), allies: [id("Lux")], enemies: ["Soraka", "Aatrox", "Vladimir", "Malphite", "Brand"].map(id) });
    await look(page, bad, "loading screen");

    // Headliner games: an augment round under each, Pentakill with its own cards (client ids 3170-3173).
    const pool = (picks.champions.Jinx ?? picks.champions.jinx ?? []).map((r: number[]) => r[0]).filter((a: number) => picks.augments[a]);
    for (const [headliner, offer] of [["Pentakill", [3170, 3171, 3172]], ["HEARTSTEEL", pool.slice(0, 3)], ["K/DA", pool.slice(3, 6)], ["Superfans", pool.slice(6, 9)]] as const) {
      await page.goto(`${APP}/companion.html?replay`);
      await page.addScriptTag({ path: join(UI, "ui-checks.js") });
      await page.evaluate((g) => (window as unknown as W).showGame(g), game("Jinx", 7, 420, { headliner, dead: true }));
      await page.evaluate((o) => (window as unknown as W).showOffer(o), offer);
      await look(page, bad, `${headliner} augment round`);
      const cards = await page.locator("#augs .offer .card").allInnerTexts();
      if (cards.length < offer.length) say(`${headliner} augment round: ${cards.length} of ${offer.length} offered cards show`);
      for (const c of cards) if (/#\d{3,}|undefined|null/.test(c)) say(`${headliner} augment round: a card reads "${c.replace(/\s+/g, " ").slice(0, 50)}"`);
      await deadButtons(page, `${headliner} augment round`);
    }

    // In game, alive and dead, with the buttons tried.
    await page.goto(`${APP}/companion.html?replay`);
    await page.addScriptTag({ path: join(UI, "ui-checks.js") });
    await page.evaluate((g) => (window as unknown as W).showGame(g), game("Seraphine", 11, 780, { items: [6655, 3020] }));
    await look(page, bad, "in game");
    await deadButtons(page, "in game");

    // After the game: the chance chart and what mattered.
    const parts = Array.from({ length: 10 }, (_, i) => ({
      participantId: i + 1, teamId: i < 5 ? 100 : 200, championId: [id("Seraphine"), id("Lux"), id("Malphite"), id("Ahri"), id("Yasuo"), id("Jinx"), id("Aatrox"), id("Soraka"), id("Brand"), id("Vladimir")][i],
      stats: { win: i < 5, kills: 5, deaths: 4, assists: 8, totalDamageDealtToChampions: 30000, totalHeal: 9000, timeCCingOthers: 20, totalDamageTaken: 25000, damageSelfMitigated: 15000, totalUnitsHealed: 3, item0: 6655, item1: 3020, item2: 4645, summoner1Id: 4, summoner2Id: 32 },
    }));
    await page.evaluate(async (g) => {
      const w = window as unknown as W;
      w.showReview({ points: [[60, 0.5], [600, 0.35], [1200, 0.15]], turns: [{ from: 500, to: 590, before: 0.5, after: 0.3, kills: -3, towers: -1 }], ffFrom: 1100, result: "Lose" });
      await w.whatMattered(g, 1);
    }, { gameDuration: 1250, participants: parts });
    await look(page, bad, "after-game review");
    await deadButtons(page, "after-game review");
  });

  // The site's main pages as the app's window shows them, one test each (they run side by side).
  for (const path of ["/", "/tier-list", "/champions/Jinx", "/champions/Seraphine", "/simulator", "/patches", "/pbe", "/kitchen", "/account", "/embed/dashboard/"]) {
    test(`site page ${path} in the app's window: pictures and buttons`, async ({ page }) => {
      test.setTimeout(900_000);
      await page.addInitScript(() => {
        try { localStorage.setItem("deeparam-app", "windows"); } catch {}
        new MutationObserver((_, o) => { if (document.documentElement) { document.documentElement.dataset.app = "windows"; o.disconnect(); } }).observe(document, { childList: true });
      });
      await page.setViewportSize({ width: 1360, height: 860 });
      const bad: string[] = [];
      page.on("pageerror", (e) => { if (ON_MAIN_HOST || !/Turnstile/.test(e.message)) bad.push(`script error: ${e.message}`); });
      const onRes = (r: import("@playwright/test").Response) => { if (r.status() >= 400 && r.request().resourceType() === "image") bad.push(`picture ${r.status()}: ${new URL(r.url()).pathname}`); };
      page.on("response", onRes);
      await page.goto(LIVE + path, { waitUntil: "load" });
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); });
      await settle(page);
      for (const src of await brokenPictures(page)) say(`${path}: picture didn't load (${src})`);
      await page.screenshot({ path: join(SHOTS, `site${path.replace(/[^\w-]+/g, "-")}.png`), fullPage: true }).catch(() => {});
      page.off("response", onRes);
      for (const b of bad.splice(0)) say(`${path}: ${b}`);
      await deadButtons(page, path, 30);
      for (const b of bad.splice(0)) say(`${path}: ${b}`);
    });
  }

});
