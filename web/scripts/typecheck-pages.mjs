// Type-checks the plain-script pages the site serves as they are (no build step): each typecheck/<area>.json
// (other than base.json) is one group of pages with its .d.ts of shared globals and data shapes. The scripts stay
// .js, so nothing about how they load changes; tsc reads their JSDoc types. Runs as part of `npm run typecheck`.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(web, "typecheck");
const tsc = join(web, "node_modules", "typescript", "bin", "tsc");
let failed = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "base.json").sort()) {
  try {
    execFileSync(process.execPath, [tsc, "-p", join(dir, f)], { cwd: web, stdio: "inherit" });
    console.log(`typecheck-pages: ${f} ok`);
  } catch {
    failed++;
    console.error(`typecheck-pages: ${f} has type errors (above)`);
  }
}

// Pages whose scripts sit inline in their HTML (the desktop app's UI): each page's inline <script> blocks are copied
// to typecheck/.inline/<page>.js with everything else blanked (newlines kept), so an error's line and column are the
// page's own, and each page is checked as its own program (every page is its own global scope).
const INLINE = [
  { dir: "../apps/desktop/ui", pages: ["index.html", "share.html", "replay.html"], config: "app/app.json", dts: ["app/app.d.ts"] },
  { dir: "../apps/desktop/ui", pages: ["companion.html"], config: "app/companion.json", dts: ["app/app.d.ts", "app/companion.d.ts"] },
  { dir: "public", prefix: "site-", pages: ["duo-check.html"], config: "pages/pages.json", dts: ["pages/pages.d.ts"] },
  { dir: "../dashboard", prefix: "dashboard-", pages: ["coach.html", "played.html"], config: "pages/pages.json", dts: ["pages/pages.d.ts"] },
  { dir: "../tools/fun", prefix: "fun-", pages: ["preview_shell.html", "index.html"], config: "pages/pages.json", dts: ["pages/pages.d.ts"] },
];
const inlineDir = join(dir, ".inline");
mkdirSync(inlineDir, { recursive: true });
for (const group of INLINE) {
  for (const page of group.pages) {
    const html = join(web, group.dir, page);
    const text = readFileSync(html, "utf8");
    let code = text.replace(/[^\n]/g, " ");
    for (const m of text.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script\b[^>]*>/gi)) {
      if (/\ssrc\s*=/i.test(m[1] || "")) continue;
      const at = m.index + m[0].indexOf(">") + 1;
      code = code.slice(0, at) + m[2] + code.slice(at + m[2].length);
    }
    const name = (group.prefix ?? "") + page.replace(/\.html$/, "");
    writeFileSync(join(inlineDir, `${name}.js`), code);
    const cfg = join(inlineDir, `${name}.json`);
    writeFileSync(cfg, JSON.stringify({ extends: `../${group.config}`, files: [...group.dts.map((d) => `../${d}`), `${name}.js`] }, null, 2));
    const shown = relative(web, html);
    try {
      execFileSync(process.execPath, [tsc, "-p", cfg], { cwd: web, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      console.log(`typecheck-pages: ${shown} ok`);
    } catch (e) {
      failed++;
      const out = String(e.stdout || "") + String(e.stderr || "");
      process.stderr.write(out.split(relative(web, join(inlineDir, `${name}.js`))).join(shown));
      console.error(`typecheck-pages: ${shown} has type errors (above)`);
    }
  }
}
process.exit(failed ? 1 : 0);
