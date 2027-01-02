// build-engine.ts plan() (from `export function plan(` to the end of the file): the build path, Next, swaps, pointers,
// tips and skill order for one moment of a game. One TS closure = one member function or lambda of PlanRun, which
// holds the state the TS closures share; each TS block is one member function, in the TS order (see PORTING.md).
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "engine_impl.hpp"

namespace deeparam::eng {

namespace {

using js::Arr;
constexpr double INF = std::numeric_limits<double>::infinity();

// ---- file-local constants (private consts of build-engine.ts) ----
/** Object.keys(STYLE_TYPE) in its literal order (build-engine.ts STYLE_TYPE). */
const char* const STYLE_TYPE_KEYS[] = {"ap", "enchanter", "crit", "onhit", "lethality", "fighter"};

/** A range over a value's array elements that keeps the value alive (a range-for over `v.get("k").items()` would
 *  iterate an array owned by a destroyed temporary). */
struct Each {
  Val keep;
  Arr::const_iterator begin() const { return keep.items().begin(); }
  Arr::const_iterator end() const { return keep.items().end(); }
};
Each each(const Val& v) { return Each{v}; }

// ---- small JS helpers ----
/** itemId(it.icon) */
double iid(const Val& it) { return item_id(it.get("icon")); }

/** dataVeto: points by which the planned item's real lead must beat a counter swap's, past twice their combined error (TS DATA_VETO_MARGIN). */
constexpr double DATA_VETO_MARGIN = 1;
/** itemScore (TS itemScore): the champion's own real lead [score, se] in win-rate points (item-real-lead.json), or
 *  nothing when the item has under 300 games on the champion. */
std::optional<std::pair<double, double>> item_score(const std::string& champ, double id) {
  static const Val v = data("item-real-lead");
  const Val& cid = v.get("keys").get(champ_key(champ));
  if (!cid.is_str()) return std::nullopt;
  const Val& r = v.get("champions").get(cid.str()).get(js::num_str(owned_id(id)));
  if (!r.truthy()) return std::nullopt;
  return std::make_pair(r.get(0).num(), r.get(1).num());
}
/** augmentCloseCall (TS bootsScore): finished boots' real lead on the champion, nothing when under 2% of its games buy them. */
std::optional<std::pair<double, double>> boots_score(const std::string& champ, double id) {
  static const Val v = data("item-real-lead");
  const Val& cid = v.get("keys").get(champ_key(champ));
  if (!cid.is_str()) return std::nullopt;
  const Val& r = v.get("boots").get(cid.str()).get(js::num_str(owned_id(id)));
  if (!r.truthy()) return std::nullopt;
  return std::make_pair(r.get(0).num(), r.get(1).num());
}
/** scoreBeats (TS): `a` beats `b` by more than `margin` (default DATA_VETO_MARGIN) plus twice their combined error. */
bool score_beats(const std::string& champ, double a, double b, double margin = DATA_VETO_MARGIN) {
  const auto x = item_score(champ, a), y = item_score(champ, b);
  if (!x || !y) return false;
  return x->first - y->first > margin + 2 * std::sqrt(x->second * x->second + y->second * y->second);
}
/** clearLeadBar (TS CLEAR_LEAD_MARGIN): points by which an alternative's real lead must beat the default item's, past
 *  twice their combined error, before Next leaves the default path for it. */
constexpr double CLEAR_LEAD_MARGIN = 1;
/** clearLeadBar's one test (TS clearLead): the champion's own real games favour the alternative `alt` over the default
 *  item `base` by more than CLEAR_LEAD_MARGIN points plus twice their combined error; false without data on either. */
bool clear_lead(const std::string& champ, double alt, double base) { return score_beats(champ, alt, base, CLEAR_LEAD_MARGIN); }
/** dataVeto (TS dataVeto): the champion's own real games clearly favour `planned` over the swap `id`. */
bool data_veto(const std::string& champ, double id, double planned) { return rule("dataVeto") && score_beats(champ, planned, id); }
/** augmentCloseCall (TS AUGMENT_CLOSE_MARGIN): points by which an item's gain with the held augments must beat the
 *  planned item's real lead, past twice the combined error. */
constexpr double AUGMENT_CLOSE_MARGIN = 0.5;
/** augmentItemPoints (TS): the points [value, error] held augment `aug` adds to item `id` on this champion: the champion's
 *  own row first, where its games say something else than all champions together, else the pooled one. `pair`: from the
 *  finished boots' own tables; `pooled` false leaves out all champions' rows. */
Val augment_item_points(const std::string& champ, double aug, double id, bool pair = false, bool pooled = true) {
  static const Val v = data("augment-item-points");
  const Val own = v.get(pair ? "bootsOwn" : "champions").get(champ_key(champ));
  const Val o = js::coalesce(own.get(aug), own.get(aug + 1000)).get(owned_id(id));
  if (!o.nullish() || (pair && !pooled)) return o;
  const Val all = v.get(pair ? "boots" : "augments");
  return js::coalesce(all.get(aug), all.get(aug + 1000)).get(owned_id(id));
}
/** augmentCloseCall (TS): how far past the bar `alt` beats the planned `base` once the held augments count, and the
 *  augment behind most of it; nothing without a row for both, or when no augment favours `alt`. `pair`: two finished
 *  boots, on the boots' own points and real leads; `pooled` reads all champions' rows too. */
std::optional<std::pair<double, double>> augment_close_call(const std::string& champ, const Ids& taken, double alt, double base, bool pair = false, bool pooled = true) {
  const auto x = pair ? boots_score(champ, alt) : item_score(champ, alt), y = pair ? boots_score(champ, base) : item_score(champ, base);
  if (!x || !y) return std::nullopt;
  double gain = 0, var = 0, by = -1, most = 0;
  for (double a : taken) {
    const Val p = augment_item_points(champ, a, alt, pair, pooled), q = augment_item_points(champ, a, base, pair, pooled);
    if (!p.truthy() || !q.truthy()) continue;
    const double d = p.get(0).num() - q.get(0).num();
    gain += d;
    var += p.get(1).num() * p.get(1).num() + q.get(1).num() * q.get(1).num();
    if (d > most) { most = d; by = a; }
  }
  if (by < 0) return std::nullopt;
  const double lead = js::max_of({0, y->first - x->first});
  return std::make_pair(gain - lead - AUGMENT_CLOSE_MARGIN - 2 * std::sqrt(var + x->second * x->second + y->second * y->second), by);
}
/** itemWorth (TS): what an item is worth to this champion with the held augments: its real lead plus the points each
 *  augment adds to it; nothing when the champion has no row for it. */
std::optional<double> item_worth(const std::string& champ, const Ids& taken, double id) {
  const auto own = item_score(champ, id);
  if (!own) return std::nullopt;
  double sum = own->first;
  for (double a : taken) {
    const Val p = augment_item_points(champ, a, id);
    if (p.truthy()) sum += p.get(0).num();
  }
  return sum;
}
/** augmentCloseCall (TS ONE_BUILD_SHARE): the share one kind of item and one build style must reach before a champion's boots
 *  results speak for the build being played. */
constexpr double ONE_BUILD_SHARE = 0.85;
/** augmentRealGate (TS): real games clearly favour item `a` over `b` (scoreBeats with no extra margin). */
bool real_clearly_better(const std::string& champ, double a, double b) { return rule("augmentRealGate") && score_beats(champ, a, b, 0); }
/** rolePairs (TS rolePair): items `a` and `b` fill one role for this champion (role-pairs.json + the role substitutes),
 *  unless its own players combine them. */
bool role_pair(const std::string& champ, double a, double b, const Val& subs) {
  if (!rule("rolePairs") || base(a) == base(b)) return false;
  static const Val v = data("role-pairs");
  const double lo = std::min(base(a), base(b)), hi = std::max(base(a), base(b));
  auto is = [&](const Val& pr) { return std::min(base(pr.get(0).num()), base(pr.get(1).num())) == lo && std::max(base(pr.get(0).num()), base(pr.get(1).num())) == hi; };
  bool hit = false;
  for (const Val& pr : each(v.get("pairs"))) if (is(pr)) { hit = true; break; }
  if (!hit) for (const Val& pr : each(subs)) if (is(pr)) { hit = true; break; }
  if (!hit) return false;
  for (const Val& pr : each(v.get("exempt").get(champ_key(champ)))) if (is(pr)) return false;
  return true;
}
/** String(v) */
std::string sv(const Val& v) { return js::to_string(v); }
bool same(const Val& a, const Val& b) { return js::strict_eq(a, b); }
/** x || y for numbers (0 and NaN are falsy) */
double or_num(double a, double b) { return (a != 0 && a == a) ? a : b; }
/** Grievous Wounds items (TS ANTI_HEAL): Bramble Vest, Thornmail, Mortal Reminder, Executioner's Calling, Morellonomicon,
 * Oblivion Orb, Chempunk Chainsword. */
const NumSet ANTI_HEAL{3076, 3075, 3033, 3123, 3165, 3916, 6609};
/** arr.includes(s) for a string */
bool has_str(const Val& arr, std::string_view s) {
  for (const Val& x : each(arr)) if (x.is_str() && x.str() == s) return true;
  return false;
}
/** arr.includes(x) for a number (SameValueZero) */
bool val_includes(const Val& arr, double x) {
  for (const Val& y : each(arr)) if (y.is_num() && (y.n == x || (x != x && y.n != y.n))) return true;
  return false;
}
/** Set<string>.has(v): only a string can match */
bool str_in(const StrSet& s, const Val& v) { return v.is_str() && s.has(v.str()); }
/** v === s for a string */
bool str_eq(const Val& v, std::string_view s) { return v.is_str() && v.str() == s; }
/** v === x for a number */
bool num_eq(const Val& v, double x) { return v.is_num() && v.n == x; }
/** list.indexOf(x) by === */
double ref_index(const Arr& a, const Val& x) {
  for (size_t i = 0; i < a.size(); ++i) if (same(a[i], x)) return static_cast<double>(i);
  return -1;
}
bool ref_in(const Arr& a, const Val& x) { return ref_index(a, x) >= 0; }
/** out.push(...v) for an array (a missing list counts as []) */
void append(Arr& out, const Val& v) {
  const Val keep = v;
  for (const Val& x : each(keep)) out.push_back(x);
}
/** out.push(...list.flatMap((x) => x[key])): an array spreads, anything else is one element (as flatMap does). */
void flat_key(Arr& out, const Val& list, std::string_view key) {
  const Val keep = list;
  for (const Val& x : each(keep)) {
    const Val v = x.get(key);
    if (v.is_arr()) append(out, v);
    else out.push_back(v);
  }
}
/** ToIntegerOrInfinity, then a relative index into a list of `len` (slice / splice start and end). */
size_t rel_index(double x, size_t len) {
  double r = std::isnan(x) ? 0 : std::trunc(x);
  if (r < 0) return static_cast<size_t>(std::max(0.0, static_cast<double>(len) + r));
  return static_cast<size_t>(std::min(r, static_cast<double>(len)));
}
/** a.slice(start, end) */
Arr slice(const Arr& a, double start, double end = INF) {
  const size_t s = rel_index(start, a.size()), e = rel_index(end, a.size());
  if (e <= s) return {};
  return Arr(a.begin() + static_cast<long>(s), a.begin() + static_cast<long>(e));
}
/** a.splice(start, del, ...ins): returns the removed elements */
Arr splice(Arr& a, double start, double del, const Arr& ins = {}) {
  const size_t s = rel_index(start, a.size());
  double d = std::isnan(del) ? 0 : std::trunc(del);
  d = std::max(0.0, std::min(d, static_cast<double>(a.size() - s)));
  const size_t dc = static_cast<size_t>(d);
  Arr removed(a.begin() + static_cast<long>(s), a.begin() + static_cast<long>(s + dc));
  a.erase(a.begin() + static_cast<long>(s), a.begin() + static_cast<long>(s + dc));
  a.insert(a.begin() + static_cast<long>(s), ins.begin(), ins.end());
  return removed;
}
void insert_at(Arr& a, double start, const Val& v) { splice(a, start, 0, Arr{v}); }
/** moved.some((x, i) => x !== list[i]) */
bool differs(const Arr& moved, const Arr& list) {
  for (size_t i = 0; i < moved.size(); ++i) {
    const Val y = i < list.size() ? list[i] : Val();
    if (!same(moved[i], y)) return true;
  }
  return false;
}
/** (list.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "") */
std::string prefix_of(const Arr& list) {
  for (const Val& it : list) {
    const Val icon = it.get("icon");
    if (icon.truthy()) return js::strip_png_id(sv(icon));
  }
  return "";
}
/** list.filter((it, i, a) => a.findIndex((x) => itemId(x.icon) === itemId(it.icon)) === i) (a NaN id never matches, so
 *  it leaves) */
Arr uniq_by_id(const Arr& a) {
  Arr out;
  for (size_t i = 0; i < a.size(); ++i) {
    const double id = iid(a[i]);
    size_t j = 0;
    for (; j < a.size(); ++j) if (iid(a[j]) == id) break;
    if (j == i) out.push_back(a[i]);
  }
  return out;
}
/** arr.join(sep) */
std::string join_vals(const Arr& a, std::string_view sep) {
  std::string out;
  for (size_t i = 0; i < a.size(); ++i) {
    if (i) out += sep;
    if (!a[i].nullish()) out += sv(a[i]);
  }
  return out;
}
/** obj?.[keyIn(obj, champ) ?? ""] */
Val by_key(const Val& obj, const Val& champ) {
  if (!obj.truthy()) return obj.get("");
  const std::string key = champ.truthy() ? key_in_or(obj, sv(champ)) : std::string();
  return obj.get(key);
}
/** fullBuildShop: mean minutes left at a level, halfway between reaching it and reaching the next (half of what's left
 *  at 18), from web/src/data/elixir-values.json (as minutesLeft in build-engine.ts). */
double minutes_left(double level) {
  static const Val ml = data("elixir-values").get("minutesLeft");
  auto at = [&](double l) { return ml.get(js::num_str(std::min(18.0, std::max(6.0, l)))).num_or(0); };
  const double lv = std::min(18.0, std::max(6.0, std::floor(level)));
  return std::max(1.0, lv >= 18 ? at(18) / 2 : (at(lv) + at(lv + 1)) / 2);
}
/** fullBuildShop: [Iron, Sorcery, Wrath, Stat Anvil, next item per 1,000 gold] value per fight at a level (linear between the simulated levels),
 *  or empty (as elixirValues). */
std::vector<double> elixir_values(const Val& champ, double level) {
  static const Val cs = data("elixir-values").get("champions");
  const Val c = by_key(cs, champ);
  if (!c.truthy()) return {};
  std::vector<double> ls;
  for (const auto& kv : c.entries()) ls.push_back(std::stod(kv.first));
  std::sort(ls.begin(), ls.end());
  if (ls.empty()) return {};
  const double lv = std::min(ls.back(), std::max(ls.front(), level));
  double hi = ls.back(), lo = ls.front();
  for (double l : ls) if (l >= lv) { hi = l; break; }
  for (auto it = ls.rbegin(); it != ls.rend(); ++it) if (*it <= lv) { lo = *it; break; }
  std::vector<double> a, b;
  for (const Val& x : c.get(js::num_str(lo)).items()) a.push_back(x.num());
  for (const Val& x : c.get(js::num_str(hi)).items()) b.push_back(x.num());
  const double f = hi == lo ? 0 : (lv - lo) / (hi - lo);
  std::vector<double> out;
  for (std::size_t i = 0; i < a.size(); i++) out.push_back(a[i] + (b[i] - a[i]) * f);
  return out;
}
/** fullBuildShop: the best set of at most two, each less per_gold (anvil_per_gold for the anvil) times its price (as consumablePick). */
std::vector<double> consumable_pick(const std::vector<double>& vals, double left, double gold, const Ids& running, double per_gold, double anvil_per_gold) {
  struct C { double id, cost, v; };
  std::vector<C> cands{{STAT_BONUS, 750, vals[3] * left - anvil_per_gold * 750}};
  const double ELIXIRS[3] = {2138, 2139, 2140};
  for (int i = 0; i < 3; i++)
    if (std::find(running.begin(), running.end(), ELIXIRS[i]) == running.end()) cands.push_back({ELIXIRS[i], 500, vals[i] * std::min(3.0, left) - per_gold * 500});
  std::vector<C> good;
  for (const C& c : cands) if (c.v > 0) good.push_back(c);
  std::vector<double> best;
  double bestV = 0;
  for (std::size_t i = 0; i < good.size(); i++) {
    if (good[i].cost <= gold && good[i].v > bestV) { best = {good[i].id}; bestV = good[i].v; }
    for (std::size_t j = i + 1; j < good.size(); j++)
      if (good[i].cost + good[j].cost <= gold && good[i].v + good[j].v > bestV) { best = {good[i].id, good[j].id}; bestV = good[i].v + good[j].v; }
  }
  return best;
}
/** The shop tip for a buy_now result (as buyTipOf). */
Val buy_tip_of(const Val& buy) {
  Val tip = Val::obj({{"rank", Val(2)}, {"kind", Val("buy")}, {"item", buy.get("id")}});
  const Val also = buy.get("also");
  if (also.truthy()) tip.set("item2", also.get("id"));
  tip.set("text", Val(buy.get("whole").truthy() ? "Your gold buys " + sv(buy.get("name")) + " now."
                      : also.truthy() ? "Buy " + sv(buy.get("name")) + " and " + sv(also.get("name")) + " now (" +
                                            js::num_str(js::coalesce(buy.get("cost"), Val(0)).num() + also.get("cost").num()) + " gold) toward it."
                      : "Buy " + sv(buy.get("name")) + " now (" + sv(buy.get("cost")) + " gold) toward it."));
  return tip;
}
/** A new Named: { name, icon } */
Val named(const Val& name, const std::string& icon) { return Val::obj({{"name", name}, {"icon", Val(icon)}}); }
/** s.replace(/\.$/, "") */
std::string drop_dot(std::string s) {
  if (!s.empty() && s.back() == '.') s.pop_back();
  return s;
}

/** A Set or Map keyed by object reference (Set<Named>, Map<Named, V>), in insertion order. */
struct RefSet {
  Arr order;
  void add(const Val& x) { if (!ref_in(order, x)) order.push_back(x); }
  bool has(const Val& x) const { return ref_in(order, x); }
  size_t size() const { return order.size(); }
};
template <class V>
struct RefMap {
  std::vector<std::pair<Val, V>> order;
  const V* find(const Val& x) const {
    for (const auto& p : order) if (same(p.first, x)) return &p.second;
    return nullptr;
  }
  bool has(const Val& x) const { return find(x) != nullptr; }
  void set(const Val& x, V v) {
    for (auto& p : order) if (same(p.first, x)) { p.second = std::move(v); return; }
    order.emplace_back(x, std::move(v));
  }
  void erase(const Val& x) {
    for (size_t i = 0; i < order.size(); ++i) if (same(order[i].first, x)) { order.erase(order.begin() + static_cast<std::ptrdiff_t>(i)); return; }
  }
  size_t size() const { return order.size(); }
};

struct Rushed {
  Val item;
  double by;
  bool sim;
};
struct Converted {
  Val item;
  double by;
  Val does;
  Val at;  // undefined unless augmentOpens set it
  bool late = false;  // converterLater: after the core, not simulator-timed
  bool projected = false;  // augmentOpens entry without real holders (wide_opens.py)
  Val was;  // the planned item an augmentOpens entry replaced in place (nextAlts)
};

// ---------------------------------------------------------------------------------------------------------------

struct PlanRun {
  // PlanInput
  Val champ0, k, picks, fit, game, whyData, profiles;
  Ids taken;
  bool lucky = false;
  std::string gchamp;  // game.champ
  std::string gkey;    // champKey(game.champ)
  Val baseStyle;       // the style of the build the path comes from
  Ids gitems;          // game.items

  std::string penWhy;
  ItemRules rules0, rules;
  NumMap<std::shared_ptr<NumSet>> partsMemo;
  std::optional<double> stacking;
  mutable StrSet used;  // applied() from const helpers (buildMagic inside kitFit)

  Val alt, champ1, arch, route, champ2, augSkill, champ3, champ4, champ;
  ItemSet owned;
  bool magicKit = false;
  StrMap<std::string> dead;
  bool sealed = false;
  NumSet bootIds;
  /** headlinerSwap: La Ilusion's anti-shield items (situ -> swap_list). */
  NumSet hlSwap;
  Val slotRows;  // null or an array of {slot, it, alts}
  Val forced = Val(nullptr);
  // augmentRush: an item ownedReplan would count as evidence for the other damage type once bought (of the other type than
  // the path's lists read: off them, or on them outside the core), so a rush never makes buying Next switch the build
  std::function<bool(double)> pivotItem;

  // crit cap
  double critNow = 0;
  bool ahead = false;
  int fourthOk = -1;  // critFourthData: -1 not at 100% crit or rule off, 0 data doesn't back a 4th crit item, 1 it does
  Val overcapTable;

  Arr baseList;
  NumSet planned;  // the path as planned, before the items you own take slots in it (TS `planned`)
  Val picked;
  std::string followStyle;  // the style key of the build the path follows (swapsInPath's style slot)
  Arr build;
  double coreLen = 0;

  std::vector<Rushed> rushed;
  std::vector<Converted> converted;
  std::vector<Converted> adopted;  // holderItems: built, not rushed (kept apart from converted, which goes to the front of Next)
  // Weapon of Destiny's item when destiny_core added it to the path (kept in the path like a rush)
  Val destined;
  bool hasDestined = false;
  NumSet ownIds;
  bool noMana = false, melee = false;
  NumSet boughtIds;
  NumMap<double> ownGames;

  RefMap<std::string> questAt;
  NumSet questLive;

  bool hasBoots = false;
  Arr next;
  double finished = 0;
  std::vector<Val> timing;  // {item, because}
  RefSet softTimed;  // timing from augmentShift alone: pen timing (lateBuys, penSecond) overrides it
  RefMap<double> convSlot;
  RefMap<std::string> beatsWhy;
  Val bootsNow, bootsWas;  // augmentCloseCall: the pair it planned and the one it replaced
  RefMap<std::string> convWhy;
  RefMap<std::string> typeWhy;
  NumMap<std::string> upgraded;
  int stack = -1;
  bool nearCap = false;
  Val haste;
  NumSet pathIds0;
  Val penNow = Val(nullptr);
  NumMap<double> order;

  Arr coreItems, rest, path;
  NumMap<Val> displaced;
  double first = 0;

  NumSet inPath;
  Arr all;
  Arr lit;
  Arr open;
  Arr swaps;
  Arr pointers;
  RefMap<std::string> swapAt;
  // swap_list's claimed set and candidate order, which full_build_swap reuses (TS: one scope)
  RefMap<std::string> heldWhy;  // heldOffPath's reason line, by path item
  RefSet swapClaimed;
  Arr swapOrdered;
  // fullBuildSwap: the lit counter that takes an owned item's place, the item sold and 70% of its price
  bool fullSwap = false;
  Val fullSwapItem, fullSwapSold;
  double fullSwapRefund = 0;
  std::vector<std::string> why;
  Arr tips;
  /** the anti-heal flag the buy tip used (fullBuildShop re-asks buy_now with less gold) */
  bool buy_anti = false;
  Val styleOrder;
  Val sp;

  explicit PlanRun(const Val& input) {
    // const { champ: champ0, kinds: k, picks, fit, game, taken, lucky, why: whyData, profiles } = input
    champ0 = input.get("champ");
    k = input.get("kinds");
    picks = input.get("picks");
    fit = input.get("fit");
    game = input.get("game");
    taken = ids(input.get("taken"));
    lucky = input.get("lucky").truthy();
    whyData = input.get("why");
    profiles = input.get("profiles");
    gchamp = sv(game.get("champ"));
    gkey = champ_key(gchamp);
    gitems = ids(game.get("items"));
  }
  PlanRun(const PlanRun&) = delete;
  PlanRun& operator=(const PlanRun&) = delete;

  void applied(const std::string& r) const { used.add(r); }
  /** k?.recipes[id] */
  Val recipe(double id) const { return k.get("recipes").get(id); }
  /** k?.recipes[id]?.[1] ?? 0 */
  double cost(double id) const { return recipe(id).get(1).num_or(0); }
  /** sellValue: the shop's sell price where k.sells lists one, else 70% of the cost */
  double sell_value(double id) const {
    const Val v = k.get("sells").get(id);
    return v.is_num() ? v.num() : js::math_round(cost(id) * 0.7);
  }
  /** k.items[String(id)] ?? [] */
  Val tags(double id) const { return js::coalesce(k.get("items").get(id), Val::arr()); }
  bool tag(double i, std::string_view t) const { return has_str(tags(i), t); }
  /** tag(i, "ap") && !tag(i, "ad") ? "ap" : tag(i, "ad") && !tag(i, "ap") ? "ad" : "" (the TS's pure / pureOf / pureQ
   *  and kitFit's p, whichever order they test in: the two cases exclude each other) */
  std::string pure(double i) const {
    const Val t = tags(i);
    const bool ap = has_str(t, "ap"), ad = has_str(t, "ad");
    return ap && !ad ? "ap" : ad && !ap ? "ad" : "";
  }
  /** critTypeOff: a crit item's replacement of the other damage type (both typed, different) */
  bool crit_type_off(double alt, double critItem) const {
    const std::string a = pure(alt), c = pure(critItem);
    return !a.empty() && !c.empty() && a != c;
  }
  /** critBlocked: past 100% live crit, a crit item the crit passes would swap out (off the overcap table, or one the
   *  table swaps on it) */
  bool crit_blocked(double i) const {
    if (!(critNow >= 0.995 && fourthOk != 1 && rule("critCap") && !CRIT_CONVERTERS().has(gkey)) || !tag(i, "crit")) return false;
    if (overcapTable.truthy() && fourthOk != 0) {
      const Val v = overcapTable.get(i);
      if (v.truthy() && v.get(1).num() <= 0) return false;
    }
    return true;
  }
  /** (Object.entries(k.champions).find(([a]) => champKey(a) === champKey(game.champ))?.[1] ?? 0.5) > 0.5 */
  bool champ_magic() const {
    Val v;
    for (const auto& [a, x] : k.get("champions").entries())
      if (champ_key(a) == gkey) { v = x; break; }
    return js::coalesce(v, Val(0.5)).num() > 0.5;
  }
  /** buildMagic(list = build): more AP-only than AD-only legendaries in the list, else the champion's share */
  bool build_magic(const Arr& list) const {
    const bool cm = champ_magic();
    if (!k.truthy() || !rule("buildMagic")) return cm;
    NumSet seen;
    double ap = 0, ad = 0;
    for (const Val& it : list) {
      const double i = owned_id(iid(it));
      if (seen.has(i)) continue;
      seen.add(i);
      if (!(cost(i) >= 2000 && !bootIds.has(i))) continue;
      if (tag(i, "ap") && !tag(i, "ad")) ap++;
      if (tag(i, "ad") && !tag(i, "ap")) ad++;
    }
    if (ap == ad) return cm;
    if ((ap > ad) != cm) applied("buildMagic");
    return ap > ad;
  }
  bool build_magic() const { return build_magic(build); }
  bool taken_has(double a) const { return includes(taken, a); }
  bool taken_has(const Val& a) const { return a.is_num() && includes(taken, a.n); }
  bool any_taken(const NumSet& s) const {
    for (double a : taken) if (s.has(a)) return true;
    return false;
  }
  std::string aug_name(double id) const {
    // picks?.augments[id]?.[0] ?? `#${id}`
    const Val n = picks.get("augments").get(id).get(0);
    return n.nullish() ? "#" + js::num_str(id) : sv(n);
  }

  // ---- partsOf and the plan's own clash rule ----
  const NumSet& parts_of(double id) {
    const double b0 = owned_id(id);
    if (auto* got = partsMemo.find(b0)) return **got;
    auto got = std::make_shared<NumSet>();
    partsMemo.set(b0, got);
    walk_parts(*got, b0);
    return *got;
  }
  void walk_parts(NumSet& got, double x) {
    const Val list = recipe(x).get(2);
    for (const Val& c : each(list)) {
      const double oc = owned_id(c.num());
      if (!got.has(oc)) {
        got.add(oc);
        walk_parts(got, oc);
      }
    }
  }
  bool clash(double a, double b) {
    return !(TEAR_ITEMS.has(owned_id(a)) && TEAR_ITEMS.has(owned_id(b)) && owned_id(a) != owned_id(b)) && !parts_of(a).has(owned_id(b)) &&
           !parts_of(b).has(owned_id(a)) && rules0.clash(a, b);
  }
  bool clash_any(const Ids& with, double id) {
    for (double o : with) if (rules.clash(o, id)) return true;
    return false;
  }

