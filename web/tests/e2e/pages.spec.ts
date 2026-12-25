import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { setOf } from "../../src/lib/sets";
import { awaitingData, type PatchSchedule } from "../../src/lib/patch-schedule";
import { patchName, patchVersion } from "../../src/lib/patch-name";

// Every main page: loads, shows the header and the legal notice, throws no script errors,
// loads every image and script it asks for from the site, and never scrolls sideways on a phone.
const PAGES = [
  "/",
  "/tier-list",
  "/tier-list?tab=augments",
  "/simulator",
  "/simulator?tab=leaderboards",
  "/pbe",
  "/info",
  "/kitchen",
  "/calculators",
  "/calculators?tab=infinite-ashe",
  "/champions/Ahri",
  "/champions/Yunara",
  // Its augment list tags augments that change the build ("Changes your build" inside the row's link).
  "/champions/Braum",
  "/patches",
  "/tier-list?tab=items",
  "/tier-list?tab=items&itag=crit,as",
  "/tier-list?tag=Mage,Poke",
  // Augment items (Apex Inventor first) and a tab from the row's More list.
  "/tier-list?tab=augment-items",
  "/tier-list?tab=headliners",
  "/augments/apex-inventor",
  "/account",
  "/privacy",
  "/terms",
  "/methodology",
];

// Data-origin and backend names that must never show on a page (site rule), and the mode's internal name.
const FORBIDDEN = /communitydragon|cdragon|datamin|tencent|101\.qq|riot api|cloudflare|next\.js|github|built with|open full screen|\bkiwi\b/i;

// Files a page looks for first and does without when they aren't there (each falls back or stays optional):
// My Stats' local sync helper and backup, and the Simulator's locally built sprites, models and sounds
// (the models fall back to /assets/models/).
const OPTIONAL = /^\/embed\/(dashboard\/(data|api)\/|simulator\/replay-data\/(sprites\.webp|models\/|sounds\/))/;

function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (url.host === new URL(page.url() || "http://localhost").host || url.hostname === "localhost") {
      if (r.status() >= 400 && /^\/(_next|assets|embed)\//.test(url.pathname) && !OPTIONAL.test(url.pathname)) problems.push(`${r.status()} ${url.pathname}`);
    }
  });
  return problems;
}

for (const path of PAGES) {
  test(`${path} loads cleanly`, async ({ page }) => {
    const problems = watch(page);
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(res?.status(), "page status").toBe(200);
    await page.waitForLoadState("load");
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("footer").first()).toContainText("isn't endorsed by Riot Games");
    // let client code and embeds settle, then look for anything that went wrong
    await page.waitForTimeout(1500);
    const text = await page.locator("body").innerText();
    expect(text, "data-origin or backend wording on the page").not.toMatch(FORBIDDEN);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(1);
    // A link inside a link is invalid HTML, and React's hydration breaks on it.
    expect(await page.locator("a a").count(), "links nested inside links").toBe(0);
    expect(problems).toEqual([]);
  });
}

test("unknown pages get the 404 page", async ({ page }) => {
  const res = await page.goto("/champions/NotAChampion");
  expect(res?.status()).toBe(404);
  const res2 = await page.goto("/this-page-does-not-exist");
  expect(res2?.status()).toBe(404);
  await expect(page.locator("header").first()).toBeVisible();
});

test("old addresses redirect to the current tabs", async ({ page }) => {
  for (const [from, to] of [
    ["/guide", "/info"],
    ["/tools/guide", "/info"],
    ["/tools/simulator", "/simulator"],
    ["/china", "/tier-list"],
    ["/tools/fun", "/kitchen"],
    ["/lab", "/kitchen"],
    ["/stats", "/account"],
    ["/research", "/methodology?tab=research"],
    ["/info/region-teams", "/info"],
    ["/status", "/"],
    ["/simulator/infinite-ryze", "/calculators?tab=infinite-ryze"],
    ["/simulator?tab=infinite-ryze", "/calculators?tab=infinite-ryze"],
    ["/kitchen?tab=infinite-ryze", "/calculators?tab=infinite-ryze"],
    ["/calculators/infinite-ashe", "/calculators?tab=infinite-ashe"],
  ]) {
    await page.goto(from);
    expect(new URL(page.url()).pathname + new URL(page.url()).search, from).toBe(to);
  }
  // Pages merged into the Tier List: the tab is picked and the old query kept.
  for (const [from, path, tab, keep] of [
    ["/augments?tab=duos&q=Jinx", "/tier-list", "champions", "cview"],
    ["/tier-list?tab=duos", "/tier-list", "champions", "cview"],
    // Augments by icon and Draft practice were removed: their old addresses open the augment tier list.
    ["/draft", "/tier-list", "augments", null],
    ["/augments?tab=draft", "/tier-list", "augments", null],
    ["/tier-list?tab=draft", "/tier-list", "augments", null],
    ["/augments?tab=groups", "/tier-list", "augments", null],
    ["/tier-list?tab=groups", "/tier-list", "augments", null],
    ["/items", "/tier-list", "items", null],
    ["/items?tag=crit,as", "/tier-list", "items", "itag"],
  ]) {
    await page.goto(from!);
    const url = new URL(page.url());
    expect(url.pathname, from!).toBe(path);
    expect(url.searchParams.get("tab"), from!).toBe(tab);
    if (keep) expect(url.searchParams.get(keep), from!).toBeTruthy();
  }
  // What to build moved to champion pages, and the augment tier list to the Tier List.
  for (const [from, to] of [
    ["/builds?champ=Jinx", "/champions/Jinx"],
    ["/what-to-build?champ=Jinx", "/champions/Jinx"],
    ["/builds?tab=helper", "/tier-list"],
    ["/augments?tab=tiers", "/tier-list"],
    ["/augments?rarity=gold&style=ap", "/tier-list"],
    ["/augments", "/tier-list"],
    // Compare was removed.
    ["/compare?a=Jinx", "/tier-list"],
    ["/builds?tab=compare&a=Jinx&b=Ezreal", "/tier-list"],
    // The build tools were removed.
    ["/builds", "/tier-list"],
    ["/builds?tab=editor&champ=Jinx", "/tier-list"],
    ["/builder", "/tier-list"],
    ["/synergy", "/tier-list"],
  ]) {
    await page.goto(from);
    expect(new URL(page.url()).pathname, from).toBe(to);
    if (to === "/tier-list" && from.startsWith("/augments")) expect(new URL(page.url()).searchParams.getAll("tab"), from).toEqual(["augments"]);
  }
  // The Lab is The Kitchen now; a deep link keeps its #hash.
  await page.goto("/lab#chefs-special");
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/kitchen#chefs-special");
});

