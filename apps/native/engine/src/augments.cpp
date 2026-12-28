#include <stdexcept>
// build-engine.ts "Augments" through rerollAdvice: augment ranking, combo odds, stickers, near-ties, tie-break, reroll
// advice. One function per TS function, same order of operations (PORTING.md).
#include <cmath>
#include <cstddef>
#include <limits>
#include <optional>
#include <string>
#include <vector>

#include "engine_impl.hpp"

namespace deeparam::eng {

namespace {

constexpr double INF = std::numeric_limits<double>::infinity();

// combo.ts
constexpr double COMBO_ODDS = 0.04;
constexpr double COMBO_CAP = 0.12;

constexpr double AUGMENT_SCREENS = 4;
constexpr double LUCKY_ODDS = 0.35;
constexpr double LUCKY_CAP = 1;
constexpr double REROLL_GAIN = 0.25;
constexpr double LUCKY_TILT = 0.3;
constexpr double SCREEN_DRAWS = 6;
constexpr double MAESTRO_CARDS = 4;
constexpr double OFFER_SLOPE = 0.57;

/** v === "s" */
bool str_is(const Val& v, std::string_view s) { return v.is_str() && v.str() == s; }

/** A destructuring default: `[x = d]` takes d only when the slot is undefined. */
Val dflt(const Val& v, Val d) { return v.is_undef() ? d : v; }

std::string tier_of(const Val& picks, double id) {
  // picks.augments[id]?.[1] ?? ""
  return picks.get("augments").get(id).get(1).str_or("");
}

/** list.find((a) => a.id === id) */
Val find_row(const Val& list, double id) {
  const Val want(id);
  for (const auto& a : list.items()) if (js::strict_eq(a.get("id"), want)) return a;
  return Val();
}

/** HEADLINER_EXTRA_PICKS[k] */
std::optional<double> headliner_extra_picks(const std::string& k) {
  if (k == "kda") return 0.93;
  if (k == "superfans") return 0.29;
  return std::nullopt;
}

const StrSet& ULTIMATE_AUGMENTS() {
  static const StrSet s{"arcaneaxiom", "canttouchthis", "doom", "feymagic", "finalform", "itskillingtime", "jeweledbracelet",
                        "moshmonster", "rise", "stuckinherewithme", "terror", "ultimateawakening", "ultimaterecursion",
                        "ultimaterevolution", "ultimateunstoppable"};
  return s;
}
const StrSet& MARK_AUGMENTS() {
  static const StrSet s{"biggestsnowballever", "holysnowball", "pinball", "snowblast", "snowday"};
  return s;
}
const StrSet& FLASH_AUGMENTS() {
  static const StrSet s{"flashy", "flash2", "flashbang"};
  return s;
}
const StrSet& SPELL_AUGMENTS() {
  static const StrSet s{"bladewaltz", "brassblast", "clowncollege", "empyreanpromise", "getjinxed", "growthspurt", "poltergeist",
                        "spinmerightround", "surgefield", "totentanz"};
  return s;
}

/** REQUIRES[id] (nullptr when none) */
const Ids* requires_of(double id) {
  static const Ids a{1116}, b{116};
  if (id == 1187) return &a;
  if (id == 187) return &b;
  return nullptr;
}
/** BLOCKED_BY_ITEM[id] (nullptr when none) */
const Ids* blocked_by_item(double id) {
  static const Ids a{3085};
  if (id == 1134 || id == 134) return &a;
  return nullptr;
}

// ---- headliner helpers ----

/** regularLeft(taken, x) */
double regular_left(double taken, const Val& x) {
  if (!rule("extraRound")) return js::max_of({0, AUGMENT_SCREENS - 1 - taken});
  return js::max_of({0, AUGMENT_SCREENS - (taken - x.get("extraTaken").num_or(0)) - (x.get("extraScreen").truthy() ? 0 : 1)});
}

/** picksLeft(taken, headliner, x) */
double picks_left(double taken, const Val& headliner, const Val& x) {
  double extra = 0;
  if (rule("extraAugments") && headliner.truthy()) extra = headliner_extra_picks(headliner_key(headliner)).value_or(0);
  if (!rule("extraRound")) return js::max_of({0, AUGMENT_SCREENS + extra - 1 - taken});
  const double used = x.get("extraTaken").num_or(0) + (x.get("extraScreen").truthy() ? 1 : 0);
  return regular_left(taken, x) + js::max_of({0, extra - used});
}

/** roundGates: the regular rounds an augment can be offered in (augment-rounds.json by name), undefined = every round. */
Val rounds_of(const Val& picks, double id) {
  if (!rule("roundGates")) return Val();
  const Val nm = picks.get("augments").get(id).get(0);
  return data("augment-rounds").get("rounds").get(name_key(nm.nullish() ? std::string() : js::to_string(nm)));
}
bool round_in(const Val& rounds, double r) {
  for (const auto& x : rounds.items()) if (x.num() == r) return true;
  return false;
}
/** roundGate(regular, rounds): screen k of the regular screens left can show it; extra screens while a round is ahead. */
struct RoundGate {
  Val rounds;
  double first;
  bool at(double k) const { return rounds.nullish() || round_in(rounds, first + k); }
  bool extra() const {
    if (rounds.nullish()) return true;
    for (const auto& x : rounds.items()) if (x.num() >= first - 1) return true;
    return false;
  }
};
/** roundPoints (TS, augmentRound): what taking augment `id` at regular round `round` (1-4) adds to its usual lift;
 *  0 without a row or on an extra screen (round -1). */
double round_points(double id, double round) {
  if (!rule("augmentRound") || round < 1) return 0;
  static const Val v = data("augment-round-lift").get("augments");
  const Val row = js::coalesce(v.get(id), v.get(id + 1000));
  return row.get(round - 1).num_or(0);
}
/** ownedItemPoints (TS, ownedItemAugments): points the finished items you own add to augment `id` (augment-item-points
 *  rows clear by two standard errors, or the champion's own row from augment-item-champ; each owned item once). */
double owned_item_points(double id, const Ids& items, const std::string& champ) {
  if (!rule("ownedItemAugments") || items.empty()) return 0;
  static const Val v = data("augment-item-points").get("augments");
  static const Val cv = data("augment-item-champ").get("champions");
  const Val t = js::coalesce(v.get(id), v.get(id + 1000));
  const Val c = cv.get(champ_key(champ));
  const Val ct = c.truthy() ? js::coalesce(c.get(id), c.get(id + 1000)) : Val();
  if (!t.truthy() && !ct.truthy()) return 0;
  // several owned items are one piece of evidence about the build: their mean, not their sum
  double sum = 0, n = 0;
  NumSet seen;
  for (double i : items) {
    const double k = owned_id(i);
    if (seen.has(k)) continue;
    seen.add(k);
    const Val own = ct.truthy() ? ct.get(k) : Val();
    const Val p = t.truthy() ? t.get(k) : Val();
    if (own.is_num()) { sum += own.num(); n++; }
    else if (p.truthy() && std::fabs(p.get(0).num()) >= 2 * p.get(1).num()) { sum += p.get(0).num(); n++; }
  }
  return n > 0 ? js::math_round((sum / n) * 100) / 100 : 0;
}
RoundGate round_gate(double regular, const Val& rounds) { return {rounds, AUGMENT_SCREENS - regular + 1}; }
/** screenRound(taken, x): the regular round of the screen on offer, or null (-1) on an extra screen. */
double screen_round(double taken, const Val& x) {
  if (rule("extraRound") && x.get("extraScreen").truthy()) return -1;
  return js::min_of({AUGMENT_SCREENS, js::max_of({1, taken - (rule("extraRound") ? x.get("extraTaken").num_or(0) : 0) + 1})});
}

const Val& TIER_ODDS() {
  static const Val t = js::parse(R"({
    "second": {
      "gold": { "gold": 0.427, "prismatic": 0.237, "silver": 0.336 },
      "prismatic": { "gold": 0.493, "prismatic": 0.134, "silver": 0.373 },
      "silver": { "gold": 0.481, "prismatic": 0.519, "silver": 0 }
    },
    "next": {
      "gold": { "gold": 0.478, "prismatic": 0.271, "silver": 0.251 },
      "prismatic": { "gold": 0.431, "prismatic": 0.183, "silver": 0.385 },
      "silver": { "gold": 0.433, "prismatic": 0.291, "silver": 0.276 }
    },
    "later": { "gold": 0.453, "prismatic": 0.25, "silver": 0.296 }
  })");
  return t;
}

/** knownTier(regular, k, x) (knownTiers): the known rarity of the regular screen k places after the one on offer, or "". */
std::string known_tier(double regular, double k, const Val& x) {
  if (!rule("knownTiers")) return "";
  const Val rt = x.get("roundTiers");
  if (rt.nullish()) return "";
  const Val t = rt.get(AUGMENT_SCREENS - regular + k);
  if (!t.is_str()) return "";
  const std::string s = js::to_string(t);
  return s == "silver" || s == "gold" || s == "prismatic" ? s : "";
}

/** partnerOdds(taken, rarity, pool, opts) */
double partner_odds(double taken, const std::string& rarity, double pool, const Val& opts) {
  if (rarity.empty() || pool <= 0) return 0;
  const std::string hl = rule("headlinerScreens") ? headliner_key(opts.get("headliner")) : "";
  const double draws = hl == "maestro" ? SCREEN_DRAWS * (MAESTRO_CARDS / 3) : SCREEN_DRAWS;
  const double shown = js::min_of({1, draws / pool});
  auto odds = [&](const Val& t) -> double {
    if (hl != "commandline") return t.get(rarity).num_or(0);
    const double sg = t.get("silver").num_or(0) + t.get("gold").num_or(0);
    return rarity == "prismatic" || sg <= 0 ? 0 : t.get(rarity).num_or(0) / sg;
  };
  struct Screen { double p, w; };
  std::vector<Screen> screens;
  const double regular = regular_left(taken, opts);
  // the regular screen after the one on offer follows its tier (an extra screen's tier says nothing about the next round)
  const Val tier = opts.get("tier");
  const bool first_next = tier.truthy() && !(rule("extraRound") && opts.get("extraScreen").truthy());
  const double regular_taken = taken - (rule("extraRound") ? opts.get("extraTaken").num_or(0) : 0);
  const Val& T = TIER_ODDS();
  // roundGates: `rounds` are the regular rounds the partner can be offered in
  const RoundGate gate = round_gate(regular, opts.get("rounds"));
  for (double k = 0; k < regular; k++) {
    // knownTiers: a round whose rarity is known comes at that rarity; the one after it follows it
    const std::string known = known_tier(regular, k, opts);
    const std::string before = k > 0 ? known_tier(regular, k - 1, opts) : "";
    Val t = T.get("later");
    if (k == 0 && first_next) {
      const std::string tk = js::to_string(tier);
      t = js::coalesce(regular_taken == 0 ? T.get("second").get(tk) : T.get("next").get(tk), T.get("later"));
    } else if (!before.empty()) {
      t = js::coalesce(T.get("next").get(before), T.get("later"));
    }
    const double p = !gate.at(k) ? 0 : !known.empty() ? (hl == "commandline" && rarity == "prismatic" ? 0 : known == rarity ? 1 : 0) : odds(t);
    screens.push_back({p, 1});
  }
  const double extra = picks_left(taken, opts.get("headliner"), opts) - regular;
  if (extra > 0 && gate.extra()) screens.push_back({odds(T.get("later")), extra});
  // An extra screen that comes only some of the time counts that share of its chance.
  double miss = 1;
  for (const auto& s : screens) miss = miss * (1 - s.w * s.p * shown);
  return 1 - miss;
}

/** partnerPicks(taken, rarity, opts) */
double partner_picks(double taken, const std::string& rarity, const Val& opts) {
  double n = picks_left(taken, opts.get("headliner"), opts);
  const std::string hl = rule("headlinerScreens") ? headliner_key(opts.get("headliner")) : "";
  // roundGates: only the screens left that can show the partner, the extra screens only while a round of its is ahead
  bool second = true;
  if (!opts.get("rounds").nullish()) {
    const double regular = regular_left(taken, opts);
    const RoundGate gate = round_gate(regular, opts.get("rounds"));
    double reg = 0;
    for (double k = 0; k < regular; k++) if (gate.at(k)) reg++;
    second = gate.at(0);
    n = reg + (gate.extra() ? js::max_of({0, n - regular}) : 0);
  }
  if (rule("screenTiers") && taken == 0 && !opts.get("extraScreen").truthy() && str_is(opts.get("tier"), "silver") && rarity == "silver" && second &&
      known_tier(regular_left(taken, opts), 0, opts).empty())
    n = js::max_of({0, n - 1});
  // knownTiers: a round known to come at another rarity can't show it
  {
    const double regular = regular_left(taken, opts);
    const RoundGate gate = round_gate(regular, opts.get("rounds"));
    for (double k = 0; k < regular; k++) {
      const std::string known = known_tier(regular, k, opts);
      if (!known.empty() && known != rarity && gate.at(k)) n = js::max_of({0, n - 1});
    }
  }
  if (hl == "commandline" && rarity == "prismatic") n = 0;
  if (hl == "maestro") n = n * (MAESTRO_CARDS / 3);
  return n;
}


// ---- picks.champions / picks.pairs rows ----

/** [id, score, deep = -1, est = 1, se = -1, pick = -1] */
struct Own {
  double id = 0;
  double score = 0;
  Val deep, est;
  double se = -1, pick = -1;
  Val score_se;  // row[6]: the ranking score's own standard error (absent in older data)
};

std::vector<Own> own_rows(const Val& rows) {
  std::vector<Own> out;
  out.reserve(rows.size());
  for (const auto& r : rows.items()) {
    Own o;
    o.id = r.get(0).num();
    o.score = r.get(1).num();
    o.deep = dflt(r.get(2), Val(-1));
    o.est = dflt(r.get(3), Val(1));
    o.se = dflt(r.get(4), Val(-1)).num();
    o.pick = dflt(r.get(5), Val(-1)).num();
    o.score_se = r.get(6);
    out.push_back(std::move(o));
  }
  return out;
}

/** The champion's picks.champions rows (keyIn), or none. */
std::vector<Own> champ_rows(const Val& picks, const std::string& champ) {
  const auto ck = key_in(picks.get("champions"), champ);
  return ck ? own_rows(picks.get("champions").get(*ck)) : std::vector<Own>{};
}

struct Pair3 {
  double a, b, p;
};

// ---- Transmute ----

struct Transmute {
  const char* tier;
  double slope;
  bool swap;
};
/** TRANSMUTE[id] (nullptr when none) */
const Transmute* transmute_of(double id) {
  static const Transmute gold{"gold", 0.34, false}, prism{"prismatic", 0.61, false}, chaos{"", 0.54, false},
      pandora{"prismatic", 0.61, true};
  if (id == 1237 || id == 237) return &gold;
  if (id == 1238 || id == 238) return &prism;
  if (id == 1243 || id == 243) return &chaos;
  if (id == 12317 || id == 317) return &pandora;
  return nullptr;
}

double mean(const std::vector<double>& xs) {
  double t = 0;
  for (double x : xs) t = t + x;
  return t / static_cast<double>(xs.size());
}

/** transmuteDraw(): mutates the rows of `ranked` in place. */
void transmute_draw(const Val& picks, const std::vector<Own>& own, const std::vector<Pair3>& pairs, const Ids& taken,
                    const NumSet& gone, const Val& ranked) {
  NumMap<double> value;
  for (const auto& o : own) value.set(o.id, o.score * 100);
  // Synergy an augment would add with what you hold (the same pair bonus the ranking uses).
  auto bonus = [&](double id) {
    double t = 0;
    for (const auto& q : pairs) t = t + (((q.a == id && includes(taken, q.b)) || (q.b == id && includes(taken, q.a))) ? q.p : 0);
    return t;
  };
  for (const auto& r : ranked.items()) {
    const Transmute* t = transmute_of(r.get("id").num());
    if (!t) continue;
    const std::string want = t->tier;
    std::vector<const Own*> in_tier, left;
    for (const auto& o : own) if (!transmute_of(o.id) && (want.empty() || tier_of(picks, o.id) == want)) in_tier.push_back(&o);
    for (const Own* o : in_tier) if (!includes(taken, o->id) && !gone.has(o->id)) left.push_back(o);
    if (in_tier.size() < 5 || left.size() < 3) continue;
    std::vector<double> a, b;
    for (const Own* o : in_tier) a.push_back(*value.find(o->id));
    for (const Own* o : left) b.push_back(*value.find(o->id) + bonus(o->id));
    const double full = mean(a);
    const double now = mean(b);
    double draw = t->slope * (now - full);
    if (t->swap) {
      // Each held augment becomes a random Prismatic: the draw's worth minus what it was worth, and synergy between
      // held augments is gone.
      double s = 0;
      for (double id : taken) if (value.has(id) && !transmute_of(id)) s = s + t->slope * (now - *value.find(id));
      draw = draw + s;
      double s2 = 0;
      for (const auto& q : pairs) s2 = s2 + (includes(taken, q.a) && includes(taken, q.b) ? q.p : 0);
      draw = draw - s2;
    }
    if (!std::isfinite(draw) || std::fabs(draw) < 0.005) continue;
    r.set("draw", Val(draw));
    r.set("score", Val(r.get("score").num() + draw));
    if (!r.get("boost").is_null()) r.set("boost", Val(r.get("boost").num() + draw));
  }
}

/** offerWeightsFor(picks, champ): each augment's relative chance in a reroll draw. */
std::function<double(double)> offer_weights_for(const Val& picks, const Val& champ) {
  std::optional<std::string> ck;
  if (rule("offerWeights") && champ.truthy()) ck = key_in(picks.get("champions"), js::to_string(champ));
  if (!ck) return [](double) { return 1.0; };
  const auto rows = own_rows(picks.get("champions").get(*ck));
  StrMap<std::vector<double>> by_tier;
  for (const auto& o : rows) {
    const std::string t = tier_of(picks, o.id);
    if (o.pick >= 0) {
      std::vector<double> l = by_tier.get_or(t, {});
      l.push_back(o.pick);
      by_tier.set(t, std::move(l));
    }
  }
  auto w = std::make_shared<NumMap<double>>();
  for (const auto& o : rows) {
    const std::vector<double>* lp = by_tier.find(tier_of(picks, o.id));
    const std::vector<double> list = lp ? *lp : std::vector<double>{};
    if (o.pick < 0 || list.size() < 2) continue;
    double lo = 0, eq = 0;
    for (double x : list) if (x < o.pick) lo += 1;
    for (double x : list) if (x == o.pick) eq += 1;
    const double pct = (lo + 0.5 * eq) / static_cast<double>(list.size());
    w->set(o.id, 1 + OFFER_SLOPE * (pct - 0.5));
  }
  return [w](double id) { return w->get_or(id, 1); };
}

/** luckyOrder(list, se, pick): new rows ({...x, tilt}) in Feeling lucky order. */
Val lucky_order(const Val& list, const std::function<std::optional<double>(const Val&)>& se,
                const std::function<std::optional<double>(const Val&)>& pick) {
  std::vector<double> ps;
  for (const auto& x : list.items()) {
    auto p = pick(x);
    if (p && *p >= 0) ps.push_back(*p);
  }
  js::sort_by(ps, [](double a, double b) { return a - b; });
  const double median = ps.size() ? ps[ps.size() / 2] : 0;
  js::Arr rows;
  for (const auto& x : list.items()) {
    const auto p = pick(x), e = se(x);
    const double tilt = rule("luckyTilt") && e && *e >= 0 && p && *p >= 0 && median > 0 && *p < median ? LUCKY_TILT * (1 - *p / median) : 0;
    Val r = js::spread(x);
    r.set("tilt", Val(tilt));
    rows.push_back(r);
  }
  auto band = [&](const Val& a, const Val& b) {
    const auto ea = se(a), eb = se(b);
    return !ea || !eb || *ea < 0 || *eb < 0 ? 0.0 : 1.96 * std::sqrt(*ea * *ea + *eb * *eb);
  };
  auto before = [&](const Val& a, const Val& b) {
    const double as = a.get("score").num(), bs = b.get("score").num();
    return std::fabs(as - bs) > band(a, b) ? as > bs : as + a.get("tilt").num() > bs + b.get("tilt").num();
  };
  // insertion sort: the comparison only holds pairwise, so keep it simple and stable
  js::Arr sorted = rows;
  js::sort_by(sorted, [](const Val& a, const Val& b) { return b.get("score").num() - a.get("score").num(); });
  js::Arr out;
  for (const auto& r : sorted) {
    size_t i = out.size();
    while (i > 0 && before(r, out[i - 1]) && std::fabs(r.get("score").num() - out[i - 1].get("score").num()) <= band(r, out[i - 1])) i--;
    out.insert(out.begin() + static_cast<std::ptrdiff_t>(i), r);
  }
  return Val(std::move(out));
}

// ---- stickers ----

const char* sticker_text(const std::string& member) {
  if (member == "Aphelios") return "2 Stat Anvils";
  if (member == "Ezreal") return "+4 AD and +4 AP per level";
  if (member == "Kayn") return "+5% omnivamp";
  if (member == "K'Sante") return "+1 level and +1 level cap";
  if (member == "Sett") return "+30 health per level";
  if (member == "Yone") return "+40% attack speed and +20 ability haste";
  return nullptr;
}

namespace stat_gold {
constexpr double ad = 35, ap = 20, hp = 400.0 / 150, as = 25, haste = 50, vamp = 53.6, lethality = 30;
}
constexpr double POINTS_PER_1000_GOLD = 0.45;
constexpr double AVERAGE_AUGMENT_POINTS = 1.0;
constexpr double LEVEL_GOLD = 600;
constexpr double STATS_AUGMENT = 1404;  // Stats!: gain 2 Stat Anvils

struct Mod {
  std::string name;
  std::optional<double> ad, ap, hp, adToAp, apToAd, asToAh, hpToLethality;
  bool per_level = false;
  std::string pl_stat;
  double l1 = 0, l18 = 0;
};

const Mod* sticker_mod(double id) {
  static const NumMap<Mod> m = [] {
    NumMap<Mod> x;
    Mod a;
    a = Mod{}; a.name = "ADAPt"; a.adToAp = 1.66666; a.ap = 0.15; x.set(1205, a);
    a = Mod{}; a.name = "escAPADe"; a.apToAd = 0.6; a.ad = 0.15; x.set(1206, a);
    a = Mod{}; a.name = "Purist - Caster"; a.asToAh = 0.65; x.set(2018, a);
    a = Mod{}; a.name = "Blunt Force"; a.ad = 0.2; x.set(1007, a);
    a = Mod{}; a.name = "Big Shot"; a.ad = 0.25; x.set(3018, a);
    a = Mod{}; a.name = "Goliath"; a.hp = 0.35; a.ad = 0.15; a.ap = 0.15; x.set(1041, a);
    a = Mod{}; a.name = "Hand of Baron"; a.ad = 0.25; a.ap = 0.25; x.set(1389, a);
    a = Mod{}; a.name = "Gift of the Drowned"; a.hpToLethality = 0.05; a.per_level = true; a.pl_stat = "lethality"; a.l1 = 10; a.l18 = 25; x.set(3063, a);
    a = Mod{}; a.name = "Witchful Thinking"; a.per_level = true; a.pl_stat = "ap"; a.l1 = 20; a.l18 = 80; x.set(1097, a);
    a = Mod{}; a.name = "Ominous Pact"; a.per_level = true; a.pl_stat = "ap"; a.l1 = 75; a.l18 = 150; x.set(1332, a);
    return x;
  }();
  return m.find(id);
}

/** JS truthiness of an optional number field (`m.ad || m.ap`). */
bool truthy(const std::optional<double>& x) { return x && *x != 0 && !std::isnan(*x); }

// ---- tie-break ----

/** ALLY_AUGMENTS[aug] */
const char* ally_augment(double aug) {
  if (aug == 2004 || aug == 1072 || aug == 72) return "carry";
  if (aug == 1076 || aug == 76 || aug == 1331 || aug == 1095 || aug == 95 || aug == 2104 || aug == 1005) return "melee";
  return nullptr;
}

/** allyFit(aug, allies, fit) */
bool ally_fit(double aug, const Val& allies, const Val& fit) {
  static const StrSet CARRY_ARCH{"Marksman", "Burst", "Artillery", "Battlemage", "Assassin"};
  static const StrSet MELEE_ARCH{"Vanguard", "Warden", "Juggernaut", "Diver", "Skirmisher", "Assassin"};
  const char* need = rule("allyAugments") ? ally_augment(aug) : nullptr;
  if (!need || !fit.truthy()) return false;
  const StrSet& set = std::string_view(need) == "carry" ? CARRY_ARCH : MELEE_ARCH;
  int n = 0;
  for (const auto& c : allies.items()) {
    const Val champs = fit.get("champions");
    const Val arch = champs.get(key_in_or(champs, js::to_string(c))).get(1);
    bool any = false;
    for (const auto& a : arch.items()) if (a.is_str() && set.has(a.str())) { any = true; break; }
    if (any) n++;
  }
  return n >= 2;
}

}  // namespace

