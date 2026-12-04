// Card titles read off the screen -> augment ids. A port of the Tauri app's augscan.rs matching (the parts with no
// screen code): name normalising, misread-tolerant matching, wrapped titles, one-row filter, Maestro's four cards,
// and the read areas. Same constants, same tests (tests/ocr_match_test.cpp mirrors augscan.rs's).
#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace readers {

/// One line of text the recognizer found, with its box (in screen pixels).
struct Line {
  std::string text;  // UTF-8
  double x = 0, y = 0, w = 0, h = 0;
};

using Names = std::vector<std::pair<int64_t, std::string>>;  // id -> normalised name

/// Lower-case letters and digits only (Unicode-aware for the common scripts), so "Can't Touch This" and an OCR'd
/// "Can’t Touch This" compare equal.
std::string norm(std::string_view s);

/// Augment names for matching from augment-picks.json ({"augments": {id: [name, rarity]}}); names under 3 bytes are
/// left out. `extra` adds localized names for non-English clients ({"<id>": ["name", ...]} per locale, same rule).
Names names_from_json(std::string_view picks_json);
void add_names_json(Names& names, std::string_view localized_json);

/// The augments on offer, left to right, each with its card's centre across (in the lines' pixels).
std::vector<std::pair<int64_t, double>> match_offer_at(const std::vector<Line>& lines, const Names& names);
std::vector<int64_t> match_offer(const std::vector<Line>& lines, const Names& names);

/// Cards evenly across: widest gap at most 1.15x the narrowest.
bool evenly_spaced(const std::vector<std::pair<int64_t, double>>& cards);
/// Four cards only when evenly spaced (Maestro); an uneven four keeps the one evenly spaced three, else none.
std::vector<std::pair<int64_t, double>> check_four(std::vector<std::pair<int64_t, double>> cards);

struct Rect {
  int x = 0, y = 0, w = 0, h = 0;
  bool operator==(const Rect&) const = default;
};
/// The card area: the band of the cards' titles, middle 80% across, 33% to 52% down (prismatic cards read nothing
/// over the whole card face; augscan.rs card_area).
Rect card_area(int left, int top, int width, int height);
/// The top strip (announcement top left, the headliner's HUD panel top right): top 27%.
Rect hud_area(int left, int top, int width, int height);

/// Halves a BGRA picture (each pixel the average of four).
std::vector<uint8_t> halve(const std::vector<uint8_t>& px, size_t w, size_t h, size_t* nw, size_t* nh);
/// An all-dark copy (exclusive Fullscreen, or loading): every 97th pixel under 12 in each channel.
bool is_blank(const uint8_t* px, size_t bytes);

}  // namespace readers
