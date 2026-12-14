// Before `next build` (npm prebuild/predev): the site releases for the owner page's before/after check
// (lib/release-impact.ts): pull requests merged to main that changed web/, with their UTC day and title, from git.
// Writes src/generated/releases.json (gitignored), merged with src/data/web-releases.json (committed, refreshed with
// `node scripts/releases.mjs --seed`), so a build from a shallow clone still has the history. Never calls GitHub's API.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedFile = join(web, "src", "data", "web-releases.json");
const out = join(web, "src", "generated", "releases.json");
const DAYS = 90;

const git = (args) => execFileSync("git", args, { cwd: web, stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 }).toString();

const since = new Date(Date.now() - DAYS * 86_400_000).toISOString().slice(0, 10);

function fromGit() {
  try {
    // A shallow clone (as builds use) is deepened to the window first; if that fails, what is there is used.
    if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") {
      try {
        git(["fetch", "--quiet", `--shallow-since=${since}`, "origin", "HEAD"]);
      } catch {}
    }
    return git(["log", `--since=${since}`, "--format=%H%x09%cI%x09%s", "HEAD", "--", "."])
      .split("\n")
      .map((l) => l.split("\t"))
      .filter((p) => p.length === 3 && /\(#\d+\)$/.test(p[2]))
      .map(([sha, at, title]) => ({ sha: sha.slice(0, 12), day: new Date(at).toISOString().slice(0, 10), title: title.slice(0, 160) }));
  } catch {
    return [];
  }
}

const seed = existsSync(seedFile) ? JSON.parse(readFileSync(seedFile, "utf8")) : [];
const all = new Map(seed.map((r) => [r.sha, r]));
for (const r of fromGit()) all.set(r.sha, r);
const list = [...all.values()].filter((r) => r.day >= since).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
if (process.argv.includes("--seed")) writeFileSync(seedFile, JSON.stringify(list, null, 0).replace(/},{/g, "},\n{") + "\n");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(list));
console.log(`releases: ${list.length} site releases -> src/generated`);
