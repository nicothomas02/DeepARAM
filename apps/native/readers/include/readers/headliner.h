// Which Mayhem headliner this game has, found from what the game shows (no input in game, Nico 2026-11-24/28).
// A port of the Tauri app's headliner.rs (itself a port of the old app's headliner.py), same aliases and rules:
//   1. the start announcement: a line that is just the headliner's name ("Bit Rush Riven" top left),
//   2. the headliner's own HUD panel top right (K/DA "COLLECT ALL CARDS", Arcade "COLLECT COINS ..."),
//   3. Pentakill's own cards on offer (3170-3173),
//   4. Superfans' level cap of 21: anyone at level 20 or more.
#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "readers/tracker.h"

namespace readers {

/// The headliner a text line names, when the line is (almost) only that name. nullptr when none.
const char* headliner_from_line(std::string_view text);

// Game time (s) before which no announcement can be on screen: a read then is a frame left from the game before
// (Sivir 2026-12-21: "Pentakill" at 0.2 s, the game before's headliner, then La Ilusion all game). headliner.rs's too.
constexpr double ANNOUNCE_FROM = 3.0;

struct HeadlinerDetector {
  const char* name = nullptr;  // engine name ("K/DA", "Pentakill", ...)
  const char* how = nullptr;   // "announcement", "its HUD panel", "its own cards", "level 20 or more"

  void lines(const std::vector<std::string>& texts);
  void cards(const std::vector<int64_t>& ids);
  void top_level(uint64_t level);
  Headliner for_tracker() const;

 private:
  void set(const char* n, const char* h);
};

}  // namespace readers