  // ---- closures shared by several blocks ----
  /** tagsOf(it) = (it?.icon && k?.items[String(itemId(it.icon))]) || [] */
  Val tags_of(const Val& it) const {
    const Val icon = it.get("icon");
    if (!icon.truthy()) return Val::arr();
    const Val t = k.get("items").get(iid(it));
    return t.truthy() ? t : Val::arr();
  }
  bool ad_crit(const Val& it) const { return has_str(tags_of(it), "crit") && !has_str(tags_of(it), "ap"); }
  bool dead_kind(const Val& tagsv) const {
    for (const Val& t : each(tagsv)) if (t.is_str() && dead.has(t.str())) return true;
    return false;
  }
  void applied_dead() {
    for (const auto& kv : dead) applied(kv.second);
  }
  bool ult_gated(const Val& it) const {
    return sealed && it.get("icon").truthy() && !owned.has(iid(it)) && dead_kind(tags_of(it));
  }
  // an item a held augment opens on this champion (augmentOpens); opensType: a projected one of a damage type the
  // champion's build has none of only with a converter (ADAPt, escAPADe)
  static std::string pure_type(const Val& t) {
    return has_str(t, "ad") && !has_str(t, "ap") ? "ad" : has_str(t, "ap") && !has_str(t, "ad") ? "ap" : "";
  }
  Val open_of(double a) {
    const Val o = rule("augmentOpens") ? AUGMENT_OPENS().get(a).get(gkey) : Val();
    if (!o.truthy()) return o;
    // not restrictive (Nico 2026-12-04): a %-health item still opens when this game's enemy team passes its health
    // breakpoint (hpCounters' cut), the case the simulator's opening is about
    auto hp_case = [&]() { return rule("hpCounters") && HP_ITEMS.has(o.get("item").num()) && tanky(); };
    if (rule("opensType") && o.get("projected").truthy() && !TO_AP.has(a) && !TO_AD.has(a)) {
      const std::string p = pure_type(tags(o.get("item").num()));
      if (!p.empty()) {
        Arr l;
        append(l, champ0.get("items"));
        append(l, champ0.get("rest"));
        append(l, champ0.get("full"));
        bool fits = false;
        for (const Val& it : l)
          if (it.get("icon").truthy() && pure_type(tags(iid(it))) == p) { fits = true; break; }
        if (!fits && !hp_case()) { applied("opensType"); return Val(); }
      }
    }
    // opensRealGate: a simulator-only opening gives way where the champion's real games clearly favour the item it was
    // measured against; Nico's own calls stay. A tanky enemy team lifts only the second test, not holders who say no
    if (rule("opensRealGate") && !o.get("nico").truthy()) {
      static const Val HO = data("holder-opens").get("augments");
      const Val said = HO.get(a).get(gkey);
      const double v = said.is_undef() ? 0 : said.num();
      if (v == -1 || (v != 1 && o.get("projected").truthy() && !hp_case() && score_beats(gchamp, o.get("vs").num(), o.get("item").num(), 0))) { applied("opensRealGate"); return Val(); }
    }
    return o;
  }
  int tankyMemo = -1;
  bool tanky() {
    if (tankyMemo < 0) {
      const auto st = enemy_stats(js::coalesce(game.get("enemies"), Val::arr()));
      tankyMemo = st && js::math_round(st->got[0]) >= js::math_round(st->usual[0] * data("breakpoints").get("cut").get("hp").num()) ? 1 : 0;
    }
    return tankyMemo == 1;
  }
  bool opens(double i) {
    for (double a : taken) {
      const Val o = open_of(a);
      if (!o.truthy()) continue;
      // [o.item, ...o.alts].includes(ownedId(i))
      Arr c{o.get("item")};
      append(c, o.get("alts"));
      if (val_includes(Val(std::move(c)), owned_id(i))) return true;
    }
    return false;
  }
  bool aug_pulled(double i) {
    const double id = owned_id(i);
    for (double a : taken) {
      const Val o = open_of(a);
      if (!o.truthy()) continue;
      // [o.item, ...o.alts].includes(id)
      Arr c{o.get("item")};
      append(c, o.get("alts"));
      if (val_includes(Val(std::move(c)), id)) return true;
    }
    if (rule("destinyFirst") && includes(taken, WEAPON_OF_DESTINY) && champ0.get("destiny").truthy() && iid(champ0.get("destiny")) == id) return true;
    for (double a : taken) {
      const Ids* q = quest_items(a);
      if (q && includes(*q, id)) return true;
      const auto qr = quest_reward(a);
      if (qr && *qr == id) return true;
      if (rule("converterItems")) {
        const Val cv = CONVERTERS().get(a);
        if (cv.get("on").truthy() && val_includes(cv.get("items"), id)) return true;
      }
      if (rule("leanIn")) {
        const Val l = LEAN_IN().get(a);
        if (l.get("scaling").truthy() && val_includes(l.get("items"), id)) return true;
      }
      if (rule("augmentItems"))
        for (const Val& x : each(AUGMENT_ITEMS()))
          if (num_eq(x.get("augment"), a) && owned_id(x.get("item").num()) == id) return true;
    }
    return rule("augmentShift") && !taken.empty() && shift_of(taken, id).build >= SHIFT_SWAP_MIN;
  }
  bool needs_mana(double i) const {
    // (k?.recipes[ownedId(i)]?.[2] ?? []).includes(TEAR_OF_THE_GODDESS)
    return val_includes(recipe(owned_id(i)).get(2), TEAR_OF_THE_GODDESS);
  }
  bool kit_fit(double i, bool realOk = true) const {
    if (!rule("kitFit") || !k.truthy()) return true;
    const Val t = tags(i);
    if (noMana && needs_mana(i)) return false;
    if (ownIds.has(owned_id(i))) return true;
    if (noMana && has_str(t, "mana")) return false;
    if (melee && has_str(t, "ranged")) return false;
    // augmentRealGate (3): where the champion's real games have a row for the item, they decide (not with a converter held)
    if (rule("augmentRealGate") && realOk && !picked.get("style").truthy()) {
      bool conv = false;
      for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a) || CONVERTERS().get(a).truthy()) { conv = true; break; }
      // nor for an augment's confirmed pair item (Steel Your Heart -> Heartsteel): the augment is why it's bought
      for (const Val& x : each(AUGMENT_ITEMS()))
        if (x.get("rate").num() >= KIT_PAIR_RATE && x.get("rate").num() - x.get("base").num() >= KIT_PAIR_LIFT && taken_has(x.get("augment")) &&
            owned_id(x.get("item").num()) == owned_id(i)) { conv = true; break; }
      if (!conv) {
        const auto r = item_score(gkey, i);
        if (r) return r->first + 2 * r->second >= 0;
      }
    }
    const Val cs = js::coalesce(champ0.get("critShare"), champ0.get("styleShare").get("crit"));
    const bool onhitFit = has_str(t, "onhit") && champ0.get("styleShare").get("onhit").num_or(0) >= TYPE_MIN;
    if (has_str(t, "crit") && !cs.is_undef() && cs.num() < TYPE_MIN && !onhitFit && !any_taken(CRIT_AUGMENTS)) return false;
    const bool ap = has_str(t, "ap"), ad = has_str(t, "ad");
    const std::string p = ap && !ad ? "ap" : ad && !ap ? "ad" : "";
    if (p.empty()) {
      for (const Val& x : each(AUGMENT_ITEMS()))
        if (x.get("rate").num() >= KIT_PAIR_RATE && x.get("rate").num() - x.get("base").num() >= KIT_PAIR_LIFT && taken_has(x.get("augment")) &&
            owned_id(x.get("item").num()) == owned_id(i))
          return true;
      return false;
    }
    for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a)) return true;
    const std::string& e = p;
    const Val share = champ0.get("typeShare").get(e);
    if (!share.is_undef()) return share.num() >= TYPE_MIN;
    const bool magic = build_magic();
    return e == (magic ? "ap" : "ad");
  }
  /** convRow(a, i) */
  Val conv_row(double a, double i) const {
    return rule("converterTiming") ? CONVERTER_TIMING().get(a).get(gkey).get(i) : Val();
  }
  /** convPays(a, i): number | false | undefined */
  Val conv_pays(double a, double i) {
    const Val r = conv_row(a, i);
    if (!r.truthy()) return Val();
    if (rule("simKitShort") && SIM_KIT_SHORT().has(gkey) && !ownIds.has(owned_id(i))) {
      applied("simKitShort");
      return Val(false);
    }
    const Val slot = r.get("slot"), gain = r.get("gain");
    return !slot.is_null() && (gain.is_null() || gain.num() >= sim_gain_bar(r.get("se"))) ? slot : Val(false);
  }
  bool own_rush(double a, double i) const {
    if (!rule("ownAugmentRush") || ownIds.has(owned_id(i)) || boughtIds.has(owned_id(i))) return true;
    const Ids* up = UPGRADES().find(a);
    if (up && includes(*up, i)) return true;
    const Ids* q = quest_items(a);
    if (q && includes(*q, i)) return true;
    const auto qr = quest_reward(a);
    return qr && *qr == i;
  }
  /** [...build.keys()].slice(0, coreLen).reverse().find((x) => !owned && !boots && !claimed) */
  std::optional<size_t> last_core_free(const RefSet& claimed) const {
    const size_t end = rel_index(coreLen, build.size());
    for (size_t x = end; x-- > 0;) {
      const double id = iid(build[x]);
      if (!owned.has(id) && !bootIds.has(id) && !claimed.has(build[x])) return x;
    }
    return std::nullopt;
  }
  RefSet claimed_items() const {
    RefSet c;
    for (const auto& r : rushed) c.add(r.item);
    for (const auto& r : converted) c.add(r.item);
    return c;
  }
  /** build.splice(Math.min(coreLen, build.length), 0, it) */
  void insert_after_core(const Val& it) { insert_at(build, std::min(coreLen, static_cast<double>(build.size())), it); }
  /** const [moved] = build.splice(j, 1, it); build.splice(Math.min(coreLen, build.length), 0, moved) */
  void swap_out(size_t j, const Val& it) {
    Arr moved = splice(build, static_cast<double>(j), 1, Arr{it});
    insert_after_core(moved.empty() ? Val() : moved[0]);
  }
  bool is_owned(const Val& it) const {
    const double id = iid(it);
    return owned.has(id) || (hasBoots && bootIds.has(id));
  }
  bool timed_item(const Val& it) const {
    for (const Val& t : timing) if (same(t.get("item"), it)) return true;
    return false;
  }
  bool hard_timed(const Val& it) const {
    for (const Val& t : timing) if (same(t.get("item"), it) && !softTimed.has(it)) return true;
    return false;
  }
  bool any_hard_timing() const {
    for (const Val& t : timing) if (!softTimed.has(t.get("item"))) return true;
    return false;
  }
  void front(double idx, const std::string& because) {
    if (idx <= 0) {
      if (idx == 0) timing.push_back(Val::obj({{"item", next.empty() ? Val() : next[0]}, {"because", Val(because)}}));
      return;
    }
    const size_t ix = static_cast<size_t>(idx);
    const Val it = ix < next.size() ? next[ix] : Val();
    timing.push_back(Val::obj({{"item", it}, {"because", Val(because)}}));
    Arr n2{it};
    for (size_t i = 0; i < next.size(); ++i) if (i != ix) n2.push_back(next[i]);
    next = std::move(n2);
  }
  bool is_pen(const Val& it) const { return !penWhy.empty() && num_eq(penNow.get("id"), owned_id(iid(it))); }
  /** reason(it) = all.find((x) => itemId(x.icon) === itemId(it.icon) && x.why) */
  Val reason(const Val& it) const {
    const double id = iid(it);
    for (const Val& x : all) if (iid(x) == id && x.get("why").truthy()) return x;
    return Val();
  }
  /** order.get(itemId(it.icon)) ?? Infinity */
  double order_at(const Val& it) const {
    const double* p = order.find(iid(it));
    return p ? *p : INF;
  }
  /** path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y)) */
  template <class F>
  Arr open_sorted(F at) const {
    Arr out;
    for (const Val& it : path) if (!is_owned(it)) out.push_back(it);
    js::sort_by(out, [&](const Val& x, const Val& y) { return or_num(at(x) - at(y), ref_index(path, x) - ref_index(path, y)); });
    return out;
  }
  /** slotName(i) = ord(slotRows?.[i]?.slot ?? first + i) */
  std::string slot_name(double i) const { return ord(slotRows.get(i).get("slot").num_or(first + i)); }

  // ---- the blocks, in the TS order ----
  void setup();
  void owned_replan();
  void note_planned();
  void owned_off_path();
  void crit_cap();
  void crit_cap_path();
  void path_once();
  void pick();
  void sealed_build();
  void crit_overcap();
  void stick_to_type();
  void prep_rush();
  void augment_rush();
  void converters();
  void holder_items();
  void destiny_core();
  void quests();
  void converter_beats();
  NumSet niche_signals();
  void augment_close_calls();
  void drop_clashes();
  void next_order();
  void next_timing();
  void next_moves();
  void make_path();
  void path_order();
  void owned_in_path();
  void role_pairs();
  void ally_attackers();
  void first_buys();
  void tear_and_bought();
  void situ();
  Val target(double id, const RefSet& taken0, bool aug = false);
  void swap_list();
  void swaps_in_path();
  std::string counter_now(double id);
  void full_build_swap();
  Val situational_without(const ItemSet& skip);
  void held_off_path();
  double held_gold(double id);
  bool holds_part();
  double held_pick(double most, const std::function<bool(double)>& ok, const std::function<bool(double)>& first);
  double paidItem = 0;  // the item whose parts switched the build (paidEvidence)
  void held_part_sticky();
  void gold_over_boots();
  std::string why_of(const Val& it, size_t i);
  void tips_part();
  void shop_tips();
  std::optional<double> fullSell;  // inventory full: what to sell so the next item fits
  double sellRefund = 0;           // 70% of its price
  Ids heldNow;                     // the inventory once that is sold
  void sell_mismatch();
  Val result();
};

// ---------------------------------------------------------------------------------------------------------------
// Weapon of Destiny against the enemy team (TS destinyContext / destinyFor, RULES.destinyEnemy)

/** The enemy shifts the Weapon of Destiny simulator test ran and the size of each (TS DESTINY_SHIFTS, same order). */
const std::array<std::pair<const char*, double>, 8> DESTINY_SHIFTS{{{"armor_up", 0.4}, {"armor_down", 0.25}, {"mr_up", 0.4},
                                                                    {"mr_down", 0.25}, {"hp_up", 0.3}, {"phys_up", 0.25},
                                                                    {"phys_down", 0.25}, {"antiheal", 1}}};
double destiny_size(std::string_view s) {
  for (const auto& [n, v] : DESTINY_SHIFTS) if (s == n) return v;
  return 1;
}

/** destinyContext(): how far the enemy team is along each tested shift, 0 to 1 (unset = 0). */
StrMap<double> destiny_context(const Val& game, double magic_usual, const Val& k) {
  // Math.max(0, Math.min(1, z)): NaN stays NaN (std::min/max would turn it into 1)
  auto cap = [](double z) { return z != z ? z : std::max(0.0, std::min(1.0, z)); };
  const Val enemies = js::coalesce(game.get("enemies"), Val::arr());
  StrMap<double> at;
  const auto st = enemy_stats(enemies, js::coalesce(game.get("level"), Val(18)).num());
  if (st) {
    const double q0 = st->got[0] / st->usual[0], q1 = st->got[1] / st->usual[1], q2 = st->got[2] / st->usual[2];
    at.set("hp_up", cap((q0 - 1) / destiny_size("hp_up")));
    at.set("armor_up", cap((q1 - 1) / destiny_size("armor_up")));
    at.set("armor_down", cap((1 - q1) / destiny_size("armor_down")));
    at.set("mr_up", cap((q2 - 1) / destiny_size("mr_up")));
    at.set("mr_down", cap((1 - q2) / destiny_size("mr_down")));
  }
  const Val magic = k.truthy() ? enemy_magic(k, enemies) : Val(nullptr);
  if (!magic.nullish()) {
    at.set("phys_up", cap((magic_usual - magic.num()) / destiny_size("phys_up")));
    at.set("phys_down", cap((magic.num() - magic_usual) / destiny_size("phys_down")));
  }
  bool anti = false;
  for (const Val& e : each(enemies)) {
    for (const Val& i : each(e.get("items"))) if (ANTI_HEAL.has(base(i.num()))) { anti = true; break; }
    if (anti) break;
  }
  if (anti) at.set("antiheal", 1);
  return at;
}

/** destinyFor(): the champion with its Weapon of Destiny item picked for this game's enemy team. */
Val destiny_for(const Val& champ, const Val& game, const Ids& taken, const Val& k, const std::function<void(const std::string&)>& applied) {
  if (!champ.truthy()) return champ;
  const Val sim = champ.get("destinySim");
  const Val opts = sim.truthy() ? sim.get("options") : Val(nullptr);
  if (!opts.truthy() || opts.items().empty() || !rule("destinyFirst")) return champ;
  bool offered = false;
  for (const Val& o : each(game.get("offer"))) if (o.is_num() && o.n == WEAPON_OF_DESTINY) { offered = true; break; }
  if (!includes(taken, WEAPON_OF_DESTINY) && !offered) return champ;
  const StrMap<double> at = rule("destinyEnemy") ? destiny_context(game, sim.get("magic").num(), k) : StrMap<double>{};
  size_t best = 0;
  double top = -std::numeric_limits<double>::infinity();
  const auto& list = opts.items();
  for (size_t n = 0; n < list.size(); ++n) {
    const Val& o = list[n];
    double v = o.get("gain").num();
    for (const auto& [s, size] : DESTINY_SHIFTS) {
      (void)size;
      const double* a = at.find(s);
      v += (a ? *a : 0) * o.get("shift").get(s).num_or(0);
    }
    if (v > top) { top = v; best = n; }
  }
  if (best == 0) return champ;
  applied("destinyEnemy");
  return js::merge(champ, Val::obj({{"destiny", list[best].get("item")}}));
}

// ---------------------------------------------------------------------------------------------------------------

void PlanRun::setup() {
  penWhy = "";
  rules0 = item_rules(k, taken);
  // An item never clashes with its own parts (partsOf); two different Tear items can both be in the path
  rules.clash = [this](double a, double b) { return clash(a, b); };
  rules.substitute = rules0.substitute;
  for (double x0 : gitems) {
    const double x = base(x0);
    if (TEAR_ITEMS.has(x)) { stacking = x; break; }
  }
  // Weapon of Destiny's item for this game's enemy team (destinyEnemy), before anything reads champ.destiny
  champ0 = destiny_for(champ0, game, taken, k, [this](const std::string& r) { applied(r); });
  {
    const Val enemies = js::coalesce(game.get("enemies"), Val::arr());
    shift_table_for(front_count(enemies, k, fit));
  }
  bool big = false;
  for (double i : gitems) if (cost(owned_id(i)) >= 2000) { big = true; break; }
  alt = lucky && !big ? lucky_build(champ0) : Val(nullptr);
  if (alt.truthy()) applied("luckyTilt");
  if (alt.truthy() && champ0.truthy()) {
    champ1 = js::merge(champ0, alt);
    champ1.set("id", champ0.get("id"));
    champ1.set("builds", champ0.get("builds"));
    champ1.set("destiny", champ0.get("destiny"));
  } else {
    champ1 = champ0;
  }
  // AP Ashe with Archmage: the haste route for the loop augments you took (the route with the most of them), only when
  // its items reach the loop's haste (build-engine.ts).
  arch = rule("archmageRoute") && champ0.get("archmage").truthy() && taken_has(champ0.get("archmage").get("augment")) ? champ0.get("archmage")
                                                                                                                       : Val(nullptr);
  route = Val(nullptr);
  if (arch.truthy()) {
    Arr routes;
    for (const Val& r : each(arch.get("routes"))) {
      if (!r.get("reach").truthy()) continue;  // only a route whose items reach the loop's haste (Nico 2026-12-03)
      bool every = true;
      for (const Val& a : each(r.get("with"))) if (!taken_has(a)) { every = false; break; }
      if (every) routes.push_back(r);
    }
    js::sort_by(routes, [](const Val& x, const Val& y) {
      return static_cast<double>(y.get("with").get("length").num()) - static_cast<double>(x.get("with").get("length").num());
    });
    route = js::coalesce(routes.empty() ? Val() : routes[0], Val(nullptr));
  }
  if (route.truthy()) applied("archmageRoute");
  if (route.truthy() && champ1.truthy() && arch.truthy()) {
    champ2 = js::spread(champ1);
    const Arr items = route.get("items").items();
    const double n = 1 + route.get("routeLen").num();
    champ2.set("items", Val(slice(items, 0, n)));
    champ2.set("rest", Val(slice(items, n)));
    champ2.set("laterSlots", Val());
    champ2.set("skills", arch.get("skills"));
  } else {
    champ2 = champ1;
  }
  // A skill order that changes with an augment you took (Gwen with Ethereal Weapon).
  augSkill = Val();
  if (rule("augmentSkills")) {
    const Val list = champ0.get("augmentSkills");
    for (const Val& a : each(list)) if (taken_has(a.get("augment"))) { augSkill = a; break; }
  }
  if (augSkill.truthy()) applied("augmentSkills");
  if (augSkill.truthy() && champ2.truthy()) {
    champ3 = js::spread(champ2);
    champ3.set("skills", augSkill.get("skills"));
  } else {
    champ3 = champ2;
  }
  owned = ItemSet::owned(gitems);
  // A magic kit's crit build waits for a crit augment (jgCrit)
  {
    const Val phys = by_key(whyData.get("traits"), game.get("champ")).get("physical");
    magicKit = phys.is_bool() && !phys.b;
  }
  champ4 = champ3;
  if (rule("jgCrit") && k.truthy() && champ3.truthy() && magicKit && !any_taken(CRIT_AUGMENTS)) {
    const Arr items3 = champ3.get("items").items();
    bool anyCrit = false, ownCrit = false;
    for (const Val& it : items3) if (ad_crit(it)) { anyCrit = true; break; }
    for (const Val& it : items3) if (ad_crit(it) && owned.has(iid(it))) { ownCrit = true; break; }
    if (anyCrit && !ownCrit) {
      Arr others;
      for (const Val& b : each(champ3.get("builds"))) {
        if (!(b.get("items").get("length").truthy())) continue;
        bool crit = false;
        for (const Val& it : each(b.get("items"))) if (ad_crit(it)) { crit = true; break; }
        if (!crit) others.push_back(b);
      }
      js::sort_by(others, [](const Val& a, const Val& b) { return b.get("deepScore").num_or(0) - a.get("deepScore").num_or(0); });
      const Val other = others.empty() ? Val() : others[0];
      if (other.truthy()) {
        champ4 = js::merge(champ3, other);
        champ4.set("id", champ3.get("id"));
        champ4.set("builds", champ3.get("builds"));
        champ4.set("destiny", champ3.get("destiny"));
        champ4.set("skills", js::coalesce(other.get("skills"), champ3.get("skills")));
        applied("jgCrit");
      }
    }
  }
  // destinySwitch: holding Weapon of Destiny, the holders' own best Weapon of the other damage type than the path takes
  // the champion's build of the Weapon's type (its best style tab of that type), until a legendary besides it is finished
  if (rule("destinySwitch") && k.truthy() && champ4.truthy() && champ4.get("destiny").truthy() && !champ4.get("destinyReal").nullish()
      && taken_has(WEAPON_OF_DESTINY) && !taken_has(ADAPT) && owned_id(iid(champ4.get("destiny"))) == champ4.get("destinyReal").num()) {
    const double did = champ4.get("destinyReal").num();
    auto typeOf = [&](const Val& b) -> std::string {
      double ap = 0, ad = 0;
      for (const char* key : {"items", "rest"})
        for (const Val& it : each(b.get(key))) { const std::string t = pure(owned_id(iid(it))); if (t == "ap") ap++; else if (t == "ad") ad++; }
      return ap > ad ? "ap" : ad > ap ? "ad" : "";
    };
    const std::string want = pure(did);
    const Ids bootList = ids(k.get("boots"));
    bool finOther = false;
    for (double i : owned.list()) if (cost(i) >= 2000 && !includes(bootList, i) && owned_id(i) != did) { finOther = true; break; }
    const std::string cur = typeOf(champ4);
    if (!want.empty() && !cur.empty() && cur != want && !finOther) {
      Arr others;
      for (const Val& b : each(champ4.get("builds")))
        if (b.get("items").get("length").truthy() && b.get("share").num() >= TYPE_MIN && typeOf(b) == want) others.push_back(b);
      js::sort_by(others, [](const Val& a, const Val& b) { return b.get("deepScore").num_or(0) - a.get("deepScore").num_or(0); });
      if (!others.empty()) {
        const Val other = others[0];
        const Val prev = champ4;
        champ4 = js::merge(prev, other);
        champ4.set("id", prev.get("id"));
        champ4.set("builds", prev.get("builds"));
        champ4.set("destiny", prev.get("destiny"));
        champ4.set("destinyReal", prev.get("destinyReal"));
        champ4.set("skills", js::coalesce(other.get("skills"), prev.get("skills")));
        applied("destinySwitch");
      }
    }
  }
  // Back To Basics seals the ultimate (sealedUlt), Draw Your Sword makes you melee (meleeOnly)
  if (k.truthy()) dead = dead_kinds(taken);
  sealed = dead.size() > 0;
  Arr lists4;
  if (champ4.truthy()) {
    append(lists4, champ4.get("items"));
    append(lists4, champ4.get("rest"));
    append(lists4, champ4.get("full"));
    flat_key(lists4, champ4.get("laterSlots"), "items");
  }
  bool anyGated = false;
  for (const Val& it : lists4) if (ult_gated(it)) { anyGated = true; break; }
  champ = sealed && champ4.truthy() && anyGated ? without_gated(champ4, [this](const Val& it) { return ult_gated(it); }, rules) : champ4;
  if (!same(champ, champ4)) applied_dead();
  bootIds = NumSet(ids(k.get("boots")));
  slotRows = later_picks(champ, owned, rules);
  if (slotRows.truthy() && rule("itemLimits")) applied("itemLimits");
}

// Off the path (ownedReplan): evidence of the other damage type switches to the style build holding most of what you own.
void PlanRun::owned_replan() {
  if (!(rule("ownedReplan") && k.truthy() && picks.truthy())) return;
  NumSet listed;
  {
    Arr l;
    append(l, champ.get("items"));
    append(l, champ.get("rest"));
    for (const Val& r : each(slotRows)) {
      l.push_back(r.get("it"));
      append(l, r.get("alts"));
    }
    for (const Val& it : l) listed.add(owned_id(iid(it)));
  }
  const Ids ownedList = owned.list();
  Ids fin;
  for (double i : ownedList) if (cost(i) >= 2000 && !bootIds.has(i)) fin.push_back(i);
  Ids off;
  for (double i : fin) if (!listed.has(i)) off.push_back(i);
  auto magicOf = [&](const Ids& xs) {
    double ap = 0, ad = 0;
    for (double i : xs) if (tag(i, "ap") && !tag(i, "ad")) ap++;
    for (double i : xs) if (tag(i, "ad") && !tag(i, "ap")) ad++;
    return ap > ad;
  };
  Ids pathIds;
  for (double i : listed) if (cost(i) >= 2000 && !bootIds.has(i)) pathIds.push_back(i);
  const bool pathMagic = magicOf(pathIds);
  auto typed = [&](const std::string& t) {
    double n = 0;
    for (double i : pathIds) if (tag(i, t) && !tag(i, t == "ap" ? "ad" : "ap")) n++;
    return n;
  };
  const bool pathTyped = typed("ap") != typed("ad");
  const std::string want = pathMagic ? "ad" : "ap";
  Ids offTyped;
  // (not while a type converter is held: ADAPt or escAPADe makes the other type's items the plan's own)
  bool converting = false;
  for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a)) converting = true;
  // what the plan adds whatever its type stays no evidence: a held quest's items and reward, the Weapon of Destiny pick
  auto quest_pulled = [&](double i) {
    const double id = owned_id(i);
    for (double a : taken) {
      const Ids* q = quest_items(a);
      if (q && includes(*q, id)) return true;
      const auto qr = quest_reward(a);
      if (qr && *qr == id) return true;
    }
    return rule("destinyFirst") && includes(taken, WEAPON_OF_DESTINY) && champ0.get("destiny").truthy() && iid(champ0.get("destiny")) == id;
  };
  for (double i : off) if (pure(i) == want && (rule("pulledEvidence") && !converting ? !quest_pulled(i) : !aug_pulled(i))) offTyped.push_back(i);
  // ownedTypeEvidence: an item of the other type the champion's lists hold outside the core is evidence too when you own
  // it, and no longer counts for the path
  NumSet coreIds;
  for (const Val& it : each(champ.get("items"))) coreIds.add(owned_id(iid(it)));
  Ids listedTyped;
  if (rule("ownedTypeEvidence"))
    for (double i : fin) if (listed.has(i) && !coreIds.has(i) && pure(i) == want && !quest_pulled(i)) listedTyped.push_back(i);
  for (double i : listedTyped) offTyped.push_back(i);
  // paidEvidence (rule text): an item of the other type you hold most of the parts for counts like a finished one
  double paid = 0;
  if (rule("paidEvidence") && pathTyped && !converting && holds_part()) {
    double most = 0;
    for (double i : pathIds) if (!owned.has(i) && pure(i) != want) most = std::max(most, held_gold(i));
    const double i = held_pick(most, [](double) { return true; }, [&](double x) { return listed.has(x); });
    // (nor a crit item past 100% live crit: the crit passes would swap it out, critCap)
    const double raw = js::coalesce(game.get("stats"), Val::arr()).get(0).num_or(0);
    const bool capped = (raw > 2 ? raw / 100 : raw) >= 0.995 && tag(i, "crit") && !CRIT_CONVERTERS().has(gkey);
    if (i && pure(i) == want && !coreIds.has(i) && !quest_pulled(i) && !capped) paid = i;
  }
  if (paid) offTyped.push_back(paid);
  Ids switches;
  if (rule("augmentTypeSwitch"))
    for (double a : taken) {
      const Val to = TYPE_SWITCH().get(a).get("to");
      if (to.is_str() && to.str() == want && (type_switch_alone(a) || !offTyped.empty())) switches.push_back(a);
    }
  double inPath0 = 0;
  // (ownedTypeEvidence: what counts for the path is a listed item of its own type; one that fits both types counts OWNED_NEUTRAL)
  for (double i : fin)
    if (listed.has(i) && !includes(listedTyped, i)) inPath0 += !rule("ownedTypeEvidence") || !pure(i).empty() ? 1.0 : OWNED_NEUTRAL;
  const Val ownShare = champ0.get("typeShare").get(want);
  const bool typeOk = ownShare.is_undef() || ownShare.num() >= TYPE_MIN;
  if (pathTyped)
    pivotItem = [this, listed, coreIds, want, converting, quest_pulled](double i) {
      const double id = owned_id(i);
      if (pure(id) != want) return false;
      // listed outside the core: evidence once owned (ownedTypeEvidence), as above
      if (listed.has(id)) return rule("ownedTypeEvidence") && !coreIds.has(id) && !quest_pulled(i);
      return rule("pulledEvidence") && !converting ? !quest_pulled(i) : !aug_pulled(i);
    };
  if (!(pathTyped && static_cast<double>(offTyped.size() + switches.size()) > inPath0)) return;
  // a style that holds one of your off-path items fits (an augment's own item needn't be in it: it fits any style of its
  // type, `hit`). styleByType: any style of the type does once the type alone decides, counted the same way on both sides
  Ids offPlain;
  for (double i : offTyped) if (!aug_pulled(i)) offPlain.push_back(i);
  double ownOff = 0;
  for (double i : off) if (!pure(i).empty() && pure(i) != want && !quest_pulled(i)) ownOff++;
  const bool byType = rule("styleByType") && static_cast<double>(offTyped.size() + switches.size()) > inPath0 + ownOff;
  const bool magic = want == "ap";
  const Val builds = picks.get("builds");
  const auto ck = key_in(builds, gchamp);
  StrSet ownStyles;
  if (ck) for (const Val& x : each(builds.get(*ck))) ownStyles.add(sv(x.get(0)));
  struct Best {
    std::string st;
    double hit, pref;
  };
  std::optional<Best> best;
  const std::string typeSt = want == "ap" ? "ap" : "fighter";
  const bool ownOnly = rule("ownStyleBuild");
  StrSet allSt;
  for (const auto& [name, b] : js::coalesce(builds, Val::obj()).entries())
    for (const Val& x : each(b)) allSt.add(sv(x.get(0)));
  std::vector<std::string> sts;
  if (ownOnly) {
    for (const auto& x : allSt) if (ownStyles.has(x)) sts.push_back(x);
    if (!ownStyles.has(typeSt)) sts.push_back(typeSt);
  } else {
    sts = allSt.order;
  }
  for (const std::string& st : sts) {
    // only styles of the evidence's damage type
    if (style_type(st).value_or("") != want) continue;
    // a style of the champion's own counts even when the type's share is small
    if (!typeOk && !ownStyles.has(st)) continue;
    StrSet shareKeys;
    for (const char* x : STYLE_TYPE_KEYS)
      if (style_type(x).value_or("") == want) shareKeys.add(style_share(x).value_or(x));
    std::vector<Val> typeShares;
    for (const auto& x : shareKeys) typeShares.push_back(champ0.get("styleShare").get(x));
    Val stShare;
    if (ownOnly && st == typeSt && !ownStyles.has(st)) {
      bool anyDef = false;
      for (const Val& x : typeShares) if (!x.is_undef()) { anyDef = true; break; }
      if (anyDef) {
        std::vector<double> xs;
        for (const Val& x : typeShares) xs.push_back(js::coalesce(x, Val(0)).num());
        stShare = Val(js::max_of(xs));
      }
    } else {
      stShare = champ0.get("styleShare").get(style_share(st).value_or(""));
    }
    if (!stShare.is_undef() && stShare.num() < TYPE_MIN && !ownStyles.has(st)) continue;
    // ownStyleBuild: a style of the champion's own is its own build; any other is the champion's own items of the type
    Val mine;
    if (ownStyles.has(st))
      for (const Val& row : each(builds.get(ck.value_or(""))))
        if (row.get(0).is_str() && row.get(0).str() == st) { mine = row; break; }
    Build2 cb;
    if (!rule("ownStyleBuild")) cb = class_build(picks, k, st, magic, rules);
    else if (mine.truthy()) cb = std::make_pair(ids(mine.get(3)), ids(mine.get(4)));
    else {
      Want w;
      w.is_type = true;
      w.type = want;
      cb = own_build(champ0.get("bought"), picks, k, rules, w);
    }
    if (!cb) continue;
    NumSet idset;
    for (double x : cb->first) idset.add(base(x));
    for (double x : cb->second) idset.add(base(x));
    double hit = 0;
    for (double i : fin) if (idset.has(i) || (pure(i) == want && aug_pulled(i))) hit++;
    if (paid && (idset.has(paid) || (pure(paid) == want && aug_pulled(paid)))) hit++;
    const double pref = (ownStyles.has(st) ? 2 : 0) + (magic && st == "ap" ? 1 : 0);
    double offHit = 0;
    for (double i : offPlain) if (idset.has(i)) offHit++;
    if ((byType || (offHit >= std::min(1.0, static_cast<double>(offPlain.size())) && hit + static_cast<double>(switches.size()) > inPath0)) &&
        (!best || hit > best->hit || (hit == best->hit && pref > best->pref)))
      best = Best{st, hit, pref};
  }
  Arr why0;
  for (size_t n = 0; n < offTyped.size() && n < 2; ++n) why0.push_back(recipe(offTyped[n]).get(0));
  for (size_t n = 0; n < switches.size() && n < 1; ++n) {
    const double a = switches[n];
    why0.push_back(js::coalesce(picks.get("augments").get(a).get(0), TYPE_SWITCH().get(a).get("name")));
  }
  if (best) {
    forced = Val::obj({{"style", Val(best->st)}, {"magic", Val(magic)}, {"because", Val(join_vals(why0, " + "))}});
    if (ownOnly && !ownStyles.has(best->st)) forced.set("type", Val(want));
    // two finished items of the new type and none of the path's: stickToType has you on it whatever the augments say
    size_t bought = 0, same_type = 0;
    for (double i : fin) if (const std::string t = pure(i); !t.empty()) { ++bought; if (t == want) ++same_type; }
    const bool committed = bought >= 2 && same_type == bought;
    forced.set("ahead", Val(committed ? std::numeric_limits<double>::infinity() : static_cast<double>(offTyped.size() + switches.size()) - inPath0));
    if (!switches.empty()) applied("augmentTypeSwitch");
    if (paid) { paidItem = paid; applied("paidEvidence"); }
    if (ownOnly) applied("ownStyleBuild");
  }
}

// the path as planned, before the items you own take slots in it: what the app told you to buy (pickBuild's main build)
void PlanRun::note_planned() {
  Arr l;
  append(l, champ.get("items"));
  if (slotRows.truthy()) for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
  else append(l, champ.get("rest"));
  for (const Val& it : l) planned.add(owned_id(iid(it)));
}

