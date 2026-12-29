import { devices, expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

// Bugs that were fixed once and must stay fixed.

// #91: the sign-in box overflowed its card on phones (then a Riot ID box; now the account sign-in).
test("account sign-in fits on the screen", async ({ page }) => {
  await page.goto("/account");
  await expect(page.locator('input[type="email"]')).toBeVisible();
  const vw = page.viewportSize()!.width;
  for (const sel of ['input[type="email"]', 'input[type="password"]', 'form button[type="submit"]']) {
    const box = (await page.locator(sel).first().boundingBox())!;
    expect(box, sel).not.toBeNull();
    expect(box.x, sel).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, sel).toBeLessThanOrEqual(vw);
  }
});

// Below 700px the header's tab row fades at its ends, and the fade hid the More list: the button opened nothing.
test("More opens a list that can be clicked in a narrow window", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ ...devices["Desktop Chrome"], baseURL, viewport: { width: 600, height: 800 } });
  const page = await context.newPage();
  await page.goto("/");
  await page.locator(".nav-menu-btn").click();
  await page.locator('.nav-menu a[href="/patches"]').click({ timeout: 5000 });
  await expect(page).toHaveURL(/\/patches$/);
  await context.close();
});

// #84: a saved account the server couldn't answer for crashed the header (then a Riot ID; now a sign-in).
test("a signed-in browser whose account can't load doesn't break the page", async ({ page, context, baseURL }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.addCookies([{ name: "deeparam-signed-in", value: "1", url: baseURL! }]);
  await page.route("**/api/**", (r) => r.fulfill({ status: 503, body: "{}" }));
  for (const path of ["/", "/account"]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    await expect(page.locator("header").first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

// #73: a client-side error shows a recoverable message, not a blank "Application error".
test("a broken settings save doesn't blank the site", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("deeparam-settings", "{broken");
    localStorage.setItem("deeparam-favorites", "{broken");
    localStorage.setItem("deeparam-theme", "purple");
  });
  await page.goto("/tier-list");
  await expect(page.locator("main").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Application error");
  expect(errors).toEqual([]);
});

// The site fills the screen: no fixed-width page container on a wide desktop (#64, #82).
test("pages fill wide screens", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await page.setViewportSize({ width: 2200, height: 1000 });
  await page.goto("/tier-list");
  const width = await page.locator("main").first().evaluate((m) => m.getBoundingClientRect().width);
  expect(width).toBeGreaterThan(1800);
});

// Champion pages were very long: Simple view cuts lists at 5 rows and folds the bulky panels, which a
// section link still opens; Detailed view shows everything with no "Show more" buttons.
test("champion page: Simple view folds, section links open them, Detailed shows all", async ({ page }) => {
  await page.goto("/champions/Swain");
  const stats = page.locator("#stats");
  await expect(stats).toBeHidden();
  await expect(page.locator(".cp-game .cp-best").first()).toBeVisible();
  // The first list long enough to be cut (which one depends on the champion's data).
  const panels = page.locator(".cp-main .cp-panel:not([data-detailed])");
  const long = await panels.evaluateAll((ps) => ps.findIndex((p) => !!p.querySelector(".cp-more") && p.querySelectorAll(".cp-row").length > 5));
  expect(long).toBeGreaterThanOrEqual(0);
  const rows = panels.nth(long).locator(".cp-row");
  await expect(rows.nth(4)).toBeVisible();
  await expect(rows.nth(5)).toBeHidden();
  // Base stats close the Stats group since the near-empty "More details" section went (2026-12-07): its link opens them.
  await page.locator('.cp-rail a[href="#performance"]').click();
  await expect(stats).toBeVisible();

  await page.addInitScript(() => localStorage.setItem("deeparam-settings", JSON.stringify({ view: "detailed" })));
  await page.goto("/champions/Swain");
  await expect(stats).toBeVisible();
  await expect(page.locator(".cp-fold-btn").first()).toBeHidden();
});

// Augment pages' "Not offered to" card listed every champion icon (up to ~70), the biggest part of the page's weight on
// a phone: it shows one row and fetches the rest only once "Show all" opens it.
test("augment page: the champion pool waits behind Show all", async ({ page }) => {
  await page.goto("/augments/goliath");
  const pool = page.locator("#pool");
  await pool.scrollIntoViewIfNeeded();
  await expect(pool.locator("img")).toHaveCount(8);
  await pool.getByRole("button").click();
  expect(await pool.locator("img").count()).toBeGreaterThan(8);
  await expect(pool.getByRole("button")).toHaveAttribute("aria-expanded", "true");
});

// The Tier List on a phone: the champion table fits the screen (win rate in view without scrolling sideways),
// sorts from its column headers, and a tap anywhere on a row opens the champion.
test("tier list table fits a phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone");
  await page.goto("/tier-list");
  const scroll = page.locator("#panel-champions .table-scroll").first();
  await expect(scroll.locator("tbody tr").first()).toBeVisible();
  const [sw, cw] = await scroll.evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(sw).toBeLessThanOrEqual(cw);
  // Names show in full: a long one wraps instead of being cut, and the name column gets the room the numbers leave.
  const cut = await scroll.locator("td .nm").evaluateAll((names) => names.filter((n) => n.scrollWidth > n.clientWidth + 1).length);
  expect(cut).toBe(0);
  const nameCol = await scroll.locator("thead th.pin").evaluate((th) => th.getBoundingClientRect().width);
  expect(nameCol).toBeGreaterThan(130);
  // Every stat is one table now; the extra columns drop out on phones, DeepScore and the pick rate stay.
  await expect(scroll.locator("thead th", { hasText: "Pick rate" })).toBeInViewport();

  // No separate sort menu: the column headers sort, both ways.
  await expect(page.locator("#panel-champions .table-sort")).toHaveCount(0);
  await scroll.locator("thead th", { hasText: "Pick rate" }).click();
  await expect(page).toHaveURL(/sort=pick_rate\.(desc|asc)/);
  const desc = /sort=pick_rate\.desc/.test(page.url());
  const at = await scroll.locator("thead th").evaluateAll((ths) => ths.findIndex((th) => /Pick rate/.test(th.textContent ?? "")));
  const rates = await scroll.locator("tbody tr").evaluateAll(
    (rows, i) => rows.slice(0, 5).map((r) => parseFloat(r.querySelectorAll("td")[i]?.textContent ?? "0")),
    at,
  );
  expect(rates).toEqual([...rates].sort((a, b) => (desc ? b - a : a - b)));

  await scroll.locator("tbody tr").first().locator("td.rank-col").click();
  await expect(page).toHaveURL(/\/champions\//);
});

// Next.js 16 loads every link in view in the background; the home page's champion grid alone fetched 32
// pages (about 600 kB on a phone). List links only load when pointed at or touched.
test("pages don't load every listed champion in the background", async ({ page }) => {
  for (const path of ["/", "/champions"]) {
    const loaded: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("_rsc=") && new URL(r.url()).pathname.startsWith("/champions/")) loaded.push(r.url());
    });
    await page.goto(path);
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    expect(loaded.length, path).toBeLessThanOrEqual(2);
    page.removeAllListeners("request");
  }
});

// A Home page kept from yesterday showed yesterday's Chef Special while The Kitchen showed today's.
// When the current special differs from the one on the page, Home reloads its data (a non-prefetch RSC
// request for "/"; prefetches of the Home link don't count).
const homeRefresh = (r: { url(): string; headers(): Record<string, string> }) =>
  new URL(r.url()).pathname === "/" && !!r.headers()["rsc"] && !r.headers()["next-router-prefetch"];

test("Home refreshes a Chef Special kept from an earlier day", async ({ page }) => {
  await page.route("**/data/chef-special.json*", (r) => r.fulfill({ json: { id: "a-newer-special" } }));
  const refreshed = page.waitForRequest(homeRefresh, { timeout: 15_000 });
  await page.goto("/");
  await expect(page.locator(".chef-special")).toBeVisible();
  await refreshed;
});

test("Home keeps a current Chef Special as it is", async ({ page }) => {
  const refreshes: string[] = [];
  page.on("request", (r) => homeRefresh(r) && refreshes.push(r.url()));
  const checked = page.waitForResponse((r) => new URL(r.url()).pathname === "/data/chef-special.json");
  await page.goto("/");
  await checked;
  await page.waitForTimeout(1000);
  expect(refreshes).toEqual([]);
});

