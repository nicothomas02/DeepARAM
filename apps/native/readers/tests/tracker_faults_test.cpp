// The 300 fault-injection cases (DeepARAM-PC tools/replay/faultcases.py; Nico 2026-11-29: alt-tab, a capture that
// drops mid-offer, rapid rerolls, a wrong pick that corrects itself) replayed through the C++ tracker on a scripted
// clock, the way crates/augtrack/tests/sim.rs plays its scenes: cards at 30/50/70% across, picks at 40% down, the
// reroll strip at 72%, cursor off the cards, reads every nap().
//
// Two passes:
//   - "old capture": an away span (alt-tab) reads nothing, the old app's PrintWindow-black case (baseline 150/150),
//   - "window capture": an away span reads normally, as Windows Graphics Capture does.
// Gate (Nico 2026-11-27): no wrong live pick, nothing in `never` ever marked, and the final list right (HUD check
// or post-game list) in every case. Unknown live picks are allowed and counted.
#include <algorithm>
#include <array>
#include <map>

#include "check.h"
#include "readers/json.h"
#include "readers/tracker.h"

using namespace readers;

namespace {
constexpr double W = 1920.0;
const double XS[3] = {0.3 * W, 0.5 * W, 0.7 * W};
constexpr double PICK_Y = 0.40, LOW_Y = 0.72;

struct Result {
  bool live_right = false, live_wrong = false, never_hit = false, final_right = false, corrected = false;
  bool rounds_right = false;
  size_t offers = 0;
};

bool has(const Ids& v, int64_t a) { return std::find(v.begin(), v.end(), a) != v.end(); }

Result play(const json::Value& c, bool window_capture, bool use_hud) {
  Tracker t;
  double now = 0, secs = c["secs"].as_num();
  const auto& clicks = c["clicks"].arr;
  const auto& hud = c["hud"].arr;
  std::vector<bool> clicked(clicks.size()), hudded(hud.size());
  Ids never;
  for (const auto& a : c["expect"]["never"].arr) never.push_back(a.as_int());
  Result res;
  std::optional<Ids> live;
  // lone titles (a screen sliding in): placed at the clicked card's column, others beside it
  int click_card = clicks.size() ? static_cast<int>(clicks[size_t{0}]["card"].as_num()) : 0;
  while (now <= secs) {
    t.game(now, 30.0, 3, true, Headliner::None, W);
    for (size_t k = 0; k < clicks.size(); ++k) {
      if (clicked[k] || now < clicks[k]["at"].as_num()) continue;
      clicked[k] = true;
      int card = static_cast<int>(clicks[k]["card"].as_num());
      std::string z = clicks[k]["zone"].as_str();
      t.click(now, XS[card], z == "reroll" ? LOW_Y : PICK_Y);
    }
    for (size_t k = 0; k < hud.size(); ++k) {
      if (!use_hud || hudded[k] || now < hud[k]["at"].as_num()) continue;
      hudded[k] = true;
      if (!live) live = t.picked;
      size_t before = t.events.size();
      t.hud(1, hud[k]["aug"].as_int());
      for (size_t e = before; e < t.events.size(); ++e)
        if (t.events[e].kind == Event::Kind::Hud && t.events[e].hud_replaced) res.corrected = true;
    }
    bool away = false;
    for (const auto& a : c["away"].arr)
      if (a["from"].as_num() <= now && now < a["to"].as_num()) away = true;
    std::optional<Read> r = Read{};
    for (const auto& s : c["reads"].arr) {
      if (!(s["from"].as_num() <= now && now < s["to"].as_num())) continue;
      if (s["cards"].is_null()) {
        r.reset();  // the capture dropped
      } else {
        Ids ids;
        for (const auto& a : s["cards"].arr) ids.push_back(a.as_int());
        Read rd;
        rd.ids = ids;
        if (ids.size() >= 2) {
          rd.xs.assign(XS, XS + ids.size());
        } else if (ids.size() == 1) {
          // a lone title (a screen sliding in, sim.rs "quick_lone"): the one up when the click lands sits in the
          // clicked card's column, any other in the next column
          double click_at = clicks.size() ? clicks[size_t{0}]["at"].as_num() : -1;
          bool under_click = s["from"].as_num() <= click_at && click_at < s["to"].as_num();
          rd.xs = {XS[under_click ? click_card : (click_card + 1) % 3]};
        }
        r = rd;
      }
      break;
    }
    if (away && !window_capture) r.reset();
    t.read(now, r, std::make_pair(XS[1], 1.02));
    for (int64_t a : never)
      if (has(t.picked, a)) res.never_hit = true;
    now += t.nap(now, true);
  }
  if (!live) live = t.picked;
  for (const auto& e : t.events)
    if (e.kind == Event::Kind::Offer) ++res.offers;
  res.rounds_right = t.rounds == static_cast<uint32_t>(c["expect"]["rounds"].as_num());
  const json::Value& want = c["expect"]["pick"];
  if (!want.is_null()) {
    if (!live->empty()) {
      if (live->size() == 1 && (*live)[0] == want.as_int()) res.live_right = true;
      else res.live_wrong = true;
    }
  }
  Ids eog;
  for (const auto& a : c["eog"].arr) eog.push_back(a.as_int());
  t.end_of_game(eog);
  res.final_right = t.picked == Ids{c["expect"]["final"].as_int()};
  if (c["expect"]["corrects"]["by"].as_str() == "eog") res.corrected = res.final_right;
  return res;
}
}  // namespace

