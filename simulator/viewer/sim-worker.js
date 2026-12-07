// Runs the simulator's WebAssembly engine off the page's main thread.
// Messages in: {id, args, model?}. Messages out: {id, ok, stdout, stderr, trace}.
// model: rules-file model keys that --set doesn't take (like team5_to_ace, the team page's "Fight to the ace"): the
// run reads a copy of data/mayhem_rules.json with them set. Kept next to the live data, which the engine reads from
// beside the rules file.
"use strict";
const BUST = self.location.search;
// Threads: where the page is cross-origin isolated (the browser then allows shared memory), the threaded engine
// (mayhem_sim_mt.js) spreads a run's fights over the device's cores, at most 8. The results are the same bytes as the
// one-core engine (mayhem_sim.js), which every other page uses, and which takes over if the threaded one can't start.
const CORES = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined" ? Math.min(8, navigator.hardwareConcurrency || 1) : 1;
let threads = 1;
/** @param {string} name */
function start(name) {
  const url = "replay-data/" + name + BUST;
  importScripts(url);
  return MayhemSim({
    locateFile: (path) => "replay-data/" + path + BUST,
    mainScriptUrlOrBlob: new URL(url, self.location.href).href,  // where the engine's own threads load it from
    print: (s) => { out.push(s); },
    printErr: (s) => { err.push(s); },
  });
}
/** @type {Promise<MayhemSimModule>} */
let ready = (() => {
  if (CORES > 1) {
    try {
      return start("mayhem_sim_mt.js").then((sim) => { threads = CORES; return sim; }, () => start("mayhem_sim.js"));
    } catch (x) { /* not deployed or blocked: one core */ }
  }
  return start("mayhem_sim.js");
})();
/** @type {string[]} */
let out = [];
/** @type {string[]} */
let err = [];

// The PBE patch's data (--game-data data/pbe) isn't built in: it's fetched the first time it's
// needed, fresh, so a daily refresh of replay-data/pbe/ shows up without rebuilding the engine.
/** @type {Promise<void> | null} */
let pbe = null;
/** @param {MayhemSimModule} sim */
function loadPbe(sim) {
  if (!pbe) pbe = Promise.all(["champions", "items", "augments", "augment_pools"].map((n) =>
    fetch("replay-data/pbe/" + n + ".json", { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error("PBE data not found");
      return r.text();
    }).then((text) => ({ n, text })))).then((files) => {
      try { sim.FS.mkdir("/data/pbe"); } catch (x) { /* already there */ }
      for (const f of files) sim.FS.writeFile("/data/pbe/" + f.n + ".json", f.text);
    }).catch((x) => { pbe = null; throw x; });
  return pbe;
}

self.onmessage = async (e) => {
  const { id, model } = /** @type {SimWorkerRequest} */ (e.data);
  let { args } = /** @type {SimWorkerRequest} */ (e.data);
  const sim = await ready;
  if (args.includes("--game-data")) {
    try { await loadPbe(sim); } catch (x) {
      self.postMessage({ id, ok: false, stdout: "", stderr: "error: couldn't load the PBE patch's data", trace: null });
      return;
    }
  }
  if (model && Object.keys(model).length) {
    try {
      const rules = JSON.parse(/** @type {string} */ (sim.FS.readFile("data/mayhem_rules.json", { encoding: "utf8" })));
      Object.assign(rules.model, model);
      sim.FS.writeFile("data/page_rules.json", JSON.stringify(rules));
      args = [...args, "--rules", "data/page_rules.json"];
    } catch (x) {
      self.postMessage({ id, ok: false, stdout: "", stderr: "error: couldn't apply the fight settings", trace: null });
      return;
    }
  }
  out = []; err = [];
  let ok = true;
  /** @type {string | null} */
  let trace = null;
  try {
    try { sim.FS.unlink("/trace.json"); } catch (x) { /* none yet */ }
    const code = sim.callMain(threads > 1 && !args.includes("--threads") ? [...args, "--threads", String(threads)] : args);
    ok = code === 0 || code === undefined;
    try { trace = sim.FS.readFile("/trace.json", { encoding: "utf8" }); } catch (x) { trace = null; }
  } catch (x) {
    ok = false;
    err.push(String(x && x.message ? x.message : x));
  }
  self.postMessage({ id, ok: ok && !err.some((l) => l.startsWith("error")), stdout: out.join("\n"), stderr: err.join("\n"), trace });
};
