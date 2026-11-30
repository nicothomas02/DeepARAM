// Replays golden calls through the WebAssembly build (deeparam_engine.js, as the site will load it) and compares each
// answer with the expected file byte for byte. Usage:
//   node apps/native/engine/tools/wasm_replay.mjs <deeparam_engine.js> <feeds dir> <calls.jsonl> <outs.jsonl>
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";

const [mod, feeds, callsFile, outsFile] = process.argv.slice(2);
if (!outsFile) throw new Error("usage: wasm_replay.mjs <deeparam_engine.js> <feeds> <calls.jsonl> <outs.jsonl>");
const factory = createRequire(import.meta.url)(resolve(mod));
const M = await factory();
const enc = new TextEncoder();
const withString = (s, f) => {
  const bytes = enc.encode(s);
  const p = M._malloc(bytes.length + 1);
  M.HEAPU8.set(bytes, p);
  M.HEAPU8[p + bytes.length] = 0;
  try { return f(p, bytes.length); } finally { M._free(p); }
};
const e = M._deeparam_engine_new();
for (const f of readdirSync(feeds).filter((f) => f.endsWith(".json"))) {
  const name = f.replace(/\.json$/, "");
  const rc = withString(name, (np) => withString(readFileSync(join(feeds, f), "utf8"), (jp, n) => M._deeparam_engine_load(e, np, jp, n)));
  if (rc !== 0) throw new Error(`${f}: ${M.UTF8ToString(M._deeparam_engine_error(e))}`);
}
const calls = readFileSync(callsFile, "utf8").split("\n").filter(Boolean);
const outs = readFileSync(outsFile, "utf8").split("\n");
let bad = 0;
const t0 = performance.now();
calls.forEach((line, i) => {
  const c = JSON.parse(line);
  const got = withString(c.fn, (fp) => withString(JSON.stringify(c.args), (ap, n) => {
    const r = M._deeparam_engine_call(e, fp, ap, n);
    if (!r) return `!error: ${M.UTF8ToString(M._deeparam_engine_error(e))}`;
    const s = M.UTF8ToString(r);
    M._deeparam_engine_free_string(r);
    return s;
  }));
  if (got !== outs[i] && bad++ < 10) console.error(`DIFF line ${i + 1} ${c.fn}\n  want: ${outs[i].slice(0, 300)}\n  got:  ${got.slice(0, 300)}`);
});
console.log(`wasm: ${calls.length - bad}/${calls.length} identical (${((performance.now() - t0) / calls.length).toFixed(2)} ms/call)`);
process.exit(bad ? 1 : 0);