// Finished items you own that the path doesn't list take the first later slots you haven't filled.
void PlanRun::owned_off_path() {
  if (!(slotRows.truthy() && k.truthy() && rule("ownedOffPath"))) return;
  NumSet listed;
  {
    Arr l;
    append(l, champ.get("items"));
    for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
    for (const Val& it : l) listed.add(owned_id(iid(it)));
  }
  const std::string prefix = prefix_of(champ.get("items").items());
  const Ids kboots = ids(k.get("boots"));
  Ids extra;
  for (double i : owned.list()) if (cost(i) >= 2000 && !includes(kboots, i) && !listed.has(i)) extra.push_back(i);
  for (double i : extra) {
    // an item you hold most of the parts for (HELD_OVER_BOOTS) gives way last (as plan)
    Val row, open0;
    for (const Val& r : each(slotRows)) {
      if (owned.has(iid(r.get("it")))) continue;
      if (!open0.truthy()) open0 = r;
      const NumSet& ps = parts_of(iid(r.get("it")));
      double gold = 0;
      for (double h : owned.list()) if (h != TEAR_OF_THE_GODDESS && ps.has(h)) gold += cost(h);
      if (gold < HELD_OVER_BOOTS) { row = r; break; }
    }
    if (!row.truthy()) row = open0;
    if (!row.truthy()) break;
    Arr a{row.get("it")};
    append(a, row.get("alts"));
    row.set("alts", Val(slice(a, 0, 2)));
    row.set("it", named(recipe(i).get(0), prefix + js::num_str(220000 + i) + ".png"));
    applied("ownedOffPath");
  }
  const Ids ownedList = owned.list();
  // a later pick that can't be owned with something you have gives way to its first alternative that can
  for (const Val& r : each(slotRows))
    if (!owned.has(iid(r.get("it"))) && clash_any(ownedList, iid(r.get("it")))) {
      Val alt0;
      for (const Val& x : each(r.get("alts"))) if (!clash_any(ownedList, iid(x))) { alt0 = x; break; }
      if (alt0.truthy()) r.set("it", alt0);
    }
  Arr kept;
  for (const Val& r : each(slotRows))
    if (owned.has(iid(r.get("it"))) || !clash_any(ownedList, iid(r.get("it")))) kept.push_back(r);
  slotRows = Val(std::move(kept));
}

// Crit cap (critCap): at 100%+ live crit, a crit item in a later slot gives way to a near-tied option with better synergy.
void PlanRun::crit_cap() {
  const double critRaw = js::coalesce(game.get("stats"), Val::arr()).get(0).num_or(0);
  critNow = critRaw > 2 ? critRaw / 100 : critRaw;
  ahead = rule("critCapAhead") && (any_taken(CRIT_AUGMENTS) || game.get("anvilCrit").num_or(0) > 0);
  // critFourthData: at 100%+ live crit the champion's own full builds decide (see the rule text)
  fourthOk = rule("critFourthData") && critNow >= 0.995 ? (crit_fourth_backed(gkey) ? 1 : 0) : -1;
  overcapTable = rule("critOvercapWorth") ? CRIT_OVERCAP().get(gkey) : Val();
  if (!(slotRows.truthy() && k.truthy() && rule("critCap") && !overcapTable.truthy() && fourthOk != 1 && (critNow >= 0.995 || ahead) && !CRIT_CONVERTERS().has(gkey)))
    return;
  auto isCrit = [&](const Val& it) { return has_str(tags(iid(it)), "crit"); };
  double coreCrit = 0;
  for (const Val& it : each(champ.get("items"))) if (isCrit(it) && !owned.has(iid(it))) coreCrit++;
  auto synergy = [&](const Val& it) {
    Val w;
    if (rule("whyBest")) w = why_best(iid(it), gchamp, sv(it.get("name")), taken, whyData, profiles, champ.get("typeShare")).get("kind");
    const std::string ws = w.is_str() ? w.str() : std::string();
    return (ws == "augment" ? 4 : ws == "kit" ? 2 : 0) + (isCrit(it) ? 0 : 1);
  };
  NumSet usedIds;
  {
    Arr l;
    append(l, champ.get("items"));
    for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
    for (const Val& it : l) usedIds.add(iid(it));
  }
  auto pathIds = [&]() {
    Arr l;
    append(l, champ.get("items"));
    for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
    Ids out;
    for (const Val& it : l) out.push_back(iid(it));
    return out;
  };
  const Arr rows = slotRows.items();
  for (size_t n = 0; n < rows.size(); ++n) {
    const Val& r = rows[n];
    if (owned.has(iid(r.get("it"))) || !isCrit(r.get("it"))) continue;
    double before = coreCrit;
    for (size_t m = 0; m < n; ++m) if (isCrit(rows[m].get("it")) && !owned.has(iid(rows[m].get("it")))) before++;
    const bool live = critNow >= 0.995;
    if (!live && !(ahead && critNow + 0.25 * before >= 0.995)) continue;
    // that slot's options first, then the other later slots' and the later list
    const Val ls = js::coalesce(champ.get("laterSlots"), Val::arr());
    Arr list;
    append(list, r.get("alts"));
    {
      Val own;
      for (const Val& s : each(ls)) if (same(s.get("slot"), r.get("slot"))) { own = s; break; }
      append(list, js::coalesce(own.get("items"), Val::arr()));
    }
    {
      Arr others;
      for (const Val& s : each(ls)) if (!same(s.get("slot"), r.get("slot"))) others.push_back(s);
      flat_key(list, Val(others), "items");
    }
    append(list, champ.get("later"));
    const double rid = iid(r.get("it"));
    Ids held;
    for (double i : pathIds()) if (i != rid) held.push_back(i);
    Ids ownedHeld = owned.list();
    ownedHeld.insert(ownedHeld.end(), held.begin(), held.end());
    struct Ranked {
      Val x;
      double n;
    };
    std::vector<Ranked> ranked;
    for (size_t m = 0; m < list.size(); ++m) {
      const Val& x = list[m];
      if (isCrit(x)) continue;
      const double xid = iid(x);
      size_t first0 = 0;
      for (; first0 < list.size(); ++first0) if (iid(list[first0]) == xid) break;
      if (first0 != m) continue;
      if (usedIds.has(xid)) continue;
      if (clash_any(ownedHeld, xid)) continue;
      ranked.push_back({x, static_cast<double>(ranked.size())});
    }
    js::sort_by(ranked, [&](const Ranked& a, const Ranked& b) { return or_num(synergy(b.x) - synergy(a.x), a.n - b.n); });
    const Val better = ranked.empty() ? Val() : ranked[0].x;
    if (!better.truthy()) continue;
    usedIds.erase(rid);
    usedIds.add(iid(better));
    Arr a{r.get("it")};
    for (const Val& x : each(r.get("alts"))) if (!same(x, better)) a.push_back(x);
    r.set("alts", Val(slice(a, 0, 2)));
    r.set("it", better);
    applied(live ? "critCap" : "critCapAhead");
  }
}

// Each item once (pathOnce): a later slot that repeats an earlier item takes its first option not yet in the path.
void PlanRun::path_once() {
  if (!(slotRows.truthy() && rule("pathOnce"))) return;
  NumSet seen;
  for (const Val& it : each(champ.get("items"))) seen.add(iid(it));
  Arr out;
  for (Val r : each(slotRows)) {
    Arr cands{r.get("it")};
    append(cands, r.get("alts"));
    Val pick0;
    for (const Val& x : cands) {
      const double xid = iid(x);
      if (seen.has(xid)) continue;
      bool c = false;
      for (double s : seen) if (rules.clash(s, xid)) { c = true; break; }
      if (!c) { pick0 = x; break; }
    }
    if (!pick0.truthy()) continue;
    if (!same(pick0, r.get("it"))) {
      applied("pathOnce");
      Arr a{r.get("it")};
      for (const Val& x : each(r.get("alts"))) if (!same(x, pick0)) a.push_back(x);
      Val r2 = js::spread(r);
      r2.set("it", pick0);
      r2.set("alts", Val(slice(a, 0, 2)));
      r = r2;
    }
    seen.add(iid(pick0));
    out.push_back(r);
  }
  slotRows = Val(std::move(out));
}

void PlanRun::pick() {
  {
    Arr l;
    append(l, champ.get("items"));
    if (slotRows.truthy()) for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
    else append(l, champ.get("rest"));
    baseList = uniq_by_id(l);
  }
  // the style of the build the path comes from: the champion's build tab whose core leads the same way
  for (const Val& b : each(champ.get("builds"))) {
    if (b.get("items").get(0).truthy() && champ.get("items").get(0).truthy() && iid(b.get("items").get(0)) == iid(champ.get("items").get(0))) {
      baseStyle = b.get("style");
      break;
    }
  }
  baseStyle = js::coalesce(baseStyle, Val(nullptr));
  if (rule("styleWorth") && forced.truthy() && STYLE_ITEM_POINTS * forced.get("ahead").num() + style_shift(gchamp, taken, baseStyle, js::to_string(forced.get("style"))) < 100 * HOLDER_MARGIN) {
    forced = Val(nullptr);
    used.erase("ownStyleBuild");
    applied("styleWorth");
  }
  picked = pick_build(Val(baseList), picks, k, gchamp, taken, owned, rules, forced, baseStyle, champ0.get("bought"), planned);
  // the style key of the build the path follows (swapsInPath's style slot): the switched style, else the path's own
  if (picked.get("style").truthy()) {
    const std::string shown = picked.get("style").str();
    followStyle = shown;
    for (const char* st : {"crit", "onhit", "ap", "lethality", "fighter", "tank", "enchanter"})
      if (style_name(st) == shown) { followStyle = st; break; }
  } else if (baseStyle.is_str()) {
    followStyle = baseStyle.str();
  }
  if (picked.get("style").truthy()) {
    slotRows = Val(nullptr);
    applied(picked.get("niche").truthy()                                                         ? "nicheBuilds"
            : picked.get("holder").truthy()                                                      ? "holderStyle"
            : forced.truthy() && same(picked.get("because"), forced.get("because")) ? "ownedReplan"
            : rule("augmentReplan")                                                              ? "augmentReplan"
                                                                                                 : "measuredReplan");
  }
  build = picked.get("list").items();
}

// a style re-plan's list can bring an ultimate item back (sealedUlt): it takes the next listed item instead
void PlanRun::sealed_build() {
  if (!sealed) return;
  for (long j = static_cast<long>(build.size()) - 1; j >= 0; j--) {
    if (!ult_gated(build[static_cast<size_t>(j)])) continue;
    Arr pool;
    append(pool, champ.get("full"));
    flat_key(pool, champ.get("laterSlots"), "items");
    append(pool, champ.get("rest"));
    append(pool, champ.get("later"));
    Val sub;
    for (const Val& x : pool) {
      if (!(x.get("icon").truthy() && !ult_gated(x))) continue;
      const double xid = iid(x);
      bool hit = false;
      for (const Val& b : build) if (iid(b) == xid || rules.clash(iid(b), xid)) { hit = true; break; }
      if (!hit) { sub = x; break; }
    }
    if (sub.truthy()) splice(build, static_cast<double>(j), 1, Arr{sub});
    else splice(build, static_cast<double>(j), 1);
    applied_dead();
  }
}

// Overcap when it pays (critOvercapWorth): swap the unbought crit items whose simulator swap gains most.
void PlanRun::crit_overcap() {
  if (!(overcapTable.truthy() && k.truthy() && rule("critCap") && (critNow >= 0.995 || ahead) && !CRIT_CONVERTERS().has(gkey))) return;
  auto isCrit = [&](const Val& it) { return has_str(tags(iid(it)), "crit"); };
  std::vector<size_t> open0;
  for (size_t j = 0; j < build.size(); ++j) if (!owned.has(iid(build[j])) && isCrit(build[j])) open0.push_back(j);
  double over = 0;
  for (size_t n = 0; n < open0.size(); ++n)
    if (critNow + (critNow >= 0.995 ? 0 : 0.25) * static_cast<double>(n) >= 0.995) over++;
  const std::string prefix = prefix_of(build);
  struct Sw {
    size_t j;
    Val v;
  };
  std::vector<Sw> sws;
  // critFourthData: where the champion's own full builds back a 4th crit item, the simulator's swaps wait too
  for (size_t j : fourthOk == 1 ? std::vector<size_t>{} : open0) {
    Sw s{j, overcapTable.get(iid(build[j]))};
    if (s.v.truthy() && s.v.get(1).num() > 0) sws.push_back(s);
  }
  js::sort_by(sws, [](const Sw& a, const Sw& b) { return b.v.get(1).num() - a.v.get(1).num(); });
  double done = 0;
  for (const Sw& s : sws) {
    if (done >= over) break;
    const size_t j = s.j;
    const double id = s.v.get(0).num();
    Ids idl;
    for (const Val& it : build) idl.push_back(iid(it));
    if (includes(idl, id) || owned.has(id) || !recipe(id).truthy()) continue;
    Ids with = owned.list();
    for (size_t x = 0; x < idl.size(); ++x) if (x != j) with.push_back(idl[x]);
    if (clash_any(with, id)) continue;
    const Val was = build[j];
    const Val it = named(recipe(id).get(0), prefix + js::num_str(220000 + id) + ".png");
    build[j] = it;
    // a later slot's pick swaps the same way, keeping the crit item as its option
    Val row;
    for (const Val& r : each(slotRows))
      if (same(r.get("it"), was) || iid(r.get("it")) == iid(was)) { row = r; break; }
    if (row.truthy()) {
      Arr a{was};
      for (const Val& x : each(row.get("alts"))) if (iid(x) != id) a.push_back(x);
      row.set("alts", Val(slice(a, 0, 2)));
      row.set("it", it);
    }
    done++;
    applied(critNow >= 0.995 ? "critCap" : "critCapAhead");
  }
  // critOvercapData: where the simulator keeps a crit item past 100% live crit, the champion's own real games still swap
  // it for a later non-crit option they clearly favour (clearLead), the best-scored one
  if (rule("critOvercapData") && critNow >= 0.995 && fourthOk != 1) {
    Arr list;
    flat_key(list, js::coalesce(champ.get("laterSlots"), Val::arr()), "items");
    append(list, champ.get("later"));
    for (size_t q = open0.size(); q-- > 0;) {
      if (done >= over) break;
      const size_t j = open0[q];
      const Val was = build[j];
      if (!isCrit(was)) continue;
      Ids ids, with = owned.list();
      for (size_t x = 0; x < build.size(); ++x) {
        ids.push_back(iid(build[x]));
        if (x != j) with.push_back(iid(build[x]));
      }
      Val best;
      double top = -INF;
      for (const Val& x : list) {
        if (!x.get("icon").truthy() || isCrit(x)) continue;
        const double xid = iid(x);
        if (includes(ids, xid) || owned.has(xid) || clash_any(with, xid)) continue;
        if (crit_type_off(xid, iid(was))) continue;
        // never an item the champion files as situational (its lead comes from the games that called for it)
        {
          bool sit = false;
          for (const Val& s : each(champ.get("situational"))) if (iid(s) == xid) { sit = true; break; }
          if (sit) continue;
        }
        if (fourthOk != 0 && !clear_lead(gchamp, xid, iid(was))) continue;
        const auto sc = item_score(gchamp, xid);
        if (sc && sc->first > top) { top = sc->first; best = x; }
      }
      if (!best.truthy()) continue;
      build[j] = best;
      Val row;
      for (const Val& r : each(slotRows))
        if (same(r.get("it"), was) || iid(r.get("it")) == iid(was)) { row = r; break; }
      if (row.truthy()) {
        Arr a{was};
        for (const Val& x : each(row.get("alts"))) if (iid(x) != iid(best)) a.push_back(x);
        row.set("alts", Val(slice(a, 0, 2)));
        row.set("it", best);
      }
      done++;
      applied("critOvercapData");
      if (fourthOk == 0) applied("critFourthData");
    }
  }
  if (over > done) applied("critOvercapWorth");
}

// critCapPath: the same swap for the card core's crit items, which critCap never reached; live crit only, and not on a
// re-planned style's path, whose later options are the card style's.
void PlanRun::crit_cap_path() {
  if (overcapTable.truthy() || fourthOk == 1 || picked.get("style").truthy() || !k.truthy() || !rule("critCap") || !rule("critCapPath") || critNow < 0.995 ||
      CRIT_CONVERTERS().has(gkey))
    return;
  auto isCrit = [&](const Val& it) { return has_str(tags(iid(it)), "crit"); };
  auto synergy = [&](const Val& it) {
    Val w;
    if (rule("whyBest")) w = why_best(iid(it), gchamp, sv(it.get("name")), taken, whyData, profiles, champ.get("typeShare")).get("kind");
    const std::string ws = w.is_str() ? w.str() : std::string();
    return (ws == "augment" ? 4 : ws == "kit" ? 2 : 0) + (isCrit(it) ? 0 : 1);
  };
  Arr list;
  flat_key(list, js::coalesce(champ.get("laterSlots"), Val::arr()), "items");
  append(list, champ.get("later"));
  for (size_t j = 0; j < build.size(); ++j) {
    const Val it = build[j];
    if (!it.get("icon").truthy() || owned.has(iid(it)) || !isCrit(it)) continue;
    Ids ids, with = owned.list();
    for (size_t x = 0; x < build.size(); ++x) {
      ids.push_back(iid(build[x]));
      if (x != j) with.push_back(iid(build[x]));
    }
    struct Ranked {
      Val x;
      double n;
    };
    std::vector<Ranked> ranked;
    for (size_t m = 0; m < list.size(); ++m) {
      const Val& x = list[m];
      if (!x.get("icon").truthy() || isCrit(x)) continue;
      const double xid = iid(x);
      size_t first0 = 0;
      for (; first0 < list.size(); ++first0) if (iid(list[first0]) == xid) break;
      if (first0 != m || includes(ids, xid) || owned.has(xid) || clash_any(with, xid) || crit_type_off(xid, iid(it))) continue;
      ranked.push_back({x, static_cast<double>(ranked.size())});
    }
    js::sort_by(ranked, [&](const Ranked& a, const Ranked& b) { return or_num(synergy(b.x) - synergy(a.x), a.n - b.n); });
    if (ranked.empty()) continue;
    const Val better = ranked[0].x;
    build[j] = better;
    // a later slot's pick swaps the same way, keeping the crit item as its option
    Val row;
    for (const Val& r : each(slotRows))
      if (same(r.get("it"), it) || iid(r.get("it")) == iid(it)) { row = r; break; }
    if (row.truthy()) {
      Arr a{it};
      for (const Val& x : each(row.get("alts"))) if (iid(x) != iid(better)) a.push_back(x);
      row.set("alts", Val(slice(a, 0, 2)));
      row.set("it", better);
    }
    applied("critCapPath");
  }
}

// stickToType (Nico 2026-11-30, flag review 24-31: "should stick to one path"): once two or more finished items you own
// are of one damage type and none of the other, the path's unbought items of the other type give way to the champion's
// own items of the owned type (ownBuild: its players' buys of that type, at least TYPE_MIN of them, never a pooled
// build). Exceptions (Nico): ADAPt and escAPADe convert one type into the other, and items from Pandora's Box or a
// Transmute are random, not a choice.
void PlanRun::stick_to_type() {
  if (!(rule("stickToType") && k.truthy() && picks.truthy() && !picked.get("style").truthy())) return;
  for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a) || is_transmute(a)) return;
  auto legend = [&](double i) { return cost(i) >= 2000 && !bootIds.has(i); };
  std::vector<std::string> types;
  for (double i : owned.list()) {
    if (!legend(i)) continue;
    const std::string p = pure(i);
    if (!p.empty()) types.push_back(p);
  }
  bool all = types.size() >= 2;
  for (const auto& x : types) if (x != types[0]) { all = false; break; }
  if (!all) return;
  const std::string commit = types[0];
  std::vector<size_t> wrong;
  for (size_t j = 0; j < build.size(); ++j) {
    const double id = owned_id(iid(build[j]));
    if (!owned.has(id) && legend(id) && !pure(id).empty() && pure(id) != commit) wrong.push_back(j);
  }
  if (wrong.empty()) return;
  Want w;
  w.is_type = true;
  w.type = commit;
  if (!own_build(champ0.get("bought"), picks, k, rules, w)) return;
  // only items of the champion's own build styles that hold what you own, the ones holding most of it first; a crit
  // item only when you own crit. Nothing fits: the item stays.
  struct List {
    Ids l;
    double hit;
  };
  std::vector<List> lists;
  const auto ck = key_in(picks.get("builds"), gchamp);
  if (ck)
    for (const Val& x : each(picks.get("builds").get(*ck))) {
      List e{{}, 0};
      for (const Val& i : each(x.get(3))) e.l.push_back(base(i.num()));
      for (const Val& i : each(x.get(4))) e.l.push_back(base(i.num()));
      for (double i : e.l) if (owned.has(i)) e.hit++;
      if (e.hit > 0) lists.push_back(std::move(e));
    }
  js::sort_by(lists, [](const List& x, const List& y) { return y.hit - x.hit; });
  bool critOwned = false;
  for (double i : owned.list()) if (tag(i, "crit")) { critOwned = true; break; }
  Ids cands;
  for (const List& e : lists)
    for (double c : e.l) if (legend(c) && pure(c) == commit && (critOwned || !tag(c, "crit")) && !crit_blocked(c)) cands.push_back(c);
  const std::string prefix = prefix_of(build);
  const std::string name = commit == "ap" ? "AP" : "AD";
  for (size_t j : wrong) {
    Ids idl;
    for (const Val& it : build) idl.push_back(owned_id(iid(it)));
    Ids with = owned.list();
    with.insert(with.end(), idl.begin(), idl.end());
    std::optional<double> pick;
    for (double c : cands)
      if (!includes(idl, c) && !owned.has(c) && !clash_any(with, c)) { pick = c; break; }
    if (!pick) continue;
    const double id = *pick;
    const Val was = build[j];
    const Val it = named(recipe(id).get(0), prefix + js::num_str(220000 + id) + ".png");
    Val row;
    for (const Val& r : each(slotRows))
      if (same(r.get("it"), was) || iid(r.get("it")) == iid(was)) { row = r; break; }
    if (row.truthy()) {
      Arr a{was};
      for (const Val& x : each(row.get("alts"))) if (iid(x) != id) a.push_back(x);
      row.set("alts", Val(slice(a, 0, 2)));
      row.set("it", it);
    }
    build[j] = it;
    typeWhy.set(it, "Your finished items are " + name + ": the rest stays " + name + " (its own players' " + name + " items).");
    applied("stickToType");
  }
}

void PlanRun::prep_rush() {
  coreLen = js::coalesce(picked.get("core"), Val(static_cast<double>(champ.get("items").size()))).num();
  // Kit fit (kitFit): what an augment adds must suit the champion
  {
    Arr bs{champ0};
    append(bs, champ0.get("builds"));
    for (const Val& b : bs) {
      Arr l;
      append(l, b.get("items"));
      append(l, b.get("rest"));
      append(l, b.get("full"));
      append(l, b.get("later"));
      flat_key(l, b.get("laterSlots"), "items");
      for (const Val& it : l) ownIds.add(owned_id(iid(it)));
    }
  }
  for (const Val& a : each(k.get("manaless"))) if (champ_key(sv(a)) == gkey) { noMana = true; break; }
  for (const Val& a : each(k.get("melee"))) if (champ_key(sv(a)) == gkey) { melee = true; break; }
  for (const Val& b : each(champ0.get("bought"))) boughtIds.add(owned_id(b.get(0).num()));
  for (const Val& b : each(champ0.get("bought"))) ownGames.set(owned_id(b.get(0).num()), b.get(1).num());
}

// Rush (augmentRush): an augment whose holders build one item far more AND earlier puts that item in the core.
void PlanRun::augment_rush() {
  if (!(rule("augmentRush") && k.truthy())) return;
  const std::string prefix = prefix_of(build);
  for (double a : taken) {
    struct Top {
      std::string key;
      Val v;
    };
    std::optional<Top> top;
    {
      std::vector<Top> cands;
      for (const auto& [i, v] : js::coalesce(AUGMENT_SHIFT().get(a), Val::obj()).entries()) {
        const double ni = Val(i).num_coerce();
        if (rush_pass(a, ni, v) && v.get(0).num() >= RUSH_LIFT && k.get("recipes").get(i).truthy() &&
            kit_fit(ni) && own_rush(a, ni))
          cands.push_back({i, v});
      }
      js::sort_by(cands, [](const Top& x, const Top& y) { return y.v.get(4).num() - x.v.get(4).num(); });
      if (!cands.empty()) top = cands[0];
    }
    // upgradeTiming: no data rush, but the simulator times the upgraded item earlier on this champion
    const Val timed = rule("upgradeTiming") && !top ? UPGRADE_TIMING().get(a).get(gkey) : Val();
    if (timed.truthy() && k.get("recipes").get(sv(timed.get("item"))).truthy() && kit_fit(timed.get("item").num())) {
      top = Top{sv(timed.get("item")), Val::arr()};
      applied("upgradeTiming");
    }
    if (!top) continue;
    const double id = Val(top->key).num_coerce();
    if (owned.has(id)) continue;
    {
      bool c = false;
      for (double o : owned.list()) if (o != id && rules.clash(o, id)) { c = true; break; }
      if (c) continue;
    }
    if (sealed && dead_kind(js::coalesce(k.get("items").get(top->key), Val::arr()))) continue;
    // only an item of the build's damage type unless ADAPt converts it
    const Val t = js::coalesce(k.get("items").get(top->key), Val::arr());
    double pathAp = 0, pathAd = 0;
    for (const Val& x : build) {
      const Val tx = tags(iid(x));
      if (has_str(tx, "ap") && !has_str(tx, "ad")) pathAp++;
    }
    for (const Val& x : build) {
      const Val tx = tags(iid(x));
      if (has_str(tx, "ad") && !has_str(tx, "ap")) pathAd++;
    }
    const bool wrongType = (has_str(t, "ap") && !has_str(t, "ad") && pathAd > pathAp) || (has_str(t, "ad") && !has_str(t, "ap") && pathAp > pathAd);
    // nor one that would switch the build once bought (ownedReplan reads the path's lists, alternatives too)
    const bool pivots = !picked.get("style").truthy() && pivotItem && pivotItem(id);
    if ((wrongType || pivots) && !taken_has(ADAPT)) continue;
    double at = -1;
    for (size_t j = 0; j < build.size(); ++j) if (iid(build[j]) == id) { at = static_cast<double>(j); break; }
    const Val it = at >= 0 ? build[static_cast<size_t>(at)] : named(k.get("recipes").get(top->key).get(0), prefix + js::num_str(220000 + id) + ".png");
    if (at >= 0) splice(build, at, 1);
    // it takes the last core place you haven't bought (or the one it can't be built with); boots keep theirs
    double clashAt = -1;
    for (size_t j = 0; j < build.size(); ++j)
      if (rules.clash(iid(build[j]), id) && !owned.has(iid(build[j]))) { clashAt = static_cast<double>(j); break; }
    if (clashAt >= 0) splice(build, clashAt, 1);
    else if (at < 0 && build.size() >= 6) {
      std::optional<size_t> drop;
      for (size_t j = build.size(); j-- > 0;)
        if (!owned.has(iid(build[j])) && !bootIds.has(iid(build[j]))) { drop = j; break; }
      if (drop) splice(build, static_cast<double>(*drop), 1);
    }
    double pos = coreLen - 1;
    for (size_t j = rel_index(coreLen, build.size()); j-- > 0;)
      if (!owned.has(iid(build[j])) && !bootIds.has(iid(build[j]))) { pos = static_cast<double>(j); break; }
    insert_at(build, std::min(std::max(pos, 0.0), static_cast<double>(build.size())), it);
    rushed.push_back({it, a, timed.truthy() && num_eq(timed.get("item"), Val(top->key).num_coerce())});
    applied("augmentRush");
  }
  // the path then follows this re-planned list, not the per-slot picks
  if (!rushed.empty()) slotRows = Val(nullptr);
}

