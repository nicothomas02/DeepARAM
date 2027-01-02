#!/usr/bin/env node
// After-game screen review (Nico 2026-12-03: catch small UI issues without him pointing them out). Plays each of the
// owner's recorded games back into the real companion page (the recordings the replay window shows: screens.jsonl,
// what the app drew, and shown.jsonl, what it meant), and at each moment that matters (an augment offer, a reroll, a
// pick, a buy, a death, champion select, the review) it:
//   - saves a picture of the screen (what a person reviewing later looks at),
//   - runs ui-checks.js: parts of the screen that disagree, junk values, empty cards, readability (possible issues
//     included, Nico: "even if it's false positive"),
//   - lets a pretend player read only what's on screen and decide, then compares that with what the app meant.
// Writes <out>/<game>/review.json, player.md (the pretend player's game, in words) and the pictures, plus one line
// per finding in <out>/flags.jsonl, for the weekly review and the test-case miner.
//
// NEVER DURING A GAME (Nico 2026-12-03: "make sure in-game isn't impacted besides death timer and before/after
// match"): it refuses to start while League runs, checks again before every game and every 10 moments, and stops the
// moment League starts; it runs at below-normal priority with one headless browser tab. Nothing here talks to the app
// or the game.
//
//   node apps/desktop/tools/ui-review.mjs [--offers <dir>] [--out <dir>] [--days 14] [--max 10] [--force] [--game <id>] [--live-data]
//   ... --play    only the pretend player that buys just what the screen says (played.md), no screenshots: for many games
//   node apps/desktop/tools/ui-review.mjs --site [--out <dir>]      the live site's main pages at desktop and phone size, and in the app's window
//
// Needs playwright-core (or playwright) resolvable from here or from DEEPARAM_PLAYWRIGHT (a node_modules folder). On
// Windows it drives the installed Microsoft Edge, so nothing is downloaded.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const UI = resolve(HERE, "../ui");
const SITE = "https://deeparam.com";
// Where the companion's site files come from, in order: web/public in this checkout (icons and item art are committed;
// data/ exists only after a site build), then the site itself, read by the review (not the page) from each origin in
// turn: DEEPARAM_SITE_ORIGIN first when set, then deeparam.com, then the Worker's workers.dev address. GitHub's runners
// are blocked by deeparam.com's bot protection (2026-12-04: every replayed screen said "No build for this champion
// yet"); the workers.dev address serves the same production version without it (as deploy-watch.yml uses).
// --live-data skips the checkout.
const MIRROR = "https://deeparam.nico-ac-thomas.workers.dev";
const ORIGINS = [...new Set([process.env.DEEPARAM_SITE_ORIGIN, SITE, MIRROR].filter(Boolean).map((o) => o.replace(/\/+$/, "")))];
const PUBLIC = resolve(HERE, "../../../web/public");
const APP = "http://app.test";
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(`--${name}`);
const localSite = (pathname) => {
  if (flag("live-data")) return null;
  const f = resolve(PUBLIC, decodeURIComponent(pathname).replace(/^\/+/, ""));
  return f.startsWith(PUBLIC + sep) && existsSync(f) && statSync(f).isFile() ? f : null;
};
const MIME = { html: "text/html", js: "text/javascript", json: "application/json", woff2: "font/woff2", png: "image/png", webp: "image/webp", svg: "image/svg+xml", jpg: "image/jpeg" };
const mime = (p) => MIME[/\.(\w+)$/.exec(p)?.[1]?.toLowerCase() ?? ""] ?? "application/octet-stream";
const WIN = process.platform === "win32";
const offersDir = opt("offers", WIN ? join(process.env.APPDATA ?? "", "com.deeparam.app", "offers") : join(os.homedir(), ".local/share/com.deeparam.app/offers"));
const outDir = resolve(opt("out", WIN ? join(process.env.LOCALAPPDATA ?? "", "DeepARAM", "ui-review") : join(os.homedir(), "deeparam-ui-review")));