// 2026-12-05: a plain /tier-list link reopened the last tab used (then Fun builds, now on champion pages), and clicking it
// on that tab changed the address but kept the tab selected. A plain link always opens Champions; the open tab follows
// the address.
test("a plain Tier List link opens Champions, and the open tab follows the address", async ({ page }) => {
  await page.goto("/tier-list");
  const itemsTab = page.locator("#tab-items");
  await itemsTab.click();
  await expect(page).toHaveURL(/tab=items/);
  await expect(itemsTab).toHaveAttribute("aria-selected", "true");
  // Already on Items: the plain link changes the address and the tab with it.
  await page.locator('a[href="/tier-list"]:visible').first().click();
  await expect(page).toHaveURL(/\/tier-list$/);
  await expect(page.locator("#tab-champions")).toHaveAttribute("aria-selected", "true");
  // From another page: the plain link lands on Champions, not the tab used last.
  await page.locator("#tab-items").click();
  await expect(page).toHaveURL(/tab=items/);
  await page.goto("/champions/Ahri");
  await page.locator('a[href="/tier-list"]:visible').first().click();
  await expect(page).toHaveURL(/\/tier-list(\?(?!.*tab=)[^#]*)?$/);
  await expect(page.locator("#tab-champions")).toHaveAttribute("aria-selected", "true");
});

// 2026-12-05: the Simulator's 2v2 and Teamfight tabs folded into one Fight tab with 1v1, 2v2, 3v3 and 5v5 presets.
// Old links still land on the right fight, and Random (the top bar's since 2026-12-07) fills both teams and fights.
test("old 2v2 and Teamfight links open the Fight tab at that size", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  for (const [tab, size] of [["2v2", "2"], ["teamfight", "5"]]) {
    await page.goto(`/simulator?tab=${tab}`);
    await expect(page.locator("#tab-replays")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".sim-sizes [aria-checked=true]")).toHaveText(`${size}v${size}`);
    await expect(page).toHaveURL(new RegExp(`size=${size}`));
    await expect(page.locator(`iframe[src*="team.html?size=${size}"]`)).toHaveCount(1);
  }
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#randomBoth")).toBeEnabled({ timeout: 60_000 });
  // Champion slots are type-to-pick boxes since 2026-12-23; each holds its champion's id.
  const lineup = () => frame.locator("#allies .champ-pick input, #foes .champ-pick input").evaluateAll((s) => s.map((x) => (x as HTMLInputElement).dataset.id).join(","));
  const before = await lineup();
  // On the site the team page's own Random gives way to the top bar's.
  await expect(frame.locator("#randomBoth")).toBeHidden();
  await page.locator(".sim-bar").getByRole("button", { name: "Random" }).click();
  await expect.poll(lineup).not.toBe(before);
  await expect(frame.locator("#allies .slot")).toHaveCount(5);
  await expect(frame.locator("#foes .slot")).toHaveCount(5);
  // Fight to the ace (engine model key team5_to_ace) sits in the team page's gear menu.
  await expect(frame.locator("#randomBoth")).toBeEnabled({ timeout: 60_000 });
  await frame.locator("#setMenu > summary").click();
  await expect(frame.locator("#aceSel")).toBeVisible();
  await expect(frame.locator("#aceSel")).toHaveValue("0");
});

// 2026-12-07 (Nico: "less buttons ... instant random button toward top"): Random at the top runs a random 1v1 at once,
// and the replay's rarely changed options (Patch, Realistic or Perfect play) sit in its gear menu.
test("the Simulator's top Random fights a random champion, and Patch and Fight live in the gear menu", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("deeparam-sim-fewer-animations", "1"));
  await page.goto("/simulator");
  await expect(page.locator(".sim-sizes [aria-checked=true]")).toHaveText("1v1");
  const frame = page.frameLocator('iframe[src*="index.html"]');
  await expect(frame.locator("#champ option").first()).toBeAttached({ timeout: 60_000 });
  const title = () => frame.locator("#title").textContent();
  const first = await title();
  // A random pick can land on the same champion: a few tries.
  await expect(async () => {
    await page.locator(".sim-bar").getByRole("button", { name: "Random" }).click();
    expect(await title()).not.toBe(first);
  }).toPass({ timeout: 20_000 });
  await expect(frame.locator("#patchSel")).toBeHidden();
  await frame.locator("#setMenu > summary").click();
  await expect(frame.locator("#setMenu > summary")).toHaveAttribute("aria-label", "Settings");
  await expect(frame.locator("#patchSel")).toBeVisible();
  await expect(frame.getByRole("button", { name: "Pause" }).or(frame.getByRole("button", { name: "Play" }))).toBeVisible();
});

// 2026-12-23 sweep: on phones the 1v1 replay's "Change the simulation" card was as wide as its widest select, so its
// selects and fieldsets ran past the card's right edge (15-34 px at 373 px). Everything stays inside the card.
test("1v1 replay on phones: the simulation settings stay inside their card", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/simulator");
  const frame = page.frameLocator('iframe[src*="index.html"], iframe[src*="full.html"]');
  await expect(frame.locator("#sim select").first()).toBeAttached({ timeout: 60_000 });
  const over = await frame.locator("#sim").evaluate((sim) => {
    const edge = sim.getBoundingClientRect().right - parseFloat(getComputedStyle(sim).paddingRight);
    return Math.max(0, ...Array.from(sim.querySelectorAll("*")).map((e) => (e.getBoundingClientRect().width > 0 ? e.getBoundingClientRect().right - edge : 0)));
  });
  expect(over).toBeLessThanOrEqual(1);
});

// 2026-12-23 sweep: Your team's and Enemy team's tables under a team fight's result line up column by column (each
// table used to size its own columns, so at 2v2 the two tables' columns sat apart).
test("Simulator 2v2: both teams' tables have the same column widths", async ({ page }) => {
  await page.goto("/simulator?size=2");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#foeTable tr").nth(2)).toBeAttached({ timeout: 60_000 });
  const widths = (id: string) => frame.locator(`#${id} tr:first-child th`).evaluateAll((ths) => ths.map((th) => Math.round(th.getBoundingClientRect().width)));
  const same = async () => JSON.stringify(await widths("allyTable")) === JSON.stringify(await widths("foeTable"));
  await expect.poll(same).toBe(true);
  expect((await widths("allyTable")).length).toBeGreaterThan(4);
});

// Picking on a calculator redraws the row, which dropped a keyboard user's focus to the top of the page.
test("a calculator keeps keyboard focus after a pick and a removal", async ({ page }) => {
  await page.goto("/embed/fun/ryze-calculator/index.html");
  const pick = page.locator("#item-picker .pick:not(:disabled):not(.on)").first();
  await pick.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#item-picker .pick:focus")).toHaveCount(1);
  await page.locator("#item-slots .slot.filled").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#item-slots .slot.filled:focus, #item-picker .pick:focus")).toHaveCount(1);
});