bool is_transmute(double id) { return transmute_of(id) != nullptr; }

// ---------------------------------------------------------------------------------------------------------------

bool locked(double id, const Ids& taken, const Ids& items) {
  const Ids* req = requires_of(id);
  if (req) {
    bool some = false;
    for (double r : *req) if (includes(taken, r)) { some = true; break; }
    if (!some) return true;
  }
  const Ids* blk = blocked_by_item(id);
  if (blk) for (double i : items) if (includes(*blk, std::fmod(i, 10000.0))) return true;
  return false;
}

Val augment_conflict(const Val& picks, const Ids& taken, double id) {
  if (!rule("augmentConflicts")) return nullptr;
  auto nm = [&](double x) -> std::string {
    const Val v = picks.get("augments").get(x).get(0);
    return v.nullish() ? std::string() : js::to_string(v);
  };
  const std::string me = name_key(nm(id));
  if (me.empty()) return nullptr;
  struct Mine { double id; std::string k; };
  std::vector<Mine> mine;
  for (double x : taken) {
    Mine m{x, name_key(nm(x))};
    if (!m.k.empty()) mine.push_back(std::move(m));
  }
  for (const auto& t : mine) {
    if ((me == "backtobasics" && ULTIMATE_AUGMENTS().has(t.k)) || (t.k == "backtobasics" && ULTIMATE_AUGMENTS().has(me)))
      return Val("Back to Basics seals your ultimate, which " + (me == "backtobasics" ? nm(t.id) : nm(id)) + " needs");
    if ((me == "adapt" && t.k == "escapade") || (me == "escapade" && t.k == "adapt")) return Val(nm(t.id) + " converts the other way");
  }
  std::vector<std::string> keys;
  for (const auto& t : mine) keys.push_back(t.k);
  keys.push_back(me);
  bool mark = false, flash = false;
  double spells = 0;
  for (const auto& k : keys) if (MARK_AUGMENTS().has(k)) { mark = true; break; }
  for (const auto& k : keys) if (FLASH_AUGMENTS().has(k)) { flash = true; break; }
  for (const auto& k : keys) if (SPELL_AUGMENTS().has(k)) spells += 1;
  const double slots = (mark ? 1 : 0) + (flash ? 1 : 0) + spells;
  if (slots > 2 && (MARK_AUGMENTS().has(me) || FLASH_AUGMENTS().has(me) || SPELL_AUGMENTS().has(me)))
    return Val("No summoner spell slot left for it after your other spell augments");
  return nullptr;
}

