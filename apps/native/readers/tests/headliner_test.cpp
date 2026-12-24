// headliner.rs's tests, on the C++ port.
#include <cstring>

#include "check.h"
#include "readers/headliner.h"

using namespace readers;
static bool is(const char* got, const char* want) {
  return (!got && !want) || (got && want && std::strcmp(got, want) == 0);
}

int main() {
  CHECK(is(headliner_from_line("K/DA"), nullptr));
  CHECK(is(headliner_from_line("KD A"), nullptr));
  CHECK(is(headliner_from_line("KDA nico"), nullptr));
  CHECK(is(headliner_from_line("Bit Rush Riven"), "Arcade"));
  CHECK(is(headliner_from_line("COLLECT COINS BY GETTING TAKEDOWNS"), "Arcade"));
  CHECK(is(headliner_from_line("We're Bit Rush. Got soundtracks and extra lives for you."), nullptr));
  CHECK(is(headliner_from_line("Command Line"), "Command Line"));
  CHECK(is(headliner_from_line("HEARTSTEEL"), "HEARTSTEEL"));
  CHECK(is(headliner_from_line("HEARTSTEFL"), "HEARTSTEEL"));
  CHECK(is(headliner_from_line("Disco"), "Space Groove"));
  CHECK(is(headliner_from_line("KDA is here tonight"), nullptr));
  CHECK(is(headliner_from_line("Archmage"), nullptr));
  CHECK(is(headliner_from_line("Kda1"), nullptr));
  // OCR lines from Sivir 2026-12-21 (game 5703326538) and the game's own spelling
  CHECK(is(headliner_from_line("La Ilusi\xC3\xB6n Renata Glasc"), "La Ilusion"));
  CHECK(is(headliner_from_line("La Ilusi\xC3\xB3n Sivir"), "La Ilusion"));
  CHECK(is(headliner_from_line("La Ilusion"), "La Ilusion"));
  CHECK(is(headliner_from_line("La Ilusi6n Cassiopeia"), "La Ilusion"));
  CHECK(is(headliner_from_line("KIDA"), "K/DA"));
  CHECK(is(headliner_from_line("KIDA Akali"), "K/DA"));
  CHECK(is(headliner_from_line("KIDA Kai'Sa"), "K/DA"));
  CHECK(is(headliner_from_line("K/DA Evelynn"), "K/DA"));
  CHECK(is(headliner_from_line("KIDA n,"), nullptr));
  CHECK(is(headliner_from_line("KIDA nico"), nullptr));
  CHECK(is(headliner_from_line("Esports Fan Trundle"), "Superfans"));
  CHECK(is(headliner_from_line("Cosplayer Neeko"), "Superfans"));
  CHECK(is(headliner_from_line("PROJECT: Master Yi"), "Command Line"));
  CHECK(is(headliner_from_line("Psy-Ops Sona"), "Command Line"));
  {
    HeadlinerDetector d;
    d.lines({"45 vs 42", "COLLECT ALL CARDS", "REWARD"});
    CHECK(is(d.name, "K/DA"));
    CHECK(is(d.how, "its HUD panel"));
    CHECK(d.for_tracker() == Headliner::Kda);
    CHECK(is(headliner_from_line("COLLECT ALL CARD5"), "K/DA"));
  }
  {
    HeadlinerDetector d;
    d.cards({1001, 3171, 1002});
    CHECK(is(d.name, "Pentakill"));
    HeadlinerDetector e;
    e.levels({19, 18, 17});
    CHECK(is(e.name, nullptr));
    e.levels({21, 19, 19, 18, 18, 17, 17, 16, 16, 15});  // HEARTSTEEL: one K'Sante sticker holder
    CHECK(is(e.name, nullptr));
    e.levels({20, 20, 18});
    CHECK(is(e.name, "Superfans"));
    HeadlinerDetector f;
    f.levels({19, 19, 19, 19, 19, 18});
    CHECK(is(f.name, "Superfans"));
  }
  {
    HeadlinerDetector d;
    d.lines({"Debonair"});
    d.levels({20, 21});
    CHECK(is(d.name, "Debonair"));
  }
  return done("headliner");
}