// Tab rows (role="tab") only took Tab and a click: they follow the WAI-ARIA tabs pattern now, one Tab stop with Left,
// Right, Home and End inside. The Tier List's row moves the focus and Enter opens (its panels load work); a champion's
// build tabs open as the focus moves.
test("tab rows move with the arrow keys, Home and End", async ({ page }) => {
  await page.goto("/tier-list");
  const row = page.locator(".subtab-list").first();
  const tabs = row.getByRole("tab");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await expect(row.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(row.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("End");
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();
  // The page itself didn't scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.goto("/champions/Zeri");
  const builds = page.locator(".cp-style-tablist");
  const on = builds.locator('[role="tab"][aria-selected="true"]');
  const first = await on.getAttribute("id");
  await on.focus();
  await page.keyboard.press("ArrowRight");
  await expect(on).not.toHaveAttribute("id", first!);
  await expect(on).toBeFocused();
  await expect(page).toHaveURL(/build=/);
});

// A calculator's icon grid took one Tab press per icon (about 90 on Infinite Ryze): each grid is one Tab stop now, and
// the arrow keys, Home and End move inside it.
test("a calculator's item grid is one Tab stop with arrow keys inside", async ({ page }) => {
  await page.goto("/embed/fun/ryze-calculator/index.html");
  const picks = page.locator("#item-picker .pick");
  await expect(picks.nth(5)).toBeAttached();
  await expect(page.locator('#item-picker .pick[tabindex="0"]')).toHaveCount(1);
  const usable = page.locator("#item-picker .pick:not(:disabled)");
  await usable.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(usable.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(usable.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(usable.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const below = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const first = document.querySelector<HTMLElement>("#item-picker .pick:not(:disabled)")!;
    return a.classList.contains("pick") && a.offsetTop > first.offsetTop;
  });
  expect(below).toBe(true);
  await expect(page.locator('#item-picker .pick[tabindex="0"]')).toHaveCount(1);
  // Tab leaves the grid in one press: the search box and list of augments come next.
  await page.keyboard.press("Tab");
  const after = await page.evaluate(() => document.activeElement?.closest("#item-picker") === null);
  expect(after).toBe(true);
  // Enter still picks, and the stop stays where it was after the grid redraws.
  const filled = await page.locator("#item-slots .slot.filled").count();
  await page.locator("#item-picker .pick:not(:disabled):not(.on)").nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#item-slots .slot.filled")).toHaveCount(filled + 1);
  await expect(page.locator('#item-picker .pick[tabindex="0"]')).toHaveCount(1);
});

// 2026-12-23 sweep: the replay legend's R swatch was empty on the site, because the frame look (Embed.tsx) sets --r as
// its corner radius, which replaced the page's own --r colour. Every Q/W/E/R swatch has a colour.
test("the 1v1 replay legend colours every ability swatch, R included", async ({ page }) => {
  await page.goto("/simulator");
  const frame = page.frameLocator('iframe[src*="index.html"], iframe[src*="full.html"]');
  await expect(frame.locator("#champ option").first()).toBeAttached({ timeout: 60_000 });
  await expect(frame.locator("#deeparam-look")).toBeAttached();
  const swatches = await frame.locator(".legend.solo-only i").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(swatches.length).toBeGreaterThanOrEqual(4);
  for (const c of swatches) expect(c).not.toBe("rgba(0, 0, 0, 0)");
});

// 2026-12-05 (Nico: "compact icon grid + search"): /champions has a search box and a class filter, and on phones the
// tiles are icons with the tier on the corner instead of 173 full-width rows. Every champion link stays in the page.
test("champions A to Z: search and class filter, icon grid on phones", async ({ page }) => {
  await page.goto("/champions");
  const tiles = page.locator(".champ-index li");
  const all = await tiles.count();
  expect(all).toBeGreaterThan(150);
  await page.getByRole("searchbox").fill("ahr");
  await expect(page.locator(".champ-index li:visible")).toHaveCount(1);
  await expect(page.locator('.champ-index li:visible a[href="/champions/Ahri"]')).toBeVisible();
  await page.getByRole("searchbox").fill("");
  await page.locator(".champ-index-roles button", { hasText: "Marksman" }).click();
  await expect(page).toHaveURL(/role=Marksman/);
  const shown = await page.locator(".champ-index li:visible").count();
  expect(shown).toBeGreaterThan(10);
  expect(shown).toBeLessThan(all / 2);
  await expect(tiles).toHaveCount(all);
  if (test.info().project.name === "phone") {
    const box = await page.locator(".champ-index li:visible a").first().boundingBox();
    expect(box?.width ?? 999).toBeLessThan(80);
  }
});

// A real tap on an element that has finished moving: centred clear of the phone's bottom tab bar, fonts and on-screen
// images loaded, and its box unchanged for a few frames. On the CI runner a tap landed while the page was still
// shifting and Chromium turned it into a scroll, with no click. Returns the touch events the element saw, for the
// failure message.
async function settledTap(el: import("@playwright/test").Locator) {
  await el.evaluate(async (node) => {
    node.scrollIntoView({ block: "center", behavior: "instant" });
    await document.fonts.ready;
    const shown = [...document.images].filter((i) => !i.complete && i.getBoundingClientRect().top < innerHeight);
    await Promise.race([Promise.all(shown.map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }))), new Promise((r) => setTimeout(r, 5000))]);
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    let last = "", same = 0;
    for (let i = 0; i < 120 && same < 5; i++) {
      await frame();
      const r = node.getBoundingClientRect();
      const now = `${r.top},${r.left},${r.width},${scrollY}`;
      same = now === last ? same + 1 : 0;
      last = now;
    }
    const w = window as unknown as { __taps: string[] };
    w.__taps = [];
    for (const t of ["pointerdown", "pointerup", "pointercancel", "click"]) node.addEventListener(t, () => w.__taps.push(t), true);
  });
  await el.tap();
  return el.page().evaluate(() => (window as unknown as { __taps: string[] }).__taps.join(" "));
}

// 2026-12-05 (Nico: "icon links, text on tap"): Home's three text cards are a row of icon links. On a touch screen the
// first tap shows the text and the second opens the page.
test("Home's icon links show their text first on a tap", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const sim = page.locator('.home-pillars a[href="/simulator"]');
  await expect(sim).toHaveAttribute("aria-label", /fight simulator/i);
  const events = await settledTap(sim);
  await expect(page.locator(".home-pillar-tip"), `touch events: ${events}`).toContainText("3D replay");
  await expect(page).toHaveURL(/\/$/);
  // A second tap within the double-tap window is a double tap, not a second click; a person's second tap comes later.
  await page.waitForTimeout(500);
  await settledTap(sim);
  await expect(page).toHaveURL(/\/simulator/);
});

