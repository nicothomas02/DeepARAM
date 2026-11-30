#include "readers/hud_icons.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <string>

#include "readers/json.h"

// Generated at build time from apps/desktop/src-tauri/src/hud_thumbs.json (CMake: embed.cmake).
extern "C" const unsigned char deeparam_hud_thumbs_json[];
extern "C" const unsigned long deeparam_hud_thumbs_json_len;

namespace readers::hud {

namespace {

Vec unit(Vec v) {
  float m = 0;
  for (float x : v) m += x;
  m /= static_cast<float>(v.size());
  for (float& x : v) x -= m;
  float s = 0;
  for (float x : v) s += x * x;
  s = std::sqrt(s);
  if (!(s > 0.0f)) s = 1.0f;
  for (float& x : v) x /= s;
  return v;
}

// id -> vector, sorted by id (the Rust map is unordered; ties between icons don't happen on real data).
const std::map<int64_t, Vec>& icons() {
  static const std::map<int64_t, Vec> lib = [] {
    std::map<int64_t, Vec> out;
    std::string_view text(reinterpret_cast<const char*>(deeparam_hud_thumbs_json), deeparam_hud_thumbs_json_len);
    json::Value v = json::parse(text);
    for (const auto& [id, s] : v.obj) {
      auto px = b64(s.as_str().data(), s.as_str().size());
      if (px.size() != N * N * 3) continue;
      char* end = nullptr;
      long long n = std::strtoll(id.c_str(), &end, 10);
      if (end == id.c_str() || *end) continue;
      Vec f(px.begin(), px.end());
      out[n] = unit(std::move(f));
    }
    return out;
  }();
  return lib;
}

std::optional<std::pair<float, int64_t>> best_icon(const Vec& v) {
  std::optional<std::pair<float, int64_t>> best;
  for (const auto& [a, t] : icons()) {
    float d = dot(v, t);
    if (!best || d >= best->first) best = std::make_pair(d, a);
  }
  return best;
}

}  // namespace

std::vector<uint8_t> b64(const char* s, size_t n) {
  std::vector<uint8_t> out;
  uint32_t acc = 0;
  int bits = 0;
  for (size_t i = 0; i < n; ++i) {
    char c = s[i];
    int v;
    if (c >= 'A' && c <= 'Z') v = c - 'A';
    else if (c >= 'a' && c <= 'z') v = c - 'a' + 26;
    else if (c >= '0' && c <= '9') v = c - '0' + 52;
    else if (c == '+') v = 62;
    else if (c == '/') v = 63;
    else continue;
    acc = (acc << 6) | static_cast<uint32_t>(v);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push_back(static_cast<uint8_t>(acc >> bits));
    }
  }
  return out;
}

Square slot_square(int w, int h, size_t k) { return slot_square_scaled(w, h, k, 1.0); }

Square slot_square_scaled(int w, int h, size_t k, double f) {
  double sl = SLOT * w * f;
  double side = sl * FRAC;
  double cx = SLOTS[k][0] * w, cy = SLOTS[k][1] * h;
  if (f != 1.0) {
    // scale about the HUD's anchor: bottom edge, horizontal centre of the window
    cx = w / 2.0 + (cx - w / 2.0) * f;
    cy = h + (cy - h) * f;
  }
  cy += DY * sl;
  int s = std::max(static_cast<int>(std::lround(side)), static_cast<int>(N));
  return {static_cast<int>(std::lround(cx - side / 2.0)), static_cast<int>(std::lround(cy - side / 2.0)), s};
}

