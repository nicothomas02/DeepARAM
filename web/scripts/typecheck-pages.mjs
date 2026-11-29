// Type-checks the plain-script pages the site serves as they are (no build step): each typecheck/<area>.json
// (other than base.json) is one group of pages with its .d.ts of shared globals and data shapes. The scripts stay
// .js, so nothing about how they load changes; tsc reads their JSDoc types. Runs as part of `npm run typecheck`.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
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
process.exit(failed ? 1 : 0);