// Converters (converterItems), lean-in items (leanIn) and augmentOpens.
void PlanRun::converters() {
  if (!((rule("converterItems") || rule("leanIn")) && k.truthy() && !picked.get("style").truthy())) return;
  const bool magic = build_magic();
  const bool toAp = any_taken(TO_AP), toAd = any_taken(TO_AD);
  auto fitsType = [&](double id) {
    const std::string p0 = pure(id);
    return p0.empty() || (p0 == "ap" ? magic || toAd : !magic || toAp);
  };
  const std::string prefix = prefix_of(build);
  auto lean = [&](double a) -> Val {
    const Val l = rule("leanIn") ? LEAN_IN().get(a) : Val();
    if (!l.get("scaling").truthy() || !l.get("items").get("length").truthy()) return Val();
    // an item that gives the augment's stat and the champion's damage type first
    const std::string own = magic ? "ap" : "ad";
    Arr items;
    for (const Val& i : each(l.get("items"))) if (pure(i.num()) == own) items.push_back(i);
    for (const Val& i : each(l.get("items"))) if (pure(i.num()) != own) items.push_back(i);
    auto word = [](const Val& t) -> Val {
      const std::string s = t.is_str() ? t.str() : std::string();
      if (s == "Health") return Val("health");
      if (s == "Armor") return Val("armor");
      if (s == "SpellBlock") return Val("magic resist");
      if (s == "AbilityHaste") return Val("ability haste");
      if (s == "AttackSpeed") return Val("attack speed");
      if (s == "CriticalStrike") return Val("crit");
      if (s == "Mana") return Val("mana");
      if (s == "ArmorPenetration") return Val("lethality");
      return Val();
    };
    Arr ws;
    for (const Val& t : each(l.get("kit"))) {
      const Val w = word(t);
      if (w.truthy()) ws.push_back(w);
    }
    std::string joined = join_vals(ws, " and ");
    if (joined.empty()) joined = "it";
    return Val::obj({{"name", l.get("name")},
                     {"kind", Val(join_vals(l.get("kit").items(), ", "))},
                     {"champs", Val(nullptr)},
                     {"does", Val("Scales with " + joined)},
                     {"items", Val(std::move(items))},
                     {"on", Val(true)}});
  };
  // tankConverter: a tank build takes no converter damage item its own builds don't list (rule text above)
  Val mainStyle;
  {
    Arr bs;
    append(bs, champ0.get("builds"));
    js::sort_by(bs, [](const Val& x, const Val& y) { return y.get("share").num() - x.get("share").num(); });
    if (!bs.empty()) mainStyle = bs[0].get("style");
  }
  bool tankBuild = false;
  if (rule("tankConverter")) {
    bool anyTyped = false;
    for (const Val& it : slice(build, 0, coreLen)) if (!pure(iid(it)).empty()) { anyTyped = true; break; }
    tankBuild = str_eq(mainStyle, "tank") || !anyTyped;
  }
  auto tankSkip = [&](double i) { return tankBuild && !pure(i).empty() && !ownIds.has(owned_id(i)); };
  // augmentRealGate (2): the planned next legendary, before any augment add (-1: none)
  double baseNext = -1;
  for (const Val& it : build) {
    const double i = iid(it);
    if (!owned.has(i) && !owned.has(owned_id(i)) && !bootIds.has(i) && recipe(i).get(1).num_or(0) >= 2000) { baseNext = i; break; }
  }
  for (double a : taken) {
    // (RULES.converterItems.on ? CONVERTERS[String(a)] : undefined) ?? lean(a)
    const Val c0 = rule("converterItems") ? CONVERTERS().get(a) : Val();
    const Val cv = c0.nullish() ? lean(a) : c0;
    if (!cv.get("on").truthy() || (str_eq(cv.get("champs"), "ap") && !magic) || (str_eq(cv.get("champs"), "ad") && magic)) continue;
    Ids idl;
    for (const Val& it : build) idl.push_back(iid(it));
    // already building one of its items: nothing to add
    {
      bool any = false;
      for (const Val& i : each(cv.get("items"))) if (includes(idl, i.num()) || owned.has(i.num())) { any = true; break; }
      if (any) continue;
    }
    // augmentItemsEarly: holders must build it earlier, the rush's early bar
    auto early = [&](double i) {
      if (!rule("augmentItemsEarly")) return true;
      const Val tbl = js::coalesce(js::coalesce(AUGMENT_SHIFT().get(a), AUGMENT_SHIFT().get(a + 1000)), Val::obj());
      const Val v = tbl.get(i);
      if (v.truthy() && rush_pass(a, i, v)) return true;
      // simConverterSlot: for the augments Nico chose to time by the simulator, its slot (past the noise bar) counts as early
      if (rule("simConverterSlot") && (a == ADAPT || a == NO_MANA_NO_PROBLEM) && conv_pays(a, i).is_num()) { applied("simConverterSlot"); return true; }
      // augmentRealGate (2): a lean-in augment's item that clearly leads the planned next item in real games
      if (!CONVERTERS().get(a).truthy() && baseNext >= 0 && !picked.get("style").truthy() && real_clearly_better(gkey, i, baseNext)) { applied("augmentRealGate"); return true; }
      return false;
    };
    // converterTiming: only an item the simulator says the augment re-prices on this champion (no row: as before)
    auto pays = [&](double i) {
      const Val p = conv_pays(a, i);
      return !(p.is_bool() && !p.b);
    };
    Ids with = owned.list();
    with.insert(with.end(), idl.begin(), idl.end());
    {
      bool any = false;
      for (const Val& iv : each(cv.get("items"))) {
        const double i = iv.num();
        if (recipe(i).truthy() && fitsType(i) && kit_fit(i) && tankSkip(i)) { any = true; break; }
      }
      if (any) applied("tankConverter");
    }
    std::optional<double> id;
    Ids passing;
    for (const Val& iv : each(cv.get("items"))) {
      const double i = iv.num();
      if (recipe(i).truthy() && fitsType(i) && kit_fit(i) && !tankSkip(i) && early(i) && pays(i) && !(sealed && dead_kind(tags(i))) && !clash_any(with, i)) passing.push_back(i);
    }
    // augmentItemLead: the list's first passing item gives way to another passing one with a clear real lead
    if (!passing.empty()) {
      id = lead_pick(gchamp, passing[0], passing);
      if (*id != passing[0]) applied("augmentItemLead");
    }
    {
      bool any = false;
      for (const Val& iv : each(cv.get("items"))) {
        const double i = iv.num();
        if (recipe(i).truthy() && fitsType(i) && kit_fit(i) && early(i) && !pays(i)) { any = true; break; }
      }
      if (any) applied("converterTiming");
    }
    if (!id) {
      bool any = false;
      for (const Val& iv : each(cv.get("items"))) {
        const double i = iv.num();
        if (recipe(i).truthy() && fitsType(i) && kit_fit(i) && !early(i)) { any = true; break; }
      }
      if (any) applied("augmentItemsEarly");
      // converterLater: built far more by holders, just not earlier: right after the core (rule text above)
      auto pull = [&](double i) {
        const Val tbl = js::coalesce(js::coalesce(AUGMENT_SHIFT().get(a), AUGMENT_SHIFT().get(a + 1000)), Val::obj());
        const Val v = tbl.get(i);
        return v.truthy() && v.get(4).num() >= rush_bars(a, i).build;
      };
      auto own = [&](double i) { return pure(i) == (magic ? "ap" : "ad"); };
      std::optional<double> late;
      if (rule("converterLater") && rule("augmentItemsEarly") && js::strict_eq(CONVERTERS().get(a), cv) && str_eq(cv.get("kind"), "OnHit") && magic) {
        for (const Val& iv : each(cv.get("items"))) {
          const double i = iv.num();
          if (recipe(i).truthy() && own(i) && kit_fit(i) && !tankSkip(i) && !early(i) && pull(i) && conv_row(a, i).is_undef() &&
              !(sealed && dead_kind(tags(i))) && !clash_any(with, i)) {
            late = i;
            break;
          }
        }
      }
      if (late) {
        const Val it = named(recipe(*late).get(0), prefix + js::num_str(220000 + *late) + ".png");
        const size_t pos = static_cast<size_t>(std::min(coreLen, static_cast<double>(build.size())));
        build.insert(build.begin() + static_cast<std::ptrdiff_t>(pos), it);
        // it waits for the first legendary slot after the core
        double slot = 1;
        for (const Val& x : slice(build, 0, coreLen)) if (!bootIds.has(iid(x))) slot += 1;
        converted.push_back({it, a, cv.get("does"), Val(slot), true});
        applied("converterLater");
      }
      continue;
    }
    const Val it = named(recipe(*id).get(0), prefix + js::num_str(220000 + *id) + ".png");
    // it takes the last core place you haven't bought and no other augment claimed; that item moves just past the core
    const RefSet claimed = claimed_items();
    const auto j = last_core_free(claimed);
    // converterTiming: an item the simulator times past every core legendary joins right after the core
    const Val simAt = conv_pays(a, *id);
    double coreLegs = 0;
    for (const Val& x : slice(build, 0, coreLen)) if (!bootIds.has(iid(x))) coreLegs += 1;
    if (simAt.is_num() && simAt.num() > coreLegs) {
      insert_after_core(it);
      applied("converterTiming");
    } else if (!j) {
      build.push_back(it);
    } else {
      swap_out(*j, it);
    }
    converted.push_back({it, a, cv.get("does"), Val()});
    applied(CONVERTERS().get(a).truthy() ? "converterItems" : "leanIn");
  }
  // a projected opening (wide_opens.py: simulator only, no real holders yet) says so on the card
  auto opens_does = [&](double a, const Val& o) {
    const Val d = js::coalesce(CONVERTERS().get(a).get("does"), Val("Makes this item worth buying"));
    return o.get("projected").truthy() ? Val("Projected: " + d.str()) : d;
  };
  // augmentOpens: an item a held augment opens takes the planned item's place where the simulator says it wins
  // holderTiming: the augment's real holders clearly buy this item later than other players (rule text): it waits for
  // the first slot after the core instead of the simulator's slot inside it
  auto open_at = [&](double a, double i, const Val& slot) -> std::pair<Val, bool> {
    const Val tbl = js::coalesce(js::coalesce(AUGMENT_SHIFT().get(a), AUGMENT_SHIFT().get(a + 1000)), Val::obj());
    const Val v = tbl.get(owned_id(i));
    double after = 1;
    for (const Val& x : slice(build, 0, coreLen)) if (!bootIds.has(iid(x))) after += 1;
    if (!rule("holderTiming") || !v.truthy() || v.get(5).num() > -RUSH_Z_EARLY || slot.num() >= after) return {slot, false};
    applied("holderTiming");
    return {Val(after), true};
  };
  for (double a : taken) {
    const Val o = open_of(a);
    if (!o.truthy()) continue;
    Ids idl;
    for (const Val& it : build) idl.push_back(iid(it));
    Arr cands{o.get("item")};
    append(cands, o.get("alts"));
    // already planned, but after the item it beats at this decision (augmentShift puts Critical Healing's Rite of Ruin
    // after the core): the two trade places below, so nothing drops out of the path (Nico 2026-12-04, Karma: "Rite of
    // ruin on karma was for critical healing")
    std::optional<size_t> vsAt, lateAt;
    {
      const double vsOwned = owned_id(o.get("vs").num());
      for (size_t x = 0; x < idl.size(); ++x) if (owned_id(idl[x]) == vsOwned) { vsAt = x; break; }
      for (size_t x = 0; x < idl.size(); ++x) if (idl[x] == o.get("item").num()) { lateAt = x; break; }
    }
    const bool swap = vsAt && lateAt && *lateAt > *vsAt && !owned.has(o.get("item").num()) && !owned.has(idl[*vsAt]) && !owned.has(owned_id(idl[*vsAt]));
    if (!swap) {
      bool any = false;
      for (const Val& iv : cands) if (includes(idl, iv.num()) || owned.has(iv.num())) { any = true; break; }
      if (any) continue;
    }
    // the simulator's flip is against the item it was compared with (o.vs) on the champion's usual path: a build that
    // neither plans nor owns that item is a different build (Nico 2026-11-30 flag 38: a tank Rengar with Heartsteel,
    // Unending Despair and Bloodmail got escAPADe's Nashor's Tooth, found vs The Collector)
    {
      const double ovs0 = o.get("vs").num();
      const double ovs0Owned = owned_id(ovs0);
      bool planned = false;
      for (double i : idl) if (owned_id(i) == ovs0Owned) { planned = true; break; }
      if (!planned && !owned.has(ovs0) && !owned.has(ovs0Owned)) continue;
    }
    // ...and on the items bought before it: when most finished items you own are off that path, it's a different build
    {
      NumSet usual;
      for (const char* key : {"items", "rest"})
        for (const Val& x : each(champ.get(key))) usual.add(owned_id(iid(x)));
      size_t legs = 0, off = 0;
      for (double i : owned.list()) {
        if (!bp_finished(i) || bootIds.has(i)) continue;
        ++legs;
        if (!usual.has(i)) ++off;
      }
      if (off > legs - off) continue;
    }
    if (swap) {
      const RefSet claimed = claimed_items();
      if (claimed.has(build[*vsAt])) continue;
      std::swap(build[*vsAt], build[*lateAt]);
      const auto [at, late] = open_at(a, o.get("item").num(), o.get("slot"));
      converted.push_back({build[*vsAt], a, opens_does(a, o), at, late, o.get("projected").truthy()});
      applied("augmentOpens");
      continue;
    }
    Ids with = owned.list();
    with.insert(with.end(), idl.begin(), idl.end());
    // simKitShort: the item must be one the champion's own builds list, or one another held augment converts
    auto shortItem = [&](double i) {
      if (!(rule("simKitShort") && SIM_KIT_SHORT().has(gkey) && !ownIds.has(owned_id(i)))) return false;
      for (double b : taken) {
        if (b == a) continue;
        const Val cb = CONVERTERS().get(b);
        if (!cb.get("on").truthy()) continue;
        for (const Val& x : each(cb.get("items"))) if (js::same_value_zero(x, Val(owned_id(i)))) return false;
      }
      return true;
    };
    {
      bool any = false;
      for (const Val& iv : cands) if (shortItem(iv.num())) { any = true; break; }
      if (any) applied("simKitShort");
    }
    // tankConverter: a tank build stays tank here too, unless its own builds list the item
    {
      bool any = false;
      for (const Val& iv : cands) if (recipe(iv.num()).truthy() && tankSkip(iv.num())) { any = true; break; }
      if (any) applied("tankConverter");
    }
    std::optional<double> id;
    for (const Val& iv : cands) {
      const double i = iv.num();
      if (recipe(i).truthy() && !shortItem(i) && !tankSkip(i) && !(sealed && dead_kind(tags(i))) && !clash_any(with, i)) { id = i; break; }
    }
    if (!id) continue;
    const Val it = named(recipe(*id).get(0), prefix + js::num_str(220000 + *id) + ".png");
    const RefSet claimed = claimed_items();
    // the item the simulator compared it with, when still to buy; else the last core place, as for a converter item
    const double ovs = o.get("vs").num();
    double vs = -1;
    for (size_t x = 0; x < build.size(); ++x)
      if (iid(build[x]) == ovs && !owned.has(ovs) && !claimed.has(build[x])) { vs = static_cast<double>(x); break; }
    std::optional<size_t> j;
    if (vs >= 0) j = static_cast<size_t>(vs);
    else j = last_core_free(claimed);
    // the planned item it replaces in place: the next item's first alternative (nextAlts)
    const Val was = vs >= 0 ? build[static_cast<size_t>(vs)] : Val();
    if (!j) {
      insert_after_core(it);
    } else if (vs >= 0) {
      // a later slot's pick is replaced the same way, keeping the planned item as its option (opensLaterSlot)
      Val row;
      if (rule("opensLaterSlot"))
        for (const Val& r : each(slotRows))
          if (same(r.get("it"), was) || iid(r.get("it")) == iid(was)) { row = r; break; }
      if (row.truthy()) {
        Arr al{was};
        for (const Val& x : each(row.get("alts"))) if (iid(x) != *id) al.push_back(x);
        row.set("alts", Val(slice(al, 0, 2)));
        row.set("it", it);
        applied("opensLaterSlot");
      }
      build[*j] = it;
    } else {
      swap_out(*j, it);
    }
    const auto [at, late] = open_at(a, *id, o.get("slot"));
    converted.push_back({it, a, opens_does(a, o), at, late, o.get("projected").truthy(), was});
    applied("augmentOpens");
  }
}

// holderItems: an item this champion's holders of a held augment adopt (holder-items.json) that the path lacks takes the
// place of a planned item it can't be owned with, else of the last still-to-buy item holders don't keep, at the slot its
// buyers usually buy it in.
void PlanRun::holder_items() {
  if (!(rule("holderItems") && k.truthy())) return;
  static const Val HI = data("holder-items").get("champions");
  const auto hk = key_in(HI, gchamp);
  const Val h = HI.get(hk ? *hk : std::string());
  if (!h.truthy()) return;
  bool converting = false;
  for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a)) converting = true;
  // kitFit's mana and ranged checks only: the holders' games are the rest of the evidence
  auto kit_basic = [&](double i) {
    const Val t = tags(i);
    return !rule("kitFit") || ownIds.has(owned_id(i)) || (!(noMana && (needs_mana(i) || has_str(t, "mana"))) && !(melee && has_str(t, "ranged")));
  };
  for (double a : taken) {
    // what another rule places is left to it: Weapon of Destiny's item, a converter's own items and a quest's
    if (a == WEAPON_OF_DESTINY) continue;
    const Val cv = CONVERTERS().get(a);
    const Ids* q = quest_items(a);
    auto own_item = [&](double i) {
      if (rule("converterItems") && cv.get("on").truthy())
        for (const Val& x : each(cv.get("items"))) if (x.num() == i) return true;
      return q && includes(*q, i);
    };
    for (const Val& add : each(h.get(key(a)))) {
      const double id = add.get(0).num(), share = add.get(1).num(), usual = add.get(2).num();
      const Val stays = add.get(4);
      Ids ids;
      for (size_t x = 0; x < build.size() && x < 6; ++x) ids.push_back(owned_id(iid(build[x])));
      // only an item that fits the kit and the path's damage type, unless a converter is held
      const std::string pt = pure(id);
      auto n = [&](const std::string& t) { double c = 0; for (double b : ids) if (pure(b) == t) c++; return c; };
      if (own_item(id) || !kit_basic(id) || (!converting && !pt.empty() && n(pt == "ap" ? "ad" : "ap") > n(pt))) continue;
      if (includes(ids, id) || owned.has(id) || !recipe(id).truthy() || clash_any(owned.list(), id) || (sealed && dead_kind(tags(id))) || crit_blocked(id)) continue;
      RefSet claimed = claimed_items();
      for (const auto& r : adopted) claimed.add(r.item);
      if (destined.truthy()) claimed.add(destined);
      for (const auto& it : build) if (questAt.has(it) || beatsWhy.has(it)) claimed.add(it);
      auto open = [&](size_t x) { return !owned.has(ids[x]) && !bootIds.has(ids[x]) && !claimed.has(build[x]); };
      long j = -1;
      auto kept = [&](size_t x) {
        for (const Val& v : each(stays)) if (v.num() == ids[x]) return true;
        return false;
      };
      // a planned item it can't be owned with that holders don't keep, else the last still-to-buy one they don't keep
      for (size_t x = 0; x < ids.size(); ++x) if (open(x) && rules.clash(ids[x], id) && !kept(x)) { j = static_cast<long>(x); break; }
      if (j < 0)
        for (size_t x = ids.size(); x-- > 0;) if (open(x) && !kept(x)) { j = static_cast<long>(x); break; }
      // every still-to-buy item is one holders keep, because an item you bought took its place: the one the champion's players finish least gives way if the
      // holders build this item more often than they finish that one (holderKeptSlot)
      bool boughtOver = false;  // an item you own that holders don't keep took the place
      for (size_t x = 0; x < ids.size(); ++x) if (owned.has(ids[x]) && !bootIds.has(ids[x]) && !kept(x)) { boughtOver = true; break; }
      if (j < 0 && rule("holderKeptSlot") && ids.size() >= 6 && boughtOver) {
        const double inf = std::numeric_limits<double>::infinity();
        const double games = usual > 0 ? ownGames.get_or(id, 0) / usual : 0;
        auto rate = [&](size_t x) { return ownGames.has(ids[x]) && games > 0 ? ownGames.get_or(ids[x], 0) / games : inf; };
        long least = -1;
        for (size_t x = 0; x < ids.size(); ++x) {
          if (!open(x)) continue;
          // lowest rate, ties to the later item
          if (least < 0 || rate(x) <= rate(static_cast<size_t>(least))) least = static_cast<long>(x);
        }
        if (least >= 0 && rate(static_cast<size_t>(least)) < share) { j = least; applied("holderKeptSlot"); }
      }
      if (j < 0) continue;
      bool other = false;
      for (size_t x = 0; x < ids.size(); ++x) if (static_cast<long>(x) != j && rules.clash(ids[x], id)) { other = true; break; }
      if (other) continue;
      const Val it = named(recipe(id).get(0), prefix_of(build) + js::num_str(220000 + id) + ".png");
      const Val was = build[static_cast<size_t>(j)];
      Val row;
      for (const Val& x : each(slotRows)) if (iid(x.get("it")) == iid(was)) { row = x; break; }
      if (row.truthy()) {
        Arr al{was};
        for (const Val& x : each(row.get("alts"))) if (iid(x) != id) al.push_back(x);
        row.set("alts", Val(slice(al, 0, 2)));
        row.set("it", it);
      }
      splice(build, static_cast<double>(j), 1, Arr{});
      // the legendary slot its buyers usually buy it in (as swapsInPath; else the place it takes), after the core when the
      // augment's holders clearly buy it later, never before an item you own
      const Val own = BUY_SLOT_OWN().get(gkey).get(id);
      const Val byStyle = followStyle.empty() ? Val() : BUY_SLOT_STYLE().get(followStyle).get(id);
      const Val slot = !own.is_undef() ? own : !byStyle.is_undef() ? byStyle : BUY_SLOT().get(id);
      double at = static_cast<double>(j);
      if (slot.truthy()) {
        std::vector<double> legs;
        for (size_t x = 0; x < build.size(); ++x) if (!bootIds.has(owned_id(iid(build[x])))) legs.push_back(static_cast<double>(x));
        const double ix = slot.num() - 1;
        at = ix >= 0 && ix == std::floor(ix) && ix < static_cast<double>(legs.size()) ? legs[static_cast<size_t>(ix)] : static_cast<double>(build.size());
      }
      const Val late = js::coalesce(js::coalesce(AUGMENT_SHIFT().get(a), AUGMENT_SHIFT().get(a + 1000)), Val::obj()).get(id);
      if (late.truthy() && late.get(5).num() <= -RUSH_Z_EARLY) at = std::max(at, coreLen);
      for (size_t x = 0; x < build.size(); ++x) if (owned.has(owned_id(iid(build[x])))) at = std::max(at, static_cast<double>(x + 1));
      insert_at(build, std::min(at, static_cast<double>(build.size())), it);
      const Val nm = js::coalesce(picks.get("augments").get(a).get(0), Val("#" + js::num_str(a)));
      const std::string does = js::num_str(js::math_round(share * 100)) + "% of players with " + js::to_string(nm) + " build it on this champion (" +
                               js::num_str(js::math_round(usual * 100)) + "% without)";
      adopted.push_back({it, a, Val(does), Val(), false, false, was});
      applied("holderItems");
    }
  }
}

// Weapon of Destiny's best item that the path doesn't have joins it before any legendary is finished.
void PlanRun::destiny_core() {
  if (!(rule("destinyFirst") && k.truthy() && champ.get("destiny").truthy() && taken_has(WEAPON_OF_DESTINY))) return;
  const double did = iid(champ.get("destiny"));
  double fin0 = 0;
  for (double i : owned.list()) if (cost(i) >= 2000 && !bootIds.has(i)) fin0++;
  Ids idl;
  for (const Val& it : build) idl.push_back(iid(it));
  // only an item of the path's damage type, as for a rush, unless ADAPt converts it
  double nAp = 0, nAd = 0;
  for (const Val& x : build) if (pure(iid(x)) == "ap") nAp++;
  for (const Val& x : build) if (pure(iid(x)) == "ad") nAd++;
  // TS: `did !== null` is always true (itemId gives a number)
  const bool wrongType = ((pure(did) == "ap" && nAd > nAp) || (pure(did) == "ad" && nAp > nAd)) && !taken_has(ADAPT);
  Ids with = owned.list();
  with.insert(with.end(), idl.begin(), idl.end());
  if (!fin0 && !wrongType && recipe(did).truthy() && !includes(idl, did) && !clash_any(with, did)) {
    const std::string prefix = prefix_of(build);
    const Val it = named(recipe(did).get(0), prefix + js::num_str(220000 + did) + ".png");
    const RefSet claimed = claimed_items();
    const auto j = last_core_free(claimed);
    if (!j) insert_after_core(it);
    else swap_out(*j, it);
    destined = it;
    hasDestined = true;
  }
}

// Quests (questItems): every item a taken quest augment needs joins the path once the path or your items hold one.
void PlanRun::quests() {
  if (!(rule("questItems") && k.truthy())) return;
  for (double a : taken) {
    const Ids* reqp = quest_items(a);
    if (!reqp) continue;
    const Ids req = *reqp;
    auto idOf = [](const Val& it) { return owned_id(iid(it)); };
    auto has0 = [&](double i) {
      if (owned.has(i)) return true;
      for (const Val& it : slice(build, 0, 6)) if (idOf(it) == i) return true;
      return false;
    };
    // in play once the path or your items hold one, or the augment's own pull puts one there for this kit
    {
      bool any = false;
      for (double i : req) if (has0(i) || (aug_pulled(i) && kit_fit(i))) { any = true; break; }
      if (!any) continue;
    }
    // and only on a path of their damage type, as for a rush
    double qAp = 0, qAd = 0;
    for (const Val& x : slice(build, 0, 6)) if (pure(idOf(x)) == "ap") qAp++;
    for (const Val& x : slice(build, 0, 6)) if (pure(idOf(x)) == "ad") qAd++;
    {
      bool conv = false;
      for (double x : taken) if (TO_AP.has(x) || TO_AD.has(x)) { conv = true; break; }
      if (!conv) {
        double held = 0;
        for (double i : req) if (has0(i)) held++;
        if (held * 2 < static_cast<double>(req.size())) {
          bool wrong = false;
          for (double i : req) if ((pure(i) == "ap" && qAd > qAp) || (pure(i) == "ad" && qAp > qAd)) { wrong = true; break; }
          if (wrong) continue;
        }
      }
    }
    Ids missing;
    for (double i : req) if (!has0(i)) missing.push_back(i);
    {
      bool bad = false;
      const Ids ownedList = owned.list();
      for (double i : missing)
        if (!recipe(i).truthy() || (sealed && has_str(tags(i), "ult")) || clash_any(ownedList, i)) { bad = true; break; }
      if (bad) continue;
    }
    const RefSet claimed = claimed_items();
    // the quest outranks core items, never boots, an owned item, another augment's rush or converter item, or
    // the item another held augment upgrades
    auto upgraded = [&](double id) {
      for (double b : taken) {
        if (b == a) continue;
        const Ids* u1 = UPGRADES().find(b);
        const Ids* u2 = UPGRADES().find(std::fmod(b, 1000) + 1000);
        if ((u1 && includes(*u1, id)) || (u2 && includes(*u2, id))) return true;
      }
      return false;
    };
    auto free = [&](double j) {
      const Val bj = j >= 0 && j < static_cast<double>(build.size()) ? build[static_cast<size_t>(j)] : Val();
      const double id = idOf(bj);
      return !owned.has(id) && !bootIds.has(id) && !includes(req, id) && !claimed.has(bj) && !upgraded(id);
    };
    // all of them or none: a quest left one item short pays nothing. Finished items and boots you own that the path
    // doesn't list yet take their slots later (ownedOffPath), so the set has to fit beside them
    Arr head;
    for (const Val& it : slice(build, 0, 6)) if (!includes(missing, idOf(it))) head.push_back(it);
    double off = 0;
    for (double o : owned.list()) {
      if (!(bootIds.has(o) || cost(o) >= 2000) || includes(missing, o)) continue;
      bool inHead = false;
      for (const Val& it : head) if (idOf(it) == o) { inHead = true; break; }
      if (!inHead) off++;
    }
    const double room = std::max(6 - off, 0.0);
    const size_t roomN = static_cast<size_t>(room);
    if (static_cast<double>(head.size() + missing.size()) > room) {
      double nfree = 0;
      for (const Val& it : head) if (free(ref_index(build, it))) nfree++;
      if (nfree < static_cast<double>(head.size() + missing.size()) - room) continue;
    }
    const std::string prefix = prefix_of(build);
    for (double i : missing) {
      double at0 = -1;
      for (size_t j = 0; j < build.size(); ++j) if (idOf(build[j]) == i) { at0 = static_cast<double>(j); break; }
      if (at0 >= 0) splice(build, at0, 1);
      if (slice(build, 0, room).size() >= roomN) {
        std::vector<double> back;
        for (size_t j = std::min<size_t>(roomN, build.size()); j-- > 0;) back.push_back(static_cast<double>(j));
        std::optional<double> drop;
        for (double j : back) if (j >= coreLen && free(j)) { drop = j; break; }
        if (!drop) for (double j : back) if (free(j)) { drop = j; break; }
        if (!drop) break;
        splice(build, *drop, 1);
      }
      std::vector<double> marks;
      for (size_t j = 0; j < build.size(); ++j) marks.push_back(includes(req, idOf(build[j])) ? static_cast<double>(j) : -1);
      const double last = js::max_of(marks);
      const Val it = named(recipe(i).get(0), prefix + js::num_str(220000 + i) + ".png");
      insert_at(build, std::min(last + 1, static_cast<double>(build.size())), it);
      questAt.set(it, aug_name(a) + " quest needs it");
      applied("questItems");
    }
    for (double i : req) questLive.add(i);
    if (questAt.size()) slotRows = Val(nullptr);
  }
}

// converterBeats: an item a held augment's conversion makes strictly better than a planned one of its kind takes that
// one's place. Not an item you own, and never next to something it can't be owned with.
void PlanRun::converter_beats() {
  if (!(rule("converterBeats") && k.truthy())) return;
  for (const Val& p : each(CONVERTER_BEATS())) {
    const double by = p.get("by").num(), was = p.get("replaces").num();
    if (!taken_has(p.get("augment").num()) || !recipe(by).truthy() || owned.has(was)) continue;
    if (p.has("champions")) {  // simulator tier: only these champions
      bool mine = false;
      for (const Val& c : each(p.get("champions"))) if (c.str() == gkey) { mine = true; break; }
      if (!mine) continue;
    }
    long j = -1;
    for (size_t n = 0; n < build.size(); ++n) if (owned_id(iid(build[n])) == was) { j = static_cast<long>(n); break; }
    if (j < 0) continue;
    // the item that beats it is already planned or owned: its confirmed alternates take the place, in order; with none
    // free, it stays (TS same)
    auto in_build = [&](double id) {
      for (size_t n = 0; n < build.size(); ++n) if (static_cast<long>(n) != j && owned_id(iid(build[n])) == id) return true;
      return false;
    };
    auto clashes = [&](double id) {
      for (double o : owned.list()) if (o != was && !TIER1_BOOTS.has(o) && rules.clash(o, id)) return true;
      return false;
    };
    double pick = by;
    Val pickWhy = p.has("why") ? p.get("why") : Val();
    bool havePick = !in_build(by);
    if (!havePick && p.has("alts")) for (const Val& a : each(p.get("alts"))) {
      const double ab = a.get("by").num();
      if (recipe(ab).truthy() && !in_build(ab) && !clashes(ab)) { pick = ab; pickWhy = a.get("why"); havePick = true; break; }
    }
    if (!havePick || clashes(pick)) continue;
    const Val it = named(recipe(pick).get(0), prefix_of(build) + js::num_str(220000 + pick) + ".png");
    build[static_cast<size_t>(j)] = it;
    std::string gives;
    for (const Val& g : each(p.get("givesUp"))) gives += (gives.empty() ? "" : " and ") + g.str();
    std::string cost = gives.empty() ? "" : "gives up " + gives;
    if (p.get("gold").num() > 0) cost += (cost.empty() ? "" : ", ") + std::string("costs ") + js::num_str(p.get("gold").num()) + " gold more";
    if (pickWhy.truthy()) { beatsWhy.set(it, pickWhy.str()); applied("converterBeats"); continue; }
    beatsWhy.set(it, p.get("augmentName").str() + ": " + p.get("now").str() + " instead of " + recipe(was).get(0).str() + "'s " +
                         p.get("was").str() + (cost.empty() ? "" : " (" + cost + ")") + ".");
    applied("converterBeats");
  }
}

// items, boots included, that would switch the build once bought (TS nicheSignals)
NumSet PlanRun::niche_signals() {
  NumSet signals;
  const auto ck = key_in(picks.get("builds"), gchamp);
  if (rule("nicheBuilds") && rule("nicheIntent") && ck && !ck->empty() && picks.get("builds").get(*ck).size() > 0) {
    const Val styles = picks.get("builds").get(*ck), s0 = styles.get(0);
    NumSet mainItems;
    for (int col : {2, 3, 4}) for (const auto& i : s0.get(col).items()) mainItems.add(owned_id(i.num()));
    // the path the app follows counts as the main build too (TS nicheSignals `planned`)
    for (double i : planned) mainItems.add(i);
    const Val follow = js::coalesce(baseStyle, s0.get(0));
    for (const auto& row : styles.items()) {
      if (js::to_string(row.get(0)) == js::to_string(follow)) continue;
      bool points = false;
      for (double a : taken) for (const Val& t : each(row.get(5))) if (t.num() == a) points = true;
      if (!points) continue;
      for (int col : {2, 3, 4})
        for (const auto& i : row.get(col).items()) if (!mainItems.has(owned_id(i.num()))) signals.add(owned_id(i.num()));
    }
  }
  return signals;
}

// augmentCloseCall: a planned item or pair of boots gives way to one that does clearly better with the augments you hold
void PlanRun::augment_close_calls() {
  if (!(rule("augmentCloseCall") && k.truthy() && !taken.empty() && !picked.get("style").truthy())) return;
  auto crit = [&](double i) { return has_str(tags(i), "crit"); };
  auto slotOf = [&](double i) {
    const Val own = BUY_SLOT_OWN().get(gkey).get(i);
    return !own.is_undef() ? own : BUY_SLOT().get(i);
  };
  NumSet rare;
  for (const Val& i : each(champ0.get("rareItems"))) rare.add(owned_id(i.num()));
  NumSet list;
  if (champ0.get("itemScores").is_obj())
    for (const auto& key : champ0.get("itemScores").keys()) {
      const double i = owned_id(std::stod(key));
      if (!rare.has(i)) list.add(i);
    }
  // the parts (and parts' parts) of an item (TS partsOf)
  std::function<Ids(double)> partsOf = [&](double i) {
    Ids out;
    for (const Val& p : each(recipe(i).get(2))) {
      out.push_back(p.num());
      for (double q : partsOf(p.num())) out.push_back(q);
    }
    return out;
  };
  RefSet claimed = claimed_items();
  if (destined.truthy()) claimed.add(destined);
  for (const auto& it : build) if (questAt.has(it) || beatsWhy.has(it)) claimed.add(it);
  const std::string prefix = prefix_of(build);
  const NumSet signals = niche_signals();
  // a held quest's set comes whole or not at all (questItems): never one of its items out or in here
  NumSet questSet;
  if (rule("questItems"))
    for (double a : taken) if (const auto* q = quest_items(a)) for (double i : *q) questSet.add(i);
  auto finished = [&](double i) { return bootIds.has(i) && !TIER1_BOOTS.has(i); };
  bool haveBoots = false;
  for (double i : owned.list()) if (finished(i)) haveBoots = true;
  // oneBuild (TS): the champion's players build one way
  static const Val lead = data("item-real-lead");
  const Val cid = lead.get("keys").get(gkey);
  const Val kind = cid.is_str() ? lead.get("kinds").get(cid.str()) : Val();
  double most = 0;
  if (champ0.get("styleShare").is_obj())
    for (const auto& key : champ0.get("styleShare").keys()) most = std::max(most, champ0.get("styleShare").get(key).num_or(0));
  double top = 0, second = 0;
  for (const Val& b : each(champ0.get("builds"))) {
    const double x = b.get("share").num_or(0);
    if (x > top) { second = top; top = x; } else second = std::max(second, x);
  }
  const bool oneWay = !(second > 1 - ONE_BUILD_SHARE) && kind.truthy() && kind.get(1).num() >= ONE_BUILD_SHARE && (kind.get(0).str() == "none" || most >= ONE_BUILD_SHARE);
  // resistBoots (TS): boots that only add a resist
  auto resist = [&](double i) {
    const Val t = tags(i);
    if (t.size() == 0) return false;
    for (const Val& x : each(t)) if (x.str() != "armor" && x.str() != "mr") return false;
    return true;
  };
  // what may take planned item `p`'s place, before the call (TS rivals)
  // AD, AP, both or neither (TS damage): a hybrid and a tank item are both "not pure", but not alike
  auto damage = [&](double i) { return (tag(i, "ad") ? 1 : 0) + (tag(i, "ap") ? 2 : 0); };
  auto rivals = [&](double p, const Ids& idl) {
    Ids out;
    if (finished(p)) {
      if (!haveBoots)
        for (double id : bootIds.order)
          if (finished(id) && id != p && recipe(id).truthy() && (oneWay || (resist(id) && resist(p)))) out.push_back(id);
      return out;
    }
    if (bootIds.has(p) || !(cost(p) >= 2000)) return out;
    Ids held;
    for (double x : partsOf(p)) if (owned.has(x) && cost(x) >= 1000) held.push_back(x);
    const Val was = slotOf(p);
    for (double id : list.order) {
      if (includes(idl, id) || owned.has(id) || bootIds.has(id) || questSet.has(id) || !(cost(id) >= 2000) || damage(id) != damage(p)) continue;
      const Val at = slotOf(id);
      if (!at.is_undef() && !was.is_undef() && std::fabs(at.num() - was.num()) <= 1 && std::all_of(held.begin(), held.end(), [&](double x) { return includes(partsOf(id), x); })) out.push_back(id);
    }
    return out;
  };
  for (int round = 0; round < 7; round++) {
    Ids idl;
    for (const Val& it : slice(build, 0, 6)) idl.push_back(owned_id(iid(it)));
    double crits = 0;
    for (double i : idl) if (crit(i)) crits++;
    struct Best { size_t j; double id, over, by; };
    std::optional<Best> best;
    for (size_t j = 0; j < idl.size(); ++j) {
      const double p = idl[j];
      if (owned.has(p) || questSet.has(p) || claimed.has(build[j])) continue;
      const bool pair = finished(p);
      for (double id : rivals(p, idl)) {
        if (signals.has(id)) continue;
        const auto call = augment_close_call(gkey, taken, id, p, pair, resist(id) && resist(p));
        if (!call || call->first <= 0 || (best && call->first <= best->over)) continue;
        if (!pair) {
          if (crit(id) && !crit(p) && crits >= 4) continue;
          if (!kit_fit(id) || (sealed && dead_kind(tags(id)))) continue;
          Ids with = owned.list();
          for (double x : idl) if (x != p) with.push_back(x);
          bool bad = false;
          for (double x : with) if (rules.clash(x, id) || role_pair(gkey, x, id, Val())) { bad = true; break; }
          if (bad) continue;
        }
        best = Best{j, id, call->first, call->second};
      }
    }
    if (!best) break;
    const Val was = build[best->j];
    const Val it = named(recipe(best->id).get(0), prefix + js::num_str(220000 + best->id) + ".png");
    const bool pair = bootIds.has(best->id);
    if (pair) { bootsNow = it; bootsWas = was; }
    for (const Val& r0 : each(slotRows)) {
      if (pair) break;
      Val r = r0;
      if (!(same(r.get("it"), was) || owned_id(iid(r.get("it"))) == owned_id(iid(was)))) continue;
      Arr al{was};
      for (const Val& x : each(r.get("alts"))) if (owned_id(iid(x)) != best->id) al.push_back(x);
      r.set("alts", Val(slice(al, 0, 2)));
      r.set("it", it);
      break;
    }
    build[best->j] = it;
    claimed.add(it);
    beatsWhy.set(it, aug_name(best->by) + (pair ? ": these do" : ": this does") + " better with it than " + was.get("name").str() + ".");
    applied("augmentCloseCall");
  }
}