// ---- never in a game
function leagueRunning() {
  try {
    if (WIN) {
      const out = execFileSync("tasklist", ["/FI", "IMAGENAME eq League of Legends.exe", "/NH", "/FO", "CSV"], { encoding: "utf8", windowsHide: true });
      return /League of Legends\.exe/i.test(out);
    }
    const out = execFileSync("ps", ["-A", "-o", "comm="], { encoding: "utf8" });
    return /League of Legends/i.test(out);
  } catch { return false; }
}
class InGame extends Error {}
const guard = () => { if (leagueRunning()) throw new InGame("League is running: stopping, the review waits for the next run"); };

function loadPlaywright() {
  const roots = [process.env.DEEPARAM_PLAYWRIGHT, HERE, resolve(HERE, "../../../web/node_modules"), process.cwd()].filter(Boolean);
  for (const root of roots) for (const name of ["playwright-core", "playwright"]) {
    try { return createRequire(pathToFileURL(join(root, "x.js")).href)(name); } catch {}
  }
  throw new Error("playwright-core not found: npm i playwright-core in a folder and set DEEPARAM_PLAYWRIGHT to its node_modules");
}

const readLines = (p) => (existsSync(p) ? readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) : []);
const hms = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

async function openPage(browser, { owner, width, height, companion = false }) {
  const page = await browser.newPage({ viewport: { width, height }, timezoneId: "America/New_York", locale: "en-US" }); // as Nico sees it (a cloud run is UTC)
  const errors = [];
  const dataErrors = new Set(); // site data the page asked for and didn't get: its screens can't show real advice
  page.on("pageerror", (e) => errors.push(e.message));
  if (companion) {
    page.on("requestfailed", (q) => { if (q.url().startsWith(`${SITE}/data/`)) dataErrors.add(`${new URL(q.url()).pathname}: ${q.failure()?.errorText ?? "failed"}`); });
    page.on("response", (r) => {
      const u = r.url();
      if (!u.startsWith(`${SITE}/data/`)) return;
      const bad = r.status() >= 400 ? `HTTP ${r.status()}` : /html/i.test(r.headers()["content-type"] ?? "") ? "got a web page (blocked?)" : null;
      if (bad) dataErrors.add(`${new URL(u).pathname}: ${bad}`);
    });
    await page.route(`${SITE}/**`, async (r) => {
      const u = new URL(r.request().url());
      const f = localSite(u.pathname);
      if (!f) {
        for (const origin of ORIGINS) {
          const res = await r.fetch({ url: origin + u.pathname + u.search, timeout: 30000 }).catch(() => null);
          const type = res?.headers()["content-type"] ?? "";
          if (!res?.ok() || (u.pathname.endsWith(".json") && /html/i.test(type))) continue; // a block page isn't data
          return r.fulfill({ response: res, headers: { ...res.headers(), "access-control-allow-origin": "*" } });
        }
        return r.abort("failed");
      }
      return r.fulfill({ status: 200, body: readFileSync(f), contentType: mime(f), headers: { "access-control-allow-origin": "*" } });
    });
  }
  // The app's own page files from this checkout (the version being reviewed).
  await page.route(`${APP}/**`, (r) => {
    const p = decodeURIComponent(new URL(r.request().url()).pathname).replace(/^\/+/, "");
    const f = join(UI, p);
    if (!f.startsWith(UI) || !existsSync(f)) return r.fulfill({ status: 404, body: "" });
    return r.fulfill({ status: 200, body: readFileSync(f), contentType: mime(p) });
  });
  if (owner) await page.addInitScript(() => { window.DEEPARAM_OWNER = true; });
  // what today's page logs as meant (companion logShown, replay only), per kind, from the call just played
  await page.addInitScript(() => { window.__deepNow = {}; window.__deepShown = (v) => { window.__deepNow[v.kind] = v; }; });
  return { page, errors, dataErrors };
}
const settle = async (page) => { await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(200); };
const addChecks = (page) => page.addScriptTag({ path: join(UI, "ui-checks.js") });

