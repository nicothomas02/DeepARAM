// augscan.rs's tests, on the C++ port.
#include "check.h"
#include "readers/ocr_match.h"

using namespace readers;
using Cards = std::vector<std::pair<int64_t, double>>;

static Names names() {
  return names_from_json(R"({"augments": {
    "1011": ["Can't Touch This", "prismatic"], "1018": ["Courage of the Colossus", "prismatic"],
    "1022": ["Deft", "silver"], "1007": ["Blunt Force", "silver"], "1100": ["Ethereal Weapon", "gold"],
    "1101": ["Mystic Punch", "gold"]}})");
}
static Line line(const char* t, double x, double y) { return Line{t, x, y, 180.0, 24.0}; }

int main() {
  auto n = names();
  CHECK_EQ(n.size(), 6u);
  // a list from another window is dropped
  {
    std::vector<Line> lines = {line("Can't Touch This", 100, 200), line("Ethereal Weapon", 500, 205),
                               line("Mystic Punch", 900, 198), line("Deft", 1300, 400), line("Blunt Force", 1300, 440)};
    CHECK((match_offer(lines, n) == std::vector<int64_t>{1011, 1100, 1101}));
    std::vector<Line> list = {line("Deft", 1300, 400), line("Blunt Force", 1300, 440), line("Mystic Punch", 1300, 480)};
    CHECK(match_offer(list, n).size() <= 1);
  }
  // four cards must be evenly spaced
  {
    Cards even = {{1, 100}, {2, 400}, {3, 700}, {4, 1000}};
    CHECK(check_four(even) == even);
    CHECK((check_four({{9, 0}, {1, 400}, {2, 700}, {3, 1000}}) == Cards{{1, 400}, {2, 700}, {3, 1000}}));
    CHECK(check_four({{1, 100}, {2, 150}, {3, 700}, {4, 1000}}).empty());
    CHECK_EQ(check_four({{1, 100}, {2, 150}, {3, 900}}).size(), 3u);
  }
  // three cards left to right, one letter misread, curly apostrophe
  {
    std::vector<Line> lines = {line("Mystic Punch", 900, 200), line("Your abilities heal you", 880, 300),
                               line("Can\xE2\x80\x99t Touch This", 100, 200), line("Ethereal Weapom", 500, 200)};
    CHECK((match_offer(lines, n) == std::vector<int64_t>{1011, 1100, 1101}));
  }
  // a title wrapped onto two lines
  {
    std::vector<Line> lines = {line("Courage of the", 100, 200), line("Colossus", 100, 226), line("Deft", 500, 200)};
    CHECK((match_offer(lines, n) == std::vector<int64_t>{1018, 1022}));
  }
  // a wrapped title stays in the row of bottom-aligned one-line neighbours (NicoPC 12-10)
  {
    std::vector<Line> lines = {line("Courage of the", 100, 454), line("Colossus", 100, 485), line("Deft", 500, 484),
                               line("Mystic Punch", 900, 484)};
    CHECK((match_offer(lines, n) == std::vector<int64_t>{1018, 1022, 1101}));
  }
  // short names must match exactly
  CHECK(match_offer({line("Left", 100, 200)}, n).empty());
  CHECK((match_offer({line("DEFT", 100, 200)}, n) == std::vector<int64_t>{1022}));
  // descriptions do not match
  CHECK(match_offer({line("Gain 20% attack speed and on-hit damage", 100, 200), line("Blunt", 400, 200)}, n).empty());
  // each card's centre
  CHECK((match_offer_at({line("Deft", 500, 200), line("Mystic Punch", 900, 200)}, n) == Cards{{1022, 590}, {1101, 990}}));
  // card area
  CHECK((card_area(0, 0, 1920, 1080) == Rect{192, 356, 1536, 205}));
  CHECK((card_area(0, 0, 1920, 1200) == Rect{192, 396, 1536, 228}));
  CHECK((card_area(-2560, 0, 2560, 1440) == Rect{-2304, 475, 2048, 273}));
  // halving
  {
    std::vector<uint8_t> px = {0, 0, 0, 255, 40, 40, 40, 255, 80, 80, 80, 255, 120, 120, 120, 255};
    size_t w, h;
    auto out = halve(px, 2, 2, &w, &h);
    CHECK(w == 1 && h == 1);
    CHECK((out == std::vector<uint8_t>{60, 60, 60, 255}));
  }
  // blank pictures
  {
    std::vector<uint8_t> px(4000, 0);
    CHECK(is_blank(px.data(), px.size()));
    px[0] = 200;
    CHECK(!is_blank(px.data(), px.size()));
  }
  // non-English clients: localized names match, accents and case folded
  {
    Names loc = n;
    add_names_json(loc, R"({"1100": ["Arme éthérée"], "1101": ["Мистический удар"], "1022": ["손재주 좋은"]})");
    CHECK((match_offer({line("ARME ÉTHÉRÉE", 100, 200), line("МИСТИЧЕСКИЙ УДАР", 500, 200), line("손재주 좋은", 900, 200)}, loc) ==
           std::vector<int64_t>{1100, 1101, 1022}));
    CHECK_EQ(norm("Écran Ÿ"), norm("écran ÿ"));
  }
  return done("ocr_match");
}
