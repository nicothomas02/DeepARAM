// The engine host loads the site's engine.js and answers like the browser does (parity with node: parity.mjs).
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "deeparam/engine.h"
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
      "championStats":{"critChance":0.25,"attackSpeed":1.1,"abilityHaste":10,"physicalLethality":18,"magicPenetrationFlat":0},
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
          R"("enemies":[{"champ":"Jinx","items":[3031],"level":8}],"allies":[{"champ":"Leona","items":[],"level":6}],)"
          R"("gold":812.5,"stats":[0.25,1.1,10,18,0],"skills":[3,1,1,1],"offer":[1001],"headliner":"kda","live":null})");
    if (lg) std::fprintf(stderr, "%s\n", lg->c_str());
    // a replay or spectating: activePlayer matches no allPlayers row, so no game for the overlay (game.jsonl
    // "played":false)
    {
      std::string e2;
      CHECK(host.set_global_json("spect", R"({"activePlayer":{"riotId":"Viewer#NA1"},"allPlayers":[)"
                                          R"({"riotId":"Foe#NA1","team":"CHAOS","level":8,)"
                                          R"("rawChampionName":"game_character_displayname_Jinx","items":[]}]})", &e2));
      auto none = host.eval_json("!!liveGame(spect, 0, [], null)", &e2);
      CHECK(none && *none == "false");
      auto me = host.eval_json("!!liveGame(live, 0, [], null)", &e2);
      CHECK(me && *me == "true");
    }
    // Viego: Live Client Data names a possessing Viego after his victim; the champion stays the most seen one and
    // skill levels never drop or follow the borrowed abilities (unusual kits audit 2026-12-05)
    {
      std::string e3;
      auto vg = host.eval_json(
          "(() => { const mk = (t, me, sk) => ({gameData:{gameTime:t},activePlayer:{riotId:'V#1',abilities:"
          "{Q:{abilityLevel:sk[0]},W:{abilityLevel:sk[1]},E:{abilityLevel:sk[2]},R:{abilityLevel:sk[3]}}},"
          "allPlayers:[{riotId:'V#1',team:'ORDER',level:9,rawChampionName:'game_character_displayname_'+me,items:[]}]});"
          " for (let t = 1; t <= 60; t++) liveGame(mk(t, 'Viego', [3,1,1,1]), t, [], null);"
          " const a = liveGame(mk(61, 'Malphite', [0,0,0,0]), 61, [], null);"
          " const b = liveGame(mk(62, 'Viego', [3,2,1,0]), 62, [], null);"
          " const c = liveGame(mk(1, 'Ornn', [1,0,0,0]), 1, [], null);"
          " return [a.champ, a.skills, b.champ, b.skills, c.champ, c.skills]; })()",
          &e3);
      CHECK(vg && *vg == R"(["Viego",[3,1,1,1],"Viego",[3,2,1,1],"Ornn",[1,0,0,0]])");
      if (vg) std::fprintf(stderr, "%s\n", vg->c_str());
    }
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
    // a component or starter off the path is its own kind (2026-12-07: 17 of 29 misses were parts), and every flag
    // carries the augments taken so far
    CHECK(host.eval_json("(live.allPlayers[0].items.push({slot:0,itemID:1001}), 0)", &err));
    auto fc = host.eval_json("liveFlags(liveGame(live,3.5,[],null), pl, rec, 3.5, [1022, 3131]).map((f) => f.what + ':' + f.seen + ':' + f.augments.join('/'))", &err);
    CHECK(fc && *fc == R"(["component_not_in_path:1001:1022/3131"])");
    if (fc) std::fprintf(stderr, "%s\n", fc->c_str());
    // a quest reward (Wooglet's Witchcap 228002, granted by its augment) is never a miss, augments read or not
    CHECK(host.eval_json("(live.allPlayers[0].items.push({slot:5,itemID:228002}), 0)", &err));
    auto fq = host.eval_json("liveFlags(liveGame(live,3.7,[],null), pl, rec, 3.7, []).length", &err);
    CHECK(fq && *fq == "0");
    CHECK(host.eval_json("(live.allPlayers[0].items.pop(), 0)", &err));
    // an item the data knows only in a Mayhem form (Diadem of Songs 322530, Muramana 223042) is that item in any form the
    // game reports it in, never an unseen "2530" or "3042"
    CHECK(host.eval_json("(rec[322530] = ['Diadem of Songs', 2500, []], live.allPlayers[0].items.push({slot:5,itemID:322530}), 0)", &err));
    auto fd = host.eval_json("liveFlags(liveGame(live,3.8,[],null), pl, rec, 3.8, []).map((f) => f.what + ':' + f.seen)", &err);
    CHECK(fd && *fd == R"(["item_not_in_path:2530"])");
    if (fd) std::fprintf(stderr, "%s\n", fd->c_str());
    CHECK(host.eval_json("(live.allPlayers[0].items.pop(), delete rec[322530], 0)", &err));
    CHECK(host.eval_json("(rec[223042] = ['Muramana', 2900, []], live.allPlayers[0].items.push({slot:5,itemID:3042}), 0)", &err));
    auto fm = host.eval_json("liveFlags(liveGame(live,3.9,[],null), pl, rec, 3.9, []).map((f) => f.kind + ':' + f.seen)", &err);
    CHECK(fm && *fm == R"(["prediction_miss:3042"])");
    if (fm) std::fprintf(stderr, "%s\n", fm->c_str());
    CHECK(host.eval_json("(live.allPlayers[0].items.pop(), delete rec[223042], 0)", &err));
    // the trinket slot (Mayhem's Poro-Snax, 220013) is never flagged, mine or an enemy's; a Mayhem copy of a known item
    // (223031) is that item; an id whose base isn't an item is flagged whole, not as its last four digits
    CHECK(host.eval_json("(live.allPlayers[0].items.push({slot:6,itemID:220013},{slot:5,itemID:223031},{slot:1,itemID:229999}),"
                         " live.allPlayers[2].items.push({slot:6,itemID:220013}), 0)", &err));
    auto f3 = host.eval_json("liveFlags(liveGame(live,4,[],null), pl, rec, 4).map((f) => f.kind + ':' + f.what + ':' + f.seen)", &err);
    CHECK(f3 && *f3 == R"(["new_situation:unseen_item:229999"])");
    if (f3) std::fprintf(stderr, "%s\n", f3->c_str());
  }

  {
    // The C++ engine route (EngineHost::attach_native): the four engine calls go native, everything else stays JS.
    deeparam::Engine native;
    deeparam::EngineHost nh;
    CHECK(nh.load(src, &err));
    nh.attach_native(&native);
    auto routed = nh.eval_json("Object.keys(DeepEngine.__js).join()", &err);
    CHECK(routed && *routed == R"("plan,rankAugments,rerollAdvice,enemyMagic")");
    CHECK(!nh.native_on());
    CHECK(nh.set_global_json("damage_types", R"({"champions":{"Ahri":0.9,"Garen":0.1},"items":{"3089":["ap"],"3031":["ad"]}})", &err));
    const char* call = "[DeepEngine.enemyMagic(damage_types, [{champ:'Ahri',items:[3089]},{champ:'Garen',items:[3031]}]),"
                       " globalThis.__deeparam_native_calls]";
    auto js = nh.eval_json(call, &err);  // off: engine.js answers, no native call
    CHECK(nh.set_native(true) && nh.native_on());
    auto nat = nh.eval_json(call, &err);
    CHECK(js && nat && js->substr(0, js->rfind(',')) == nat->substr(0, nat->rfind(',')));
    CHECK(js && js->find(",0]") != std::string::npos && js->find("null") == std::string::npos);
    CHECK(nat && nat->find(",1]") != std::string::npos);
    if (js && nat) std::fprintf(stderr, "route: js %s native %s\n", js->c_str(), nat->c_str());
    // the same call through both engines, compared byte for byte (not counted as a routed call)
    std::string detail;
    auto same = nh.native_same("enemyMagic", "[damage_types, [{champ:'Ahri',items:[]}]]", &detail, &err);
    CHECK(same && *same);
    CHECK(detail.find("\"bytes\"") != std::string::npos);
    // an undefined argument in the middle goes as {"$undefined": true}; the C++ engine answers
    auto u = nh.eval_json("DeepEngine.enemyMagic(damage_types, undefined === 1 ? [] : [{champ:'Ahri',items:[]}], undefined, 1)", &err);
    CHECK(u && *u != "null");
    auto n0 = nh.eval_json("globalThis.__deeparam_native_calls", &err);
    CHECK(n0 && *n0 == "2");
    // glue loaded later keeps the route; a new engine.js is routed again
    std::ifstream g(LIVE_GAME_JS, std::ios::binary);
    std::stringstream gs;
    gs << g.rdbuf();
    CHECK(nh.load(gs.str(), &err));
    CHECK(nh.load(src, &err));
    auto again = nh.eval_json("[typeof DeepEngine.__js.plan, typeof liveGame, DeepEngine.ENGINE_VERSION]", &err);
    CHECK(again && again->find(R"(["function","function","1.)") == 0);
    auto nat2 = nh.eval_json(call, &err);
    CHECK(nat2 && nat2->find(",3]") != std::string::npos);
    // off again: engine.js
    CHECK(nh.set_native(false) && !nh.native_on());
    auto js2 = nh.eval_json(call, &err);
    CHECK(js2 && js2->find(",3]") != std::string::npos && *js2 == *nat2);
    CHECK(nh.take_native_error().empty());

    // While native runs, the JavaScript copies of the feeds (all but damage_types) are dropped and come back from the
    // native engine's copy: on set_native(false), or for a call that has to run in JavaScript (__deeparam_full).
    const char* kinds = R"({"champions":{"Ahri":0.9,"Garen":0.1},"items":{"3089":["ap"],"3031":["ad"]}})";
    CHECK(nh.set_global_json("why_best", kinds, &err));
    CHECK(nh.set_global_json("overlay", R"({"champions":[{"id":"Ahri","x":1},{"id":"Garen","y":[1,2]}],"patch":"16.23"})", &err));
    const char* wcall = "DeepEngine.enemyMagic(why_best, [{champ:'Ahri',items:[3089]},{champ:'Garen',items:[3031]}])";
    auto wjs = nh.eval_json(wcall, &err);
    CHECK(!nh.feeds_dropped());
    CHECK(nh.set_native(true) && nh.feeds_dropped());
    auto stub = nh.eval_json("[why_best, overlay, damage_types.items[3089]]", &err);
    CHECK(stub && *stub == R"([{},{"champions":[{"id":"Ahri"},{"id":"Garen"}]},["ap"]])");
    auto wnat = nh.eval_json(wcall, &err);  // the stand-in goes by reference: same answer
    CHECK(wjs && wnat && *wjs == *wnat);
    std::string e3;
    CHECK(!nh.native_same("enemyMagic", "[why_best, []]", &detail, &e3) && e3.find("dropped") != std::string::npos);
    auto full = nh.eval_json("(() => { const a = __deeparam_full([why_best, { champ: overlay.champions[1], n: 1 }, 7]);"
                             " return [a, Object.keys(__deeparam_stubbed)]; })()", &err);
    // (JSON.parse lists integer keys first, ascending: the native copy prints them the same way)
    CHECK(full && *full == R"([[{"champions":{"Ahri":0.9,"Garen":0.1},"items":{"3031":["ad"],"3089":["ap"]}},)"
                           R"({"champ":{"id":"Garen","y":[1,2]},"n":1},7],[]])");
    CHECK(!nh.feeds_dropped());
    // on again, then off: back from the native copy, the same data
    CHECK(nh.set_native(true) && nh.feeds_dropped());
    CHECK(nh.set_native(false) && !nh.feeds_dropped());
    auto back = nh.eval_json("[why_best, overlay]", &err);
    CHECK(back && *back == std::string("[") + R"({"champions":{"Ahri":0.9,"Garen":0.1},"items":{"3031":["ad"],"3089":["ap"]}})" +
                               R"(,{"champions":[{"id":"Ahri","x":1},{"id":"Garen","y":[1,2]}],"patch":"16.23"}])");
    CHECK(nh.take_native_error().empty());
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

  {
    // the in-game skill cue: only with a point unspent, and only when the usual order changed
    std::string e3;
    auto c = [&](const char* expr) { auto r = host.eval_json(expr, &e3); return r ? *r : std::string("ERR ") + e3; };
    CHECK(c("skillCue({tips:[{kind:'skill',text:'E'}], rules:['styleSkills']}, {level:6, skills:[2,1,1,1]}, [])") == "\"E\"");
    CHECK(c("skillCue({tips:[{kind:'skill',text:'E'}], rules:[]}, {level:6, skills:[2,1,1,1]}, [])") == "null");
    CHECK(c("skillCue({tips:[{kind:'skill',text:'E'}], rules:['augmentSkills']}, {level:5, skills:[2,1,1,1]}, [])") == "null");
    CHECK(c("skillCue({tips:[{kind:'skill',text:'Q'}], rules:[], skillSplit:{first:'Q',points:3}}, {level:3, skills:[1,1,0,0]}, [])") == "\"Q\"");
    CHECK(c("skillCue({tips:[{kind:'skill',text:'W'}], rules:[], skillSplit:{first:'Q',points:3}}, {level:6, skills:[3,1,1,0]}, [])") == "null");
    CHECK(c("skillCue({tips:[{kind:'skill',text:'W'}], rules:[]}, {level:6, skills:[3,1,1,0]}, [1004])") == "\"W\"");
    CHECK(c("skillCue({tips:[], rules:['styleSkills']}, {level:6, skills:[1,1,1,0]}, [])") == "null");
  }

  {
    // the pivot explainer: the engine's switch and its reason, one short line, null when the usual build holds
    std::string e4;
    auto c = [&](const char* expr) { auto r = host.eval_json(expr, &e4); return r ? *r : std::string("ERR ") + e4; };
    CHECK(c("pivotLine({switched:{style:'AP', because:'escAPADe'}})") == "\"AP build: escAPADe\"");
    CHECK(c("pivotLine({switched:{style:'Haste (haste for the loop)', because:'Archmage'}})") == "\"Haste (haste for the loop): Archmage\"");
    CHECK(c("pivotLine({switched:{style:'On-hit', because:''}})") == "\"On-hit build\"");
    CHECK(c("pivotLine({switched:null})") == "null");
    CHECK(c("pivotLine(null)") == "null");
  }

  {
    // the crit sell cue: past 100% crit with every slot full, the owned crit item to sell first, by name
    std::string e6;
    auto c = [&](const char* expr) { auto r = host.eval_json(expr, &e6); return r ? *r : std::string("ERR ") + e6; };
    const std::string champ = "{critSell:[6676,3031,3036], items:[{id:6676,name:'The Collector'},{id:3031,name:'Infinity Edge'}], full:[{id:3036,name:'LDR'}]}";
    const auto cue = [&](const std::string& g) { return c(("critSellCue(" + champ + ", " + g + ")").c_str()); };
    CHECK(cue("{stats:[1.25], items:[226676,223031,223036,223008,223072,223046,2052]}") == "\"The Collector\"");
    CHECK(cue("{stats:[1.25], items:[223031,223036,223008,223072,223046,223085,2052]}") == "\"Infinity Edge\"");
    CHECK(cue("{stats:[0.9], items:[226676,223031,223036,223008,223072,223046]}") == "null");   // under 100%
    CHECK(cue("{stats:[1.25], items:[226676,223031,223036,223008,223072,2052]}") == "null");   // a slot free
    CHECK(cue("{stats:[1.25], items:[226676,223008,223072,223046,223085,223087]}") == "null");  // one ranked crit item
    CHECK(c("critSellCue({}, {stats:[1.5], items:[1,2,3,4,5,6]})") == "null");
    // vs a high-health team Lord Dominik's is kept to the end: the next one sells first
    const std::string full6 = "{stats:[1.25], items:[223036,226676,223031,223008,223072,223046]}";
    CHECK(c(("critSellCue({critSell:[3036,6676,3031], items:[{id:6676,name:'The Collector'}], full:[{id:3036,name:'LDR'}]}, " + full6 + ", [])").c_str()) == "\"LDR\"");
    CHECK(c(("critSellCue({critSell:[3036,6676,3031], items:[{id:6676,name:'The Collector'}], full:[{id:3036,name:'LDR'}]}, " + full6 + ", [3036, 6653])").c_str()) == "\"The Collector\"");
    CHECK(c("critKeepLast(null)") == "[]");
  }

  {
    // the stat sheet: the game's own championStats with level, items and augments, and a signature of those three
    std::string e5;
    auto sh = host.eval_json("(() => { const s = statSheet(live, [1001]); return [s.level, s.augments, typeof s.stats, s.sig]; })()", &e5);
    CHECK(sh && sh->find("[1001]") != std::string::npos && sh->find("\"object\"") != std::string::npos);
    if (sh) std::fprintf(stderr, "%s\n", sh->c_str());
    auto none = host.eval_json("statSheet({}, [])", &e5);
    CHECK(none && *none == "null");
  }

  CHECK(host.memory_used() > 0);
  std::printf("%s (%zu KB in the engine)\n", fails ? "FAILED" : "ok", host.memory_used() / 1024);
  return fails ? 1 : 0;
}