test("clicking a champion on the Tier List opens its page, with no favorites or compare buttons", async ({ page }) => {
  await page.goto("/tier-list");
  const row = page.locator(".data-table tbody tr").first();
  await expect(row.locator(".fav-star, .cmp-toggle, .champ-open")).toHaveCount(0);
  const link = row.locator('a[href^="/champions/"]').first();
  const href = await link.getAttribute("href");
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator(".fav-star, .cmp-toggle")).toHaveCount(0);
});

test("a link to the Tier List's last tab shows that tab in the tab row", async ({ page }) => {
  // Augment items is the last tab in the row; the smaller tabs sit behind More after it (Nico 2026-11-30).
  await page.goto("/tier-list?tab=augment-items");
  const tab = page.getByRole("tab", { name: "Augment items", exact: true });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  // On phones the row scrolls sideways: the open tab must be inside its visible part.
  await expect
    .poll(async () => {
      const [t, row] = await Promise.all([tab.boundingBox(), page.getByRole("tablist").first().boundingBox()]);
      return !!t && !!row && t.x >= row.x - 1 && t.x + t.width <= row.x + row.width + 1;
    })
    .toBe(true);
});

test("the Tier List keeps every tab in the row, Headliners included, with no More list", async ({ page }) => {
  // Nico 2026-12-11: remove the More subtab so Headliners is always visible with the others.
  await page.goto("/tier-list");
  await expect(page.locator("#tab-more")).toHaveCount(0);
  const tab = page.getByRole("tab", { name: "Headliners" });
  await tab.scrollIntoViewIfNeeded();
  await tab.click();
  await expect(page).toHaveURL(/tab=headliners/);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-headliners")).toBeVisible();
  // The row scrolls sideways on phones; the page itself never does.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("Anti-heal & anti-shield lists every scored champion in two tables, old ?cview=team links included", async ({ page }) => {
  await page.goto("/tier-list?cview=team");
  const view = page.locator("#build-who");
  await expect(view.locator(".data-table")).toHaveCount(2);
  await expect(view.locator(".data-table").first().locator("tbody tr").first()).toBeVisible();
});

// Nico 2026-12-23: one search box filters both tables (they list the same champions), not one box per table.
test("Anti-heal & anti-shield: one search box filters both tables", async ({ page }) => {
  await page.goto("/tier-list?cview=team");
  const view = page.locator("#build-who");
  const tables = view.locator(".data-table");
  await expect(tables).toHaveCount(2);
  await expect(view.locator(".table-search")).toHaveCount(1);
  await view.locator(".table-search").fill("Jinx");
  for (const table of await tables.all()) {
    await expect(table.locator("tbody tr")).toHaveCount(1);
    await expect(table.locator("tbody tr")).toContainText("Jinx");
  }
  await view.locator(".table-search").fill("zzzz");
  await expect(view.locator(".empty-state")).toHaveCount(2);
  await view.locator(".empty-state button").first().click();
  await expect(view.locator(".table-search")).toHaveValue("");
  await expect(view.locator(".empty-state")).toHaveCount(0);
});

test("Augment items opens on Apex Inventor and switches augment from its picker", async ({ page }) => {
  await page.goto("/tier-list?tab=augment-items");
  const panel = page.locator("#panel-augment-items");
  const pick = panel.getByRole("combobox", { name: "Augment" });
  await expect(pick).toHaveValue("Apex Inventor");
  await expect(panel.locator(".data-table tbody tr").first()).toBeVisible();
  await pick.click();
  const options = panel.getByRole("option");
  if ((await options.count()) > 1) {
    const other = (await options.nth(1).innerText()).trim();
    await options.nth(1).click();
    await expect(pick).toHaveValue(other);
    await expect(page).toHaveURL(/aug=/);
  }
});

