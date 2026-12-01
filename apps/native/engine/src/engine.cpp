// deeparam::Engine: feeds, argument references ($feed, $champ) and the call table.
#include "deeparam/engine.h"

#include <cstdlib>
#include <cstring>
#include <functional>
#include <mutex>
#include <stdexcept>
#include <unordered_map>

#include "deeparam/engine_capi.h"
#include "engine_impl.hpp"

namespace deeparam {

using eng::Ids;
using js::Val;

namespace {

std::string feed_name(std::string_view n) {
  std::string s(n);
  if (s.size() > 5 && s.compare(s.size() - 5, 5, ".json") == 0) s.resize(s.size() - 5);
  return s;
}

Val arg(const Val& args, size_t i) { return args.get(i); }
std::string str_arg(const Val& args, size_t i) { return js::to_string(args.get(i)); }
Ids ids_arg(const Val& args, size_t i) { return eng::ids(args.get(i)); }
std::vector<std::string> strs(const Val& v) {
  std::vector<std::string> out;
  for (const auto& x : v.items()) out.push_back(js::to_string(x));
  return out;
}
/** A default parameter: undefined takes the default (JS), anything else is passed. */
Val or_default(const Val& v, Val d) { return v.is_undef() ? d : v; }

using Fn = std::function<Val(const Val&)>;

const std::unordered_map<std::string, Fn>& table() {
  static const std::unordered_map<std::string, Fn> t = {
      {"plan", [](const Val& a) { return eng::plan(arg(a, 0)); }},
      {"rankAugments", [](const Val& a) { return eng::rank_augments(arg(a, 0), str_arg(a, 1), ids_arg(a, 2), or_default(arg(a, 3), Val::obj())); }},
      {"rerollAdvice", [](const Val& a) { return eng::reroll_advice(arg(a, 0), arg(a, 1), arg(a, 2), ids_arg(a, 3), or_default(arg(a, 4), Val::obj())); }},
      {"tieBreak", [](const Val& a) { return eng::tie_break(arg(a, 0), str_arg(a, 1), ids_arg(a, 2), arg(a, 3), arg(a, 4)); }},
      {"nearTies", [](const Val& a) { return eng::near_ties(arg(a, 0), str_arg(a, 1), arg(a, 2)); }},
      {"enemyMagic", [](const Val& a) { return eng::enemy_magic(arg(a, 0), arg(a, 1)); }},
      {"startFor", [](const Val& a) { return eng::start_for(arg(a, 0), ids_arg(a, 1), arg(a, 2), arg(a, 3)); }},
      {"rerolledBetween", [](const Val& a) { return eng::rerolled_between(ids_arg(a, 0), ids_arg(a, 1)); }},
      {"stickerValue", [](const Val& a) {
         return eng::sticker_value(str_arg(a, 0), arg(a, 1), arg(a, 2), arg(a, 3), or_default(arg(a, 4), Val(1)).num(),
                                   a.get(5).is_undef() ? Ids{} : ids_arg(a, 5));
       }},
      {"whyBest", [](const Val& a) { return eng::why_best(arg(a, 0).num(), str_arg(a, 1), str_arg(a, 2), ids_arg(a, 3), arg(a, 4), arg(a, 5), arg(a, 6)); }},
      {"skillUp", [](const Val& a) {
         return Val(eng::skill_up(arg(a, 0), arg(a, 1), arg(a, 2).num(), ids_arg(a, 3), str_arg(a, 4), or_default(arg(a, 5), Val(5)).num(), arg(a, 6), arg(a, 7)));
       }},
      {"mustHave", [](const Val& a) { return eng::val(eng::must_have(str_arg(a, 0)).order); }},
      {"rankPicks", [](const Val& a) { return eng::rank_picks(arg(a, 0), strs(arg(a, 1)), strs(arg(a, 2))); }},
      {"teamEdge", [](const Val& a) { return Val(eng::team_edge(arg(a, 0), strs(arg(a, 1)))); }},
      {"pairBoost", [](const Val& a) { return eng::pair_boost(arg(a, 0), str_arg(a, 1), str_arg(a, 2)); }},
      {"rules", [](const Val&) { return eng::rules_table(); }},
      {"version", [](const Val&) { return Val(eng::ENGINE_VERSION); }},
  };
  return t;
}

}  // namespace

struct Engine::Impl {
  std::mutex mu;
  std::unordered_map<std::string, Val> feeds;
  std::unordered_map<std::string, Val> champs;  // lower-case id -> overlay entry (first one, as Map(...) keeps the last)