// 2026-12-05: on a touch screen the first tap on a tier card champion opened its page (the page-transition click
// handler ran before the card's own). The first tap selects it; the second opens it.
test("Home tier card: the first tap selects a champion, the second opens it", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const icon = page.locator(".snap-grid a").nth(2);
  const href = await icon.getAttribute("href");
  const events = await settledTap(icon);
  await expect(icon, `touch events: ${events}`).toHaveClass(/\bon\b/);
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(500);
  await settledTap(icon);
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

// 2026-12-05 (Nico: build tabs): each tab reads its style, DeepScore ring and share of games. 2026-12-11 ("remove
// situational items"): no Situational items box (nor its "From other styles" fold) on any tab. 2026-12-06 ("Show single best option for each
// champ build style"): one build per tab and no Items 4 to 6 alternatives. 2026-12-11 ("toggle between recommended and
// popular for each build tab"): a tab whose DeepBuild isn't what players build has a DeepBuild | Popular toggle (DeepBuild
// first), and an old ?build=popular link opens the champion's own build's tab on Popular.
test("champion build tabs: one build per tab, no Situational items", async ({ page }) => {
  await page.goto("/champions/Gnar");
  const tabs = page.locator(".cp-style-tablist [role=tab]");
  expect(await tabs.count()).toBeGreaterThan(1);
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await expect(tabs.first().locator(".deepscore")).toBeVisible();
  const panel = page.locator("[role=tabpanel]:visible");
  await expect(page.locator(".cp-slot-pick")).toHaveCount(0);
  await expect(panel.locator(".cp-buy-order:visible")).toHaveCount(1);
  await expect(page.locator(".cp-best-sit, .cp-sit-other")).toHaveCount(0);

  await page.goto("/champions/Gnar?build=popular");
  await expect(page.locator(".cp-style-tablist [role=tab][aria-selected=true]")).toHaveCount(1);
});

test("champion build tabs: DeepBuild | Popular toggle where the paths differ", async ({ page }) => {
  // the first of a few champions whose card core has a play-rate swap on today's data (Thresh's Abyssal Mask left the
  // card with the 2% swap floor, Nico's card 2026-12-11), so the test follows the data instead of one champion
  const toggle = page.locator("[role=tabpanel]:visible > .cp-path-toggle");
  let champ = "";
  for (const c of ["Jinx", "Caitlyn", "Jhin", "Sivir", "Tristana"]) {
    await page.goto(`/champions/${c}`);
    await expect(page.locator("[role=tabpanel]:visible").first()).toBeVisible();
    // every player tab has the switch now; this one needs a Popular path of its own (two paths, not the same one)
    if ((await toggle.count()) === 1 && (await page.locator("[role=tabpanel]:visible > .cp-path").count()) === 2) { champ = c; break; }
  }
  expect(champ, "a champion with a DeepBuild | Popular toggle").not.toBe("");
  await expect(toggle).toHaveCount(1);
  const deep = toggle.getByRole("button", { name: "DeepBuild" });
  const popular = toggle.getByRole("button", { name: "Popular" });
  await expect(deep).toHaveAttribute("aria-pressed", "true");
  const path = () => page.locator("[role=tabpanel]:visible .cp-buy-order:visible img").evaluateAll((els) => els.map((e) => e.getAttribute("src")).join());
  const deepPath = await path();
  await popular.click();
  await expect(popular).toHaveAttribute("aria-pressed", "true");
  await expect.poll(path).not.toEqual(deepPath);
  await expect(page).toHaveURL(/build=popular/);
  await page.goto(`/champions/${champ}?build=popular`);
  await expect(page.locator("[role=tabpanel]:visible > .cp-path-toggle").getByRole("button", { name: "Popular" })).toHaveAttribute("aria-pressed", "true");
});

// 2026-12-24 (Nico, iPhone: "can't toggle best and most picked builds on site champ pages"): the switch only showed
// where the two paths differed (#1216), so most tabs (Zeri's crit, Lux, Garen...) had none. Every player tab has it now;
// where most players build the DeepBuild's own path, Popular shows that path and says so. Tapped, on the phone size.
test("champion build tabs: every player tab can switch DeepBuild | Popular", async ({ page }) => {
  const tap = (l: import("@playwright/test").Locator) => (test.info().project.name === "phone" ? l.tap() : l.click());
  await page.goto("/champions/Zeri");
  const tabs = page.locator(".cp-style-tablist .cp-tab:not(.projected) [role=tab]");
  const keys = (await tabs.evaluateAll((els) => els.map((e) => e.id.replace("build-tab-", "")))).slice(0, 3);
  expect(keys.length).toBeGreaterThan(0);
  let same = false;
  for (const key of keys) {
    const tab = page.locator(`#build-tab-${key}`);
    if (!(await tab.isVisible())) await tap(page.locator(".cp-style-tablist .cp-tab-more-btn"));
    await tap(tab);
    const panel = page.locator(`#build-panel-${key}`);
    await expect(panel).toBeVisible();
    const toggle = panel.locator(":scope > .cp-path-toggle");
    await expect(toggle, key).toHaveCount(1);
    const deep = toggle.getByRole("button", { name: "DeepBuild" });
    const popular = toggle.getByRole("button", { name: "Popular" });
    await tap(popular);
    await expect(popular).toHaveAttribute("aria-pressed", "true");
    await expect(panel.locator(".cp-buy-order:visible").first()).toBeVisible();
    if (await panel.locator(".cp-path-same").count()) {
      same = true;
      await expect(panel.locator(".cp-path-same")).toHaveText("Most players build this same path.");
    }
    await tap(deep);
    await expect(deep).toHaveAttribute("aria-pressed", "true");
    await expect(panel.locator(".cp-path-same")).toHaveCount(0);
  }
  expect(same, "a tab whose players build the DeepBuild's own path").toBe(true);
});

// 2026-12-24 (Nico: "changing champ build on page should change rest of page. For example AP Zeri still shows regular
// items when scrolling down"): Starter items, Full builds, All items' legendaries, Items with your augments and Skill
// order follow the open build tab; a list with nothing for that build says so plainly instead of showing the default
// build's rows, and champion-wide sections say they don't split by build.
test("champion build tabs: the sections below follow the open build", async ({ page }) => {
  await page.goto("/champions/Zeri");
  const full = page.locator("#core");
  await expect(full.locator('div[data-follow="default"]')).toBeVisible();
  // a player tab with no full builds of its own today (Zeri's AP, by the data; whichever it is)
  const keys = await page.locator(".cp-style-tablist .cp-tab:not(.projected) [role=tab]").evaluateAll((els) => els.map((e) => e.id.replace("build-tab-", "")));
  let key = "";
  for (const k of keys.slice(1)) if (await full.locator(`div[data-follow="${k}"] [data-no-build-data]`).count()) { key = k; break; }
  expect(key, "a build tab without full builds of its own").not.toBe("");
  const defaultRows = await full.locator(".cp-items:visible").count();
  expect(defaultRows).toBeGreaterThan(0);
  await page.goto(`/champions/Zeri?build=${key}`);
  await expect(page.locator(`#build-tab-${key}`)).toHaveAttribute("aria-selected", "true");
  // Full builds: the plain message, none of the default build's rows, and the count says 0
  await expect(full.locator('div[data-follow="default"]').first()).toBeHidden();
  await expect(full.locator(`div[data-follow="${key}"] [data-no-build-data]`)).toBeVisible();
  await expect(full.locator(`div[data-follow="${key}"] [data-no-build-data]`)).toHaveText("Not enough games with this build for this list yet.");
  await expect(full.locator(".cp-items:visible")).toHaveCount(0);
  await expect(full.locator(".cp-count .cp-follow:visible")).toHaveText("0");
  // Starter items: the build's own start, starred, or the message
  const starters = page.locator(".cp-panel").filter({ has: page.getByRole("heading", { name: "Starter items" }) });
  await expect(starters.locator('div[data-follow="default"]').first()).toBeHidden();
  await expect(starters.locator(`div[data-follow="${key}"]`).first()).toBeVisible();
  // Special augment choices are champion-wide and say so in words
  const special = page.locator("#headliners");
  if (await special.count()) await expect(special.locator("[data-same-build]")).toBeVisible();
  // back on the default tab the default lists return
  await page.locator(".cp-style-tablist [role=tab]").first().click();
  await expect(full.locator('div[data-follow="default"]')).toBeVisible();
  await expect(full.locator(".cp-items:visible")).toHaveCount(defaultRows);
  if (await special.count()) await expect(special.locator("[data-same-build]")).toHaveCount(0);
});

// All items: while another build tab is open, the Legendary tier keeps that build's style's items.
test("champion All items: legendaries follow the open build", async ({ page }) => {
  await page.goto("/champions/Zeri#all-items");
  const panel = page.locator("#all-items");
  await panel.scrollIntoViewIfNeeded();
  const legendary = panel.locator('.cp-itier[aria-label="Legendary"] .cp-tile');
  await expect(legendary.first()).toBeVisible();
  const before = await legendary.locator("img").evaluateAll((els) => els.map((e) => e.getAttribute("src")).join());
  const keys = await page.locator(".cp-style-tablist .cp-tab:not(.projected) [role=tab]").evaluateAll((els) => els.map((e) => e.id.replace("build-tab-", "")));
  expect(keys.length).toBeGreaterThan(1);
  const tab = page.locator(`#build-tab-${keys[keys.length - 1]}`);
  if (!(await tab.isVisible())) await page.locator(".cp-style-tablist .cp-tab-more-btn").click();
  await tab.click();
  await panel.scrollIntoViewIfNeeded();
  await expect.poll(() => legendary.locator("img").evaluateAll((els) => els.map((e) => e.getAttribute("src")).join())).not.toEqual(before);
});

// 2026-12-14 (Nico: his archived games stay off the public site): All items shows every item by tier with no By buying
// slot lists (1 to 6, #1216), whose per-slot buy shares came from the owner's archived lobbies (item_slots.json).
test("champion All items: no buying-slot lists from the owner's archive", async ({ page }) => {
  await page.goto("/champions/Zeri#all-items");
  const panel = page.locator("#all-items");
  await panel.scrollIntoViewIfNeeded();
  await expect(panel.locator(".cp-tile").first()).toBeVisible();
  await expect(page.locator(".cp-slot-seg")).toHaveCount(0);
  await expect(page.locator(".cp-slot-open")).toHaveCount(0);
});

// 2026-12-11 (Nico: "toggle for assuming no augments impacting build and toggle that assumes any, indicating affected
// items with icon and hover of augment(s)"): No augments is the default; Any augments brings the augment-driven players
// back and marks the items augments lead to with those augments' icons.
test("champion All items: No augments | Any augments", async ({ page }) => {
  await page.goto("/champions/Zeri#all-items");
  const panel = page.locator("#all-items");
  await panel.scrollIntoViewIfNeeded();
  const view = panel.locator(".cp-items-view");
  const none = view.getByRole("button", { name: "No augments" });
  const any = view.getByRole("button", { name: "Any augments" });
  await expect(none).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator(".cp-tile").first()).toBeVisible();
  const drivers = () => panel.locator(".cp-tile-note[aria-label*='Leads players to this item']").count();
  expect(await drivers()).toBe(0);
  await any.click();
  await expect(any).toHaveAttribute("aria-pressed", "true");
  await expect.poll(drivers).toBeGreaterThan(0);
  // back to No augments and again: the switch holds its view
  await none.click();
  await expect(none).toHaveAttribute("aria-pressed", "true");
  await expect.poll(drivers).toBe(0);
  await any.click();
  await expect.poll(drivers).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Nico 2026-12-05: AP Zeri's Full build broke "Shadowfla|me" in the middle of the word: names wrap only between words.
// Every tab, the projected ones too (all in the bar, Nico 2026-12-06), shows one path.
test("champion build tabs: one path per tab, names wrap between words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/champions/Zeri");
  await page.locator(".cp-style-tablist .cp-tab-more-btn").click();
  const tabs = page.locator(".cp-style-tablist [role=tab]");
  for (let i = 0; i < (await tabs.count()); i++) {
    await tabs.nth(i).click();
    const side = page.locator("[role=tabpanel]:visible");
    await expect(side.locator(".cp-buy-order:visible")).toHaveCount(1);
    // a word is one box that never splits: one line tall
    const tall = await side.locator(".cp-buy-order .name-words .w").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 1 || e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).lineHeight) * 1.5 + 1).length);
    expect(tall).toBe(0);
  }
});