// Nico 2026-12-25: the augment picker was one long dropdown. It is a type-to-pick box now, as the Simulator's: typing
// narrows the list, the arrows and Enter pick, Escape puts the current augment back.
test("Augment items: type to pick an augment", async ({ page }) => {
  await page.goto("/tier-list?tab=augment-items");
  const panel = page.locator("#panel-augment-items");
  const pick = panel.getByRole("combobox", { name: "Augment" });
  await expect(pick).toHaveValue("Apex Inventor");
  await pick.click();
  const options = panel.getByRole("option");
  const count = await options.count();
  test.skip(count < 2, "only one augment listed today");
  const target = (await options.nth(count - 1).innerText()).trim();
  await pick.fill(target.toLowerCase());
  await expect(options.first()).toHaveText(target);
  expect(await options.count()).toBeLessThan(count);
  await page.keyboard.press("Enter");
  await expect(pick).toHaveValue(target);
  await expect(page).toHaveURL(/aug=/);
  await expect(panel.getByRole("listbox")).toBeHidden();
  // Escape after typing keeps the augment that was picked.
  await pick.click();
  await pick.fill("zzzz");
  await expect(panel.getByRole("listbox")).toContainText("No augment matches");
  await page.keyboard.press("Escape");
  await expect(pick).toHaveValue(target);
  // The arrows open the whole list and move through it; Enter picks.
  await pick.press("ArrowDown");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await pick.press("Enter");
  await expect(pick).toHaveValue("Apex Inventor");
  // ArrowUp on a closed box opens the list on its last option, scrolled into view.
  await pick.press("Escape");
  await pick.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(options.last()).toBeInViewport();
});

test("the Tier List shows every stat in one table, extra columns folded behind More columns", async ({ page }) => {
  await page.goto("/tier-list");
  const main = page.locator(".data-table").first();
  // Niche columns stay folded until opened (Nico, 2026-11-20).
  await expect(main.locator("thead")).not.toContainText("Damage share");
  await main.locator(".table-more").click();
  await expect(main.locator("thead")).toContainText("Damage share");
  await expect(page.locator(".advanced-stats")).toHaveCount(0);
  // Changes read in percentage points, never as a negative zero.
  await expect(main.locator("tbody").first()).not.toContainText("-0.0");
});

// Nico 2026-12-23: a search that names a real champion (nicknames too) who isn't on a list says so, not "Check the
// spelling"; a nickname finds its champion.
test("table search: a real champion missing from a list is named, and nicknames find champions", async ({ page }) => {
  await page.goto("/tier-list?q=mf");
  const main = page.locator("#panel-champions .data-table").first();
  await expect(main.locator("tbody tr").first()).toContainText("Miss Fortune");
  // Serpent's Fang lists AD champions only, so Lux isn't on it.
  await page.goto("/tier-list?cview=team");
  const view = page.locator("#build-who");
  await view.locator(".table-search").last().fill("lux");
  const fang = view.locator(".data-table").last();
  await expect(fang.locator(".empty-state")).toContainText("Lux isn't on this list.");
  await expect(fang.locator(".empty-state")).not.toContainText("Check the spelling");
  await view.locator(".table-search").last().fill("luxx");
  await expect(fang.locator(".empty-state")).toContainText("Check the spelling");
});

// Augment items > By champion: a champion missing from the list sat under an empty header row with no reason. The box
// says only the champions who take the augment the most are simulated, links to the champion, and the header row hides.
test("Augment items by champion: a missing champion is explained and linked, with no empty header row", async ({ page }) => {
  await page.goto("/tier-list?tab=augment-items&aiview=champions");
  const panel = page.locator("#panel-augment-items");
  await expect(panel.locator(".data-table tbody tr").first()).toBeVisible();
  const listed = await panel.locator(".data-table tbody tr").allInnerTexts();
  const missing = ["Yuumi", "Sona", "Taric", "Alistar", "Braum", "Janna", "Rell", "Nautilus"].find((c) => !listed.some((r) => r.includes(c)))!;
  await panel.locator(".table-search").fill(missing);
  const empty = panel.locator(".empty-state");
  await expect(empty).toContainText(`${missing} isn't on this list.`);
  await expect(empty).toContainText("Only the champions who take");
  await expect(empty.locator(`a[href="/champions/${missing}"]`)).toBeVisible();
  await expect(panel.locator(".data-table .table-scroll")).toBeHidden();
  await panel.locator(".table-search").fill("");
  await expect(panel.locator(".data-table .table-scroll")).toBeVisible();
});

