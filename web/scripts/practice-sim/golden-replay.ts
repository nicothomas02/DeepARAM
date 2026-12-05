/**
 * Engine parity check for a new engine build (the native C++ app rebuild, Nico 2026-11-29: "Make sure everything
 * impacted by app change is properly adjusting like app replay/practice simulator"). Replays a self-play corpus
 * (ENGINE_SELFPLAY_GOLDEN=<folder> on tests/unit/engine-selfplay.test.ts: data.json + calls.jsonl) and diffs every
 * output against the one recorded.
 *
 *   npx vite-node --config vitest.config.ts scripts/practice-sim/golden-replay.ts <folder>              # this TS engine
 *   npx vite-node --config vitest.config.ts scripts/practice-sim/golden-replay.ts <folder> --cmd "<exe> [args]"
 *
 * --cmd: another engine as a program. It is started once with `--data <folder>/data.json --in <calls> --out <outputs>`
 * appended; <calls> holds one JSON line per call ({"fn", "args"}, in recorded order, since plan() sets the pull table
 * that later calls read), and it must write one JSON line per call to <outputs>: the output, or {"error": "..."}.
 * (Files, not pipes: a large answer through a pipe arrived cut and interleaved.) Functions: rankPicks(allies, options),
 * teamEdge(team), rankAugments(champ, taken, opts), rerollAdvice(ranked, offered, taken, opts), plan(champ id, game,
 * taken), each with the data.json inputs (champs, kinds, picks, fit) as the TS engine takes them.
 *
 * Numbers match within 1e-9 (relative). Exit code 1 on any mismatch, so a switch to the new engine can wait on it.
 * Writes <folder>/parity.json: per function, calls and matches, and up to 20 mismatches with the path that differs.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import * as E from "@/lib/engine/build-engine";
import { rankPicks, teamEdge } from "@/lib/team-fit-score";

const dir = process.argv[2];
if (!dir) throw new Error("usage: golden-replay.ts <folder> [--cmd \"<exe> [args]\"]");
const cmdAt = process.argv.indexOf("--cmd");
const cmd = cmdAt > 0 ? process.argv[cmdAt + 1] : null;
const data = JSON.parse(readFileSync(join(dir, "data.json"), "utf8"));
const calls: { fn: string; args: Record<string, never>; out: unknown }[] = readFileSync(join(dir, "calls.jsonl"), "utf8")
  .split("\n").filter(Boolean).map((l) => JSON.parse(l));
const champ = new Map((data.champs as { id: string }[]).map((c) => [c.id, c]));

function runTs(c: { fn: string; args: Record<string, never> }): unknown {
  const a = c.args;
  switch (c.fn) {
    case "rankPicks": return rankPicks(data.fit, a.allies, a.options);
    case "teamEdge": return teamEdge(data.fit, a.team);
    case "rankAugments": return E.rankAugments(data.picks, a.champ, a.taken, a.opts);
    case "rerollAdvice": return E.rerollAdvice(data.picks, a.ranked, a.offered, a.taken, a.opts);
    case "plan": return E.plan({ champ: champ.get(a.champ) as never, kinds: data.kinds, picks: data.picks, fit: data.fit, game: a.game, taken: a.taken });
    default: throw new Error(`unknown fn ${c.fn}`);
  }
}

function outputs(): unknown[] {
  if (!cmd) return calls.map((c) => { try { return JSON.parse(JSON.stringify(runTs(c) ?? null)); } catch (e) { return { error: String(e) }; } });
  const [exe, ...rest] = cmd.split(" ").filter(Boolean);
  const inF = join(dir, "replay-in.jsonl"), outF = join(dir, "replay-out.jsonl");
  writeFileSync(inF, calls.map((c) => JSON.stringify({ fn: c.fn, args: c.args })).join("\n") + "\n");
  writeFileSync(outF, "");
  const r = spawnSync(exe, [...rest, "--data", join(dir, "data.json"), "--in", inF, "--out", outF], { encoding: "utf8", stdio: ["ignore", "inherit", "pipe"] });
  if (r.status !== 0) throw new Error(`engine exited ${r.status}: ${(r.stderr ?? "").slice(0, 2000)}`);
  return readFileSync(outF, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/** First path where a and b differ, or null. */
function diff(a: unknown, b: unknown, path = "$"): string | null {
  if (typeof a === "number" && typeof b === "number") return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) ? null : `${path}: ${a} vs ${b}`;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array vs object`;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return `${path}: length ${a.length} vs ${b.length}`;
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
  for (const k of keys) { const d = diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`); if (d) return d; }
  return null;
}

const got = outputs();
if (got.length !== calls.length) throw new Error(`engine answered ${got.length} of ${calls.length} calls`);
const by: Record<string, { calls: number; match: number }> = {};
const bad: { i: number; fn: string; at: string }[] = [];
calls.forEach((c, i) => {
  const t = (by[c.fn] ??= { calls: 0, match: 0 });
  t.calls++;
  const d = diff(c.out, got[i]);
  if (d === null) t.match++; else if (bad.length < 20) bad.push({ i, fn: c.fn, at: d });
});
const total = calls.length, match = Object.values(by).reduce((s, v) => s + v.match, 0);
writeFileSync(join(dir, "parity.json"), JSON.stringify({ engine: cmd ?? `ts ${E.ENGINE_VERSION}`, recorded: data.engine, calls: total, match, by, mismatches: bad }, null, 1));
console.log(`${match} of ${total} calls match (${cmd ?? `TS engine ${E.ENGINE_VERSION}`} vs recorded ${data.engine})`);
for (const [fn, v] of Object.entries(by)) console.log(`  ${fn}: ${v.match}/${v.calls}`);
for (const b of bad.slice(0, 5)) console.log(`  #${b.i} ${b.fn} ${b.at}`);
process.exit(match === total ? 0 : 1);
