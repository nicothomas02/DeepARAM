// Runs the simulator's WebAssembly build (mayhem_sim.js + .wasm) in Node, the way the site's worker does
// (viewer/sim-worker.js), and saves what it printed. tools/wasm_parity.py compares that with the native build.
//
//   node tools/wasm_run.mjs MODULE.js OUT_DIR [--mount HOST_DIR=VIRTUAL_DIR]... -- ARG...
//
// OUT_DIR gets stdout.txt (the printed lines joined with "\n", plus a final "\n" when anything was printed,
// which is what the command line prints), stderr.txt, code.txt and, for --trace PATH, trace.json.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const argv = process.argv.slice(2);
const sep = argv.indexOf("--");
if (sep < 2) {
  console.error("usage: node wasm_run.mjs MODULE.js OUT_DIR [--mount HOST=VIRT]... -- ARG...");
  process.exit(2);
}
const [modulePath, outDir] = argv;
const mounts = [];
for (let i = 2; i < sep; i++) {
  if (argv[i] === "--mount") mounts.push(argv[++i].split("="));
}
const args = argv.slice(sep + 1);

const require = createRequire(import.meta.url);
const MayhemSim = require(path.resolve(modulePath));
const out = [];
const err = [];
const sim = await MayhemSim({
  locateFile: (p) => path.join(path.dirname(path.resolve(modulePath)), p),
  print: (s) => out.push(s),
  printErr: (s) => err.push(s),
  // A non-zero exit code would end Node before the output is saved: throw it to the catch below instead.
  quit: (status, toThrow) => { throw toThrow; },
});

function mkdirs(dir) {
  let cur = "";
  for (const part of dir.split("/").filter(Boolean)) {
    cur += "/" + part;
    try { sim.FS.mkdir(cur); } catch { /* exists */ }
  }
}
function copyIn(host, virt) {
  mkdirs(virt);
  for (const name of fs.readdirSync(host)) {
    const h = path.join(host, name);
    const v = virt.replace(/\/$/, "") + "/" + name;
    if (fs.statSync(h).isDirectory()) copyIn(h, v);
    else sim.FS.writeFile(v, fs.readFileSync(h));
  }
}
for (const [host, virt] of mounts) copyIn(host, virt);
const traceAt = args.indexOf("--trace");
if (traceAt >= 0) mkdirs(path.posix.dirname(args[traceAt + 1]));

let code;
try {
  code = sim.callMain([...args]);  // callMain may change the array it is given
} catch (x) {
  err.push(String(x && x.message ? x.message : x));
  code = typeof x?.status === "number" ? x.status : 99;
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "stdout.txt"), out.length ? out.join("\n") + "\n" : "");
fs.writeFileSync(path.join(outDir, "stderr.txt"), err.length ? err.join("\n") + "\n" : "");
fs.writeFileSync(path.join(outDir, "code.txt"), String(code ?? 0));
if (traceAt >= 0) {
  try { fs.writeFileSync(path.join(outDir, "trace.json"), sim.FS.readFile(args[traceAt + 1], { encoding: "utf8" })); }
  catch { /* no trace written */ }
}