// ---- one recorded game
async function reviewGame(browser, id, names, recipes) {
  const dir = join(offersDir, id);
  const lines = readLines(join(dir, "screens.jsonl"));
  const shown = readLines(join(dir, "shown.jsonl"));
  if (!lines.length) return null;
  const out = join(outDir, id);
  mkdirSync(out, { recursive: true });
  // --play: only the pretend player's run of the game, no screenshots (many games at once)
  if (flag("play")) {
    const played = await followGame(browser, lines, recipes);
    const who = lines.map((l) => /^window\.showGame\((.*)\)\s*$/.exec(l.js)?.[1]).filter(Boolean).map((j) => JSON.parse(j).champ).find(Boolean) ?? "";
    for (const f of played.findings) appendFileSync(join(outDir, "flags.jsonl"), JSON.stringify({ game: id, champ: who, what: "pretend player", ...f }) + "\n");
    writeFileSync(join(out, "played.md"), `# ${who} · game ${id}: buying only what the screen says\n\n${played.story.join("\n")}\n`);
    return { champ: who, moments: [], played: played.findings, dataErrors: [] };
  }
  const { page, errors, dataErrors } = await openPage(browser, { owner: true, width: 420, height: 680, companion: true }); // the companion's own window size
  await page.goto(`${APP}/companion.html?replay`);
  await addChecks(page);
  const moments = [];
  const story = [];
  let prev = null, champ = "", n = 0;
  // A moment worth a look: the call changes what a player would do or see.
  const worth = (l, i) => {
    const f = /^window\.(\w+)/.exec(l.js)?.[1] ?? (/showOffer\(\[(\d)/.test(l.js) ? "showOffer" : /autoTaken|hudTaken/.exec(l.js)?.[0]);
    if (!f) return null;
    if (f === "showOffer") return /showOffer\(\[\d/.test(l.js) ? "offer" : null;
    if (f === "autoTaken" || f === "hudTaken") return "pick";
    if (f === "showReview") return "review";
    if (f === "showOver") return "game over";
    if (f === "showPick") return /^window\.showPick/.test(lines[i + 1]?.js ?? "") ? null : "champion select";
    if (f === "showGame") {
      const g = JSON.parse(/showGame\((.*)\)\s*$/.exec(l.js)?.[1] ?? "null");
      if (!g) return null;
      champ = g.champ ?? champ;
      const why = !prev ? "game start" : g.dead !== prev.dead ? (g.dead ? "dead" : "respawn") : JSON.stringify(g.items) !== JSON.stringify(prev.items) ? "bought" : g.level !== prev.level && [7, 11, 15].includes(g.level) ? `level ${g.level}` : null;
      prev = g;
      return why;
    }
    return null;
  };
  for (let i = 0; i < lines.length; i++) {
    try { await page.evaluate((js) => { window.__deepNow = {}; try { (0, eval)(js); } catch {} }, lines[i].js); } catch {}
    const what = worth(lines[i], i);
    if (!what) continue;
    if (++n % 10 === 0) guard();
    await settle(page);
    const t = lines[i].t;
    const gameT = (/"t":(\d+(?:\.\d+)?)/.exec(lines[i].js) ?? [])[1];
    const label = `${String(moments.length + 1).padStart(2, "0")}-${what.replace(/\W+/g, "-")}`;
    const res = await page.evaluate(() => ({ findings: window.DeepUiChecks.check(), read: window.DeepUiChecks.readAsPlayer(), now: window.__deepNow ?? {} }));
    // what the screen tells him to buy, against his gold and six slots
    const g = /^window\.showGame\((.*)\)\s*$/.exec(lines[i].js);
    if (g) {
      const s = await page.evaluate(([g, r]) => (r ? window.DeepUiChecks.shop(JSON.parse(g), r) : null), [g[1], recipes]);
      if (s) { res.findings.push(...s.findings); res.read.said.push(...s.said); }
    }
    // What the app meant then: the last line it logged before the next call redrew the screen. It logs a line only when
    // something changed, so an older line still holds. Lines of a later call are another screen: in a quick reroll the
    // next offer comes half a second later, and its card was reported missing from this one (Volibear 2027-01-02).
    const kind = what === "offer" ? "augs" : "items";
    const until = lines.slice(i + 1).find((l) => l.t > t && /showGame|showOffer|autoTaken|hudTaken/.test(l.js.slice(0, 60)))?.t ?? Infinity;
    const last = shown.filter((s) => s.shown?.kind === kind && s.t <= until).at(-1)?.shown ?? null;
    const offered = what === "offer" ? JSON.parse(/showOffer\((\[[\d,\s]*\])/.exec(lines[i].js)?.[1] ?? "[]") : null;
    const meant = last && offered && [...last.offer].sort().join() !== [...offered].sort().join() ? null : last;
    const mismatch = meant ? await page.evaluate(([r, m, nm]) => window.DeepUiChecks.compare(r, m, (id) => nm[id] ?? `#${id}`), [res.read, meant, names]) : [];
    // What today's page means at this moment (its own shown line in the replay): a screen that says something else is
    // a real bug, today. The recorded line (the app at the time) can differ because the engine or data changed since.
    const now = res.now[kind] ?? null;
    const nowMismatch = now ? await page.evaluate(([r, m, nm]) => window.DeepUiChecks.compare(r, m, (id) => nm[id] ?? `#${id}`), [res.read, now, names]) : [];
    for (const m of nowMismatch) res.findings.push({ rule: "player-vs-app", level: "error", text: `${m} (today's page contradicts itself)` });
    for (const m of mismatch) if (!nowMismatch.includes(m)) res.findings.push({ rule: "app-changed", level: "warn", text: `${m.replace(/^The app meant/, "In the game the app meant")}; today's app says otherwise (engine or data changed since)` });
    await page.screenshot({ path: join(out, `${label}.png`) });
    moments.push({ i, t, gameTime: gameT ? Number(gameT) : null, what, png: `${label}.png`, said: res.read.said, cards: res.read.cards, line: res.read.line, meant, findings: res.findings });
    story.push(`- ${gameT ? clock(Number(gameT)) : hms(t)} ${what}: ${res.read.said.join("; ") || "(nothing to do)"}${res.findings.length ? `  \n  ⚑ ${res.findings.map((f) => `${f.level}: ${f.text}`).join("  \n  ⚑ ")}` : ""}`);
    for (const f of res.findings) appendFileSync(join(outDir, "flags.jsonl"), JSON.stringify({ game: id, champ, t, what, png: join(id, `${label}.png`), ...f }) + "\n");
  }
  await page.close();
  const played = await followGame(browser, lines, recipes);
  for (const f of played.findings) appendFileSync(join(outDir, "flags.jsonl"), JSON.stringify({ game: id, champ, what: "pretend player", ...f }) + "\n");
  if (played.story.length) story.push("\n## The same game, buying only what the screen says\n", ...played.story);
  // A review that couldn't load the site's data shows "No build" everywhere: say so loudly instead of passing quietly.
  const missing = [...dataErrors];
  if (missing.length) {
    const f = { rule: "review-data", level: "error", text: `This review couldn't load the site's data (${missing.slice(0, 4).join("; ")}${missing.length > 4 ? "; ..." : ""}), so its screens don't show the real advice` };
    appendFileSync(join(outDir, "flags.jsonl"), JSON.stringify({ game: id, champ, what: "setup", ...f }) + "\n");
    story.unshift(`- ⚑ ${f.level}: ${f.text}`);
  }
  const review = { game: id, champ, reviewedAt: new Date().toISOString(), moments, played: played.findings, scriptErrors: errors, dataErrors: missing };
  writeFileSync(join(out, "review.json"), JSON.stringify(review, null, 1));
  writeFileSync(join(out, "player.md"), `# ${champ} · game ${id}\n\nA pretend player reading only what the companion showed, moment by moment.\n\n${story.join("\n")}\n${errors.length ? `\nScript errors: ${errors.join("; ")}\n` : ""}`);
  return review;
}

// ---- the same game, played by someone who only does what the screen says (Nico 2026-12-22: "having a thread pretend to
// use app as a player relying on app to make decisions"): the recorded deaths, levels, enemies and gold income, but the
// inventory is only what the companion told them to buy. Bugs that your own shopping hides show up here: gold with
// nothing to spend it on, an item bought on the app's word and then sold on its word, a part that can't fit.
async function followGame(browser, lines, recipes) {
  const none = { findings: [], story: [] };
  // the game's calls in order: its snapshots, and what carries your augments (offers and picks) between them
  const steps = lines.flatMap(({ js }) => {
    const g = /^window\.showGame\((.*)\)\s*$/.exec(js)?.[1];
    if (g) return [{ game: JSON.parse(g) }];
    return /\b(showReview|showOver|whatMattered|setResult|eogPicks)\b/.test(js.slice(0, 60)) ? [] : [{ js }];
  });
  const first = steps.find((s) => s.game)?.game;
  if (!recipes || !first) return none;
  guard();
  const { page } = await openPage(browser, { owner: true, width: 420, height: 680, companion: true });
  await page.goto(`${APP}/companion.html?replay`);
  await addChecks(page);
  // the first screen loads the data; after that each screen draws in the same tick
  await page.evaluate((g) => window.showGame(g), first);
  await page.locator("#items .path").first().waitFor({ timeout: 30_000 }).catch(() => {});
  await settle(page);
  await page.evaluate((recipes) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const base = (id) => (id === 220000 || id === 220013 ? id : id % 10000), cost = (id) => recipes[base(id)]?.[1] ?? 0;
    // What the recorded player earned between two snapshots: the change in their gold, plus what they paid for what
    // they bought (less the parts it used up), minus what a sale gave back (70%, or all of it when it was an undo).
    const income = (a, b) => {
      const gone = a.items.map(base), got = [];
      for (const i of b.items.map(base)) { const j = gone.indexOf(i); if (j >= 0) gone.splice(j, 1); else got.push(i); }
      const use = (id) => { for (const c of recipes[id]?.[2] ?? []) { const j = gone.indexOf(c); if (j >= 0) { paid -= cost(c); gone.splice(j, 1); } else use(c); } };
      let paid = 0;
      for (const id of got) { paid += cost(id); use(id); }
      for (const e of b.elixirs ?? []) if (!(a.elixirs ?? []).includes(e)) paid += cost(e);
      const lost = gone.reduce((sum, id) => sum + cost(id), 0), change = b.gold - a.gold + paid;
      return Math.max(0, Math.min(1500, change >= lost - 1 ? change - lost : change - Math.round(lost * 0.7)));
    };
    let prev = null, respawned = -1e9, inv = [], earned = 0, spent = 0, elixirs = [], visit = null;
    const visits = (window.__visits = []);
    window.__follow = async (steps) => {
      for (const { game: o, js } of steps) {
        if (js) { try { (0, eval)(js); } catch {} continue; }
        if (prev && o.t < prev.t - 5) { prev = null; inv = []; earned = spent = 0; elixirs = []; visit = null; visits.length = 0; respawned = -1e9; }
        earned += prev ? income(prev, o) : o.gold;
        if (prev?.dead && !o.dead) respawned = o.t;
        prev = o;
        // the shop: dead, just respawned (companion shopOpen) or the start of the game
        const open = o.dead || (o.t >= respawned && o.t - respawned <= 25) || o.t < 40;
        if (!open) { visit = null; continue; }
        if (!visit) visits.push((visit = { t: o.t, did: [], findings: [], gold: 0, inv: [] }));
        for (let step = 0; step < 8; step++) {
          const g = { ...o, items: [...inv], gold: earned - spent, elixirs: elixirs.filter((e) => e.until > o.t).map((e) => e.id) };
          delete g.stats; // the stat sheet belongs to the items he really had
          window.showGame(g);
          await wait(5);
          const s = window.DeepUiChecks.shop(g, recipes);
          visit.findings.push(...s.findings);
          visit.did.push(...s.did);
          for (const d of s.did) if (d.do === "buy" && d.id >= 2138 && d.id <= 2140) elixirs.push({ id: d.id, until: o.t + 180 });
          inv = s.inv;
          spent = earned - s.gold;
          visit.gold = Math.round(s.gold);
          visit.inv = [...inv];
          if (!s.did.length) break;
        }
      }
    };
  }, recipes);
  // a few seconds of replay at a time, with a look for League between them (never during a game)
  for (let i = 0; i < steps.length; i += 40) {
    guard();
    await page.evaluate((batch) => window.__follow(batch), steps.slice(i, i + 40));
  }
  const visits = await page.evaluate(() => window.__visits);
  await page.close();
  const nm = (id) => (id === 220000 ? "Stat Bonus" : recipes[id]?.[0] ?? `#${id}`);
  // one line per rule: the first time it happened and how often
  const seen = new Map();
  const flagAt = (v, rule, level, text) => { const f = seen.get(rule); if (f) f.n++; else seen.set(rule, { rule, level, text: `${clock(v.t)}: ${text}`, n: 1 }); };
  const boughtAt = new Map();
  for (const v of visits) {
    for (const f of v.findings) flagAt(v, `played-${f.rule}`, f.level, f.text);
    for (const d of v.did) {
      if (d.do === "buy") boughtAt.set(d.id, v.t);
      // a starter is meant to go once the slots fill up
      else if (boughtAt.has(d.id) && boughtAt.get(d.id) > 120) flagAt(v, "played-buy-then-sell", "flag", `the app has them sell ${nm(d.id)}, which it had them buy at ${clock(boughtAt.get(d.id))}`);
    }
    if (v.gold >= 1500 && v.t > 200) flagAt(v, "played-idle-gold", "flag", `they leave the shop with ${v.gold} gold: the screen has nothing more to buy (${v.inv.map(nm).join(", ")})`);
  }
  return {
    findings: [...seen.values()].map(({ n, ...f }) => ({ ...f, text: n > 1 ? `${f.text} (${n} times this game)` : f.text })),
    story: visits.map((v) => ({ ...v, findings: [...new Map(v.findings.map((f) => [f.text, f])).values()] })).filter((v) => v.did.length || v.findings.length).map((v) => `- ${clock(v.t)}: ${v.did.map((d) => `${d.do} ${nm(d.id)}`).join(", ") || "nothing"} (${v.gold} gold left)${v.findings.length ? `  \n  ⚑ ${v.findings.map((f) => f.text).join("  \n  ⚑ ")}` : ""}`),
  };
}

// ---- the live site, for the weekly fresh-eyes pass
const SITE_PAGES = ["/", "/tier-list", "/tier-list?tab=augments", "/tier-list?tab=items", "/simulator", "/pbe", "/info", "/kitchen", "/calculators", "/champions/Ahri", "/champions/Yunara", "/champions/Braum", "/patches", "/methodology"];
async function reviewSite(browser) {
  const day = new Date().toISOString().slice(0, 10);
  const out = join(outDir, `site-${day}`);
  mkdirSync(out, { recursive: true });
  const all = [];
  // "app": the desktop app's window (1360x860), with the mark its page script puts on the site
  for (const [size, w, h] of [["desktop", 1440, 900], ["phone", 390, 844], ["app", 1360, 860]]) {
    for (const path of SITE_PAGES) {
      const { page, errors } = await openPage(browser, { owner: false, width: w, height: h });
      if (size === "app") await page.addInitScript(() => {
        const mark = () => { if (document.documentElement) document.documentElement.dataset.app = "windows"; return !!document.documentElement; };
        if (!mark()) new MutationObserver((_, o) => { if (mark()) o.disconnect(); }).observe(document, { childList: true });
      });
      await page.goto(SITE + path, { waitUntil: "load", timeout: 60000 }).catch(() => {});
      await settle(page);
      await page.waitForTimeout(1200);
      await addChecks(page);
      const findings = await page.evaluate(() => window.DeepUiChecks.check()).catch((e) => [{ rule: "check-failed", level: "warn", text: String(e) }]);
      const name = `${size}-${path.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home"}.png`;
      await page.screenshot({ path: join(out, name), fullPage: true }).catch(() => {});
      for (const e of errors) findings.push({ rule: "script-error", level: "error", text: e });
      all.push({ path, size, png: name, findings });
      for (const f of findings) appendFileSync(join(outDir, "flags.jsonl"), JSON.stringify({ site: path, size, png: join(`site-${day}`, name), ...f }) + "\n");
      await page.close();
    }
  }
  writeFileSync(join(out, "review.json"), JSON.stringify(all, null, 1));
  return all;
}

async function main() {
  guard();
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch(WIN ? { channel: "msedge", headless: true } : process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  mkdirSync(outDir, { recursive: true });
  try {
    if (flag("site")) {
      const all = await reviewSite(browser);
      console.log(`site: ${all.length} pages, ${all.reduce((t, p) => t + p.findings.length, 0)} findings -> ${outDir}`);
      return;
    }
    const days = Number(opt("days", "14")), max = Number(opt("max", "10")), only = opt("game", null);
    const ids = (only ? [only] : readdirSync(offersDir).filter((d) => /^\d+$/.test(d) || d === "current"))
      .filter((d) => d !== "current" && existsSync(join(offersDir, d, "screens.jsonl")))
      .map((d) => ({ d, at: statSync(join(offersDir, d, "screens.jsonl")).mtimeMs }))
      .filter((g) => only || Date.now() - g.at < days * 864e5)
      .filter((g) => flag("force") || only || !existsSync(join(outDir, g.d, "review.json")))
      .sort((a, b) => b.at - a.at).slice(0, max);
    if (!ids.length) { console.log("ui-review: no new games to review"); return; }
    const local = localSite("/data/augment-picks.json");
    let picks = local ? JSON.parse(readFileSync(local, "utf8")) : null;
    for (const origin of ORIGINS) {
      if (picks) break;
      picks = await fetch(`${origin}/data/augment-picks.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    picks ??= { augments: {} };
    // item prices and parts, for the shop checks
    const localKinds = localSite("/data/damage-types.json");
    let kinds = localKinds ? JSON.parse(readFileSync(localKinds, "utf8")) : null;
    for (const origin of ORIGINS) {
      if (kinds) break;
      kinds = await fetch(`${origin}/data/damage-types.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    if (!kinds?.recipes) console.log("ui-review: no item prices, so the shop checks are skipped");
    // An augment without ranking data (King Me) is only in the full name list, which the page falls back to as well
    // (companion.html allNames): without it the review called King Me "#1337" and reported a screen error.
    const localNames = localSite("/data/game-names.json");
    let allNames = localNames ? JSON.parse(readFileSync(localNames, "utf8")) : null;
    for (const origin of ORIGINS) {
      if (allNames) break;
      allNames = await fetch(`${origin}/data/game-names.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    const names = { ...(allNames?.augments ?? {}), ...Object.fromEntries(Object.entries(picks.augments ?? {}).map(([k, v]) => [k, v[0]])) };
    for (const { d } of ids) {
      guard();
      const r = await reviewGame(browser, d, names, kinds?.recipes ?? null);
      if (!r) continue;
      const f = r.moments.flatMap((m) => m.findings);
      console.log(`ui-review: ${d} ${r.champ}: ${r.moments.length} moments, ${f.filter((x) => x.level === "error").length} errors, ${f.filter((x) => x.level === "warn").length} warnings, ${f.filter((x) => x.level === "flag").length} possible issues${r.dataErrors.length ? `; SITE DATA MISSING: ${r.dataErrors.join("; ")}` : ""}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  if (e instanceof InGame) { console.log(`ui-review: ${e.message}`); process.exit(0); }
  console.error(e);
  process.exit(1);
});
