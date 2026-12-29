// build-engine.ts "Enemy team" up to plan(): enemy damage and triggers, situational items, build styles, the augment
// pull tables, the build switch (pickBuild), later picks, skills, why-best, breakpoints, starts, splits, gated items.
// One function per TS function, same order of operations (PORTING.md).
#include <algorithm>
#include <atomic>
#include <functional>
#include <cstddef>
#include <cctype>
#include <cmath>
#include <limits>
#include <map>
#include <memory>
#include <stdexcept>
#include <unordered_map>

#include "engine_impl.hpp"

namespace deeparam::eng {

namespace {

constexpr double INF = std::numeric_limits<double>::infinity();

/** arr.includes(s) for a string. */
bool has_str(const Val& arr, std::string_view s) {
  for (const auto& x : arr.items()) if (x.is_str() && x.str() == s) return true;
  return false;
}
/** arr.includes(x) for a number (SameValueZero). */
bool has_num(const Val& arr, double x) {
  for (const auto& y : arr.items())
    if (y.is_num() && (y.n == x || (x != x && y.n != y.n))) return true;
  return false;
}
/** arr.includes(x) for any value (SameValueZero). */
bool has_val(const Val& arr, const Val& x) {
  for (const auto& y : arr.items()) if (js::same_value_zero(y, x)) return true;
  return false;
}
/** [...a, ...b, ...] over arrays (callers coalesce to [] first, as the TS does with `?? []`). */
js::Arr cat(std::initializer_list<Val> xs) {
  js::Arr out;
  for (const auto& x : xs) for (const auto& v : x.items()) out.push_back(v);
  return out;
}
/** `x ?? []` where the result is only read: undefined stands for the empty array (items() of it is a static empty
 *  list), so iterating a temporary never touches a freed array. */
Val arr_or_empty(const Val& v) { return v.nullish() ? Val() : v; }
/** k.items[String(id)] ?? [] */
Val tags_of(const Val& k, double id) { return arr_or_empty(k.get("items").get(key(id))); }
/** The end index Array.prototype.slice(0, end) uses. */
size_t slice_end(double end, size_t len) {
  if (std::isnan(end)) return 0;
  double e = std::trunc(end);
  if (e < 0) e = std::max(0.0, static_cast<double>(len) + e);
  else e = std::min(e, static_cast<double>(len));
  return static_cast<size_t>(e);
}
Val slice(const Val& a, double start, double end = INF) {
  const auto& xs = a.items();
  size_t s = slice_end(start, xs.size()), e = slice_end(end, xs.size());
  js::Arr out;
  for (size_t i = s; i < e; ++i) out.push_back(xs[i]);
  return Val(std::move(out));
}
std::string pct(double x) { return js::num_str(js::math_round(x * 100)) + "%"; }
AugName or_default_name(const AugName& f) {
  if (f) return f;
  return [](double id) { return "#" + js::num_str(id); };
}

const StrSet BURSTY{"Burst", "Assassin"};
const StrSet CATCH{"Catcher", "Vanguard"};
const NumSet SUSTAIN_ITEMS{3072, 3153, 3074, 4633, 3146, 6610, 6673, 3065, 3083};
const char* shield_augment(const Val& a) {
  // SHIELD_AUGMENTS[a]: { 1180: "Big Brain", 180: "Big Brain", 2131: "Don't Change the Channel", 1333: "Escape Plan" }
  const std::string k = js::to_string(a);
  if (k == "1180" || k == "180") return "Big Brain";
  if (k == "2131") return "Don't Change the Channel";
  if (k == "1333") return "Escape Plan";
  return nullptr;
}
/** TS shieldAugment: Don't Change the Channel counts only on champions in dctc-strength.json's strong list (dctcStrength). */
const char* shield_augment_of(const std::string& champ, const Val& a) {
  const char* s = shield_augment(a);
  if (!s || js::to_string(a) != "2131" || !rule("dctcStrength")) return s;
  std::string c = champ;
  for (auto& ch : c) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
  for (const auto& x : data("dctc-strength").get("strong").items()) {
    std::string y = js::to_string(x);
    for (auto& ch : y) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    if (y == c) return s;
  }
  return nullptr;
}
const NumSet SHIELD_ITEMS{6617, 6620, 3504, 6616, 3107, 3190, 3222, 6621, 3053, 3040, 3156};
struct Proven {
  const char* when;
  Ids items;
  bool armor;  // items === "armor"
  const char* trigger;
};
const std::vector<Proven>& PROVEN() {
  static const std::vector<Proven> p{{"Vs magic damage", {2504, 3065, 3111}, false, "magic"}, {"Vs auto attacks", {}, true, "marksmen"},
                                       {"Vs high health", {3036, 6653}, false, "health"}};
  return p;
}
const NumSet CC_ITEMS{3111, 3140, 3139, 6035};
/** BUILD_CHANGERS[id] (nullptr when none). */
const std::vector<std::string>* build_changers(double id) {
  static const NumMap<std::vector<std::string>> m = [] {
    NumMap<std::vector<std::string>> x;
    x.set(1029, {"onhit"}); x.set(2018, {"ap"}); x.set(2123, {"ap"}); x.set(1388, {"ap"}); x.set(1205, {"ap"});
    x.set(1206, {"lethality", "fighter"}); x.set(3049, {"tank"}); x.set(1324, {"tank"}); x.set(1353, {"tank"});
    return x;
  }();
  return m.find(id);
}
/** MEASURED_SWITCHES[id] (nullptr when none). */
const char* measured_switch(double id) { return id == 1029 ? "onhit" : nullptr; }

}  // namespace

/** SUSTAIN_ITEMS.has(id) (counterInCore's healer count, plan.cpp). */
bool is_sustain_item(double id) { return SUSTAIN_ITEMS.has(id); }
/** CC_ITEMS.has(id) (which rule a kit swap credits, plan.cpp). */
bool is_cc_item(double id) { return CC_ITEMS.has(id); }
bool is_shield_item(double id) { return SHIELD_ITEMS.has(id); }

/** TS defensiveBuild: -1 with no finished legendary, else 1 when at least half of them carry no damage kind. */
int defensive_build(const std::vector<double>& items, const Val& k) {
  NumSet boots;
  for (const auto& b : arr_or_empty(k.get("boots")).items()) boots.add(b.num());
  double legs = 0, def = 0;
  for (double x : items) {
    const double i = owned_id(x);
    if (js::coalesce(k.get("recipes").get(i).get(1), Val(0)).num() < 2000 || boots.has(base(i))) continue;
    legs++;
    bool dmg = false;
    for (const auto& t : tags_of(k, base(i)).items())
      if (t.is_str() && (t.str() == "ad" || t.str() == "ap" || t.str() == "as" || t.str() == "crit")) { dmg = true; break; }
    if (!dmg) def++;
  }
  if (legs == 0) return -1;
  return def * 2 >= legs ? 1 : 0;
}

/** TS attackerCount: how many of these players will fight with auto attacks for the rest of the game: each one's chance
 *  to end with mostly attack-speed or crit legendaries (breakpoints.json `attackers`), added up. */
double attacker_count(const Val& players, const Val& k) {
  static const Val data_ = data("breakpoints").get("attackers");
  const Val habit = data_.get("habit"), any = data_.get("any"), fits = data_.get("fit");
  NumSet boots;
  if (k.truthy()) for (const auto& b : arr_or_empty(k.get("boots")).items()) boots.add(b.num());
  double n = 0;
  for (const auto& p : players.items()) {
    double legs = 0, hits = 0;
    if (k.truthy())
      for (const auto& x : arr_or_empty(p.get("items")).items()) {
        const double i = owned_id(x.num());
        if (js::coalesce(k.get("recipes").get(i).get(1), Val(0)).num() < 2000 || boots.has(base(i))) continue;
        legs++;
        for (const auto& t : tags_of(k, base(i)).items())
          if (t.is_str() && (t.str() == "as" || t.str() == "crit")) { hits++; break; }
      }
    const Val fit = fits.get(std::min(legs, static_cast<double>(fits.items().size()) - 1));
    const double usual = js::coalesce(habit.get(champ_key(js::to_string(p.get("champ")))), any).num();
    n += 1 / (1 + std::exp(-(fit.get(0).num() * usual + fit.get(1).num() * (2 * hits - legs) + fit.get(2).num())));
  }
  return std::floor(n + 0.5);
}

/** TS frontCount: enemy frontliners by what they built; class (Warden/Vanguard/Juggernaut) before a legendary. */
double front_count(const Val& enemies, const Val& k, const Val& fit) {
  const Val champs = fit.get("champions");
  double n = 0;
  for (const auto& e : enemies.items()) {
    std::vector<double> its;
    for (const auto& i : arr_or_empty(e.get("items")).items()) its.push_back(i.num());
    const int d = k.truthy() ? defensive_build(its, k) : -1;
    bool hit = d == 1;
    if (d == -1)
      for (const auto& a : arr_or_empty(champs.get(key_in_or(champs, js::to_string(e.get("champ")))).get(1)).items())
        if (a.is_str() && TANKY.has(a.str())) { hit = true; break; }
    if (hit) n++;
  }
  return n;
}

/** TS shieldCount: enemies who own a shield item or are at or above shield-profile.json's cut; one missing from the
 *  profile counts by class (Enchanter). */
template <class Arch, class Owns>
double shield_count(const Val& enemies, Arch arch, Owns owns) {
  const Val& sp = data("shield-profile");
  const Val champs = sp.get("champions");
  const double cut = sp.get("cut").num();
  double n = 0;
  for (const auto& e : enemies.items()) {
    bool hit = owns(e);
    const std::string c = js::to_string(e.get("champ"));
    if (!hit) {
      const Val v = champs.get(key_in_or(champs, c));
      if (v.is_undef()) { for (const auto& a : arch(e).items()) if (a.is_str() && a.str() == "Enchanter") { hit = true; break; } }
      else hit = v.num() >= cut;
    }
    if (hit) n++;
  }
  return n;
}

/** TS ccCount: enemies whose champion is at or above cc-profile.json's cut; one missing from it counts by class
 *  (Catcher/Vanguard). */
template <class Arch>
double cc_count(const Val& enemies, Arch arch) {
  const Val& cp = data("cc-profile");
  const Val champs = cp.get("champions");
  const double cut = cp.get("cut").num();
  double n = 0;
  for (const auto& e : enemies.items()) {
    const std::string c = js::to_string(e.get("champ"));
    const Val v = champs.get(key_in_or(champs, c));
    bool hit = false;
    if (v.is_undef()) { for (const auto& a : arch(e).items()) if (a.is_str() && CATCH.has(a.str())) { hit = true; break; } }
    else hit = v.num() >= cut;
    if (hit) n++;
  }
  return n;
}

/** TS healerCount: enemies with a sustain item, or (kitHealers) a champion at or above heal-profile.json's cut. */
double healer_count(const Val& enemies) {
  const Val& hp = data("heal-profile");
  const Val champs = hp.get("champions");
  const double cut = hp.get("cut").num();
  const bool on = rule("kitHealers");
  double n = 0;
  for (const auto& e : enemies.items()) {
    if (!e.get("champ").truthy()) continue;
    bool heals = false;
    for (const auto& i : arr_or_empty(e.get("items")).items()) if (SUSTAIN_ITEMS.has(base(i.num()))) { heals = true; break; }
    if (!heals && on) {
      // healAugments: the champion's usual healing times the lifts of the healing augments it holds
      double lift = 1;
      if (rule("healAugments")) {
        static const Val augs = data("heal-augments").get("augments");
        NumSet seen;
        for (const auto& a : arr_or_empty(e.get("augments")).items()) {
          if (seen.has(a.num())) continue;
          seen.add(a.num());
          const Val l = augs.get(key(a.num())).get("lift");
          if (l.is_num()) lift *= l.num();
        }
      }
      heals = champs.get(key_in_or(champs, js::to_string(e.get("champ")))).num_or(0) * lift >= cut;
    }
    if (heals) n += 1;
  }
  return n;
}

/** TS allyAntiHeal: an ally holds anti-heal that isn't reactive (Thornmail and Bramble Vest wound only attackers), or
 *  (duoCover) a regular teammate's own games put their chance of bringing it at DUO_COVER_LIKELY or more. */
bool ally_anti_heal(const Val& allies) {
  static const NumSet reactive{3076, 3075};
  static const NumSet anti{3076, 3075, 3033, 3123, 3165, 3916, 6609};
  const bool duo = rule("duoCover");
  for (const auto& a : arr_or_empty(allies).items()) {
    for (const auto& i : arr_or_empty(a.get("items")).items())
      if (anti.has(base(i.num())) && !reactive.has(base(i.num()))) return true;
    if (duo && a.get("antiHealSoon").num_or(0) >= 0.5) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Enemy team

Val enemy_magic(const Val& k, const Val& enemies) {
  // new Map(Object.entries(k.champions).map(([a, m]) => [a.toLowerCase(), m]))
  StrMap<Val> lower;
  for (const auto& [a, m] : k.get("champions").entries()) lower.set(js::lower(a), m);
  std::vector<double> mixes;
  for (const auto& e : enemies.items()) {
    if (!e.get("champ").truthy()) continue;
    double ap = 0, ad = 0;
    if (rule("itemDamageMix"))
      for (const auto& id : e.get("items").items()) {
        const Val g = arr_or_empty(k.get("items").get(key(base(id.num()))));
        if (has_str(g, "ap") && !has_str(g, "ad")) ap += 1;
        if (has_str(g, "ad") && !has_str(g, "ap")) ad += 1;
      }
    const Val* m = lower.find(js::lower(js::to_string(e.get("champ"))));
    const double mix = (m && !m->nullish()) ? m->num() : 0.5;
    mixes.push_back((2 * mix + ap) / (2 + ap + ad));
  }
  if (mixes.empty()) return Val(nullptr);
  double sum = 0;
  for (double x : mixes) sum = sum + x;
  return Val(sum / static_cast<double>(mixes.size()));
}

double shield_note_count(const Val& enemies, const Val& fit) {
  const Val fit_champs = fit.get("champions");
  auto arch = [&](const Val& e) { return arr_or_empty(fit_champs.get(key_in_or(fit_champs, js::to_string(e.get("champ")))).get(1)); };
  auto owns = [](const Val& e) {
    for (const auto& i : arr_or_empty(e.get("items")).items()) if (SHIELD_ITEMS.has(base(i.num()))) return true;
    return false;
  };
  double n = 0;
  for (const auto& e : arr_or_empty(enemies).items()) {
    if (!e.get("champ").truthy()) continue;
    bool hit = shield_count(Val(js::Arr{e}), arch, owns) > 0;
    if (!hit)
      for (const auto& a : arr_or_empty(e.get("augments")).items())
        if (shield_augment_of(js::to_string(e.get("champ")), a)) { hit = true; break; }
    if (hit) n += 1;
  }
  return n;
}

Val triggers(const Val& k, const Val& fit, const Val& enemies, const Val& allies) {
  js::Arr list;
  for (const auto& e : enemies.items()) if (e.get("champ").truthy()) list.push_back(e);
  const Val fit_champs = fit.get("champions");
  auto arch = [&](const Val& e) { return arr_or_empty(fit_champs.get(key_in_or(fit_champs, js::to_string(e.get("champ")))).get(1)); };
  auto count = [&](const StrSet& set) {
    double n = 0;
    for (const auto& e : list) {
      bool any = false;
      for (const auto& a : arch(e).items()) if (a.is_str() && set.has(a.str())) { any = true; break; }
      if (any) n += 1;
    }
    return n;
  };
  auto tags = [&](const Val& e) {
    std::vector<Val> out;
    for (const auto& i : e.get("items").items())
      for (const auto& t : tags_of(k, base(i.num())).items()) out.push_back(t);
    return out;
  };
  auto owns = [&](const Val& e, const NumSet& set) {
    for (const auto& i : e.get("items").items()) if (set.has(base(i.num()))) return true;
    return false;
  };
  double tanky = 0, crit = 0, healers = 0, shielders = 0, marksmen = 0;
  const double cc = cc_count(Val(list), arch);
  for (const auto& e : list) {
    bool t = false;
    for (const auto& a : arch(e).items()) if (a.is_str() && TANKY.has(a.str())) { t = true; break; }
    if (!t) {
      double n = 0;
      for (const auto& x : tags(e)) if (x.is_str() && (x.str() == "armor" || x.str() == "mr")) n += 1;
      t = n >= 2;
    }
    if (t) tanky += 1;
  }
  for (const auto& e : list) {
    double n = 0;
    for (const auto& x : tags(e)) if (x.is_str() && x.str() == "crit") n += 1;
    if (n >= 2) crit += 1;
  }
  // countTriggers' "Vs healing" counts sustain items only (the hand list went with the champion-specific lists, Nico
  // 2026-11-30); kitHealers adds champions that heal a lot, measured from the archive (heal-profile.json)
  for (const auto& e : list) if (owns(e, SUSTAIN_ITEMS)) healers += 1;
  shielders = shield_count(Val(list), arch, [&](const Val& e) { return owns(e, SHIELD_ITEMS); });
  marksmen = attacker_count(Val(list), k);
  const Val magic_v = enemy_magic(k, Val(list));
  const bool has_magic = !magic_v.is_null();
  const double magic = has_magic ? magic_v.num() : 0;
  auto n = [](double x, const std::string& what) { return js::num_str(x) + " " + (x == 1 ? "enemy" : "enemies") + " " + what + "."; };
  std::vector<std::string> big;
  if (rule("shieldAugments")) {
    // each shield augment with how many enemies hold it
    StrSet seen;
    std::map<std::string, int> cnt;
    for (const auto& e : list) {
      StrSet mine;
      for (const auto& a : arr_or_empty(e.get("augments")).items())
        if (const char* s = shield_augment_of(js::to_string(e.get("champ")), a)) mine.add(s);
      for (const auto& s : mine.order) { seen.add(s); ++cnt[s]; }
    }
    for (const auto& s : seen.order) big.push_back(cnt[s] > 1 ? s + " (" + std::to_string(cnt[s]) + " enemies)" : s);
  }
  const std::string shield_aug = big.size() ? "Enemy " + js::join(big, " and ") + ": Shield Reaver cuts the shield." : "";
  Val proven = Val::obj({
      {"Vs magic damage", has_magic && magic >= 0.65 ? "Enemy damage is about " + pct(magic) + " magic." : ""},
      // Armor cut the share of physical damage taken vs 2+ marksmen (-7 ± 3 pts, placebo -2 ± 1), and as much vs 2+ enemies
      // counted by their attack-speed/crit builds (attackerCount, 2026-12-11).
      {"Vs auto attacks", marksmen >= 2 ? n(marksmen, "fight with auto attacks") : ""},
      {"Vs heavy crowd control", rule("ccCounters") && cc >= 3 ? n(cc, "lock you down") : ""},
  });
  if (!shield_aug.empty()) proven.set("Vs shields", shield_aug);
  // shieldReaver: 2+ enemies who shield light it too (the count alone stays dormant under countTriggers)
  else if (rule("shieldReaver") && shielders >= 2) proven.set("Vs shields", n(shielders, "shield themselves or allies"));
  // hpCounters: the enemy team's health over the breakpoints cut (as breakpoints())
  {
    std::string hp_why;
    if (rule("hpCounters")) {
      const auto st = enemy_stats(Val(list));
      if (st) {
        const double v = js::math_round(st->got[0]), cut = js::math_round(st->usual[0] * data("breakpoints").get("cut").get("hp").num());
        if (v >= cut) hp_why = "Enemy health heading for about " + js::num_str(v) + " (tanky from " + js::num_str(cut) + ").";
      }
    }
    proven.set("Vs high health", hp_why);
  }
  // kitHealers: 2+ enemies who heal a lot (kit or sustain item) and no ally applying anti-heal often
  if (rule("kitHealers")) {
    const double h = healer_count(Val(list));
    if (h >= 2 && !ally_anti_heal(allies)) proven.set("Vs healing", n(h, "heal a lot"));
  }
  if (!rule("countTriggers")) return proven;
  Val out = js::spread(proven);
  out.set("Vs tanks", tanky >= 2 ? n(tanky, tanky == 1 ? "is tanky" : "are tanky") : "");
  out.set("Vs burst", count(BURSTY) >= 2 ? n(count(BURSTY), "deal burst damage") : "");
  out.set("Vs healing", js::or_(proven.get("Vs healing"), Val(healers >= 2 ? n(healers, "heal a lot") : "")));
  out.set("Vs physical damage", has_magic && magic <= 0.35 ? "Enemy damage is about " + pct(1 - magic) + " physical." : "");
  out.set("Vs mixed damage", has_magic && magic > 0.4 && magic < 0.6 ? "Enemy damage is mixed." : "");
  out.set("Vs crit carries", crit >= 1 ? n(crit, "build crit") : "");
  out.set("Vs shields", !shield_aug.empty() ? shield_aug : (shielders >= 2 ? n(shielders, "shield themselves or allies") : ""));
  out.set("Vs heavy crowd control", cc >= 3 ? n(cc, "lock you down") : "");
  return out;
}

Val situational(const Val& champ, const Val& k, const Val& fit, const Val& enemies, const Ids& taken, const ItemSet& skip,
                const AugName& aug_name0, const NumSet* style_items, const Val& allies, const Val& headliner) {
  const AugName aug_name = or_default_name(aug_name0);
  const Val own = arr_or_empty(champ.get("situational"));
  const Val c_items = arr_or_empty(champ.get("items")), c_rest = arr_or_empty(champ.get("rest")), c_full = arr_or_empty(champ.get("full"));
  // Measured augment -> item patterns the champion's list doesn't already have.
  std::string prefix;
  {
    Val icon;
    for (const auto& it : cat({c_items, own})) if (it.get("icon").truthy()) { icon = it.get("icon"); break; }
    prefix = js::strip_png_id(icon.nullish() ? std::string() : js::to_string(icon));
  }
  // The patterns are measured over all champions: an AD item from one (Jeweled Gauntlet -> Infinity Edge) only fits a
  // build with no AD items when ADAPt turns that AD into AP.
  bool has_ad = false;
  for (const auto& it : cat({c_items, c_rest, c_full}))
    if (it.get("icon").truthy() && has_str(tags_of(k, item_id(it.get("icon"))), "ad")) { has_ad = true; break; }
  auto fits_build = [&](double id) { return has_ad || includes(taken, ADAPT) || !has_str(tags_of(k, id), "ad"); };
  // Where the archive measured the pattern on this kind of champion, that decides (pairFits); else the type guard.
  const Val type_share = champ.get("typeShare");
  // pairCritFit: a pattern's crit item needs the champion's own crit buys (critShare at least TYPE_MIN) unless ADAPt
  const Val crit_share = js::coalesce(champ.get("critShare"), champ.get("styleShare").get("crit"));
  auto crit_fit = [&](double id) {
    return !rule("pairCritFit") || crit_share.nullish() || crit_share.num() >= TYPE_MIN || includes(taken, ADAPT) || !has_str(tags_of(k, id), "crit");
  };
  auto fits_pair = [&](const Val& x) {
    const Val r = pair_fits(x, type_share);
    const bool f = !r.nullish() ? r.truthy() : fits_build(x.get("item").num());
    return f && crit_fit(x.get("item").num());
  };
  const Val recipes = k.get("recipes");
  const Val boots = k.get("boots");
  // augmentItemsOwn: only an item the champion's own players build (no list: as before)
  const Val bought = champ.get("bought");
  auto own_built = [&](double id) {
    if (!rule("augmentItemsOwn") || !(bought.is_arr() && bought.size() > 0)) return true;
    const double o = owned_id(id);
    if (has_num(boots, o) || js::coalesce(recipes.get(o).get(1), Val(0.0)).num() < 2000) return true;
    for (const auto& b : bought.items()) if (owned_id(b.get(0).num()) == o) return true;
    return style_items != nullptr && style_items->has(o);
  };
  js::Arr extra;
  if (rule("augmentItems")) {
    js::Arr all = AUGMENT_ITEMS().items();
    js::sort_by(all, [](const Val& x, const Val& y) { return y.get("rate").num() - x.get("rate").num(); });
    auto cond = [&](const Val& x) {
      const double item = x.get("item").num();
      if (!includes(taken, x.get("augment").num())) return false;
      if (!recipes.get(item).truthy()) return false;
      for (const auto& it : own.items()) if (item_id(it.get("icon")) == item) return false;
      if (skip.has(item)) return false;
      return fits_pair(x);
    };
    for (size_t n = 0; n < all.size(); ++n) {
      if (!cond(all[n])) continue;
      size_t first = all.size();
      for (size_t m = 0; m < all.size(); ++m) {
        const Val& y = all[m];
        if (js::strict_eq(y.get("augment"), all[n].get("augment")) && cond(y)) { first = m; break; }
      }
      if (first != n) continue;
      // augmentItemLead: the augment's most-built item gives way to one of its other items with a clear real lead
      Val x = all[n];
      if (champ.truthy()) {
        Ids mates;
        js::Arr src = AUGMENT_ITEMS().items();
        for (const Val& y : src) if (js::strict_eq(y.get("augment"), x.get("augment")) && cond(y)) mates.push_back(y.get("item").num());
        const double pick = lead_pick(js::to_string(champ.get("id")), x.get("item").num(), mates);
        for (const Val& y : src) if (js::strict_eq(y.get("augment"), x.get("augment")) && cond(y) && y.get("item").num() == pick) { x = y; break; }
      }
      const double item = x.get("item").num();
      extra.push_back(Val::obj({{"name", recipes.get(item).get(0)},
                                {"icon", prefix + js::num_str(220000 + item) + ".png"},
                                {"when", "With " + js::to_string(x.get("augmentName"))},
                                {"why", augment_item_why(pair_of_kind(x, type_share))},
                                {"augments", Val::arr({x.get("augment")})}}));
    }
  }
  // Every other augment you took: items its holders finish clearly more often than the same champion's players
  // without it (EB-shrunk build pull >= SHIFT_SWAP_MIN), matching this champion's own build's damage type.
  if (rule("augmentShift") && !taken.empty()) {
    auto pure = [](const Val& t) -> std::string {
      return has_str(t, "ad") && !has_str(t, "ap") ? "ad" : has_str(t, "ap") && !has_str(t, "ad") ? "ap" : "";
    };
    StrSet tags;
    for (const auto& it : cat({c_items, c_rest, c_full}))
      tags.add(it.get("icon").truthy() ? pure(tags_of(k, item_id(it.get("icon")))) : "");
    auto fits = [&](double id) {
      const std::string p0 = pure(tags_of(k, id));
      return p0.empty() || tags.has(p0);
    };
    NumSet known;
    for (const auto& it : own.items()) known.add(item_id(it.get("icon")));
    for (const auto& it : extra) known.add(item_id(it.get("icon")));
    struct Cand {
      double pull, by;
      bool sure;
    };
    NumMap<Cand> cand;
    for (double a : taken)
      for (const auto& [i, v] : AUGMENT_SHIFT().get(key(a)).entries()) {
        const double id = Val(i).num_coerce();
        if (known.has(id) || skip.has(id) || !recipes.get(id).truthy() || has_num(boots, id) || !fits(id) || !own_built(id) || !crit_fit(id)) continue;
        const Shift sh = shift_of(taken, id);
        if (sh.build >= SHIFT_SWAP_MIN && !cand.has(id)) cand.set(id, Cand{sh.build, a, shift_sure(v, 0)});
      }
    std::vector<std::pair<double, Cand>> sorted(cand.begin(), cand.end());
    js::sort_by(sorted, [](const auto& x, const auto& y) { return y.second.pull - x.second.pull; });
    if (sorted.size() > 2) sorted.resize(2);
    for (const auto& [id, c] : sorted)
      extra.push_back(Val::obj({{"name", recipes.get(id).get(0)},
                                {"icon", prefix + js::num_str(220000 + id) + ".png"},
                                {"when", "With " + aug_name(c.by)},
                                {"why", "With " + aug_name(c.by) + ", " + js::num_str(js::math_round(c.pull * 100)) + "% more players build it (estimated)"},
                                {"augments", Val::arr({c.by})}}));
  }
  const Val t = triggers(k, fit, enemies, allies);
  auto own_extra = [&]() { js::Arr a = own.items(); a.insert(a.end(), extra.begin(), extra.end()); return a; };
  // Mercury's Treads vs magic-heavy teams: a champion whose build has boots gets it as that situation's option.
  bool builds = false;
  for (const auto& it : c_items.items())
    if (it.get("icon").truthy() && has_num(boots, item_id(it.get("icon")))) { builds = true; break; }
  if (rule("mercuryVsMagic") && t.get("Vs magic damage").truthy() && builds && recipes.get(MERCURY).truthy()) {
    bool listed = false;
    for (const auto& it : own_extra()) if (item_id(it.get("icon")) == MERCURY) { listed = true; break; }
    if (!listed)
      extra.push_back(Val::obj({{"name", recipes.get(MERCURY).get(0)}, {"icon", prefix + js::num_str(220000 + MERCURY) + ".png"}, {"when", "Vs magic damage"}}));
  }
  // dataCounters (TS rule text): each lit proven threat's legendary answer is the champion's best real-scored item with
  // that stat, of the card build's damage type; the fixed picks below only run where the champion has none in its data
  auto legendary = [&](double id) { return js::coalesce(recipes.get(id).get(1), Val(0)).num() >= 2000 && !has_num(boots, id); };
  auto pure_of = [&](double i) -> std::string {
    const Val tg = tags_of(k, i);
    const bool ad = has_str(tg, "ad"), ap = has_str(tg, "ap");
    return ad && !ap ? "ad" : ap && !ad ? "ap" : "";
  };
  std::map<std::string, double> pick_of;
  if (rule("dataCounters") && champ.truthy()) {
    static const Val lead = data("item-real-lead");
    const Val& cid = lead.get("keys").get(champ_key(js::to_string(js::coalesce(champ.get("id"), Val("")))));
    const Val row = cid.is_str() ? lead.get("champions").get(cid.str()) : Val();
    // bought in 2%+ of its games: on the champion's own item list (itemScores) and not under 2% (rareItems), by base id
    NumSet rare, listed;
    for (const auto& r : arr_or_empty(champ.get("rareItems")).items()) rare.add(base(r.num()));
    if (champ.get("itemScores").is_obj())
      for (const auto& key : champ.get("itemScores").keys()) listed.add(base(std::stod(key)));
    int n_ap = 0, n_ad = 0;
    for (const auto& it : cat({c_items, c_rest, c_full})) {
      const std::string pt = pure_of(item_id(it.get("icon")));
      if (pt == "ap") ++n_ap; else if (pt == "ad") ++n_ad;
    }
    const bool enchanter = js::strict_eq(champ.get("builds").get(0).get("style"), Val("enchanter"));
    const std::string type = enchanter ? "" : n_ap > n_ad ? "ap" : n_ad > n_ap ? "ad" : "";
    const std::vector<std::pair<std::string, int>> stats{{"Vs magic damage", 0}, {"Vs auto attacks", 1}, {"Vs high health", 2}, {"Vs shields", 3}};
    // shields: lit by the triggers or by La Ilusion's candles (headlinerItems)
    const bool shields_lit = t.get("Vs shields").truthy() || (rule("headlinerItems") && headliner_key(headliner) == "lailusion");
    for (const auto& [when, kind] : stats) {
      if (!(kind == 3 ? shields_lit : t.get(when).truthy()) || !row.is_obj()) continue;
      std::vector<std::pair<double, double>> cands;
      for (const auto& key : row.keys()) {
        const double i = std::stod(key);
        const bool fits = kind == 0 ? has_str(tags_of(k, i), "mr") : kind == 1 ? has_str(tags_of(k, i), "armor") : kind == 2 ? HP_ITEMS.has(i) : ANTI_SHIELD.has(i);
        if (!legendary(i) || !fits || !listed.has(base(i)) || rare.has(base(i)) || !recipes.get(i).truthy()) continue;
        cands.emplace_back(i, row.get(key).get(0).num());
      }
      // neutral items only when no item of the build's type has data; with every typed answer owned, the best owned one
      // is the pick (TS: Nico's Irelia game 2026-12-15)
      std::vector<std::pair<double, double>> pool;
      for (const auto& c : cands) if (pure_of(c.first) == type) pool.push_back(c);
      if (pool.empty()) for (const auto& c : cands) if (pure_of(c.first).empty()) pool.push_back(c);
      if (pool.empty()) continue;
      std::stable_sort(pool.begin(), pool.end(), [](const auto& x, const auto& y) { return x.second != y.second ? x.second > y.second : x.first < y.first; });
      double id = -1;
      for (const auto& c : pool) if (!skip.has(c.first)) { id = c.first; break; }
      if (id < 0) { pick_of[when] = pool[0].first; continue; }
      pick_of[when] = id;
      bool listed = false;
      for (const auto& it : own_extra()) if (!it.get("augments").is_arr() && item_id(it.get("icon")) == id) { listed = true; break; }
      if (!listed)
        extra.push_back(Val::obj({{"name", recipes.get(id).get(0)}, {"icon", prefix + js::num_str(220000 + id) + ".png"}, {"when", when}}));
    }
  }
  // Armor vs 2+ marksmen: a champion with no armor item filed as situational gets its own players' first armor
  // legendary (its build lists, in order).
  auto armor_item = [&](double id) {
    return has_str(tags_of(k, id), "armor") && js::coalesce(recipes.get(id).get(1), Val(0)).num() >= 2000 && !has_num(boots, id);
  };
  auto plain = [](const Val& it) { return !it.get("augments").is_arr(); };
  if (rule("armorVsMarksmen") && t.get("Vs auto attacks").truthy() && !pick_of.count("Vs auto attacks")) {
    bool any = false;
    for (const auto& it : own_extra()) if (plain(it) && armor_item(item_id(it.get("icon")))) { any = true; break; }
    if (!any) {
      NumSet in_core;
      for (const auto& it : c_items.items()) in_core.add(item_id(it.get("icon")));
      auto aug_lit = [&](double id) {
        for (const auto& it : own_extra()) {
          if (plain(it) || item_id(it.get("icon")) != id) continue;
          for (const auto& a : it.get("augments").items()) if (includes(taken, a.num_coerce())) return true;
        }
        return false;
      };
      js::Arr pool = cat({c_rest, c_full, arr_or_empty(champ.get("later"))});
      for (const auto& x : arr_or_empty(champ.get("laterSlots")).items()) {
        // flatMap((x) => x.items): a non-array result is one element
        const Val xi = x.get("items");
        if (xi.is_arr()) for (const auto& v : xi.items()) pool.push_back(v);
        else pool.push_back(xi);
      }
      for (const auto& it : own.items()) if (!plain(it)) pool.push_back(it);
      const Val* pick = nullptr;
      for (const auto& it : pool) {
        if (!it.get("icon").truthy()) continue;
        const double id = item_id(it.get("icon"));
        if (armor_item(id) && !in_core.has(id) && !skip.has(id)) { pick = &it; break; }
      }
      if (pick && !aug_lit(item_id(pick->get("icon"))))
        extra.push_back(Val::obj({{"name", pick->get("name")}, {"icon", pick->get("icon")}, {"when", "Vs auto attacks"}}));
    }
  }
  // hpCounters, same pattern: no %-health item filed -> the champion's own players' most bought proven one (bought).
  if (rule("hpCounters") && t.get("Vs high health").truthy() && !pick_of.count("Vs high health")) {
    bool any = false;
    for (const auto& it : own_extra()) if (plain(it) && HP_ITEMS.has(item_id(it.get("icon")))) { any = true; break; }
    if (!any) {
      Ids hp_proven;
      for (const auto& p : PROVEN()) if (std::string(p.when) == "Vs high health") hp_proven = p.items;
      NumSet in_core;
      for (const auto& it : c_items.items()) in_core.add(item_id(it.get("icon")));
      // ...of the card build's damage type (none for a build with no damage items)
      auto pure = [&](double i) -> std::string {
        const Val t = tags_of(k, i);
        const bool ad = has_str(t, "ad"), ap = has_str(t, "ap");
        return ad && !ap ? "ad" : ap && !ad ? "ap" : "";
      };
      int n_ap = 0, n_ad = 0;
      for (const auto& it : cat({c_items, c_rest, c_full})) {
        const std::string p = pure(item_id(it.get("icon")));
        if (p == "ap") ++n_ap; else if (p == "ad") ++n_ad;
      }
      const bool enchanter = js::strict_eq(champ.get("builds").get(0).get("style"), Val("enchanter"));
      const std::string type = enchanter ? "" : n_ap > n_ad ? "ap" : n_ad > n_ap ? "ad" : "";
      const Val bought_hp = champ.get("bought");
      if (bought_hp.is_arr())
        for (const auto& b : bought_hp.items()) {
          const double id = b.get(0).num();
          if (!includes(hp_proven, id) || !recipes.get(id).truthy() || pure(id) != type || in_core.has(id) || skip.has(id)) continue;
          extra.push_back(Val::obj({{"name", recipes.get(id).get(0)}, {"icon", prefix + js::num_str(220000 + id) + ".png"}, {"when", "Vs high health"}}));
          break;
        }
    }
  }
  // enemyAnswers: the champion's own rare answer to this game's enemy team joins the options (TS rule text)
  const Val answers = arr_or_empty(rule("enemyAnswers") ? data("enemy-answers").get("champions").get(champ_key(js::to_string(js::coalesce(champ.get("id"), Val(""))))) : Val());
  for (const auto& a : answers.items()) {
    const double id = a.get(0).num();
    if (!t.get(js::to_string(a.get(1))).truthy() || !recipes.get(id).truthy() || skip.has(id)) continue;
    bool known = false;
    for (const auto& it : own_extra()) if (plain(it) && item_id(it.get("icon")) == id) { known = true; break; }
    if (!known) extra.push_back(Val::obj({{"name", recipes.get(id).get(0)}, {"icon", prefix + js::num_str(220000 + id) + ".png"}, {"when", a.get(1)}}));
  }
  js::Arr list;
  for (const auto& it : own_extra()) if (!skip.has(item_id(it.get("icon")))) list.push_back(it);
  if (list.empty()) return Val::arr();
  NumSet has;
  for (double a : taken) has.add(a);
  auto armor = [&](double id) { return has_str(tags_of(k, id), "armor"); };
  js::Arr out;
  for (const auto& it0 : list) {
    if (it0.get("augments").is_arr()) {
      bool any = false;
      for (const auto& a : it0.get("augments").items()) if (has.has(a.num_coerce())) { any = true; break; }
      Val o = js::spread(it0);
      o.set("aug", true);
      o.set("why", any ? js::or_(js::or_(it0.get("why"), it0.get("when")), Val("fits an augment you took")) : Val(""));
      out.push_back(o);
      continue;
    }
    const double id = item_id(it0.get("icon"));
    // hpCounters: a %-health item filed "Vs tanks" answers a high-health team
    Val it = it0;
    if (rule("hpCounters") && js::strict_eq(it0.get("when"), Val("Vs tanks")) && HP_ITEMS.has(id)) {
      it = js::spread(it0);
      it.set("when", "Vs high health");
    }
    Val why = js::or_(t.get(js::to_string(js::coalesce(it.get("when"), Val("")))), Val(""));
    bool proven = false;
    // tenacity and cleanse items answer heavy CC (ccCounters), whatever situation the item is filed under
    const bool cc = rule("ccCounters") && t.get("Vs heavy crowd control").truthy() &&
                    (CC_ITEMS.has(id) || js::strict_eq(it.get("when"), Val("Vs heavy crowd control")));
    if (cc) why = t.get("Vs heavy crowd control");
    // shieldReaver: the champion's own anti-shield item against shields is a real swap
    const bool reaver = !cc && rule("shieldReaver") && js::strict_eq(it.get("when"), Val("Vs shields")) && t.get("Vs shields").truthy();
    // kitHealers: the champion's own anti-heal item against 2+ healers is a real swap
    const bool wounds = !cc && !reaver && rule("kitHealers") && js::strict_eq(it.get("when"), Val("Vs healing")) && t.get("Vs healing").truthy();
    // enemyAnswers: the champion's rare answer to this game's enemy team is a real swap
    Val answer;
    if (!cc && !reaver && !wounds)
      for (const auto& a : answers.items()) if (a.get(0).num() == id && t.get(js::to_string(a.get(1))).truthy()) { answer = a; break; }
    if (answer.truthy()) why = t.get(js::to_string(answer.get(1)));
    const bool kit = cc || reaver || wounds || answer.truthy();
    if (rule("provenCounters")) {
      for (const auto& p : PROVEN()) {
        if (!t.get(p.when).truthy()) continue;
        // dataCounters: with a data pick for the situation, it is the one proven legendary (boots keep their own test)
        const auto pk = pick_of.find(p.when);
        if (pk != pick_of.end() && legendary(id)) { if (id == pk->second) { why = t.get(p.when); proven = true; } continue; }
        const bool fits_item = p.armor ? armor(id) : includes(p.items, id);
        if (!fits_item) continue;
        if (js::strict_eq(Val(p.when), it.get("when")) || p.armor) { why = t.get(p.when); proven = true; }
      }
    }
    Val o = js::spread(it);
    o.set("why", why);
    o.set("proven", proven);
    o.set("kit", kit);
    if (answer.truthy()) o.set("answer", true);
    out.push_back(o);
  }
  // Best item first in each group; entries without a DeepScore keep their place after the scored ones.
  // TS: two unscored entries compare as -Infinity - -Infinity = NaN, which sort_by (like V8) treats as "keep order".
  auto best = [](js::Arr l) {
    js::sort_by(l, [](const Val& x, const Val& y) {
      return js::coalesce(y.get("deepScore"), Val(-INF)).num() - js::coalesce(x.get("deepScore"), Val(-INF)).num();
    });
    return l;
  };
  js::Arr lit, rest;
  for (const auto& it : out) (it.get("aug").truthy() && it.get("why").truthy() ? lit : rest).push_back(it);
  js::Arr res = best(lit);
  for (const auto& it : best(rest)) res.push_back(it);
  return Val(std::move(res));
}

// ---------------------------------------------------------------------------------------------------------------
// Build path

std::optional<std::string> style_share(std::string_view style) {
  if (style == "ap" || style == "enchanter") return "ap";
  if (style == "crit" || style == "onhit" || style == "lethality" || style == "fighter") return std::string(style);
  return std::nullopt;
}
std::optional<std::string> style_type(std::string_view style) {
  if (style == "ap" || style == "enchanter") return "ap";
  if (style == "crit" || style == "onhit" || style == "lethality" || style == "fighter") return "ad";
  return std::nullopt;
}
std::optional<std::string> style_name(std::string_view style) {
  if (style == "crit") return "Crit";
  if (style == "onhit") return "On-hit";
  if (style == "ap") return "AP";
  if (style == "lethality") return "Lethality";
  if (style == "fighter") return "AD";
  if (style == "tank") return "Tank";
  if (style == "enchanter") return "Enchanter";
  return std::nullopt;
}

Val disables(double augment) {
  static const Val d = Val::obj({
      {"1004", Val::obj({{"kind", "ult"}, {"rule", "sealedUlt"}})},
      {"4", Val::obj({{"kind", "ult"}, {"rule", "sealedUlt"}})},
      {"1134", Val::obj({{"kind", "ranged"}, {"rule", "meleeOnly"}})},
      {"134", Val::obj({{"kind", "ranged"}, {"rule", "meleeOnly"}})},
  });
  return d.get(augment);
}

StrMap<std::string> dead_kinds(const Ids& taken) {
  StrMap<std::string> out;
  for (double a : taken) {
    const Val d = disables(a);
    if (d.truthy() && rule(d.get("rule").str())) out.set(d.get("kind").str(), d.get("rule").str());
  }
  return out;
}

const Ids* quest_items(double augment) {
  static const NumMap<Ids> m = [] {
    NumMap<Ids> x;
    x.set(2141, {3074, 6698, 3748}); x.set(1361, {3068, 6664}); x.set(1156, {3089, 3157}); x.set(1152, {3084});
    return x;
  }();
  return m.find(augment);
}

std::optional<double> quest_reward(double augment) {
  if (augment == 2141) return 6668;
  if (augment == 1361) return 3069;
  if (augment == 1156) return 8002;
  return std::nullopt;
}

const std::vector<std::string>* resist_augments(double augment) {
  static const NumMap<std::vector<std::string>> m = [] {
    NumMap<std::vector<std::string>> x;
    x.set(3265, {"armor"}); x.set(3264, {"mr"}); x.set(3263, {"armor", "mr"});
    return x;
  }();
  return m.find(augment);
}

const Val& TYPE_SWITCH() {
  static const Val v = data("augment-type-switch").get("augments");
  return v;
}

bool type_switch_alone(double a) {
  const Val t = TYPE_SWITCH().get(a);
  return t.truthy() && t.get("flipped").num() / t.get("holders").num() > 0.5;
}

const Val& AUGMENT_ITEMS() {
  static const Val v = [] {
    js::Arr out;
    for (const auto& p : data("augment-items").get("pairs").items()) if (p.get("holders").num() >= MIN_HOLDERS) out.push_back(p);
    return Val(std::move(out));
  }();
  return v;
}

Val pair_fits(const Val& p, const Val& type_share) {
  if (!rule("pairFits") || !type_share.truthy() || type_share.get("ap").num() + type_share.get("ad").num() <= 0) return Val(nullptr);
  const double ap = type_share.get("ap").num();
  const char* kind = ap >= 0.8 ? "ap" : ap <= 0.2 ? "ad" : "mixed";
  const Val c = p.get("classes").get(kind);
  // pairOwnKind: the share that builds it among holders of this kind must reach the lowest pooled share the list was
  // approved with (Overflow -> Actualizer, 12%)
  if (rule("pairOwnKind") && c.get("fits").truthy() && c.get("holders").num() >= 10 &&
      c.get("built").num() / c.get("holders").num() < PAIR_MIN_RATE())
    return Val(false);
  return js::coalesce(c.get("fits"), Val(nullptr));
}

double PAIR_MIN_RATE() {
  static const double v = [] {
    std::vector<double> r;
    for (const auto& p : data("augment-items").get("pairs").items()) r.push_back(p.get("rate").num());
    return js::min_of(r);
  }();
  return v;
}

Val pair_of_kind(const Val& p, const Val& type_share) {
  if (!rule("pairOwnKind") || !type_share.truthy() || type_share.get("ap").num() + type_share.get("ad").num() <= 0) return p;
  const double ap = type_share.get("ap").num();
  const char* kind = ap >= 0.8 ? "ap" : ap <= 0.2 ? "ad" : "mixed";
  const Val c = p.get("classes").get(kind);
  if (c.truthy() && c.get("holders").num() >= 10) {
    Val o = js::spread(p);
    o.set("rate", c.get("built").num() / c.get("holders").num());
    o.set("base", c.get("base"));
    return o;
  }
  return p;
}

std::string augment_item_why(const Val& p) {
  std::vector<std::string> gain;
  for (const auto& [k, v] : js::coalesce(p.get("payoff"), Val::obj()).entries()) {
    const char* word = k == "dmg" ? "damage" : k == "heal" ? "healing" : k == "mitig" ? "damage mitigated" : nullptr;
    gain.push_back(std::string(v.num() > 0 ? "+" : "-") + pct(std::fabs(v.num())) + " " + (word ? std::string(word) : k));
  }
  const std::string g = js::join(gain, ", ");
  return "With " + js::to_string(p.get("augmentName")) + ", " + pct(p.get("rate").num()) + " of players build " + js::to_string(p.get("itemName")) +
         " (" + pct(p.get("base").num()) + " without it)" + (!g.empty() ? "; about " + g + " (estimated)" : "") + ".";
}

const NumMap<Ids>& UPGRADES() {
  static const NumMap<Ids> m = [] {
    NumMap<Ids> x;
    x.set(1318, {3157, 2420}); x.set(1319, {3068, 6664, 6660}); x.set(1320, {6676}); x.set(1336, {3031}); x.set(1379, {4011});
    x.set(1996, {3078, 3100, 6662, 3508, 2510, 3057}); x.set(2140, {3074}); x.set(2143, {6610}); x.set(2157, {6333}); x.set(3150, {4646});
    return x;
  }();
  return m;
}

const Val& MASTERWORK_VALUE() {
  static const Val v = data("masterwork-value").get("champions");
  return v;
}

std::optional<double> masterwork_pick(const std::string& champ, const Ids& eligible, std::optional<double> by_path) {
  const Val row = rule("masterworkValue") ? MASTERWORK_VALUE().get(champ_key(champ)) : Val();
  if (!row.truthy()) return by_path;
  const Val at = by_path ? row.get(*by_path) : Val();
  if (by_path && !at.truthy()) return by_path;
  std::optional<double> best;
  double top = -std::numeric_limits<double>::infinity();
  for (const double i : eligible) {
    const Val v = row.get(i);
    if (v.truthy() && v.get(0).num() > top) { top = v.get(0).num(); best = i; }
  }
  if (!best || !at.truthy()) return best ? best : by_path;
  if (*best == *by_path) return by_path;
  const Val b = row.get(*best);
  const double sb = js::coalesce(b.get(1), Val(0)).num();
  const double sa = js::coalesce(at.get(1), Val(0)).num();
  return b.get(0).num() - at.get(0).num() > sim_gain_bar(Val(std::sqrt(sb * sb + sa * sa))) ? best : by_path;
}

Val masterwork_order(const Val& game, const Val& k) {
  if (!rule("masterworkOrder") || !k.truthy() || js::lower(js::to_string(game.get("champ"))) != "ornn") return Val(nullptr);
  const double level = js::coalesce(game.get("level"), Val(0)).num();
  if (level < 13 || level >= 18) return Val(nullptr);
  NumSet boots;
  for (const auto& b : arr_or_empty(k.get("boots")).items()) boots.add(b.num());
  struct Row { std::string champ; double item; std::optional<double> gain; };
  std::vector<Row> rows;
  for (const auto& a : arr_or_empty(game.get("allies")).items()) {
    std::optional<double> item;
    for (const auto& x : arr_or_empty(a.get("items")).items()) {
      const double i = owned_id(x.num());
      if (js::coalesce(k.get("recipes").get(i).get(1), Val(0)).num() >= 2000 && !boots.has(i)) { item = i; break; }
    }
    if (!item) continue;
    const std::string champ = js::to_string(a.get("champ"));
    const Val v = MASTERWORK_VALUE().get(champ_key(champ)).get(*item);
    rows.push_back({champ, *item, v.truthy() ? std::optional<double>(v.get(0).num()) : std::nullopt});
  }
  if (rows.size() < 2) return Val(nullptr);
  auto g = [](const Row& r) { return r.gain ? *r.gain : -std::numeric_limits<double>::infinity(); };
  std::stable_sort(rows.begin(), rows.end(), [&](const Row& x, const Row& y) { return g(x) > g(y); });
  std::vector<Val> out;
  for (const auto& r : rows) out.push_back(Val::obj({{"champ", r.champ}, {"item", r.item}, {"gain", r.gain ? Val(*r.gain) : Val(nullptr)}}));
  return Val(std::move(out));
}

Val slot_cue(const Val& game, const Ids& taken, const Val& path, const Val& destiny, const Val& k, const AugName& aug_name0) {
  if (!rule("slotFirst") || !k.truthy()) return Val(nullptr);
  const AugName aug_name = or_default_name(aug_name0);
  NumSet boots;
  for (const auto& b : arr_or_empty(k.get("boots")).items()) boots.add(b.num());
  Ids eligible;
  for (const auto& x : game.get("items").items()) {
    const double i = owned_id(x.num());
    if (js::coalesce(k.get("recipes").get(i).get(1), Val(0)).num() >= 2000 && !boots.has(i)) eligible.push_back(i);
  }
  if (eligible.size() < 2) return Val(nullptr);
  const double first = eligible[0];
  std::optional<double> by_path;
  for (const auto& it : path.items()) {
    const double i = owned_id(item_id(it.get("icon")));
    if (includes(eligible, i)) { by_path = i; break; }
  }
  const std::optional<double> upgrade = masterwork_pick(js::to_string(game.get("champ")), eligible, by_path);
  auto cue = [&](std::optional<double> target, const std::string& why, bool estimated) {
    return target && *target != first ? Val::obj({{"item", *target}, {"why", why}, {"estimated", estimated}}) : Val(nullptr);
  };
  const bool destiny_owned = !destiny.is_null() && destiny.is_num() && includes(eligible, destiny.n);
  if (has_num(arr_or_empty(game.get("offer")), WEAPON_OF_DESTINY) && destiny_owned)
    return cue(destiny.n, "Before taking " + aug_name(WEAPON_OF_DESTINY) + ": it goes on your first Legendary (slots 1-6)", false);
  const bool me = js::lower(js::to_string(game.get("champ"))) == "ornn";
  Val ornn;
  for (const auto& a : arr_or_empty(game.get("allies")).items())
    if (js::lower(js::to_string(a.get("champ"))) == "ornn") { ornn = a; break; }
  const double level = js::coalesce(game.get("level"), Val(0)).num();
  if ((me && level >= 11 && level < 13) || (!me && ornn.truthy() && ornn.get("level").num() >= 13 && ornn.get("level").num() <= 17))
    return cue(upgrade, me ? "Masterwork at level 13 upgrades your first Legendary (slots 1-6)" : "Ornn's Masterwork upgrades your first Legendary (slots 1-6)", true);
  if (includes(taken, KING_ME)) return cue(upgrade, aug_name(KING_ME) + " upgrades your first Legendary when you enter the enemy gate", true);
  if (!rule("slotAlways")) return Val(nullptr);
  // K/DA's extra screen (between the 2nd and 3rd regular ones) can offer it too
  const size_t destiny_screens = headliner_key(game.get("headliner")) == "kda" ? 3 : 2;
  if (!includes(taken, WEAPON_OF_DESTINY) && taken.size() < destiny_screens && destiny_owned)
    return cue(destiny.n, "In case " + aug_name(WEAPON_OF_DESTINY) + " is offered: it upgrades your first Legendary (slots 1-6)", true);
  if (!me && ornn.truthy() && ornn.get("level").num() < 13) return cue(upgrade, "Ornn's Masterwork (his levels 14-17) upgrades your first Legendary (slots 1-6)", true);
  return cue(upgrade, "In case of " + aug_name(KING_ME) + " or an ally Ornn: they upgrade your first Legendary (slots 1-6)", true);
}

const Val& LEAN_IN() {
  static const Val v = data("augment-lean-in").get("pairs");
  return v;
}
const Val& UPGRADE_TIMING() {
  static const Val v = data("upgrade-timing").get("augments");
  return v;
}
const StrSet& SIM_KIT_SHORT() {
  static const StrSet s = [] {
    StrSet x;
    for (const auto& k : data("sim-kit-short").get("champions").keys()) x.add(k);
    return x;
  }();
  return s;
}
const Val& CONVERTER_TIMING() {
  static const Val v = data("converter-timing").get("augments");
  return v;
}
const Val& CONVERTER_FLIPS() {
  static const Val v = data("converter-flips").get("augments");
  return v;
}
const Val& CONVERTER_REAL() {
  static const Val v = data("converter-flips").get("real");
  return v;
}
bool converter_flip_ok(double a, const std::string& champ, const std::string& st) {
  if (!rule("converterSimFlip") || !(TO_AP.has(a) || TO_AD.has(a))) return true;
  const Val r = CONVERTER_FLIPS().get(TO_AP.has(a) ? "1205" : "1206").get(champ_key(champ)).get(st);
  if (!r.truthy()) return true;
  if (r.get(0).num() > js::max_of({1.0, 2 * r.get(1).num()}) * -1) return true;
  // converterRealFlip: real games clearly favor the switch (the style beats the converter's holders, z >= 4)
  const Val real = CONVERTER_REAL().get(TO_AP.has(a) ? "1205" : "1206").get(champ_key(champ)).get(st);
  return rule("converterRealFlip") && real.truthy() && real.get(0).num() > 0 && real.get(1).num() >= 4;
}
const Val& AUGMENT_OPENS() {
  // as base ids: the simulator names Rite of Ruin by its Mayhem id 123430, the path by 3430
  static const Val v = [] {
    Val out = Val::obj();
    for (const auto& [a, m] : data("augment-opens").get("augments").entries()) {
      Val inner = Val::obj();
      for (const auto& [c, o] : m.entries()) {
        Val x = js::spread(o);
        // and a turned form (Muramana) by the item you buy (ownedId: Manamune)
        x.set("item", owned_id(o.get("item").num()));
        x.set("vs", owned_id(o.get("vs").num()));
        js::Arr alts;
        for (const auto& id : o.get("alts").items()) alts.emplace_back(owned_id(id.num()));
        x.set("alts", Val(std::move(alts)));
        inner.set(c, x);
      }
      out.set(a, inner);
    }
    return out;
  }();
  return v;
}
const Val& GRIT_STACKS() {
  static const Val v = data("grit-stacks").get("champions");
  return v;
}

namespace {
const Val& SHIFT_ALL() {
  static const Val v = data("augment-item-shift").get("pairs");
  return v;
}
template <class F>
Val drop_pairs(F drop) {
  Val out = Val::obj();
  for (const auto& [a, m] : SHIFT_ALL().entries()) {
    Val inner = Val::obj();
    for (const auto& [i, v] : m.entries()) if (!drop(a, Val(i).num_coerce())) inner.set(i, v);
    out.set(a, inner);
  }
  return out;
}
/** Augment pulls the engine follows against 2+ enemy frontliners: pairs that did clearly worse are out. */
const Val& SHIFT_VS_FRONT() {
  static const Val v = drop_pairs([](const std::string& a, double i) { return rule("leanIn") && has_num(LEAN_IN().get(a).get("blocked"), i); });
  return v;
}
/** Against squishier teams also without pairs that did worse there and aren't contradicted vs 2+ frontliners. */
const Val& SHIFT_VS_SQUISHY() {
  static const Val v = drop_pairs([](const std::string& a, double i) {
    return rule("leanIn") && (has_num(LEAN_IN().get(a).get("blocked"), i) || has_num(LEAN_IN().get(a).get("blockedVsSquishy"), i));
  });
  return v;
}
/** AUGMENT_SHIFT: module state in the TS (`export let`), set by plan() through shiftTableFor. */
std::atomic<const Val*> g_shift{nullptr};
}  // namespace

const Val& AUGMENT_SHIFT() {
  const Val* p = g_shift.load();
  return p ? *p : SHIFT_VS_SQUISHY();
}

void shift_table_for(double frontliners) { g_shift.store(frontliners >= 2 ? &SHIFT_VS_FRONT() : &SHIFT_VS_SQUISHY()); }

double sim_gain_bar(const Val& se) {
  if (!(rule("simNoise") && !se.nullish())) return CONVERTER_GAIN;
  const double s2 = 2 * se.num_coerce();
  return std::isnan(s2) ? s2 : std::max(SIM_GAIN_FLOOR, s2);  // Math.max: NaN wins
}

namespace {
/** Complementary error function (Numerical Recipes erfcc), with V8's Math.exp. */
double erfc_nr(double x) {
  const double z = std::fabs(x), t = 1 / (1 + 0.5 * z);
  const double r = t * js::math_exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807
    + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
constexpr double JS_SQRT2 = 1.4142135623730951;
std::vector<Val> shift_rows() {
  std::vector<Val> rows;
  for (const auto& [a, m] : SHIFT_ALL().entries()) for (const auto& [i, v] : m.entries()) rows.push_back(v);
  return rows;
}
}  // namespace

double bh_bar(const std::vector<Val>& zs, double q) {
  std::vector<double> s;
  for (const Val& z : zs) if (z.is_num() && std::isfinite(z.num())) s.push_back(z.num());  // Number.isFinite
  js::sort_by(s, [](double a, double b) { return b - a; });
  double bar = std::numeric_limits<double>::infinity();
  const double n = static_cast<double>(s.size());
  for (size_t r = 0; r < s.size(); ++r)
    if (0.5 * erfc_nr(s[r] / JS_SQRT2) <= (q * (static_cast<double>(r) + 1)) / n) bar = s[r];
  return bar;
}
double FDR_Z_BUILD() {
  static const double v = [] {
    std::vector<Val> zs;
    for (const Val& r : shift_rows()) zs.push_back(r.get(4));
    return bh_bar(zs);
  }();
  return v;
}
double FDR_Z_EARLY() {
  static const double v = [] {
    std::vector<Val> zs;
    const double bar = FDR_Z_BUILD();
    for (const Val& r : shift_rows()) if (r.get(4).num_coerce() >= bar) zs.push_back(r.get(5));
    return bh_bar(zs);
  }();
  return v;
}
RushBars rush_bars(double a, double i) {
  if (!rule("pairFdr")) return {RUSH_Z_BUILD, RUSH_Z_EARLY};
  const Ids* u1 = UPGRADES().find(a);
  const Ids* u2 = UPGRADES().find(std::fmod(a, 1000) + 1000);
  const bool up = (u1 && includes(*u1, i)) || (u2 && includes(*u2, i));
  return {FDR_Z_BUILD(), up ? -std::numeric_limits<double>::infinity() : FDR_Z_EARLY()};
}
bool rush_pass(double a, double i, const Val& v) {
  const RushBars b = rush_bars(a, i);
  return v.get(4).num_coerce() >= b.build && v.get(5).num_coerce() >= b.early;
}

static StrSet kit_list(const char* name) {
  StrSet x;
  for (const Val& v : data("kit-lists").get(name).items()) x.add(v.str());
  return x;
}
const StrSet& CRIT_CONVERTERS() {
  static const StrSet s = kit_list("critToAd");
  return s;
}
const StrSet& R_PASSIVE() {
  static const StrSet s = kit_list("rPassive");
  return s;
}
const Val& CONVERTER_BEATS() {
  static const Val v = data("converter-beats").get("pairs");
  return v;
}
const Val& CONVERTERS() {
  static const Val v = data("augment-converters").get("pairs");
  return v;
}

bool shift_sure(const Val& v, int at) {
  return v.truthy() && std::fabs(v.get(4 + at).num()) >= 4 && v.get(2 + at).num() >= 50;
}

Shift shift_of(const Ids& taken, double id) {
  Shift r;
  double top = 0;
  if (!rule("augmentShift")) return r;
  for (double a : taken) {
    const Val v = AUGMENT_SHIFT().get(key(a)).get(key(id));
    if (!v.truthy()) continue;
    r.build += v.get(0).num();
    r.early += v.get(1).num();
    if (std::fabs(v.get(1).num()) > top) {
      top = std::fabs(v.get(1).num());
      r.by = a;
      r.sure = shift_sure(v, 1);
    }
  }
  return r;
}

Build2 class_build(const Val& picks, const Val& k, const std::string& style, bool magic, const ItemRules& rules) {
  // Record<number, number>: Object.keys lists integer keys ascending
  Val score = Val::obj(), core = Val::obj();
  for (const auto& [_, builds] : js::coalesce(picks.get("builds"), Val::obj()).entries())
    for (const auto& row : builds.items()) {
      if (!js::strict_eq(row.get(0), Val(style))) continue;
      const double share = row.get(1).num();
      for (const auto& idv : row.get(3).items()) {
        const double id = idv.num();
        score.set(id, js::coalesce(score.get(id), Val(0)).num() + share);
        core.set(id, js::coalesce(core.get(id), Val(0)).num() + share);
      }
      const auto& rest = row.get(4).items();
      for (size_t i = 0; i < rest.size(); ++i) {
        const double id = rest[i].num();
        score.set(id, js::coalesce(score.get(id), Val(0)).num() + share * (1 - static_cast<double>(i) * 0.15));
      }
    }
  auto fits = [&](double id) { return style == "tank" || has_str(tags_of(k, base(id)), magic ? "ap" : "ad"); };
  Ids ids;
  for (const auto& s : score.keys()) {
    const double id = Val(s).num_coerce();
    if (fits(id)) ids.push_back(id);
  }
  auto pick_free = [&](const Ids& cands, size_t n, const Ids& keep) {
    Ids out;
    for (double id : cands) {
      if (out.size() >= n) continue;
      bool clash = false;
      for (double o : keep) if (rules.clash(o, id)) { clash = true; break; }
      if (!clash) for (double o : out) if (rules.clash(o, id)) { clash = true; break; }
      if (!clash) out.push_back(id);
    }
    return out;
  };
  Ids by_core_c = ids;
  js::sort_by(by_core_c, [&](double a, double b) { return js::coalesce(core.get(b), Val(0)).num() - js::coalesce(core.get(a), Val(0)).num(); });
  const Ids by_core = pick_free(by_core_c, 3, {});
  Ids rest_c;
  for (double id : ids) if (!includes(by_core, id)) rest_c.push_back(id);
  js::sort_by(rest_c, [&](double a, double b) { return score.get(b).num() - score.get(a).num(); });
  const Ids rest = pick_free(rest_c, 5, by_core);
  if (by_core.size() == 3) return std::make_pair(by_core, rest);
  return std::nullopt;
}

Build2 own_build(const Val& bought, const Val& picks, const Val& k, const ItemRules& rules, const Want& want) {
  if (!bought.get("length").truthy()) return std::nullopt;
  auto tags = [&](double id) { return tags_of(k, base(id)); };
  NumSet member;
  if (!want.is_type)
    for (const auto& [_, b] : js::coalesce(picks.get("builds"), Val::obj()).entries())
      for (const auto& row : b.items()) {
        if (!js::strict_eq(row.get(0), Val(want.style))) continue;
        for (const auto& id : row.get(3).items()) member.add(base(id.num()));
        for (const auto& id : row.get(4).items()) member.add(base(id.num()));
      }
  auto fits = [&](double id) {
    const Val t = tags(id);
    if (want.is_type) return has_str(t, want.type);
    if (!member.has(base(id))) return false;
    if (want.style == "tank") return !has_str(t, "ap") && !has_str(t, "ad");
    return want.style == "onhit" || has_str(t, want.magic ? "ap" : "ad");
  };
  const Val recipes = k.get("recipes"), boots = k.get("boots");
  // a type switch needs the champion's own players to build items of ONLY that type at least TYPE_MIN of their buys
  if (want.is_type) {
    const std::string other = want.type == "ap" ? "ad" : "ap";
    double all = 0, pure = 0;
    js::Arr leg;
    for (const auto& r : bought.items()) {
      const double id = r.get(0).num();
      if (js::coalesce(recipes.get(base(id)).get(1), Val(0)).num() >= 2000 && !has_num(boots, base(id))) leg.push_back(r);
    }
    for (const auto& r : leg) all = all + r.get(1).num();
    for (const auto& r : leg) {
      const double id = r.get(0).num();
      if (has_str(tags(id), want.type) && !has_str(tags(id), other)) pure = pure + r.get(1).num();
    }
    if (all == 0 || std::isnan(all) || pure / all < TYPE_MIN) return std::nullopt;
  }
  NumSet seen;
  Ids ids;
  for (const auto& r : bought.items()) {
    const double id = base(r.get(0).num());
    if (seen.has(id) || !recipes.get(id).truthy() || has_num(boots, id) || js::coalesce(recipes.get(id).get(1), Val(0)).num() < 2000 || !fits(id)) continue;
    seen.add(id);
    ids.push_back(id);
  }
  Ids out;
  for (double id : ids) {
    if (out.size() >= 8) continue;
    bool clash = false;
    for (double o : out) if (rules.clash(o, id)) { clash = true; break; }
    if (!clash) out.push_back(id);
  }
  if (out.size() >= 3) return std::make_pair(Ids(out.begin(), out.begin() + 3), Ids(out.begin() + 3, out.end()));
  return std::nullopt;
}

double style_shift(const std::string& champ, const Ids& taken, const Val& cur0, const std::string& to) {
  static const Val HS = data("holder-style").get("champions");
  if (!cur0.is_str()) return 0;
  const auto hk = key_in(HS, champ);
  const Val hs = HS.get(hk ? *hk : std::string());
  const std::string cur = cur0.str();
  if (!hs.truthy() || !hs.get("styles").get(cur).truthy() || !hs.get("styles").get(to).truthy()) return 0;
  double shift = 0;
  for (double a : taken) {
    const Val r = hs.get("augments").get(key(a));
    if (r.truthy() && r.get(cur).truthy() && r.get(to).truthy()) shift = shift + r.get(to).get(0).num() - r.get(cur).get(0).num();
  }
  return 100 * shift;
}

Val pick_build(const Val& base0, const Val& picks, const Val& k, const std::string& champ, const Ids& taken, const ItemSet& owned,
               const ItemRules& rules, const Val& forced, const Val& base_style, const Val& bought, const NumSet& planned) {
  auto none = [&]() { return Val::obj({{"list", base0}, {"style", nullptr}, {"core", nullptr}}); };
  if (!k.truthy() || !picks.truthy()) return none();
  if (!forced.truthy() && (!(rule("augmentReplan") || rule("measuredReplan")) || taken.empty())) return none();
  const auto ck = key_in(picks.get("builds"), champ);
  const Val styles = ck && !ck->empty() ? picks.get("builds").get(*ck) : Val::arr();
  Val votes = Val::obj(), because = Val::obj();
  auto add_vote = [&](const std::string& st, double n) { votes.set(st, js::coalesce(votes.get(st), Val(0)).num() + n); };
  // nicheIntent (TS pickBuild): a trigger switches alone only as a type converter or when most holders switch type;
  // otherwise a second trigger of that style, or an owned item of its core or later list the main build doesn't list.
  NumSet mainItems;
  if (styles.size() > 0) {
    const Val s0 = styles.get(0);
    for (const auto& i : s0.get(3).items()) mainItems.add(owned_id(i.num()));
    for (const auto& i : s0.get(4).items()) mainItems.add(owned_id(i.num()));
  }
  // the main build is the one the app follows: the path itself counts too (TS `planned`; Olaf's Infinity Edge)
  for (double i : planned) mainItems.add(i);
  // an item one of your augments calls for itself (quest, upgrade, rush) is no second signal (TS pickBuild `pulled`)
  auto pulled = [&](double i) {
    for (double a : taken) {
      const Ids* q = quest_items(a);
      if (q && includes(*q, i)) return true;
      const auto qr = quest_reward(a);
      if (qr && *qr == i) return true;
      const Ids* u = UPGRADES().find(a);
      if (u && includes(*u, i)) return true;
      // a converter's own item (TS: (TO_AP || TO_AD) && CONVERTERS[a].items)
      if (a == 1205 || a == 205 || a == 1206 || a == 206)
        for (const auto& ci : arr_or_empty(CONVERTERS().get(key(a)).get("items")).items()) if (ci.num() == i) return true;
      const Val v = AUGMENT_SHIFT().get(key(a)).get(key(i));
      if (v.truthy() && rush_pass(a, i, v) && v.get(0).num_coerce() >= RUSH_LIFT) return true;
    }
    return false;
  };
  auto intent = [&](const std::string& st, const Val& trig) {
    if (!rule("nicheIntent")) return true;
    for (double a : taken)
      if (has_val(trig, Val(a)) && ((TO_AP.has(a) || TO_AD.has(a)) ? converter_flip_ok(a, champ, st) : type_switch_alone(a))) return true;
    int n = 0;
    for (double a : taken) if (has_val(trig, Val(a))) ++n;
    if (n >= 2) return true;
    Val found;
    for (const auto& row : styles.items()) if (js::to_string(row.get(0)) == st) { found = row; break; }
    // its core or its later items (TS: [...f[3], ...f[4]])
    for (int col : {3, 4})
      for (const auto& i : found.get(col).items())
        if (!mainItems.has(owned_id(i.num())) && owned.has(owned_id(i.num())) && !pulled(owned_id(i.num()))) return true;
    return false;
  };
  // holderStyle (TS pickBuild): the champion's own holders of an augment (holder-style.json) decide between the styles
  // their data covers; another style wins the vote when the held augments move it HOLDER_MARGIN+ over the path's style,
  // its own win rate plus that still lead by HOLDER_MARGIN, and more holders of the augment that moves it most build it.
  std::string holder_st;
  static const Val HS = data("holder-style").get("champions");
  Val hs;
  if (rule("holderStyle")) { const auto hk = key_in(HS, champ); hs = HS.get(hk ? *hk : std::string()); }
  const std::string cur = base_style.is_str() ? base_style.str() : styles.size() > 0 ? js::to_string(styles.get(0).get(0)) : std::string();
  const bool hs_on = hs.truthy() && !cur.empty() && hs.get("styles").get(cur).truthy();
  auto hs_row = [&](double a) { return hs_on ? hs.get("augments").get(key(a)) : Val(); };
  auto covered = [&](double a, const std::string& st) { const Val r = hs_row(a); return r.truthy() && r.get(st).truthy() && r.get(cur).truthy(); };
  if (hs_on) {
    std::string best_st;
    double best_net = 0, best_by = 0;
    for (const auto& st : hs.get("styles").keys()) {
      if (st == cur) continue;
      bool own_style = false;
      for (const auto& row : styles.items()) if (js::to_string(row.get(0)) == st) { own_style = true; break; }
      if (!own_style) continue;
      Ids held;
      for (double a : taken) if (covered(a, st)) held.push_back(a);
      if (held.empty()) continue;
      auto moved = [&](double a) { const Val r = hs_row(a); return r.get(st).get(0).num() - r.get(cur).get(0).num(); };
      double shift = 0;
      for (double a : held) shift += moved(a);
      const double net = shift + hs.get("styles").get(st).get(0).num() - hs.get("styles").get(cur).get(0).num();
      double by = held[0];
      for (double a : held) if (moved(a) > moved(by)) by = a;
      if (shift >= HOLDER_MARGIN && net >= HOLDER_MARGIN && hs_row(by).get(st).get(1).num() > hs_row(by).get(cur).get(1).num() &&
          (best_st.empty() || net > best_net)) { best_st = st; best_net = net; best_by = by; }
    }
    if (!best_st.empty()) { add_vote(best_st, 3); because.set(best_st, best_by); holder_st = best_st; }
  }
  for (double id : taken) {
    // Niche builds (nicheBuilds): the champion's own niche style that this augment unlocks.
    if (rule("nicheBuilds"))
      for (const auto& row : styles.items())
        if (has_val(row.get(5), Val(id)) && intent(js::to_string(row.get(0)), row.get(5))) {
          const std::string st = js::to_string(row.get(0));
          add_vote(st, 3);
          because.set(st, id);
        }
    std::optional<std::vector<std::string>> measured;
    if (rule("measuredReplan") && measured_switch(id)) measured = std::vector<std::string>{measured_switch(id)};
    std::optional<std::vector<std::string>> strong = measured;
    if (!strong && rule("augmentReplan")) {
      if (const auto* b = build_changers(id)) strong = *b;
    }
    std::vector<std::string> sts;
    if (strong) sts = *strong;
    else if (rule("augmentReplan"))
      for (const auto& s : picks.get("styles").get(id).items()) sts.push_back(js::to_string(s));
    for (const auto& st : sts) {
      // converterSimFlip: a converter's own vote doesn't push a style the simulator scores clearly worse with it
      if (!converter_flip_ok(id, champ, st)) continue;
      // holderStyle: the champion's own holders decide between the styles their data covers
      if (covered(id, st)) continue;
      add_vote(st, strong ? 3 : 1);
      if (strong) because.set(st, id);
    }
  }
  // votesFitOwned: a style vote gives way once the finished items you own of the other damage type outnumber its type's
  // (not while a type converter is held: ADAPt or escAPADe makes the other type's items that style's own)
  bool converting = false;
  for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a)) converting = true;
  if (rule("votesFitOwned") && !converting) {
    NumSet bootSet;
    for (const auto& b : arr_or_empty(k.get("boots")).items()) bootSet.add(b.num());
    auto tg = [&](double i, const char* t) { return has_val(tags_of(k, i), Val(t)); };
    auto n = [&](const std::string& t) {
      const char* o = t == "ap" ? "ad" : "ap";
      int c = 0;
      for (double i : owned.list())
        if (js::coalesce(k.get("recipes").get(i).get(1), Val(0)).num() >= 2000 && !bootSet.has(i) && tg(i, t.c_str()) && !tg(i, o)) ++c;
      return c;
    };
    Val kept = Val::obj();
    for (const auto& [x, v] : votes.entries()) {
      const auto t = style_type(x);
      if (t && n(*t == "ap" ? "ad" : "ap") > n(*t)) continue;
      kept.set(x, v);
    }
    votes = kept;
  }
  // Candidates by votes (at equal votes a style the champion has its own build for goes first), then the style your
  // items point to. A style that can't make a plan (no own build, no class build) doesn't block the next one.
  auto own = [&](const std::string& x) {
    for (const auto& row : styles.items()) if (js::strict_eq(row.get(0), Val(x))) return 0.0;
    return 1.0;
  };
  std::vector<std::pair<std::string, double>> cands;
  for (const auto& [x, n] : votes.entries()) cands.emplace_back(x, n.num());
  js::sort_by(cands, [&](const auto& x, const auto& y) {
    const double d = y.second - x.second;
    return (d != 0 && !std::isnan(d)) ? d : own(x.first) - own(y.first);
  });
  if (forced.truthy() && !votes.get(js::to_string(forced.get("style"))).truthy()) cands.emplace_back(js::to_string(forced.get("style")), 3);
  std::string st;
  bool by_items = false;
  Val found;
  std::optional<std::array<Val, 3>> plan;
  for (const auto& [x, n] : cands) {
    st = x;
    by_items = forced.truthy() && js::strict_eq(Val(x), forced.get("style")) && !votes.get(x).truthy();
    // the path already is that style: the default card's own style (baseStyle), else the most played one
    if (js::strict_eq(js::coalesce(base_style, styles.get(0).get(0)), Val(x))) return none();
    found = Val();
    for (const auto& row : styles.items()) if (js::strict_eq(row.get(0), Val(x))) { found = row; break; }
    plan.reset();
    if (found.truthy()) plan = std::array<Val, 3>{slice(found.get(2), 0, 1), found.get(3), found.get(4)};
    if (!plan && n >= 3 && (rule("augmentReplan") || by_items)) {
      bool magic;
      if (by_items) magic = forced.get("magic").truthy();
      else {
        Val m;
        for (const auto& [a, v] : k.get("champions").entries()) if (js::lower(a) == js::lower(champ)) { m = v; break; }
        magic = js::coalesce(m, Val(0.5)).num() > 0.5;
      }
      // ownStyleBuild: the champion's own items of that type or style, never a build pooled over every champion
      Build2 cb;
      if (!rule("ownStyleBuild")) cb = class_build(picks, k, x, magic, rules);
      else {
        Want w;
        if (forced.truthy() && js::strict_eq(Val(x), forced.get("style")) && forced.get("type").truthy()) {
          w.is_type = true;
          w.type = js::to_string(forced.get("type"));
        } else {
          w.style = x;
          w.magic = magic;
        }
        cb = own_build(bought, picks, k, rules, w);
      }
      Val boots;
      for (const auto& it : base0.items()) if (has_num(k.get("boots"), item_id(it.get("icon")))) { boots = it; break; }
      if (cb) plan = std::array<Val, 3>{boots.truthy() ? Val::arr({item_id(boots.get("icon"))}) : Val::arr(), val(cb->first), val(cb->second)};
    }
    if (plan) break;
  }
  if (!plan) return none();
  const Val icon0 = base0.get(0).get("icon");
  const std::string prefix = js::strip_png_id(icon0.nullish() ? std::string() : js::to_string(icon0));
  const Val recipes = k.get("recipes"), kboots = k.get("boots");
  // build lists mix plain ids and Mayhem ids; the art for finished items sits under the Mayhem id (22 + id)
  auto mk = [&](double id) -> std::optional<Val> {
    // ids as the game reports them (The Collector's 667666 is 6676); an item the data doesn't know is left out
    const auto ic = icon_id(id);
    const double b = ic ? *ic : base(id);
    if (!recipes.get(b).truthy()) return std::nullopt;
    const bool fin = id >= 220000 || js::coalesce(recipes.get(b).get(1), Val(0)).num() >= 2000;
    return Val::obj({{"name", recipes.get(b).get(0)}, {"icon", prefix + js::num_str(ic ? id : fin ? 220000 + b : b) + ".png"}});
  };
  js::Arr fresh;
  for (const auto& idv : cat({slice((*plan)[0], 0, 1), (*plan)[1], (*plan)[2]}))
    if (auto m = mk(idv.num())) fresh.push_back(*m);
  // plain Boots and Slightly Magical Boots are tier 1: holding them still leaves the new style's boots to buy (TS pickBuild)
  js::Arr kept;
  if (by_items) {
    for (double i : owned.list()) {
      if (TIER1_BOOTS.has(i)) continue;
      if (!(js::coalesce(recipes.get(i).get(1), Val(0)).num() >= 2000 || has_num(kboots, i))) continue;
      const Val* f = nullptr;
      for (const auto& it : base0.items()) if (owned_id(item_id(it.get("icon"))) == i) { f = &it; break; }
      if (f) kept.push_back(*f);
      else if (auto m = mk(i)) kept.push_back(*m);
    }
  } else {
    for (const auto& it : base0.items()) if (owned.has(item_id(it.get("icon"))) && !TIER1_BOOTS.has(item_id(it.get("icon")))) kept.push_back(it);
    for (double i : owned.list()) {
      if (TIER1_BOOTS.has(i) || !has_num(kboots, i)) continue;
      bool in_base = false;
      for (const auto& it : base0.items()) if (item_id(it.get("icon")) == i) { in_base = true; break; }
      if (in_base) continue;
      if (auto m = mk(i)) kept.push_back(*m);
    }
  }
  Ids kept_ids;
  for (const auto& it : kept) kept_ids.push_back(item_id(it.get("icon")));
  js::Arr list = kept;
  // boots you own are your boots: the new style's boots aren't added on top
  bool has_boots = false;
  for (double i : kept_ids) if (has_num(kboots, i)) { has_boots = true; break; }
  for (const auto& it : fresh) {
    const double id = item_id(it.get("icon"));
    if (includes(kept_ids, id) || (has_boots && has_num(kboots, id))) continue;
    bool clash = false;
    for (const auto& x : list) if (rules.clash(item_id(x.get("icon")), id)) { clash = true; break; }
    if (clash) continue;
    list.push_back(it);
  }
  const Val because_st = because.get(st);
  const Val why = by_items ? forced.get("because")
                           : because_st.truthy() ? js::coalesce(picks.get("augments").get(because_st.num()).get(0), Val("")) : Val("");
  js::Arr sized(list.begin(), list.begin() + static_cast<std::ptrdiff_t>(std::min<size_t>(list.size(), 6)));
  const Val f5 = found.get(5);
  const bool niche = f5.get("length").truthy() && has_val(f5, because_st);
  const double core = std::min(static_cast<double>(sized.size()), ((*plan)[0].size() ? 1.0 : 0.0) + 3);
  Val out = Val::obj({{"list", Val(std::move(sized))},
                      {"style", style_name(st).value_or(st)},
                      {"core", core},
                      {"because", why},
                      {"classWide", !found.truthy() && !rule("ownStyleBuild")}});
  if (niche) out.set("niche", true);
  if (!holder_st.empty() && holder_st == st && !by_items) out.set("holder", true);
  return out;
}

Val later_picks(const Val& champ, const ItemSet& owned, const ItemRules& rules, const std::function<bool(double)>& too_late) {
  const Val slots = champ.get("laterSlots");
  if (!slots.get("length").truthy()) return Val(nullptr);
  const Val c_items = arr_or_empty(champ.get("items"));
  Ids used;
  for (const auto& it : c_items.items()) used.push_back(item_id(it.get("icon")));
  auto ok = [&](double id) {
    if (includes(used, id)) return false;
    if (too_late && too_late(id)) return false;
    for (double u : used) if (rules.clash(u, id)) return false;
    return true;
  };
  // TS: fullRest is filtered once against the core only; picks made below don't remove items from it.
  js::Arr full_rest;
  for (const auto& it : arr_or_empty(champ.get("full")).items())
    if (it.get("icon").truthy() && !includes(used, item_id(it.get("icon")))) full_rest.push_back(it);
  // Six items in all, boots included, as on the site's card (lib/card-score.ts fullPicks).
  const double room = std::max(0.0, 6 - static_cast<double>(c_items.size()));
  js::Arr out;
  // A slot with nothing left to give is skipped, and the next slot fills the place, so the path still has six items.
  js::Arr sorted = slots.items();
  js::sort_by(sorted, [](const Val& a, const Val& b) { return a.get("slot").num() - b.get("slot").num(); });
  for (const auto& s : sorted) {
    if (static_cast<double>(out.size()) >= room) break;
    const Val s_items = arr_or_empty(s.get("items"));
    // the full path's pick, with the slot's own row for it when it has one (that row carries the near-tie flag)
    // the full path's next pick not yet placed (not its n-th: an owned item in an earlier slot would skip that pick)
    Val fr(nullptr);
    for (const auto& x : full_rest) if (ok(item_id(x.get("icon")))) { fr = x; break; }
    js::Arr pick;
    if (fr.truthy()) {
      Val row;
      for (const auto& x : s_items.items()) if (item_id(x.get("icon")) == item_id(fr.get("icon"))) { row = x; break; }
      pick.push_back(row.nullish() ? fr : row);
    }
    js::Arr items = pick;
    for (const auto& x : s_items.items())
      if (pick.empty() || item_id(x.get("icon")) != item_id(pick[0].get("icon"))) items.push_back(x);
    js::Arr free;
    for (const auto& it : items) if (ok(item_id(it.get("icon")))) free.push_back(it);
    Val it;
    for (const auto& x : free) if (owned.has(item_id(x.get("icon")))) { it = x; break; }
    if (it.nullish() && !free.empty()) it = free[0];
    if (!it.truthy()) continue;
    used.push_back(item_id(it.get("icon")));
    js::Arr alts;
    for (const auto& x : free) if (!js::strict_eq(x, it) && alts.size() < 2) alts.push_back(x);
    out.push_back(Val::obj({{"slot", s.get("slot")}, {"it", it}, {"alts", Val(std::move(alts))}}));
  }
  // nothing else left to give: a late item beats a path one item short
  if (too_late && static_cast<double>(out.size()) < room) {
    const Val all = later_picks(champ, owned, rules);
    if (all.truthy() && all.items().size() > out.size()) return all;
  }
  return out.empty() ? Val(nullptr) : Val(std::move(out));
}

/** TS ANTI_HEAL (plan.cpp keeps its own copy): Grievous Wounds items and parts, for partPick. */
const NumSet& BP_ANTI_HEAL() {
  static const NumSet s{3076, 3075, 3033, 3123, 3165, 3916, 6609};
  return s;
}

Val buy_now(const Val& k, double next_id, const ItemSet& owned, double gold, const std::string& champ, bool anti_heal, const Ids* held) {
  const Val recipes = k.get("recipes");
  const Val r = recipes.get(next_id);
  if (!r.truthy()) return Val(nullptr);
  // TS buyNow (with held, only what fits in six slots): the recipe as the shop sees it, each part once per time the recipe names it, each held item used once
  // (held: the inventory with repeats; without it, owned, one of each)
  struct Part { double id; int up; bool held; std::vector<int> kids; };
  std::vector<Part> parts;
  Ids pool;
  if (held) for (double i : *held) pool.push_back(owned_id(i));
  else pool = owned.list();
  auto take = [&](double id) {
    auto it = std::find(pool.begin(), pool.end(), id);
    if (it == pool.end()) return false;
    pool.erase(it);
    return true;
  };
  std::function<std::vector<int>(double, int)> grow = [&](double id, int up) {
    std::vector<int> kids;
    for (const auto& c : js::coalesce(recipes.get(id).get(2), Val::arr()).items()) {
      parts.push_back(Part{c.num(), up, false, {}});
      kids.push_back(static_cast<int>(parts.size()) - 1);
    }
    for (int x : kids) parts[x].held = take(parts[x].id);
    for (int x : kids)
      if (!parts[x].held) { std::vector<int> g = grow(parts[x].id, x); parts[x].kids = g; }
    return kids;
  };
  const std::vector<int> top = grow(next_id, -1);
  std::vector<int> all;
  std::function<void(const std::vector<int>&)> walk = [&](const std::vector<int>& xs) {
    for (int x : xs) { all.push_back(x); walk(parts[x].kids); }
  };
  walk(top);
  auto cost = [&](double id) { return js::coalesce(recipes.get(id).get(1), Val(0)).num(); };
  // six slots: a part takes one and gives back those of the held parts it uses up (no `held`: no limit)
  int room = 1 << 20;
  if (held) {
    room = 6;
    for (double i : *held) if (cost(owned_id(i)) > 0 && !STAT_BONUS_IDS.has(owned_id(i))) room--;
  }
  std::function<int(const std::vector<int>&)> frees = [&](const std::vector<int>& xs) {
    int n = 0;
    for (int x : xs) n += parts[x].held ? 1 : frees(parts[x].kids);
    return n;
  };
  if (room + frees(top) < 1) return Val(nullptr);
  std::function<double(const std::vector<int>&)> held_in = [&](const std::vector<int>& xs) {
    double sum = 0;
    for (int x : xs) sum = sum + (parts[x].held ? cost(parts[x].id) : held_in(parts[x].kids));
    return sum;
  };
  if (gold >= r.get(1).num() - held_in(top)) return Val::obj({{"id", next_id}, {"name", r.get(0)}, {"whole", true}, {"cost", r.get(1).num() - held_in(top)}});
  if (!rule("partPick")) {
    std::vector<int> direct;
    for (int x : top)
      if (!parts[x].held && js::coalesce(recipes.get(parts[x].id).get(1), Val(1e9)).num() <= gold && room + frees(parts[x].kids) >= 1) direct.push_back(x);
    std::stable_sort(direct.begin(), direct.end(), [&](int x, int y) { return cost(parts[y].id) - cost(parts[x].id) < 0; });
    if (direct.empty()) return Val(nullptr);
    const double id = parts[direct[0]].id;
    return Val::obj({{"id", id}, {"name", recipes.get(id).get(0)}, {"whole", false}, {"cost", cost(id)}});
  }
  // its price less the parts of it you already hold
  auto price = [&](int x) { return js::coalesce(recipes.get(parts[x].id).get(1), Val(1e9)).num() - held_in(parts[x].kids); };
  auto under = [&](int x, int a) { for (int u = parts[x].up; u >= 0; u = parts[u].up) if (u == a) return true; return false; };
  static const Val ranks = data("part-ranks").get("champions");
  const Val rank = js::coalesce(ranks.get(key_in_or(ranks, champ)).get(js::num_str(next_id)), Val::arr());
  auto at = [&](double c) {
    double i = 0;
    for (const auto& x : rank.items()) { if (x.is_num() && x.n == c) return i; i += 1; }
    return static_cast<double>(rank.items().size());
  };
  auto heal = [&](double c) { return anti_heal && BP_ANTI_HEAL().has(c) ? 0.0 : 1.0; };
  std::vector<int> open;
  for (int x : all)
    if (!parts[x].held && cost(parts[x].id) > 0 && price(x) <= gold && room + frees(parts[x].kids) >= 1) open.push_back(x);
  std::stable_sort(open.begin(), open.end(), [&](int x, int y) {
    const double h = heal(parts[x].id) - heal(parts[y].id);
    if (h != 0) return h < 0;
    const double a = at(parts[x].id) - at(parts[y].id);
    if (a != 0) return a < 0;
    return cost(parts[y].id) - cost(parts[x].id) < 0;
  });
  if (open.empty()) return Val(nullptr);
  const int first = open[0];
  const double left = gold - price(first);
  const int room_left = room + frees(parts[first].kids) - 1;
  const double fid = parts[first].id;
  Val out = Val::obj({{"id", fid}, {"name", recipes.get(fid).get(0)}, {"whole", false}, {"cost", price(first)}});
  for (int x : open) {
    if (x != first && !under(x, first) && !under(first, x) && price(x) <= left && room_left + frees(parts[x].kids) >= 1) {
      const double id = parts[x].id;
      out.set("also", Val::obj({{"id", id}, {"name", recipes.get(id).get(0)}, {"cost", price(x)}}));
      break;
    }
  }
  return out;
}

std::string skill_up(const Val& order, const Val& pts, double level, const Ids& taken, const std::string& champ, double e_cap, const Val& split,
                     const Val& ranks) {
  double spent = 0;
  for (const auto& x : pts.items()) spent = spent + x.num();
  if (!order.get("length").truthy() || !pts.get("length").truthy() || spent >= level) return "";
  // Max ranks from Data Dragon (overlay `ranks`, set only when not 5/5/5/3).
  const Val max = js::strict_eq(ranks.get("length"), Val(4)) ? ranks : Val::arr({5, 5, 5, 3});
  const bool r_basic = max.get(3).num() >= max.get(0).num();
  bool b2b = false;
  for (double id : taken) if (BACK_TO_BASICS.has(id)) { b2b = true; break; }
  const bool no_r = !R_PASSIVE().has(champ_key(champ)) && b2b;
  if (!r_basic) {
    const double m3 = max.get(3).num();
    std::vector<double> opens = m3 >= 4 ? std::vector<double>{1, 6, 11, 16} : js::strict_eq(max.get(3), Val(1)) ? std::vector<double>{1} : std::vector<double>{6, 11, 16};
    opens.resize(slice_end(m3, opens.size()));
    double r_due = 0;
    for (double l : opens) if (l <= level) r_due += 1;
    if (!no_r && js::coalesce(pts.get(3), Val(0)).num() < r_due) return "R";
  }
  auto idx = [](const Val& key) -> std::optional<int> {
    if (!key.is_str()) return std::nullopt;
    const std::string& s = key.str();
    if (s == "Q") return 0;
    if (s == "W") return 1;
    if (s == "E") return 2;
    if (s == "R") return 3;
    return std::nullopt;
  };
  auto cap = [&](const Val& key) {
    const auto i = idx(key);
    const double m = i ? js::coalesce(max.get(*i), Val(5)).num() : 5;
    return js::min_of({m, std::ceil(level / 2), key.is_str() && key.str() == "E" ? e_cap : INF});
  };
  auto pt = [&](const Val& key) { const auto i = idx(key); return i ? pts.get(*i) : Val(); };
  const bool use_split = split.truthy() && rule("skillSplits");
  js::Arr lead;
  if (use_split) lead.push_back(split.get("first"));
  for (const auto& x : order.items()) lead.push_back(x);
  // TS: `level <= 3 && lead.find(...)`: only the first key with no points counts; a falsy one ends the search.
  if (level <= 3) {
    for (const auto& key : lead)
      if (js::strict_eq(pt(key), Val(0))) {
        if (key.truthy()) return js::to_string(key);
        break;
      }
  }
  // A split (Katarina: Q to 3, then max E): the split ability first, up to its points.
  if (use_split && idx(split.get("first")) && pt(split.get("first")).num() < cap(split.get("first")) &&
      pt(split.get("first")).num() < split.get("points").num())
    return js::to_string(split.get("first"));
  for (const auto& key : order.items())
    if (idx(key) && js::coalesce(pt(key), Val(0)).num() < cap(key)) return key.truthy() ? js::to_string(key) : "";
  return "";
}

// ---------------------------------------------------------------------------------------------------------------
// Why an item is there, and Feeling lucky's build

Val why_best(double id, const std::string& champ, const std::string& name, const Ids& taken, const Val& why, const Val& profiles,
             const Val& type_share) {
  if (!rule("whyBest")) return Val(nullptr);
  const double b = base(id);
  // pairOwnKind: a pattern the champion's own kind doesn't build isn't its reason, and the sentence carries the kind's numbers
  js::Arr all = AUGMENT_ITEMS().items();
  js::sort_by(all, [](const Val& x, const Val& y) { return y.get("rate").num() - x.get("rate").num(); });
  Val aug;
  for (const auto& p : all)
    if (p.get("item").num() == b && includes(taken, p.get("augment").num()) && !js::strict_eq(pair_fits(p, type_share), Val(false))) { aug = p; break; }
  if (aug.truthy() && rule("augmentItems")) return Val::obj({{"text", augment_item_why(pair_of_kind(aug, type_share))}, {"kind", "augment"}});
  const Val follow = why.get("follow");
  const auto alias = key_in(follow, champ);
  if (alias && !alias->empty() && js::coalesce(follow.get(*alias).get(key(b)), Val(0)).num() >= 0.5)
    return Val::obj({{"text", "Built by most " + name + " players."}, {"kind", "follow"}});
  const Val trait = why.get("kit").get(key(b));
  const Val side = why.get("traits").get(key_in_or(why.get("traits"), champ));
  if (trait.truthy() && side.truthy()) {
    const std::string tr = trait.is_str() ? trait.str() : std::string();
    if (trait.is_str() && tr == "physical" && side.get("physical").truthy()) return Val::obj({{"text", "Fits " + name + "'s physical damage."}, {"kind", "kit"}});
    if (trait.is_str() && tr == "carry" && !side.get("tank").truthy()) return Val::obj({{"text", "Fits a carry, not a tank."}, {"kind", "kit"}});
    if (trait.is_str() && tr == "tank" && side.get("tank").truthy()) return Val::obj({{"text", "Fits a champion who takes the hits."}, {"kind", "kit"}});
    if (trait.is_str() && tr == "melee" && side.get("melee").truthy()) return Val::obj({{"text", "Stronger on melee champions."}, {"kind", "kit"}});
  }
  // Same cut as the site's lib/mechanisms.ts: |z| >= 3 and big enough to matter.
  const Val p = profiles.get("items").get(key(b));
  if (p.truthy()) {
    static const std::vector<std::pair<std::string, std::string>> METRIC_WORD{
        {"damage", "damage to champions"}, {"healing", "healing"}, {"mitigated", "damage mitigated"}, {"cc", "crowd control"}, {"deaths", "deaths per 10 min"}};
    // Only a gain is a reason it's best: more damage, healing, mitigation or cc, fewer deaths (2026-11-23).
    auto gain = [&](const std::string& k) { return k == "deaths" ? p.get(k).get("change").num() < 0 : p.get(k).get("change").num() > 0; };
    std::vector<std::string> ms;
    for (const auto& [k, _] : METRIC_WORD)
      if (p.get(k).truthy() && gain(k) && std::fabs(p.get(k).get("z").num()) >= 3 &&
          std::fabs(p.get(k).get("change").num()) >= (k == "deaths" ? 0.3 : 8))
        ms.push_back(k);
    js::sort_by(ms, [&](const std::string& x, const std::string& y) { return std::fabs(p.get(y).get("z").num()) - std::fabs(p.get(x).get("z").num()); });
    if (!ms.empty()) {
      const std::string& m = ms[0];
      const double c = p.get(m).get("change").num();
      const std::string n = m == "deaths" ? js::to_fixed(std::fabs(c), 1) : js::num_str(js::math_round(std::fabs(c))) + "%";
      std::string word;
      for (const auto& [k, w] : METRIC_WORD) if (k == m) word = w;
      return Val::obj({{"text", "What it does: " + std::string(c > 0 ? "+" : "-") + n + " " + word + " (estimated)."}, {"kind", "does"}, {"estimated", true}});
    }
  }
  return Val(nullptr);
}

Val lucky_build(const Val& champ) {
  const Val list = arr_or_empty(champ.get("builds"));
  if (!rule("luckyTilt") || list.size() < 2) return Val(nullptr);
  js::Arr near;
  const double top = list.get(0).get("share").num();
  for (size_t i = 1; i < list.size(); ++i) {
    const Val& b = list.items()[i];
    if (b.get("nearBest").truthy() && b.get("share").num() < top && b.get("items").get("length").truthy()) near.push_back(b);
  }
  js::sort_by(near, [](const Val& a, const Val& b) { return a.get("share").num() - b.get("share").num(); });
  return near.empty() || near[0].nullish() ? Val(nullptr) : near[0];
}

const Val& CORE_STRICTNESS() {
  static const Val v = data("core-strictness").get("champions");
  return v;
}

NumSet must_have(const std::string& champ) {
  std::optional<std::string> key = key_in(CORE_STRICTNESS(), champ);
  if (!key) {
    for (const auto& c : CORE_STRICTNESS().keys()) if (champ_key(c) == champ_key(champ)) { key = c; break; }
  }
  NumSet out;
  if (key && !key->empty())
    for (const auto& x : CORE_STRICTNESS().get(*key).get("must").items()) out.add(x.num());
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Breakpoints (breakpoints): penetration and %-health picks are worth more against an unusually tanky enemy team

namespace {
const Val& BP() {
  static const Val v = data("breakpoints");
  return v;
}
const NumSet& BP_FINISHED() {
  static const NumSet s = [] {
    NumSet x;
    for (const auto& i : BP().get("finished").items()) x.add(i.num());
    return x;
  }();
  return s;
}
struct BpItem {
  double id;
  const char* stat;
  const char* type;
};
// TS: Lord Dominik's (3036) is listed twice (armor, then hp); breakpoints() keeps one row and moves it to hp only when
// the armor check failed and the hp one passed (Object.assign keeps the row's key order).
const std::vector<BpItem> BP_ITEMS{{3036, "armor", "ad"}, {3033, "armor", "ad"}, {6694, "armor", "ad"}, {3071, "armor", "ad"}, {3135, "mr", "ap"},
                                   {3137, "mr", "ap"},    {3153, "hp", "ad"},    {3036, "hp", "ad"},    {6653, "hp", "ap"}};
double grow_stat(double base_, double per, double lvl) { return base_ + per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1)); }
const Val& PEN_DATA() {
  static const Val v = data("pen-breakpoints");
  return v;
}
}  // namespace
/** PEN_STAT: which enemy resist each penetration or shred item answers (0 when none). */
int pen_stat(double id) {
  if (id == 3135 || id == 3137 || id == 8010) return 2;
  if (id == 3036 || id == 3033 || id == 6694 || id == 3302 || id == 3071) return 1;
  return 0;
}
namespace {
const Val& ORD() {
  static const Val v = Val::arr({"1st", "2nd", "3rd", "4th", "5th", "6th"});
  return v;
}
}  // namespace

/** BP_FINISHED.has(id): a finished item in breakpoints.json (augmentOpens' usual-path check, plan.cpp). */
bool bp_finished(double id) { return BP_FINISHED().has(id); }

namespace {
const Val& ENEMY_FIGHT() {
  static const Val v = data("enemy-fight-stats");
  return v;
}
/** fightStats(e, lvl, own): [hp, armor, mr] beyond printed stats, then the % max health (enemyFightStats). */
std::array<double, 4> fight_stats(const Val& e, double lvl, const std::array<double, 3>& own) {
  if (!rule("enemyFightStats")) return {0, 0, 0, 0};
  js::Arr rows;
  const Val augs = arr_or_empty(e.get("augments")), held = e.get("items");
  for (const auto& a : augs.items()) {
    const Val r = ENEMY_FIGHT().get("augments").get(key(a.num()));
    if (r.truthy()) rows.push_back(r);
  }
  const double l = std::min(std::max(lvl, 1.0), 18.0);
  auto num = [](const Val& r, const char* k) { return js::coalesce(r.get(k), Val(0)).num(); };
  auto at = [&](const Val& r, const char* l1, const char* l18) { return num(r, l1) + ((num(r, l18) - num(r, l1)) * (l - 1)) / 17; };
  double f0 = 0, f1 = 0, f2 = 0, ap = 0, mp = 0, hp = 1;
  for (const auto& r : rows) f0 = f0 + (num(r, "hp") + at(r, "hpL1", "hpL18"));
  for (const auto& r : rows) f1 = f1 + (num(r, "armor") + at(r, "armorL1", "armorL18") + num(r, "adaptive") / 2);
  for (const auto& r : rows) f2 = f2 + (num(r, "mr") + at(r, "mrL1", "mrL18") + num(r, "adaptive") / 2);
  // items that raise resists in a fight, for the share of an average fight they're up (Jak'Sho, Force of Nature)
  js::Arr xs;
  for (const auto& i : held.items()) {
    const Val x = ENEMY_FIGHT().get("items").get(key(base(i.num())));
    if (x.truthy()) xs.push_back(x);
  }
  auto up_of = [&](const Val& x) { return std::max(0.0, 1 - x.get("after").num() / ENEMY_FIGHT().get("fightSeconds").num()); };
  double up = 0, im = 0;
  for (const auto& x : xs) up = up + num(x, "resistBoost") * up_of(x);
  for (const auto& x : xs) im = im + num(x, "mr") * up_of(x);
  const double mr = f2 + im;
  for (const auto& r : rows) hp = hp * (1 + num(r, "hpPct"));
  for (const auto& r : rows) ap = ap + num(r, "armorPct");
  for (const auto& r : rows) mp = mp + num(r, "mrPct");
  return {f0, f1 + (own[1] + f1) * (ap + up), mr + (own[2] + mr) * (mp + up), hp - 1};
}
}  // namespace

/** hasFightStats(enemies, level) */
bool has_fight_stats(const Val& enemies, double level) {
  for (const auto& e : enemies.items()) {
    const auto fx = fight_stats(e, js::coalesce(e.get("level"), Val(level)).num(), {0, 0, 0});
    if (fx[0] != 0 || fx[1] != 0 || fx[2] != 0 || fx[3] != 0) return true;
    const Val held = e.get("items");
    if (rule("enemyFightStats"))
      for (const auto& i : held.items())
        if (ENEMY_FIGHT().get("items").get(key(base(i.num()))).truthy()) return true;
  }
  return false;
}

namespace {
/** typicalItems(gold): what an average enemy's items give at this much item gold */
std::array<double, 3> typical_items(double gold) {
  const Val k = BP().get("typical").get("gold"), stats = BP().get("typical").get("stats");
  const int size = static_cast<int>(k.items().size());
  const double g = std::min(k.get(size - 1).num(), gold);
  int i = 0;
  while (i < size - 2 && g >= k.get(i + 1).num()) ++i;
  const double f = (g - k.get(i).num()) / (k.get(i + 1).num() - k.get(i).num());
  std::array<double, 3> out{};
  for (int j = 0; j < 3; ++j) {
    const double x = stats.get(i).get(j).num();
    out[j] = x + f * (stats.get(i + 1).get(j).num() - x);
  }
  return out;
}
}  // namespace

std::optional<EnemyStats> enemy_stats(const Val& enemies, double level) {
  const Val champs = BP().get("champions");
  js::Arr list;
  for (const auto& e : enemies.items())
    if (e.get("champ").truthy() && champs.get(champ_key(js::to_string(e.get("champ")))).truthy()) list.push_back(e);
  if (list.empty()) return std::nullopt;
  EnemyStats s;
  const double len = static_cast<double>(list.size());
  const Val avg = BP().get("avgChampion"), items = BP().get("items"), aug = BP().get("refAugment"), fade = BP().get("fade"),
            more_level = BP().get("later").get("level"), more_gold = BP().get("later").get("gold"), knots = BP().get("typical").get("gold");
  const double last = knots.get(static_cast<int>(knots.items().size()) - 1).num();
  for (const auto& e : list) {
    const std::string who = champ_key(js::to_string(e.get("champ")));
    const Val c = champs.get(who), habit = BP().get("habit").get(who);
    const double now = js::coalesce(e.get("level"), Val(level)).num();
    std::array<double, 3> own{0, 0, 0};
    double spent = 0;
    for (const auto& i : e.get("items").items()) {
      const Val row = items.get(key(base(i.num())));
      for (int j = 0; j < 3; ++j) own[j] = own[j] + js::coalesce(row.get(j), Val(0)).num();
      spent += js::coalesce(row.get(3), Val(0)).num();
    }
    const double gold = std::min(last, spent);
    const double lvl = std::min(18.0, now + std::max(0.0, more_level.get(0).num() + more_level.get(1).num() * now));
    const auto typ = typical_items(gold), then = typical_items(gold + std::max(0.0, more_gold.get(0).num() + more_gold.get(1).num() * gold));
    const auto fx = fight_stats(e, lvl, own);
    const double read = rule("enemyFightStats") ? static_cast<double>(arr_or_empty(e.get("augments")).items().size()) : 0;
    for (int j = 0; j < 3; ++j) {
      const double rest = then[j] + own[j] - typ[j] + js::coalesce(habit.get(j), Val(0)).num() * (fade.get(j).get(0).num() + (fade.get(j).get(1).num() * gold) / last);
      const double mine = grow_stat(c.get(j).num(), c.get(j + 3).num(), lvl) + rest + fx[j];
      const double a1 = aug.get(0).get(j).num(), a18 = aug.get(1).get(j).num(), add = a1 + (a18 - a1) * ((lvl - 1) / 17);
      s.got[j] += (j == 0 ? mine * (1 + fx[3]) : mine) / len;
      s.usual[j] += (grow_stat(avg.get(j).num(), avg.get(j + 3).num(), lvl) + then[j] + read * add) / len;
    }
  }
  return s;
}

Val pen_second(const Val& game, const Ids& ids, double finished, const std::function<double(double)>& at, std::optional<double> from0, double last,
               std::array<double, 2> pen) {
  const double from = from0 ? *from0 : finished + 1;
  const Val bp = PEN_DATA().get("champions").get(champ_key(js::to_string(game.get("champ"))));
  std::optional<EnemyStats> st;
  if (bp.truthy()) st = enemy_stats(arr_or_empty(game.get("enemies")), js::coalesce(game.get("level"), Val(18)).num());
  if (!bp.truthy() || !st) return Val(nullptr);
  const Val typical = PEN_DATA().get("typical"), cuts = BP().get("cut");
  for (double id : ids) {
    const Val w = bp.get(key(id));
    const int j = pen_stat(id);
    if (!w.truthy() || !j) continue;
    const Val typ = j == 2 ? typical.get("mr") : typical.get("armor");
    // augmentPen: flat pen your augments add cuts the resist the item has to beat
    const double flat = rule("augmentPen") ? (j == 2 ? pen[1] : pen[0]) : 0;
    const double got = std::max(0.0, st->got[j] - flat), q = got / st->usual[j], cut = j == 2 ? cuts.get("mr").num() : cuts.get("armor").num();
    const std::string name = std::string(j == 2 ? "magic resist" : "armor") +
                             (flat >= 1 ? " after your augments' " + js::num_str(js::math_round(flat)) + (j == 2 ? " magic penetration" : " lethality") : "");
    auto proj = [&](double s) { return typ.get(s - 1).num() * q; };
    auto clear = [&](double s) { return !w.get(s - 1).nullish() && w.get(s - 1).num() > typ.get(s - 1).num(); };
    auto wins = [&](double s) { return !w.get(s - 1).nullish() && proj(s) >= w.get(s - 1).num(); };
    const double d = js::max_of({at ? at(id) : 3.0, from});
    for (double s = from; s < d; s++)
      if (clear(s) && q >= cut && wins(s))
        return Val::obj({{"id", id}, {"slot", s},
                         {"why", "Enemy " + name + " heading for about " + js::num_str(js::math_round(got)) + ": it beats your planned item as your " +
                                     js::to_string(ORD().get(s - 1)) + " item from about " + js::to_string(w.get(s - 1)) + " (simulator, estimated)."}});
    if (d <= 6 && clear(d) && !wins(d))
      // a later slot only up to the path's last legendary
      for (double s = d + 1; s <= std::min(6.0, last); s++)
        if (wins(s))
          return Val::obj({{"id", id}, {"slot", s},
                           {"why", "Enemy " + name + " heading for only about " + js::num_str(js::math_round(got)) + ": your planned item does more as your " +
                                       js::to_string(ORD().get(d - 1)) + "; this wins as your " + js::to_string(ORD().get(s - 1)) + " (simulator, estimated)."}});
  }
  return Val(nullptr);
}

Val place_after(const Val& list, const Val& it, double n, const std::function<bool(const Val&)>& leg) {
  js::Arr rest;
  for (const auto& x : list.items()) if (!js::strict_eq(x, it)) rest.push_back(x);
  size_t at = 0;
  double seen = 0;
  while (at < rest.size() && seen < n) {
    if (leg(rest[at])) seen++;
    at++;
  }
  js::Arr out(rest.begin(), rest.begin() + static_cast<std::ptrdiff_t>(at));
  out.push_back(it);
  out.insert(out.end(), rest.begin() + static_cast<std::ptrdiff_t>(at), rest.end());
  return Val(std::move(out));
}

// TS: `_pool` (the champion's augment pool) is taken and unused.
Val breakpoints(const Val& enemies, double level, bool magic, const NumSet& known, const NumSet& /*pool*/) {
  if (!rule("breakpoints")) return Val::arr();
  const auto st = enemy_stats(enemies, level);
  if (!st) return Val::arr();
  const Val cut = BP().get("cut");
  auto check = [&](const std::string& stat) {
    const int i = stat == "hp" ? 0 : stat == "armor" ? 1 : 2;
    const char* word = stat == "hp" ? "health" : stat == "armor" ? "armor" : "magic resist";
    const double value = js::math_round(st->got[i]), threshold = js::math_round(st->usual[i] * cut.get(stat).num());
    return Val::obj({{"value", value},
                     {"threshold", threshold},
                     {"passed", value >= threshold},
                     {"why", "Enemy " + std::string(word) + " heading for about " + js::num_str(value) + " (tanky from " + js::num_str(threshold) + ", usual " +
                                 js::num_str(js::math_round(st->usual[i])) + ")"}});
  };
  js::Arr out;
  for (const auto& [id, stat, type] : BP_ITEMS) {
    if ((std::string_view(type) == "ap") != magic || !known.has(id)) continue;
    const Val c = check(stat);
    Val prev;
    for (const auto& b : out) if (b.get("id").num() == id) { prev = b; break; }
    if (prev.truthy()) {
      if (!prev.get("passed").truthy() && c.get("passed").truthy()) {
        // Object.assign(prev, { stat, ...c })
        prev.set("stat", stat);
        for (const auto& [kk, v] : c.entries()) prev.set(kk, v);
      }
      continue;
    }
    Val b = Val::obj({{"id", id}, {"kind", "item"}, {"stat", stat}});
    for (const auto& [kk, v] : c.entries()) b.set(kk, v);
    b.set("estimated", true);
    out.push_back(b);
  }
  // Augment breakpoints (Thread the Needle, Firebrand) stay off until data and simulations show a clear edge.
  return Val(std::move(out));
}

// ---------------------------------------------------------------------------------------------------------------
// The plan's helpers

std::string situation_label(const Val& when) {
  if (!when.truthy()) return "";
  const std::string w = js::to_string(when);
  if (js::starts_with(w, "With ")) return "Augment";
  if (w == "Vs magic damage") return "Vs AP";
  if (w == "Vs auto attacks") return "Vs autos";
  if (w == "Vs heavy crowd control") return "Vs CC";
  if (w == "Vs healing") return "Vs heals";
  if (w == "Vs physical damage") return "Vs AD";
  if (w == "Vs crit carries") return "Vs crit";
  if (w == "Vs high health") return "Vs tanks";
  return w;
}

Val start_for(const Val& champ, const Ids& taken, const Val& gold, const Val& kinds) {
  Val hit;
  if (rule("augmentStart") && !taken.empty())
    for (const auto& a : champ.get("augmentStarts").items())
      if (js::strict_eq(a.get("augment"), Val(taken[0]))) { hit = a; break; }
  Val rich;
  if (!hit.truthy() && rule("richStart") && !gold.is_undef() && gold.num() > START_GOLD)
    for (const auto& r : champ.get("richStarts").items())
      if (r.get("cost").num() <= gold.num()) { rich = r; break; }
  const Val start = js::coalesce(js::coalesce(js::coalesce(hit.get("start"), rich.get("start")), champ.get("start")), Val::arr());
  Val out = Val::obj({{"start", start}, {"augment", js::coalesce(hit.get("augment"), Val(nullptr))}, {"rich", rich.truthy()}, {"filled", false}});
  if (!rule("goldFill") || gold.is_undef() || gold.num() <= START_GOLD || !kinds.get("recipes").truthy()) return out;
  const Val c_items = arr_or_empty(champ.get("items"));
  Ids core;
  for (const auto& it : c_items.items()) {
    const double i = item_id(it.get("icon"));
    if (Val(i).truthy() && !has_num(kinds.get("boots"), i)) core.push_back(i);
  }
  Ids all;
  if (hit.get("toward").truthy()) all.push_back(hit.get("toward").num());
  all.insert(all.end(), core.begin(), core.end());
  Ids targets;
  for (size_t n = 0; n < all.size(); ++n) if (index_of(all, all[n]) == static_cast<double>(n)) targets.push_back(all[n]);
  Ids start_ids;
  for (const auto& it : start.items()) start_ids.push_back(item_id(it.get("icon")));
  const auto ids = fill_start(start_ids, targets, gold.num(), kinds.get("recipes"));
  if (!ids) return out;
  Val icon;
  for (const auto& it : cat({start, c_items})) if (it.get("icon").truthy()) { icon = it.get("icon"); break; }
  const std::string prefix = js::strip_png_id(icon.nullish() ? std::string() : js::to_string(icon));
  NumMap<Val> known;
  for (const auto& it : start.items()) known.set(item_id(it.get("icon")), it);
  js::Arr list;
  for (double i : *ids) {
    if (const Val* f = known.find(i); f && !f->nullish()) { list.push_back(*f); continue; }
    list.push_back(Val::obj({{"name", js::coalesce(kinds.get("recipes").get(i).get(0), Val("#" + js::num_str(i)))},
                             {"icon", !prefix.empty() ? Val(prefix + js::num_str(i) + ".png") : Val(nullptr)}}));
  }
  Val res = js::spread(out);
  res.set("filled", true);
  res.set("start", Val(std::move(list)));
  return res;
}

namespace {
struct Part {
  double id = 0, own = 0;
  std::vector<std::shared_ptr<Part>> kids;
  bool have = false;
};
using PartP = std::shared_ptr<Part>;
}  // namespace

std::optional<Ids> fill_start(const Ids& start, const Ids& targets, double gold, const Val& recipes) {
  auto cost = [&](double i) { return recipes.get(i).get(1); };
  // TS: only an undefined cost stops it (a null cost passes and counts as 0 below)
  for (double i : start) if (cost(i).is_undef()) return std::nullopt;
  Ids have = start;
  double spent = 0;
  for (double i : have) spent = spent + js::coalesce(cost(i), Val(0)).num();
  double left = gold - spent;
  bool bought = false;
  std::function<PartP(double, int)> tree = [&](double i, int depth) -> PartP {
    const Val r = recipes.get(i);
    if (!r.truthy()) return nullptr;
    std::vector<PartP> kids;
    if (depth < 4)
      for (const auto& kv : r.get(2).items())
        if (auto t = tree(kv.num(), depth + 1)) kids.push_back(t);
    // A part missing from the recipes can't be priced: never buy around it.
    auto p = std::make_shared<Part>();
    p->id = i;
    if (kids.size() != r.get(2).size()) {
      p->own = INF;
      return p;
    }
    double sum = 0;
    for (const auto& kd : kids) sum = sum + js::coalesce(cost(kd->id), Val(0)).num();
    p->own = r.get(1).num() - sum;
    p->kids = kids;
    return p;
  };
  std::function<void(const PartP&, Ids&)> mark = [&](const PartP& n, Ids& owned) {
    const double k = index_of(owned, n->id);
    n->have = k >= 0;
    if (n->have) owned.erase(owned.begin() + static_cast<std::ptrdiff_t>(k));
    else for (const auto& c : n->kids) mark(c, owned);
  };
  std::function<double(const PartP&)> price = [&](const PartP& n) -> double {
    if (n->have) return 0;
    double sum = 0;
    for (const auto& c : n->kids) sum = sum + price(c);
    return n->own + sum;
  };
  std::function<void(const PartP&, std::vector<PartP>&)> open = [&](const PartP& n, std::vector<PartP>& out) {
    if (n->have) return;
    out.push_back(n);
    for (const auto& c : n->kids) open(c, out);
  };
  std::function<void(const PartP&, Ids&)> inside = [&](const PartP& n, Ids& out) {
    for (const auto& c : n->kids) {
      if (c->have) out.push_back(c->id);
      else inside(c, out);
    }
  };
  for (double target : targets) {
    for (int step = 0; step < 8 && left > 0; step++) {
      const PartP t = tree(target, 0);
      if (!t) break;
      Ids owned = have;
      mark(t, owned);
      std::vector<PartP> nodes;
      open(t, nodes);
      std::vector<std::pair<PartP, double>> cands;
      for (const auto& n : nodes) {
        const double p = price(n);
        if (p > 0 && p <= left) cands.emplace_back(n, p);
      }
      js::sort_by(cands, [](const auto& x, const auto& y) { return y.second - x.second; });
      if (cands.empty()) break;
      const auto pick = cands[0];
      // Owned parts of what we buy go into it.
      Ids used;
      inside(pick.first, used);
      Ids next;
      for (double i : have) {
        const double k = index_of(used, i);
        if (k < 0) { next.push_back(i); continue; }
        used.erase(used.begin() + static_cast<std::ptrdiff_t>(k));
      }
      have = next;
      have.push_back(pick.first->id);
      left -= pick.second;
      bought = true;
      if (pick.first == t) break;
    }
    if (left <= 0) break;
  }
  if (bought) return have;
  return std::nullopt;
}

std::string ord(double n) { return js::num_str(n) + (n == 1 ? "st" : n == 2 ? "nd" : n == 3 ? "rd" : "th"); }

std::optional<std::string> slot_augment(double augment) {
  if (augment == 103 || augment == 1103 || augment == 3170) return "Q";
  if (augment == 150 || augment == 1150 || augment == 3171) return "W";
  if (augment == 151 || augment == 1151 || augment == 3172) return "E";
  return std::nullopt;
}

Val split_for(const Val& order, const Val& split, const Ids& taken) {
  auto same = [&]() { return Val::obj({{"order", order}, {"split", split}, {"tipped", false}}); };
  if (!split.get("weak").truthy() || !rule("splitAugments") || !order.get("length").truthy()) return same();
  StrSet fav;
  for (double id : taken) if (auto s = slot_augment(id)) fav.add(*s);
  const Val first = split.get("first"), max0 = order.get(0);
  const bool on_first = first.is_str() && fav.has(first.str()), on_max = max0.is_str() && fav.has(max0.str());
  if (on_first == on_max) return same();
  Val o = order;
  if (on_first) {
    js::Arr a{first};
    for (const auto& x : order.items()) if (!js::strict_eq(x, first)) a.push_back(x);
    o = Val(std::move(a));
  }
  return Val::obj({{"order", o}, {"split", Val()}, {"tipped", true}});
}

Val without_gated(const Val& champ, const std::function<bool(const Val&)>& gated, const ItemRules& rules) {
  auto id = [](const Val& it) { return item_id(it.get("icon")); };
  js::Arr pool;
  {
    js::Arr all = arr_or_empty(champ.get("full")).items();
    for (const auto& s : arr_or_empty(champ.get("laterSlots")).items()) {
      // flatMap((s) => s.items): a non-array result is one element
      const Val si = s.get("items");
      if (si.is_arr()) for (const auto& v : si.items()) all.push_back(v);
      else all.push_back(si);
    }
    for (const auto& x : arr_or_empty(champ.get("rest")).items()) all.push_back(x);
    for (const auto& x : arr_or_empty(champ.get("later")).items()) all.push_back(x);
    for (const auto& x : all) if (x.get("icon").truthy() && !gated(x)) pool.push_back(x);
  }
  const Val c_items = arr_or_empty(champ.get("items"));
  js::Arr keep;
  for (const auto& x : c_items.items()) if (!gated(x)) keep.push_back(x);
  js::Arr core;
  for (const auto& it : c_items.items()) {
    if (!gated(it)) { core.push_back(it); continue; }
    for (const auto& x : pool) {
      bool hit = false;
      for (const auto* l : {&core, &keep}) {
        for (const auto& c : *l) if (id(c) == id(x) || rules.clash(id(c), id(x))) { hit = true; break; }
        if (hit) break;
      }
      if (!hit) { core.push_back(x); break; }
    }
  }
  auto drop = [&](const Val& l) -> Val {
    if (l.nullish()) return Val();
    js::Arr out;
    for (const auto& x : l.items()) {
      if (gated(x)) continue;
      bool in_core = false;
      for (const auto& c : core) if (id(c) == id(x)) { in_core = true; break; }
      if (!in_core) out.push_back(x);
    }
    return Val(std::move(out));
  };
  // TS: rest/full/later/laterSlots/builds are always set, as undefined when the champion has none (JSON drops them).
  Val out = js::spread(champ);
  out.set("items", Val(core));
  out.set("rest", drop(champ.get("rest")));
  out.set("full", drop(champ.get("full")));
  out.set("later", drop(champ.get("later")));
  const Val slots = champ.get("laterSlots");
  if (slots.nullish()) out.set("laterSlots", Val());
  else {
    js::Arr ss;
    for (const auto& s : slots.items()) {
      Val x = js::spread(s);
      x.set("items", js::coalesce(drop(s.get("items")), Val::arr()));
      ss.push_back(x);
    }
    out.set("laterSlots", Val(std::move(ss)));
  }
  const Val builds = champ.get("builds");
  if (builds.nullish()) out.set("builds", Val());
  else {
    js::Arr bs;
    for (const auto& b : builds.items()) bs.push_back(without_gated(b, gated, rules));
    out.set("builds", Val(std::move(bs)));
  }
  return out;
}

const Val& CRIT_OVERCAP() {
  static const Val v = data("crit-overcap").get("champions");
  return v;
}

bool crit_fourth_backed(const std::string& key) {
  static const Val v = data("crit-fourth").get("champions");
  const Val r = v.get(key);
  // gap above twice its error and 4+ crit ahead in 3+ of the last saved patches (TS: critFourthBacked)
  return r.truthy() && r.get(0).num() - 2 * r.get(1).num() > 0 && r.get(4).num() >= 3;
}

const Val& BUY_SLOT() {
  static const Val v = data("item-buy-slot").get("items");
  return v;
}

const Val& BUY_SLOT_OWN() {
  static const Val v = data("item-buy-slot").get("champions");
  return v;
}

const Val& BUY_SLOT_STYLE() {
  static const Val v = data("item-buy-slot").get("styles");
  return v;
}

}  // namespace deeparam::eng
