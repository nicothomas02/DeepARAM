// Placeholder until src/augments.cpp exists (CMake picks the real file).
#include <stdexcept>
#include "engine_impl.hpp"
namespace deeparam::eng {
#define TODO(f) throw std::runtime_error("not ported yet: " f)
Val rank_augments(const Val&, const std::string&, const Ids&, const Val&) { TODO("rankAugments"); }
Val reroll_advice(const Val&, const Val&, const Val&, const Ids&, const Val&) { TODO("rerollAdvice"); }
Val rerolled_between(const Ids&, const Ids&) { TODO("rerolledBetween"); }
Val near_ties(const Val&, const std::string&, const Val&) { TODO("nearTies"); }
Val tie_break(const Val&, const std::string&, const Ids&, const Val&, const Val&) { TODO("tieBreak"); }
Val sticker_value(const std::string&, const Val&, const Val&, const Val&, double, const Ids&) { TODO("stickerValue"); }
Val augment_conflict(const Val&, const Ids&, double) { TODO("augmentConflict"); }
bool locked(double, const Ids&, const Ids&) { TODO("locked"); }
}
