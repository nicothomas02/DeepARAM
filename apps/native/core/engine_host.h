// Runs the site's build engine (engine.js, built from web/src/lib/engine/build-engine.ts) inside QuickJS, so the
// native overlay and app compute exactly what the site and the companion page compute.
#pragma once

#include <optional>
#include <string>

struct JSRuntime;
struct JSContext;

namespace deeparam {

class EngineHost {
 public:
  EngineHost();
  ~EngineHost();
  EngineHost(const EngineHost&) = delete;
  EngineHost& operator=(const EngineHost&) = delete;

  // Loads engine.js (a script that defines the global DeepEngine). False with `err` set on a syntax or run error.
  bool load(const std::string& source, std::string* err);

  // Parses JSON once into a global (a data file like overlay.json), so later calls don't parse it again.
  bool set_global_json(const std::string& name, const std::string& json, std::string* err);

  // Evaluates a JavaScript expression (it can use DeepEngine and the globals) and returns JSON.stringify of the
  // result ("null" for undefined). nullopt with `err` set on an exception.
  std::optional<std::string> eval_json(const std::string& expr, std::string* err);

  // Memory the engine holds, in bytes (for the overlay's budget).
  size_t memory_used() const;

 private:
  std::string exception_text();
  JSRuntime* rt_ = nullptr;
  JSContext* ctx_ = nullptr;
};

}  // namespace deeparam
