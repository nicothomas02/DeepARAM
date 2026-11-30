// Builds an engine.js stand-in whose core calls run in the C++ engine (WebAssembly): the TS bundle for everything
// else (constants, helpers), with DeepEngine.plan, rankAugments, rerollAdvice, ... answered by deeparam_engine_sync.js.
// Lets any engine.js consumer (the PC app's replay, the companion page) run the C++ engine unchanged, to compare.
// Usage: node wasm_shim.mjs <engine.js> <deeparam_engine_sync.js> <out.js>
// Big objects (the data feeds: kinds, picks, fit, why, profiles) load into the engine once per object identity, so a
// caller must not mutate a feed after passing it (the apps and the replay load them once).
// Where WebAssembly is missing or fails to start (the overlay's QuickJS host has none), DeepEngine stays the TS bundle,
// so one served file works everywhere; DeepEngine.NATIVE_ENGINE is set only when the C++ engine answers.
import { readFileSync, writeFileSync } from "node:fs";

const [engineJs, syncJs, out] = process.argv.slice(2);
if (!out) throw new Error("usage: wasm_shim.mjs <engine.js> <deeparam_engine_sync.js> <out.js>");
const shim = `
;(function () {
  var g = typeof globalThis !== "undefined" ? globalThis : this;
  var TS = DeepEngine;
  var M = {};
  if (typeof WebAssembly === "undefined" || typeof DeepEngineWasmSync !== "function") return;  // stays TS
  try {
    DeepEngineWasmSync(M); // WASM_ASYNC_COMPILATION=0: M is ready on return
    if (typeof M._deeparam_engine_new !== "function") return;
  } catch (err) {
    if (typeof console !== "undefined") console.warn("DeepEngine: C++ engine unavailable, using TS", err);
    return;
  }
  var enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : { encode: function (s) { var u = unescape(encodeURIComponent(s)), b = new Uint8Array(u.length); for (var i = 0; i < u.length; i++) b[i] = u.charCodeAt(i); return b; } };
  var e = M._deeparam_engine_new();
  function cstr(s) { var b = enc.encode(s); var p = M._malloc(b.length + 1); M.HEAPU8.set(b, p); M.HEAPU8[p + b.length] = 0; return [p, b.length]; }
  var feeds = new WeakMap(), nFeeds = 0, BIG = 50000;
  function ref(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return o;
    var f = feeds.get(o);
    if (f === undefined) {
      var j = JSON.stringify(o);
      f = false;
      if (j.length > BIG) {
        f = "feed" + nFeeds++;
        var a = cstr(f), b = cstr(j);
        var rc = M._deeparam_engine_load(e, a[0], b[0], b[1]);
        M._free(a[0]); M._free(b[0]);
        if (rc !== 0) throw new Error(M.UTF8ToString(M._deeparam_engine_error(e)));
      }
      feeds.set(o, f);
    }
    return f ? { $feed: f } : o;
  }
  function call(fn, args) {
    var a = cstr(fn), b = cstr(JSON.stringify(args));
    var r = M._deeparam_engine_call(e, a[0], b[0], b[1]);
    M._free(a[0]); M._free(b[0]);
    if (!r) throw new Error(M.UTF8ToString(M._deeparam_engine_error(e)));
    var s = M.UTF8ToString(r);
    M._deeparam_engine_free_string(r);
    return JSON.parse(s);
  }
  var E = {};
  Object.keys(TS).forEach(function (k) { Object.defineProperty(E, k, { get: function () { return TS[k]; }, enumerable: true, configurable: true }); });
  function over(name, wrap) { Object.defineProperty(E, name, { value: wrap, enumerable: true, configurable: true }); }
  over("plan", function (input) {
    var x = {};
    Object.keys(input || {}).forEach(function (k) { x[k] = k === "champ" || k === "game" || k === "taken" ? input[k] : ref(input[k]); });
    return call("plan", [x]);
  });
  ["rankAugments", "rerollAdvice", "tieBreak", "nearTies", "enemyMagic", "startFor", "rerolledBetween", "stickerValue", "skillUp"].forEach(function (fn) {
    over(fn, function () {
      var a = Array.prototype.slice.call(arguments);
      while (a.length && a[a.length - 1] === undefined) a.pop();
      return call(fn, a.map(function (x) { return x === undefined ? { $undefined: true } : ref(x); }));
    });
  });
  over("NATIVE_ENGINE", M.UTF8ToString(M._deeparam_engine_version()));
  DeepEngine = E;
  g.DeepEngine = E;
})();
`;
writeFileSync(out, readFileSync(engineJs, "utf8") + "\n" + readFileSync(syncJs, "utf8") + "\n" + shim);
console.log(`wasm shim -> ${out}`);