int main() {
  std::string text = slurp(FAULT_CASES);
  bool ok = false;
  json::Value doc = json::parse(text, &ok);
  CHECK(ok);
  const auto& cases = doc["cases"].arr;
  CHECK_EQ(cases.size(), 300u);
  const char* baseline_kinds[] = {"alt_tab", "alt_tab_pick", "capture_drop", "capture_drop_pick", "rapid_reroll"};
  for (bool wgc : {false, true}) {
    std::map<std::string, std::array<int, 6>> by;  // right, unknown, wrong, final, never, corrects
    int base_right = 0, base_total = 0;
    for (const auto& c : cases) {
      // the live pick from reads and clicks alone (no HUD), then the full run with the HUD check and post-game list
      Result live = play(c, wgc, false);
      Result r = play(c, wgc, true);
      r.live_right = live.live_right;
      r.live_wrong = live.live_wrong;
      r.never_hit = r.never_hit || live.never_hit;
      std::string kind = c["kind"].as_str();
      auto& b = by[kind];
      bool wants = !c["expect"]["pick"].is_null();
      b[0] += r.live_right;
      b[1] += wants && !r.live_right && !r.live_wrong;
      b[2] += r.live_wrong;
      b[3] += r.final_right;
      b[4] += r.never_hit;
      b[5] += r.corrected;
      if (r.live_wrong) std::fprintf(stderr, "WRONG live pick: %s\n", c["id"].as_str().c_str());
      if (getenv("FAULT_VERBOSE") && wants && !r.live_right) std::fprintf(stderr, "unknown live pick: %s\n", c["id"].as_str().c_str());
      if (r.never_hit) std::fprintf(stderr, "NEVER card marked: %s\n", c["id"].as_str().c_str());
      if (!r.final_right) std::fprintf(stderr, "final wrong: %s\n", c["id"].as_str().c_str());
      CHECK(!r.live_wrong);
      CHECK(!r.never_hit);
      CHECK(r.final_right);
      if (!c["expect"]["corrects"].is_null()) CHECK(r.corrected);
      for (const char* k : baseline_kinds)
        if (kind == k) {
          ++base_total;
          base_right += r.live_right;
        }
    }
    std::printf("%s:\n", wgc ? "window capture (WGC: reads go on while alt-tabbed)" : "old capture (alt-tab reads nothing)");
    for (auto& [k, b] : by)
      std::printf("  %-20s live right %2d  unknown %2d  wrong %d | final right %2d/25  never-marked %d  corrected %d\n",
                  k.c_str(), b[0], b[1], b[2], b[3], b[4], b[5]);
    std::printf("  first five kinds: %d/%d live picks right (old app: every one right)\n", base_right, base_total);
    CHECK(base_right == base_total);  // every case of the old app's five baseline kinds
  }
  return done("tracker_faults");
}
