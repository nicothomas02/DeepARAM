// Runs the site's build engine (engine.js, built from web/src/lib/engine/build-engine.ts) inside QuickJS, so the
// native overlay and app compute exactly what the site and the companion page compute.
#pragma once

#include <optional>
#include <string>

struct JSRuntime;
struct JSContext;

namespace deeparam {

class Engine;  // the C++ build engine (apps/native/engine, deeparam/engine.h)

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

  // The C++ engine route (stage E, after the site switch). Once attached, DeepEngine.plan, rankAugments, rerollAdvice
  // and enemyMagic can run in `native` (deeparam::Engine, linked in) instead of the engine.js loaded here; the rest of
  // DeepEngine and all glue (live_game.js) stay JavaScript. The site feeds set with set_global_json (overlay,
  // damage_types, augment_picks, team_fit, mechanism_profiles, why_best) are loaded into `native` too and passed to
  // it by reference ({"$feed"}, {"$champ"}), so a call sends only the game state. Off until set_native(true); a call
  // the native side can't take (an undefined argument in the middle) or that throws runs in JavaScript instead.
  // `native` must outlive the host.
  void attach_native(Engine* native);
  Engine* native() const { return native_; }
  // Turns the route on or off. False when there is nothing to route (no native engine or no DeepEngine loaded).
  // On drops the JavaScript copies of the feeds the glue doesn't read (all but damage_types; overlay keeps its
  // champions' ids), so the feeds are held once; off, or a call that has to run in JavaScript, puts them back from
  // the native engine's copy first (restore_feeds).
  bool set_native(bool on);
  // Whether the JavaScript copies are dropped now (native_same can't compare then).
  bool feeds_dropped();
  // Puts the dropped feeds back. Nothing to do when none are dropped.
  void restore_feeds();
  bool native_on() const { return native_on_; }
  // Runs one call through both engines (`args_expr` is a JavaScript expression giving the argument array) and compares
  // JSON.stringify of the engine.js answer with the native answer, byte for byte. nullopt when it can't compare (no
  // route, or the expression failed: `err`). `detail` gets a JSON object: {"same":true,"bytes":n} or
  // {"same":false,"at":offset,"js":"...","native":"..."} with the text around the first difference.
  std::optional<bool> native_same(const std::string& fn, const std::string& args_expr, std::string* detail,
                                  std::string* err);
  // The last native call that failed and ran in JavaScript instead, as {"fn":..,"err":..}; "" if none. Clears it.
  std::string take_native_error();

 private:
  std::string exception_text();
  bool eval_void(const char* code, std::string* err);
  JSRuntime* rt_ = nullptr;
  JSContext* ctx_ = nullptr;
  Engine* native_ = nullptr;
  bool native_on_ = false;
};

// Checks an engine.js in a scratch host before it is used: it must run and expose the calls the overlay and the
// companion make. Gives its ENGINE_VERSION. Used to take the site's live engine (deeparam.com/engine/build-engine.js,
// what Nico's PC app loads) over the copy bundled with the build, so every engine merge reaches the app at once.
bool engine_ok(const std::string& source, std::string* version, std::string* err);

}  // namespace deeparam