Val rank_augments(const Val& picks, const std::string& champ, const Ids& taken, const Val& opts) {
  const Val champions = picks.get("champions");
  const auto ck = key_in(champions, champ);
  const std::vector<Own> own = ck ? own_rows(champions.get(*ck)) : std::vector<Own>{};
  // (keyIn(picks.pairs, champ) && picks.pairs[keyIn(picks.pairs, champ)!]) || []
  Val pairs0 = Val::arr();
  if (auto pk = key_in(picks.get("pairs"), champ)) {
    Val p = picks.get("pairs").get(*pk);
    if (p.truthy()) pairs0 = p;
  }
  // gritStacks: an Outlaw's Grit pair counts by the stacks this kit holds (stacks / 5)
  // (GRIT_STACKS is build_path's table; read here from the same embedded file so this part stands alone)
  const Val grit = rule("gritStacks") ? data("grit-stacks").get("champions").get(champ_key(champ)) : Val();
  auto is_grit = [&](double id) { return str_is(picks.get("augments").get(id).get(0), "Outlaw's Grit"); };
  std::vector<Pair3> pairs;
  for (const auto& q : pairs0.items()) {
    const double a = q.get(0).num(), b = q.get(1).num(), p = q.get(2).num();
    if (grit.truthy())
      pairs.push_back({a, b, is_grit(a) || is_grit(b) ? js::math_round(p * (grit.get("stacks").num() / 5) * 100) / 100 : p});
    else
      pairs.push_back({a, b, p});
  }
  NumSet gone;
  if (rule("seenAugments")) for (double x : ids(js::coalesce(opts.get("seen"), Val::arr()))) gone.add(x);
  const Ids items = ids(opts.get("items"));
  // The champion's augments left at each tier: a partner is one of these (tierOdds).
  const auto weight_at = offer_weights_for(picks, Val(champ));
  StrMap<double> left;
  for (const auto& o : own) {
    if (includes(taken, o.id) || gone.has(o.id) || locked(o.id, taken, items)) continue;
    const std::string r = tier_of(picks, o.id);
    left.set(r, left.get_or(r, 0) + weight_at(o.id));
  }
  const double n_taken = static_cast<double>(taken.size());
  NumMap<double> odds_at;
  auto odds = [&](double other) {
    if (!odds_at.has(other)) {
      const std::string r = tier_of(picks, other);
      const Val o = js::merge(opts, Val::obj({{"rounds", rounds_of(picks, other)}}));
      const double flat = partner_picks(n_taken, r, o);
      double v;
      if (opts.get("lucky").truthy()) v = js::min_of({LUCKY_CAP, LUCKY_ODDS * flat});
      else if (rule("tierOdds")) v = js::min_of({COMBO_CAP, partner_odds(n_taken, r, left.get_or(r, 0) / weight_at(other), o)});
      else v = js::min_of({COMBO_CAP, COMBO_ODDS * flat});
      odds_at.set(other, v);
    }
    return *odds_at.find(other);
  };
  NumMap<std::pair<double, double>> info;
  for (const auto& o : own) info.set(o.id, {o.se, o.pick});
  const Val stickers = opts.get("stickers");
  // augmentRound: the regular round of the screen on offer (-1 on a headliner's extra screen)
  const double round_now = screen_round(n_taken, opts);
  // each augment's own pairs, in the feed's order: (partner, points)
  NumMap<std::vector<std::pair<double, double>>> pairs_of;
  auto add_pair = [&](double id, double other, double p) {
    if (auto* list = pairs_of.find(id)) list->push_back({other, p});
    else pairs_of.set(id, {{other, p}});
  };
  for (const auto& q : pairs) {
    add_pair(q.a, q.b, q.p);
    add_pair(q.b, q.a, q.p);
  }
  js::Arr ranked;
  for (const auto& o : own) {
    if (includes(taken, o.id)) continue;
    const double id = o.id;
    double bonus = 0, best = 0, potential = 0;
    Val mate = nullptr, combo = nullptr;
    if (const auto* mine = pairs_of.find(id))
      for (const auto& [other, p] : *mine) {
        if (includes(taken, other)) {
          bonus += p;
          if (p > best) { best = p; mate = Val(other); }
        } else if (p > 0 && !gone.has(other) && p * odds(other) > potential) {
          Ids with = taken;
          with.push_back(id);
          if (!locked(other, with, items)) {
            potential = p * odds(other);
            combo = Val(other);
          }
        }
      }
    // styleAugShift: the planned build style's shift on this augment vs the champion's default style (Projected)
    double styled = 0;
    if (rule("styleAugShift") && opts.get("style").truthy())
      styled = data("style-aug-shift").get("champions").get(champ_key(champ)).get(opts.get("style").str()).get(id).num_or(0);
    // headlinerAnvils: what a True Damage game's Stat Anvils add to this augment (estimated)
    const double anvils = rule("headlinerAnvils") && headliner_key(opts.get("headliner")) == "truedamage"
                              ? data("headliner-anvils").get("true_damage").get(id).num_or(0)
                              : 0;
    const double at_round = round_points(id, round_now);
    const double owned = owned_item_points(id, items, champ);
    // destinyBound: Weapon of Destiny's points for the Legendary it would bind (the app works them out: destinyBoundPoints)
    const double bound = rule("destinyBound") && id == WEAPON_OF_DESTINY ? opts.get("destinyBound").num_or(0) : 0;
    const double base_score = o.score * 100 + bonus + (rule("heartsteelStickers") ? stickers.get(id).num_or(0) : 0) + styled + anvils + at_round + owned + bound;
    const Val conflict = augment_conflict(picks, taken, id);
    Val row = Val::obj({{"id", Val(id)},
                        {"score", Val(base_score + potential)},
                        {"boost", o.est.truthy() ? Val(base_score) : Val(nullptr)},
                        {"potential", Val(potential)},
                        {"combo", combo},
                        {"mate", mate},
                        {"deep", o.deep}});
    if (bonus != 0 && !std::isnan(bonus)) row.set("held", Val(bonus));
    if (styled != 0 && !std::isnan(styled)) row.set("styled", Val(styled));
    if (anvils != 0 && !std::isnan(anvils)) row.set("anvils", Val(anvils));
    if (at_round != 0 && !std::isnan(at_round)) row.set("round", Val(at_round));
    if (owned != 0 && !std::isnan(owned)) row.set("owned", Val(owned));
    if (bound != 0 && !std::isnan(bound)) row.set("bound", Val(bound));
    if (conflict.truthy()) row.set("conflict", conflict);
    ranked.push_back(row);
  }
  Val ranked_v(std::move(ranked));
  if (rule("transmuteDraw")) {
    // only pairs with an augment you hold move a draw
    std::vector<Pair3> near;
    for (const auto& q : pairs) if (includes(taken, q.a) || includes(taken, q.b)) near.push_back(q);
    transmute_draw(picks, own, near, taken, gone, ranked_v);
  }
  // pentakillBuild: a switched build's max-first ability takes the top Empower place (plan().empower).
  const Val empower = opts.get("empower");
  if (rule("pentakillBuild") && empower.truthy()) {
    std::optional<double> want;
    const std::string ek = js::to_string(empower);
    for (const auto& [k, v] : EMPOWERS) if (ek == k) want = v;
    std::vector<Val> emp;
    for (const auto& a : ranked_v.items()) {
      const Val aid = a.get("id");
      bool is_emp = false;
      for (const auto& e : EMPOWERS) if (js::same_value_zero(Val(e.second), aid)) is_emp = true;
      if (is_emp) emp.push_back(a);
    }
    Val target;
    if (want) for (const auto& a : emp) if (js::strict_eq(a.get("id"), Val(*want))) { target = a; break; }
    std::vector<double> scores;
    for (const auto& a : emp) scores.push_back(a.get("score").num());
    const double top = js::max_of(scores);
    if (target.truthy() && target.get("score").num() < top) {
      target.set("score", Val(top + 0.01));
      target.set("boost", target.get("boost").is_null() ? Val(nullptr) : Val(target.get("score").num() - target.get("potential").num()));
    }
  }
  js::sort_by(ranked_v.items_mut(), [](const Val& x, const Val& y) {
    const double c = (x.get("conflict").truthy() ? 1.0 : 0.0) - (y.get("conflict").truthy() ? 1.0 : 0.0);
    if (c != 0) return c;
    return y.get("score").num() - x.get("score").num();
  });
  if (!opts.get("lucky").truthy()) return ranked_v;
  return lucky_order(
      ranked_v,
      [&](const Val& a) -> std::optional<double> {
        const auto* p = info.find(a.get("id").num());
        return p ? std::optional<double>(p->first) : std::nullopt;
      },
      [&](const Val& a) -> std::optional<double> {
        const auto* p = info.find(a.get("id").num());
        return p ? std::optional<double>(p->second) : std::nullopt;
      });
}

