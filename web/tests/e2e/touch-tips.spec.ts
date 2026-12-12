import { expect, test, type Locator, type Page } from "@playwright/test";

// 2026-12-11 (Nico: "cursor hover functionality replaced with something similar on mobile/touchscreen"): every hover
// tip opens by touch in one shared bubble (components/TouchTips.tsx), and the mouse keeps its hover tips.

const bubble = (page: Page) => page.locator(".touch-tip");

async function tapSettled(el: Locator) {
  await el.evaluate(async (node) => {
    node.scrollIntoView({ block: "center", behavior: "instant" });
    await document.fonts.ready;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    let last = "",
      same = 0;
    for (let i = 0; i < 120 && same < 5; i++) {
      await frame();
      const r = node.getBoundingClientRect();
      const now = `${r.top},${r.left},${scrollY}`;
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });
  await el.tap();
}

async function inside(page: Page) {
  const box = (await bubble(page).boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vw);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw);
}

test("a tap opens a marker's tip on the screen; a tap outside, a second tap or Escape closes it", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/champions/Ahri");
  await page.waitForLoadState("networkidle");
  const marks = page.locator(".est-mark:visible");
  const first = marks.first();
  const tip = (await first.getAttribute("data-tip"))!;
  await tapSettled(first);
  await expect(bubble(page)).toHaveText(tip);
  await expect(first).toHaveAttribute("aria-describedby", /touch-tip/);
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await inside(page);
  await expect(page).toHaveURL(/\/champions\/Ahri/);
  // One at a time: the next marker's tip replaces it.
  await page.waitForTimeout(400);
  await tapSettled(marks.nth(1));
  await expect(bubble(page)).toHaveCount(1);
  await expect(bubble(page)).toHaveText((await marks.nth(1).getAttribute("data-tip"))!);
  await inside(page);
  // A second tap on it closes it.
  await page.waitForTimeout(400);
  await marks.nth(1).tap();
  await expect(bubble(page)).toHaveCount(0);
  await expect(marks.nth(1)).toHaveAttribute("aria-expanded", "false");
  // A tap outside.
  await page.waitForTimeout(400);
  await tapSettled(first);
  await expect(bubble(page)).toBeVisible();
  await page.locator("h1").first().tap();
  await expect(bubble(page)).toHaveCount(0);
  // Escape.
  await page.waitForTimeout(400);
  await tapSettled(first);
  await expect(bubble(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bubble(page)).toHaveCount(0);
});

test("a tip near the right edge stays on a phone screen, and a marker in a tappable row doesn't open the row", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/tier-list");
  await page.waitForLoadState("networkidle");
  const ds = page.locator("tr button.deepscore:visible").first();
  await tapSettled(ds);
  await expect(bubble(page)).toBeVisible();
  await inside(page);
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/tier-list/);
});

test("a sortable column still sorts on a tap; a long press shows what it means", async ({ page }) => {
  test.skip(test.info().project.name !== "phone");
  await page.goto("/tier-list");
  await page.waitForLoadState("networkidle");
  const head = page.locator("th > button[data-tip]:visible").nth(1);
  await tapSettled(head);
  await expect(head.locator("xpath=..")).toHaveAttribute("aria-sort", /ascending|descending/);
  await expect(bubble(page)).toHaveCount(0);
  const sort = await head.locator("xpath=..").getAttribute("aria-sort");
  const box = (await head.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await page.waitForTimeout(700);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(bubble(page)).toHaveText((await head.getAttribute("data-tip"))!);
  await expect(head.locator("xpath=..")).toHaveAttribute("aria-sort", sort!);
  await inside(page);
});

test("the mouse keeps its hover tips and never sees the touch bubble", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  await page.goto("/champions/Ahri");
  await page.waitForLoadState("networkidle");
  const mark = page.locator("button.est-mark:not(.tip-btn):visible").first();
  await mark.scrollIntoViewIfNeeded();
  await mark.hover();
  const after = await mark.evaluate((el) => getComputedStyle(el, "::after").content);
  expect(after).toContain(((await mark.getAttribute("data-tip")) ?? "").slice(0, 10));
  await mark.click();
  await expect(bubble(page)).toHaveCount(0);
});