// Nico 2026-12-06: fun builds and More playstyles moved into the build tabs. A playstyle no tab covers is a projected tab
// with the simulator's items, augments and anvils; every tab shows in the bar ("Maybe remove show more"), each with a
// DeepScore ring (projected ones extrapolated from the simulator), highest first, and the card opens on Recommended. The
// Tier List has no Fun builds tab.
test("champion build tabs: every tab in the bar, highest DeepScore first, projected ones scored, not a Tier List tab", async ({ page }) => {
  await page.goto("/champions/Zeri");
  await expect(page.locator("#more-playstyles")).toHaveCount(0);
  await expect(page.locator(".cp-style-tablist .cp-tab-more")).toHaveCount(0);
  // Projected tabs and ones under 1% of play wait behind "+N" (Nico 2026-12-11: "Projected + under 1%").
  const tab = page.locator(".cp-style-tablist .cp-tab.projected").first();
  await expect(tab).toBeHidden();
  await page.locator(".cp-style-tablist .cp-tab-more-btn").click();
  await expect(tab).toBeVisible();
  await expect(tab.locator(".deepscore")).toBeVisible();
  const scores = await page.locator(".cp-style-tablist [role=tab]").evaluateAll((els) =>
    els.map((e) => Number((e.querySelector(".deepscore")?.getAttribute("aria-label") ?? "").match(/\d+/)?.[0] ?? -1)),
  );
  expect([...scores].sort((x, y) => y - x)).toEqual(scores);
  await expect(page.locator(".cp-style-tablist .cp-tab.on .mark-recommended")).toHaveCount(1);
  await tab.getByRole("tab").click();
  const panel = page.locator("[role=tabpanel]:visible");
  await expect(panel.locator(".cp-fun .cp-buy-order > li")).toHaveCount(6);
  await expect(panel.locator(".cp-fun-augs .tip-btn")).not.toHaveCount(0);
  await expect(panel.locator(".cp-fun-nums")).toBeVisible();
  // A link to a projected tab opens it.
  const key = (await tab.locator("[role=tab]").getAttribute("id"))!.replace("build-tab-", "");
  await page.goto(`/champions/Zeri?build=${key}`);
  await expect(page.locator(".cp-style-tablist .cp-tab.on.projected")).toBeVisible();
  await page.goto("/tier-list");
  await expect(page.locator("#tab-champions")).toBeVisible();
  await expect(page.locator("#tab-fun-builds")).toHaveCount(0);
});

