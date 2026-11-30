// The augments you own, read off the HUD's 3x2 icon grid bottom left. A port of the Tauri app's hud.rs (itself the
// old app's hudmatch.py): same slot geometry, 12x12 zero-mean thumbnails, filled/confident thresholds and icon
// library (hud_thumbs.json, embedded at build time).
//
// Geometry was measured on NicoPC captures at 1920x1200, HUD scale 100% (game.cfg GlobalScale=1.0). For other HUD
// scales the slot squares are scaled about the HUD's bottom-centre anchor (geometry.h); that path is untested on real
// captures until a game at another scale is logged, so its matches stay shadow-only.
#pragma once

#include <cstdint>
#include <optional>
#include <utility>
#include <vector>

namespace readers::hud {

inline constexpr double SLOTS[6][2] = {{0.1708, 0.9067}, {0.2068, 0.9067}, {0.2422, 0.9067},
                                       {0.1708, 0.9633}, {0.2068, 0.9633}, {0.2422, 0.9633}};
inline constexpr double SLOT = 0.0312;
inline constexpr double FRAC = 0.85;
inline constexpr double DY = -0.04;
inline constexpr size_t N = 12;
inline constexpr float FILLED = 0.6f;
inline constexpr float CONFIDENT = 0.3f;
inline constexpr float NEAR_TOP = 0.025f;

struct Square {
  int left, top, side;
};

/// Slot k's square in window pixels at HUD scale 1.0.
Square slot_square(int w, int h, size_t k);
/// The same at another HUD scale (GlobalScale 0-1 from game.cfg mapped by geometry.h to a size factor).
Square slot_square_scaled(int w, int h, size_t k, double hud_factor);

using Vec = std::vector<float>;

/// side x side top-down BGRA -> the 12x12 RGB zero-mean unit vector it is compared as.
Vec thumb(const uint8_t* bgra, size_t bytes, size_t side);
float dot(const Vec& a, const Vec& b);
bool filled(const Vec& v);
std::vector<std::pair<float, int64_t>> rank(const Vec& v, const std::vector<int64_t>& cands);
std::optional<int64_t> identify(const Vec& v, const std::vector<int64_t>& cands);
/// The newest augment in the HUD (filled count, which of the round's cards it is), when clearly one of them.
std::optional<std::pair<size_t, int64_t>> last_pick(const std::vector<Vec>& slots, const std::vector<int64_t>& round);
/// Number of icons loaded (tests).
size_t icon_count();
/// All icon ids (tests).
std::vector<int64_t> icon_ids();
/// Base64 decode (tests decode the fixture with it).
std::vector<uint8_t> b64(const char* s, size_t n);

}  // namespace readers::hud