// ---------------------------------------------------------------------------------------------------------------
// HEARTSTEEL stickers

Val sticker_value(const std::string& member, const Val& champ, const Val& kinds, const Val& picks, double level, const Ids& held) {
  const char* text = sticker_text(member);
  if (!text || !champ.truthy()) return nullptr;
  const Val cid = champ.get("id");
  const Val kch = kinds.get("champions");
  // kinds?.champions?.[champ.id] ?? kinds?.champions?.[keyIn(kinds?.champions, champ.id) ?? ""] ?? 0.5
  Val magic_v = kch.get(js::to_string(cid));
  if (magic_v.nullish()) {
    const std::string c = cid.nullish() ? std::string() : js::to_string(cid);
    magic_v = js::coalesce(kch.get(key_in_or(kch, c)), Val(0.5));
  }
  const double magic = magic_v.num();
  std::vector<double> build;
  {
    js::Arr all;
    const Val its = champ.get("items"), rest = champ.get("rest");
    for (const auto& it : its.items()) all.push_back(it);
    for (const auto& it : rest.items()) all.push_back(it);
    for (size_t i = 0; i < all.size() && i < 6; ++i) build.push_back(item_id(all[i].get("icon")));
  }
  const Val kitems = kinds.get("items");
  auto builds = [&](const char* tag) {
    const Val t(tag);
    for (double id : build) {
      const Val tags = kitems.get(key(id));
      for (const auto& x : tags.items()) if (js::same_value_zero(x, t)) return true;
    }
    return false;
  };
  const bool tanky = builds("armor") || builds("mr");
  const double avg_level = (js::max_of({1, js::min_of({18, level})}) + 18) / 2;
  struct Part { std::string stat; double gold, used; };
  std::vector<Part> parts;
  auto add = [&](const std::string& stat, double gold, double used) { parts.push_back({stat, js::math_round(gold), used}); };
  std::optional<double> flat;
  std::vector<const Mod*> mods;
  if (rule("stickerSynergy")) {
    NumSet uniq;
    for (double id : held) uniq.add(id);
    for (double id : uniq) if (const Mod* m = sticker_mod(id)) mods.push_back(m);
  }
  auto has = [&](std::optional<double> Mod::*k) -> const Mod* {
    for (const Mod* m : mods) if (m->*k) return m;
    return nullptr;
  };
  auto mult = [&](std::optional<double> Mod::*k) {
    double t = 0;
    for (const Mod* m : mods) t = t + (m->*k).value_or(0);
    return 1 + t;
  };
  auto withs = [](const std::vector<const Mod*>& list) {
    if (list.empty()) return std::string();
    std::vector<std::string> names;
    for (const Mod* m : list) names.push_back(m->name);
    return " with " + js::join(names, " and ");
  };
  auto filter = [](const std::vector<const Mod*>& list, const std::function<bool(const Mod*)>& f) {
    std::vector<const Mod*> out;
    for (const Mod* m : list) if (f(m)) out.push_back(m);
    return out;
  };
  if (member == "Yone") {
    const Mod* purist = has(&Mod::asToAh);
    if (purist) add("ability haste" + withs({purist}), 40 * *purist->asToAh * stat_gold::haste, 1);
    else add("attack speed", 40 * stat_gold::as, builds("as") ? 1 : 0);
    add("ability haste", 20 * stat_gold::haste, purist || builds("haste") ? 1 : 0);
  }
  if (member == "Ezreal") {
    const double ad = 4 * avg_level, ap = 4 * avg_level;
    const Mod* to_ap = has(&Mod::adToAp);
    const Mod* to_ad = has(&Mod::apToAd);
    const auto amp = filter(mods, [](const Mod* m) { return truthy(m->ad) || truthy(m->ap); });
    if (to_ap) add("ability power" + withs(amp), (ap + ad * *to_ap->adToAp) * mult(&Mod::ap) * stat_gold::ap, 1);
    else if (to_ad) add("attack damage" + withs(amp), (ad + ap * *to_ad->apToAd) * mult(&Mod::ad) * stat_gold::ad, 1);
    else {
      add("attack damage" + withs(filter(amp, [](const Mod* m) { return truthy(m->ad); })), ad * mult(&Mod::ad) * stat_gold::ad, 1 - magic);
      add("ability power" + withs(filter(amp, [](const Mod* m) { return truthy(m->ap); })), ap * mult(&Mod::ap) * stat_gold::ap, magic);
    }
  }
  if (member == "Sett") {
    const double hp = 30 * avg_level * mult(&Mod::hp);
    const Mod* gift = has(&Mod::hpToLethality);
    add("health" + withs(filter(mods, [](const Mod* m) { return truthy(m->hp); })), hp * stat_gold::hp, tanky || mult(&Mod::hp) > 1 ? 1 : 0.5);
    if (gift) add("lethality" + withs({gift}), hp * *gift->hpToLethality * stat_gold::lethality, 1);
  }
  if (member == "Kayn") add("omnivamp", 5 * stat_gold::vamp, 1);
  if (member == "K'Sante") {
    add("a level", LEVEL_GOLD, 1);
    for (const Mod* m : mods)
      if (m->per_level)
        add("a level of " + m->name, ((m->l18 - m->l1) / 17) * (m->pl_stat == "ap" ? stat_gold::ap : stat_gold::lethality), 1);
  }
  if (member == "Aphelios") {
    const Val pch = picks.get("champions");
    const auto ck = key_in(pch, cid.nullish() ? std::string() : js::to_string(cid));
    Val row;
    const Val crow = ck ? pch.get(*ck) : Val();
    for (const auto& r : crow.items()) if (js::strict_eq(r.get(0), Val(STATS_AUGMENT))) { row = r; break; }
    flat = js::max_of({0, (row.truthy() ? row.get(1).num() * 100 : 0) + AVERAGE_AUGMENT_POINTS});
  }
  double gold = 0;
  for (const auto& p : parts) gold = gold + p.gold * p.used;
  const double points = flat ? *flat : (gold / 1000) * POINTS_PER_1000_GOLD;
  std::vector<std::string> used;
  for (const auto& p : parts) if (p.used > 0) used.push_back(p.stat);
  std::string why;
  if (flat) why = std::string(text) + ": worth what the Stats! augment is on this champion (estimated)";
  else if (!used.empty())
    why = std::string(text) + ": about " + js::num_str(js::math_round(gold / 50) * 50) + " gold of " + js::join(used, " and ") + " you use (estimated)";
  else why = std::string(text) + ": stats this build doesn't use (estimated)";
  js::Arr parts_v;
  for (const auto& p : parts) parts_v.push_back(Val::obj({{"stat", Val(p.stat)}, {"gold", Val(p.gold)}, {"used", Val(p.used)}}));
  return Val::obj({{"member", Val(member)},
                   {"gold", Val(js::math_round(gold))},
                   {"points", Val(js::math_round(points * 100) / 100)},
                   {"parts", Val(std::move(parts_v))},
                   {"why", Val(why)}});
}