// Nico 2026-12-11 ("build tab play total over 100%"): each tab's play % is its share of the champion's buys, every
// buy counted once, the rest under "Other"; the gem mark is gone (a pick-rate colour says few games instead).
test("champion build tabs: play shares add up to 100% at most", async ({ page }) => {
  await page.goto("/champions/Garen");
  await expect(page.locator(".cp-style-tablist .mark-niche")).toHaveCount(0);
  const more = page.locator(".cp-style-tablist .cp-tab-more-btn");
  if (await more.count()) await more.click();
  const pct = await page.locator(".cp-style-tablist .cp-tab-share, .cp-style-tablist .cp-tab-other").evaluateAll((els) =>
    els.map((e) => Number((e.textContent ?? "").replace(",", ".").match(/[\d.]+(?=\s*%)/)?.[0] ?? 0)),
  );
  expect(pct.length).toBeGreaterThan(1);
  expect(pct.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(101);
});

// 2026-12-11 (Nico: "something for each augment to display as context ... e.g. Blunt Force average gain on that champ
// next to name"): chips beside augment names, numbers on hover, focus or tap; estimates marked with ≈. No win rates.
test("champion augments: context chips beside the names", async ({ page }) => {
  await page.goto("/champions/Zeri");
  const chips = page.locator(".cp-aug-compact .cp-aug-chip");
  await expect(chips.first()).toBeAttached();
  const tips = await chips.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(tips.length).toBeGreaterThan(3);
  expect(tips.some((t) => /at level 18/.test(t))).toBe(true);
  for (const t of tips) expect(t).not.toMatch(/win rate/i);
  for (const t of tips.filter((x) => x.startsWith("≈"))) expect(t).toMatch(/Estimated/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// The patch list only closed on a click: Escape did nothing, and on a champion page "All time" left it over the page.
test("the patch list closes on Escape and after a preset", async ({ page }) => {
  await page.goto("/champions/Ashe");
  const list = page.locator(".cp-tf-pick details");
  await list.locator("> summary").click();
  await page.keyboard.press("Escape");
  await expect(list).not.toHaveAttribute("open");
  await list.locator("> summary").click();
  await list.getByRole("button", { name: "All time" }).click();
  await expect(list).not.toHaveAttribute("open");
  await page.goto("/tier-list");
  const tiers = page.locator("details.patch-pick").first();
  await tiers.locator("> summary").click();
  await page.keyboard.press("Escape");
  await expect(tiers).not.toHaveAttribute("open");
});

// Picking All time on a champion page swapped a chosen build (?build=ap) for the one card of every build without a
// word: a line says so now, and the live patch reopens the chosen build.
test("All time says it isn't split by build when a build was picked", async ({ page }) => {
  await page.goto("/champions/Zeri");
  const other = page.locator('.cp-style-tablist [role="tab"][aria-selected="false"]:visible').first();
  await other.click();
  await expect(page).toHaveURL(/build=/);
  const key = new URL(page.url()).searchParams.get("build");
  const list = page.locator(".cp-tf-pick details");
  await list.locator("> summary").click();
  await list.getByRole("button", { name: "All time" }).click();
  await expect(page.locator(".cp-tf-build-note")).toHaveText("All time isn't split by build, so this card shows every build together.");
  await list.locator("> summary").click();
  await list.getByRole("button", { name: /Default/ }).click();
  await expect(page.locator(".cp-tf-build-note")).toHaveCount(0);
  await expect(page.locator(`.cp-style-tablist [role="tab"][aria-selected="true"]`)).toHaveAttribute("id", `build-tab-${key}`);
  expect(new URL(page.url()).searchParams.get("build")).toBe(key);
  // Without a picked build the card needs no such line.
  await page.goto("/champions/Zeri?tf=all");
  await expect(page.locator(".cp-game .cp-best-augs .cp-named").first()).toBeVisible();
  await expect(page.locator(".cp-tf-build-note")).toHaveCount(0);
});

// Nico 2026-12-11 ("remove situational items, maybe incorporate augment icon hover on all items section for ones to
// note"): an All items tile whose item an augment calls for carries that augment's icon in its corner, and one an enemy
// lineup calls for a glyph; each names its reason on hover, focus or tap. And the summoner spell pair sits in the header card's
// glance after the six items ("summoner spells visible at top where card is"; Duo pass), not in each tab.
test("champion page: augment and situation notes on All items, spells in the header", async ({ page }) => {
  await page.goto("/champions/Garen");
  // The spell pair sits in the header's glance, after the six items (iPhone Duo pass: "make the top card intuitive"),
  // once: not again in each tab's build row.
  await expect(page.locator(".cp-glance .cp-glance-spells img")).toHaveCount(2);
  await expect(page.locator(".cp-glance .cp-glance-spells img").first()).toHaveAttribute("alt", /\w/);
  await expect(page.locator(".cp-glance > .cp-glance-part").first()).toHaveClass(/cp-glance-items/);
  await expect(page.locator("[role=tabpanel] .cp-spell-box")).toHaveCount(0);
  // an old #situational link (a fresh page load, not a jump within this one) opens the All items fold
  await page.goto("about:blank");
  await page.goto("/champions/Garen#situational");
  await page.locator("#all-items").scrollIntoViewIfNeeded();
  await expect(page.locator("#all-items")).toBeVisible();
  const aug = page.locator(".cp-tile .cp-tile-note:not(.cp-tile-note-sit)").first();
  await expect(aug).toBeVisible({ timeout: 15_000 });
  await expect(aug.locator("img")).toHaveAttribute("src", /\/icons\/augments\/\d+\.webp$/);
  await expect(aug).toHaveAttribute("aria-label", /\w+ · \w/);
  await aug.click();
  await expect(aug).toBeFocused();
  const sit = page.locator(".cp-tile .cp-tile-note-sit").first();
  await expect(sit).toHaveAttribute("aria-label", /^Vs /);
});

// Nico 2026-12-06: DeepScore is the default order, popularity and win rate a click away. Team shapes used to open in
// raw win-rate order.
test("team shapes open on DeepScore and can switch to most played or win rate", async ({ page }) => {
  await page.goto("/tier-list?cview=teams");
  await page.locator(".ft-lists button").last().click();
  const order = page.locator(".ts-order button");
  await expect(order).toHaveCount(3);
  await expect(order.first()).toHaveAttribute("aria-pressed", "true");
  const scores = await page.locator(".ts-row .deepscore").evaluateAll((els) => els.map((e) => Number(e.getAttribute("aria-label")?.match(/\d+/)?.[0])));
  expect(scores.length).toBeGreaterThan(1);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  await order.nth(1).click();
  await expect(order.nth(1)).toHaveAttribute("aria-pressed", "true");
  const games = await page.locator(".ts-row .ts-n").allInnerTexts();
  const n = games.map((g) => Number(g.replace(/\D/g, "")));
  expect([...n].sort((a, b) => b - a)).toEqual(n);
});

// Nico 2026-12-23: Full teams cut long names ("Tahm K…" on phones, "Tahm Ken…", "Twisted Fa…" at 1280px); they now
// wrap to two lines and every name shows whole, on phones and desktops alike.
test("Full teams: every champion name fits its tile", async ({ page }) => {
  await page.goto("/tier-list?cview=teams");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  if (test.info().project.name === "desktop") await page.setViewportSize({ width: 1280, height: 900 });
  const names = Object.values(JSON.parse(readFileSync("src/data/champion-names.json", "utf8")) as Record<string, string>);
  const cut = await page.locator(".ft-champ small").first().evaluate((s, names) => {
    const out: string[] = [];
    const was = s.textContent;
    for (const n of names) {
      s.textContent = n;
      if (s.scrollWidth > s.clientWidth + 1 || s.scrollHeight > s.clientHeight + 1) out.push(n);
    }
    s.textContent = was;
    return out;
  }, names);
  expect(cut).toEqual([]);
});

// Nico 2026-12-23: on desktops "Teams like this won 54.4%" wrapped onto two lines beside the games count. At 1280 and
// 1440 it now sits on one line with the count.
test("Team shapes: the won line fits on one line on desktops", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/tier-list?cview=teams");
    await page.locator(".ft-lists button", { hasText: "Team shapes" }).click();
    await expect(page.locator(".ts-row").first()).toBeVisible();
    const lines = await page.locator(".ts-won").evaluateAll((els) =>
      els.map((e) => {
        const [won, n] = [...e.querySelectorAll("small")].map((s) => s.getBoundingClientRect());
        // One line each, side by side.
        return won.height <= n.height + 1 && Math.abs(won.top - n.top) < 2;
      }),
    );
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every(Boolean), String(width)).toBe(true);
  }
});

// Nico 2026-12-23: each projected full team opens in the Simulator's 5v5 as Your team (?allies=, an icon link).
test("Full teams: Simulate this team opens the team as Your team in the 5v5", async ({ page }) => {
  await page.goto("/tier-list?cview=teams");
  const row = page.locator(".ft-row").first();
  const sim = row.getByRole("link", { name: "Simulate this team" });
  await expect(sim).toBeVisible();
  const champs = await row.locator(".ft-champ").evaluateAll((els) => els.map((e) => e.getAttribute("href")!.split("/").pop()!));
  expect(champs).toHaveLength(5);
  await expect(sim).toHaveAttribute("href", `/simulator?size=5&allies=${champs.join(",")}`);
  test.skip(test.info().project.name !== "desktop");
  await sim.click();
  await expect(page.locator(".sim-sizes [aria-checked=true]")).toHaveText("5v5");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#runTeam")).toBeEnabled({ timeout: 60_000 });
  const allies = await frame.locator("#allies .slot .pick input").evaluateAll((s) => s.map((x) => (x as HTMLInputElement).dataset.id!.toLowerCase()));
  expect(allies).toEqual(champs.map((c) => c.toLowerCase()));
});

// 2026-12-23 sweep: a Simulator link naming a champion twice (?allies=Jinx,Jinx,Lux) put Jinx twice on Your team.
// Each champion fights once: the repeat is dropped and the team is filled as usual.
test("Simulator ?allies= with a champion named twice keeps one of it", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  await page.goto("/simulator?size=5&allies=Jinx,jinx,Lux");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#runTeam")).toBeEnabled({ timeout: 60_000 });
  const ids = await frame.locator("#allies .champ-pick input, #foes .champ-pick input").evaluateAll((s) => s.map((x) => (x as HTMLInputElement).dataset.id!.toLowerCase()));
  expect(ids).toHaveLength(10);
  expect(ids.slice(0, 2)).toEqual(["jinx", "lux"]);
  expect(new Set(ids).size).toBe(10);
});

// Nico 2026-12-23: each team shape has the same Simulate button, loading the most popular five champions that fit it.
test("Team shapes: Simulate loads a popular team of that shape as Your team in the 5v5", async ({ page }) => {
  await page.goto("/tier-list?cview=teams");
  await page.locator(".ft-lists button", { hasText: "Team shapes" }).click();
  const rows = page.locator(".ts-row");
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  await expect(rows.locator(".ft-sim")).toHaveCount(n);
  const sim = rows.first().locator(".ft-sim");
  await expect(sim).toHaveAttribute("aria-label", /^Simulate a popular team like this: [^,]+(, [^,]+){4}$/);
  const href = (await sim.getAttribute("href"))!;
  expect(href).toMatch(/^\/simulator\?size=5&allies=\w+(,\w+){4}$/);
  const champs = href.split("allies=")[1].split(",");
  expect(new Set(champs).size).toBe(5);
  test.skip(test.info().project.name !== "desktop");
  await sim.click();
  await expect(page.locator(".sim-sizes [aria-checked=true]")).toHaveText("5v5");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#runTeam")).toBeEnabled({ timeout: 60_000 });
  const allies = await frame.locator("#allies .slot .pick input").evaluateAll((s) => s.map((x) => (x as HTMLInputElement).dataset.id!.toLowerCase()));
  expect(allies).toEqual(champs.map((c) => c.toLowerCase()));
});

