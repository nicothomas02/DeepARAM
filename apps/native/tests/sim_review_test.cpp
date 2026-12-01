// The post-game review's simulator comparison (core/sim_review.cpp) on the simulator's own data.
#include <cstdio>
#include <sstream>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

#include "sim_review.h"

static int fails = 0;
#define CHECK(c)                                                         \
  do {                                                                   \
    if (!(c)) {                                                          \
      std::fprintf(stderr, "FAIL %s:%d %s\n", __FILE__, __LINE__, #c);   \
      ++fails;                                                           \
    }                                                                    \
  } while (0)

int main() {
  deeparam::SimReview r;
  std::string err;
  CHECK(r.load(SIM_DATA, &err));
  if (!err.empty()) std::fprintf(stderr, "%s\n", err.c_str());
  // Jinx at 11: Infinity Edge vs a second pair of boots-tier filler (Sheen, 3057), against a full enemy team
  const char* q =
      R"({"champ":"jinx","level":11,"augs":[],"a":[3006,3031],"b":[3006,3057,1038],)"
      R"("allies":[{"champ":"Leona","items":[3068],"level":10},{"champ":"Lulu","items":[],"level":10}],)"
      R"("enemies":[{"champ":"Ahri","items":[6655],"level":11},{"champ":"Garen","items":[3068],"level":12},)"
      R"({"champ":"Lux","items":[],"level":10},{"champ":"Darius","items":[],"level":11},{"champ":"Sona","items":[],"level":10}],)"
      R"("trials":300,"seed":7,"threads":2})";
  const auto a1 = nlohmann::json::parse(r.compare(q));
  std::fprintf(stderr, "%s\n", a1.dump().c_str());
  CHECK(a1.value("ok", false));
  CHECK(a1.contains("diff") && a1.contains("se") && a1["se"].get<double>() > 0);
  CHECK(a1["enemy_level"] == 11);
  // the same request gives the same bytes (fixed seed)
  CHECK(r.compare(q) == a1.dump());
  // unknown champion, same build, bad JSON
  CHECK(!nlohmann::json::parse(r.compare(R"({"champ":"Nobody","a":[3031],"b":[3046],"enemies":[{"champ":"Ahri"}]})")).value("ok", true));
  CHECK(!nlohmann::json::parse(r.compare(R"({"champ":"Jinx","a":[3031],"b":[3031],"enemies":[{"champ":"Ahri"}]})")).value("ok", true));
  CHECK(!nlohmann::json::parse(r.compare("not json")).value("ok", true));
  // every data file the site's simulator build embeds is one the app loads (a new one needs adding to data_files)
  {
    std::istringstream embed(SIM_EMBED);
    std::string name;
    int n = 0;
    while (embed >> name) {
      ++n;
      bool known = false;
      for (const auto& f : deeparam::SimReview::data_files()) known = known || name == f.name;
      if (!known) std::fprintf(stderr, "simulator data file unknown to the app: %s\n", name.c_str());
      CHECK(known);
    }
    CHECK(n >= 8);
  }
  // the site's files.json: used when it names every required file (all then required), else the built-in list
  {
    using R = deeparam::SimReview;
    const auto names = [](const std::vector<R::DataFile>& fs) {
      std::string s;
      for (const auto& f : fs) s += std::string(f.name) + (f.required ? "!" : "?") + " ";
      return s;
    };
    const std::string builtin = names(R::data_files());
    CHECK(names(R::live_files("")) == builtin);
    CHECK(names(R::live_files(R"({"files":["champions.json"]})")) == builtin);
    const auto full = names(R::live_files(
        R"({"files":["mayhem_rules.json","champions.json","items.json","augments.json","augment_pools.json",)"
        R"("cn_enemy_pool.json","combos.json","headliners.json","targetability.json","../x.json","new_one.json"]})"));
    CHECK(full == "mayhem_rules! champions! items! augments! augment_pools! cn_enemy_pool! combos! headliners! "
                  "targetability! new_one! ");
    // a bad file leaves what was loaded untouched
    deeparam::SimReview bad = r;
    CHECK(!bad.load_texts({{"items", "{"}}, &err));
    CHECK(bad.ready());
  }
  std::printf("%s\n", fails ? "FAILED" : "ok");
  return fails ? 1 : 0;
}
