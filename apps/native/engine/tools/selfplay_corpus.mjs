// Turns the self-play golden corpus (web/tests/unit/engine-selfplay.test.ts with ENGINE_SELFPLAY_GOLDEN=<dir>: data.json
// + calls.jsonl[.gz] with named args) into engine_cli's inputs: <out>/feeds/*.json, <out>/calls.jsonl (TS positional
// args with {"$feed"} / {"$champ"} placeholders), <out>/outs.jsonl. Calls keep file order (plan() carries
// shiftTableFor state between calls). Usage: node selfplay_corpus.mjs <corpus dir> <out dir>
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const [src, out] = process.argv.slice(2);
if (!out) throw new Error("usage: selfplay_corpus.mjs <corpus dir> <out dir>");
const d = JSON.parse(readFileSync(join(src, "data.json"), "utf8"));
mkdirSync(join(out, "feeds"), { recursive: true });
const feeds = { overlay: { champions: d.champs }, "damage-types": d.kinds, "augment-picks": d.picks, "team-fit": d.fit };
for (const [k, v] of Object.entries(feeds)) writeFileSync(join(out, "feeds", `${k}.json`), JSON.stringify(v));

const K = { $feed: "damage-types" }, P = { $feed: "augment-picks" }, F = { $feed: "team-fit" };
const POSITIONAL = {
  plan: (a) => [{ champ: { $champ: a.champ }, kinds: K, picks: P, fit: F, game: a.game, taken: a.taken }],
  rankAugments: (a) => [P, a.champ, a.taken, a.opts],
  rerollAdvice: (a) => [P, a.ranked, a.offered, a.taken, a.opts],
  rankPicks: (a) => [F, a.allies, a.options],
  teamEdge: (a) => [F, a.team],
};
const gz = join(src, "calls.jsonl.gz");
const text = existsSync(gz) ? gunzipSync(readFileSync(gz)).toString() : readFileSync(join(src, "calls.jsonl"), "utf8");
const calls = [], outs = [];
for (const l of text.split("\n")) {
  if (!l) continue;
  const x = JSON.parse(l);
  const to = POSITIONAL[x.fn];
  if (!to) throw new Error(`selfplay corpus: no positional form for ${x.fn}`);
  calls.push(JSON.stringify({ fn: x.fn, args: Array.isArray(x.args) ? x.args : to(x.args) }));
  outs.push(JSON.stringify(x.out) ?? "null");
}
writeFileSync(join(out, "calls.jsonl"), calls.join("\n") + "\n");
writeFileSync(join(out, "outs.jsonl"), outs.join("\n") + "\n");
console.log(`selfplay corpus: ${calls.length} calls, engine ${d.engine} -> ${out}`);
