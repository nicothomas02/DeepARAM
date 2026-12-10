#include "readers/ocr_match.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstdlib>

#include "readers/json.h"

namespace readers {

namespace {

// UTF-8 -> code points (invalid bytes are skipped).
std::vector<uint32_t> decode(std::string_view s) {
  std::vector<uint32_t> out;
  for (size_t i = 0; i < s.size();) {
    unsigned char c = s[i];
    uint32_t cp;
    int n;
    if (c < 0x80) cp = c, n = 1;
    else if ((c >> 5) == 6) cp = c & 0x1F, n = 2;
    else if ((c >> 4) == 14) cp = c & 0x0F, n = 3;
    else if ((c >> 3) == 30) cp = c & 0x07, n = 4;
    else {
      ++i;
      continue;
    }
    if (i + n > s.size()) break;
    for (int k = 1; k < n; ++k) cp = (cp << 6) | (static_cast<unsigned char>(s[i + k]) & 0x3F);
    out.push_back(cp);
    i += n;
  }
  return out;
}

void encode(std::string& out, uint32_t cp) {
  if (cp < 0x80) out += static_cast<char>(cp);
  else if (cp < 0x800) {
    out += static_cast<char>(0xC0 | (cp >> 6));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else if (cp < 0x10000) {
    out += static_cast<char>(0xE0 | (cp >> 12));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else {
    out += static_cast<char>(0xF0 | (cp >> 18));
    out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  }
}

// Rust's char::is_alphanumeric for the scripts League ships in: ASCII, Latin-1/Extended, Greek, Cyrillic, Hangul,
// CJK, kana, Thai, Vietnamese (Latin Extended Additional), Arabic/Turkish letters. Punctuation, symbols and spaces
// are not.
bool alnum(uint32_t c) {
  if (c < 0x80) return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
  if (c == 0xAA || c == 0xB5 || c == 0xBA) return true;
  if (c >= 0xC0 && c <= 0x24F) return c != 0xD7 && c != 0xF7;
  if (c >= 0x370 && c <= 0x3FF) return c != 0x37E && c != 0x387 && c != 0x375;
  if (c >= 0x400 && c <= 0x52F) return !(c >= 0x482 && c <= 0x489);
  if (c >= 0x0E01 && c <= 0x0E4E) return true;   // Thai
  if (c >= 0x0600 && c <= 0x06FF) return (c >= 0x620 && c <= 0x64A) || (c >= 0x660 && c <= 0x669);
  if (c >= 0x1E00 && c <= 0x1EFF) return true;   // Latin Extended Additional (Vietnamese)
  if (c >= 0x3041 && c <= 0x3096) return true;   // hiragana
  if (c >= 0x30A1 && c <= 0x30FA) return true;   // katakana
  if (c == 0x30FC) return true;                  // prolonged sound mark (Lm)
  if (c >= 0x3400 && c <= 0x4DBF) return true;   // CJK ext A
  if (c >= 0x4E00 && c <= 0x9FFF) return true;   // CJK
  if (c >= 0xAC00 && c <= 0xD7A3) return true;   // Hangul syllables
  if (c >= 0x1100 && c <= 0x11FF) return true;   // Hangul jamo
  if (c >= 0xFF10 && c <= 0xFF19) return true;   // fullwidth digits
  if (c >= 0xFF21 && c <= 0xFF3A) return true;
  if (c >= 0xFF41 && c <= 0xFF5A) return true;
  return false;
}

uint32_t lower(uint32_t c) {
  if (c >= 'A' && c <= 'Z') return c + 32;
  if ((c >= 0xC0 && c <= 0xDE) && c != 0xD7) return c + 32;
  if (c == 0x178) return 0xFF;
  if (c >= 0x100 && c <= 0x17F && c != 0x130 && c != 0x131 && c != 0x138 && c != 0x149 && c != 0x17F) {
    // Latin Extended-A: pairs (even upper) except the 0x139-0x148 and 0x179-0x17E runs (odd upper)
    bool odd_run = (c >= 0x139 && c <= 0x148) || (c >= 0x179 && c <= 0x17E);
    if (odd_run ? (c % 2 == 1) : (c % 2 == 0)) return c + 1;
    return c;
  }
  if (c >= 0x391 && c <= 0x3AB && c != 0x3A2) return c + 32;  // Greek
  if (c >= 0x410 && c <= 0x42F) return c + 32;                // Cyrillic
  if (c >= 0x400 && c <= 0x40F) return c + 80;
  if (c >= 0xFF21 && c <= 0xFF3A) return c + 32;
  if (c >= 0x1E00 && c <= 0x1EFF && c % 2 == 0) return c + 1;
  return c;
}

size_t edit_distance(std::string_view a, std::string_view b) {
  auto ca = decode(a), cb = decode(b);
  std::vector<size_t> row(cb.size() + 1);
  for (size_t j = 0; j <= cb.size(); ++j) row[j] = j;
  for (size_t i = 0; i < ca.size(); ++i) {
    size_t prev = row[0];
    row[0] = i + 1;
    for (size_t j = 0; j < cb.size(); ++j) {
      size_t cur = row[j + 1];
      row[j + 1] = std::min({prev + (ca[i] != cb[j] ? 1u : 0u), row[j] + 1, cur + 1});
      prev = cur;
    }
  }
  return row[cb.size()];
}

size_t absdiff(size_t a, size_t b) { return a > b ? a - b : b - a; }

// The augment a piece of text names, allowing a few misread letters on longer names (none on short ones). Lengths
// are UTF-8 bytes, as in the Rust (str::len).
bool best_name(const std::string& text, const Names& names, int64_t* out) {
  if (text.size() < 3) return false;
  bool found = false;
  size_t best_d = 0;
  for (const auto& [id, n] : names) {
    if (absdiff(n.size(), text.size()) > 2) continue;
    size_t d = edit_distance(text, n);
    if (d > n.size() * 15 / 100) continue;
    if (!found || d < best_d) {  // min_by_key: the first of equal minima
      found = true;
      best_d = d;
      *out = id;
    }
  }
  return found;
}

struct Found {
  double x, top, h;
  int64_t id;
};

std::vector<Found> one_row(const std::vector<Found>& found) {
  std::vector<Found> best;
  for (const Found& a : found) {
    std::vector<Found> row;
    for (const Found& b : found)
      if (std::abs(b.top - a.top) <= std::max(a.h, b.h)) row.push_back(b);
    if (row.size() > best.size()) best = row;
  }
  std::stable_sort(best.begin(), best.end(), [](const Found& a, const Found& b) { return a.x < b.x; });
  return best;
}

}  // namespace

std::string norm(std::string_view s) {
  std::string out;
  for (uint32_t c : decode(s))
    if (alnum(c)) encode(out, lower(c));
  return out;
}

Names names_from_json(std::string_view picks_json) {
  Names out;
  json::Value v = json::parse(picks_json);
  for (const auto& [id, val] : v["augments"].obj) {
    char* end = nullptr;
    long long n = std::strtoll(id.c_str(), &end, 10);
    if (end == id.c_str() || *end) continue;
    std::string name = norm(val[size_t{0}].as_str());
    if (name.size() >= 3) out.emplace_back(n, name);
  }
  return out;
}

void add_names_json(Names& names, std::string_view localized_json) {
  json::Value v = json::parse(localized_json);
  for (const auto& [id, val] : v.obj) {
    char* end = nullptr;
    long long n = std::strtoll(id.c_str(), &end, 10);
    if (end == id.c_str() || *end) continue;
    auto add = [&](const std::string& s) {
      std::string name = norm(s);
      if (name.size() >= 3) names.emplace_back(n, name);
    };
    if (val.is_string()) add(val.str);
    for (const auto& s : val.arr) add(s.as_str());
  }
}

std::vector<std::pair<int64_t, double>> match_offer_at(const std::vector<Line>& lines, const Names& names) {
  std::vector<Found> found;
  std::vector<bool> used(lines.size(), false);
  for (size_t i = 0; i < lines.size(); ++i) {
    for (size_t j = 0; j < lines.size(); ++j) {
      if (i == j || used[i] || used[j]) continue;
      const Line &a = lines[i], &b = lines[j];
      double ca = a.x + a.w / 2.0, cb = b.x + b.w / 2.0;
      double gap = b.y - (a.y + a.h);
      if (std::abs(ca - cb) < std::max(a.w, b.w) / 2.0 && gap > -a.h * 0.3 && gap < a.h * 1.2) {
        int64_t id;
        if (best_name(norm(a.text + " " + b.text), names, &id)) {
          // a wrapped title counts at the middle of its two lines: League bottom-aligns titles, so a one-line
          // neighbour's top sits level with the lower line (NicoPC 12-10, Take'em Down Down Down 454/485 vs 484)
          found.push_back({std::min(ca, cb), (a.y + b.y) / 2.0, std::max(a.h, b.h), id});
          used[i] = used[j] = true;
        }
      }
    }
  }
  for (size_t i = 0; i < lines.size(); ++i) {
    if (used[i]) continue;
    int64_t id;
    if (best_name(norm(lines[i].text), names, &id))
      found.push_back({lines[i].x + lines[i].w / 2.0, lines[i].y, lines[i].h, id});
  }
  std::vector<std::pair<int64_t, double>> cards;
  for (const Found& f : one_row(found)) {
    bool dup = std::any_of(cards.begin(), cards.end(), [&](auto& c) { return c.first == f.id; });
    if (!dup) cards.emplace_back(f.id, f.x);
  }
  if (cards.size() > 4) cards.resize(4);
  return cards;
}

std::vector<int64_t> match_offer(const std::vector<Line>& lines, const Names& names) {
  std::vector<int64_t> out;
  for (auto& c : match_offer_at(lines, names)) out.push_back(c.first);
  return out;
}

bool evenly_spaced(const std::vector<std::pair<int64_t, double>>& cards) {
  double lo = DBL_MAX, hi = 0.0;
  for (size_t k = 1; k < cards.size(); ++k) {
    double g = std::abs(cards[k].second - cards[k - 1].second);
    lo = std::min(lo, g);
    hi = std::max(hi, g);
  }
  return lo > 0.0 && hi <= lo * 1.15;
}

std::vector<std::pair<int64_t, double>> check_four(std::vector<std::pair<int64_t, double>> cards) {
  if (cards.size() != 4 || evenly_spaced(cards)) return cards;
  std::vector<std::vector<std::pair<int64_t, double>>> threes;
  for (size_t skip = 0; skip < 4; ++skip) {
    std::vector<std::pair<int64_t, double>> three;
    for (size_t i = 0; i < 4; ++i)
      if (i != skip) three.push_back(cards[i]);
    if (evenly_spaced(three)) threes.push_back(three);
  }
  if (threes.size() == 1) return threes[0];
  return {};
}

Rect card_area(int left, int top, int width, int height) {
  return {left + width / 10, top + height * 33 / 100, width * 8 / 10, height * 19 / 100};
}

Rect hud_area(int left, int top, int width, int height) { return {left, top, width, height * 27 / 100}; }

std::vector<uint8_t> halve(const std::vector<uint8_t>& px, size_t w, size_t h, size_t* nw_out, size_t* nh_out) {
  size_t nw = w / 2, nh = h / 2;
  std::vector<uint8_t> out(nw * nh * 4);
  for (size_t y = 0; y < nh; ++y)
    for (size_t x = 0; x < nw; ++x)
      for (size_t c = 0; c < 4; ++c) {
        auto at = [&](size_t dx, size_t dy) { return uint32_t(px[((2 * y + dy) * w + 2 * x + dx) * 4 + c]); };
        out[(y * nw + x) * 4 + c] = static_cast<uint8_t>((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
      }
  *nw_out = nw;
  *nh_out = nh;
  return out;
}

bool is_blank(const uint8_t* px, size_t bytes) {
  size_t n = bytes / 4;
  for (size_t i = 0; i < n; i += 97) {
    const uint8_t* p = px + i * 4;
    if (!(p[0] < 12 && p[1] < 12 && p[2] < 12)) return false;
  }
  return true;
}

}  // namespace readers