Vec thumb(const uint8_t* bgra, size_t bytes, size_t side) {
  double step = static_cast<double>(side) / N;
  Vec out;
  out.reserve(N * N * 3);
  for (size_t j = 0; j < N; ++j)
    for (size_t i = 0; i < N; ++i) {
      size_t xa = static_cast<size_t>(i * step), ya = static_cast<size_t>(j * step);
      size_t xb = std::min(std::max(static_cast<size_t>((i + 1) * step), xa + 1), side);
      size_t yb = std::min(std::max(static_cast<size_t>((j + 1) * step), ya + 1), side);
      uint32_t r = 0, g = 0, b = 0, c = 0;
      for (size_t y = ya; y < yb; ++y)
        for (size_t x = xa; x < xb; ++x) {
          size_t p = (y * side + x) * 4;
          if (p + 2 < bytes) {
            b += bgra[p];
            g += bgra[p + 1];
            r += bgra[p + 2];
            c += 1;
          }
        }
      c = std::max(c, 1u);
      out.push_back(static_cast<float>(r / c));
      out.push_back(static_cast<float>(g / c));
      out.push_back(static_cast<float>(b / c));
    }
  return unit(std::move(out));
}

float dot(const Vec& a, const Vec& b) {
  float s = 0;
  size_t n = std::min(a.size(), b.size());
  for (size_t i = 0; i < n; ++i) s += a[i] * b[i];
  return s;
}

bool filled(const Vec& v) {
  for (const auto& [a, t] : icons())
    if (dot(v, t) >= FILLED) return true;
  return false;
}

std::vector<std::pair<float, int64_t>> rank(const Vec& v, const std::vector<int64_t>& cands) {
  const auto& lib = icons();
  std::vector<int64_t> ids;
  for (int64_t a : cands)
    if (lib.count(a) && (ids.empty() || ids.back() != a)) ids.push_back(a);  // Vec::dedup: consecutive only
  if (ids.empty()) return {};
  if (ids.size() == 1) return {{dot(v, lib.at(ids[0])), ids[0]}};
  float n = static_cast<float>(ids.size());
  Vec mean(v.size(), 0.0f);
  for (int64_t a : ids) {
    const Vec& t = lib.at(a);
    for (size_t i = 0; i < mean.size() && i < t.size(); ++i) mean[i] += t[i] / n;
  }
  auto off = [&](const Vec& x) {
    Vec d(x.size());
    for (size_t i = 0; i < x.size(); ++i) d[i] = x[i] - mean[i];
    float s = 0;
    for (float y : d) s += y * y;
    s = std::max(std::sqrt(s), 1e-6f);
    for (float& y : d) y /= s;
    return d;
  };
  Vec vs = off(v);
  std::vector<std::pair<float, int64_t>> out;
  for (int64_t a : ids) out.push_back({dot(vs, off(lib.at(a))), a});
  std::stable_sort(out.begin(), out.end(), [](auto& x, auto& y) { return x.first > y.first; });
  return out;
}

std::optional<int64_t> identify(const Vec& v, const std::vector<int64_t>& cands) {
  if (!filled(v)) return std::nullopt;
  auto r = rank(v, cands);
  if (r.size() == 1) return r[0].first >= FILLED ? std::optional<int64_t>(r[0].second) : std::nullopt;
  if (r.size() >= 2) return r[0].first - r[1].first >= CONFIDENT ? std::optional<int64_t>(r[0].second) : std::nullopt;
  return std::nullopt;
}

std::optional<std::pair<size_t, int64_t>> last_pick(const std::vector<Vec>& slots, const std::vector<int64_t>& round) {
  size_t n = 0;
  while (n < slots.size() && filled(slots[n])) ++n;
  if (n == 0) return std::nullopt;
  const Vec& v = slots[n - 1];
  auto a = identify(v, round);
  if (!a) return std::nullopt;
  auto top = best_icon(v);
  if (!top) return std::nullopt;
  auto it = icons().find(*a);
  if (it == icons().end()) return std::nullopt;
  if (dot(v, it->second) >= top->first - NEAR_TOP) return std::make_pair(n, *a);
  return std::nullopt;
}

size_t icon_count() { return icons().size(); }

std::vector<int64_t> icon_ids() {
  std::vector<int64_t> out;
  for (const auto& [a, t] : icons()) out.push_back(a);
  return out;
}

}  // namespace readers::hud
