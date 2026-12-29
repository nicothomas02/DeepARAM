// The build engine's shared declarations: the C++ port of web/src/lib/engine/build-engine.ts (one function per TS
// function, same names in snake_case, same order of operations). See PORTING.md for the rules every port follows.
//
//   core.cpp        lines 1-345    rules, small helpers, item limits (itemRules), held forms
//   augments.cpp    lines 346-1019 augment ranking, combo odds, stickers, near-ties, tie-break, reroll advice
//   build_path.cpp  lines 1020-1928 enemy damage, situational items, build styles, later picks, skills, why-best,
//                                   breakpoints, starts
//   plan.cpp        lines 1929-     plan()
//   first_buys.cpp  first-buys.ts (and combo.ts constants)
//   team_fit.cpp    web/src/lib/team-fit-score.ts (champion select)
#pragma once

#include <array>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "js.hpp"

namespace deeparam::eng {

using js::Val;
using js::NumSet;
using js::NumMap;
using js::StrSet;
using js::StrMap;
/** number[] of item or augment ids. Doubles, as in JS: itemId() of a missing icon is NaN and must stay NaN. */
using Ids = std::vector<double>;
using AugName = std::function<std::string(double)>;

extern const char* const ENGINE_VERSION;

// ---- embedded data (web/src/data/*.json, parsed once) and the RULES table (data/rules.json) ----
/** One of the engine's own data files by name without .json ("augment-items", "core-strictness", ...). */
const Val& data(std::string_view name);
/** RULES[name].on. Unknown names throw (a typo must not silently turn a rule off). */
bool rule(std::string_view name);
/** RULES as a JS object (source, on, why per rule). */
const Val& rules_table();

// ---- conversions ----
Ids ids(const Val& arr);  // Number() of each element of a JS array (missing -> empty)
Val val(const Ids& xs);   // a JS array of numbers
bool includes(const Ids& xs, double x);  // Array.prototype.includes (SameValueZero)
double index_of(const Ids& xs, double x);  // indexOf (-1)
std::string key(double id);  // String(id) as a property key

// ---------------------------------------------------------------------------------------------------------------
// core.cpp (build-engine.ts lines 1-345)

inline const NumSet TIER1_BOOTS{1001, 2422};
inline constexpr double STAT_BONUS = 220000;
inline const NumSet STAT_BONUS_IDS{6032};
inline const NumSet TEAR_ITEMS{3003, 3004, 3119, 2526};
inline const NumSet CONSUMABLES{2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3340, 3363, 3364, 2010, 2001};
inline constexpr double ADAPT = 1205;
/** holderOptions: at most this many such options at once (TS HOLDER_OPTIONS_MAX). */
inline constexpr int HOLDER_OPTIONS_MAX = 2;
/** augmentSwapType: augments that convert one damage type into the other (ADAPt, escAPADe). */
inline const NumSet SWAP_TYPE_CONVERTERS{1205, 1206, 205, 206};
inline constexpr double NO_MANA_NO_PROBLEM = 3059;
inline constexpr double TEAR_OF_THE_GODDESS = 3070;
/** heldPartSticky: gold of held parts from which their item goes before boots that are Next (as plan HELD_OVER_BOOTS). */
inline constexpr double HELD_OVER_BOOTS = 1600;
/** heldOffPath, heldPartSticky: gold of held parts over the planned item's own from which they push the plan aside (as plan HELD_LEAD). */
inline constexpr double HELD_LEAD = 400;
/** skippedRescore: the Legendary slot from which a skipped first item is scored again (as plan SKIPPED_RESCORE_SLOT). */
inline constexpr double SKIPPED_RESCORE_SLOT = 4;
/** firstBuys: with this many Legendaries finished, an unbought item that grows while held is planned no more (as plan GROW_BY). */
inline constexpr double GROW_BY = 2;

/** keyIn: the key of `obj` equal to `champ` ignoring case; undefined (nullopt) when obj or champ is missing/empty. */
std::optional<std::string> key_in(const Val& obj, std::string_view champ);
/** keyIn(...) ?? "" (the common `obj[keyIn(obj, c) ?? ""]` lookup). */
std::string key_in_or(const Val& obj, std::string_view champ);
/** itemId(icon): the base item id of an icon path (NaN when it has none). */
double item_id(const Val& icon);
/** id % 10000 (JS %, NaN stays NaN). */
double base(double id);
/** TRANSFORMED_FROM[base(id)] ?? base(id). */
double owned_id(double id);
/** BP_FINISHED.has(id) (breakpoints.json "finished"). */
bool bp_finished(double id);
/** SUSTAIN_ITEMS.has(id). */
bool is_sustain_item(double id);
/** CC_ITEMS.has(id). */
bool is_cc_item(double id);
bool is_shield_item(double id);
/** ICON_ID[n] or undefined. */
std::optional<double> icon_id(double n);
const NumMap<double>& TRANSFORMED_FROM();
Val held_form(const Val& it, const Ids& items, const Val& k);
/** champKey: lower case, letters only. */
std::string champ_key(std::string_view s);
/** augmentItemLead (TS leadPick): of an augment's or converter's passing items, `first` unless another has a clear real
 *  lead over it (clearLead); then the best-scored of those. */
double lead_pick(const std::string& champ, double first, const Ids& options);
/** nameKey: lower case, letters and digits only. */
std::string name_key(std::string_view s);
/** headlinerKey ("K/DA" -> "kda"). */
std::string headliner_key(const Val& h);

/** A Set<number>: plain, or OwnedItems (ids stored and looked up as owned_id). */
struct ItemSet {
  NumSet s;
  bool owned_ids = false;
  ItemSet() = default;
  /** new OwnedItems(items) */
  static ItemSet owned(const Ids& items);
  /** new Set(items) */
  static ItemSet plain(const Ids& items);
  bool has(double id) const { return s.has(owned_ids ? owned_id(id) : id); }
  void add(double id) { s.add(id); }
  size_t size() const { return s.size(); }
  auto begin() const { return s.begin(); }
  auto end() const { return s.end(); }
  /** [...set] */
  Ids list() const { return s.order; }
};

struct ItemRules {
  std::function<bool(double, double)> clash;
  std::function<bool(double, double)> substitute;
};
ItemRules item_rules(const Val& k, const Ids& taken = {});

// ---------------------------------------------------------------------------------------------------------------
// first_buys.cpp (first-buys.ts)

inline const NumSet FIRST_BUYS{3084, 3032, 6657, 6697};
inline const NumSet LATE_BUYS{3033, 3036, 3135, 3137, 3302, 6694, 8010};
Ids first_buy_order(const Ids& ids);
/** lateBuyOrder on a JS array of anything (Named rows or numbers). */
Val late_buy_order(const Val& list, const std::function<double(const Val&)>& id, const std::function<bool(const Val&)>& is_boots,
                   double slots = 2, const std::function<bool(const Val&)>& fixed = nullptr);
Ids card_buy_order(const Ids& ids, const std::function<bool(double)>& is_boots);

// ---------------------------------------------------------------------------------------------------------------
// augments.cpp (lines 346-1019): the companion's augment calls. Arguments as the TS functions take them; every result
// is the JS value the TS returns.

Val rank_augments(const Val& picks, const std::string& champ, const Ids& taken, const Val& opts);
Val reroll_advice(const Val& picks, const Val& ranked, const Val& offered, const Ids& taken, const Val& opts);
Val rerolled_between(const Ids& prev, const Ids& next);
Val near_ties(const Val& picks, const std::string& champ, const Val& offered);
Val tie_break(const Val& picks, const std::string& champ, const Ids& ids, const Val& ranked, const Val& team);
Val sticker_value(const std::string& member, const Val& champ, const Val& kinds, const Val& picks, double level, const Ids& held);
Val augment_conflict(const Val& picks, const Ids& taken, double id);  // string or null
bool locked(double id, const Ids& taken, const Ids& items = {});
inline const std::array<std::pair<const char*, double>, 3> EMPOWERS{{{"Q", 3170}, {"W", 3171}, {"E", 3172}}};

// ---------------------------------------------------------------------------------------------------------------
// build_path.cpp (lines 1020-1928)

Val enemy_magic(const Val& k, const Val& enemies);  // number or null
/** triggers(): Record<string, string>. */
Val triggers(const Val& k, const Val& fit, const Val& enemies, const Val& allies = Val());
/** healerCount(enemies) and allyAntiHeal(allies) (kitHealers, counterInCore, partPick). */
double healer_count(const Val& enemies);
/** defensiveBuild(items, k): -1 none, 0 no, 1 yes; frontCount(enemies, k, arch). Nico 2026-12-11: builds, not class. */
int defensive_build(const std::vector<double>& items, const Val& k);
double front_count(const Val& enemies, const Val& k, const Val& fit);
double attacker_count(const Val& players, const Val& k);
bool ally_anti_heal(const Val& allies);
/** situational(): LitItem[]. `skip` is plan()'s OwnedItems. */
Val situational(const Val& champ, const Val& k, const Val& fit, const Val& enemies, const Ids& taken, const ItemSet& skip,
                const AugName& aug_name = nullptr, const NumSet* style_items = nullptr, const Val& allies = Val(),
                const Val& headliner = Val());
/** deadKinds(): item kind -> rule, in JS Map order. */
StrMap<std::string> dead_kinds(const Ids& taken);
Val pair_fits(const Val& p, const Val& type_share);  // true, false or null
/** PAIR_MIN_RATE: the lowest pooled rate among all augment-items.json pairs (before the MIN_HOLDERS filter). */
double PAIR_MIN_RATE();
/** pairOfKind(): the pair with its kind's rate and base, or `p` itself. */
Val pair_of_kind(const Val& p, const Val& type_share);
std::string augment_item_why(const Val& p);
/** masterworkPick(): the owned legendary a Masterwork-style upgrade should go on (masterworkValue), or the path's pick. */
std::optional<double> masterwork_pick(const std::string& champ, const Ids& eligible, std::optional<double> by_path);
/** masterworkOrder(): Ornn's teammates to forge for, [{champ, item, gain}] or null. */
Val masterwork_order(const Val& game, const Val& k);
/** slotCue(): {item, why, estimated} or null. `destiny` is a number or null. */
Val slot_cue(const Val& game, const Ids& taken, const Val& path, const Val& destiny, const Val& k, const AugName& aug_name);

const NumMap<Ids>& UPGRADES();
inline constexpr double WEAPON_OF_DESTINY = 3081;
inline constexpr double KING_ME = 1337;
inline constexpr double KNIGHTS_VOW = 3109;
inline constexpr double MERCURY = 3111;
inline constexpr double STEELCAPS = 3047;
inline constexpr double TYPE_MIN = 0.03;
// ownedTypeEvidence: what an owned item that fits both damage types (Guinsoo's, Nashor's) counts for the path
inline constexpr double OWNED_NEUTRAL = 0.5;
inline constexpr double HOLDER_MARGIN = 0.01;
inline constexpr double STYLE_ITEM_POINTS = 2;  // styleWorth: win points one owned item counts for its build
inline constexpr double KIT_PAIR_RATE = 0.5;
inline constexpr double KIT_PAIR_LIFT = 0.2;
inline constexpr double CONVERTER_GAIN = 2;
inline constexpr double SHIFT_ORDER_GAIN = 8;
inline constexpr double RUSH_Z_BUILD = 3, RUSH_Z_EARLY = 2, RUSH_LIFT = 0.15;
/** simNoise floor: under a 1% gap the simulator orders items like real games no better than a coin flip. */
inline constexpr double SIM_GAIN_FLOOR = 1;
/** simGainBar(se): the gain a simulator result must reach to count (simNoise), else CONVERTER_GAIN. */
double sim_gain_bar(const Val& se);
/** pairFdr false-discovery rate. */
inline constexpr double PAIR_FDR_Q = 0.05;
/** bhBar: Benjamini-Hochberg bar among one-sided z scores (Infinity: none). Takes JS values: non-finite are skipped. */
double bh_bar(const std::vector<Val>& zs, double q = PAIR_FDR_Q);
double FDR_Z_BUILD();
double FDR_Z_EARLY();
struct RushBars { double build, early; };
RushBars rush_bars(double a, double i);
/** rushPass(a, i, v): v[4] >= build bar && v[5] >= early bar. */
bool rush_pass(double a, double i, const Val& v);
inline constexpr double SHIFT_SWAP_MIN = 0.1;
inline constexpr double MIN_HOLDERS = 50;
inline constexpr double START_GOLD = 1400;
/** STYLE_SHARE / STYLE_TYPE / STYLE_NAMES: lookups (undefined -> nullopt). */
std::optional<std::string> style_share(std::string_view style);
std::optional<std::string> style_type(std::string_view style);
std::optional<std::string> style_name(std::string_view style);
inline const NumSet STACKING{6697, 3084, 3070, 3004, 3003, 3119};
inline const NumSet BACK_TO_BASICS{1004, 4};
inline const NumSet TO_AP{1205, 205};
inline const NumSet TO_AD{1206, 206};
/** %-health items filed "Vs tanks" by their shop text: they answer a high-health team (hpCounters). */
inline const NumSet HP_ITEMS{3153, 3036, 6653};
/** Items with Shield Reaver (TS ANTI_SHIELD): Serpent's Fang. */
inline const NumSet ANTI_SHIELD{6695};
inline constexpr double SERPENTS_FANG = 6695;
/** apShieldNote: shielding enemies from which an AP build sees Serpent's Fang as an option (TS AP_SHIELD_NOTE_MIN). */
inline constexpr double AP_SHIELD_NOTE_MIN = 4;
/** apShieldNote: enemies who shield a lot, own a shield item or hold a shield augment (TS plan()). */
double shield_note_count(const Val& enemies, const Val& fit);
/** TRANSMUTE[id] is set: Transmute Gold/Prismatic/Chaos or Pandora's Box (a random draw, not a choice). */
bool is_transmute(double id);
inline const NumSet CRIT_AUGMENTS{1047, 1048, 1118, 1328, 2010, 3123, 1077, 1080, 1415, 1092, 2009};
/** CRIT_CONVERTERS: kit-lists.json .critToAd (innate turns crit past 100% into AD; data/wiki/kit_lists.py). */
const StrSet& CRIT_CONVERTERS();
/** R_PASSIVE: kit-lists.json .rPassive (the ultimate has a passive, Riot's R text). */
const StrSet& R_PASSIVE();
inline const StrSet TANKY{"Vanguard", "Warden", "Juggernaut"};
inline const StrSet VOW_OWNERS{"Warden", "Vanguard", "Juggernaut", "Enchanter", "Catcher"};
/** QUEST_ITEMS[a] (nullptr when none). */
const Ids* quest_items(double augment);
/** QUEST_REWARDS[a] (nullopt when none). */
std::optional<double> quest_reward(double augment);
/** RESIST_AUGMENTS[a] (nullptr when none). */
const std::vector<std::string>* resist_augments(double augment);
/** DISABLES[a]: {kind, rule} or undefined. */
Val disables(double augment);

// Data tables (embedded JSON, as the TS consts hold them). Each is the JS value (object or array).
const Val& TYPE_SWITCH();        // augment-type-switch.json .augments
/** typeSwitchAlone: most of the augment's holders switched (over 50%), so it flips the build on its own. */
bool type_switch_alone(double a);
const Val& AUGMENT_ITEMS();      // augment-items.json .pairs filtered to holders >= MIN_HOLDERS (array)
const Val& LEAN_IN();            // augment-lean-in.json .pairs
const Val& UPGRADE_TIMING();     // upgrade-timing.json .augments
const Val& CONVERTER_TIMING();   // converter-timing.json .augments
const Val& CONVERTER_FLIPS();    // converter-flips.json .augments
/** converterSimFlip (TS converterFlipOk): false where the simulator scores the converter's switch to this style clearly worse. */
bool converter_flip_ok(double a, const std::string& champ, const std::string& st);
const Val& AUGMENT_OPENS();      // augment-opens.json .augments
const Val& GRIT_STACKS();        // grit-stacks.json .champions
const Val& CONVERTERS();         // augment-converters.json .pairs
const Val& CONVERTER_BEATS();    // converter-beats.json .pairs (converterBeats)
const Val& CRIT_OVERCAP();       // crit-overcap.json .champions
bool crit_fourth_backed(const std::string& key);  // crit-fourth.json: the champion's 4+ crit full builds lead 3-crit by 2+ errors
const Val& CORE_STRICTNESS();    // core-strictness.json .champions
const Val& BUY_SLOT();           // item-buy-slot.json .items
const Val& BUY_SLOT_OWN();       // item-buy-slot.json .champions (champion's own median where it differs)
const Val& BUY_SLOT_STYLE();     // item-buy-slot.json .styles (a build style's buyers' median where it differs)
/** SIM_KIT_SHORT: champion keys of sim-kit-short.json .champions. */
const StrSet& SIM_KIT_SHORT();
/** The augment pull table plan() picked for this game (shiftTableFor); AUGMENT_SHIFT. */
const Val& AUGMENT_SHIFT();
void shift_table_for(double frontliners);

struct Shift {
  double build = 0, early = 0;
  Val by = nullptr;  // number or null
  bool sure = false;
};
bool shift_sure(const Val& v, int at);
Shift shift_of(const Ids& taken, double id);

using Build2 = std::optional<std::pair<Ids, Ids>>;
Build2 class_build(const Val& picks, const Val& k, const std::string& style, bool magic, const ItemRules& rules);
/** ownBuild `want`: {type} or {style, magic}. */
struct Want {
  bool is_type = false;
  std::string type;   // "ap" | "ad" when is_type
  std::string style;  // otherwise
  bool magic = false;
};
Build2 own_build(const Val& bought, const Val& picks, const Val& k, const ItemRules& rules, const Want& want);
/** styleWorth: win points the held augments move from build `cur` to build `to` among the champion's own players; 0 without data. */
double style_shift(const std::string& champ, const Ids& taken, const Val& cur, const std::string& to);
/** pickBuild(): BuildPick as a JS object. `forced` is {style, because, magic, type?} or null; base_style a string or null. */
Val pick_build(const Val& base0, const Val& picks, const Val& k, const std::string& champ, const Ids& taken, const ItemSet& owned,
               const ItemRules& rules, const Val& forced = nullptr, const Val& base_style = nullptr, const Val& bought = Val(),
               const NumSet& planned = NumSet());
/** laterPicks(): [{slot, it, alts}] or null. */
Val later_picks(const Val& champ, const ItemSet& owned, const ItemRules& rules, const std::function<bool(double)>& too_late = {});
Val buy_now(const Val& k, double next_id, const ItemSet& owned, double gold, const std::string& champ = "", bool anti_heal = false,
            const Ids* held = nullptr);
std::string skill_up(const Val& order, const Val& pts, double level, const Ids& taken, const std::string& champ, double e_cap = 5,
                     const Val& split = Val(), const Val& ranks = Val());
Val why_best(double id, const std::string& champ, const std::string& name, const Ids& taken, const Val& why, const Val& profiles = Val(),
             const Val& type_share = Val());
Val lucky_build(const Val& champ);  // a builds[] row or null
NumSet must_have(const std::string& champ);
struct EnemyStats {
  std::array<double, 3> got{}, usual{};
};
std::optional<EnemyStats> enemy_stats(const Val& enemies, double level = 18);
/** hasFightStats(): any enemy counts fight stats beyond its printed ones (enemyFightStats). */
bool has_fight_stats(const Val& enemies, double level = 18);
/** penSecond(): {id, slot, why} or null. `from` defaults to finished + 1. */
/** PEN_STAT[id]: 1 armor, 2 magic resist, 0 not a pen item. */
int pen_stat(double id);
Val pen_second(const Val& game, const Ids& ids, double finished = 0, const std::function<double(double)>& at = nullptr,
               std::optional<double> from = std::nullopt, double last = 6, std::array<double, 2> pen = {0, 0});
/** placeAfter(list, it, n, leg) on a JS array (`it` compared by ===). */
Val place_after(const Val& list, const Val& it, double n, const std::function<bool(const Val&)>& leg);
Val breakpoints(const Val& enemies, double level, bool magic, const NumSet& known, const NumSet& pool = {});
std::string situation_label(const Val& when);
/** startFor(): {start, augment, rich, filled}. `gold` undefined when the app passes none. */
Val start_for(const Val& champ, const Ids& taken, const Val& gold = Val(), const Val& kinds = Val());
/** fillStart(): ids or nullopt. */
std::optional<Ids> fill_start(const Ids& start, const Ids& targets, double gold, const Val& recipes);
/** ord(n): "1st", "2nd", ... */
std::string ord(double n);
/** SLOT_AUGMENTS[a]: "Q" | "W" | "E" or nullopt. */
std::optional<std::string> slot_augment(double augment);
/** splitFor(): {order, split, tipped}. */
Val split_for(const Val& order, const Val& split, const Ids& taken);
Val without_gated(const Val& champ, const std::function<bool(const Val&)>& gated, const ItemRules& rules);

// ---------------------------------------------------------------------------------------------------------------
// plan.cpp

/** plan(input): Plan as a JS object. `input` is the PlanInput object {champ, kinds, picks, fit, game, taken, lucky, why, profiles}. */
Val plan(const Val& input);

// ---------------------------------------------------------------------------------------------------------------
// team_fit.cpp (web/src/lib/team-fit-score.ts)

Val rank_picks(const Val& d, const std::vector<std::string>& allies, const std::vector<std::string>& options = {});
double team_edge(const Val& d, const std::vector<std::string>& team);
Val pair_boost(const Val& d, const std::string& a, const std::string& b);

}  // namespace deeparam::eng
