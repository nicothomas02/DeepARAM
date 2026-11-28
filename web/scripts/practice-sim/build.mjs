// Practice game artifact: inlines the build engine, Team edge maths and the game mechanics (lib/practice-game.ts) into page.html and writes the page, its data
// and sprite sheets to <out>. Run from web/ after dump-data.ts and sprites.py (see README.md):
//   node scripts/practice-sim/build.mjs <data-dir> <out-dir>
import { buildSync } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleEngine } from "../build-engine.mjs";

const here = dirname(fileURLToPath(import.meta.url)), web = join(here, "..", "..");
const [data, out] = process.argv.slice(2);
const teamFit = buildSync({ entryPoints: [join(web, "src", "lib", "team-fit-score.ts")], bundle: true, format: "iife", globalName: "TeamFit", target: "es2020", write: false, legalComments: "none" }).outputFiles[0].text;
const practice = buildSync({ entryPoints: [join(web, "src", "lib", "practice-game.ts")], bundle: true, format: "iife", globalName: "Practice", target: "es2020", write: false, legalComments: "none" }).outputFiles[0].text;
const safe = (js) => js.replace(/<\/script/gi, "<\\/script");
const page = readFileSync(join(here, "page.html"), "utf8")
  .replace("//ENGINE", () => safe(bundleEngine()))
  .replace("//TEAMFIT", () => safe(teamFit))
  .replace("//PRACTICE", () => safe(practice) + (process.env.ENGINE_LABEL ? `\nwindow.PRACTICE_ENGINE_LABEL = ${JSON.stringify(process.env.ENGINE_LABEL)};` : ""));
mkdirSync(join(out, "data"), { recursive: true });
mkdirSync(join(out, "sprites"), { recursive: true });
writeFileSync(join(out, "practice-game.html"), page);
for (const f of ["overlay", "kinds", "picks", "fit", "why", "profiles", "owner"]) copyFileSync(join(data, `${f}.json`), join(out, "data", `${f}.json`));
copyFileSync(join(web, "src", "data", "descriptions.json"), join(out, "data", "desc.json"));
for (const f of ["champs.webp", "augs.webp", "items.webp", "sprites.json"]) copyFileSync(join(data, "sprites", f), join(out, "sprites", f));
console.log("practice game ->", out, Math.round(page.length / 1024), "KB page");