// An unbought build item that can't be owned with something you have leaves.
void PlanRun::drop_clashes() {
  if (!k.truthy()) return;
  for (long j = static_cast<long>(build.size()) - 1; j >= 0; j--) {
    const double id = owned_id(iid(build[static_cast<size_t>(j)]));
    if (owned.has(id) || bootIds.has(id)) continue;
    bool c = false;
    for (double o : owned.list()) if (o != id && !bootIds.has(o) && rules.clash(o, id)) { c = true; break; }
    if (c) {
      splice(build, static_cast<double>(j), 1);
      applied("itemLimits");
    }
  }
}

void PlanRun::next_order() {
  // Plain Boots and Slightly Magical Boots are tier 1: owning them still leaves the build's boots to buy
  for (double i : owned.list()) if (bootIds.has(i) && !TIER1_BOOTS.has(i)) { hasBoots = true; break; }
  next.clear();
  for (const Val& it : build) if (!is_owned(it)) next.push_back(it);
  for (double i : owned.list()) if (cost(i) >= 2000 && !bootIds.has(i)) finished++;
  // A path item you've passed over twice moves behind the rest (ownedReplan)
  if (rule("ownedReplan")) {
    Ids fin;
    for (double i : owned.list()) if (cost(i) >= 2000 && !bootIds.has(i)) fin.push_back(i);
    double n = 0;
    // ... nor the Weapon of Destiny item with the augment held (destinyFirst made it the path's first legendary)
    const double destinyId = rule("destinyFirst") && taken_has(WEAPON_OF_DESTINY) && champ.get("destiny").truthy() ? iid(champ.get("destiny")) : -1;
    for (double i : fin) if (!(rule("firstBuys") && FIRST_BUYS.has(i)) && i != destinyId) n++;
    Arr nonBoot;
    for (const Val& it : build) if (!bootIds.has(iid(it))) nonBoot.push_back(it);
    double bootsAt = -1;
    for (size_t j = 0; j < build.size(); ++j) if (bootIds.has(iid(build[j]))) { bootsAt = static_cast<double>(j); break; }
    double beforeBoots = 0;
    if (bootsAt >= 0) for (const Val& it : slice(build, 0, bootsAt)) if (!bootIds.has(iid(it))) beforeBoots++;
    bool started = false;
    for (double i : owned.list()) if (TIER1_BOOTS.has(i)) { started = true; break; }
    auto passed = [&](const Val& it) {
      return bootIds.has(iid(it)) ? (started ? n > beforeBoots + 1 : n > beforeBoots) : ref_index(nonBoot, it) < n;
    };
    Arr skipped;
    for (const Val& it : next) if (passed(it)) skipped.push_back(it);
    Arr order0;
    for (const Val& it : skipped) if (!bootIds.has(iid(it))) order0.push_back(it);
    for (const Val& it : skipped) if (bootIds.has(iid(it))) order0.push_back(it);
    // staleSkippedLast (TS rule text): a passed item now 2+ slots past its usual one goes behind the other passed items
    if (rule("staleSkippedLast")) {
      auto usual = [&](const Val& it) {
        const double i = owned_id(iid(it));
        const Val own = BUY_SLOT_OWN().get(gkey).get(i);
        if (!own.is_undef() && !own.is_null()) return own.num();
        const Val all = BUY_SLOT().get(i);
        return !all.is_undef() && !all.is_null() ? all.num() : 9.0;
      };
      // passed boots stay behind every passed legendary: stale ones go last among the legendaries
      Arr fresh, stale, boots;
      for (const Val& it : order0) (bootIds.has(iid(it)) ? boots : finished + 1 - usual(it) >= 2 ? stale : fresh).push_back(it);
      Arr moved = fresh;
      moved.insert(moved.end(), stale.begin(), stale.end());
      moved.insert(moved.end(), boots.begin(), boots.end());
      if (differs(moved, order0)) { order0 = std::move(moved); applied("staleSkippedLast"); }
    }
    if (!skipped.empty() && skipped.size() < next.size()) {
      Arr n2;
      for (const Val& it : next) if (!ref_in(skipped, it)) n2.push_back(it);
      n2.insert(n2.end(), order0.begin(), order0.end());
      next = std::move(n2);
      applied("ownedReplan");
    } else if (!skipped.empty() && differs(order0, next)) {
      next = order0;
      applied("ownedReplan");
    }
    // skippedRescore (rule text): the path's first Legendary, skipped, that would land 4th or later is scored again
    // against that slot's options
    if (rule("skippedRescore") && k.truthy() && champ.truthy()) {
      auto ds = [&](const Val& it) { const auto r = item_score(gchamp, owned_id(iid(it))); return r ? r->first : -INF; };
      for (const Val& it : skipped) {
        if (bootIds.has(iid(it)) || ref_index(nonBoot, it) != 0 || aug_pulled(iid(it))) continue;
        Arr nb;
        for (const Val& x : next) if (!bootIds.has(iid(x))) nb.push_back(x);
        // its slot counts every finished Legendary you own (a first buy or the Weapon of Destiny item still fills a slot)
        const double slot = finished + ref_index(nb, it) + 1;
        if (slot < SKIPPED_RESCORE_SLOT) continue;
        Val row;
        double rowSlot = -INF;
        for (const Val& r : each(js::coalesce(champ.get("laterSlots"), Val::arr()))) {
          const double sl = r.get("slot").num_or(-INF);
          if (sl <= slot && sl > rowSlot) { rowSlot = sl; row = r; }
        }
        Ids inBuild;
        for (const Val& x : build) inBuild.push_back(owned_id(iid(x)));
        const double self = owned_id(iid(it));
        // never a crit item the crit rules swap out (critBlocked), never the other damage type once your finished items
        // commit to one (stickToType's commitment)
        std::string commit;
        {
          bool elig = rule("stickToType") && picks.truthy() && !picked.get("style").truthy();
          for (double a : taken) if (TO_AP.has(a) || TO_AD.has(a) || is_transmute(a)) elig = false;
          std::vector<std::string> types;
          if (elig) for (double i : owned.list()) {
            if (cost(i) < 2000 || bootIds.has(i)) continue;
            const std::string p = pure(i);
            if (!p.empty()) types.push_back(p);
          }
          bool all = types.size() >= 2;
          for (const auto& x : types) if (x != types[0]) { all = false; break; }
          if (all) commit = types[0];
        }
        Val best;
        double bestDs = -INF;
        for (const Val& o : each(js::coalesce(row.get("items"), Val::arr()))) {
          const double id = owned_id(iid(o));
          if (owned.has(id) || std::find(inBuild.begin(), inBuild.end(), id) != inBuild.end() || bootIds.has(id) || cost(id) < 2000) continue;
          if (crit_blocked(id)) continue;
          if (!commit.empty() && !pure(id).empty() && pure(id) != commit) continue;
          bool cl = false;
          for (double x : owned.list()) if (x != id && x != self && rules.clash(x, id)) cl = true;
          for (double x : inBuild) if (x != id && x != self && rules.clash(x, id)) cl = true;
          if (cl) continue;
          const double d = ds(o);
          if (best.is_null() || d > bestDs) { best = o; bestDs = d; }
        }
        if (!best.is_null() && bestDs > ds(it)) {
          const double bi = ref_index(build, it), ni = ref_index(next, it);
          if (bi >= 0) build[static_cast<size_t>(bi)] = best;
          if (ni >= 0) next[static_cast<size_t>(ni)] = best;
          applied("skippedRescore");
        }
      }
    }
  }
}

void PlanRun::next_timing() {
  // augmentRealGate (1): Next before any augment-aware timing
  const Val nextBase0 = next.empty() ? Val() : next[0];
  // Augment-aware timing: Weapon of Destiny makes the first legendary its weapon
  if (rule("destinyFirst") && taken_has(WEAPON_OF_DESTINY) && !finished && champ.get("destiny").truthy()) {
    const double did = iid(champ.get("destiny"));
    double idx = -1;
    for (size_t i = 0; i < next.size(); ++i) if (iid(next[i]) == did) { idx = static_cast<double>(i); break; }
    if (idx >= 0) {
      front(idx, aug_name(WEAPON_OF_DESTINY) + ": your first legendary becomes the Weapon");
      applied("destinyFirst");
    }
  }
  // converterTiming: an item the simulator times later waits for its slot (placed after augmentShift below)
  for (auto c = converted.rbegin(); c != converted.rend(); ++c) {
    const double cid = iid(c->item);
    double idx = -1;
    for (size_t i = 0; i < next.size(); ++i) if (iid(next[i]) == cid) { idx = static_cast<double>(i); break; }
    const Val at = c->at.nullish() ? conv_pays(c->by, cid) : c->at;
    const std::string does = js::lower(drop_dot(sv(c->does)));
    if (idx >= 0 && at.is_num() && at.n > finished + 1) {
      convSlot.set(next[static_cast<size_t>(idx)], at.n);
      convWhy.set(next[static_cast<size_t>(idx)], c->late ? aug_name(c->by) + ": " + does + "; its players build it more, not earlier, so it comes after the core."
                                                           : aug_name(c->by) + ": " + does + "; it pays from the " + ord(at.n) + " item (simulator, estimated).");
      continue;
    }
    if (idx >= 0 && !timed_item(next[static_cast<size_t>(idx)]))
      front(idx, aug_name(c->by) + ": " + does + (at.is_num() ? " (simulator, estimated)" : ""));
  }
  for (auto r = rushed.rbegin(); r != rushed.rend(); ++r) {
    const double rid = iid(r->item);
    double idx = -1;
    for (size_t i = 0; i < next.size(); ++i) if (iid(next[i]) == rid) { idx = static_cast<double>(i); break; }
    if (idx >= 0 && !timed_item(next[static_cast<size_t>(idx)]))
      front(idx, r->sim ? aug_name(r->by) + ": worth buying next here (simulator, estimated)" : aug_name(r->by) + ": players who take it rush this");
  }
  for (double a : taken) {
    const Ids* up = UPGRADES().find(a);
    if (up) for (double id : *up) if (rule("upgradeLabel")) upgraded.set(id, aug_name(a));
  }
  if (rule("upgradeNext"))
    for (double a : taken) {
      const Ids* family = UPGRADES().find(a);
      if (!family) continue;
      double idx = -1;
      for (size_t i = 0; i < next.size(); ++i) if (includes(*family, iid(next[i]))) { idx = static_cast<double>(i); break; }
      if (idx >= 0 && !timed_item(next[static_cast<size_t>(idx)])) {
        front(idx, aug_name(a) + " upgrades it");
        applied("upgradeNext");
      }
    }
  // Every taken augment pulls items earlier or later by how much more often its holders buy them early (shrunk)
  if (rule("augmentShift") && !taken.empty()) {
    Arr fixed;
    for (const Val& it : next) if (timed_item(it)) fixed.push_back(it);
    Arr rest0;
    for (const Val& it : next) if (!ref_in(fixed, it)) rest0.push_back(it);
    RefMap<double> pos;
    for (size_t i = 0; i < rest0.size(); ++i) pos.set(rest0[i], static_cast<double>(i) - SHIFT_ORDER_GAIN * shift_of(taken, iid(rest0[i])).early);
    Arr sorted = rest0;
    js::sort_by(sorted, [&](const Val& x, const Val& y) { return or_num(*pos.find(x) - *pos.find(y), ref_index(rest0, x) - ref_index(rest0, y)); });
    for (size_t i = 0; i < sorted.size(); ++i) {
      const Val& it = sorted[i];
      if (static_cast<double>(i) < ref_index(rest0, it)) {
        const Shift sh = shift_of(taken, iid(it));
        if (!sh.by.is_null()) {
          timing.push_back(Val::obj({{"item", it},
                                     {"because", Val(aug_name(sh.by.num()) + ": players who take it buy this earlier" + (sh.sure ? "" : " (estimated)"))}}));
          softTimed.add(it);
        }
      }
    }
    if (differs(sorted, rest0)) applied("augmentShift");
    next = fixed;
    next.insert(next.end(), sorted.begin(), sorted.end());
  }
  // augmentRealGate (1): an item the holders' pull or a rush moved to Next gives way to the item it moved ahead of when
  // that one is worth more with the augments you hold (item_worth)
  if (rule("augmentRealGate") && next.size() > 1 && nextBase0.truthy() && !same(next[0], nextBase0)) {
    const Val moved = next[0];
    bool byPull = softTimed.has(moved);
    for (const auto& r : rushed) if (iid(r.item) == iid(moved)) { byPull = true; break; }
    const double idx = ref_index(next, nextBase0);
    const auto mine = item_worth(gchamp, taken, iid(moved)), theirs = item_worth(gchamp, taken, iid(nextBase0));
    if (byPull && idx > 0 && !picked.get("style").truthy() && mine && theirs && *theirs > *mine) {
      Arr n2{nextBase0};
      for (size_t i = 0; i < next.size(); ++i) if (static_cast<double>(i) != idx) n2.push_back(next[i]);
      next = std::move(n2);
      for (size_t t = 0; t < timing.size(); ++t) if (same(timing[t].get("item"), moved)) { timing.erase(timing.begin() + static_cast<long>(t)); break; }
      applied("augmentRealGate");
    }
  }
}

void PlanRun::next_moves() {
  for (const auto& [it, at] : convSlot.order) {
    const Val moved = place_after(Val(next), it, at - 1 - finished, [this](const Val& x) { return !bootIds.has(iid(x)); });
    if (differs(moved.items(), next)) {
      next = moved.items();
      applied("converterTiming");
    }
  }
  if (rule("stackingFirst") && !finished && timing.empty()) {
    for (size_t i = 0; i < next.size(); ++i) if (STACKING.has(iid(next[i]))) { stack = static_cast<int>(i); break; }
  }
  if (stack > 0) {
    Arr n2{next[static_cast<size_t>(stack)]};
    for (size_t i = 0; i < next.size(); ++i) if (static_cast<int>(i) != stack) n2.push_back(next[i]);
    next = std::move(n2);
    applied("stackingFirst");
  }
  // const [, aspd = 0, haste = 0] = game.stats ?? [] (a default only replaces undefined)
  const Val stats = js::coalesce(game.get("stats"), Val::arr());
  Val aspd = stats.get(1);
  if (aspd.is_undef()) aspd = Val(0);
  haste = stats.get(2);
  if (haste.is_undef()) haste = Val(0);
  nearCap = rule("attackSpeedNudge") && aspd.num() >= 4.5;
  auto has = [&](const Val& it, std::string_view kind) { return has_str(tags(iid(it)), kind); };
  if (nearCap) {
    Arr n2;
    for (const Val& it : next) if (!has(it, "as")) n2.push_back(it);
    for (const Val& it : next) if (has(it, "as")) n2.push_back(it);
    next = std::move(n2);
    applied("attackSpeedNudge");
  }
  // only a pen item the path shows (core + later slots), not one past the six items Next's full order holds
  {
    Arr l = slice(build, 0, coreLen);
    if (slotRows.truthy()) for (const Val& r : each(slotRows)) l.push_back(r.get("it"));
    else {
      const Arr b2 = slice(build, coreLen, 6);
      l.insert(l.end(), b2.begin(), b2.end());
    }
    for (const Val& it : l) pathIds0.add(owned_id(iid(it)));
  }
  const Arr beforePen = next;
  if (rule("lateBuys") && finished < 2) {
    bool any = false;
    for (const Val& it : next) if (LATE_BUYS.has(owned_id(iid(it)))) { any = true; break; }
    if (any) {
      const Val moved = late_buy_order(
          Val(next), [](const Val& it) { return owned_id(iid(it)); }, [this](const Val& it) { return bootIds.has(iid(it)); }, 2 - finished,
          [this](const Val& it) { return hard_timed(it); });
      if (differs(moved.items(), next)) {
        next = moved.items();
        applied("lateBuys");
      }
    }
  }
  // the slot each item holds now: finished legendaries, then its place among the open ones
  auto isLeg = [this](const Val& it) { return !bootIds.has(iid(it)); };
  auto slotNow = [this, isLeg](double id) {
    double kx = -1;
    for (size_t i = 0; i < next.size(); ++i) if (owned_id(iid(next[i])) == id) { kx = static_cast<double>(i); break; }
    double n = 0;
    for (const Val& it : slice(next, 0, std::max(0.0, kx))) if (isLeg(it)) n++;
    return finished + 1 + n;
  };
  // an item that grows while held goes first (firstBuys, stackingFirst): then the earliest pen slot is the 2nd
  bool lead = false;
  if (!finished)
    for (const Val& it : next) if (FIRST_BUYS.has(owned_id(iid(it))) || STACKING.has(iid(it))) { lead = true; break; }
  // augmentPen: the live flat pen (game.stats[3], [4]) less what your items give
  std::array<double, 2> augPen{0, 0};
  {
    const Val st = game.get("stats");
    const Val fp = k.get("flatPen");
    if (rule("augmentPen") && st.is_arr() && st.items().size() >= 5 && fp.truthy()) {
      double l = st.get(3).num_or(0), m = st.get(4).num_or(0);
      for (const Val& i : each(game.get("items"))) {
        const Val p = fp.get(key(owned_id(i.num())));
        if (p.truthy()) { l -= p.get(0).num(); m -= p.get(1).num(); }
      }
      augPen = {std::max(0.0, l), std::max(0.0, m)};
    }
  }
  // (counted only with a pen item still to buy)
  if (augPen[0] >= 1 || augPen[1] >= 1) {
    bool penItem = false;
    for (const Val& it : next) { const double i = owned_id(iid(it)); if (pen_stat(i) && pathIds0.has(i)) { penItem = true; break; } }
    if (penItem) applied("augmentPen");
  }
  if (rule("penSecond") && finished < 6 && !any_hard_timing()) {
    Ids pids;
    for (const Val& it : next) {
      const double i = owned_id(iid(it));
      if (pathIds0.has(i)) pids.push_back(i);
    }
    double legs = 0;
    for (const Val& it : next) if (isLeg(it) && pathIds0.has(owned_id(iid(it)))) legs++;
    penNow = pen_second(game, pids, finished, slotNow, finished + 1 + (lead ? 1 : 0), finished + legs, augPen);
  } else {
    penNow = Val(nullptr);
  }
  if (penNow.truthy()) {
    Val pen;
    for (const Val& it : next) if (num_eq(penNow.get("id"), owned_id(iid(it)))) { pen = it; break; }
    const Val moved = place_after(Val(next), pen, penNow.get("slot").num() - 1 - finished, isLeg);
    if (differs(moved.items(), next)) {
      next = moved.items();
      applied("penSecond");
      penWhy = sv(penNow.get("why"));
    }
  }
  // a soft-timed item the pen rules moved later loses its "players buy this earlier" tip
  for (size_t i = timing.size(); i-- > 0;) {
    const Val it = timing[i].get("item");
    if (softTimed.has(it) && ref_index(next, it) > ref_index(beforePen, it)) timing.erase(timing.begin() + static_cast<long>(i));
  }
  for (size_t i = 0; i < next.size(); ++i) order.set(iid(next[i]), static_cast<double>(i));
  next = slice(next, 0, 2);
}

// Path: the core, then the 4th/5th/6th picks (or the rest of the build).
void PlanRun::make_path() {
  coreItems = slice(build, 0, coreLen);
  {
    Arr src;
    if (slotRows.truthy()) for (const Val& r : each(slotRows)) src.push_back(r.get("it"));
    else src = slice(build, coreLen, 6);
    rest.clear();
    for (size_t i = 0; i < src.size(); ++i) {
      const double id = iid(src[i]);
      bool inCore = false;
      for (const Val& c : coreItems) if (iid(c) == id) { inCore = true; break; }
      if (inCore) continue;
      size_t j = 0;
      for (; j < src.size(); ++j) if (iid(src[j]) == id) break;
      if (j == i) rest.push_back(src[i]);
    }
  }
  // Core items an augment pushed out of the core stay in the path right after the core
  NumSet inPath0;
  for (const Val& it : coreItems) inPath0.add(iid(it));
  for (const Val& it : rest) inPath0.add(iid(it));
  Arr pushed;
  {
    Arr l;
    append(l, champ.get("items"));
    for (const auto& r : rushed) l.push_back(r.item);
    for (const auto& r : converted) l.push_back(r.item);
    for (const auto& r : adopted) l.push_back(r.item);
    if (hasDestined) l.push_back(destined);
    for (const auto& p : beatsWhy.order) l.push_back(p.first);
    for (size_t i = 0; i < l.size(); ++i) {
      const double id = iid(l[i]);
      if (inPath0.has(id) || is_owned(l[i])) continue;
      bool inBuild = false;
      for (const Val& b : build) if (iid(b) == id) { inBuild = true; break; }
      if (!inBuild) continue;
      size_t j = 0;
      for (; j < l.size(); ++j) if (iid(l[j]) == id) break;
      if (j == i) pushed.push_back(l[i]);
    }
  }
  path = coreItems;
  path.insert(path.end(), pushed.begin(), pushed.end());
  path.insert(path.end(), rest.begin(), rest.end());
  while (path.size() > 6) {
    std::optional<size_t> j;
    for (size_t x = path.size(); x-- > 0;)
      if (x >= coreItems.size() && !is_owned(path[x])) { j = x; break; }
    if (!j) break;
    splice(path, static_cast<double>(*j), 1);
  }
  rest = slice(path, static_cast<double>(coreItems.size()));
}

// The path's unbought places follow Next's order (pathOrder)
void PlanRun::path_order() {
  if (!rule("pathOrder")) return;
  // boots keep their place: their Next timing moves with what you buy, which would make the path flicker
  auto fixed = [this](const Val& it) { return is_owned(it) || bootIds.has(iid(it)); };
  std::vector<size_t> open0;
  for (size_t i = 0; i < path.size(); ++i) if (!fixed(path[i])) open0.push_back(i);
  auto at = [this](const Val& it) { return order_at(it); };
  Arr sorted;
  for (size_t i : open0) sorted.push_back(path[i]);
  js::sort_by(sorted, [&](const Val& x, const Val& y) { return or_num(at(x) - at(y), ref_index(path, x) - ref_index(path, y)); });
  bool moved = false;
  for (size_t n = 0; n < sorted.size(); ++n) if (!same(sorted[n], path[open0[n]])) { moved = true; break; }
  if (moved) {
    for (size_t n = 0; n < open0.size(); ++n) path[open0[n]] = sorted[n];
    applied("pathOrder");
  }
  coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
  rest = slice(path, static_cast<double>(coreItems.size()));
  // Next is the path's first unbought items, so it never names an item the path doesn't show
  const Arr fromPath = open_sorted(at);
  next = slice(fromPath, 0, 2);
}

// Every finished item you own stays in the path (ownedOffPath)
void PlanRun::owned_in_path() {
  if (!(rule("ownedOffPath") && k.truthy())) return;
  NumSet inPathNow;
  for (const Val& it : path) inPathNow.add(owned_id(iid(it)));
  const std::string prefix = prefix_of(path);
  Ids missing;
  for (double i : owned.list()) if (cost(i) >= 2000 && !bootIds.has(i) && !inPathNow.has(i)) missing.push_back(i);
  for (double i : missing) {
    const Val it = named(recipe(i).get(0), prefix + js::num_str(220000 + i) + ".png");
    // boots give way last: with six finished items there's no slot for them
    std::vector<size_t> open1, bootsOpen;
    for (size_t j = 0; j < path.size(); ++j) if (!is_owned(path[j]) && !bootIds.has(iid(path[j]))) open1.push_back(j);
    for (size_t j = 0; j < path.size(); ++j) if (!is_owned(path[j]) && bootIds.has(iid(path[j]))) bootsOpen.push_back(j);
    std::optional<size_t> j;
    for (size_t x : open1) if (rules.clash(iid(path[x]), i)) { j = x; break; }
    if (!j && path.size() >= 6) {
      if (!open1.empty()) j = open1.back();
      else if (!bootsOpen.empty()) j = bootsOpen.back();
    }
    if (!j && path.size() >= 6) break;
    if (!j) path.push_back(it);
    else {
      displaced.set(i, path[*j]);
      path[*j] = it;
    }
    applied("ownedOffPath");
  }
  // Finished boots you own are the path's boots
  std::optional<double> myBoots;
  for (double i : owned.list()) if (bootIds.has(i) && !TIER1_BOOTS.has(i)) { myBoots = i; break; }
  if (myBoots) {
    bool inP = false;
    for (const Val& it : path) if (owned_id(iid(it)) == *myBoots) { inP = true; break; }
    if (!inP) {
      const Val it = named(js::coalesce(recipe(*myBoots).get(0), Val("Boots")), prefix + js::num_str(220000 + *myBoots) + ".png");
      double j = -1;
      for (size_t x = 0; x < path.size(); ++x) if (bootIds.has(iid(path[x]))) { j = static_cast<double>(x); break; }
      if (j >= 0) path[static_cast<size_t>(j)] = it;
      else if (path.size() < 6) path.push_back(it);
      if (j >= 0 || ref_in(path, it)) {
        applied("ownedOffPath");
        if (missing.empty()) {
          coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
          rest = slice(path, static_cast<double>(coreItems.size()));
        }
      }
    }
  }
  if (!missing.empty()) {
    coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
    rest = slice(path, static_cast<double>(coreItems.size()));
    next = slice(open_sorted([this](const Val& it) { return order_at(it); }), 0, 2);
  }
}

// Same-role pairs (rolePairs, TS rule text): the later unbought item of a pair gives way to its slot's next option
void PlanRun::role_pairs() {
  if (!(rule("rolePairs") && k.truthy())) return;
  const Val subs = rule("substitutes") ? k.get("substitutes") : Val();
  auto pairs = [&](const Val& a, const Val& b) { return role_pair(gkey, owned_id(iid(a)), owned_id(iid(b)), subs); };
  auto legend_ok = [&](const Val& x) { return x.truthy() && x.get("icon").truthy() && cost(iid(x)) >= 2000 && !bootIds.has(iid(x)); };
  bool changed = false;
  for (size_t j = 0; j < path.size(); ++j) {
    const Val it = path[j];
    if (is_owned(it) || !legend_ok(it)) continue;
    // an item a held augment quests for or upgrades stays (the augment is why it's there)
    const double id0 = owned_id(iid(it));
    bool held = false;
    for (double a : taken) {
      const Ids* q = quest_items(a);
      const Ids* up = UPGRADES().find(a);
      const auto qr = quest_reward(a);
      if ((q && includes(*q, id0)) || (up && includes(*up, id0)) || (qr && *qr == id0)) { held = true; break; }
    }
    if (held) continue;
    bool paired = false;
    for (size_t n = 0; n < path.size(); ++n) if (n != j && (n < j || is_owned(path[n])) && pairs(path[n], it)) { paired = true; break; }
    if (!paired) continue;
    Arr cands;
    if (slotRows.truthy()) {
      for (const Val& r : each(slotRows)) if (iid(r.get("it")) == iid(it)) { append(cands, r.get("alts")); break; }
      for (const Val& r : each(slotRows)) { cands.push_back(r.get("it")); append(cands, r.get("alts")); }
    }
    append(cands, champ.get("rest"));
    append(cands, champ.get("full"));
    append(cands, champ.get("later"));
    std::optional<Val> fill;
    for (const Val& x : cands) {
      if (!legend_ok(x) || is_owned(x)) continue;
      bool bad = false;
      for (const Val& p : path) if (owned_id(iid(p)) == owned_id(iid(x))) { bad = true; break; }
      if (!bad) for (size_t n = 0; n < path.size(); ++n) if (n != j && (rules.clash(iid(path[n]), iid(x)) || pairs(path[n], x))) { bad = true; break; }
      if (!bad) { fill = x; break; }
    }
    if (!fill || score_beats(gkey, owned_id(iid(it)), owned_id(iid(*fill)))) continue;
    path[j] = *fill;
    changed = true;
    applied("rolePairs");
  }
  if (changed) {
    coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
    rest = slice(path, static_cast<double>(coreItems.size()));
    next = slice(open_sorted([this](const Val& it) { return order_at(it); }), 0, 2);
  }
}

// Attack speed for allies (allyAttackers, TS rule text): the item's score on this team decides its place
void PlanRun::ally_attackers() {
  constexpr double POINTS = 21.5, USUAL = 0.49;
  auto aura = [](double id) { return id == 3504 || id == 2524; };
  if (!(rule("allyAttackers") && k.truthy() && game.get("allies").get(0).truthy())) return;
  double left = 1;
  for (double n = attacker_count(game.get("allies"), k); n > 0; --n) left *= 0.5;
  const double shift = POINTS * (1 - left - USUAL);
  // more attackers than usual, fewer, or (neither) the usual team, where the item's own score decides
  const bool more = shift > DATA_VETO_MARGIN, fewer = shift < -DATA_VETO_MARGIN;
  auto id_of = [&](const Val& it) { return owned_id(iid(it)); };
  auto beats = [&](double a, double b) { return score_beats(gkey, a, b, DATA_VETO_MARGIN - (aura(a) ? shift : 0) + (aura(b) ? shift : 0)); };
  // an item a held augment timed keeps its slot (Weapon of Destiny binds the first legendary; a converter waits for its slot)
  auto open = [&](const Val& it) { return !is_owned(it) && !bootIds.has(iid(it)) && !timed_item(it) && !convSlot.has(it); };
  const Val subs = rule("substitutes") ? k.get("substitutes") : Val();
  auto pairs = [&](const Val& a, const Val& b) { return rule("rolePairs") && role_pair(gkey, id_of(a), id_of(b), subs); };
  auto slot_of = [&](const Val& it) {
    const double* p = order.find(iid(it));
    return p ? std::optional<double>(*p) : std::nullopt;
  };
  Arr auras;
  for (const Val& it : path) if (open(it) && aura(id_of(it))) auras.push_back(it);
  bool changed = false;
  for (const Val& it : auras) {
    std::vector<size_t> slots;
    size_t from = 0;
    for (size_t j = 0; j < path.size(); ++j) if (open(path[j])) {
      if (same(path[j], it)) from = slots.size();
      slots.push_back(j);
    }
    size_t to = from;
    if (!more) {
      for (size_t n = from + 1; n < slots.size(); ++n) if (beats(id_of(path[slots[n]]), id_of(it))) to = n;
    }
    else while (to > 0 && slots[to - 1] >= coreItems.size() && beats(id_of(it), id_of(path[slots[to - 1]]))) --to;
    if (to != from) {
      Arr items;
      std::vector<std::optional<double>> orders;
      for (size_t j : slots) { items.push_back(path[j]); orders.push_back(slot_of(path[j])); }
      const Val moved = items[from];
      items.erase(items.begin() + static_cast<std::ptrdiff_t>(from));
      items.insert(items.begin() + static_cast<std::ptrdiff_t>(to), moved);
      for (size_t n = 0; n < slots.size(); ++n) {
        path[slots[n]] = items[n];
        if (orders[n]) order.set(iid(items[n]), *orders[n]); else order.erase(iid(items[n]));
      }
      changed = true;
    }
    // still last with fewer attackers: the champion's first later pick that leads it takes its place
    if (fewer && to + 1 == slots.size()) {
      const size_t j = slots[to];
      NumSet held, rare;
      for (const Val& p : path) held.add(id_of(p));
      for (const Val& i : each(champ.get("rareItems"))) rare.add(owned_id(i.num()));
      Arr cands;
      append(cands, champ.get("full"));
      for (const Val& r : each(champ.get("laterSlots"))) append(cands, r.get("items"));
      for (const Val& x : cands) {
        if (!x.get("icon").truthy()) continue;
        const double id = id_of(x);
        if (held.has(id) || owned.has(id) || bootIds.has(iid(x)) || rare.has(id) || !beats(id, id_of(it))) continue;
        bool bad = false;
        for (size_t n = 0; n < path.size(); ++n) if (n != j && (rules.clash(iid(path[n]), iid(x)) || pairs(path[n], x))) { bad = true; break; }
        if (bad) continue;
        const auto at0 = slot_of(it);
        path[j] = x;
        if (at0) order.set(iid(x), *at0);
        changed = true;
        break;
      }
    }
  }
  if (!changed) return;
  coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
  rest = slice(path, static_cast<double>(coreItems.size()));
  Arr others;
  for (const Val& it : open_sorted([this](const Val& x) { return order_at(x); })) if (!(timed_item(it) && ref_index(next, it) >= 0)) others.push_back(it);
  Arr n2;
  size_t used = 0;
  for (const Val& it : next) {
    if (timed_item(it)) n2.push_back(it);
    else if (used < others.size()) n2.push_back(others[used++]);
  }
  while (used < others.size()) n2.push_back(others[used++]);
  next = slice(n2, 0, 2);
  applied("allyAttackers");
}

