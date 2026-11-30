// hud.rs's tests, on the C++ port, with the same real captures (hud_fixture.json).
#include <algorithm>

#include "check.h"
#include "readers/hud_icons.h"
#include "readers/json.h"

using namespace readers;

struct Case {
  std::vector<int64_t> truth;
  std::vector<hud::Vec> slots;
  int w, h;
  std::vector<int> sides;
};

static std::vector<Case> fixture() {
  std::string text = slurp(HUD_FIXTURE);
  json::Value v = json::parse(text);
  std::vector<Case> out;
  for (const auto& c : v.arr) {
    Case k;
    for (const auto& a : c["truth"].arr) k.truth.push_back(a.as_int());
    k.w = static_cast<int>(c["rect"][size_t{0}].as_num());
    k.h = static_cast<int>(c["rect"][size_t{1}].as_num());
    for (const auto& s : c["slots"].arr) {
      auto px = hud::b64(s["bgra"].as_str().data(), s["bgra"].as_str().size());
      size_t side = static_cast<size_t>(s["side"].as_num());
      k.sides.push_back(static_cast<int>(side));
      k.slots.push_back(hud::thumb(px.data(), px.size(), side));
    }
    out.push_back(k);
  }
  return out;
}

int main() {
  auto fx = fixture();
  CHECK_EQ(fx.size(), 3u);
  CHECK(hud::icon_count() > 200);
  // counts filled slots on real captures
  for (auto& c : fx) {
    size_t n = 0;
    while (n < c.slots.size() && hud::filled(c.slots[n])) ++n;
    CHECK_EQ(n, c.truth.size());
    for (size_t k = n; k < c.slots.size(); ++k) CHECK(!hud::filled(c.slots[k]));
  }
  // names the taken card among offers and never a wrong one
  {
    auto ids = hud::icon_ids();
    std::sort(ids.begin(), ids.end());
    size_t right = 0, total = 0;
    for (auto& c : fx)
      for (size_t k = 0; k < c.truth.size(); ++k) {
        int64_t a = c.truth[k];
        for (size_t i = 0; i < ids.size(); i += 7) {
          int64_t b = ids[i], cc = ids[(i * 31 + 5) % ids.size()];
          if (b == a || cc == a || b == cc) continue;
          ++total;
          auto x = hud::identify(c.slots[k], {b, a, cc});
          if (x && *x == a) ++right;
          else if (x) {
            std::fprintf(stderr, "slot %zu: named %lld, truth %lld\n", k, (long long)*x, (long long)a);
            CHECK(false);
          }
        }
      }
    CHECK(right * 10 >= total * 7);
    std::printf("identify: %zu/%zu\n", right, total);
  }
  // names the newest pick from its round
  {
    auto& c1 = fx[1];
    std::vector<hud::Vec> three(c1.slots.begin(), c1.slots.begin() + 3);
    three.insert(three.end(), c1.slots.begin() + 4, c1.slots.end());
    auto r = hud::last_pick(three, {1057, c1.truth[2], 1002});
    CHECK(r && r->first == 3 && r->second == c1.truth[2]);
    std::vector<hud::Vec> empty(c1.slots.begin() + 4, c1.slots.end());
    CHECK(!hud::last_pick(empty, {1001, 1004}));
    auto& c2 = fx[2];
    auto r2 = hud::last_pick(c2.slots, {1048, c2.truth[2], 1058});
    CHECK(r2 && r2->first == 3 && r2->second == c2.truth[2]);
    auto& c0 = fx[0];
    std::vector<hud::Vec> two(c0.slots.begin(), c0.slots.begin() + 2);
    two.insert(two.end(), c0.slots.begin() + 3, c0.slots.end());
    auto r0 = hud::last_pick(two, {1048, 1004, 1058});
    CHECK(r0 && r0->first == 2 && r0->second == c0.truth[1]);
  }
  // rarely names a card the slot does not show
  {
    auto ids = hud::icon_ids();
    std::sort(ids.begin(), ids.end());
    size_t named = 0, total = 0;
    for (auto& c : fx)
      for (size_t k = 0; k < c.truth.size(); ++k)
        for (size_t i = 0; i < ids.size(); i += 3) {
          std::vector<int64_t> round = {ids[i % ids.size()], ids[(i * 7 + 1) % ids.size()], ids[(i * 13 + 2) % ids.size()]};
          if (std::find(round.begin(), round.end(), c.truth[k]) != round.end()) continue;
          ++total;
          std::vector<hud::Vec> upto(c.slots.begin(), c.slots.begin() + k + 1);
          if (hud::last_pick(upto, round)) ++named;
        }
    std::printf("wrongly named %zu/%zu\n", named, total);
    CHECK(named * 25 <= total);
  }
  // slot squares match the captures
  for (auto& c : fx)
    for (size_t k = 0; k < c.sides.size(); ++k) CHECK_EQ(hud::slot_square(c.w, c.h, k).side, c.sides[k]);
  return done("hud_icons");
}