  void index_champs() {
    champs.clear();
    auto it = feeds.find("overlay");
    if (it == feeds.end()) return;
    // new Map(champs.map((c) => [c.id.toLowerCase(), c])): a later duplicate replaces an earlier one
    for (const auto& c : it->second.get("champions").items()) champs[js::lower(js::to_string(c.get("id")))] = c;
  }

  Val resolve(const Val& v) {
    if (v.is_arr()) {
      js::Arr out;
      out.reserve(v.size());
      for (const auto& x : v.items()) out.push_back(resolve(x));
      return Val(std::move(out));
    }
    if (v.is_obj()) {
      if (v.get("$undefined").truthy()) return Val();  // an undefined argument (JSON has no way to say it)
      Val f = v.get("$feed");
      if (f.is_str()) {
        auto it = feeds.find(feed_name(f.str()));
        return it == feeds.end() ? Val(nullptr) : it->second;
      }
      Val c = v.get("$champ");
      if (c.is_str()) {
        auto it = champs.find(js::lower(c.str()));
        return it == champs.end() ? Val() : it->second;
      }
      Val out = Val::obj();
      for (const auto& [k, x] : v.entries()) out.set(k, resolve(x));
      return out;
    }
    return v;
  }
};

Engine::Engine() : impl_(std::make_unique<Impl>()) {}
Engine::~Engine() = default;

const char* Engine::version() { return eng::ENGINE_VERSION; }

bool Engine::load(std::string_view name, std::string_view json, std::string* err) {
  Val v;
  try {
    v = js::parse(json);
  } catch (const std::exception& e) {
    if (err) *err = e.what();
    return false;
  }
  std::lock_guard<std::mutex> lock(impl_->mu);
  impl_->feeds[feed_name(name)] = std::move(v);
  if (feed_name(name) == "overlay") impl_->index_champs();
  return true;
}

std::string Engine::feed_json(std::string_view name) const {
  std::lock_guard<std::mutex> lock(impl_->mu);
  auto it = impl_->feeds.find(feed_name(name));
  return it == impl_->feeds.end() ? std::string() : js::stringify(it->second);
}

std::string Engine::call(std::string_view fn, std::string_view args_json) {
  const auto& t = table();
  auto it = t.find(std::string(fn));
  if (it == t.end()) throw std::runtime_error("unknown engine function: " + std::string(fn));
  std::lock_guard<std::mutex> lock(impl_->mu);
  Val args = args_json.empty() ? Val::arr() : js::parse(args_json);
  if (!args.is_arr()) throw std::runtime_error("engine call arguments must be a JSON array");
  Val out = it->second(impl_->resolve(args));
  return js::stringify(out);
}

std::string Engine::call_line(std::string_view line) {
  Val v = js::parse(line);
  const std::string fn = js::to_string(v.get("fn"));
  const auto& t = table();
  auto it = t.find(fn);
  if (it == t.end()) throw std::runtime_error("unknown engine function: " + fn);
  std::lock_guard<std::mutex> lock(impl_->mu);
  Val args = v.get("args");
  if (!args.is_arr()) args = Val::arr();
  return js::stringify(it->second(impl_->resolve(args)));
}

}  // namespace deeparam

// ---------------------------------------------------------------------------------------------------------------
// C interface

struct DeepEngine {
  deeparam::Engine engine;
  std::string error;
};

namespace {
char* dup(const std::string& s) {
  char* p = static_cast<char*>(std::malloc(s.size() + 1));
  if (p) std::memcpy(p, s.c_str(), s.size() + 1);
  return p;
}
}  // namespace

extern "C" {

DeepEngine* deeparam_engine_new(void) { return new DeepEngine(); }
void deeparam_engine_free(DeepEngine* e) { delete e; }

int deeparam_engine_load(DeepEngine* e, const char* name, const char* json, size_t len) {
  e->error.clear();
  return e->engine.load(name, std::string_view(json, len), &e->error) ? 0 : -1;
}

char* deeparam_engine_call(DeepEngine* e, const char* fn, const char* args_json, size_t len) {
  e->error.clear();
  try {
    return dup(e->engine.call(fn, std::string_view(args_json, len)));
  } catch (const std::exception& ex) {
    e->error = ex.what();
    return nullptr;
  }
}

const char* deeparam_engine_error(DeepEngine* e) { return e->error.c_str(); }
void deeparam_engine_free_string(char* s) { std::free(s); }
const char* deeparam_engine_version(void) { return deeparam::Engine::version(); }

}  // extern "C"
