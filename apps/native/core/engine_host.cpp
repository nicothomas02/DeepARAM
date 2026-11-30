#include "engine_host.h"

#include <cctype>
#include <cstring>
#include <exception>

#include "deeparam/engine.h"
#include "quickjs.h"

namespace deeparam {

namespace {

// The site feeds the native engine loads, by the global name the overlay, app and engine_eval give them.
struct Feed {
  const char* global;
  const char* feed;
};
constexpr Feed kFeeds[] = {{"overlay", "overlay"},
                           {"damage_types", "damage-types"},
                           {"augment_picks", "augment-picks"},
                           {"team_fit", "team-fit"},
                           {"mechanism_profiles", "mechanism-profiles"},
                           {"why_best", "why-best"}};

// Installed once per host. __deeparam_route() wraps the DeepEngine that is loaded now (again after every load(), as
// a new engine.js defines a new DeepEngine); esbuild's export object is read-only, so it becomes a plain copy whose
// four engine calls go native while __deeparam_native is true. Arguments are JSON with the loaded feeds by reference.
constexpr const char* kPrelude = R"JS((() => {
  if (globalThis.__deeparam_route) return;
  const FNS = ["plan", "rankAugments", "rerollAdvice", "enemyMagic"];
  const FEEDS = { overlay: "overlay", damage_types: "damage-types", augment_picks: "augment-picks",
    team_fit: "team-fit", mechanism_profiles: "mechanism-profiles", why_best: "why-best" };
  globalThis.__deeparam_feeds = {};
  let champsOf = null, champs = new Map();
  const enc = (args) => {
    let n = args.length;
    while (n > 0 && args[n - 1] === undefined) n--;
    const loaded = Object.keys(globalThis.__deeparam_feeds);
    const feeds = new Map();
    for (const g of loaded) {
      const v = globalThis[g];
      if (v !== null && typeof v === "object") feeds.set(v, FEEDS[g]);
    }
    const ov = loaded.includes("overlay") ? globalThis.overlay : null;
    if (ov !== champsOf) {
      champsOf = ov;
      champs = new Map();
      const count = new Map();
      for (const c of ov?.champions ?? []) {
        const k = String(c.id).toLowerCase();
        count.set(k, (count.get(k) ?? 0) + 1);
      }
      for (const c of ov?.champions ?? []) if (count.get(String(c.id).toLowerCase()) === 1) champs.set(c, String(c.id));
    }
    // JSON can't say undefined: an undefined argument before a later one goes as {"$undefined": true}
    const sent = args.slice(0, n).map((a) => (a === undefined ? { $undefined: true } : a));
    return JSON.stringify(sent, (k, v) => {
      if (v !== null && typeof v === "object") {
        const f = feeds.get(v);
        if (f !== undefined) return { $feed: f };
        const c = champs.get(v);
        if (c !== undefined) return { $champ: c };
      }
      return v;
    });
  };
  globalThis.__deeparam_native = false;
  globalThis.__deeparam_native_err = null;
  globalThis.__deeparam_native_calls = 0;
  globalThis.__deeparam_route = () => {
    const E = globalThis.DeepEngine;
    if (!E || typeof E !== "object") return false;
    if (E.__js) return true;
    const js = {}, N = {};
    for (const k of Object.keys(E)) N[k] = E[k];
    for (const fn of FNS) {
      const orig = E[fn];
      if (typeof orig !== "function") continue;
      js[fn] = orig;
      N[fn] = function (...args) {
        if (globalThis.__deeparam_native === true) {
          const a = enc(args);
          if (a !== null) {
            try {
              const out = JSON.parse(__deeparam_call(fn, a));
              globalThis.__deeparam_native_calls++;
              return out;
            } catch (e) {
              globalThis.__deeparam_native_err = { fn, err: String(e?.message ?? e) };
            }
          }
        }
        return orig.apply(E, args);
      };
    }
    Object.defineProperty(N, "__js", { value: js });
    globalThis.DeepEngine = N;
    return true;
  };
  globalThis.__deeparam_same = (fn, args) => {
    const js = globalThis.DeepEngine?.__js?.[fn];
    const a = js ? enc(args) : null;
    if (a === null) return { same: null, why: js ? "arguments" : "no route" };
    const want = JSON.stringify(js(...args)) ?? "null";
    let got;
    try {
      got = __deeparam_call(fn, a);
    } catch (e) {
      return { same: false, at: 0, js: want.slice(0, 120), native: "error: " + String(e?.message ?? e) };
    }
    if (got === want) return { same: true, bytes: want.length };
    let i = 0;
    while (i < want.length && i < got.length && want[i] === got[i]) i++;
    const from = Math.max(0, i - 40);
    return { same: false, at: i, js: want.slice(from, i + 80), native: got.slice(from, i + 80) };
  };
})())JS";