// ---------------------------------------------------------------------------------------------------------------

// NEAR_TIE_Z (build-engine.ts): the near-tie cut in combined standard errors.
constexpr double kNearTieZ = 1;

Val near_ties(const Val& picks, const std::string& champ, const Val& offered0) {
  js::Arr offered;
  for (const auto& o : offered0.items()) if (!o.get("conflict").truthy()) offered.push_back(o);
  if (!rule("nearTies") || offered.size() < 2) return Val::arr();
  NumMap<double> se;
  // tieScoreSe (2026-12-13): the score's own error (row[6]) when the data has it, else the win rate's (row[4])
  for (const auto& o : champ_rows(picks, champ)) se.set(o.id, rule("tieScoreSe") && o.score_se.is_num() ? o.score_se.num() : o.se);
  Val best = offered[0];
  for (size_t i = 1; i < offered.size(); ++i) if (offered[i].get("score").num() > best.get("score").num()) best = offered[i];
  const double eb = se.get_or(best.get("id").num(), -1);
  if (eb < 0) return Val::arr();
  js::Arr out;
  for (const auto& o : offered) {
    const double e = se.get_or(o.get("id").num(), -1);
    if (!js::strict_eq(o.get("id"), best.get("id")) && e >= 0 &&
        best.get("score").num() - o.get("score").num() <= kNearTieZ * std::sqrt(e * e + eb * eb))
      out.push_back(o.get("id"));
  }
  return Val(std::move(out));
}

