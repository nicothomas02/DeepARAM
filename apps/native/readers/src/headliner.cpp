#include "readers/headliner.h"

#include <algorithm>
#include <cstring>

#include "readers/ocr_match.h"

namespace readers {

namespace {

struct Hl {
  const char* key;
  const char* name;
  std::vector<std::string> aliases;
};

const std::vector<Hl>& headliners() {
  static const std::vector<Hl> h = {
      {"debonair", "Debonair", {"debonair"}},
      {"commandline", "Command Line", {"commandline"}},
      {"maestro", "Maestro", {"maestro"}},
      {"heartsteel", "HEARTSTEEL", {"heartsteel"}},
      // no plain "kda": players carry it as a name tag ("KDA nico"); K/DA is found by its panel
      {"kda", "K/DA", {}},
      {"superfans", "Superfans", {"superfans"}},
      {"pentakill", "Pentakill", {"pentakill"}},
      {"truedamage", "True Damage", {"truedamage"}},
      {"spacegroove", "Space Groove", {"spacegroove", "disco"}},
      {"beeband", "The Bee Band", {"thebeeband", "beeband"}},
      {"cafecuties", "Cafe Cuties", {"cafecuties"}},
      {"arcade", "Arcade", {"arcade", "bitrush"}},
      {"lailusion", "La Ilusion", {"lailusion"}},
  };
  return h;
}

const int64_t PENTAKILL_CARDS[4] = {3170, 3171, 3172, 3173};

// Same as headliner.rs's distance: 9 when the lengths differ by more than 2 (chars here are ASCII after norm for
// every alias, and the Rust counts chars; norm output compared to ASCII aliases).
size_t hl_distance(const std::string& a, const std::string& b) {
  size_t la = a.size(), lb = b.size();
  if ((la > lb ? la - lb : lb - la) > 2) return 9;
  std::vector<size_t> prev(lb + 1);
  for (size_t j = 0; j <= lb; ++j) prev[j] = j;
  for (size_t i = 0; i < la; ++i) {
    std::vector<size_t> cur{i + 1};
    for (size_t j = 0; j < lb; ++j)
      cur.push_back(std::min({prev[j + 1] + 1, cur[j] + 1, prev[j] + (a[i] != b[j] ? 1u : 0u)}));
    prev = cur;
  }
  return prev[lb];
}

bool starts_with(const std::string& s, const std::string& p) { return s.compare(0, p.size(), p) == 0; }

}  // namespace

const char* headliner_from_line(std::string_view text) {
  std::string n = norm(text);
  if (starts_with(n, "collectallcards") || hl_distance(n, "collectallcards") <= 2) return "K/DA";
  if (starts_with(n, "collectcoins")) return "Arcade";
  for (const Hl& h : headliners())
    for (const auto& a : h.aliases)
      if (a.size() >= 7 && starts_with(n, a) && n.size() <= a.size() + 14) return h.name;
  if (n.size() < 3 || n.size() > 16) return nullptr;
  for (const Hl& h : headliners())
    for (const auto& a : h.aliases)
      if (n == a || (a.size() >= 7 && hl_distance(n, a) <= (a.size() >= 10 ? 2u : 1u))) return h.name;
  return nullptr;
}

void HeadlinerDetector::set(const char* n, const char* h) {
  if (!name) {
    name = n;
    how = h;
  }
}

void HeadlinerDetector::lines(const std::vector<std::string>& texts) {
  for (const auto& t : texts)
    if (const char* h = headliner_from_line(t)) set(h, starts_with(norm(t), "collect") ? "its HUD panel" : "announcement");
}

void HeadlinerDetector::cards(const std::vector<int64_t>& ids) {
  for (int64_t a : ids)
    if (std::find(std::begin(PENTAKILL_CARDS), std::end(PENTAKILL_CARDS), a) != std::end(PENTAKILL_CARDS)) {
      set("Pentakill", "its own cards");
      return;
    }
}

void HeadlinerDetector::top_level(uint64_t level) {
  if (level >= 20) set("Superfans", "level 20 or more");
}

Headliner HeadlinerDetector::for_tracker() const {
  if (!name) return Headliner::None;
  if (!std::strcmp(name, "Pentakill")) return Headliner::Pentakill;
  if (!std::strcmp(name, "Superfans")) return Headliner::Superfans;
  if (!std::strcmp(name, "K/DA")) return Headliner::Kda;
  return Headliner::None;
}

}  // namespace readers
