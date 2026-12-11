#include "sim_review.h"

#include <algorithm>
#include <cmath>
#include <fstream>
#include <sstream>
#include <vector>

#include <nlohmann/json.hpp>

#include "mayhem_capi.h"

namespace deeparam {
namespace {

using json = nlohmann::json;

std::string lower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  return s;
}

struct Run {
  bool ok = false;
  json out;
  std::string err;
};

Run run_sim(const std::vector<std::string>& args) {
  std::vector<const char*> argv;
  for (const auto& a : args) argv.push_back(a.c_str());
  MayhemOutput o{};
  Run r;
  const int code = mayhem_run(static_cast<int>(argv.size()), argv.data(), &o);
  if (code == 0 && o.out) {
    r.out = json::parse(o.out, nullptr, false);
    r.ok = r.out.is_object();
    if (!r.ok) r.err = "simulator: unreadable answer";
  } else {
    r.err = std::string("simulator: ") + (o.err && *o.err ? o.err : "failed");
  }
  mayhem_free_output(&o);
  return r;
}

}  // namespace

const std::vector<SimReview::DataFile>& SimReview::data_files() {
  static const std::vector<DataFile> files = {
      {"mayhem_rules", true},  {"champions", true},     {"items", true},  {"augments", true},
      {"augment_pools", true}, {"cn_enemy_pool", true}, {"combos", true}, {"headliners", true},
      {"onhit_effects", false}, {"targetability", false}, {"minions", false}, {"minion_cs", false}};
  return files;
}

bool SimReview::load(const std::string& dir, std::string* err) {
  std::map<std::string, std::string> files;
  for (const auto& [n, required] : data_files()) {
    std::ifstream f(dir + "/" + n + ".json", std::ios::binary);
    if (!f) {
      if (!required) continue;
      if (err) *err = std::string("simulator data missing: ") + n;
      return false;
    }
    std::stringstream ss;
    ss << f.rdbuf();
    files[n] = ss.str();
  }
  return load_texts(files, err);
}

std::vector<SimReview::DataFile> SimReview::live_files(const std::string& manifest) {
  // {"files":["mayhem_rules.json", ...]} from the site, kept equal to the simulator build's list; used only when it
  // names every required file, and then every file it names is required (live and bundled copies never mix)
  static std::vector<std::string> names;  // DataFile holds const char*: keep the strings alive
  const json j = json::parse(manifest, nullptr, false);
  std::vector<std::string> got;
  if (j.is_object() && j.contains("files") && j["files"].is_array())
    for (const auto& f : j["files"]) {
      if (!f.is_string()) continue;
      std::string n = f.get<std::string>();
      if (n.size() > 5 && n.compare(n.size() - 5, 5, ".json") == 0) n.resize(n.size() - 5);
      if (n.empty() || n.find_first_of("/\\.") != std::string::npos) continue;
      got.push_back(n);
    }
  for (const auto& f : data_files())
    if (f.required && std::find(got.begin(), got.end(), f.name) == got.end()) return data_files();
  names = got;
  std::vector<DataFile> out;
  for (const auto& n : names) out.push_back({n.c_str(), true});
  return out;
}

bool SimReview::load_texts(const std::map<std::string, std::string>& files, std::string* err) {
  // all readable first, so a bad file leaves what was loaded before untouched
  std::map<std::string, json> parsed;
  for (const auto& [name, text] : files) {
    parsed[name] = json::parse(text, nullptr, false);
    if (parsed[name].is_discarded()) {
      if (err) *err = "simulator data unreadable: " + name;
      return false;
    }
  }
  items_.clear();
  augs_.clear();
  champs_.clear();
  mayhem_clear_files();
  for (const auto& [name, text] : files) {
    const json& j = parsed[name];
    if (name == "items" && j.contains("items"))
      for (const auto& [key, v] : j["items"].items())
        if (v.is_object() && v.contains("id") && v["id"].is_number_integer()) items_[v["id"].get<int>()] = key;
    if (name == "augments" && j.contains("augments"))
      for (const auto& [key, v] : j["augments"].items())
        if (v.is_object() && v.contains("id") && v["id"].is_number_integer()) augs_[v["id"].get<int>()] = key;
    if (name == "champions" && j.contains("champions"))
      for (const auto& c : j["champions"])
        if (c.is_object() && c.contains("id") && c["id"].is_string())
          champs_[lower(c["id"].get<std::string>())] = c["id"].get<std::string>();
    mayhem_add_file(("data/" + name + ".json").c_str(), text.data(), text.size());
  }
  return true;
}