// First buys (firstBuys): an item players buy as their first legendary 80%+ of the time is Next while you have none.
void PlanRun::first_buys() {
  if (!(rule("firstBuys") && !finished && timing.empty() && !next.empty() && next[0].truthy() && !FIRST_BUYS.has(owned_id(iid(next[0]))))) return;
  Val fb;
  // a converter item the simulator times later (converterTiming) keeps its slot
  for (const Val& it : path) if (!is_owned(it) && FIRST_BUYS.has(owned_id(iid(it))) && !convSlot.has(it)) { fb = it; break; }
  if (!fb.truthy()) return;
  {
    Arr n2{fb};
    for (const Val& it : next) if (!same(it, fb)) n2.push_back(it);
    next = slice(n2, 0, 2);
  }
  RefSet core0;
  for (const Val& it : coreItems) core0.add(it);
  {
    Arr p2{fb};
    for (const Val& it : path) if (!same(it, fb)) p2.push_back(it);
    path = std::move(p2);
  }
  // a pen item penSecond placed keeps its slot (2nd: right after the first buy)
  Val pen;
  if (!penWhy.empty())
    for (const Val& it : path) if (num_eq(penNow.get("id"), owned_id(iid(it)))) { pen = it; break; }
  if (pen.truthy() && penNow.truthy()) {
    const Val moved = place_after(Val(path), pen, std::max(1.0, penNow.get("slot").num() - 1), [this](const Val& it) { return !bootIds.has(iid(it)); });
    path = moved.items();
    if (penNow.get("slot").num() <= 2) next = Arr{fb, pen};
  }
  std::vector<double> ends{static_cast<double>(coreItems.size())};
  for (size_t i = 0; i < path.size(); ++i) ends.push_back(core0.has(path[i]) ? static_cast<double>(i + 1) : 0);
  coreItems = slice(path, 0, js::max_of(ends));
  rest = slice(path, static_cast<double>(coreItems.size()));
  applied("firstBuys");
}

void PlanRun::tear_and_bought() {
  // a second Tear item isn't Next while the one you hold is still stacking
  if (stacking) {
    bool any = false;
    for (const Val& it : next) if (TEAR_ITEMS.has(owned_id(iid(it)))) { any = true; break; }
    if (any) {
      const Arr open2 = open_sorted([this](const Val& it) { return order_at(it); });
      Arr n2;
      for (const Val& it : open2) if (!TEAR_ITEMS.has(owned_id(iid(it)))) n2.push_back(it);
      next = slice(n2, 0, 2);
      applied("itemLimits");
    }
  }
  // What you bought comes first, in inventory order (boughtFirst), then what's left in Next's order
  bool late = false;
  for (size_t i = 0; i < path.size() && !late; ++i) {
    if (!is_owned(path[i])) continue;
    for (size_t x = 0; x < i; ++x) if (!is_owned(path[x])) { late = true; break; }
  }
  if (rule("boughtFirst") && late) {
    auto slot = [this](const Val& it) {
      const double id = iid(it);
      for (size_t j = 0; j < gitems.size(); ++j) {
        const double x = gitems[j];
        if (owned_id(x) == owned_id(id) || (bootIds.has(owned_id(x)) && bootIds.has(id))) return static_cast<double>(j);
      }
      return 99.0;
    };
    Arr have;
    for (const Val& it : path) if (is_owned(it)) have.push_back(it);
    js::sort_by(have, [&](const Val& x, const Val& y) { return slot(x) - slot(y); });
    RefSet core0;
    for (const Val& it : coreItems) core0.add(it);
    Arr p2 = have;
    for (const Val& it : path) if (!is_owned(it)) p2.push_back(it);
    path = std::move(p2);
    // the core keeps its items (they may sit further back now)
    std::vector<double> ends{static_cast<double>(coreItems.size())};
    for (size_t i = 0; i < path.size(); ++i) ends.push_back(core0.has(path[i]) ? static_cast<double>(i + 1) : 0);
    coreItems = slice(path, 0, js::max_of(ends));
    rest = slice(path, static_cast<double>(coreItems.size()));
    applied("boughtFirst");
  }
  first = 1;
  for (const Val& it : coreItems) if (!bootIds.has(iid(it))) first++;
}

// The situational items this game lights, leaving out those in `skip`
Val PlanRun::situational_without(const ItemSet& skip) {
  const AugName an = [this](double id) { return aug_name(id); };
  // the champion's own builds, niche ones too (enchanter Annie): their items count as its own for augmentItemsOwn
  NumSet styleItems;
  if (picks.get("builds").truthy())
    for (const Val& x : each(js::coalesce(picks.get("builds").get(key_in_or(picks.get("builds"), gchamp)), Val::arr())))
      for (int j : {2, 3, 4})
        for (const Val& i : each(x.get(j))) styleItems.add(owned_id(i.num()));
  return k.truthy() ? situational(champ, k, fit, js::coalesce(game.get("enemies"), Val::arr()), taken, skip, an, &styleItems, game.get("allies"), game.get("headliner")) : Val::arr();
}

// Situational: lit items in the path explain themselves; the rest become swaps (augment-driven or proven) or pointers.
void PlanRun::situ() {
  for (const Val& it : path) inPath.add(iid(it));
  {
    const Val s = situational_without(owned);
    all.clear();
    for (const Val& x : each(s)) if (!ult_gated(x)) all.push_back(x);
  }
  // augmentCloseCall: new boots give way to the enemy team: when what they build lights the boots it replaced, those stay planned
  bool planned = false;
  for (const Val& it : path) if (bootsNow.truthy() && same(it, bootsNow)) { planned = true; break; }
  for (const Val& x : all) {
    if (!planned || !x.get("why").truthy() || x.get("aug").truthy() || !(x.get("proven").truthy() || x.get("kit").truthy()) || iid(x) != iid(bootsWas)) continue;
    inPath.erase(iid(bootsNow));
    inPath.add(iid(bootsWas));
    beatsWhy.erase(bootsNow);
    // they keep the turn in the buy order that the replacement had
    if (const double* turn = order.find(iid(bootsNow))) { const double at = *turn; order.set(iid(bootsWas), at); }
    bootsNow.set("name", bootsWas.get("name"));
    bootsNow.set("icon", bootsWas.get("icon"));
    break;
  }
  // Headliners that feed one situation (headlinerItems)
  if (rule("headlinerItems")) {
    const std::string hk = headliner_key(game.get("headliner"));
    const char* when = nullptr;
    const char* text = nullptr;
    if (hk == "lailusion") { when = "Vs shields"; text = "La Ilusion: candles shield the enemy team."; }
    else if (hk == "cafecuties") { when = "Vs healing"; text = "Cafe Cuties: health relics heal more."; }
    if (when)
      for (const Val& it : all)
        if (it.get("when").is_str() && it.get("when").str() == when && !it.get("why").truthy()) {
          it.set("why", Val(text));
          applied("headlinerItems");
          // shieldReaver: La Ilusion's candles make the anti-shield item a real swap
          if (std::string_view(when) == "Vs shields" && rule("shieldReaver")) {
            it.set("kit", true);
            // headlinerSwap: first among the swaps, past dataVeto and clearLeadBar
            if (rule("headlinerSwap")) hlSwap.add(iid(it));
          }
        }
  }
  // Knight's Vow (vowPartner): a frontliner or enchanter heals off an ally who shreds the enemy's frontline
  if (rule("vowPartner") && recipe(KNIGHTS_VOW).truthy() && !inPath.has(KNIGHTS_VOW) && !owned.has(KNIGHTS_VOW)) {
    auto archOf = [this](const Val& c) { return js::coalesce(by_key(fit.get("champions"), c).get(1), Val::arr()); };
    const Val enemies = js::coalesce(game.get("enemies"), Val::arr());
    const double front = front_count(enemies, k, fit);
    // the owner by their own build: a defensive path, or 2+ heal-and-shield items; class before a legendary (TS)
    std::vector<double> pathIds;
    for (const Val& it : each(path)) { const double i = item_id(it.get("icon")); if (!std::isnan(i)) pathIds.push_back(i); }
    const int mine = defensive_build(pathIds, k);
    bool owner = false;
    if (mine == -1) {
      const Val a = archOf(game.get("champ"));
      for (const Val& x : each(a)) if (str_in(VOW_OWNERS, x)) { owner = true; break; }
    } else {
      double sh = 0;
      for (double i : pathIds) if (is_shield_item(base(i))) sh++;
      owner = mine == 1 || sh >= 2;
    }
    const Val allies = owner && front >= 2 ? js::coalesce(game.get("allies"), Val::arr()) : Val::arr();
    // the ally who deals the most of a team's damage on average, if more than an even fifth (build-engine.ts vowPartner)
    const Val dealtMap = k.get("dealt");
    auto dealt = [&](const Val& c) { return by_key(dealtMap, c).num_or(0); };
    Val ally;
    for (const Val& a : each(allies))
      if (dealt(a.get("champ")) > 0.2 && (ally.nullish() || dealt(a.get("champ")) > dealt(ally.get("champ")))) ally = a;
    const std::string prefix = prefix_of(path);
    const std::string whyv = "Pledge to " + sv(ally.get("champ")) + ": you heal 12% of their damage, and they hit " + js::num_str(front) + " frontliners hard.";
    // the champion's own Knight's Vow entry, if it has one, takes the pledge reason unless another rule already lit it
    Val own;
    for (const Val& x : all) if (iid(x) == KNIGHTS_VOW) { own = x; break; }
    if (ally.truthy() && own.truthy() && !own.get("why").truthy()) {
      own.set("why", Val(whyv));
      own.set("kit", Val(true));
    } else if (ally.truthy() && !own.truthy()) {
      all.insert(all.begin(), Val::obj({{"name", recipe(KNIGHTS_VOW).get(0)},
                                        {"icon", Val(prefix + js::num_str(220000 + KNIGHTS_VOW) + ".png")},
                                        {"when", Val("Pledge")},
                                        {"kit", Val(true)},
                                        {"why", Val(whyv)}}));
    }
  }
  for (const Val& it : path) {
    const Val w = is_pen(it) ? Val(penWhy) : js::coalesce(reason(it).get("why"), Val(""));
    if (w.truthy()) lit.push_back(Val::obj({{"item", it}, {"why", w}}));
  }
  for (const Val& it : rest) if (!is_owned(it) && !same(it, next.empty() ? Val() : next[0])) open.push_back(it);
}

Val PlanRun::target(double id, const RefSet& taken0, bool aug) {
  Arr unbought;
  for (const Val& p : path) if (!is_owned(p) && !taken0.has(p)) unbought.push_back(p);
  Val clashP;
  for (const Val& p : unbought) if (rules.clash(iid(p), id)) { clashP = p; break; }
  if (clashP.nullish())
    for (const Val& p : path) if (rules.clash(iid(p), id)) { clashP = p; break; }
  if (clashP.truthy()) return clashP;
  // enemyAnswers: a rare answer takes the place of the card item it was measured against
  if (!aug && rule("enemyAnswers"))
    for (const Val& a : each(data("enemy-answers").get("champions").get(champ_key(gchamp))))
      if (a.get(0).num() == id) {
        for (const Val& p : unbought) if (iid(p) == a.get(2).num()) { applied("enemyAnswers"); return p; }
        break;
      }
  // boots for the plain Boots you hold (tier 1, a part of every boots, so no clash): they're what the swap upgrades,
  // not the last open legendary (archive check 2026-12-01: Mercury's Treads took Rylai's place next to held Boots)
  if (bootIds.has(id))
    for (const Val& p : path) if (TIER1_BOOTS.has(iid(p)) && !taken0.has(p)) return p;
  Val sub;
  for (const Val& p : unbought) if (rules.substitute(iid(p), id)) { sub = p; break; }
  if (sub.truthy()) {
    applied("substitutes");
    return sub;
  }
  // the open item your augments pull out of the build the most (holders finish it less often), if any
  if (rule("augmentShift")) {
    struct Out {
      Val p;
      double b;
    };
    std::vector<Out> outs;
    for (const Val& p : open) {
      if (taken0.has(p)) continue;
      const double b = shift_of(taken, iid(p)).build;
      if (b <= -0.05) outs.push_back({p, b});
    }
    js::sort_by(outs, [](const Out& x, const Out& y) { return x.b - y.b; });
    if (!outs.empty()) return outs[0].p;
  }
  if (!rule("swapLastSlot")) return Val(nullptr);
  // swapCoreFallback: a path that is all core has no open slot; then the last unbought item after Next gives way
  Arr slots = open;
  if (open.empty() && rule("swapCoreFallback"))
    for (const Val& p : path) if (!is_owned(p) && !same(p, next.empty() ? Val() : next[0])) slots.push_back(p);
  if (open.empty() && !slots.empty()) applied("swapCoreFallback");
  Arr free;
  for (size_t i = slots.size(); i-- > 0;) if (!taken0.has(slots[i])) free.push_back(slots[i]);
  return js::coalesce(free.empty() ? Val() : free[0], Val(nullptr));
}

void PlanRun::swap_list() {
  // a quest's items (questItems) are never what a swap replaces
  RefSet claimed;
  for (const Val& it : path) if (questLive.has(owned_id(iid(it)))) claimed.add(it);
  // ...nor an item the holders of an augment you took adopt (holderItems' data)
  if (rule("holderItems") && k.truthy()) {
    static const Val HI = data("holder-items").get("champions");
    const auto hk = key_in(HI, gchamp);
    const Val h = HI.get(hk ? *hk : std::string());
    if (h.truthy())
      for (const Val& it : path) {
        if (is_owned(it)) continue;
        const double o = owned_id(iid(it));
        bool hit = false;
        for (double a : taken) for (const Val& row : each(h.get(key(a)))) if (row.get(0).num() == o) hit = true;
        if (hit) claimed.add(it);
      }
  }
  // a resist-multiplying augment you took puts lit swaps of that resist first (resistAugmentSwaps)
  std::vector<std::string> resists;
  if (rule("resistAugmentSwaps"))
    for (double a : taken) {
      const auto* r = resist_augments(a);
      if (r) resists.insert(resists.end(), r->begin(), r->end());
    }
  auto boosted = [&](const Val& x) {
    for (const auto& r : resists) if (has_str(tags(iid(x)), r)) return true;
    return false;
  };
  Arr candidates;
  for (const Val& x : all) if (x.get("why").truthy() && !inPath.has(iid(x))) candidates.push_back(x);
  if (!resists.empty()) {
    bool any = false;
    for (const Val& x : candidates) if (boosted(x)) { any = true; break; }
    if (any) applied("resistAugmentSwaps");
  }
  const auto hlForced = [&](const Val& x) { return hlSwap.has(iid(x)); };
  for (const Val& x : candidates) if (hlForced(x)) { applied("headlinerSwap"); break; }
  Arr ordered;
  for (const Val& x : candidates) if (x.get("why").truthy() && boosted(x)) ordered.push_back(x);
  for (const Val& x : candidates) if (!boosted(x) && hlForced(x)) ordered.push_back(x);
  for (const Val& x : candidates) if (!boosted(x) && !hlForced(x)) ordered.push_back(x);
  double bootsHeld = 0;
  // augmentSwapType (TS rule text): the build's damage type from its finished items, owned and planned. Checked before a
  // swap takes a slot or claims its target, so a rejected one frees both for the counters after it.
  auto pureType = [&](double i) -> int { const bool ap = tag(i, "ap"), ad = tag(i, "ad"); return ap && !ad ? 1 : ad && !ap ? 2 : 0; };
  int pathType = 0;
  {
    NumSet seen;
    double nAp = 0, nAd = 0;
    auto count = [&](double i) {
      if (seen.has(i)) return;
      seen.add(i);
      if (!(cost(i) >= 2000 && !bootIds.has(i))) return;
      const int t = pureType(i);
      if (t == 1) nAp++;
      if (t == 2) nAd++;
    };
    for (const Val& p : path) count(owned_id(iid(p)));
    for (double i : owned.list()) count(i);
    pathType = nAp >= 2 && nAp > 2 * nAd ? 1 : nAd >= 2 && nAd > 2 * nAp ? 2 : 0;  // a clear type only
  }
  bool converts = false;
  for (double a : taken) if (SWAP_TYPE_CONVERTERS.has(a)) converts = true;
  auto typeOff = [&](double id) {
    if (!(rule("augmentSwapType") && k.truthy() && !converts && pathType)) return false;
    const int t = pureType(owned_id(id));
    return t && t != pathType;
  };
  double offType = 0;
  // augmentSwapType: off-type options hold no slot, so they reserve no limit group either
  std::vector<double> offIds;
  for (const Val& it : ordered) {
    const double id = iid(it);
    // never alongside an item you own that it can't be owned with
    std::optional<double> ownedClash;
    for (double o : owned.list()) if (rules.clash(o, id)) { ownedClash = o; break; }
    if (ownedClash) {
      bool inP = false;
      for (const Val& p : path) if (iid(p) == *ownedClash && !is_owned(p)) { inP = true; break; }
      if (!inP) continue;
    }
    // never two swaps of one limit group
    {
      bool c = false;
      for (const Val& x : swaps) {
        const double xi = iid(x.get("item"));
        if (std::find(offIds.begin(), offIds.end(), xi) != offIds.end()) continue;
        if (rules.clash(xi, id)) { c = true; break; }
      }
      if (c) continue;
    }
    // Mercury's Treads never takes the place of boots an augment called for
    if (id == MERCURY) {
      bool c = false;
      for (const Val& p : path) if (bootIds.has(iid(p)) && aug_pulled(iid(p))) { c = true; break; }
      if (c) continue;
    }
    // a quest's items come as a set (questItems) or not at all
    if (it.get("aug").truthy() && rule("questItems")) {
      bool q = false;
      for (double a : taken) {
        const Ids* qi = quest_items(a);
        if (qi && includes(*qi, owned_id(id))) { q = true; break; }
      }
      if (q && !questLive.has(owned_id(id))) continue;
    }
    // an augment's swap must fit the kit too (kitFit)
    const bool isAug = it.get("aug").truthy(), proven = it.get("proven").truthy(), kit = it.get("kit").truthy();
    if (isAug && !proven && !kit && !kit_fit(id)) {
      applied("kitFit");
      continue;
    }
    // clashSwapPull: an augment's swap doesn't push out a planned item of its own limit group, from the champion's own
    // builds, that your augments pull up too, unless they pull the swap clearly more
    if (isAug && !proven && !kit && rule("clashSwapPull") && rule("augmentShift")) {
      const Val* c = nullptr;
      for (const Val& p : path) if (!is_owned(p) && rules.clash(iid(p), id) && ownIds.has(owned_id(iid(p)))) { c = &p; break; }
      const double pc = c ? shift_of(taken, iid(*c)).build : 0;
      if (c && pc >= 0.05 && shift_of(taken, id).build - pc < SHIFT_SWAP_MIN) {
        applied("clashSwapPull");
        continue;
      }
    }
    // pairCritFit: a crit item an augment's pattern or pull names needs the champion's own crit buys
    if (isAug && !proven && !kit && rule("pairCritFit") && k.truthy() && has_str(tags(id), "crit") && !taken_has(ADAPT)) {
      const Val cs = js::coalesce(champ0.get("critShare"), champ0.get("styleShare").get("crit"));
      if (!cs.nullish() && cs.num() < TYPE_MIN) {
        applied("pairCritFit");
        continue;
      }
    }
    // ...and never brings back the planned item an augment's opening replaced (opensLaterSlot)
    if (isAug && !proven && !kit && rule("opensLaterSlot")) {
      bool back = false;
      for (const Converted& c : converted) if (c.was.truthy() && iid(c.was) == id) { back = true; break; }
      if (back) continue;
    }
    // ...and past 100% live crit never brings back a crit item the crit passes would swap out (crit_blocked)
    if (isAug && !proven && !kit && crit_blocked(id)) continue;
    // defensive boots that cost this champion damage even against their best case stay an option (bootsTradeoff)
    bool bootsLoss = false;
    if (rule("bootsTradeoff") && !isAug && (id == MERCURY || id == STEELCAPS)) {
      const Val& bc = data("boots-tradeoff").get("champions");
      const Val v = bc.get(key_in_or(bc, gchamp)).get(js::num_str(id));
      bootsLoss = v.truthy() && v.get(0).num() <= -1;
    }
    // the boots keep their swap slot: a freed slot would let a second defensive item replace a damage legendary
    if (bootsLoss) { applied("bootsTradeoff"); bootsHeld = 1; }
    // an augment's item of the other damage type stays an option with no slot, taking neither a swap slot nor a target
    if (!bootsLoss && isAug && typeOff(id) && swaps.size() - offType + bootsHeld < 2) {
      swaps.push_back(Val::obj({{"item", it},
                                {"replaces", Val::null()},
                                {"at", Val(-1.0)},
                                {"why", it.get("why")},
                                {"kind", Val("augment")},
                                {"label", Val(situation_label(it.get("when")))}}));
      offType++;
      offIds.push_back(id);
      applied("augmentSwapType");
      continue;
    }
    if (!bootsLoss && (isAug || proven || kit) && swaps.size() - offType + bootsHeld < 2) {
      const Val r = target(id, claimed, isAug && !proven && !kit);
      // dataVeto: a counter or kit swap gives way where the champion's own real games clearly favour what it replaces
      // (headlinerSwap: real games carry no headliner, so their scores don't speak for this game's)
      if (!isAug && r.truthy() && !hlForced(it) && data_veto(gchamp, id, iid(r))) { applied("dataVeto"); continue; }
      // clearLeadBar: a kit answer that passed no mechanism test replaces a planned item only with a clear real lead
      // over it; else it stays an option under the path
      if (rule("clearLeadBar") && !isAug && !proven && r.truthy() && !hlForced(it) && !clear_lead(gchamp, id, iid(r))) {
        applied("clearLeadBar");
        if (pointers.size() < 1) {
          const std::string label = situation_label(it.get("when"));
          bool dup = false;
          for (const Val& x : swaps) if (x.get("label").is_str() && x.get("label").str() == label) { dup = true; break; }
          if (!dup) pointers.push_back(Val::obj({{"item", it}, {"why", it.get("why")}, {"replaces", r}, {"label", Val(label)}}));
        }
        continue;
      }
      if (r.truthy()) claimed.add(r);
      swaps.push_back(Val::obj({{"item", it},
                                {"replaces", r},
                                {"at", Val(r.truthy() ? ref_index(rest, r) : -1.0)},
                                {"why", it.get("why")},
                                {"kind", Val(isAug ? "augment" : proven ? "proven" : "kit")},
                                {"label", Val(situation_label(it.get("when")))}}));
      if (proven) applied("provenCounters");
      if (kit && !proven)
        applied(id == KNIGHTS_VOW ? "vowPartner" : it.get("answer").truthy() ? "enemyAnswers" : (it.get("when").is_str() && it.get("when").str() == "Vs shields") ? "shieldReaver" : (it.get("when").is_str() && it.get("when").str() == "Vs healing" && !is_cc_item(id)) ? "kitHealers" : "ccCounters");
    } else if (pointers.size() < 1) {
      const std::string label = situation_label(it.get("when"));
      bool dup = false;
      for (const Val& x : swaps) if (x.get("label").is_str() && x.get("label").str() == label) { dup = true; break; }
      if (dup) continue;
      // an option: a lit item without a tested swap
      const Val r = target(id, claimed);
      pointers.push_back(Val::obj({{"item", it}, {"why", it.get("why")}, {"replaces", r}, {"label", Val(situation_label(it.get("when")))}}));
    }
  }
  // apShieldNote: Serpent's Fang as an option on an AP build against very heavy shields nobody else cuts (rule text).
  // Next to any other option, since it answers its own case; the planned item stays Next.
  if (rule("apShieldNote") && recipe(SERPENTS_FANG).truthy() && !owned.has(SERPENTS_FANG)) {
    bool held = false;
    for (const Val& a : each(game.get("allies")))
      for (const Val& i : each(a.get("items"))) if (ANTI_SHIELD.has(base(i.num()))) held = true;
    for (const Val& it : path) if (ANTI_SHIELD.has(owned_id(iid(it)))) held = true;
    for (const Val& x : swaps) if (ANTI_SHIELD.has(owned_id(iid(x.get("item"))))) held = true;
    for (const Val& x : pointers) if (ANTI_SHIELD.has(owned_id(iid(x.get("item"))))) held = true;
    double nAp = 0, nAd = 0;
    for (const Val& it : path) {
      bool ap = false, ad = false;
      for (const Val& t : each(k.get("items").get(js::num_str(owned_id(iid(it)))))) {
        if (t.is_str() && t.str() == "ap") ap = true;
        if (t.is_str() && t.str() == "ad") ad = true;
      }
      if (ap && !ad) nAp += 1;
      if (ad && !ap) nAd += 1;
    }
    const double shielders = shield_note_count(game.get("enemies"), fit);
    const bool candles = headliner_key(game.get("headliner")) == "lailusion";
    bool clash = false;
    for (double o : owned.list()) if (rules.clash(o, SERPENTS_FANG)) clash = true;
    if (!held && !clash && nAp >= 2 && nAp > nAd && (candles || shielders >= AP_SHIELD_NOTE_MIN)) {
      const Val r = target(SERPENTS_FANG, claimed);
      if (r.truthy() && !is_owned(r)) {
        const std::string whyv = (candles ? std::string("La Ilusion: candles shield the enemy team") : js::num_str(shielders) + " enemies shield themselves or allies")
          + ", and no teammate has Serpent's Fang (projected).";
        const Val item = Val::obj({{"name", recipe(SERPENTS_FANG).get(0)}, {"icon", Val(prefix_of(path) + js::num_str(220000 + SERPENTS_FANG) + ".png")}});
        pointers.push_back(Val::obj({{"item", item}, {"why", Val(whyv)}, {"replaces", r}, {"label", Val(situation_label(Val("Vs shields")))}, {"offType", Val(true)}}));
        applied("apShieldNote");
      }
    }
  }
  // holderOptions (TS rule text): an augment's rarely built item its holders win clearly more with, as an option
  if (rule("holderOptions") && k.truthy() && !taken.empty()) {
    static const Val HO = data("holder-options").get("champions");
    const auto hk = key_in(HO, gchamp);
    const Val h = HO.get(hk ? *hk : std::string());
    if (h.truthy()) {
      auto pure = [&](double i) -> int { const bool ap = tag(i, "ap"), ad = tag(i, "ad"); return ap && !ad ? 1 : ad && !ap ? 2 : 0; };
      NumSet seen;
      double nAp = 0, nAd = 0;
      auto count = [&](double i) {
        if (seen.has(i)) return;
        seen.add(i);
        if (!(cost(i) >= 2000 && !bootIds.has(i))) return;
        const int t = pure(i);
        if (t == 1) nAp++;
        if (t == 2) nAd++;
      };
      for (const Val& p : path) count(owned_id(iid(p)));
      for (double i : owned.list()) count(i);
      const int type = nAp >= 2 && nAp > 2 * nAd ? 1 : nAd >= 2 && nAd > 2 * nAp ? 2 : 0;
      NumSet shown;
      for (const Val& it : path) shown.add(owned_id(iid(it)));
      for (const Val& x : swaps) shown.add(owned_id(iid(x.get("item"))));
      for (const Val& x : pointers) shown.add(owned_id(iid(x.get("item"))));
      int added = 0;
      for (double a : taken) {
        if (added >= HOLDER_OPTIONS_MAX) break;
        double pick = -1;
        for (const Val& row : each(h.get(js::num_str(a)))) {
          const double i = row.get(0).num();
          if (!recipe(i).truthy() || owned.has(i) || shown.has(i) || bootIds.has(i)) continue;
          if (type && pure(i) && pure(i) != type) continue;
          bool clash = false;
          for (double o : owned.list()) if (rules.clash(o, i)) clash = true;
          if (clash) continue;
          // never an item a held augment switches off (sealedUlt, meleeOnly) or one the crit rules swap out (critBlocked)
          if ((sealed && dead_kind(tags(i))) || crit_blocked(i)) continue;
          pick = i;
          break;
        }
        if (pick < 0) continue;
        shown.add(pick);
        const Val item = Val::obj({{"name", recipe(pick).get(0)}, {"icon", Val(prefix_of(path) + js::num_str(220000 + pick) + ".png")}});
        pointers.push_back(Val::obj({{"item", item}, {"why", Val("With " + aug_name(a) + ": few holders build it, and those who do win clearly more than with their usual items.")}, {"replaces", Val::null()}, {"label", Val("Augment")}}));
        added++;
        applied("holderOptions");
      }
    }
  }
  swapClaimed = claimed;
  swapOrdered = ordered;
  // the rule only counts when the moved pen item is in the path the player sees
  if (!penWhy.empty()) {
    bool inP = false;
    for (const Val& it : path) if (num_eq(penNow.get("id"), owned_id(iid(it)))) { inP = true; break; }
    if (!inP) {
      used.erase("penSecond");
      penWhy = "";
    }
  }
}

// counterInCore: what an augment's item answers in this game, "" when nothing (TS counterNow)
std::string PlanRun::counter_now(double id) {
  if (!rule("counterInCore") || !k.truthy()) return "";
  std::vector<Val> foes;
  for (const Val& e : each(js::coalesce(game.get("enemies"), Val::arr()))) if (e.get("champ").truthy()) foes.push_back(e);
  const double marksmen = attacker_count(Val(js::Arr(foes.begin(), foes.end())), k);
  if (tag(id, "armor") && marksmen >= 2) return js::num_str(marksmen) + " enemies fight with auto attacks, so its armor counts now.";
  const double healers = healer_count(Val(js::Arr(foes.begin(), foes.end())));
  const bool allyCut = ally_anti_heal(game.get("allies"));
  if (ANTI_HEAL.has(id) && healers >= 2 && !allyCut) return js::num_str(healers) + " enemies heal a lot and no ally applies anti-heal often yet.";
  return "";
}

