// Parity check, phase 1 of the renderer plan: the C++ scene core (renderer/src/scene.cpp) must place
// every unit where the site's replay.js does, every 0.1 s of every fight.
//   cmake -S renderer -B renderer/build && cmake --build renderer/build
//   node renderer/tests/parity_positions.mjs [Champion ...]     (default: every champion)
// Serves simulator/viewer and web/public/assets itself, opens the 2D viewer in Playwright's Chromium,
// and compares ReplayViewer.worldAt with renderer/build/scene_dump. Exits 1 on any difference > 0.01 units.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const VIEWER = path.join(ROOT, "simulator/viewer"), ASSETS = path.join(ROOT, "web/public/assets");
const DATA = path.join(VIEWER, "replay-data");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".webp": "image/webp" };
const allTraces = JSON.parse(await readFile(path.join(DATA, "traces.json"), "utf8"));
const server = createServer(async (req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  // The site serves one trace per champion (web/scripts/sync-embeds.mjs); split traces.json the same way.
  const one = url.match(/^\/embed\/simulator\/replay-data\/traces\/(.+)\.json$/);
  if (one) {
    if (!allTraces[one[1]]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(allTraces[one[1]]));
  }
  const file = url.startsWith("/assets/") ? path.join(ASSETS, url.slice(8)) : url.startsWith("/embed/simulator/") ? path.join(VIEWER, url.slice(17)) : null;
  if (!file || !file.startsWith(ROOT)) { res.writeHead(404); return res.end(); }
  try { const body = await readFile(file); res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/embed/simulator/index.html`;

let champs = process.argv.slice(2);
if (!champs.length) champs = Object.keys(allTraces);
const cpp = JSON.parse(execFileSync(path.join(ROOT, "renderer/build/scene_dump"), [DATA, ...champs], { maxBuffer: 1 << 30 }).toString());

const browser = await chromium.launch();
const page = await browser.newPage();
if (process.env.DEBUG) { page.on("pageerror", (e) => console.log("page error:", e.message)); page.on("response", (r) => { if (r.status() >= 400) console.log(r.status(), r.url()); }); }
let worst = 0, bad = 0, checked = 0;
for (const champ of champs) {
  await page.goto(`${base}?c=${encodeURIComponent(champ)}#${champ}`);  // a new query string: a hash change alone does not reload
  await page.waitForFunction((c) => window.ReplayViewer && window.ReplayViewer.champion() && window.ReplayViewer.champion().id === c, champ, { timeout: 20000 });
  const js = await page.evaluate((times) => times.map((t) => window.ReplayViewer.worldAt(t)), cpp[champ].map((s) => s.t));
  let champWorst = 0;
  cpp[champ].forEach((c, i) => {
    const j = js[i];
    if (!j) { champWorst = Infinity; return; }
    const d = (a, b) => (b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity);
    champWorst = Math.max(champWorst, d(c.me, j.me));
    const uids = new Set([...Object.keys(c.m), ...Object.keys(j.m)]);
    for (const u of uids) champWorst = Math.max(champWorst, c.m[u] && j.m[u] ? d(c.m[u], j.m[u]) : Infinity);
  });
  if (!cpp[champ].length && js.length) champWorst = Infinity;
  checked++;
  worst = Math.max(worst, champWorst);
  if (champWorst > 0.01) { bad++; console.log(`${champ}: off by ${champWorst.toFixed(3)} units`); }
}
await browser.close();
server.close();
console.log(`${checked - bad}/${checked} champions match (worst ${worst.toFixed(4)} units)`);
process.exit(bad ? 1 : 0);
