// Placeholder until src/first_buys.cpp exists.
#include <stdexcept>
#include "engine_impl.hpp"
namespace deeparam::eng {
#define TODO(f) throw std::runtime_error("not ported yet: " f)
Ids first_buy_order(const Ids&) { TODO("firstBuyOrder"); }
Val late_buy_order(const Val&, const std::function<double(const Val&)>&, const std::function<bool(const Val&)>&, double, const std::function<bool(const Val&)>&) { TODO("lateBuyOrder"); }
Ids card_buy_order(const Ids&, const std::function<bool(double)>&) { TODO("cardBuyOrder"); }
}