// Nico 2026-12-23: the Serpent's Fang heading says up front who the table lists, so a missing mage is explained.
test("Anti-heal & anti-shield: the Serpent's Fang heading says AD champions only and how many", async ({ page }) => {
  const fang = Object.keys((JSON.parse(readFileSync("src/data/build-who.json", "utf8")) as { fang: Record<string, number> }).fang).length;
  await page.goto("/tier-list?cview=team");
  const note = page.locator("#build-who .bw-h").nth(1).locator(".bw-h-note:not(.bw-ap-note)");
  await expect(note).toHaveText(`AD champions only (at least 50% of their damage physical) · ${fang} champions`);
  await expect(note).toBeVisible();
  // Nico 2026-12-24: a muted, projected note on AP builds against heavy shields sits beside it; the table stays AD only.
  const ap = page.locator("#build-who .bw-h").nth(1).locator(".bw-ap-note");
  await expect(ap).toHaveText("AP builds: only worth a look against 4+ shielding enemies or La Ilusión, when no teammate has it (projected).");
  await expect(ap).toBeVisible();
  // The paragraph under it no longer repeats the rule.
  await expect(page.locator("#build-who")).not.toContainText("AD champions only. Melee");
});

// Nico 2026-12-23: the Anti-heal heading says how many champions its table lists, like Serpent's Fang's, and a search
// says how many of them it shows ("1 of 148 shown"), the real counts.
test("Anti-heal & anti-shield: both headings count their champions, and a search says how many it shows", async ({ page }) => {
  const data = JSON.parse(readFileSync("src/data/build-who.json", "utf8")) as { antiheal: Record<string, number>; fang: Record<string, number> };
  const [ah, fang] = [Object.keys(data.antiheal).length, Object.keys(data.fang).length];
  await page.goto("/tier-list?cview=team");
  const view = page.locator("#build-who");
  const [ahNote, fangNote] = [view.locator(".bw-h").nth(0).locator(".bw-h-note"), view.locator(".bw-h").nth(1).locator(".bw-h-note:not(.bw-ap-note)")];
  await expect(view.locator(".bw-h").first()).toContainText("Anti-heal");
  await expect(ahNote).toHaveText(`· ${ah} champions`);
  await expect(ahNote).toBeVisible();
  await view.locator(".bw-search").fill("jinx");
  await expect(view.locator(".data-table").first().locator("tbody tr")).toHaveCount(1);
  await expect(ahNote).toHaveText(`· 1 of ${ah} shown`);
  const inFang = "Jinx" in data.fang ? 1 : 0;
  await expect(fangNote).toHaveText(`AD champions only (at least 50% of their damage physical) · ${inFang} of ${fang} shown`);
  await view.locator(".bw-search").fill("");
  await expect(ahNote).toHaveText(`· ${ah} champions`);
  await expect(fangNote).toHaveText(`AD champions only (at least 50% of their damage physical) · ${fang} champions`);
});

// Nico 2026-12-23: the Anti-heal & anti-shield search lives in the address (?q=) like the main Tier List search, so a
// filtered view can be shared; it doesn't leak into the single-champion table.
test("Anti-heal & anti-shield: the search is kept in the address and a shared link opens it filtered", async ({ page }) => {
  await page.goto("/tier-list?cview=team&q=jinx");
  const view = page.locator("#build-who");
  const box = view.locator(".bw-search");
  await expect(box).toHaveValue("jinx");
  const steps = await page.evaluate(() => history.length);
  const ah = view.locator(".data-table").first();
  await expect(ah.locator("tbody tr")).toHaveCount(1);
  await expect(ah.locator("tbody tr").first()).toContainText("Jinx");
  await box.fill("mf");
  await expect(page).toHaveURL(/[?&]q=mf(&|$)/);
  await expect(ah.locator("tbody tr").first()).toContainText("Miss Fortune");
  await box.fill("");
  await expect(page).not.toHaveURL(/[?&]q=/);
  // Typing doesn't add Back steps, as on the other tables.
  expect(await page.evaluate(() => history.length)).toBe(steps);
  await box.fill("lux");
  // Another view drops the search, and the single-champion table never took it.
  await page.locator(".champ-view button", { hasText: "Champions" }).click();
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(page.locator("#panel-champions .data-table").first().locator("tbody tr").nth(5)).toBeVisible();
  await page.locator(".champ-view button", { hasText: "Anti-heal & anti-shield" }).click();
  await expect(box).toHaveValue("");
});

test("the Augments and Items tabs follow the Champions layout: filters folded above one sortable table", async ({ page }) => {
  await page.goto("/tier-list?tab=augments");
  const augs = page.locator(".atiers .data-table").first();
  await expect(augs.locator("tbody tr").first()).toBeVisible();
  await expect(page.locator(".atiers-rows, .view-switch")).toHaveCount(0);
  // The filter chips sit under a closed "Filter by tags" button.
  const prismatic = page.locator(".atiers .chip-toggle", { hasText: "Prismatic" });
  await expect(prismatic).toBeHidden();
  await expect(async () => {
    if (!(await prismatic.isVisible())) await page.locator("#panel-augments .items-filter-menu > summary").click();
    await expect(prismatic).toBeVisible({ timeout: 1000 });
  }).toPass();
  await prismatic.click();
  await expect(page).toHaveURL(/rarity=prismatic/);
  await expect(page.locator("#panel-augments .items-filter-n")).toHaveText("1");

  await page.goto("/tier-list?tab=items");
  const table = page.locator(".items-index .data-table").first();
  await expect(table.locator('a[href^="/items/"]').first()).toBeVisible();
  await expect(page.locator(".item-card")).toHaveCount(0);
  // No sort menu on any screen: the column headers sort (phones hide Cost, so they sort by how often it's built).
  await expect(page.locator(".table-sort")).toHaveCount(0);
  const col = test.info().project.name === "phone" ? "In builds" : "Cost";
  await table.locator("thead button", { hasText: col }).click();
  await expect(table.locator("th[aria-sort]")).toContainText(col);
});