Val tie_break(const Val& picks, const std::string& champ, const Ids& ids_, const Val& ranked, const Val& team) {
  if (ids_.size() < 2) return nullptr;
  const std::vector<Own> rows_own = champ_rows(picks, champ);
  NumMap<double> pick_rate;
  for (const auto& o : rows_own) pick_rate.set(o.id, o.pick);
  std::vector<Val> rows;
  for (double id : ids_) {
    Val a = find_row(ranked, id);
    if (a.truthy()) rows.push_back(a);
  }
  if (rows.size() < 2) return nullptr;
  auto why = [](const Val& id, const char* w) { return Val::obj({{"id", id}, {"why", Val(w)}}); };
  // tieBreakTake (Nico 2026-11-29): a pair with an augment you hold first (known now), then potential (a guess)
  if (rule("tieBreakTake")) {
    std::vector<Val> held = rows;
    js::sort_by(held, [](const Val& a, const Val& b) { return b.get("held").num_or(0) - a.get("held").num_or(0); });
    if (held[0].get("held").num_or(0) - held[1].get("held").num_or(0) >= 0.05) return why(held[0].get("id"), "pairs with an augment you hold");
  }
  // tieHeldOnly (Nico 2026-12-07): nothing else moves Take off the higher score
  if (rule("tieHeldOnly")) return nullptr;
  std::vector<Val> pot = rows;
  js::sort_by(pot, [](const Val& a, const Val& b) { return b.get("potential").num() - a.get("potential").num(); });
  if (pot[0].get("potential").num() - pot[1].get("potential").num() >= 0.05) return why(pot[0].get("id"), "more combo potential");
  // an augment that works through teammates, when this team has the teammates for it (allyAugments)
  std::vector<Val> helps;
  if (team.truthy())
    for (const auto& a : rows) if (ally_fit(a.get("id").num(), team.get("allies"), team.get("fit"))) helps.push_back(a);
  if (helps.size() == 1) return why(helps[0].get("id"), "your team suits it");
  auto pr = [&](const Val& a) { return pick_rate.get_or(a.get("id").num(), -1); };
  std::vector<Val> rare;
  for (const auto& a : rows) if (pr(a) >= 0) rare.push_back(a);
  js::sort_by(rare, [&](const Val& a, const Val& b) { return pr(a) - pr(b); });
  if (rare.size() >= 2 && pr(rare[0]) < pr(rare[1]) * 0.8) {
    // thinTie: a rarer card with a lower score is only a tie because its own few games widen the band; it wins on
    // "fewer players" only if the gap would still be a tie at the better-measured card's precision
    NumMap<double> se;
    for (const auto& o : rows_own) se.set(o.id, o.se);
    Val best = rows[0];
    for (size_t i = 1; i < rows.size(); ++i) if (rows[i].get("score").num() > best.get("score").num()) best = rows[i];
    const double eb = se.get_or(best.get("id").num(), -1), er = se.get_or(rare[0].get("id").num(), -1);
    const double sqrt2 = 1.4142135623730951;  // Math.SQRT2
    const bool thin = rule("thinTie") && !js::strict_eq(rare[0].get("id"), best.get("id")) && eb >= 0 && er > eb &&
                      best.get("score").num() - rare[0].get("score").num() > 1.96 * sqrt2 * eb;
    if (!thin) return why(rare[0].get("id"), "fewer players take it");
  }
  return nullptr;
}

Val rerolled_between(const Ids& prev, const Ids& next) {
  Ids kept;
  for (double id : next) if (includes(prev, id)) kept.push_back(id);
  if (prev.size() < 3 || next.size() != prev.size() || kept.empty() || kept.size() == next.size()) return Val::arr();
  Ids out;
  for (double id : prev) if (!includes(kept, id)) out.push_back(id);
  for (double id : next) if (!includes(kept, id)) out.push_back(id);
  return val(out);
}

// ---------------------------------------------------------------------------------------------------------------
// Reroll advice