// __deeparam_call(fn, argsJson) -> the native engine's JSON answer; throws (an InternalError) on an engine error.
JSValue js_deeparam_call(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  auto* host = static_cast<EngineHost*>(JS_GetContextOpaque(ctx));
  Engine* e = host ? host->native() : nullptr;
  if (!e) return JS_ThrowInternalError(ctx, "native engine not attached");
  if (argc < 2) return JS_ThrowTypeError(ctx, "__deeparam_call(fn, argsJson)");
  size_t fn_len = 0, args_len = 0;
  const char* fn = JS_ToCStringLen(ctx, &fn_len, argv[0]);
  if (!fn) return JS_EXCEPTION;
  const char* args = JS_ToCStringLen(ctx, &args_len, argv[1]);
  if (!args) {
    JS_FreeCString(ctx, fn);
    return JS_EXCEPTION;
  }
  std::string out, what;
  bool ok = true;
  try {
    out = e->call(std::string_view(fn, fn_len), std::string_view(args, args_len));
  } catch (const std::exception& ex) {
    ok = false;
    what = ex.what();
  }
  JS_FreeCString(ctx, fn);
  JS_FreeCString(ctx, args);
  if (!ok) return JS_ThrowInternalError(ctx, "native engine: %s", what.c_str());
  return JS_NewStringLen(ctx, out.data(), out.size());
}

}  // namespace

EngineHost::EngineHost() {
  rt_ = JS_NewRuntime();
  // The engine's data (overlay.json, augment-picks.json, ...) is a few MB; leave room, but cap runaway use.
  JS_SetMemoryLimit(rt_, 512u * 1024u * 1024u);
  JS_SetMaxStackSize(rt_, 8u * 1024u * 1024u);
  ctx_ = JS_NewContext(rt_);
}

EngineHost::~EngineHost() {
  if (ctx_) JS_FreeContext(ctx_);
  if (rt_) JS_FreeRuntime(rt_);
}

std::string EngineHost::exception_text() {
  JSValue ex = JS_GetException(ctx_);
  std::string out;
  if (const char* s = JS_ToCString(ctx_, ex)) {
    out = s;
    JS_FreeCString(ctx_, s);
  }
  if (JS_IsObject(ex)) {
    JSValue stack = JS_GetPropertyStr(ctx_, ex, "stack");
    if (const char* s = JS_ToCString(ctx_, stack); s && *s) {
      out += "\n";
      out += s;
      JS_FreeCString(ctx_, s);
    }
    JS_FreeValue(ctx_, stack);
  }
  JS_FreeValue(ctx_, ex);
  return out;
}

bool EngineHost::load(const std::string& source, std::string* err) {
  JSValue v = JS_Eval(ctx_, source.c_str(), source.size(), "engine.js", JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(v)) {
    if (err) *err = exception_text();
    return false;
  }
  JS_FreeValue(ctx_, v);
  // A new engine.js defines a new DeepEngine: route it too.
  if (native_) eval_void("globalThis.__deeparam_route?.()", nullptr);
  return true;
}

bool EngineHost::eval_void(const char* code, std::string* err) {
  JSValue v = JS_Eval(ctx_, code, std::strlen(code), "<deeparam>", JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(v)) {
    const std::string e = exception_text();
    if (err) *err = e;
    return false;
  }
  JS_FreeValue(ctx_, v);
  return true;
}

void EngineHost::attach_native(Engine* native) {
  native_ = native;
  JS_SetContextOpaque(ctx_, this);
  JSValue global = JS_GetGlobalObject(ctx_);
  JS_SetPropertyStr(ctx_, global, "__deeparam_call", JS_NewCFunction(ctx_, js_deeparam_call, "__deeparam_call", 2));
  JS_FreeValue(ctx_, global);
  eval_void(kPrelude, nullptr);
  eval_void("globalThis.__deeparam_route()", nullptr);
  if (!native_) set_native(false);
}

