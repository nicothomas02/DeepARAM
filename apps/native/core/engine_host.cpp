#include "engine_host.h"

#include "quickjs.h"

namespace deeparam {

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
  return true;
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
