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
      // its title names the member's skin line ("PROJECT: Master Yi", "Psy-Ops Sona")
      {"commandline", "Command Line", {"commandline", "project", "psyops"}},
      {"maestro", "Maestro", {"maestro"}},
      {"heartsteel", "HEARTSTEEL", {"heartsteel"}},
      // no plain "kda": players carry it as a name tag ("KDA nico"); the OCR reads the banner's "K/DA" as "KIDA"
      {"kda",
       "K/DA",
       {"kida", "kidaahri", "kidaakali", "kidaevelynn", "kidakaisa", "kidaseraphine", "kdaahri", "kdaakali", "kdaevelynn",
        "kdakaisa", "kdaseraphine"}},
      // Superfans' title names a fan, not the band ("Esports Fan Trundle", "Cosplayer Neeko")
      {"superfans", "Superfans", {"superfans", "esportsfan", "cosplayer"}},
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

// A Latin letter with an accent (UTF-8, U+00C0-U+00FF) as its plain letter, before norm: the game writes "La Ilusión"
// and the OCR reads "Ilusión" or "Ilusiön" (Sivir 2026-12-21), as headliner.rs's fold.
std::string fold(std::string_view s) {
  static const char* map =  // U+00C0..U+00FF
      "AAAAAAACEEEEIIII" "DNOOOOO*OUUUUYTs" "aaaaaaaceeeeiiii" "dnooooo/ouuuuyty";
  std::string out;
  for (size_t i = 0; i < s.size(); ++i) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    if ((c == 0xC3) && i + 1 < s.size()) {
      unsigned char d = static_cast<unsigned char>(s[i + 1]);
      if (d >= 0x80 && d <= 0xBF) {
        out += map[d - 0x80 + 0x00];
        ++i;
        continue;
      }
    }
    out += static_cast<char>(c);
  }
  return out;
}

}  // namespace

// n starts with a, or (9 letters or more) with a and one letter misread (Cassiopeia 2026-12-14: "La Ilusi6n")
static bool starts_like(const std::string& n, const std::string& a) {
  return starts_with(n, a) || (a.size() >= 9 && n.size() >= a.size() && hl_distance(n.substr(0, a.size()), a) <= 1);
}

const char* headliner_from_line(std::string_view text) {
  std::string n = norm(fold(text));
  if (starts_with(n, "collectallcards") || hl_distance(n, "collectallcards") <= 2) return "K/DA";
  if (starts_with(n, "collectcoins")) return "Arcade";
  for (const Hl& h : headliners())
    for (const auto& a : h.aliases)
      if (a.size() >= 6 && starts_like(n, a) && n.size() <= a.size() + 14) return h.name;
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

// HEARTSTEEL games in the archive have at most one player at 20-21 and at most 4 at 19+; Superfans games have 2+ at
// 20+ and 8-10 at 19+.
void HeadlinerDetector::levels(const std::vector<uint64_t>& levels) {
  int at20 = 0, at19 = 0;
  for (uint64_t l : levels) {
    at20 += l >= 20;
    at19 += l >= 19;
  }
  if (at20 >= 2 || at19 >= 5) set("Superfans", "levels past 19");
}

Headliner HeadlinerDetector::for_tracker() const {
  if (!name) return Headliner::None;
  if (!std::strcmp(name, "Pentakill")) return Headliner::Pentakill;
  if (!std::strcmp(name, "Superfans")) return Headliner::Superfans;
  if (!std::strcmp(name, "K/DA")) return Headliner::Kda;
  return Headliner::None;
}

}  // namespace readers