// Nico 2026-12-23: the team page's champion slots were plain dropdowns of 170 names. Now each is a box to type in: a
// name or a nickname ("mf", "kaisa"), arrows or a tap to pick, Escape or leaving the box keeps the champion it had.
test("Simulator team page: type a name or nickname to pick a champion", async ({ page }) => {
  // Three 5v5 fights run on the way (about 50 s alone): two parallel workers pushed it past the default 60 s.
  test.setTimeout(120_000);
  await page.goto("/simulator?size=5");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#runTeam")).toBeEnabled({ timeout: 60_000 });
  const boxes = frame.locator("#allies .champ-pick input, #foes .champ-pick input");
  // Champions on the other slots (a champion can only be on the field once, so they aren't offered).
  const others = async () => (await boxes.evaluateAll((s) => s.map((x) => (x as HTMLInputElement).dataset.id!.toLowerCase()))).slice(1);
  const nicks = [
    ["mf", "missfortune", "Miss Fortune"],
    ["tk", "tahmkench", "Tahm Kench"],
    ["j4", "jarvaniv", "Jarvan IV"],
  ];
  const busy = await others();
  const [nick, id, name] = nicks.find(([, i]) => !busy.includes(i))!;
  const you = boxes.first();
  await expect(you).toHaveAttribute("role", "combobox");
  await you.click();
  await expect(frame.locator("#allies .champ-pick [role=listbox]").first()).toBeVisible();
  await you.fill(nick);
  await expect(frame.locator("#allies .champ-pick [role=option]").first()).toContainText(name);
  await you.press("Enter");
  await expect(boxes.first()).toHaveAttribute("data-id", new RegExp(`^${id}$`, "i"));
  await expect(boxes.first()).toHaveValue(name);
  // Kai'Sa typed without the apostrophe, picked with a tap on the match.
  if (!(await others()).includes("kaisa")) {
    const foe = frame.locator("#foes .champ-pick input").first();
    await foe.click();
    await foe.fill("kaisa");
    await frame.locator("#foes .champ-pick [role=option]", { hasText: "Kai'Sa" }).first().click();
    await expect(frame.locator("#foes .champ-pick input").first()).toHaveAttribute("data-id", /^kaisa$/i);
  }
  // Text matching nobody, then Escape, keeps the champion.
  const ally = boxes.nth(1);
  const had = (await ally.getAttribute("data-id"))!;
  // A champion already on the other team is named, not just "No champion matches".
  const enemy = await frame.locator("#foes .champ-pick input").last().inputValue();
  await ally.click();
  await ally.fill(enemy);
  await expect(frame.locator("#allies .champ-pick li.none")).toHaveText(`${enemy} is already in this fight`);
  await ally.fill("zzq");
  await expect(frame.locator("#allies .champ-pick li.none")).toBeVisible();
  await ally.press("Escape");
  await expect(ally).toHaveAttribute("data-id", had);
  await expect(ally).not.toHaveValue("zzq");
  // Enter after Escape doesn't pick the dismissed match.
  await ally.fill(nick);
  await ally.press("Escape");
  await ally.press("Enter");
  await expect(ally).toHaveAttribute("data-id", had);
  // An exact name typed, then a click on the next box: the pick is kept and the click lands.
  const left = await others();
  const [, id2, name2] = nicks.find(([, i]) => !left.includes(i) && i !== id) ?? ["", "", ""];
  if (name2) {
    await ally.click();
    await ally.fill(name2);
    await boxes.nth(2).click();
    await expect(boxes.nth(1)).toHaveAttribute("data-id", new RegExp(`^${id2}$`, "i"));
    await expect(boxes.nth(2)).toBeFocused();
  }
});

// Nico 2026-12-06: "Situational items repeated twice" and "Builds by style (at bottom) is repetitive": no section twice.
// 2026-12-11: the Situational items box left the card for notes on All items.
test("champion pages: no item list or section twice, no Situational items", async ({ page }) => {
  for (const alias of ["Zeri", "Jinx", "Amumu", "Ahri", "Yunara"]) {
    await page.goto(`/champions/${alias}`);
    await expect(page.getByRole("heading", { name: "Builds by style" })).toHaveCount(0);
    const titles = await page.locator("main h2, main h3").evaluateAll((els) => els.map((e) => e.textContent?.replace(/\s*\d+$/, "").trim()));
    expect(titles.filter((t, i) => titles.indexOf(t) !== i), alias).toEqual([]);
    await expect(page.locator("main h3", { hasText: /^Situational items/ })).toHaveCount(0);
    await expect(page.locator(".cp-best-sit")).toHaveCount(0);
  }
});

// Nico 2026-12-06: Augment synergies sit under the augment list, and each pair shows how often a game offers both
// (lib/pair-odds.ts), with the reason on hover or tap. 2026-12-11: Special augment choices sit right under the augments,
// before the synergies.
test("champion page: augment synergies under the augment list, with the chance both are offered", async ({ page }) => {
  await page.goto("/champions/Zeri");
  const combos = page.locator("#combos");
  await expect(combos).toBeVisible();
  const odds = combos.locator(".cp-pair-odds");
  expect(await odds.count()).toBeGreaterThan(0);
  await expect(odds.first()).toHaveText(/^(<0\.1|\d{1,2}(\.\d)?)%$/);
  await expect(odds.first()).toHaveAttribute("aria-label", /Both offered in one game/);
  const y = async (sel: string) => (await page.locator(sel).first().boundingBox())?.y ?? Infinity;
  expect(await y("#augments")).toBeLessThan(await y("#combos"));
  if (await page.locator("#headliners").count()) {
    expect(await y("#augments")).toBeLessThan(await y("#headliners"));
    expect(await y("#headliners")).toBeLessThan(await y("#combos"));
  }
});

// 2026-12-06 (Nico: "For wod and pentakill choices make sure they show best option using DeepScore rather than most
// popular. Can add toggle for most popular"): the Special augment choices box opens on DeepScore, a Most popular switch
// shows what most players pick, and the other options sit in a compact row with their details on tap.
test("special augment choices: DeepScore | Most popular toggle and other options", async ({ page }) => {
  await page.goto("/champions/Kaisa");
  const box = page.locator("#headliners");
  const toggle = box.locator(".cp-path-toggle");
  const deep = toggle.getByRole("button", { name: "DeepScore" });
  const popular = toggle.getByRole("button", { name: "Most popular" });
  await expect(deep).toHaveAttribute("aria-pressed", "true");
  const shown = box.locator(".cp-path:not([hidden])");
  const deepPicks = await shown.locator(".cp-choice .cp-name").allInnerTexts();
  await expect(shown.locator(".cp-choice-others .cp-other").first()).toBeVisible();
  await popular.click();
  await expect(popular).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => box.locator(".cp-path:not([hidden]) .cp-choice .cp-name").allInnerTexts()).not.toEqual(deepPicks);
  const other = box.locator(".cp-path:not([hidden]) .cp-other").first();
  await other.click();
  await expect(other).toHaveAttribute("data-tip", /DeepScore \d+/);
  // no sideways scroll on phones
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// 2026-12-07: the Simulator (and only the Simulator) is cross-origin isolated, so its engine runs on every core
// (sim-worker.js picks mayhem_sim_mt.js); elsewhere, and in browsers without shared memory, it uses one core.
test("the Simulator is cross-origin isolated and its engine runs threaded; other pages are not isolated", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  const engines: string[] = [];
  page.context().on("request", (r) => {
    const m = /replay-data\/(mayhem_sim(?:_mt)?)\.js/.exec(r.url());
    if (m) engines.push(m[1]);
  });
  await page.addInitScript(() => localStorage.setItem("deeparam-sim-fewer-animations", "1"));
  await page.goto("/simulator");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const frame = page.frames().find((f) => f.url().includes("/embed/simulator/")) ?? (await page.waitForEvent("frameattached"));
  await expect.poll(() => frame.evaluate(() => crossOriginIsolated).catch(() => false)).toBe(true);
  await expect.poll(() => engines.includes("mayhem_sim_mt"), { timeout: 60_000 }).toBe(true);
  await page.goto("/champions");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
});

// 2026-12-07 (Nico): the Simulator's Tuning and Accuracy tabs became Methodology > Research studies; old links land there.
test("old Simulator Tuning and Accuracy links open their Research study", async ({ page }) => {
  for (const [tab, study] of [["tuning", "simulator-tuning"], ["accuracy", "simulator-accuracy"]]) {
    await page.goto(`/simulator?tab=${tab}`);
    await expect(page).toHaveURL(new RegExp(`/methodology\\?tab=research#${study}$`));
    await expect(page.locator(`#${study}`)).toHaveCount(1);
  }
});

// Nico 2026-12-11: on a phone the header search didn't go away when tapped outside, Escape did nothing once a tap
// had taken the focus out of the box, and the palette stayed open over the next page after Back.
test.describe("header search on a touch phone", () => {
  // iPhone 13 size and touch, in Chromium (the only browser CI installs).
  const { defaultBrowserType: _browser, ...iphone } = devices["iPhone 13"];
  void _browser;
  test.use(iphone);

  test("closes on a tapped result, a tap outside, its close button, Escape and Back", async ({ page }) => {
    await page.goto("/");
    const palette = page.locator(".palette-bg");
    const open = async () => {
      await page.locator("button.search-btn").tap();
      await expect(palette).toBeVisible();
    };
    // A tap outside the box.
    await open();
    const box = (await page.locator(".palette").boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, Math.min(box.y + box.height + 40, page.viewportSize()!.height - 120));
    await expect(palette).toHaveCount(0);
    // Its close button.
    await open();
    await page.getByRole("button", { name: "Close" }).tap();
    await expect(palette).toHaveCount(0);
    // Escape, with the focus moved out of the search box.
    await open();
    await page.locator(".palette-group").first().tap();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    // A tapped result goes there and closes.
    await open();
    await page.locator(".palette input").fill("ahri");
    await page.locator(".palette button", { hasText: "Ahri" }).first().tap();
    await expect(page).toHaveURL(/\/champions\/Ahri/, { timeout: 15_000 });
    await expect(palette).toHaveCount(0);
    // Back closes it, and it doesn't come back on the page Back opens.
    await open();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(palette).toHaveCount(0);
  });
});