std::string SimReview::compare(const std::string& request) const {
  const json q = json::parse(request, nullptr, false);
  auto fail = [](const std::string& e) { return json{{"ok", false}, {"err", e}}.dump(); };
  if (!q.is_object()) return fail("bad request");
  if (!ready()) return fail("simulator data not loaded");
  std::set<int> dropped;
  auto champ = [&](const json& v) -> std::string {
    if (!v.is_string()) return "";
    auto it = champs_.find(lower(v.get<std::string>()));
    return it == champs_.end() ? "" : it->second;
  };
  auto keys = [&](const json& ids, const std::map<int, std::string>& map) {
    std::string out;
    if (!ids.is_array()) return out;
    for (const auto& v : ids) {
      if (!v.is_number_integer()) continue;
      const int id = v.get<int>() % 10000;
      auto it = map.find(id);
      if (it == map.end()) {
        dropped.insert(id);
        continue;
      }
      out += (out.empty() ? "" : ",") + it->second;
    }
    return out;
  };
  // "Ahri:items=ludens+rabadons"; "Ahri:items=" for one who has bought nothing the simulator models (an empty
  // build stays empty instead of the simulator's popular one)
  auto member = [&](const json& m, double* level_sum, int* n) -> std::string {
    const std::string c = champ(m.value("champ", json()));
    if (c.empty()) return "";
    std::string it = keys(m.value("items", json::array()), items_);
    std::replace(it.begin(), it.end(), ',', '+');
    if (level_sum && m.contains("level") && m["level"].is_number()) *level_sum += m["level"].get<double>(), ++*n;
    return c + ":items=" + it;
  };
  const std::string me = champ(q.value("champ", json()));
  if (me.empty()) return fail("champion not in the simulator");
  std::string team, allies;
  double lv_sum = 0;
  int lv_n = 0;
  for (const auto& e : q.value("enemies", json::array()))
    if (auto s = member(e, &lv_sum, &lv_n); !s.empty()) team += (team.empty() ? "" : ",") + s;
  for (const auto& a : q.value("allies", json::array()))
    if (auto s = member(a, nullptr, nullptr); !s.empty()) allies += (allies.empty() ? "" : ",") + s;
  if (team.empty()) return fail("no enemies");
  const int level = std::clamp(q.value("level", 1), 1, 18);
  const int enemy_level = lv_n ? std::clamp(static_cast<int>(std::lround(lv_sum / lv_n)), 1, 18) : level;
  const std::string augs = keys(q.value("augs", json::array()), augs_);
  const int trials = std::clamp(q.value("trials", 1000), 50, 5000);
  const int seed = q.value("seed", 7);
  const int threads = std::clamp(q.value("threads", 2), 1, 16);
  // Items the simulator doesn't model leave both sides alike: drop them from both.
  auto build = [&](const char* side) { return keys(q.value(side, json::array()), items_); };
  const std::string a = build("a"), b = build("b");
  if (a == b) return fail("same build in the simulator");
  if (a.empty() || b.empty()) return fail("no modeled items on one side");

  auto one = [&](const std::string& items) {
    std::vector<std::string> args = {"--champ", me, "--team", team, "--allies", allies,
                                     "--set", "level=" + std::to_string(level) + ",enemy_level=" + std::to_string(enemy_level),
                                     "--trials", std::to_string(trials), "--seed", std::to_string(seed),
                                     "--threads", std::to_string(threads), "--json"};
    args.insert(args.begin() + 2, {"--items", items});
    if (!augs.empty()) args.insert(args.begin() + 2, {"--augs", augs});
    return run_sim(args);
  };
  const Run ra = one(a), rb = one(b);
  if (!ra.ok) return fail(ra.err);
  if (!rb.ok) return fail(rb.err);
  auto side = [](const json& o) {
    json s{{"win", o.value("win_rate", 0.0)}};
    if (o.contains("members") && o["members"].is_array() && !o["members"].empty()) {
      const auto& m = o["members"][0];
      if (m.contains("summary")) s["dps"] = m["summary"].value("mean_dps", 0.0);
      s["share"] = m.value("share", 0.0);
    }
    return s;
  };
  const json sa = side(ra.out), sb = side(rb.out);
  const double wa = sa["win"].get<double>(), wb = sb["win"].get<double>();
  // Unpaired standard error of the difference (conservative: the shared seed makes the real one smaller).
  const double se = std::sqrt((wa * (1 - wa) + wb * (1 - wb)) / trials);
  json out{{"ok", true}, {"a", sa}, {"b", sb}, {"diff", wa - wb}, {"se", se}, {"z", se > 0 ? (wa - wb) / se : 0.0},
           {"trials", trials}, {"level", level}, {"enemy_level", enemy_level}};
  out["dropped"] = json::array();
  for (int d : dropped) out["dropped"].push_back(d);
  return out.dump();
}

}  // namespace deeparam