// Swaps go into the path itself (swapsInPath)
void PlanRun::swaps_in_path() {
  if (!rule("swapsInPath")) return;
  RefSet core0;
  for (const Val& it : coreItems) core0.add(it);
  for (const Val& s : swaps) {
    const double id = iid(s.get("item"));
    const Val rep = s.get("replaces");
    if (!rep.truthy() || is_owned(rep)) continue;
    {
      bool inP = false;
      for (const Val& p : path) if (iid(p) == id) { inP = true; break; }
      if (inP) continue;
    }
    const double r = ref_index(path, rep);
    if (r < 0) continue;
    const Val item = Val::obj({{"name", s.get("item").get("name")}, {"icon", s.get("item").get("icon")}});
    splice(path, r, 1);
    // a swap that takes out the pen item penSecond placed ends that rule (an item that refills the slot later, like
    // sellMismatch's, is not its placement)
    if (!penWhy.empty() && num_eq(penNow.get("id"), owned_id(iid(rep)))) {
      used.erase("penSecond");
      penWhy = "";
    }
    const Val own = BUY_SLOT_OWN().get(gkey).get(owned_id(id));
    const Val byStyle = followStyle.empty() ? Val() : BUY_SLOT_STYLE().get(followStyle).get(owned_id(id));
    const Val slot = !own.is_undef() ? own : !byStyle.is_undef() ? byStyle : BUY_SLOT().get(owned_id(id));
    double at = r;
    if (slot.truthy()) {
      std::vector<double> legs;
      for (size_t j = 0; j < path.size(); ++j) if (!bootIds.has(iid(path[j]))) legs.push_back(static_cast<double>(j));
      const double ix = slot.num() - 1;
      at = ix >= 0 && ix == std::floor(ix) && ix < static_cast<double>(legs.size()) ? legs[static_cast<size_t>(ix)] : static_cast<double>(path.size());
    }
    {
      std::vector<double> xs{at};
      for (size_t j = 0; j < path.size(); ++j) xs.push_back(is_owned(path[j]) ? static_cast<double>(j + 1) : 0);
      at = js::max_of(xs);
    }
    // augmentItemsEarly: an augment's swap takes a core place only when it's worth at least the weakest core legendary
    // still to buy with the augments you hold (item_worth); otherwise it waits until the core is done
    // counterInCore: an augment's item that also answers this game takes a core place
    const bool isAug = s.get("kind").is_str() && s.get("kind").str() == "augment";
    const std::string answers = isAug ? counter_now(owned_id(id)) : "";
    if (isAug && rule("augmentItemsEarly") && at < static_cast<double>(core0.size()) && answers.empty()) {
      const auto mine = item_worth(gchamp, taken, id);
      double weakest = std::numeric_limits<double>::infinity();
      for (const Val& p : path) {
        if (!core0.has(p) || is_owned(p) || bootIds.has(iid(p))) continue;
        const auto w = item_worth(gchamp, taken, iid(p));
        if (w) weakest = std::min(weakest, *w);
      }
      const bool early = mine && *mine >= weakest;
      if (!early) {
        at = std::min(static_cast<double>(core0.size()), static_cast<double>(path.size()));
        applied("augmentItemsEarly");
      }
    }
    if (!answers.empty()) {
      // past the core: it takes the core's last place you haven't bought, that item moving just past it
      const size_t lim = std::min(core0.size(), path.size());
      double last = -1;
      for (size_t j = lim; j-- > 0;)
        if (!is_owned(path[j]) && !bootIds.has(iid(path[j]))) { last = static_cast<double>(j); break; }
      double ownedEnd = 0;
      for (size_t j = 0; j < path.size(); ++j) if (is_owned(path[j])) ownedEnd = std::max(ownedEnd, static_cast<double>(j + 1));
      if (at >= static_cast<double>(core0.size()) && last >= 0 && last >= ownedEnd) at = last;
      if (at < static_cast<double>(core0.size())) applied("counterInCore");
    }
    // a pen item penSecond placed keeps its slot (the simulator's own test at that decision): a swap lands after it
    if (!penWhy.empty()) {
      for (size_t j = 0; j < path.size(); ++j)
        if (num_eq(penNow.get("id"), owned_id(iid(path[j])))) { if (at <= static_cast<double>(j)) at = static_cast<double>(j + 1); break; }
    }
    // a converter item timed by the simulator (simConverterSlot, converterTiming) keeps its slot the same way
    // (boots swapped for boots take no legendary slot: they keep the replaced boots' turn, so they're left alone)
    for (const Converted& c : converted) {
      if (bootIds.has(iid(item))) break;
      if (c.late) continue;
      const Val simAt = conv_pays(c.by, iid(c.item));
      if (!simAt.is_num()) continue;
      double ci = -1;
      for (size_t j = 0; j < path.size(); ++j) if (iid(path[j]) == iid(c.item)) { ci = static_cast<double>(j); break; }
      if (ci < 0 || is_owned(path[static_cast<size_t>(ci)])) continue;
      double legSlot = 0;
      for (size_t j = 0; j <= static_cast<size_t>(ci); ++j) if (!bootIds.has(iid(path[j]))) legSlot += 1;
      if (legSlot <= simAt.num() && at <= ci) at = ci + 1;
    }
    insert_at(path, at, item);
    swapAt.set(item, sv(s.get("why")) + (answers.empty() ? "" : " " + answers) + " Instead of " + sv(rep.get("name")) + ".");
    s.set("at", Val(at));
    applied("swapsInPath");
  }
  if (!swapAt.size()) return;
  for (const Val& s : swaps)
    if (s.get("replaces").truthy()) {
      const double sid = iid(s.get("item"));
      double ix = -1;
      for (size_t j = 0; j < path.size(); ++j) if (iid(path[j]) == sid) { ix = static_cast<double>(j); break; }
      s.set("at", Val(ix));
    }
  // the core keeps its items (they may sit further back now)
  {
    std::vector<double> ends{std::min(static_cast<double>(path.size()), static_cast<double>(coreItems.size()))};
    for (size_t i = 0; i < path.size(); ++i) ends.push_back(core0.has(path[i]) ? static_cast<double>(i + 1) : 0);
    coreItems = slice(path, 0, js::max_of(ends));
    rest = slice(path, static_cast<double>(coreItems.size()));
  }
  // boots swapped for boots take the replaced boots' turn in the buy order
  NumMap<std::optional<double>> took;
  for (const Val& x : swaps) {
    const Val rep = x.get("replaces");
    if (rep.truthy() && bootIds.has(iid(x.get("item"))) && bootIds.has(iid(rep))) {
      const double* o = order.find(iid(rep));
      took.set(iid(x.get("item")), o ? std::optional<double>(*o) : std::nullopt);
    }
  }
  auto at = [&](const Val& it) -> double {
    if (!swapAt.has(it)) return order_at(it);
    const auto* own = took.find(iid(it));
    if (own && *own) return **own;
    const Arr after0 = slice(path, ref_index(path, it) + 1);
    for (const Val& p : after0)
      if (!is_owned(p) && !swapAt.has(p) && !bootIds.has(iid(p))) return order_at(p) - 0.5;
    return INF;
  };
  next = slice(open_sorted(at), 0, 2);
  Arr lit2;
  for (const Val& it : path) {
    const std::string* sw = swapAt.find(it);
    const Val w = sw ? Val(*sw) : is_pen(it) ? Val(penWhy) : js::coalesce(reason(it).get("why"), Val(""));
    if (w.truthy()) lit2.push_back(Val::obj({{"item", it}, {"why", w}}));
  }
  lit = std::move(lit2);
}

// fullBuildSwap (build-engine.ts): every path item is bought, so a lit proven counter takes an owned item's place
// the gold the shop would take off an item's price (TS heldGoldOf): each held item once (repeats too), at the highest
// recipe level it fits, so a part inside a held intermediate isn't counted again; a Tear counts once the whole comes to
// HELD_OVER_BOOTS
double PlanRun::held_gold(double id) {
  auto part = [&](double i) { return !bootIds.has(i) && i != TEAR_OF_THE_GODDESS && cost(i) > 0 && cost(i) < 2000; };
  auto gold_of = [&](bool tear) {
    std::vector<double> pool;
    for (double i : gitems) { const double o = owned_id(i); if (part(o) || (tear && o == TEAR_OF_THE_GODDESS)) pool.push_back(o); }
    auto take = [&](double c) {
      const auto f = std::find(pool.begin(), pool.end(), c);
      if (f == pool.end()) return false;
      pool.erase(f);
      return true;
    };
    std::function<double(double)> grow = [&](double i) -> double {
      std::vector<double> kids;
      for (const Val& c : each(recipe(i).get(2))) kids.push_back(owned_id(c.num()));
      std::vector<char> got;
      for (double c : kids) got.push_back(take(c) ? 1 : 0);
      double sum = 0;
      for (size_t j = 0; j < kids.size(); ++j) if (got[j]) sum += cost(kids[j]);
      for (size_t j = 0; j < kids.size(); ++j) if (!got[j]) sum += grow(kids[j]);
      return sum;
    };
    return grow(owned_id(id));
  };
  const double all0 = gold_of(true);
  return all0 >= HELD_OVER_BOOTS ? all0 : gold_of(false);
}

bool PlanRun::holds_part() {
  for (double i : gitems) { const double o = owned_id(i); if (!bootIds.has(o) && o != TEAR_OF_THE_GODDESS && cost(o) > 0 && cost(o) < 2000) return true; }
  return false;
}

// the unbought Legendary on the champion's own list with the most held gold (TS heldPick)
double PlanRun::held_pick(double most, const std::function<bool(double)>& ok, const std::function<bool(double)>& first) {
  NumSet rare;
  for (const Val& i : each(champ0.get("rareItems"))) rare.add(owned_id(i.num()));
  NumMap<double> buys;
  for (const Val& row : each(champ0.get("bought"))) {
    const double b = owned_id(row.get(0).num());
    const double* had = buys.find(b);
    buys.set(b, (had ? *had : 0) + row.get(1).num());
  }
  auto bought = [&](double i) { const double* n = buys.find(i); return n ? *n : 0.0; };
  double pick = 0, gold = 0;
  if (!champ0.get("itemScores").is_obj()) return 0;
  for (const auto& key0 : champ0.get("itemScores").keys()) {
    const double i = owned_id(std::stod(key0));
    if (owned.has(i) || rare.has(i) || bootIds.has(i) || cost(i) < 2000 || !ok(i)) continue;
    const double g = held_gold(i);
    if (g < HELD_OVER_BOOTS || g <= most + HELD_LEAD || g < gold) continue;
    if (g == gold && (first(i) != first(pick) ? first(pick) : bought(i) <= bought(pick))) continue;
    if (clash_any(owned.list(), i) || (sealed && dead_kind(js::coalesce(k.get("items").get(i), Val::arr())))) continue;
    pick = i;
    gold = g;
  }
  return pick;
}

// heldOffPath (rule text): the item you hold most of the parts for takes a place in the path
void PlanRun::held_off_path() {
  if (!(rule("heldOffPath") && k.truthy() && !path.empty())) return;
  if (!holds_part()) return;
  NumSet onPath;
  double most = 0;
  for (const Val& it : path) {
    onPath.add(owned_id(iid(it)));
    if (!is_owned(it) && !bootIds.has(iid(it))) most = std::max(most, held_gold(iid(it)));
  }
  // (paidEvidence: the item whose parts switched the build stays in it, unless one of the new build's own uses as many of them)
  const double pick = paidItem && !onPath.has(paidItem) && !crit_blocked(paidItem) && held_gold(paidItem) > most ? paidItem
    : held_pick(most, [&](double i) { return !onPath.has(i) && !crit_blocked(i); }, [](double) { return false; });
  if (!pick) return;
  const double gold = held_gold(pick);
  // (the item that switched the build outranks what the new build merely plans, unless a held augment calls for it all)
  auto claims = [&](const Val& p) { return swapClaimed.has(p) || aug_pulled(iid(p)) || is_pen(p); };
  bool soft = pick == paidItem;
  for (const Val& p : path) if (!is_owned(p) && !bootIds.has(iid(p)) && !claims(p)) soft = false;
  auto fixed = [&](const Val& p) { return !soft && claims(p); };
  std::optional<size_t> j, freeLast, plainLast;
  for (size_t x = 0; x < path.size(); ++x) {
    if (is_owned(path[x]) || bootIds.has(iid(path[x]))) continue;
    if (!j && rules.clash(iid(path[x]), pick)) j = x;
    if (soft ? aug_pulled(iid(path[x])) : fixed(path[x])) continue;
    freeLast = x;
    if (!reason(path[x]).truthy() && !swapAt.has(path[x])) plainLast = x;
  }
  if (!j) j = path.size() < 6 ? std::optional<size_t>(path.size()) : plainLast ? plainLast : freeLast;
  if (!j || (*j < path.size() && fixed(path[*j]))) return;
  const Val it = named(recipe(pick).get(0), prefix_of(path) + js::num_str(220000 + pick) + ".png");
  Val out;
  if (*j < path.size()) { out = path[*j]; path[*j] = it; } else path.push_back(it);
  if (out.truthy()) {
    Arr keep;
    for (const Val& s : swaps) if (iid(s.get("item")) != iid(out)) keep.push_back(s);
    swaps = keep;
    Arr l2;
    for (const Val& x : lit) if (!same(x.get("item"), out)) l2.push_back(x);
    lit = l2;
  }
  coreItems = slice(path, 0, static_cast<double>(coreItems.size()));
  rest = slice(path, static_cast<double>(coreItems.size()));
  Arr nx;
  for (const Val& x : next) if (!out.truthy() || !same(x, out)) nx.push_back(x);
  nx.push_back(it);
  next = slice(nx, 0, 2);
  heldWhy.set(it, "You hold " + js::num_str(gold) + " of its " + js::num_str(cost(pick)) + " gold in parts, so finishing it costs less than starting another item.");
  applied("heldOffPath");
}

// heldPartSticky (rule text): a part you hold keeps Next on the unbought path item it builds into
void PlanRun::held_part_sticky() {
  if (!(rule("heldPartSticky") && k.truthy() && !fullSwap && !next.empty())) return;
  auto part = [&](double i) { return !bootIds.has(i) && i != TEAR_OF_THE_GODDESS && cost(i) > 0 && cost(i) < 2000; };
  Ids held;
  for (double i : owned.list()) if (part(i)) held.push_back(i);
  auto uses = [&](const Val& it) {
    const NumSet& ps = parts_of(iid(it));
    for (double h : held) if (ps.has(h)) return true;
    return false;
  };
  const Val n0 = next[0];
  // boots as Next give way only to parts worth HELD_OVER_BOOTS gold or more (as plan: Shaco's Liandry's parts)
  const bool bootsNext = bootIds.has(iid(n0));
  if (held.empty()) return;
  auto heldGold = [&](const Val& it) { return held_gold(iid(it)); };
  // heldPartMost (rule text): the item you hold the most gold of first
  const bool most = rule("heldPartMost");
  auto ds = [&](const Val& it) { const auto r = item_score(gchamp, owned_id(iid(it))); return r ? r->first : -INF; };
  Arr cands;
  for (const Val& it : path) if (!is_owned(it) && !bootIds.has(iid(it)) && uses(it)) cands.push_back(it);
  if (cands.empty()) return;
  auto pathIdx = [&](const Val& x) { return ref_index(path, x); };
  js::sort_by(cands, [&](const Val& x, const Val& y) {
    if (most) { const double g = heldGold(y) - heldGold(x); if (g != 0) return g; }
    const double d = order_at(x) - order_at(y);
    if (d != 0 && !std::isnan(d)) return d;
    const double e = ds(y) - ds(x);
    if (e != 0 && !std::isnan(e)) return e;
    return pathIdx(x) - pathIdx(y);
  });
  const Val cand = cands[0];
  const bool moreHeld = most && uses(n0) && !same(cand, n0) && heldGold(cand) > heldGold(n0);
  if (uses(n0) && !moreHeld) return;
  if (bootsNext && heldGold(cand) < HELD_OVER_BOOTS) return;
  // most of its price is paid (HELD_OVER_BOOTS): it's finished before anything else (rule text)
  const bool paid = heldGold(cand) >= HELD_OVER_BOOTS && heldGold(cand) > heldGold(n0) + HELD_LEAD;
  auto strong = [&](const Val& it) { return !paid && (reason(it).truthy() || is_pen(it) || aug_pulled(owned_id(iid(it)))); };
  if (strong(n0) && !reason(cand).truthy()) return;
  // ...or to one the champion's real games clearly favour over it (clearLeadBar)
  if (!paid && rule("clearLeadBar") && clear_lead(gchamp, owned_id(iid(n0)), owned_id(iid(cand)))) { applied("clearLeadBar"); return; }
  // ...and to an item an augment you hold rushes over a held part's item that only answers the game (rushBeatsParts)
  if (!paid && rule("rushBeatsParts")) {
    bool n0Rush = false, candRush = false;
    for (const auto& r : rushed) {
      if (!r.sim && iid(r.item) == iid(n0)) n0Rush = true;
      if (iid(r.item) == iid(cand)) candRush = true;
    }
    if (n0Rush && !candRush) {
      Arr nx{n0, cand};
      next = nx;
      applied("rushBeatsParts");
      return;
    }
  }
  Arr nx{cand};
  for (const Val& x : next) if (iid(x) != iid(cand)) nx.push_back(x);
  if (nx.size() > 2) nx.resize(2);
  next = nx;
  applied(moreHeld ? "heldPartMost" : "heldPartSticky");
}

// goldOverBoots (rule text): boots as Next give way to the path's next Legendary when the gold in hand finishes it
void PlanRun::gold_over_boots() {
  if (!(rule("goldOverBoots") && k.truthy() && !fullSwap && !next.empty())) return;
  const Val n0 = next[0];
  if (!bootIds.has(iid(n0)) || aug_pulled(iid(n0))) return;
  Arr rest;
  for (const Val& it : path) {
    bool in = false;
    for (const Val& x : next) if (same(x, it)) in = true;
    if (!in) rest.push_back(it);
  }
  js::sort_by(rest, [&](const Val& x, const Val& y) {
    const double d = order_at(x) - order_at(y);
    if (d != 0 && !std::isnan(d)) return d;
    return ref_index(path, x) - ref_index(path, y);
  });
  Arr cands;
  for (size_t i = 1; i < next.size(); ++i) cands.push_back(next[i]);
  for (const Val& x : rest) cands.push_back(x);
  for (const Val& it : cands) {
    if (is_owned(it) || bootIds.has(iid(it)) || cost(owned_id(iid(it))) < 2000) continue;
    if (buy_now(k, owned_id(iid(it)), owned, game.get("gold").num_or(0), gchamp, false, &gitems).get("whole").truthy()) {
      Arr nx{it, n0};
      next = nx;
      applied("goldOverBoots");
    }
    return;
  }
}

void PlanRun::full_build_swap() {
  if (!(rule("fullBuildSwap") && k.truthy() && !path.empty())) return;
  // counterLast (rule text): with one item to go, the same question as if you had it
  Arr toGo;
  for (const Val& p : path) if (!is_owned(p)) toGo.push_back(p);
  const bool atLast = rule("counterLast") && toGo.size() == 1 && !next.empty() && same(next[0], toGo[0]);
  if (!atLast && !(next.empty() && toGo.empty())) return;
  const Val last = atLast ? toGo[0] : Val();
  ItemSet have = owned;
  if (atLast) have.add(iid(last));
  auto price = [&](double i) { return cost(owned_id(i)); };
  Arr ownedPath, legs;
  for (const Val& p : path) if (have.has(iid(p)) && price(iid(p)) > 0) ownedPath.push_back(p);
  for (const Val& p : ownedPath) if (!bootIds.has(iid(p)) && price(iid(p)) >= 2000) legs.push_back(p);
  // what you keep: items that grow while held, items a held augment or quest calls for, and an
  // item that answers this game itself, and the build's only penetration item (TS pens)
  // ... and the team's only anti-heal while enemies heal a lot (TS cuts, counterNow)
  Arr pens, cuts;
  for (const Val& p : legs) if (pen_stat(owned_id(iid(p)))) pens.push_back(p);
  for (const Val& p : legs) if (ANTI_HEAL.has(owned_id(iid(p)))) cuts.push_back(p);
  // answersOwned (rule text): the situation list leaves out what you own, so ask it as if you didn't have the item yet
  std::map<double, bool> answers;
  const std::string hlKey = rule("headlinerItems") ? headliner_key(game.get("headliner")) : "";
  const std::string hlWhen = hlKey == "lailusion" ? "Vs shields" : hlKey == "cafecuties" ? "Vs healing" : "";
  auto answering = [&](const Val& p) {
    if (!rule("answersOwned")) return false;
    const double id = iid(p);
    if (const auto f = answers.find(id); f != answers.end()) return f->second;
    Ids without;
    for (double i : have.list()) if (owned_id(i) != owned_id(id)) without.push_back(i);
    bool a = false;
    const Val sits = situational_without(ItemSet::owned(without));
    for (const Val& x : each(sits))
      if (owned_id(iid(x)) == owned_id(id) && !x.get("aug").truthy() &&
          (x.get("why").truthy() || (!hlWhen.empty() && x.get("when").is_str() && x.get("when").str() == hlWhen))) { a = true; break; }
    answers[id] = a;
    if (a) applied("answersOwned");
    return a;
  };
  auto kept = [&](const Val& p) {
    const double i = owned_id(iid(p));
    return STACKING.has(i) || FIRST_BUYS.has(i) || aug_pulled(i) || questLive.has(i) || swapClaimed.has(p) || reason(p).truthy() || answering(p) || (pens.size() == 1 && same(pens[0], p)) ||
           (cuts.size() == 1 && same(cuts[0], p) && !counter_now(i).empty());
  };
  // the best answer to the same threat that fits the build (TS bestAnswer): highest real lead among the legendaries with
  // the threat's stat, of the build's own damage type, no mana for a manaless champion, never a role pair of an owned item
  auto pure_of = [&](double i) -> std::string {
    const Val t = tags(i);
    const bool ap = has_str(t, "ap"), ad = has_str(t, "ad");
    return ap && !ad ? "ap" : ad && !ap ? "ad" : "";
  };
  double nAp = 0, nAd = 0;
  for (const Val& p : legs) {
    const std::string t = pure_of(owned_id(iid(p)));
    if (t == "ap") nAp++;
    else if (t == "ad") nAd++;
  }
  const std::string btype = nAp > nAd ? "ap" : nAd > nAp ? "ad" : "";
  static const Val realLead = data("item-real-lead");
  const Val& realKey = realLead.get("keys").get(gkey);
  const Val realRow = realKey.is_str() ? realLead.get("champions").get(realKey.str()) : Val();
  const Val subs = rule("substitutes") ? k.get("substitutes") : Val();
  static const NumSet PROVEN_MR{2504, 3065, 3111};  // PROVEN "Vs magic damage" items
  // (dataCounters: the situation names the stat, so a data-picked MR item such as Mercurial Scimitar counts as MR)
  auto stat_of = [&](double id, const Val& when) -> std::string {
    if (js::strict_eq(when, Val("Vs magic damage")) && has_str(tags(id), "mr")) return "mr";
    if (js::strict_eq(when, Val("Vs auto attacks")) && has_str(tags(id), "armor")) return "armor";
    return PROVEN_MR.has(id) ? "mr" : has_str(tags(id), "armor") ? "armor" : "";
  };
  auto best_answer = [&](const Val& it, const std::string& stat) -> Val {
    const double id = iid(it);
    if (stat.empty() || bootIds.has(id)) return it;
    double best = -1;
    const auto own = item_score(gchamp, id);
    double top = own ? own->first : -std::numeric_limits<double>::infinity();
    if (realRow.is_obj())
      for (const auto& key : realRow.keys()) {
        const double x = std::stod(key);
        if (x == id || have.has(x) || cost(x) < 2000 || bootIds.has(x) || !has_str(tags(x), stat)) continue;
        if (pure_of(x) != btype) continue;
        if (noMana && has_str(tags(x), "mana")) continue;
        bool pair = false;
        for (double o : have.list()) if (role_pair(gkey, o, x, subs)) { pair = true; break; }
        if (pair) continue;
        const double sc = realRow.get(key).get(0).num();
        if (sc > top && clear_lead(gchamp, x, id)) { top = sc; best = x; }
      }
    if (best < 0) return it;
    double icon = 220000 + best;
    for (double n : {447104.0, 447111.0, 663060.0, 667109.0, 667666.0, 773348.0})
      if (icon_id(n) == best) { icon = n; break; }
    const std::string pre = js::strip_png_id(sv(it.get("icon")));
    return Val::obj({{"name", recipe(best).get(0)}, {"icon", Val(pre + js::num_str(icon) + ".png")}, {"when", it.get("when")},
                     {"why", it.get("why")}, {"proven", Val(true)}});
  };
  for (const Val& it0 : swapOrdered) {
    if (!it0.get("proven").truthy() || it0.get("aug").truthy()) continue;
    const std::string stat = stat_of(iid(it0), it0.get("when"));
    const Val it = best_answer(it0, stat);
    const double id = iid(it);
    if (have.has(id) || have.has(owned_id(id))) continue;
    // a damage build keeps its damage: a legendary answer of neither type waits
    if (!btype.empty() && !bootIds.has(id) && pure_of(id) != btype) continue;
    // defensive boots that cost this champion damage even against their best case (bootsTradeoff)
    if (rule("bootsTradeoff") && (id == MERCURY || id == STEELCAPS)) {
      const Val& bc = data("boots-tradeoff").get("champions");
      const Val v = bc.get(key_in_or(bc, gchamp)).get(js::num_str(id));
      if (v.truthy() && v.get(0).num() <= -1) continue;
    }
    Val clashO;
    for (const Val& p : ownedPath) if (rules.clash(iid(p), id) && !TIER1_BOOTS.has(iid(p))) { clashO = p; break; }
    Val ans;
    if (rule("enemyAnswers") && !gchamp.empty())
      for (const Val& a : each(data("enemy-answers").get("champions").get(champ_key(gchamp))))
        if (a.get(0).num() == id) { ans = a; break; }
    Val tgt = clashO;
    if (tgt.nullish()) for (const Val& p : ownedPath) if (rules.substitute(iid(p), id)) { tgt = p; break; }
    if (tgt.nullish() && ans.truthy()) for (const Val& p : ownedPath) if (iid(p) == ans.get(2).num()) { tgt = p; break; }
    if (tgt.nullish()) {
      if (bootIds.has(id)) {
        for (const Val& p : ownedPath) if (bootIds.has(iid(p))) { tgt = p; break; }
      } else {
        // the item the champion's own real games score lowest, the later one on a tie (TS weakest); counterLast: the last one
        double low = 0;
        for (size_t x = legs.size(); x-- > 0;) {
          if (kept(legs[x])) continue;
          const auto r = item_score(gchamp, owned_id(iid(legs[x])));
          const double worth = r ? r->first : INF;
          if (tgt.nullish() || (!atLast && worth < low)) { tgt = legs[x]; low = worth; }
        }
      }
    }
    if (!tgt.truthy()) continue;
    const double t0 = iid(tgt);
    // boots only for boots (selling boots late for a legendary: -2.6 +- 2.4 pts, archive 2026-11-27)
    if (bootIds.has(t0) != bootIds.has(id) || ((!same(tgt, clashO) || answering(tgt)) && kept(tgt))) continue;
    // never trade an item that already answers the threat
    if (!stat.empty() && has_str(tags(owned_id(t0)), stat)) continue;
    {
      bool c = false;
      for (double o : have.list()) if (o != t0 && rules.clash(o, id) && !(bootIds.has(o) && bootIds.has(id))) { c = true; break; }
      if (c) continue;
    }
    // data first: the champion's real games mustn't clearly favour the item you'd sell
    if (data_veto(gchamp, id, owned_id(t0))) { applied("dataVeto"); continue; }
    if (atLast) {
      if (!same(tgt, last)) break;  // it would sell another item: that waits for the full build
      // in the shop with the gold for the planned item but not for the counter: the planned item now
      auto whole = [&](double i) { return buy_now(k, owned_id(i), owned, game.get("gold").num_or(0), gchamp, false, &gitems).get("whole").truthy(); };
      if (game.get("dead").truthy() && whole(t0) && !whole(id)) break;
    }
    const Val item = Val::obj({{"name", it.get("name")}, {"icon", it.get("icon")}});
    const double at = ref_index(path, tgt);
    splice(path, at, 1, Arr{item});
    for (Val& x : coreItems) if (same(x, tgt)) x = item;
    for (Val& x : rest) if (same(x, tgt)) x = item;
    next = Arr{item};
    if (!atLast) {
      fullSwap = true;
      fullSwapItem = item;
      fullSwapSold = tgt;
      fullSwapRefund = sell_value(owned_id(t0));
    }
    swapAt.set(item, sv(it.get("why")) + (atLast ? " It takes " + sv(tgt.get("name")) + "'s place." : " Sell " + sv(tgt.get("name")) + " for it."));
    Val old;
    for (const Val& x : swaps) if (iid(x.get("item")) == id) { old = x; break; }
    if (old.truthy()) {
      old.set("replaces", tgt);
      old.set("at", Val(at));
    } else
      swaps.push_back(Val::obj({{"item", it},
                                {"replaces", tgt},
                                {"at", Val(at)},
                                {"why", it.get("why")},
                                {"kind", Val("proven")},
                                {"label", Val(situation_label(it.get("when")))}}));
    Arr lit2;
    for (const Val& x : path) {
      const std::string* sw = swapAt.find(x);
      const Val w = sw ? Val(*sw) : is_pen(x) ? Val(penWhy) : js::coalesce(reason(x).get("why"), Val(""));
      if (w.truthy()) lit2.push_back(Val::obj({{"item", x}, {"why", w}}));
    }
    lit = std::move(lit2);
    applied("provenCounters");
    applied(atLast ? "counterLast" : "fullBuildSwap");
    break;
  }
}

// Why each path item is there
std::string PlanRun::why_of(const Val& it, size_t i0) {
  const double i = static_cast<double>(i0);
  if (const std::string* sw = swapAt.find(it)) return *sw;
  if (is_owned(it)) return "You have it.";
  if (is_pen(it)) return penWhy;
  if (const std::string* hw = heldWhy.find(it)) return *hw;
  const Val r = reason(it);
  Val tm;
  for (const Val& t : timing) if (same(t.get("item"), it)) { tm = t; break; }
  std::string b;
  if (const std::string* bw = beatsWhy.find(it)) b = *bw;
  else if (const std::string* cw = convWhy.find(it)) b = *cw;
  else if (const std::string* tw = typeWhy.find(it)) b = *tw;
  else if (route.truthy() && !picked.get("style").truthy()) {
    if (i < coreLen) {
      if (!route.get("need").is_null())
        b = aug_name(arch.get("augment").num()) + ": " + (route.get("reach").truthy() ? "reaches" : "heads for") + " " + sv(route.get("need")) +
            " Ability Haste, so Hawkshot and R refresh each other (keep Hawkshot at rank " + sv(route.get("eRank")) + ").";
      else
        b = aug_name(arch.get("augment").num()) + ": Ability Haste for Hawkshot and R.";
    } else {
      b = "Rest of the AP build, best DeepScore first.";
    }
  } else if (picked.get("style").truthy()) {
    b = "Switched to " + sv(picked.get("style")) + (picked.get("because").truthy() ? " for " + sv(picked.get("because")) : std::string()) +
        (picked.get("classWide").truthy() ? ": usual item for that style" : "") + ".";
  } else if (i < coreLen) {
    b = "Core: the most played build here with the best DeepScore.";
  } else if (slotRows.truthy()) {
    b = slot_name(i - coreLen) + " item: players usually buy it " + slot_name(i - coreLen) + ".";
  } else {
    b = "Usually finishes this build.";
  }
  const std::string* up = upgraded.find(iid(it));
  const bool hasUp = up && !up->empty();
  if (hasUp) applied("upgradeLabel");
  std::string q;
  for (const auto& [x, s] : questAt.order) if (iid(x) == iid(it)) { q = s; break; }
  std::vector<std::string> parts{tm.truthy() ? "Earlier: " + sv(tm.get("because")) + "." : "", !q.empty() ? q + "." : "", b,
                                 hasUp ? *up + " upgrades it." : "", r.truthy() ? sv(r.get("when")) + ": " + sv(r.get("why")) : ""};
  std::vector<std::string> kept;
  for (auto& p : parts) if (!p.empty()) kept.push_back(p);
  return js::join(kept, " ");
}