bool EngineHost::set_native(bool on) {
  bool routed = false;
  if (native_) {
    auto r = eval_json("globalThis.__deeparam_route?.() === true", nullptr);
    routed = r && *r == "true";
  }
  native_on_ = on && routed;
  eval_void(native_on_ ? "globalThis.__deeparam_native = true" : "globalThis.__deeparam_native = false", nullptr);
  return routed;
}

std::optional<bool> EngineHost::native_same(const std::string& fn, const std::string& args_expr, std::string* detail,
                                            std::string* err) {
  if (!native_) {
    if (err) *err = "native engine not attached";
    return std::nullopt;
  }
  std::string fn_lit = "\"";
  for (char c : fn)
    if (std::isalnum(static_cast<unsigned char>(c))) fn_lit += c;
  fn_lit += "\"";
  auto r = eval_json("globalThis.__deeparam_same(" + fn_lit + ", (" + args_expr + "))", err);
  if (!r) return std::nullopt;
  if (detail) *detail = *r;
  if (r->rfind("{\"same\":true", 0) == 0) return true;
  if (r->rfind("{\"same\":false", 0) == 0) return false;
  if (err) *err = *r;
  return std::nullopt;
}

std::string EngineHost::take_native_error() {
  auto r = eval_json("(() => { const e = globalThis.__deeparam_native_err; globalThis.__deeparam_native_err = null;"
                     " return e; })()",
                     nullptr);
  return r && *r != "null" ? *r : "";
}

bool EngineHost::set_global_json(const std::string& name, const std::string& json, std::string* err) {
  JSValue v = JS_ParseJSON(ctx_, json.c_str(), json.size(), name.c_str());
  if (JS_IsException(v)) {
    if (err) *err = exception_text();
    return false;
  }
  JSValue global = JS_GetGlobalObject(ctx_);
  JS_SetPropertyStr(ctx_, global, name.c_str(), v);  // takes v
  JS_FreeValue(ctx_, global);
  // A site feed goes into the native engine too, from the same text, so both engines read the same data.
  if (native_) {
    for (const auto& f : kFeeds) {
      if (name != f.global) continue;
      const bool ok = native_->load(f.feed, json, nullptr);
      eval_void((std::string(ok ? "globalThis.__deeparam_feeds[\"" : "delete globalThis.__deeparam_feeds[\"") + f.global +
                 (ok ? "\"] = true" : "\"]"))
                    .c_str(),
                nullptr);
    }
  }
  return true;
}

std::optional<std::string> EngineHost::eval_json(const std::string& expr, std::string* err) {
  const std::string code = "JSON.stringify((" + expr + ")) ?? \"null\"";
  JSValue v = JS_Eval(ctx_, code.c_str(), code.size(), "<eval>", JS_EVAL_TYPE_GLOBAL);
  if (JS_IsException(v)) {
    if (err) *err = exception_text();
    return std::nullopt;
  }
  std::optional<std::string> out;
  if (const char* s = JS_ToCString(ctx_, v)) {
    out = s;
    JS_FreeCString(ctx_, s);
  }
  JS_FreeValue(ctx_, v);
  return out;
}

size_t EngineHost::memory_used() const {
  JSMemoryUsage u{};
  JS_ComputeMemoryUsage(rt_, &u);
  return static_cast<size_t>(u.memory_used_size);
}

bool engine_ok(const std::string& source, std::string* version, std::string* err) {
  if (source.size() < 1000) {
    if (err) *err = "engine: empty or cut off";
    return false;
  }
  EngineHost h;
  if (!h.load(source, err)) return false;
  auto v = h.eval_json(
      "['plan', 'rankAugments', 'rerollAdvice', 'enemyMagic'].every((k) => typeof DeepEngine?.[k] === 'function')"
      " && typeof DeepEngine.ENGINE_VERSION === 'string' ? DeepEngine.ENGINE_VERSION : null",
      err);
  if (!v || *v == "null" || v->size() < 3) {
    if (err && err->empty()) *err = "engine: calls missing";
    return false;
  }
  if (version) *version = v->substr(1, v->size() - 2);
  return true;
}

}  // namespace deeparam
