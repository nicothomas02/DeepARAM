// Placeholder until src/team_fit.cpp exists.
#include <stdexcept>
#include "engine_impl.hpp"
namespace deeparam::eng {
#define TODO(f) throw std::runtime_error("not ported yet: " f)
Val rank_picks(const Val&, const std::vector<std::string>&, const std::vector<std::string>&) { TODO("rankPicks"); }
double team_edge(const Val&, const std::vector<std::string>&) { TODO("teamEdge"); }
Val pair_boost(const Val&, const std::string&, const std::string&) { TODO("pairBoost"); }
}