Val reroll_advice(const Val& picks, const Val& ranked, const Val& offered_v, const Ids& taken, const Val& opts) {
  const js::Arr& offered = offered_v.items();
  if (offered.empty()) return nullptr;
  auto oid = [&](size_t j) { return offered[j].get("id").num(); };
  // The screen's tier: the one most cards share (a hacked reroll leaves one card a tier higher).
  std::vector<std::string> tiers;
  for (size_t j = 0; j < offered.size(); ++j) tiers.push_back(tier_of(picks, oid(j)));
  auto count = [&](const std::string& t) {
    size_t n = 0;
    for (const auto& x : tiers) if (x == t) n++;
    return n;
  };
  std::string r = tiers[0];
  for (const auto& b : tiers) if (count(b) > count(r)) r = b;
  const std::string hl = rule("headlinerScreens") ? headliner_key(opts.get("headliner")) : "";
  const Ids rerolled = ids(js::coalesce(opts.get("rerolled"), Val::arr()));
  NumSet done;
  if (rule("rerollOnce")) for (double x : rerolled) done.add(x);
  // Command Line: the first reroll on a screen is hacked; using it turns the others back to normal.
  bool any_rerolled = false;
  for (size_t j = 0; j < offered.size(); ++j) if (includes(rerolled, oid(j))) { any_rerolled = true; break; }
  const bool hacked = hl == "commandline" && !any_rerolled;
  NumSet gone;
  for (double x : taken) gone.add(x);
  for (size_t j = 0; j < offered.size(); ++j) gone.add(oid(j));
  if (rule("seenAugments")) for (double x : ids(js::coalesce(opts.get("seen"), Val::arr()))) gone.add(x);
  const Ids items = ids(opts.get("items"));
  // rerollConflicts: a card that can't work with what you took is never kept, so a draw of one adds nothing
  auto dead = [&](double id) { return rule("rerollConflicts") && find_row(ranked, id).get("conflict").truthy(); };
  // offerWeights (estimated, Nico chose 2026-11-28): an augment's chance in a draw grows with its pick-rate percentile
  const auto weight_at = offer_weights_for(picks, opts.get("champ"));
  struct Draw { double id, x, raw, w; };
  // roundGates: a draw on this screen comes only from the augments its round can offer
  const double round = screen_round(static_cast<double>(taken.size()), opts);
  auto in_round = [&](double id) {
    if (round < 0) return true;
    const Val rs = rounds_of(picks, id);
    return rs.nullish() || round_in(rs, round);
  };
  auto pool_at = [&](const std::string& tier, double up) {
    std::vector<Draw> out;
    for (const auto& a : ranked.items()) {
      const double id = a.get("id").num();
      if (tier_of(picks, id) == tier && !gone.has(id) && !locked(id, taken, items) && in_round(id)) {
        const double s = a.get("score").num();
        out.push_back({id, dead(id) ? -INF : s + up, s + up, weight_at(id)});
      }
    }
    return out;
  };
  // hackedTierUp: a hacked draw (one tier higher) against this screen's cards
  auto hacked_at = [&](const std::string& tier) {
    // NEXT_TIER[tier] ?? ""
    std::string t;
    if (tier == "silver") t = "gold";
    else if (tier == "gold" || tier == "prismatic") t = "prismatic";
    // HACKED_TIER_UP[t] ?? 0
    double up = 0;
    if (rule("hackedTierUp") && t != tier) up = t == "gold" ? 0.5 : t == "prismatic" ? 1.1 : 0;
    return pool_at(t, up);
  };
  const std::vector<Draw> pool = pool_at(r, 0);
  if (pool.size() < 5) return nullptr;
  std::vector<double> finite;
  for (const auto& p : pool) if (std::isfinite(p.x)) finite.push_back(p.x);
  const double low = js::min_of(finite);
  // o.score ?? ranked.find((a) => a.id === o.id)?.score ?? low
  auto score_of = [&](const Val& o) {
    Val s = o.get("score");
    if (s.nullish()) s = find_row(ranked, o.get("id").num()).get("score");
    return s.nullish() ? low : s.num();
  };
  std::vector<double> raw;
  for (const auto& o : offered) raw.push_back(score_of(o));
  // a conflicting card is never the one to keep, unless every card conflicts
  bool all_dead = true;
  for (size_t j = 0; j < offered.size(); ++j) if (!dead(oid(j))) { all_dead = false; break; }
  std::vector<double> v = raw;
  if (!all_dead) for (size_t j = 0; j < v.size(); ++j) v[j] = dead(oid(j)) ? -INF : raw[j];
  const double best = js::max_of(v);
  // v.indexOf(best) (strict equality: NaN is never found)
  auto index_of_best = [&]() -> long {
    for (size_t j = 0; j < v.size(); ++j) if (v[j] == best) return static_cast<long>(j);
    return -1;
  };
  /** The expected best of the screen after rerolling card j: each draw is kept if it beats the rest (a conflicting
   *  draw only when every other card conflicts too). */
  auto after = [](const std::vector<Draw>& draw, double keep) {
    double t = 0, w = 0;
    for (const auto& d : draw) t = t + d.w * (std::isfinite(d.x) || std::isfinite(keep) ? js::max_of({keep, d.x}) : d.raw);
    for (const auto& d : draw) w = w + d.w;
    return t / w;
  };
  // Math.max(...v.filter((__, k) => k !== j), -Infinity)
  auto keep_without = [&](size_t j) {
    std::vector<double> xs;
    for (size_t k = 0; k < v.size(); ++k) if (k != j) xs.push_back(v[k]);
    xs.push_back(-INF);
    return js::max_of(xs);
  };
  // rerollBurn: what a reroll of a card of this tier costs later screens (build-engine.ts rule text); 0 on the last screen
  StrMap<double> burn_memo;
  auto burn = [&](const std::string& tier) -> double {
    if (!rule("rerollBurn") || hacked) return 0;
    if (const double* m = burn_memo.find(tier)) return *m;
    const std::vector<Draw> draw = pool_at(tier, 0);
    const Val odds = Val::obj({{"tier", Val(r)}, {"headliner", opts.get("headliner")}, {"extraTaken", opts.get("extraTaken")}, {"extraScreen", opts.get("extraScreen")}, {"roundTiers", opts.get("roundTiers")}});
    double c = 0;
    if (draw.size() >= 5 && picks_left(static_cast<double>(taken.size()), opts.get("headliner"), opts) > 0) {
      // the best of the other draws on a later screen: P(max of n draws <= y) = F(y)^n, F from this pool's weights
      double total = 0;
      for (const auto& d : draw) total = total + d.w;
      std::vector<Draw> sorted = draw;
      std::stable_sort(sorted.begin(), sorted.end(), [](const Draw& a, const Draw& b) { return a.x < b.x; });
      const int n = static_cast<int>(SCREEN_DRAWS) - 1;
      std::vector<double> cum;
      double acc = 0;
      for (const auto& d : sorted) { acc = acc + d.w; cum.push_back(acc / total); }
      // E[(x - M)+] = the integral of F(y)^n from the lowest draw up to x
      auto edge = [&](double x) {
        double e = 0;
        for (size_t i = 0; i < sorted.size() && sorted[i].x < x; ++i) {
          if (!std::isfinite(sorted[i].x)) continue;
          const double hi = i + 1 < sorted.size() ? js::min_of({sorted[i + 1].x, x}) : x;
          double f = 1;
          for (int k = 0; k < n; ++k) f = f * cum[i];
          e = e + f * (hi - sorted[i].x);
        }
        return e;
      };
      double t = 0;
      for (const auto& d : draw)
        t = t + d.w * (std::isfinite(d.x) ? partner_odds(static_cast<double>(taken.size()), tier, static_cast<double>(draw.size()) / d.w, js::merge(odds, Val::obj({{"rounds", rounds_of(picks, d.id)}}))) * edge(d.x) : 0);
      c = t / total;
    }
    burn_memo.set(tier, c);
    return c;
  };
  const long best_j0 = index_of_best();
  // rerollOrder: the best card waits while another card still has its reroll (not on a hacked Command Line screen,
  // where the first reroll draws a tier higher and the order decides which card gets it)
  auto others_open = [&](size_t j) {
    if (!rule("rerollOrder") || hacked) return false;
    for (size_t k = 0; k < offered.size(); ++k) if (k != j && !done.has(oid(k))) return true;
    return false;
  };
  long pick = -1;
  double gain = 0;
  for (size_t j = 0; j < v.size(); ++j) {
    if (done.has(oid(j))) continue;
    if (static_cast<long>(j) == best_j0 && others_open(j)) continue;
    const auto draw = hacked ? hacked_at(tier_of(picks, oid(j))) : pool_at(tier_of(picks, oid(j)), 0);
    if (draw.size() < 5) continue;
    const double keep = keep_without(j);
    const double g = after(draw, keep) - best - burn(tier_of(picks, oid(j)));
    if (g > gain) { gain = g; pick = static_cast<long>(j); }
  }
  double beats_n = 0;
  for (const auto& p : pool) if (p.x > best) beats_n += 1;
  const double beats = beats_n / static_cast<double>(pool.size());
  const double min = rule("rerollMinGain") ? REROLL_GAIN : 0;
  // Debonair: among cards that show the same score (to 0.1), the one with more gold; with the champion known
  // (debonairNearTie), among the cards near-tied with the best one (nearTies).
  const long bi = index_of_best();
  const Val best_o = bi >= 0 ? offered[static_cast<size_t>(bi)] : Val();
  const Val champ = opts.get("champ");
  // offered.flatMap((o) => { const a = ranked.find((x) => x.id === o.id); return a && !dead(o.id) ? [a] : []; })
  auto live_rows = [&]() {
    js::Arr out;
    for (const auto& o : offered) {
      const Val a = find_row(ranked, o.get("id").num());
      if (a.truthy() && !dead(o.get("id").num())) out.push_back(a);
    }
    return Val(std::move(out));
  };
  NumSet band;
  if (hl == "debonair" && rule("debonairNearTie") && champ.truthy() && best_o.truthy())
    for (double x : ids(near_ties(picks, js::to_string(champ), live_rows()))) band.add(x);
  auto same = [&](double x) { return js::math_round(x * 10) == js::math_round(best * 10); };
  std::vector<size_t> tied;
  for (size_t k = 0; k < offered.size(); ++k)
    if (same(v[k]) || (band.has(oid(k)) && v[k] > -INF)) tied.push_back(k);
  Val top_o;
  if (hl == "debonair" && tied.size() > 1) {
    size_t a = tied[0];
    for (size_t i = 1; i < tied.size(); ++i)
      if (offered[tied[i]].get("gold").num_or(0) > offered[a].get("gold").num_or(0)) a = tied[i];
    top_o = offered[a];
  } else {
    // TS: a NaN score makes v.indexOf(best) -1; `top.o.id` below then throws (mirrored).
    top_o = bi >= 0 ? offered[static_cast<size_t>(bi)] : Val();
  }
  // tieBreakTake: among cards near-tied with the best (nearTies), Take is the tie-break pick (not under Debonair, whose
  // gold already broke the tie)
  Val tie;
  if (rule("tieBreakTake") && champ.truthy() && hl != "debonair" && best_o.truthy() && !dead(best_o.get("id").num())) {
    const std::string c = js::to_string(champ);
    const Val ties = near_ties(picks, c, live_rows());
    Val tb = nullptr;
    if (ties.size()) {
      Ids with{best_o.get("id").num()};
      for (double x : ids(ties)) with.push_back(x);
      tb = tie_break(picks, c, with, ranked, opts.get("team"));
    }
    if (tb.truthy()) {
      tie = js::spread(tb);
      js::Arr all{best_o.get("id")};
      for (const auto& x : ties.items()) all.push_back(x);
      js::Arr w;
      for (const auto& x : all) if (!js::strict_eq(x, tb.get("id"))) w.push_back(x);
      tie.set("with", Val(std::move(w)));
    }
  }
  if (tie.get("id").nullish() && top_o.is_undef()) throw std::runtime_error("TypeError: Cannot read properties of undefined (reading 'id')");
  const Val best_id = js::coalesce(tie.get("id"), top_o.get("id"));
  // rerollAll: a reroll of a card you won't take is free (you keep the best either way); the best card only when its
  // own reroll is worth the minimum gain
  Val cards;
  auto find_best_j = [&]() -> long {
    for (size_t j = 0; j < offered.size(); ++j) if (js::strict_eq(offered[j].get("id"), best_id)) return static_cast<long>(j);
    return -1;
  };
  // weakBestNow: while the others still have their rerolls, the best card says Reroll at once when even an average
  // draw beats it by the minimum gain after its burn (the score gap to the pool, not its rank); not on the last screen
  auto weak_now = [&](size_t j) {
    if (!rule("weakBestNow") || hacked || !others_open(j) || picks_left(static_cast<double>(taken.size()), opts.get("headliner"), opts) <= 0) return false;
    const std::string tier = tier_of(picks, oid(j));
    double tw = 0, tx = 0;
    size_t n = 0;
    for (const auto& d : pool_at(tier, 0)) {
      if (!std::isfinite(d.x)) continue;
      tw = tw + d.w;
      tx = tx + d.w * d.x;
      ++n;
    }
    if (n < 5) return false;
    return tx / tw - best - burn(tier) >= js::max_of({min, std::numeric_limits<double>::denorm_min()});
  };
  if (rule("rerollAll") && hacked && rule("hackedWeakest")) {
    // hackedWeakest (Nico 2026-11-29): only the first reroll on a Command Line screen draws a tier higher, so it goes on
    // the weakest card (the draw then only has to beat the better two: the most it can add) and the best card is kept.
    // The other card waits: once the hacked reroll is used the screen is a normal one and its own advice follows.
    const long best_j = find_best_j();
    struct Weak { size_t j; double x, raw; };
    std::vector<Weak> weak_list;
    for (size_t j = 0; j < offered.size(); ++j)
      if (static_cast<long>(j) != best_j && !done.has(oid(j))) weak_list.push_back({j, v[j], raw[j]});
    js::sort_by(weak_list, [](const Weak& a2, const Weak& b2) {
      const double d = a2.x - b2.x;
      if (d != 0 && !std::isnan(d)) return d;  // `a2.x - b2.x || ...`: 0 and NaN fall through
      return a2.raw - b2.raw;
    });
    // (a reroll of a card you won't take is free, as in rerollAll, so the weakest always says Reroll)
    cards = Val::obj();
    cards.set(js::to_string(best_id), Val("take"));
    if (!weak_list.empty()) {
      const Weak weak = weak_list[0];
      cards.set(js::to_string(offered[weak.j].get("id")), Val("reroll"));
      const auto draw = hacked_at(tier_of(picks, oid(weak.j)));
      const double keep = keep_without(weak.j);
      const double g = draw.size() >= 5 ? after(draw, keep) - best : 0;
      pick = g > 0 ? static_cast<long>(weak.j) : -1;
      gain = js::max_of({0, g});
    }
  } else if (rule("rerollAll")) {
    cards = Val::obj();
    const long best_j = find_best_j();
    for (size_t j = 0; j < offered.size(); ++j) {
      const Val& o = offered[j];
      const double id = o.get("id").num();
      if (static_cast<long>(j) == best_j) {
        // the best card's own reroll: the expected best of the screen afterwards, against keeping it
        const auto draw = hacked ? hacked_at(tier_of(picks, id)) : pool_at(tier_of(picks, id), 0);
        const double keep = keep_without(j);
        const double g = draw.size() >= 5 && !others_open(j) ? after(draw, keep) - best - burn(tier_of(picks, id)) : -INF;
        cards.set(js::to_string(o.get("id")), Val(!done.has(id) && ((g > 0 && g >= min) || weak_now(j)) ? "reroll" : "take"));
      } else if (done.has(id)) {
        cards.set(js::to_string(o.get("id")), Val("done"));
      } else {
        // rerollBurn: free only while it can't cost a later screen more than it adds now
        const double c = burn(tier_of(picks, id));
        const auto draw = pool_at(tier_of(picks, id), 0);
        const double keep = keep_without(j);
        cards.set(js::to_string(o.get("id")), Val(c > 0 && draw.size() >= 5 && after(draw, keep) - best - c <= 0 ? "keep" : "reroll"));
      }
    }
  }
  bool take_now = false;
  if (cards.truthy()) {
    bool any_keep = false, any_reroll = false;
    for (const auto& [k, x] : cards.entries()) {
      if (x.is_str() && x.str() == "keep") any_keep = true;
      if (x.is_str() && x.str() == "reroll") any_reroll = true;
    }
    take_now = any_keep && !any_reroll;
  }
  Val out = Val::obj({{"best", best_id}, {"beats", Val(beats)}, {"gain", Val(gain)}, {"rarity", Val(r)}});
  if (cards.truthy()) out.set("cards", cards);
  if (hacked) out.set("hacked", Val(true));
  if (tie.truthy()) out.set("tie", tie);
  if (take_now) out.set("takeNow", Val(true));
  // a hacked Command Line reroll of the weakest card is free and draws a tier higher, so any gain is worth it
  const bool enough = hacked && rule("rerollAll") && rule("hackedWeakest") ? gain > 0 : gain >= min;
  // { action, card, ...out }
  Val res = pick >= 0 && gain > 0 && enough
                ? Val::obj({{"action", Val("reroll")}, {"card", offered[static_cast<size_t>(pick)].get("id")}})
                : Val::obj({{"action", Val("keep")}, {"card", Val(nullptr)}});
  for (const auto& [k, x] : out.entries()) res.set(k, x);
  return res;
}

}  // namespace deeparam::eng
