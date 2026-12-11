// Replays tools/build_path_cases.mjs's cases through build_path.cpp and compares each answer with the TypeScript one,
// byte for byte (JSON.stringify). The wrappers below are the same as the script's `W`: Sets, item rules and callbacks
// are built from plain ids on each side.
//
//   build_path_check --data <feeds dir> --cases <cases dir> [--fn name] [--show 5]
#include <cstdio>
#include <cstring>
#include <fstream>
#include <functional>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <unordered_map>

#include "engine_impl.hpp"

using namespace deeparam;
using eng::Ids;
using js::Val;

namespace {

std::string read_file(const std::string& p) {
  std::ifstream f(p, std::ios::binary);
  if (!f) throw std::runtime_error("cannot read " + p);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

std::unordered_map<std::string, Val> feeds;
std::unordered_map<std::string, Val> champs;

Val resolve(const Val& v) {
  if (v.is_arr()) {
    js::Arr out;
    for (const auto& x : v.items()) out.push_back(resolve(x));
    return Val(std::move(out));
  }
  if (v.is_obj()) {
    Val f = v.get("$feed");
    if (f.is_str()) {
      auto it = feeds.find(f.str());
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

const Val& kinds() { return feeds.at("damage-types"); }
const Val& picks() { return feeds.at("augment-picks"); }
std::string aug_name(double id) {
  Val n = picks().get("augments").get(id).get(0);
  return n.nullish() ? "#" + js::num_str(id) : js::to_string(n);
}
eng::ItemRules rules_of(const Val& taken) { return eng::item_rules(kinds(), eng::ids(taken)); }
eng::ItemSet owned(const Val& x) {
  if (x.get("plain").is_arr()) return eng::ItemSet::plain(eng::ids(x.get("plain")));
  return eng::ItemSet::owned(eng::ids(x));
}
/** null in the case file stands for an undefined argument. */
Val undef_if_null(const Val& v) { return v.is_null() ? Val() : v; }
Val build2(const eng::Build2& b) { return b ? Val::arr({eng::val(b->first), eng::val(b->second)}) : Val(nullptr); }
Val shift(const eng::Shift& s) { return Val::obj({{"build", s.build}, {"early", s.early}, {"by", s.by}, {"sure", s.sure}}); }
template <class T>
Val or_null(const std::optional<T>& x) { return x ? Val(*x) : Val(nullptr); }
Val strs(const std::vector<std::string>* xs) {
  if (!xs) return Val(nullptr);
  js::Arr a;
  for (const auto& s : *xs) a.emplace_back(s);
  return Val(std::move(a));
}
eng::NumSet num_set(const Val& v) {
  eng::NumSet s;
  for (const auto& x : v.items()) s.add(x.num());
  return s;
}

using Fn = std::function<Val(const Val&)>;
const std::map<std::string, Fn>& table() {
  static const std::map<std::string, Fn> t = {
      {"triggers", [](const Val& a) { return eng::triggers(a[0], a[1], a[2], a[3]); }},
      {"situational", [](const Val& a) {
         eng::shift_table_for(a[0].num());
         return eng::situational(a[1], a[2], a[3], a[4], eng::ids(a[5]), owned(a[6]), a[7].truthy() ? eng::AugName(aug_name) : nullptr);
       }},
      {"deadKinds", [](const Val& a) {
         js::Arr out;
         for (const auto& [k, v] : eng::dead_kinds(eng::ids(a[0]))) out.push_back(Val::arr({k, v}));
         return Val(std::move(out));
       }},
      {"pairFits", [](const Val& a) { return eng::pair_fits(a[0], undef_if_null(a[1])); }},
      {"pairOfKind", [](const Val& a) { return eng::pair_of_kind(a[0], undef_if_null(a[1])); }},
      {"augmentItemWhy", [](const Val& a) { return Val(eng::augment_item_why(a[0])); }},
      {"slotCue", [](const Val& a) { return eng::slot_cue(a[0], eng::ids(a[1]), a[2], a[3], a[4], aug_name); }},
      {"masterworkOrder", [](const Val& a) { return eng::masterwork_order(a[0], a[1]); }},
      {"shiftOf", [](const Val& a) {
         eng::shift_table_for(a[0].num());
         return shift(eng::shift_of(eng::ids(a[1]), a[2].num()));
       }},
      {"shiftSure", [](const Val& a) { return Val(eng::shift_sure(undef_if_null(a[0]), a[1].id())); }},
      {"classBuild", [](const Val& a) { return build2(eng::class_build(a[0], a[1], js::to_string(a[2]), a[3].truthy(), rules_of(a[4]))); }},
      {"ownBuild", [](const Val& a) {
         eng::Want w;
         if (a[4].has("type")) {
           w.is_type = true;
           w.type = js::to_string(a[4]["type"]);
         } else {
           w.style = js::to_string(a[4]["style"]);
           w.magic = a[4]["magic"].truthy();
         }
         return build2(eng::own_build(undef_if_null(a[0]), a[1], a[2], rules_of(a[3]), w));
       }},
      {"pickBuild", [](const Val& a) {
         return eng::pick_build(a[0], a[1], a[2], js::to_string(a[3]), eng::ids(a[4]), owned(a[5]), rules_of(a[6]), a[7], a[8], undef_if_null(a[9]));
       }},
      {"laterPicks", [](const Val& a) { return eng::later_picks(a[0], owned(a[1]), rules_of(a[2])); }},
      {"buyNow", [](const Val& a) { return eng::buy_now(a[0], a[1].num(), owned(a[2]), a[3].num(), a[4].is_str() ? a[4].str() : std::string(), a[5].truthy()); }},
      {"skillUp", [](const Val& a) {
         return Val(eng::skill_up(undef_if_null(a[0]), a[1], a[2].num(), eng::ids(a[3]), js::to_string(a[4]), a[5].is_null() ? 5 : a[5].num(), undef_if_null(a[6]),
                                  undef_if_null(a[7])));
       }},
      {"whyBest", [](const Val& a) {
         return eng::why_best(a[0].num(), js::to_string(a[1]), js::to_string(a[2]), eng::ids(a[3]), a[4], a[5], undef_if_null(a[6]));
       }},
      {"luckyBuild", [](const Val& a) { return eng::lucky_build(a[0]); }},
      {"mustHave", [](const Val& a) { return eng::val(eng::must_have(js::to_string(a[0])).order); }},
      {"enemyStats", [](const Val& a) {
         auto s = eng::enemy_stats(a[0], a[1].is_null() ? 18 : a[1].num());
         if (!s) return Val(nullptr);
         return Val::obj({{"got", Val::arr({s->got[0], s->got[1], s->got[2]})}, {"usual", Val::arr({s->usual[0], s->usual[1], s->usual[2]})}});
       }},
      {"penSecond", [](const Val& a) {
         const Val at = a[3];
         return eng::pen_second(a[0], eng::ids(a[1]), a[2].num(), [at](double id) { return js::coalesce(at.get(id), Val(3)).num(); },
                                a[4].is_null() ? std::nullopt : std::optional<double>(a[4].num()), a[5].num());
       }},
      {"placeAfter", [](const Val& a) {
         const Ids leg = eng::ids(a[3]);
         return eng::place_after(a[0], a[0].get(a[1].num()), a[2].num(), [leg](const Val& x) { return eng::includes(leg, eng::item_id(x.get("icon"))); });
       }},
      {"breakpoints", [](const Val& a) { return eng::breakpoints(a[0], a[1].num(), a[2].truthy(), num_set(a[3]), num_set(a[4])); }},
      {"situationLabel", [](const Val& a) { return Val(eng::situation_label(undef_if_null(a[0]))); }},
      {"startFor", [](const Val& a) { return eng::start_for(a[0], eng::ids(a[1]), undef_if_null(a[2]), a[3]); }},
      {"fillStart", [](const Val& a) {
         auto r = eng::fill_start(eng::ids(a[0]), eng::ids(a[1]), a[2].num(), a[3].get("recipes"));
         return r ? eng::val(*r) : Val(nullptr);
       }},
      {"ord", [](const Val& a) { return Val(eng::ord(a[0].num())); }},
      {"splitFor", [](const Val& a) { return eng::split_for(undef_if_null(a[0]), undef_if_null(a[1]), eng::ids(a[2])); }},
      {"withoutGated", [](const Val& a) {
         const Ids gated = eng::ids(a[1]);
         return eng::without_gated(a[0], [gated](const Val& it) { return eng::includes(gated, eng::item_id(it.get("icon"))); }, rules_of(a[2]));
       }},
      {"lookups", [](const Val& a) {
         const double id = a[0].num();
         const std::string st = js::to_string(a[1]);
         const Ids* q = eng::quest_items(id);
         const auto* up = eng::UPGRADES().find(id);
         return Val::obj({{"share", or_null(eng::style_share(st))}, {"type", or_null(eng::style_type(st))}, {"name", or_null(eng::style_name(st))},
                          {"quest", q ? eng::val(*q) : Val(nullptr)}, {"reward", or_null(eng::quest_reward(id))}, {"resist", strs(eng::resist_augments(id))},
                          {"disables", js::coalesce(eng::disables(id), Val(nullptr))}, {"slot", or_null(eng::slot_augment(id))},
                          {"upgrades", up ? eng::val(*up) : Val(nullptr)}});
       }},
      {"table", [](const Val& a) {
         eng::shift_table_for(a[1].num());
         const std::string n = js::to_string(a[0]);
         if (n == "AUGMENT_ITEMS") return eng::AUGMENT_ITEMS();
         if (n == "TYPE_SWITCH") return eng::TYPE_SWITCH();
         if (n == "LEAN_IN") return eng::LEAN_IN();
         if (n == "UPGRADE_TIMING") return eng::UPGRADE_TIMING();
         if (n == "CONVERTER_TIMING") return eng::CONVERTER_TIMING();
         if (n == "AUGMENT_OPENS") return eng::AUGMENT_OPENS();
         if (n == "GRIT_STACKS") return eng::GRIT_STACKS();
         if (n == "CONVERTERS") return eng::CONVERTERS();
         if (n == "CRIT_OVERCAP") return eng::CRIT_OVERCAP();
         if (n == "CORE_STRICTNESS") return eng::CORE_STRICTNESS();
         if (n == "BUY_SLOT") return eng::BUY_SLOT();
         if (n == "AUGMENT_SHIFT") return eng::AUGMENT_SHIFT();
         if (n == "CRIT_CONVERTERS" || n == "R_PASSIVE") {
           js::Arr out;
           for (const auto& s : n == "R_PASSIVE" ? eng::R_PASSIVE() : eng::CRIT_CONVERTERS()) out.emplace_back(s);
           return Val(std::move(out));
         }
         if (n == "PAIR_MIN_RATE") return Val(eng::PAIR_MIN_RATE());
         if (n == "SIM_KIT_SHORT") {
           js::Arr out;
           for (const auto& s : eng::SIM_KIT_SHORT()) out.emplace_back(s);
           return Val(std::move(out));
         }
         if (n == "UPGRADES") {
           Val out = Val::obj();
           for (const auto& [k, v] : eng::UPGRADES()) out.set(k, eng::val(v));
           return out;
         }
         throw std::runtime_error("unknown table " + n);
       }},
  };
  return t;
}

}  // namespace

int main(int argc, char** argv) {
  std::string data, cases, only;
  int show = 5;
  for (int i = 1; i + 1 < argc; i += 2) {
    if (!std::strcmp(argv[i], "--data")) data = argv[i + 1];
    else if (!std::strcmp(argv[i], "--cases")) cases = argv[i + 1];
    else if (!std::strcmp(argv[i], "--fn")) only = argv[i + 1];
    else if (!std::strcmp(argv[i], "--show")) show = std::atoi(argv[i + 1]);
  }
  if (data.empty() || cases.empty()) {
    std::fprintf(stderr, "usage: build_path_check --data <feeds dir> --cases <cases dir> [--fn name] [--show 5]\n");
    return 2;
  }
  for (const char* n : {"overlay", "damage-types", "augment-picks", "team-fit", "mechanism-profiles", "why-best"})
    feeds[n] = js::parse(read_file(data + "/" + n + ".json"));
  for (const auto& c : feeds["overlay"].get("champions").items()) champs[js::lower(js::to_string(c.get("id")))] = c;
  std::ifstream in(cases + "/calls.jsonl"), exp(cases + "/outs.jsonl");
  std::string line, want;
  std::map<std::string, std::pair<int, int>> stats;  // fn -> (same, total)
  int shown = 0;
  while (std::getline(in, line) && std::getline(exp, want)) {
    const Val c = js::parse(line);
    const std::string fn = js::to_string(c.get("fn"));
    if (!only.empty() && fn != only) continue;
    std::string got;
    try {
      got = js::stringify(table().at(fn)(resolve(c.get("args"))));
    } catch (const std::exception& e) {
      got = std::string("<threw: ") + e.what() + ">";
    }
    auto& s = stats[fn];
    s.second++;
    if (got == want) s.first++;
    else if (shown++ < show)
      std::printf("DIFF %s\n  call %.400s\n  want %.600s\n  got  %.600s\n", fn.c_str(), line.c_str(), want.c_str(), got.c_str());
  }
  int same = 0, total = 0;
  for (const auto& [fn, s] : stats) {
    std::printf("%-16s %d/%d identical\n", fn.c_str(), s.first, s.second);
    same += s.first;
    total += s.second;
  }
  std::printf("all              %d/%d identical\n", same, total);
  return same == total ? 0 : 1;
}