test("Champions: tags behind a Filter button, Duos as a view, and every row shown from the start", async ({ page }) => {
  await page.goto("/tier-list");
  const champs = page.locator("#panel-champions");
  await expect(champs.locator(".arch-tag").first()).toBeHidden();
  // A click before the page finishes loading can be undone by it, so retry until the fold stays open.
  await expect(async () => {
    if (!(await champs.locator(".arch-tag").first().isVisible())) await champs.locator(".items-filter-menu > summary").first().click();
    await expect(champs.locator(".arch-tag").first()).toBeVisible({ timeout: 1000 });
  }).toPass();

  // Every champion loads at once, with no Show more (Nico 2026-12-05).
  await expect(champs.locator(".show-more")).toHaveCount(0);
  expect(await champs.locator("table tbody tr").count()).toBeGreaterThan(150);

  // Duos are a view of the Champions tab, not a tab of their own.
  await expect(page.locator("#tab-duos")).toHaveCount(0);
  await champs.locator(".champ-view button", { hasText: "Duos" }).click();
  await expect(page).toHaveURL(/cview=duos/);
  // The default view gives each champion a row with its three best teammates; All pairs keeps the boost column.
  await expect(champs.locator(".data-table th", { hasText: "Best with" }).first()).toBeVisible();
  await expect(champs.locator(".data-table .mates").first().locator(".mate")).toHaveCount(3);
  await champs.locator(".duos-bar button", { hasText: "All pairs" }).click();
  await expect(champs.locator(".data-table th", { hasText: "Win rate boost" }).first()).toBeVisible();
});

