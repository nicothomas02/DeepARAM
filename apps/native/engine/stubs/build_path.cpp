// Placeholder until src/build_path.cpp exists.
#include <stdexcept>
#include "engine_impl.hpp"
namespace deeparam::eng {
#define TODO(f) throw std::runtime_error("not ported yet: " f)
Val enemy_magic(const Val&, const Val&) { TODO("enemyMagic"); }
Val triggers(const Val&, const Val&, const Val&) { TODO("triggers"); }
Val situational(const Val&, const Val&, const Val&, const Val&, const Ids&, const ItemSet&, const AugName&) { TODO("situational"); }
StrMap<std::string> dead_kinds(const Ids&) { TODO("deadKinds"); }
Val pair_fits(const Val&, const Val&) { TODO("pairFits"); }
std::string augment_item_why(const Val&) { TODO("augmentItemWhy"); }
Val slot_cue(const Val&, const Ids&, const Val&, const Val&, const Val&, const AugName&) { TODO("slotCue"); }
const NumMap<Ids>& UPGRADES() { TODO("UPGRADES"); }
std::optional<std::string> style_share(std::string_view) { TODO("STYLE_SHARE"); }
std::optional<std::string> style_type(std::string_view) { TODO("STYLE_TYPE"); }
std::optional<std::string> style_name(std::string_view) { TODO("STYLE_NAMES"); }
const Ids* quest_items(double) { TODO("QUEST_ITEMS"); }
std::optional<double> quest_reward(double) { TODO("QUEST_REWARDS"); }
const std::vector<std::string>* resist_augments(double) { TODO("RESIST_AUGMENTS"); }
const Val& OWNER_AUGMENT_ITEMS() { TODO("OWNER_AUGMENT_ITEMS"); }
Val disables(double) { TODO("DISABLES"); }
const Val& TYPE_SWITCH() { TODO("TYPE_SWITCH"); }
const Val& AUGMENT_ITEMS() { TODO("AUGMENT_ITEMS"); }
const Val& LEAN_IN() { TODO("LEAN_IN"); }
const Val& UPGRADE_TIMING() { TODO("UPGRADE_TIMING"); }
const Val& CONVERTER_TIMING() { TODO("CONVERTER_TIMING"); }
const Val& AUGMENT_OPENS() { TODO("AUGMENT_OPENS"); }
const Val& GRIT_STACKS() { TODO("GRIT_STACKS"); }
const Val& CONVERTERS() { TODO("CONVERTERS"); }
const Val& CONVERTER_BEATS() { TODO("CONVERTER_BEATS"); }
const Val& CRIT_OVERCAP() { TODO("CRIT_OVERCAP"); }
const Val& CORE_STRICTNESS() { TODO("CORE_STRICTNESS"); }
const Val& BUY_SLOT() { TODO("BUY_SLOT"); }
const Val& AUGMENT_SHIFT() { TODO("AUGMENT_SHIFT"); }
void shift_table_for(double) { TODO("shiftTableFor"); }
bool shift_sure(const Val&, int) { TODO("shiftSure"); }
Shift shift_of(const Ids&, double) { TODO("shiftOf"); }
Build2 class_build(const Val&, const Val&, const std::string&, bool, const ItemRules&) { TODO("classBuild"); }
Build2 own_build(const Val&, const Val&, const Val&, const ItemRules&, const Want&) { TODO("ownBuild"); }
Val pick_build(const Val&, const Val&, const Val&, const std::string&, const Ids&, const ItemSet&, const ItemRules&, const Val&, const Val&, const Val&) { TODO("pickBuild"); }
Val later_picks(const Val&, const ItemSet&, const ItemRules&) { TODO("laterPicks"); }
Val buy_now(const Val&, double, const ItemSet&, double) { TODO("buyNow"); }
std::string skill_up(const Val&, const Val&, double, const Ids&, const std::string&, double, const Val&, const Val&) { TODO("skillUp"); }
Val why_best(double, const std::string&, const std::string&, const Ids&, const Val&, const Val&, const Val&) { TODO("whyBest"); }
double PAIR_MIN_RATE() { TODO("PAIR_MIN_RATE"); }
Val pair_of_kind(const Val&, const Val&) { TODO("pairOfKind"); }
const StrSet& SIM_KIT_SHORT() { TODO("SIM_KIT_SHORT"); }
Val lucky_build(const Val&) { TODO("luckyBuild"); }
NumSet must_have(const std::string&) { TODO("mustHave"); }
std::optional<EnemyStats> enemy_stats(const Val&, double) { TODO("enemyStats"); }
Val pen_second(const Val&, const Ids&, double, const std::function<double(double)>&, std::optional<double>, double) { TODO("penSecond"); }
Val place_after(const Val&, const Val&, double, const std::function<bool(const Val&)>&) { TODO("placeAfter"); }
Val breakpoints(const Val&, double, bool, const NumSet&, const NumSet&) { TODO("breakpoints"); }
std::string situation_label(const Val&) { TODO("situationLabel"); }
Val start_for(const Val&, const Ids&, const Val&, const Val&) { TODO("startFor"); }
std::optional<Ids> fill_start(const Ids&, const Ids&, double, const Val&) { TODO("fillStart"); }
std::string ord(double) { TODO("ord"); }
std::optional<std::string> slot_augment(double) { TODO("SLOT_AUGMENTS"); }
Val split_for(const Val&, const Val&, const Ids&) { TODO("splitFor"); }
Val without_gated(const Val&, const std::function<bool(const Val&)>&, const ItemRules&) { TODO("withoutGated"); }
}
