// The engine host loads the site's engine.js and answers like the browser does (parity with node: parity.mjs).
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "engine_host.h"

static int fails = 0;
#define CHECK(c)                                                  \
  do {                                                            \
    if (!(c)) {                                                   \
      std::fprintf(stderr, "FAIL %s:%d %s\n", __FILE__, __LINE__, #c); \
      ++fails;                                                    \
    }                                                             \
  } while (0)

int main() {
  std::ifstream f(ENGINE_JS, std::ios::binary);
  std::stringstream ss;
  ss << f.rdbuf();
  const std::string src = ss.str();
  CHECK(src.size() > 100000);

  deeparam::EngineHost host;
  std::string err;
  CHECK(host.load(src, &err));
  if (!err.empty()) std::fprintf(stderr, "%s\n", err.c_str());

  auto t = host.eval_json("[typeof DeepEngine.plan, typeof DeepEngine.rankAugments, typeof DeepEngine.rerollAdvice]", &err);
  CHECK(t && *t == R"(["function","function","function"])");

  CHECK(host.set_global_json("picks", R"({"champions":{},"augments":{}})", &err));
  auto p = host.eval_json("Object.keys(picks)", &err);
  CHECK(p && *p == R"(["champions","augments"])");

  // undefined comes back as null; an exception as nullopt with the message.
  auto u = host.eval_json("undefined", &err);
  CHECK(u && *u == "null");
  std::string e2;
  CHECK(!host.eval_json("DeepEngine.noSuchFunction()", &e2));
  CHECK(e2.find("not a function") != std::string::npos);

  // The game state the overlay builds from Live Client Data matches the companion's (companion.rs live_game).
  {
    std::ifstream g(LIVE_GAME_JS, std::ios::binary);
    std::stringstream gs;
    gs << g.rdbuf();
    CHECK(host.load(gs.str(), &err));
    CHECK(host.set_global_json("live", R"({"activePlayer":{"riotId":"Me#NA1","currentGold":812.5,
      "championStats":{"critChance":0.25,"attackSpeed":1.1,"abilityHaste":10},
      "abilities":{"Q":{"abilityLevel":3},"W":{"abilityLevel":1},"E":{"abilityLevel":1},"R":{"abilityLevel":1}}},
      "allPlayers":[
        {"riotId":"Me#NA1","team":"ORDER","level":7,"isDead":true,"rawChampionName":"game_character_displayname_Caitlyn",
         "scores":{"kills":3,"deaths":1,"assists":4},"items":[{"slot":1,"itemID":3031},{"slot":0,"itemID":3006}]},
        {"riotId":"Mate#NA1","team":"ORDER","level":6,"rawChampionName":"game_character_displayname_Leona","items":[]},
        {"riotId":"Foe#NA1","team":"CHAOS","level":8,"rawChampionName":"game_character_displayname_Jinx",
         "items":[{"slot":0,"itemID":3031}]}]})", &err));
    auto lg = host.eval_json("liveGame(live, 300, [1001], 'kda')", &err);
    CHECK(lg && *lg ==
          R"({"t":300,"champ":"Caitlyn","level":7,"kda":[3,1,4],"dead":true,"items":[3006,3031],)"
          R"("enemies":[{"champ":"Jinx","items":[3031],"level":8}],"allies":[{"champ":"Leona","level":6}],)"
          R"("gold":812.5,"stats":[0.25,1.1,10],"skills":[3,1,1,1],"offer":[1001],"headliner":"kda","live":null})");
    if (lg) std::fprintf(stderr, "%s\n", lg->c_str());
    // the re-plan key ignores the clock, gold and score
    auto k1 = host.eval_json("liveKey(live)", &err);
    CHECK(host.eval_json("(live.activePlayer.currentGold = 2000, live.allPlayers[0].scores.kills = 9, 0)", &err));
    auto k2 = host.eval_json("liveKey(live)", &err);
    CHECK(k1 && k2 && *k1 == *k2 && k1->find("Caitlyn") != std::string::npos);
    CHECK(host.eval_json("(live.allPlayers[2].items.push({slot:1,itemID:3065}), 0)", &err));
    auto k3 = host.eval_json("liveKey(live)", &err);
    CHECK(k3 && *k3 != *k1);

    // flags for the test-case miner: a buy off the plan's path, an item the data doesn't know, each once per game
    const char* setup =
        "(globalThis.rec = {3006:['Boots',1100,[1001]],1001:['Boots',300,[]],3031:['IE',3400,[1038]],1038:['BF',1300,[]],"
        "3065:['Visage',2900,[]],3153:['BotRK',3200,[]]}, globalThis.pl = {path:[{icon:'x/3031.png'},{icon:'x/3153.png'}]},"
        "flagsReset(), liveFlags(liveGame(live,1,[],null), pl, rec, 1).length)";
    auto f0 = host.eval_json(setup, &err);
    CHECK(f0 && *f0 == "0");
    CHECK(host.eval_json("(live.allPlayers[0].items.push({slot:2,itemID:1038},{slot:3,itemID:3065},{slot:4,itemID:9999}), 0)", &err));
    auto f1 = host.eval_json("liveFlags(liveGame(live,2,[],null), pl, rec, 2).map((f) => f.kind + ':' + f.what + ':' + f.seen)", &err);
    CHECK(f1 && *f1 == R"(["prediction_miss:item_not_in_path:3065","new_situation:unseen_item:9999"])");
    if (f1) std::fprintf(stderr, "%s\n", f1->c_str());
    auto f2 = host.eval_json("liveFlags(liveGame(live,3,[],null), pl, rec, 3).length", &err);
    CHECK(f2 && *f2 == "0");
  }

  {
    // the check the overlay and app run before taking the site's live engine over the bundled one
    std::string ver, e2;
    CHECK(deeparam::engine_ok(src, &ver, &e2) && ver.size() >= 5 && ver[0] == '1');
    std::fprintf(stderr, "engine %s\n", ver.c_str());
    CHECK(!deeparam::engine_ok(src.substr(0, src.size() / 2), &ver, &e2));
    CHECK(!deeparam::engine_ok("<html>bot check</html>", &ver, &e2));
    CHECK(!deeparam::engine_ok("var DeepEngine = {};" + std::string(2000, ' '), &ver, &e2));
  }

  CHECK(host.memory_used() > 0);
  std::printf("%s (%zu KB in the engine)\n", fails ? "FAILED" : "ok", host.memory_used() / 1024);
  return fails ? 1 : 0;
}