// Tips, most useful first.
void PlanRun::tips_part() {
  // styleSkills: a switched build levels like that build's own players do
  styleOrder = Val();
  if (rule("styleSkills") && picked.get("style").truthy() && !augSkill.truthy() && !route.truthy()) {
    Val found;
    for (const Val& b : each(champ0.get("builds"))) {
      const Val st = b.get("style");
      const auto nm = style_name(sv(st));
      const Val shown = nm ? Val(*nm) : st;
      if (same(shown, picked.get("style"))) { found = b; break; }
    }
    styleOrder = found.get("skills");
  }
  if (styleOrder.get("length").truthy() && js::to_string(styleOrder) != js::to_string(js::coalesce(champ.get("skills"), Val::arr())))
    applied("styleSkills");
  sp = split_for(styleOrder.get("length").truthy() ? styleOrder : champ.get("skills"),
                 !augSkill.truthy() && !route.truthy() && !styleOrder.get("length").truthy() ? champ0.get("skillSplit") : Val(), taken);
  if (sp.get("tipped").truthy()) applied("splitAugments");
  // statSkills: a kit whose level-ups buy stats (Aphelios) buys them in the simulator's order, and the tip names the stat.
  static const Val STAT_SKILLS = data("stat-skills").get("champions");
  const Val stat = rule("statSkills") ? STAT_SKILLS.get(gkey) : Val();
  const std::string point = skill_up(stat.truthy() ? stat.get("order") : sp.get("order"), js::coalesce(game.get("skills"), Val::arr()), game.get("level").num_or(0), taken, gchamp,
                                     route.get("eRank").num_or(5), stat.truthy() ? Val() : sp.get("split"), champ0.get("ranks"));
  if (stat.truthy() && !point.empty()) applied("statSkills");
  const Val label = stat.truthy() && !point.empty() ? stat.get("labels").get(point) : Val();
  if (!point.empty())
    tips.push_back(label.truthy() ? Val::obj({{"rank", Val(1)}, {"kind", Val("skill")}, {"text", Val(point)}, {"label", label}})
                                  : Val::obj({{"rank", Val(1)}, {"kind", Val("skill")}, {"text", Val(point)}}));
  const std::string shop = game.get("dead").truthy() ? "You're dead: a good time to shop." : game.get("t").num_or(999) < 60 ? "In base: a good time to shop." : "";
  if (!shop.empty()) tips.push_back(Val::obj({{"rank", Val(0)}, {"kind", Val("shop")}, {"text", Val(shop)}}));
  // fullBuildSwap: sell, then buy the swap whole in one visit, once the sell value plus your gold covers it
  const double swapCost = fullSwap && k.truthy() ? js::coalesce(recipe(owned_id(iid(fullSwapItem))).get(1), Val(INF)).num() : INF;
  const bool swapNow = fullSwap && game.get("gold").num_or(0) + fullSwapRefund >= swapCost;
  if (fullSwap && k.truthy() && !shop.empty() && rule("shopTips") && swapNow) {
    tips.push_back(Val::obj({{"rank", Val(2)}, {"kind", Val("sell")}, {"item", Val(owned_id(iid(fullSwapSold)))},
                             {"text", Val("Full build: sell " + sv(fullSwapSold.get("name")) + " for " + sv(fullSwapItem.get("name")) + ".")}}));
    tips.push_back(Val::obj({{"rank", Val(2)}, {"kind", Val("buy")}, {"item", Val(iid(fullSwapItem))},
                             {"text", Val("Your gold buys " + sv(fullSwapItem.get("name")) + " now.")}}));
  }
  shop_tips();
  // the next item's buy tip (its place in tips), and what Tear and that tip take off your gold
  int itemTip = -1;
  double tearPaid = 0, itemPaid = 0;
  if (rule("shopTips") && !shop.empty() && k.truthy() && !next.empty() && !fullSwap) {
    // partPick: anti-heal parts first on the counterInCore test (2+ enemies heal a lot, no ally applies it steadily)
    buy_anti = healer_count(js::coalesce(game.get("enemies"), Val::arr())) >= 2 && !ally_anti_heal(game.get("allies"));
    // tearEarly: Tear of the Goddess first while no legendary is finished and a Tear item is 2nd or 3rd
    double gold = game.get("gold").num_or(0);
    const double tearCost = js::coalesce(recipe(TEAR_OF_THE_GODDESS).get(1), Val(INF)).num();
    bool tearHeld = false;
    for (double i : owned) if (i == TEAR_OF_THE_GODDESS || TEAR_ITEMS.has(i)) { tearHeld = true; break; }
    Arr legs;
    for (const Val& it : path) if (recipe(owned_id(iid(it))).get(1).num_or(0) >= 2000 && !bootIds.has(owned_id(iid(it)))) legs.push_back(it);
    int tearAt = -1;
    for (size_t n = 0; n < legs.size(); ++n) if (TEAR_ITEMS.has(owned_id(iid(legs[n])))) { tearAt = static_cast<int>(n); break; }
    int heldCount = 0;
    for (double i : heldNow) if (cost(owned_id(i)) > 0 && !STAT_BONUS_IDS.has(owned_id(i))) heldCount++;
    if (rule("tearEarly") && finished == 0 && !noMana && !tearHeld && (tearAt == 1 || tearAt == 2) && !TEAR_ITEMS.has(owned_id(iid(next[0]))) && gold >= tearCost && heldCount < 6) {
      tips.push_back(Val::obj({{"rank", Val(2)}, {"kind", Val("buy")}, {"item", Val(TEAR_OF_THE_GODDESS)},
                               {"text", Val("Buy Tear of the Goddess now (" + js::num_str(tearCost) + " gold): it stacks for " + sv(legs[tearAt].get("name")) + " later.")}}));
      gold -= tearCost;
      tearPaid = tearCost;
      heldNow.push_back(TEAR_OF_THE_GODDESS);
      applied("tearEarly");
    }
    const Val buy = buy_now(k, iid(next[0]), owned, gold + sellRefund, gchamp, buy_anti, &heldNow);
    if (buy.truthy()) {
      if (!buy.get("whole").truthy() && rule("partPick")) applied("partPick");
      itemPaid = buy.get("cost").num_or(0) + buy.get("also").get("cost").num_or(0) - sellRefund;
      itemTip = static_cast<int>(tips.size());
      tips.push_back(buy_tip_of(buy));
    }
  }
  auto has = [&](const Val& it, std::string_view kind) { return has_str(tags(iid(it)), kind); };
  if (nearCap) tips.push_back(Val::obj({{"rank", Val(3)}, {"kind", Val("cap")}, {"text", Val("Attack speed is near Mayhem's 5.0 cap: attack-speed items moved back.")}}));
  else if (rule("hasteMath") && haste.num() >= 100 && !next.empty() && next[0].truthy() && has(next[0], "haste")) {
    const double h = haste.num();
    tips.push_back(Val::obj({{"rank", Val(3)},
                             {"kind", Val("haste")},
                             {"text", Val("You have " + js::num_str(js::math_round(h)) + " ability haste: cooldowns are " +
                                          js::num_str(js::math_round((h / (100 + h)) * 100)) + "% shorter.")}}));
  }
  if (stack > 0) {
    const Val n0 = next.empty() ? Val() : next[0];
    tips.push_back(Val::obj({{"rank", Val(4)}, {"kind", Val("stacking")}, {"item", Val(iid(n0))}, {"text", Val(sv(n0.get("name")) + " stacks over time, so it goes first.")}}));
  }
  {
    Val t;
    const Val n0 = next.empty() ? Val() : next[0];
    for (const Val& x : timing) if (n0.truthy() && same(x.get("item"), n0)) { t = x; break; }
    if (t.nullish()) t = timing.empty() ? Val() : timing[0];
    if (t.truthy())
      tips.push_back(Val::obj({{"rank", Val(4)},
                               {"kind", Val("timing")},
                               {"item", Val(iid(t.get("item")))},
                               {"text", Val(sv(t.get("item").get("name")) + " next: " + sv(t.get("because")) + ".")}}));
  }
  if (fullSell)
    tips.push_back(Val::obj({{"rank", Val(3)},
                             {"kind", Val("sell")},
                             {"item", Val(*fullSell)},
                             {"text", Val(std::string(cost(*fullSell) >= 2000 ? "Full build" : "Inventory full") + ": sell " + sv(recipe(*fullSell).get(0)) +
                                          " for " + sv(next[0].get("name")) + ".")}}));
  // Stat Bonus and elixirs on death (fullBuildShop): the simulator's values per champion, weighed over the time left
  const std::vector<double> vals = rule("fullBuildShop") && k.truthy() && !shop.empty() ? elixir_values(game.get("champ"), game.get("level").num_or(0)) : std::vector<double>{};
  if (!vals.empty() && game.get("level").num_or(0) < 9) {
    // both need level 9 (item data)
  } else if (!vals.empty()) {
    const double level = game.get("level").num_or(0);
    const double n0 = next.empty() ? 0 : iid(next[0]);
    const Val r0 = n0 ? recipe(n0) : Val();
    double have0 = 0;
    // the next item's direct parts you hold, each held item once
    if (r0.truthy()) {
      Ids pool;
      for (double i : gitems) pool.push_back(owned_id(i));
      for (const Val& c : each(r0.get(2))) {
        auto it = std::find(pool.begin(), pool.end(), c.num());
        if (it == pool.end()) continue;
        pool.erase(it);
        have0 += recipe(c.num()).get(1).num_or(0);
      }
    }
    auto part_cost = [&](const Val& id) { return id.nullish() ? 0.0 : recipe(id.num()).get(1).num_or(0); };
    // gold the item tips spend now
    const double spent = swapNow ? r0.get(1).num_or(0) - have0 - fullSwapRefund : itemPaid;
    const double left = minutes_left(level);
    const double gpm = data("elixir-values").get("gpm").get(js::num_str(std::min(18.0, std::max(6.0, level)))).num_or(800);
    const double gold = game.get("gold").num_or(0) - tearPaid;
    Ids running;
    for (const Val& e : each(game.get("elixirs"))) running.push_back(e.num());
    // power now against the long run: gold spent here pushes every later buy back by gold / gpm minutes, the rest of
    // the build (next item's value per gold) and then the Stat Bonuses after it (as build-engine.ts)
    double toBuild = 0;
    for (const Val& it : path) if (!is_owned(it)) toBuild += part_cost(Val(iid(it)));
    toBuild = std::max(0.0, toBuild - have0 - fullSwapRefund);
    const double spend = gold + gpm * left;
    // gold toward an item never counts for less than the same gold in Stat Bonuses (as build-engine.ts)
    const double anvilRate = std::max(0.0, vals[3]) / 750;
    const double perGold = (std::max((vals.size() > 4 ? vals[4] : 0.0) / 1000, anvilRate) * std::min(toBuild, spend) +
                            anvilRate * std::max(0.0, spend - toBuild)) / gpm;
    const bool done = toBuild <= gold;
    // elixirs wait for the build too (as plan: Nico's card "Only after full build")
    const std::vector<double> pick = done ? consumable_pick(vals, left, gold - spent, running, perGold, 0) : std::vector<double>{};
    const std::string why = done ? (n0 ? "That finishes your build" : "Build done") : "Worth more now than its gold toward your build";
    const bool mid = !done;
    double paid = 0;
    for (double id : pick) paid += id == STAT_BONUS ? 750 : 500;
    if (mid && itemTip >= 0 && paid > gold - spent) {
      // the item no longer fits the gold, so nothing is sold for it either (its sell tip comes after the buy tip)
      if (fullSell)
        for (std::size_t i = 0; i < tips.size(); i++)
          if (tips[i].get("kind").is_str() && tips[i].get("kind").str() == "sell") { tips.erase(tips.begin() + static_cast<std::ptrdiff_t>(i)); break; }
      // a Tear bought first (tearEarly) has its slot already
      Ids held = gitems;
      if (tearPaid > 0) held.push_back(TEAR_OF_THE_GODDESS);
      const Val b = buy_now(k, n0, owned, gold - paid, gchamp, buy_anti, &held);
      if (b.truthy()) tips[itemTip] = buy_tip_of(b);
      else tips.erase(tips.begin() + itemTip);
    }
    for (double id : pick)
      tips.push_back(id == STAT_BONUS ? Val::obj({{"rank", Val(2)}, {"kind", Val("anvil")}, {"item", Val(STAT_BONUS)}, {"text", Val(why + ": buy a Stat Bonus (permanent stat).")}})
                                      : Val::obj({{"rank", Val(2)},
                                                  {"kind", Val("elixir")},
                                                  {"item", Val(id)},
                                                  {"text", Val(why + ": buy " + sv(js::coalesce(recipe(id).get(0), Val("an elixir"))) + " (3 minutes).")}}));
    if (!pick.empty()) applied("fullBuildShop");
  } else if (rule("fullBuildShop") && k.truthy() && !shop.empty() && next.empty()) {
    // no simulator values for this champion: the old rule (Stat Bonus, else the elixir of its damage type)
    double nfull = 0;
    for (double i : owned.list()) if (cost(i) >= 2000 && !bootIds.has(i)) nfull++;
    const bool fullSlots = nfull >= 5;
    const double gold = game.get("gold").num_or(0);
    if (fullSlots && gold >= 750 && game.get("level").num_or(0) >= 9) {
      tips.push_back(Val::obj({{"rank", Val(2)}, {"kind", Val("anvil")}, {"item", Val(STAT_BONUS)}, {"text", Val("Build done: buy a Stat Bonus (permanent stat).")}}));
      applied("fullBuildShop");
    } else if (fullSlots && gold >= 500) {
      const bool magic = build_magic();
      double ntank = 0;
      for (const Val& it : build) {
        const Val t = tags(iid(it));
        if ((has_str(t, "armor") || has_str(t, "mr")) && !has_str(t, "ad") && !has_str(t, "ap")) ntank++;
      }
      const bool tank = ntank >= 3;
      const double elixir = tank ? 2138 : magic ? 2139 : 2140;
      tips.push_back(Val::obj({{"rank", Val(2)},
                               {"kind", Val("elixir")},
                               {"item", Val(elixir)},
                               {"text", Val("Build done: buy " + sv(js::coalesce(recipe(elixir).get(0), Val("an elixir"))) + " (3 minutes).")}}));
      applied("fullBuildShop");
    }
  }
  sell_mismatch();
  js::sort_by(tips, [](const Val& x, const Val& y) { return x.get("rank").num() - y.get("rank").num(); });
}

// Inventory full: what to sell so the next item fits (shopTips), worked out before the buy tip.
void PlanRun::shop_tips() {
  heldNow = gitems;
  if (!(rule("shopTips") && k.truthy() && !next.empty() && !fullSwap)) return;
  // the Stat Bonus anvil takes no inventory slot
  double slots = 0;
  for (double i : gitems) if (cost(owned_id(i)) > 0 && !bootIds.has(owned_id(i)) && !STAT_BONUS_IDS.has(owned_id(i))) slots++;
  {
    bool b = false;
    for (double i : owned.list()) if (bootIds.has(i)) { b = true; break; }
    slots += b ? 1 : 0;
  }
  // upgrading boots you started takes no new slot: never sell for them
  const double n0 = iid(next[0]);
  bool bootUpgrade = false;
  if (bootIds.has(n0)) for (double i : owned.list()) if (bootIds.has(i)) { bootUpgrade = true; break; }
  // nor when you hold one of its parts: buying it uses that part's slot
  std::function<void(double, NumSet&)> parts0 = [&](double id, NumSet& acc) {
    const Val list = recipe(id).get(2);
    for (const Val& cv : each(list)) {
      const double c = cv.num();
      if (!acc.has(c)) {
        acc.add(c);
        parts0(c, acc);
      }
    }
  };
  auto parts = [&](double id) {
    NumSet acc;
    parts0(id, acc);
    return acc;
  };
  bool holdsPart = false;
  for (double i : owned.list()) if (parts(n0).has(i)) { holdsPart = true; break; }
  if (!(slots >= 6 && !bootUpgrade && !holdsPart)) return;
  NumSet inBuild;
  for (const Val& it : build) inBuild.add(owned_id(iid(it)));
  for (const Val& it : path) inBuild.add(owned_id(iid(it)));
  // parts of path items you still have to buy are kept, and of situational items this game calls for
  NumSet keep;
  {
    Arr l;
    for (const Val& it : path) if (!is_owned(it)) l.push_back(it);
    for (const Val& x : all) if (x.get("why").truthy()) l.push_back(x);
    for (const Val& it : l) {
      keep.add(iid(it));
      for (double p : parts(iid(it))) keep.add(p);
    }
  }
  // sell what loses least first: a starter or a stray part before a finished item off the path
  Ids junk;
  for (double i : owned.list())
    if (cost(i) > 0 && !inBuild.has(i) && !keep.has(i) && !bootIds.has(i) && !STAT_BONUS_IDS.has(i) && !CONSUMABLES.has(i)) junk.push_back(i);
  // your only anti-heal goes last while an enemy heals a lot and no ally applies it
  const bool healerNear = healer_count(js::coalesce(game.get("enemies"), Val::arr())) >= 1 && !ally_anti_heal(game.get("allies"));
  auto lastAnti = [&](double i) {
    if (!healerNear || !ANTI_HEAL.has(i)) return 0;
    for (double o : owned.list()) if (o != i && ANTI_HEAL.has(o)) return 0;
    return 1;
  };
  js::sort_by(junk, [&](double a, double b) { return or_num(or_num((cost(a) >= 2000 ? 1 : 0) - (cost(b) >= 2000 ? 1 : 0), lastAnti(a) - lastAnti(b)), cost(a) - cost(b)); });
  // never a finished item for boots
  std::optional<double> sell;
  for (double i : junk) if (!bootIds.has(n0) || cost(i) < 2000) { sell = i; break; }
  const double costN = recipe(n0).get(1).num_or(INF);
  const double refund = sell ? sell_value(*sell) : 0;
  if (!(sell && game.get("gold").num_or(0) + refund >= costN)) return;
  fullSell = sell;
  sellRefund = refund;
  for (std::size_t i = 0; i < heldNow.size(); i++)
    if (owned_id(heldNow[i]) == *sell) { heldNow.erase(heldNow.begin() + static_cast<std::ptrdiff_t>(i)); break; }
}

// Sell pushback (sellMismatch): exactly one finished item of the other damage type than the champion's own build.
void PlanRun::sell_mismatch() {
  // The path drop doesn't wait on other sell tips either: an inventory-full tip had skipped it (archive check 2026-12-01);
  // only the new sell tip itself waits on them
  bool sellTipBefore = false;
  for (const Val& t : tips) if (t.get("kind").is_str() && t.get("kind").str() == "sell") { sellTipBefore = true; break; }
  if (!(rule("sellMismatch") && k.truthy() && !fullSwap && !next.empty() && next[0].truthy() && !picked.get("style").truthy())) return;
  // the champion's type only when every build style's core agrees
  std::vector<std::string> own0;
  {
    Arr cores;
    append(cores, champ0.get("items"));
    for (const Val& b : each(champ0.get("builds"))) append(cores, b.get("items"));
    for (const Val& it : cores) {
      const std::string p = pure(iid(it));
      if (!p.empty()) own0.push_back(p);
    }
  }
  const Val ts = champ0.get("typeShare");
  std::string type;
  if (ts.truthy() && !ts.get("ap").is_undef() && !ts.get("ad").is_undef())
    type = ts.get("ad").num() < TYPE_MIN ? "ap" : ts.get("ap").num() < TYPE_MIN ? "ad" : "";
  else {
    bool every = true;
    for (const auto& t : own0) if (t != own0[0]) { every = false; break; }
    type = !own0.empty() && every ? own0[0] : "";
  }
  // and never an item the champion's own data lists anywhere
  NumSet known;
  {
    Arr bs{champ0};
    append(bs, champ0.get("builds"));
    for (const Val& b : bs) {
      Arr l;
      append(l, b.get("items"));
      append(l, b.get("rest"));
      append(l, b.get("full"));
      append(l, b.get("later"));
      flat_key(l, b.get("laterSlots"), "items");
      for (const Val& it : l) known.add(owned_id(iid(it)));
    }
  }
  const bool converts = any_taken(TO_AP) || any_taken(TO_AD);
  const bool critAug = any_taken(CRIT_AUGMENTS);
  // nor a support item of the champion's own enchanter style, as enchanter builds use it across champions (1.4.53)
  NumSet styleItems;
  {
    const auto sk = key_in(picks.get("builds"), gchamp);
    bool mineEnch = false;  // mineSt.has("enchanter")
    if (sk) for (const Val& x : each(picks.get("builds").get(*sk))) if (js::strict_eq(x.get(0), Val("enchanter"))) mineEnch = true;
    const Val builds = js::coalesce(picks.get("builds"), Val::obj());
    for (const auto& [ck, b] : builds.entries()) {
      for (const Val& e : each(b)) {
        if (!(js::strict_eq(e.get(0), Val("enchanter")) && mineEnch)) continue;
        for (const Val& part : {e.get(3), e.get(4)}) {
          // TS: [...c3, ...rest] throws on a missing list
          if (!part.is_arr()) throw std::runtime_error("TypeError: " + js::to_string(part) + " is not iterable (cannot read property Symbol(Symbol.iterator))");
          for (const Val& it : each(part)) styleItems.add(base(it.num()));
        }
      }
    }
  }
  Ids off;
  for (double i : owned.list()) {
    if (!(cost(i) >= 2000 && !bootIds.has(i) && !type.empty() && !pure(i).empty() && pure(i) != type && !known.has(i) && !styleItems.has(base(i)) && !(aug_pulled(i) && kit_fit(i)) && !questLive.has(i) &&
          !opens(i) && !(critAug && has_str(tags(i), "crit"))))
      continue;
    // nor a quest's reward: the quest items are gone, the reward is what they became
    bool reward = false;
    for (double a : taken) {
      const auto qr = quest_reward(a);
      if (qr && *qr == i) { reward = true; break; }
    }
    if (!reward) off.push_back(i);
  }
  const double costN = recipe(iid(next[0])).get(1).num_or(INF);
  if (!(!type.empty() && !converts && off.size() == 1 && pure(iid(next[0])) != pure(off[0]) && !bootIds.has(iid(next[0])))) return;
  applied("sellMismatch");
  if (!sellTipBefore && game.get("gold").num_or(0) + sell_value(off[0]) >= costN) {
    tips.push_back(Val::obj({{"rank", Val(2)},
                             {"kind", Val("sell")},
                             {"item", Val(off[0])},
                             {"text", Val("Sell " + sv(recipe(off[0]).get(0)) + " for " + sv(next[0].get("name")) + ": it doesn't fit this build.")}}));
    applied("sellMismatch");
  }
  // the path no longer keeps what the tip sells; the item it displaced comes back
  double j = -1;
  for (size_t x = 0; x < path.size(); ++x) if (owned_id(iid(path[x])) == off[0]) { j = static_cast<double>(x); break; }
  if (j < 0) return;
  Val row;
  for (const Val& r : each(slotRows)) if (owned_id(iid(r.get("it"))) == off[0]) { row = r; break; }
  const Val* wasp = displaced.find(off[0]);
  const Val was = wasp ? *wasp : Val();
  auto free = [&](const Val& x) {
    const double xid = iid(x);
    for (const Val& it : path) if (iid(it) == xid) return false;
    for (size_t n = 0; n < path.size(); ++n) if (static_cast<double>(n) != j && rules.clash(iid(path[n]), xid)) return false;
    return true;
  };
  Val back = was.truthy() && free(was) ? was : Val();
  if (back.nullish()) {
    for (const Val& x : each(row.get("alts"))) {
      const double xid = iid(x);
      bool inP = false;
      for (const Val& it : path) if (iid(it) == xid) { inP = true; break; }
      if (inP || owned_id(xid) == off[0]) continue;
      bool c = false;
      for (size_t n = 0; n < path.size(); ++n) if (static_cast<double>(n) != j && rules.clash(iid(path[n]), xid)) { c = true; break; }
      if (!c) { back = x; break; }
    }
  }
  if (back.truthy()) path[static_cast<size_t>(j)] = back;
  else {
    splice(path, j, 1);
    j = -1;  // the sold item left the path: every item left counts in free() (archive 2026-12-10, Morgana)
    // nothing held its place: the champion's next listed item of the build's type fills the last slot
    Arr later;
    for (const Val& r : each(slotRows)) {
      later.push_back(r.get("it"));
      append(later, r.get("alts"));
    }
    append(later, champ.get("rest"));
    append(later, champ.get("full"));
    Val fill;
    for (const Val& x : later)
      if (free(x) && !is_owned(x) && !bootIds.has(iid(x)) && owned_id(iid(x)) != off[0] && pure(iid(x)) != pure(off[0])) { fill = x; break; }
    if (fill.truthy() && path.size() < 6) path.push_back(fill);
  }
  // the lines follow the items
  why.clear();
  for (size_t i = 0; i < path.size(); ++i) why.push_back(why_of(path[i], i));
}

Val PlanRun::result() {
  Arr reasons;
  for (const Val& it : path) {
    const Val r = why_best(iid(it), gchamp, sv(js::coalesce(champ.get("name"), game.get("champ"))), taken, whyData, profiles, champ.get("typeShare"));
    if (r.truthy()) applied("whyBest");
    reasons.push_back(r);
  }
  Val baseNext = Val(nullptr);
  for (const Val& it : baseList) if (!is_owned(it)) { baseNext = js::coalesce(it, Val(nullptr)); break; }
  Val bp = Val::arr();
  if (k.truthy()) {
    const bool magic = build_magic(path);
    NumSet known;
    {
      Arr l;
      append(l, champ0.get("items"));
      append(l, champ0.get("rest"));
      append(l, champ0.get("full"));
      append(l, champ0.get("situational"));
      flat_key(l, champ0.get("laterSlots"), "items");
      l.insert(l.end(), path.begin(), path.end());
      for (const Val& it : l) known.add(iid(it));
    }
    const auto ck = picks.truthy() ? key_in(picks.get("champions"), gchamp) : std::nullopt;
    NumSet pool;
    if (ck && !ck->empty() && picks.truthy())
      for (const Val& r : each(picks.get("champions").get(*ck))) pool.add(r.get(0).num());
    bp = breakpoints(js::coalesce(game.get("enemies"), Val::arr()), game.get("level").num_or(18), magic, known, pool);
    for (const Val& b : each(bp)) if (b.get("passed").truthy()) { applied("breakpoints"); break; }
    if (bp.size() > 0 && has_fight_stats(js::coalesce(game.get("enemies"), Val::arr()), game.get("level").num_or(18))) applied("enemyFightStats");
  }
  // again after the swaps and sell tips: one of them can take the moved pen item out of the path (archive check 2026-12-01)
  if (used.has("penSecond")) {
    bool inP = false;
    for (const Val& it : path) if (num_eq(penNow.get("id"), owned_id(iid(it)))) { inP = true; break; }
    if (!inP) used.erase("penSecond");
  }
  Arr heldPath;
  for (const Val& it : path) heldPath.push_back(held_form(it, gitems, k));
  Arr whyv;
  for (const auto& w : why) whyv.push_back(Val(w));
  Val switched = Val(nullptr);
  if (picked.get("style").truthy()) {
    const Val n0 = next.empty() ? Val() : next[0];
    switched = Val::obj({{"style", picked.get("style")},
                         {"because", js::coalesce(picked.get("because"), Val(""))},
                         {"classWide", Val(picked.get("classWide").truthy())},
                         {"instead", baseNext.truthy() && n0.truthy() && iid(baseNext) != iid(n0) ? baseNext : Val(nullptr)}});
  } else if (route.truthy() && arch.truthy()) {
    switched = Val::obj({{"style", Val(sv(arch.get("style")) + " (haste for the loop)")},
                         {"because", Val(aug_name(arch.get("augment").num()))},
                         {"classWide", Val(false)},
                         {"instead", Val(nullptr)}});
  }
  Arr rulesv;
  for (const auto& r : used) rulesv.push_back(Val(r));
  Val empower = Val(nullptr);
  if (rule("pentakillBuild") && styleOrder.get("length").truthy() && !same(styleOrder.get(0), js::coalesce(champ0.get("skills"), Val::arr()).get(0))) {
    const Val s0 = styleOrder.get(0);
    bool emp = false;
    for (const auto& e : EMPOWERS) if (s0.is_str() && s0.str() == e.first && e.second != 0) { emp = true; break; }
    if (emp) empower = s0;
  }
  Val out = Val::obj({{"path", Val(std::move(heldPath))},
                      // sellMismatch can take an item out of the core
                      {"coreLen", Val(std::min(static_cast<double>(coreItems.size()), static_cast<double>(path.size())))},
                      {"next", Val(next)},
                      {"why", Val(std::move(whyv))},
                      {"lit", Val(lit)},
                      {"swaps", Val(swaps)},
                      {"pointers", Val(pointers)},
                      {"switched", switched},
                      {"timing", Val(timing)},
                      {"tips", Val(tips)},
                      {"rules", Val(std::move(rulesv))},
                      {"reasons", Val(std::move(reasons))},
                      {"luckyStyle", js::coalesce(alt.get("style"), Val(nullptr))},
                      {"empower", empower},
                      {"skills", sp.get("order")},
                      {"skillSplit", sp.get("split")},
                      {"breakpoints", bp}});
  // opened: path items an augment you took put there, with that augment (the app rings them)
  {
    Arr opened;
    std::vector<double> seen;
    std::vector<Converted> both(converted);
    both.insert(both.end(), adopted.begin(), adopted.end());
    for (const auto& c : both) {
      const double id = iid(c.item);
      bool inPath = false;
      for (const Val& x : path) if (iid(x) == id) { inPath = true; break; }
      if (!inPath || std::find(seen.begin(), seen.end(), id) != seen.end()) continue;
      seen.push_back(id);
      opened.push_back(Val::obj({{"id", Val(id)}, {"by", Val(c.by)}, {"projected", Val(c.projected)}}));
    }
    out.set("opened", Val(std::move(opened)));
  }
  // nextAlts: up to two ranked options for the next item (the opening's replaced item, then its slot's alternatives)
  {
    Arr alts;
    if (!next.empty()) {
      const double id = iid(next[0]);
      std::vector<double> ids, held = owned.list();
      for (const Val& x : path) ids.push_back(iid(x));
      for (double i : ids) if (i != id) held.push_back(i);
      std::vector<Val> list;
      // a held stacking part (a Tear) opens the items built from it when no unbought path item uses it (TS nextAlts)
      {
        std::vector<double> unbought;
        for (const Val& x : path) if (!owned.has(iid(x))) unbought.push_back(iid(x));
        for (double p0 : rule("heldPartOpens") ? owned.list() : Ids{}) {
          if (!STACKING.has(p0) || !recipe(p0).truthy()) continue;
          bool used = false;
          for (double i : unbought) if (parts_of(i).has(p0)) { used = true; break; }
          if (used) continue;
          auto from = [&](double i) { return parts_of(i).has(p0) && !(noMana && parts_of(i).has(TEAR_OF_THE_GODDESS)); };
          Arr bs;
          bs.push_back(champ);
          append(bs, champ.get("builds"));
          Arr lists;
          for (const Val& b : bs) {
            append(lists, b.get("later"));
            flat_key(lists, b.get("laterSlots"), "items");
            append(lists, b.get("full"));
            append(lists, b.get("rest"));
          }
          bool hit = false;
          for (const Val& it : lists) if (from(iid(it))) { list.push_back(it); hit = true; break; }
          if (hit) continue;
          for (const Val& b : each(champ.get("bought"))) {
            const double i = owned_id(b.get(0).num());
            if (from(i) && recipe(i).truthy()) { list.push_back(named(recipe(i).get(0), prefix_of(path) + js::num_str(220000 + i) + ".png")); break; }
          }
        }
      }
      {
        const Converted* hit = nullptr;
        for (const auto& c : converted) if (iid(c.item) == id) { hit = &c; break; }
        if (!hit) for (const auto& c : adopted) if (iid(c.item) == id) { hit = &c; break; }
        if (hit && hit->was.truthy()) list.push_back(hit->was);
      }
      for (const Val& r : each(slotRows))
        if (iid(r.get("it")) == id) { for (const Val& x : each(r.get("alts"))) list.push_back(x); break; }
      std::vector<double> got;
      for (const Val& x : list) {
        const double xi = iid(x);
        if (got.size() >= 2 || xi == id || std::find(got.begin(), got.end(), xi) != got.end() || owned.has(xi) ||
            std::find(ids.begin(), ids.end(), xi) != ids.end())
          continue;
        bool cl = false;
        for (double o : held) if (rules.clash(o, xi)) { cl = true; break; }
        if (cl) continue;
        got.push_back(xi);
        alts.push_back(x);
      }
    }
    out.set("nextAlts", Val(std::move(alts)));
  }
  // slotCue is the literal's last property: its applied("slotFirst") comes after `rules: [...used]` was read
  Val cue = Val(nullptr);
  {
    const Val destiny = champ.get("destiny").truthy() ? Val(iid(champ.get("destiny"))) : Val(nullptr);
    const AugName an = [this](double id) { return aug_name(id); };
    const Val c = slot_cue(game, taken, Val(path), destiny, k, an);
    if (c.truthy()) {
      applied("slotFirst");
      Val it;
      for (const Val& x : path) if (num_eq(c.get("item"), iid(x))) { it = x; break; }
      if (it.nullish()) {
        const Val item = c.get("item");
        it = Val::obj({{"name", js::coalesce(k.get("recipes").get(item.num()).get(0), Val("#" + sv(item)))}, {"icon", Val(sv(item) + ".png")}});
      }
      cue = Val::obj({{"item", it}, {"why", c.get("why")}, {"estimated", c.get("estimated")}});
    }
  }
  out.set("slotCue", cue);
  Val order = Val(nullptr);
  {
    const Val o = masterwork_order(game, k);
    if (o.truthy()) {
      applied("masterworkOrder");
      std::vector<Val> rows;
      for (const Val& r : o.items()) {
        const Val item = r.get("item");
        rows.push_back(Val::obj({{"champ", r.get("champ")},
                                 {"item", Val::obj({{"name", js::coalesce(k.get("recipes").get(item.num()).get(0), Val("#" + sv(item)))}, {"icon", Val(sv(item) + ".png")}})},
                                 {"gain", r.get("gain")}}));
      }
      order = Val(std::move(rows));
    }
  }
  out.set("masterworkOrder", order);
  return out;
}

}  // namespace

Val plan(const Val& input) {
  PlanRun p(input);
  p.setup();
  p.owned_replan();
  p.note_planned();
  p.owned_off_path();
  p.crit_cap();
  p.path_once();
  p.pick();
  p.sealed_build();
  p.crit_overcap();
  p.crit_cap_path();
  p.stick_to_type();
  p.prep_rush();
  p.augment_rush();
  p.converters();
  p.destiny_core();
  p.quests();
  p.converter_beats();
  p.augment_close_calls();
  p.holder_items();
  p.drop_clashes();
  p.next_order();
  p.next_timing();
  p.next_moves();
  p.make_path();
  p.path_order();
  p.owned_in_path();
  p.role_pairs();
  p.ally_attackers();
  p.first_buys();
  p.tear_and_bought();
  p.situ();
  p.swap_list();
  p.swaps_in_path();
  p.held_off_path();
  p.full_build_swap();
  p.held_part_sticky();
  p.gold_over_boots();
  for (size_t i = 0; i < p.path.size(); ++i) p.why.push_back(p.why_of(p.path[i], i));
  p.tips_part();
  return p.result();
}

double lead_pick(const std::string& champ, double first, const Ids& options) {
  if (!rule("augmentItemLead")) return first;
  double best = first, top = -std::numeric_limits<double>::infinity();
  for (const double i : options) {
    if (i == first || !clear_lead(champ, i, first)) continue;
    const double sc = item_score(champ, i)->first;
    if (sc > top) { top = sc; best = i; }
  }
  return best;
}

}  // namespace deeparam::eng