// 2026-12-11: links loaded their pages as soon as they were in view, and each load ran the Cloudflare Worker, so a
// page view cost 8 to 30 Worker requests and the free plan's 100,000 a day ran out. Links load on hover instead.
test("links in view don't load their pages until pointed at", async ({ page }) => {
  const prefetches: string[] = [];
  page.on("request", (r) => {
    const h = r.headers();
    if (new URL(r.url()).origin === new URL(page.url() || r.url()).origin && (h["next-router-prefetch"] || h["next-router-segment-prefetch"])) prefetches.push(r.url());
  });
  await page.goto("/");
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  await page.waitForTimeout(2_000);
  expect(prefetches, "prefetches without hover").toEqual([]);
});

// Nico 2026-12-23: the change-build panel had six item and four augment dropdowns. Each is now a type-to-pick box like
// the champion slots: items by name or the site's item search words ("bork", "dcap"), augments by name; "(empty)"
// clears a slot, and a pick makes it "Your build".
test("Simulator team page: type to pick a build's items and augments", async ({ page }) => {
  await page.goto("/simulator?size=5");
  const frame = page.frameLocator('iframe[src*="team.html"]');
  await expect(frame.locator("#runTeam")).toBeEnabled({ timeout: 60_000 });
  const slot = frame.locator("#allies .slot").first();
  await slot.locator("summary").click();
  const gear = slot.locator(".gear");
  await expect(gear.locator("select")).toHaveCount(0);
  const items = gear.locator(".type-pick input[aria-label^='Item']");
  const augs = gear.locator(".type-pick input[aria-label^='Augment']");
  await expect(items).toHaveCount(6);
  await expect(augs).toHaveCount(4);
  await expect(items.first()).toHaveAttribute("role", "combobox");
  // Each box's own list of matches.
  const opts = (box: typeof items) => box.locator("xpath=following-sibling::ul").locator("li");
  // A search word finds its item: "bork" is Blade of the Ruined King.
  const last = items.last();
  await last.click();
  await last.fill("bork");
  await expect(opts(last).first()).toContainText(/Blade of the Ruined King/i);
  await last.press("Enter");
  await expect(last).toHaveValue(/^Blade of the Ruined King$/i);
  await expect(last).toHaveAttribute("data-id", /\S/);
  await expect(slot.locator("summary")).toContainText("Your build");
  // Text matching nothing says so; Escape keeps the pick.
  await last.click();
  await last.fill("zzq");
  await expect(opts(last)).toHaveText(["No item matches"]);
  await last.press("Escape");
  await expect(last).toHaveValue(/^Blade of the Ruined King$/i);
  // "(empty)" comes first and clears the slot.
  await last.click();
  await expect(opts(last).first()).toHaveText("(empty)");
  await opts(last).first().click();
  await expect(last).toHaveValue("");
  await expect(last).toHaveAttribute("data-id", "");
  // Augments by name: the first letters of the champion's first one find it.
  const aug = augs.first();
  await aug.click();
  const first = aug.locator("xpath=following-sibling::ul/li[@role='option' and not(@class='clear')]").first();
  const name = (await first.textContent())!.replace(/ \(no effect yet\)$/, "");
  await aug.fill(name.slice(0, 5));
  await expect(opts(aug).filter({ hasText: name }).first()).toBeVisible();
  await opts(aug).filter({ hasText: name }).first().click();
  await expect(aug).toHaveValue(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  await aug.fill("zzq");
  await expect(opts(aug)).toHaveText(["No augment matches"]);
});

// 2026-12-29 (site check): leaving Headliners on HEARTSTEEL and coming back kept HEARTSTEEL open under a
// ?tab=headliners address, so a copied link opened another list; its tables also ran past their own edges.
test("Headliners and Augment items: the open view matches the address and tables fit", async ({ page }) => {
  const overflow = (panel: string) =>
    page.locator(`${panel} .table-scroll:visible`).first().evaluate((e) => {
      const edge = e.getBoundingClientRect().right;
      const badges = [...e.querySelectorAll(".ds-tier")].slice(0, 5).map((b) => b.getBoundingClientRect().right - edge);
      return Math.max(e.scrollWidth - e.clientWidth, ...badges.map(Math.ceil));
    });
  const pressed = page.locator("#panel-headliners .champ-view [aria-pressed=true]");
  await page.goto("/tier-list?tab=PENTAKILL");
  await expect(pressed).toHaveText("Pentakill");
  await expect(page.locator("#panel-headliners .ds-tier:visible").first()).toBeVisible();
  expect(await overflow("#panel-headliners")).toBeLessThanOrEqual(0);
  // the switch keeps some room above what follows it
  const gap = await page.locator("#panel-headliners .champ-view").evaluate((e) => parseFloat(getComputedStyle(e).marginBottom));
  expect(gap).toBeGreaterThan(4);
  await page.locator("#tab-augment-items").click();
  await expect(page.locator("#panel-augment-items .ds-tier:visible").first()).toBeVisible();
  expect(await overflow("#panel-augment-items")).toBeLessThanOrEqual(0);
  await page.locator("#panel-augment-items").getByRole("button", { name: "By champion" }).click();
  await expect(page.locator("#panel-augment-items .item-set:visible").first()).toBeVisible();
  expect(await overflow("#panel-augment-items")).toBeLessThanOrEqual(0);
  await page.locator("#tab-headliners").click();
  await expect(page).toHaveURL(/tab=headliners/);
  await expect(pressed).toHaveText("Weapon of Destiny");
  await page.goBack();
  await page.goBack();
  await expect(pressed).toHaveText("Pentakill");
});

// 2026-12-29 (site check): Recipe, How it does and Built most by touched each other on item pages.
test("item page cards keep a gap between them", async ({ page }) => {
  await page.goto("/items/trinity-force");
  const gaps = await page.locator("section.card").evaluateAll((els) => {
    const r = els.map((e) => e.getBoundingClientRect());
    return r.slice(1).map((b, i) => b.top - r[i].bottom);
  });
  expect(gaps.length).toBeGreaterThan(1);
  for (const g of gaps) expect(g).toBeGreaterThan(8);
});

// Ticking an older patch adds it to the live one, so seeing it alone took two taps: "Only" beside it does it in one.
test("Only beside a patch shows that patch alone", async ({ page }) => {
  for (const [url, menu, param] of [
    ["/tier-list", "details.patch-pick", "patches"],
    ["/champions/Ashe", ".cp-tf-pick details", "tf"],
  ]) {
    await page.goto(url);
    const list = page.locator(menu).first();
    await list.locator("> summary").click();
    const row = list.locator(".patch-pick-one").nth(1);
    const patch = (await row.locator("label").innerText()).trim();
    await row.hover();
    await row.getByRole("button", { name: `Only patch ${patch}` }).click();
    await expect(list).not.toHaveAttribute("open");
    await expect(list.locator("> summary")).toContainText(patch);
    // One patch in the address, not the live one with it.
    expect(new URL(page.url()).searchParams.get(param)).toMatch(/^(p:)?\d+\.\d+$/);
    // The menu stays on screen with the extra buttons.
    await list.locator("> summary").click();
    const box = (await list.locator(".patch-pick-list").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
});

test("Augment items shows how many holders build each item, on phones too", async ({ page }) => {
  await page.goto("/tier-list?tab=augment-items");
  const built = page.locator(".data-table:visible td.ph-wide").first();
  await expect(built).toBeVisible();
  await expect(built).toContainText("%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator(".table-scroll:visible").first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  // The narrowest phones drop it again, and DeepScore, last there, keeps room for its tier letter.
  await page.setViewportSize({ width: 340, height: 740 });
  await expect(built).toBeHidden();
  const cell = page.locator(".data-table:visible td.ph-last-narrow").first();
  expect(await cell.evaluate((e) => parseFloat(getComputedStyle(e).paddingRight))).toBeGreaterThan(10);
});
