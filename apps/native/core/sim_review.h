// The post-game review's simulator comparison (Nico 2026-11-30): at a buy where you bought B and the app called A,
// the same team fight with A vs with B, run in the simulator (simulator/src, mayhem_capi.h). The score is the fight
// win rate, which works for every class (an enchanter's shields, a tank's resistances and a marksman's crit all
// count), with both builds on the same seed and trials so they see the same fights.
#pragma once

#include <map>
#include <set>
#include <string>
#include <vector>

namespace deeparam {

class SimReview {
 public:
  // The simulator's data files (data/<name>.json, note-stripped), from `dir`: read into the simulator's in-memory
  // files, and the id -> key maps for items and augments. False with `err` set when a file is missing or bad.
  bool load(const std::string& dir, std::string* err);
  // The same, from already-read JSON texts by name (e.g. fetched from the site), for files present in `files`.
  bool load_texts(const std::map<std::string, std::string>& files, std::string* err);

  // One comparison. Request (JSON):
  //   {"champ":"Jinx","level":11,"augs":[1022],"a":[3006,3031],"b":[3006,3046],
  //    "allies":[{"champ":"Leona","items":[...],"level":10}], "enemies":[{"champ":"Ahri","items":[...],"level":11}],
  //    "trials":1000,"seed":7,"threads":4}
  // Answer: {"ok":true,"a":{"win":..,"dps":..},"b":{..},"diff":a-b win,"se":..,"z":..,"dropped":[ids]} or
  // {"ok":false,"err":".."}. Items and augments the simulator doesn't model are dropped from both sides and listed.
  std::string compare(const std::string& request) const;

  bool ready() const { return !items_.empty(); }

  // The simulator's data files by name, in load order; `required` false for files newer simulator builds read when
  // present (the list mirrors MAYHEM_EMBED in simulator/CMakeLists.txt, the site's WebAssembly build).
  struct DataFile {
    const char* name;
    bool required;
  };
  static const std::vector<DataFile>& data_files();
  // The files to fetch from the site given its replay-data/live/files.json text: every file it names, all required,
  // when it names every required one; else data_files(). Not thread-safe (one loader at a time).
  static std::vector<DataFile> live_files(const std::string& manifest);

 private:
  std::map<int, std::string> items_, augs_;
  std::map<std::string, std::string> champs_;  // lowercase id -> id
};

}  // namespace deeparam
