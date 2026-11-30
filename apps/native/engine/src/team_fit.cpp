// web/src/lib/team-fit-score.ts: champion select scoring (rankPicks, teamEdge, pairBoost) from team-fit.json.
#include <algorithm>
#include <string>
#include <vector>

#include "engine_impl.hpp"

namespace deeparam::eng {

namespace {

/** [a, b].sort().join(sep): the default sort compares as strings (UTF-16 code units; byte order for these ASCII keys). */
std::string sorted_join(const std::string& a, const std::string& b, const char* sep) {
  return b < a ? b + sep + a : a + sep + b;
}

bool has_str(const std::vector<std::string>& xs, const std::string& x) { return std::find(xs.begin(), xs.end(), x) != xs.end(); }

}  // namespace

Val pair_boost(const Val& d, const std::string& a, const std::string& b) {
  // pairKey(a, b)
  const Val exact = d.get("pairs").get(sorted_join(a, b, " "));
  if (!exact.is_undef()) return Val::obj({{"boost", exact}, {"exact", Val(true)}});
  const Val as = js::coalesce(d.get("champions").get(a).get(1), Val::arr());
  const Val bs = js::coalesce(d.get("champions").get(b).get(1), Val::arr());
  double sum = 0;
  double n = 0;
  for (const auto& x : as.items())
    for (const auto& y : bs.items()) {
      const Val v = d.get("archetypes").get(sorted_join(js::to_string(x), js::to_string(y), "+"));
      if (!v.is_undef()) {
        sum += v.num();
        n += 1;
      }
    }
  return Val::obj({{"boost", Val(n != 0 ? sum / n : 0.0)}, {"exact", Val(false)}});
}

double team_edge(const Val& d, const std::vector<std::string>& team) {
  // strength = (a) => d.champions[a][0]
  const double pm = d.get("pairMean").num_or(0);
  double v = 0;
  for (size_t i = 0; i < team.size(); ++i) {
    const std::string& a = team[i];
    v += d.get("champions").get(a).get(0).num() - 0.5;
    for (size_t j = i + 1; j < team.size(); ++j) v += pair_boost(d, a, team[j]).get("boost").num() - pm;
  }
  return v;
}

Val rank_picks(const Val& d, const std::vector<std::string>& allies, const std::vector<std::string>& options) {
  const Val champions = d.get("champions");
  std::vector<std::string> team;
  for (const auto& a : allies) if (champions.get(a).truthy()) team.push_back(a);
  std::vector<std::string> others;
  for (const auto& id : champions.keys()) if (!has_str(team, id)) others.push_back(id);
  js::StrMap<double> avg;
  for (const auto& a : team) {
    double s = 0;
    for (const auto& id : others) s = s + pair_boost(d, id, a).get("boost").num();
    avg.set(a, s / (others.empty() ? 1 : static_cast<double>(others.size())));
  }
  std::vector<std::string> pool;
  for (const auto& id : options.empty() ? others : options)
    if (champions.get(id).truthy() && !has_str(team, id)) pool.push_back(id);
  js::Arr rows;
  for (const auto& id : pool) {
    const double strength = champions.get(id).get(0).num() - 0.5;
    js::Arr parts;
    for (const auto& ally : team) {
      const Val p = pair_boost(d, id, ally);
      parts.push_back(Val::obj({{"ally", Val(ally)}, {"boost", Val(p.get("boost").num() - avg.get_or(ally, 0))}, {"exact", p.get("exact")}}));
    }
    double fit = 0;
    for (const auto& p : parts) fit = fit + p.get("boost").num();
    rows.push_back(Val::obj({{"id", Val(id)}, {"score", Val(strength)}, {"strength", Val(strength)}, {"fit", Val(fit)}, {"parts", Val(std::move(parts))}}));
  }
  js::sort_by(rows, [](const Val& x, const Val& y) { return y.get("score").num() - x.get("score").num(); });
  return Val(std::move(rows));
}

}  // namespace deeparam::eng