// Nico 2026-12-23: the Champions tab's sub-view (?cview=, Duos' ?dview=) doesn't follow to Augments or Items, so a link
// shared from there opens just that tab; Back still returns to the sub-view.
test("switching to Augments drops the Champions sub-view from the address, and Back restores it", async ({ page }) => {
  await page.goto("/tier-list?cview=duos&dview=all");
  const view = page.locator("#panel-champions .champ-view");
  await expect(view.locator("button", { hasText: "Duos" })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#tab-augments").click();
  await expect(page).toHaveURL(/tab=augments/);
  expect(page.url()).not.toMatch(/[?&][cd]view=/);
  await page.goBack();
  await expect(page).toHaveURL(/cview=duos&dview=all/);
  await expect(page.locator("#tab-champions")).toHaveAttribute("aria-selected", "true");
  await expect(view.locator("button", { hasText: "Duos" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#panel-champions .duos-bar button", { hasText: "All pairs" })).toHaveAttribute("aria-pressed", "true");
  // Leaving and coming back by the tabs opens plain Champions, as the address says.
  await page.locator("#tab-items").click();
  expect(page.url()).not.toMatch(/[?&][cd]view=/);
  await page.locator("#tab-champions").click();
  await expect(view.locator("button").first()).toHaveAttribute("aria-pressed", "true");
  expect(page.url()).not.toMatch(/[?&][cd]view=/);
});

test("champion quests show on both champions' pages and under Duos", async ({ page }) => {
  await page.goto("/champions/Viktor");
  const quest = page.locator("#quests");
  await expect(quest).toContainText("Our Shared Dream");
  await expect(quest).toContainText("Viktor must take down Jayce 5 times.");
  await expect(quest.locator('a[href="/champions/Jayce"]')).toBeVisible();
  await page.goto("/champions/Ekko");
  await expect(page.locator("#quests")).toContainText("Echoes of Innocence");
  await page.goto("/tier-list?cview=duos");
  await expect(page.locator(".duo-quest").first()).toContainText("Echoes of Innocence");
});

test("new visitors start in dark mode", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("the 3D Simulator's page, models and sounds are public", async ({ request }) => {
  for (const path of ["/assets/models/aphelios/523000/model.glb", "/assets/sounds/sounds.m4a", "/embed/simulator/full.html"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
  }
  // The old owner page sends everyone to /simulator.
  const res = await request.get("/account/simulator", { maxRedirects: 0 });
  expect([307, 308]).toContain(res.status());
  expect(res.headers().location).toMatch(/\/simulator$/);
});

test("the Tier List's Items tab filters items and links to item pages", async ({ page }) => {
  await page.goto("/tier-list?tab=items&itag=crit");
  const index = page.locator(".items-index");
  await expect(index).toBeVisible();
  await expect(index.locator('[aria-pressed="true"]').first()).toBeVisible();
  const first = index.locator('a[href^="/items/"]').first();
  const href = await first.getAttribute("href");
  await first.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("augment and item pages show the official description under the name, the list the top picker, and no augment win-rate points", async ({ page }) => {
  await page.goto("/items/zhonyas-hourglass");
  await expect(page.locator(".champ-hero .official-desc")).toContainText("Time Stop");
  await page.goto("/tier-list?tab=augments");
  // The augment list shows the top picker's icon (under More columns), and no rank or win-rate-point columns: those
  // are for the signed-in owner only (Riot's developer policy, lib/owner-view.ts).
  await page.locator("#panel-augments .table-more").first().click();
  const heads = page.locator("#augments thead th, [role=tabpanel] thead th");
  await expect(heads.filter({ hasText: "Top picker" })).toHaveCount(1);
  await expect(heads.filter({ hasText: /Win rank|Pick rank|Win rate boost|Varies by champion|Best champ/ })).toHaveCount(0);
  // On phones the simple view hides the column, so only check the icon is there.
  await expect(page.locator("td img.champ-icon").first()).toBeAttached();
  const aug = page.locator('a[href^="/augments/"]').first();
  await aug.click();
  await expect(page.locator(".champ-hero .official-desc")).not.toBeEmpty();
  // Synergies: the champions that take it, without points (augment win-rate points are owner-only).
  await expect(page.locator("#synergies .syn-row").first()).toBeVisible();
  await expect(page.locator("#synergies")).not.toContainText("pts");
});

test("champion pages drop What fits this champion, and build lists show real win rates with no Adjusted / Raw switch", async ({ page }) => {
  // 2026-12-05 (Nico: compact the champion page): What fits this champion repeated the Starter items, Boots and Full
  // builds lists as points over the usual pick, so it left; augment pages keep their Synergies box.
  await page.goto("/champions/Jinx");
  await expect(page.locator("#build")).toBeVisible();
  await expect(page.locator("#synergies")).toHaveCount(0);
  // The switch left 2026-11-24: no list held an augment-only item, so it only nudged win rates.
  await expect(page.getByRole("button", { name: "Adjusted", exact: true })).toHaveCount(0);
});

test("share links for a Chef Special and a build give link previews their card", async ({ page, request }) => {
  const special = await request.get("/kitchen/2026-10-17");
  expect(special.status()).toBe(200);
  const html = await special.text();
  expect(html).toMatch(/<meta property="og:image" content="[^"]*\/embed\/fun\/cook-builds\/share\/tryndamere-bloodlust-doctor\.png"/);
  expect(html).toContain('name="twitter:card" content="summary_large_image"');
  expect((await request.get("/kitchen/2001-01-01")).status()).toBe(404);

  const build = await request.get("/share/builds?champ=Jinx&items=berserkers,infinity_edge&augs=deft&to=sim");
  const image = (await build.text()).match(/<meta property="og:image" content="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&");
  expect(image).toContain("/share/builds/image?champ=Jinx");
  const png = await request.get(new URL(image!).pathname + new URL(image!).search);
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toBe("image/png");

  // A visitor goes on to the build in the Simulator's fight replay.
  await page.goto("/share/builds?champ=Jinx&items=berserkers,infinity_edge&augs=deft&to=sim");
  await expect(page).toHaveURL(/\/simulator\?tab=replays#Jinx&items=berserkers,infinity_edge&augs=deft$/);
});

// Contact us: the footer box offers a message box and a mailto line; a message sends and says thanks.
test("Contact us sends a message and shows the email line", async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/contact", async (r) => {
    sent = r.request().postDataJSON();
    await r.fulfill({ status: 201, contentType: "application/json", body: '{"ok":true}' });
  });
  // Home's first-visit tour would cover the footer.
  await page.addInitScript(() => localStorage.setItem("deeparam-tour", "done"));
  await page.goto("/");
  const box = page.locator(".feedback-box");
  await expect(box.getByRole("link", { name: "admin@deeparam.com" })).toHaveAttribute("href", "mailto:admin@deeparam.com");
  await box.getByRole("button", { name: "Write to us" }).click();
  await box.locator("textarea").fill("The Duos tab is great.");
  await box.getByRole("button", { name: "Send" }).click();
  await expect(box.getByRole("status")).toContainText("Thanks!");
  expect(sent).toMatchObject({ message: "The Duos tab is great.", page: "/" });
});

test("a contact message of a few words offers the site search instead", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("deeparam-tour", "done"));
  await page.goto("/");
  const box = page.locator(".feedback-box");
  await box.getByRole("button", { name: "Write to us" }).click();
  await box.locator("textarea").fill("titanic hydra");
  await box.getByRole("button", { name: /Search for “titanic hydra”/ }).click();
  await expect(page.locator(".palette input")).toHaveValue("titanic hydra");
  await page.keyboard.press("Escape");
  // A sentence is a real message: no search offer.
  await box.locator("textarea").fill("The Duos tab is great.");
  await expect(box.getByRole("button", { name: /Search for/ })).toHaveCount(0);
});

test("champion header timeframe: live patch by default, then patches, sets or all time change the numbers and the top card", async ({ page }) => {
  await page.goto("/champions/Ashe");
  const pick = page.locator(".cp-tf-pick");
  await expect(pick.locator(".cp-tf-live")).toHaveCount(1);
  // The live patch alone, with its change since the patch before; the "{live}+ / {live} only" switch is gone (Nico
  // 2026-11-28, options audit).
  await expect(pick.locator(".cp-tf-plus")).toHaveCount(0);
  await expect(page.locator(".cp-strip").first()).toContainText("since");
  const liveStrip = await page.locator(".cp-strip").first().innerText();
  // One dropdown holds the presets and the set and patch boxes (Nico 2026-12-04: the separate controls got cut off on
  // phones).
  const dropdown = pick.locator("details.cp-tf-one");
  const open = async () => {
    if ((await dropdown.getAttribute("open")) === null) await dropdown.locator("> summary").click();
  };
  // All time: rates over every patch, and the card says which patches its builds cover.
  await open();
  await pick.getByRole("button", { name: "All time" }).click();
  await expect(page).toHaveURL(/tf=all/);
  await expect(pick.locator(".stat-range-span")).toContainText("Patches");
  await expect(page.locator(".cp-strip").first()).not.toHaveText(liveStrip);
  await expect(page.locator(".cp-game .cp-best-augs .cp-named")).not.toHaveCount(0);
  // A set from its box in the same dropdown.
  await open();
  await pick.locator(".patch-pick-set-head").first().click();
  await expect(page).toHaveURL(/tf=s(:|%3A)/);
  await open();
  await expect(pick.getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "false");
  // An old patch has rates but no saved builds.
  await page.goto("/champions/Ashe?tf=p:16.10");
  await expect(page.locator(".cp-game")).toContainText("No saved builds for these patches.");
  await expect(page.locator(".cp-strip").first()).toContainText("Win rate");
});

test("each Synergies list opens on its own default sort, and no Simulator-made panel shows on champion pages", async ({ page }) => {
  await page.goto("/champions/Braum");
  // The Simulator is a fun tool only for now (lib/sim-policy.ts): no build picker, Best upgrades or "Changes your build" tag.
  await expect(page.locator("#augment-builds, #upgrades, .cp-changes")).toHaveCount(0);
  // Sums of two augments' own scores are gone (Nico, 2026-11-20); Augment synergies holds pairs that feed each other.
  await expect(page.locator("#combos")).toContainText("Augment synergies");
  // Synergies live on augment pages now: a list sorted another way opens the next list on its default again.
  // (Big Brain: an augment with no "Items it makes better" card keeps its Items list here.)
  await page.goto("/augments/big-brain");
  const syn = page.locator(".syn").first();
  await syn.locator(".syn-sort").filter({ hasText: "Games" }).click();
  await expect(syn.locator(".syn-sort[aria-pressed=true]")).toContainText("Games");
  await syn.getByRole("button", { name: /Items/ }).click();
  await syn.getByRole("button", { name: /Champions/ }).click();
  await expect(syn.locator(".syn-sort[aria-pressed=true]")).toContainText("Pick rate");
});

test("Simulator leaderboards open on each champion's peak build, sort by the gap, and keep Most common as a view", async ({ page }) => {
  await page.goto("/simulator?tab=leaderboards");
  const view = page.getByRole("group", { name: "Builds" });
  await expect(view.getByRole("button", { name: "Peak" })).toHaveAttribute("aria-pressed", "true");
  // Opened straight on Leaderboards, the Fight tab's replay never loads behind it.
  await expect(page.locator("iframe")).toHaveCount(0);
  const table = page.locator("table:visible");
  // Every peak row is marked Projected or Simulated (an icon with its reason on hover).
  await expect(table.locator("td .est-mark").first()).toHaveAttribute("title", /^(Projected|Simulated) · /);
  await table.locator("th button", { hasText: /^Gap(?! %)/ }).first().click();
  await expect(page).toHaveURL(/sort=gap\.(desc|asc)/);
  // Heals and shields for allies has no search, so only Most common lists it.
  await expect(page.getByRole("tab", { name: "Heals and shields for allies" })).toHaveCount(0);
  // Best case (Nico 2026-12-10): the searched builds' items and augments mixed, beside Peak.
  await view.getByRole("button", { name: "Best case" }).click();
  await expect(page).toHaveURL(/builds=best/);
  await expect(page.locator("th:visible", { hasText: "Best case" })).toHaveCount(1);
  await view.getByRole("button", { name: "Most common" }).click();
  await expect(page).toHaveURL(/builds=common/);
  await expect(page.getByRole("tab", { name: "Heals and shields for allies" })).toHaveCount(1);
  await expect(page.getByRole("tab", { name: "Time alive" })).toHaveCount(1);
  await expect(page.locator("td:visible .est-mark")).toHaveCount(0);
  // Switching to another Simulator tab drops the leaderboards' own keys from the address.
  await page.getByRole("tab", { name: "Fight" }).click();
  await expect(page).not.toHaveURL(/builds=|stat=/);
});

test("the old leaderboards page redirects to the Simulator's Leaderboards tab with its view", async ({ page }) => {
  await page.goto("/simulator/leaderboards?tab=taken&builds=common");
  await expect(page).toHaveURL(/\/simulator\?(?=.*tab=leaderboards)(?=.*stat=taken)(?=.*builds=common)/);
  await expect(page.getByRole("tab", { name: "Damage taken" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("group", { name: "Builds" }).getByRole("button", { name: "Most common" })).toHaveAttribute("aria-pressed", "true");
});

test("the Simulator opens in 3D even with the old owner switch's saved 2D pick", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("deeparam-sim-view", "2d"));
  await page.goto("/simulator");
  const toggle = page.getByRole("switch", { name: "Performance mode" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("iframe").first()).toHaveAttribute("src", /^\/embed\/simulator\/full\.html/);
  await toggle.click();
  await expect(page.locator("iframe").first()).toHaveAttribute("src", /^\/embed\/simulator\/index\.html/);
});

test("Performance mode never loads the 3D page or its files first", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("deeparam-sim-fewer-animations", "1"));
  const heavy: string[] = [];
  page.on("request", (r) => {
    if (/\/embed\/simulator\/full|\/assets\/lib\/three-|\.glb/.test(r.url())) heavy.push(r.url());
  });
  await page.goto("/simulator");
  const toggle = page.getByRole("switch", { name: "Performance mode" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("iframe").first()).toHaveAttribute("src", /^\/embed\/simulator\/index\.html/);
  await page.waitForTimeout(1500);
  expect(heavy).toEqual([]);
});

// 2026-12-12: the 3D replay fetched every enemy's model as it opened (a replay is your champion against up to 32
// enemies, one after another): 10 to 40 MB on every visit. Now an enemy's model loads a few seconds before it comes in.
test("the 3D replay loads only the models of the champions who are in the fight soon", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  const trace = JSON.parse(readFileSync("public/embed/simulator/replay-data/traces/Kennen.json", "utf8")) as {
    events: { k: string; t: number; x?: string }[];
  };
  const spawns = trace.events.filter((e) => e.k === "spawn");
  // Kennen, and the enemies who come in during the first 12 s of the fight (a few seconds of play, 6 s ahead, slack).
  const soon = new Set(spawns.filter((e) => e.t <= 12).map((e) => String(e.x).toLowerCase())).size + 1;
  const models: string[] = [];
  page.on("request", (r) => {
    if (/\/assets\/models\/.*\.glb/.test(r.url())) models.push(r.url());
  });
  await page.goto("/simulator#Kennen");
  await expect(page.locator("iframe").first()).toHaveAttribute("src", /^\/embed\/simulator\/full\.html/);
  await page.waitForTimeout(4000);
  expect(models.length).toBeLessThanOrEqual(soon);
});

test("patch history groups by set, recaps list added and removed augments only where a patch has them, and the champion list offers the set", async ({ page }) => {
  // The live patch's set, from the same patch list the pages read
  const patches = readFileSync("../data/cn/history/patches.csv", "utf8").trim().split("\n").slice(1).map((l) => l.split(",")[0]);
  const live = setOf(patches[patches.length - 1]);
  const inSet = patches.filter((p) => setOf(p).name === live.name);
  // A patch that is out but has no stats yet heads the list as Live, in its own set, with no recap link yet
  const schedule = JSON.parse(readFileSync("../data/patch-schedule.json", "utf8")) as PatchSchedule;
  const waiting = awaitingData(schedule, patches[patches.length - 1]);
  await page.goto("/patches");
  await expect(page.locator(".recap-set-head").first()).toContainText(waiting ? setOf(patchVersion(waiting.patch)).name : live.name);
  if (waiting) {
    await expect(page.locator(".recap-row").first()).toContainText(patchName(waiting.patch));
    await expect(page.locator(".recap-row").first()).toContainText("Live");
  }
  await expect(page.locator(".recap-set-head", { hasText: live.name })).toHaveCount(1);
  await expect(page.locator(".recap-set-head", { hasText: "Launch" })).toHaveCount(1);
  await page.locator("a.recap-row").first().click();
  await expect(page.locator(".champ-hero .eyebrow")).toContainText(live.name);
  // Patches 26.21 (35 new augments, 13 removed, per its patch notes) and 26.12 did both; 26.20 did neither.
  await page.goto("/patches/26.21");
  await expect(page.locator("main h2", { hasText: "Augments removed" })).toHaveCount(1);
  await expect(page.locator("main h2", { hasText: "Augments added" })).toHaveCount(1);
  await page.goto("/patches/26.12");
  await expect(page.locator("main h2", { hasText: "Augments added" })).toHaveCount(1);
  await expect(page.locator("main h2", { hasText: "Augments removed" })).toHaveCount(1);
  await page.goto("/patches/26.20");
  await expect(page.locator("main h2", { hasText: /Augments (added|removed)/ })).toHaveCount(0);

  await page.goto("/tier-list");
  const set = page.getByRole("button", { name: /This set/ });
  if (inSet.length > 1)
    await expect(async () => {
      // The quick ranges live inside the patch dropdown, so open it first (picking one closes it again)
      const pick = page.locator(".patch-pick");
      if (!(await pick.evaluate((d) => (d as HTMLDetailsElement).open))) await pick.locator("> summary").click();
      await set.click({ timeout: 1000 });
      await expect(page).toHaveURL(new RegExp(`patches=${inSet[0].replace(".", "\\.")}(,|%2C)`), { timeout: 1000 });
    }).toPass();
  await page.locator(".patch-pick > summary").click();
  await expect(page.locator(".patch-pick-set-head").first()).toContainText(live.name);
});
