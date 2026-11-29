import { expect, test } from "@playwright/test";

// After a deploy: each main page of the live site loads with its real content (not only the page shell
// or the champion list), throws no script errors, loads every file it asks for from the site, and gets
// a full-page screenshot for the run's artifact.
const PAGES: { path: string; name: string; content: string; min: number }[] = [
  { path: "/", name: "home", content: "a[href^='/champions/']", min: 10 },
  { path: "/tier-list", name: "tier-list", content: "a[href^='/champions/']", min: 30 },
  { path: "/champions/Ahri", name: "champion-ahri", content: "img[src*='/img/item/']", min: 10 },
  { path: "/simulator", name: "simulator", content: "iframe[src*='/embed/simulator/']", min: 1 },
  { path: "/patches", name: "patches", content: "main", min: 1 },
  { path: "/calculators", name: "calculators", content: "main", min: 1 },
];

// Files a page looks for first and does without (see tests/e2e/pages.spec.ts).
const OPTIONAL = /^\/embed\/(dashboard\/(data|api)\/|simulator\/replay-data\/(sprites\.webp|models\/|sounds\/))/;

for (const { path, name, content, min } of PAGES) {
  test(`${path} works after the deploy`, async ({ page }, info) => {
    const problems: string[] = [];
    const host = new URL(info.project.use.baseURL!).host;
    page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
    page.on("requestfailed", (r) => {
      const url = new URL(r.url());
      if (url.host === host && !OPTIONAL.test(url.pathname)) problems.push(`failed ${url.pathname} (${r.failure()?.errorText})`);
    });
    page.on("response", (r) => {
      const url = new URL(r.url());
      if (url.host === host && r.status() >= 400 && !OPTIONAL.test(url.pathname)) problems.push(`${r.status()} ${url.pathname}`);
    });
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    expect(res?.status(), "page status").toBe(200);
    await page.waitForLoadState("load");
    await expect(page.locator("header").first()).toBeVisible();
    await expect.poll(() => page.locator(content).count(), { message: `${content} on the page`, timeout: 15_000 }).toBeGreaterThanOrEqual(min);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(`${name}-${info.project.name}.png`), fullPage: true });
    expect(problems).toEqual([]);
  });
}
