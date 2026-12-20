// Site check in a real browser, without Claude (Nico 2026-12-19; the browser half of tools/ci/site_check.py).
// Opens the main pages plus a rotating sample of sitemap pages on the live Worker at phone (390 px) and desktop
// (1280 px) width and lists, per page: uncaught script errors, the page's own pictures, scripts, styles or fonts that
// fail to load, and pages wider than the screen (sideways scrolling). Visitor-only: it clicks and submits nothing.
//
// Usage (from web/, after npm ci and `npx playwright install chromium`): node ../tools/ci/site_browser_check.mjs [--out f]
// Exit 1 when anything was found. SAMPLE=<n> sets how many extra sitemap pages (default 24).
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const SITE = process.env.SITE || "https://deeparam.nico-ac-thomas.workers.dev";
const PUBLIC = "https://deeparam.com";
const MAIN = ["/", "/tier-list", "/champions", "/champions/Ahri", "/simulator", "/kitchen", "/calculators", "/patches", "/pbe", "/info", "/methodology", "/answers"];
const SAMPLE = Number(process.env.SAMPLE || 24);
const WIDTHS = [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
];
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "";

// Playwright comes from the folder it is run in (web/node_modules in CI), not from this file's folder.
const need = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = need("@playwright/test"));
} catch {
  ({ chromium } = need("playwright"));
}

// The same day picks the same sample, so a rerun checks the same pages; across days every page comes up.
function sample(paths, n) {
  let seed = Math.floor(Date.now() / 86400000);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pool = paths.filter((p) => !MAIN.includes(p));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

const xml = await (await fetch(`${SITE}/sitemap.xml`)).text();
const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim().replace(PUBLIC, "") || "/").filter((p) => p.startsWith("/"));
const pages = [...MAIN, ...sample(paths, SAMPLE)];

const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
const problems = [];
const host = new URL(SITE).host;
for (const vp of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  for (const p of pages) {
    const page = await ctx.newPage();
    const found = new Set();
    page.on("pageerror", (e) => found.add(`script error: ${String(e.message).split("\n")[0].slice(0, 120)}`));
    page.on("response", (r) => {
      const t = r.request().resourceType();
      if (r.status() >= 400 && ["image", "script", "stylesheet", "font", "media"].includes(t) && new URL(r.url()).host === host) {
        found.add(`${t} answered ${r.status()}: ${new URL(r.url()).pathname.slice(0, 100)}`);
      }
    });
    try {
      const res = await page.goto(SITE + p, { waitUntil: "load", timeout: 60000 });
      if (!res || res.status() !== 200) found.add(`page answered ${res ? res.status() : "nothing"}`);
      await page.waitForTimeout(1500);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 8) found.add(`page is ${wide} px wider than the screen (sideways scrolling)`);
    } catch (e) {
      found.add(`did not load: ${String(e.message).split("\n")[0].slice(0, 100)}`);
    }
    for (const f of found) problems.push(`${p} (${vp.name}): ${f}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();

console.log(`Opened ${pages.length} pages at ${WIDTHS.map((w) => w.width + " px").join(" and ")}: ${problems.length} problem(s).`);
for (const p of problems) console.log(`::error::${p}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Browser check: ${pages.length} pages at phone and desktop width\n\n${problems.map((p) => `- ${p}`).join("\n")}\n\n`);
}
if (out && problems.length) fs.appendFileSync(out, problems.join("\n") + "\n");
process.exit(problems.length ? 1 : 0);
