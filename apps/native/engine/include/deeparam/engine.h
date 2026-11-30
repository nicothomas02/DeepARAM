// DeepARAM build engine, C++ (the port of web/src/lib/engine/build-engine.ts; Nico 2026-11-29 "C++ for both"). The
// overlay and the app link it natively; the site runs the same code as WebAssembly (deeparam_engine.js). Its answers
// are the TypeScript engine's, byte for byte: JSON.stringify of the same call (tools/golden.mjs, tests/golden_test.cpp).
//
//   deeparam::Engine e;
//   e.load("overlay", overlay_json);        // the site feeds: overlay, damage-types, augment-picks, team-fit,
//   ...                                     //   mechanism-profiles, why-best (".json" suffix optional)
//   std::string plan = e.call("plan", R"([{"champ":{"$champ":"Ahri"},"kinds":{"$feed":"damage-types"}, ...}])");
//
// A call's arguments are the TS function's positional arguments as a JSON array. {"$feed": name} stands for a loaded
// feed and {"$champ": id} for that champion's overlay.json entry (case-insensitive), so the native side passes the
// very objects the companion would. {"$undefined": true} is an undefined argument (startFor(champ, taken, undefined,
// kinds)), which JSON would otherwise turn into null. Functions: plan, rankAugments, rerollAdvice, tieBreak, nearTies, enemyMagic,
// startFor, rerolledBetween, stickerValue, whyBest, skillUp, mustHave, rankPicks, teamEdge, pairBoost, plus "rules"
// (the RULES table) and "version".
#pragma once

#include <memory>
#include <string>
#include <string_view>

namespace deeparam {

class Engine {
 public:
  Engine();
  ~Engine();
  Engine(const Engine&) = delete;
  Engine& operator=(const Engine&) = delete;

  /** Loads (or replaces) a site feed. False with `err` set on malformed JSON. */
  bool load(std::string_view name, std::string_view json, std::string* err = nullptr);
  /** JSON.stringify of a loaded feed ("" if it isn't loaded): the same data, for a host that dropped its own copy
   *  while this engine answered and needs it back. */
  std::string feed_json(std::string_view name) const;
  /** Calls an engine function; returns JSON.stringify of its result ("null" for undefined). Throws std::runtime_error
   *  for an unknown function, malformed arguments or an engine error. Calls on one Engine are serialized. */
  std::string call(std::string_view fn, std::string_view args_json);
  /** One {"fn": ..., "args": [...]} line (tools/golden.mjs's calls.jsonl format). */
  std::string call_line(std::string_view line);
  /** ENGINE_VERSION, the TS engine version this port matches. */
  static const char* version();

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace deeparam
