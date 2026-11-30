// Appended to the served engine (public/engine/build-engine.js) after the TS bundle and the C++ engine's WebAssembly
// loader (public/engine/cpp/deeparam_engine.js, built from apps/native/engine): the C++ engine (Nico 2026-11-29 "C++ for
// both") answers DeepEngine's engine calls once its WebAssembly has loaded, the TS bundle before that and everywhere
// WebAssembly can't run (the overlay's QuickJS host). Both answer byte for byte the same (apps/native/engine,
// engine-parity CI), so the swap changes nothing a caller can see. It swaps only when the C++ engine's version equals
// this bundle's ENGINE_VERSION, so a TS engine change that the port hasn't followed yet keeps running TS.
// DeepEngine.NATIVE_ENGINE is the C++ version once it answers (null before); DeepEngineReady resolves to "cpp" or "ts".
// Feeds (the big data objects) are copied into the engine once per object, so a caller must not change one in place
// after passing it (the apps load each feed once; a fresh object is copied again).
;(function () {
  var g = typeof globalThis !== "undefined" ? globalThis : this;
  var TS = g.DeepEngine;
  if (!TS || typeof TS.plan !== "function") return;
  if (typeof WebAssembly === "undefined" || typeof DeepEngineWasm !== "function") return;
  var binary = g.DEEPENGINE_WASM_BINARY; // tests: the .wasm bytes, no fetch
  if (!binary && typeof fetch === "undefined") return;
  var here = typeof document !== "undefined" && document.currentScript && document.currentScript.src;
  // next to this script (cache-busted by engine version), or deeparam.com's when it was loaded some other way
  var base = typeof here === "string" && /^https?:\/\//.test(here) ? here.replace(/[?#].*$/, "").replace(/[^/]*$/, "") : "https://deeparam.com/engine/";
  var url = base + "cpp/deeparam_engine.wasm?v=" + encodeURIComponent(TS.ENGINE_VERSION);

  var M = null, e = 0, native = null;
  function cstr(s) {
    var n = M.lengthBytesUTF8(s) + 1, p = M._malloc(n);
    M.stringToUTF8(s, p, n);
    return [p, n - 1];
  }
  var feeds = new WeakMap(), nFeeds = 0, BIG = 50000;
  // always: a plan() input's data objects (feeds, the champion's entry), loaded once each; others only when big
  function ref(o, always) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return o;
    var f = feeds.get(o);
    if (f === undefined) {
      var j = JSON.stringify(o);
      f = false;
      if (always || j.length > BIG) {
        f = "feed" + nFeeds++;
        var a = cstr(f), b = cstr(j);
        var rc = M._deeparam_engine_load(e, a[0], b[0], b[1]);
        M._free(a[0]);
        M._free(b[0]);
        if (rc !== 0) throw new Error(M.UTF8ToString(M._deeparam_engine_error(e)));
      }
      feeds.set(o, f);
    }
    return f ? { $feed: f } : o;
  }
  function call(fn, args) {
    var a = cstr(fn), b = cstr(JSON.stringify(args));
    var r = M._deeparam_engine_call(e, a[0], b[0], b[1]);
    M._free(a[0]);
    M._free(b[0]);
    if (!r) throw new Error(M.UTF8ToString(M._deeparam_engine_error(e)));
    var s = M.UTF8ToString(r);
    M._deeparam_engine_free_string(r);
    return JSON.parse(s);
  }
  // JSON can't carry undefined: a call with one before a later argument stays TS.
  function sendable(args) {
    var n = args.length;
    while (n > 0 && args[n - 1] === undefined) n--;
    for (var i = 0; i < n; i++) if (args[i] === undefined) return null;
    return Array.prototype.slice.call(args, 0, n);
  }

  // Replaced now, not when the wasm is ready, so callers that keep a reference to DeepEngine get the swap too.
  var E = {};
  Object.keys(TS).forEach(function (k) {
    Object.defineProperty(E, k, { get: function () { return TS[k]; }, enumerable: true, configurable: true });
  });
  function over(name, cpp) {
    var ts = TS[name];
    if (typeof ts !== "function") return;
    Object.defineProperty(E, name, {
      value: function () {
        if (native) {
          var args = sendable(arguments);
          if (args) {
            try {
              return cpp(args);
            } catch (err) {
              if (typeof console !== "undefined") console.warn("DeepEngine: C++ " + name + " failed, using TS", err);
            }
          }
        }
        return ts.apply(TS, arguments);
      },
      enumerable: true,
      configurable: true,
    });
  }
  over("plan", function (args) {
    var input = args[0] || {}, x = {};
    Object.keys(input).forEach(function (k) { x[k] = k === "game" || k === "taken" ? input[k] : ref(input[k], true); });
    return call("plan", [x].concat(args.slice(1)));
  });
  ["rankAugments", "rerollAdvice", "tieBreak", "nearTies", "enemyMagic", "startFor", "rerolledBetween", "stickerValue", "skillUp"].forEach(function (fn) {
    over(fn, function (args) { return call(fn, args.map(ref)); });
  });
  Object.defineProperty(E, "NATIVE_ENGINE", { get: function () { return native; }, enumerable: true, configurable: true });
  g.DeepEngine = E;

  var opts = binary ? { wasmBinary: binary } : { locateFile: function () { return url; } };
  opts.print = opts.printErr = function () {};
  g.DeepEngineReady = Promise.resolve()
    .then(function () { return DeepEngineWasm(opts); })
    .then(function (m) {
      M = m;
      var v = M.UTF8ToString(M._deeparam_engine_version());
      if (v !== TS.ENGINE_VERSION) return "ts";
      e = M._deeparam_engine_new();
      native = v;
      return "cpp";
    })
    .catch(function (err) {
      if (typeof console !== "undefined") console.warn("DeepEngine: C++ engine unavailable, using TS", err);
      return "ts";
    });
})();
