// The readers end to end on a scripted platform: game after game (re-arms), offers read off a fake screen, a click
// pick, the post-game list, and a capture that fails and recovers.
#include <atomic>
#include <chrono>
#include <thread>
#include <mutex>

#include "check.h"
#include "readers/platform.h"
#include "readers/readers.h"

using namespace readers;

namespace {
struct Script {
  double clock = 0;
  std::vector<Line> lines;  // what the card area shows
  bool fail = false;
  double cost = 0, setup = 0;  // what the next captures take on the clock, and how much of it is setup
  double cpu = 0;              // the process's CPU seconds so far
};

class FakePlatform : public Platform {
 public:
  explicit FakePlatform(Script* s) : s_(s) {}
  double now() override { return s_->clock; }
  void sleep(double) override {}
  bool game_window(GameWindow* g) override {
    *g = GameWindow{0, 0, 1920, 1200, true, false, 1};
    return true;
  }
  bool capture(int, int, int w, int h, int, int, Picture* out) override {
    s_->clock += s_->cost;
    out->waited = s_->setup;
    if (s_->fail) return false;
    out->w = w;
    out->h = h;
    out->bgra.assign(static_cast<size_t>(w) * h * 4, 128);
    out->source = Source::Fake;
    return true;
  }
  void capture_wanted(bool) override {}
  void capture_reset() override {}
  bool ocr(const Picture&, std::vector<Line>* out) override {
    // the fake screen's lines are in screen pixels; the readers map picture pixels back with the card area's offset
    for (Line l : s_->lines) {
      l.x -= 192;
      l.y -= 120;
      out->push_back(l);
    }
    return true;
  }
  bool mouse(bool*, bool*, int*, int*) override { return false; }
  bool pointer(int* x, int* y) override {
    *x = 960;
    *y = 1190;
    return true;
  }
  bool point_on_league(int, int) override { return true; }
  bool key_down(int) override { return false; }
  Settings league_settings() override { return Settings{1920, 1200, 2, 1.0, "en_US", true}; }
  void lower_priority() override {}
  double cpu_seconds() override { return s_->cpu; }
  void append(const std::wstring&, const std::string&) override {}

 private:
  Script* s_;
};

std::string live(double gt, int level, bool dead, const std::string& name = "me#1") {
  return R"({"activePlayer":{"riotId":")" + name + R"(","level":)" + std::to_string(level) +
         R"(},"allPlayers":[{"riotId":"me#1","level":)" + std::to_string(level) + R"(,"isDead":)" +
         (dead ? "true" : "false") + R"(,"items":[]}],"gameData":{"gameMode":"KIWI","gameTime":)" +
         std::to_string(gt) + "}}";
}
}  // namespace


int main() {
  Script s;
  std::vector<ReaderEvent> events;
  Options o;
  o.names_json = R"({"augments":{"1011":["Can't Touch This","p"],"1100":["Ethereal Weapon","g"],"1101":["Mystic Punch","g"]}})";
  Readers r(o, [&](const ReaderEvent& e) { events.push_back(e); }, std::make_unique<FakePlatform>(&s));
  for (int game = 0; game < 4; ++game) {
    events.clear();
    s.clock = 1000.0 * (game + 1);
    r.on_live(live(5, 3, true));  // game start, on the platform: the first screen is owed
    CHECK(!events.empty() && events[0].kind == ReaderEvent::Kind::Game);
    // an answer that isn't a game state (League's error body while it loads) neither ends nor restarts the game
    s.clock += 1;
    r.on_live(R"({"errorCode":"RESOURCE_NOT_FOUND","httpStatus":404,"message":"No active game"})");
    s.clock += 1;
    r.on_live(live(7, 3, true));
    {
      int starts = 0, ends = 0;
      for (auto& e : events)
        if (e.kind == ReaderEvent::Kind::Game) {
          if (e.line.find("\"start\"") != std::string::npos) ++starts;
          if (e.line.find("\"end\"") != std::string::npos) ++ends;
        }
      CHECK_EQ(starts, 1);
      CHECK_EQ(ends, 0);
    }
    // the cards come up
    s.lines = {{"Can't Touch This", 576, 400, 180, 24}, {"Ethereal Weapon", 960, 400, 180, 24},
               {"Mystic Punch", 1344, 400, 180, 24}};
    for (int k = 0; k < 3; ++k) {
      s.clock += 0.3;
      r.scan_now();
    }
    // a capture failure mid-offer changes nothing
    s.fail = true;
    s.clock += 0.3;
    r.scan_now();
    s.fail = false;
    // click the middle card, the screen closes
    s.clock += 0.2;
    r.on_click(960 + 90, 480);
    s.lines.clear();
    for (int k = 0; k < 12; ++k) {
      s.clock += 0.3;
      r.scan_now();
    }
    bool offered = false, closed = false;
    for (auto& e : events) {
      if (e.kind == ReaderEvent::Kind::Offer) offered = true;
      if (e.kind == ReaderEvent::Kind::Closed && e.line.find("\"pick\":1100") != std::string::npos) closed = true;
    }
    CHECK(offered);
    CHECK(closed);
    CHECK((r.picked() == std::vector<int64_t>{1100}));
    r.on_eog({1100});
    // the game ends: Live Client Data answers no game (end-of-game and requeue screens)
    s.clock += 30;
    r.on_live("");
    bool ended = false;
    for (auto& e : events)
      if (e.kind == ReaderEvent::Kind::Game && e.line.find("\"end\"") != std::string::npos) ended = true;
    CHECK(ended);
  }
  {
    // owner build: while dead with no screen up, a chat line naming an augment is read and timestamped
    Script c;
    std::mutex mu;
    std::vector<ReaderEvent> got;
    Options oc = o;
    oc.owner = true;
    Readers rc(oc, [&](const ReaderEvent& e) {
      std::lock_guard<std::mutex> g(mu);
      got.push_back(e);
    }, std::make_unique<FakePlatform>(&c));
    c.clock = 100;
    rc.on_live(live(5, 3, true));
    c.lines = {{"Can't Touch This", 576, 400, 180, 24}, {"Ethereal Weapon", 960, 400, 180, 24},
               {"Mystic Punch", 1344, 400, 180, 24}};
    for (int k = 0; k < 3; ++k) {
      c.clock += 0.3;
      rc.scan_now();
    }
    c.clock += 0.2;
    rc.on_click(960 + 90, 480);
    c.lines.clear();
    for (int k = 0; k < 12; ++k) {
      c.clock += 0.3;
      rc.scan_now();
    }
    c.clock += 300;  // long after: dead mid-game, nothing owed
    c.lines = {{"[All] Them (Ahri): Mystic Punch", 200, 800, 300, 20}};
    rc.start();
    rc.on_live(live(400, 3, true));
    bool chat = false;
    for (int k = 0; k < 40 && !chat; ++k) {
      std::this_thread::sleep_for(std::chrono::milliseconds(50));
      std::lock_guard<std::mutex> g(mu);
      for (auto& e : got)
        if (e.kind == ReaderEvent::Kind::Chat && e.line.find("\"augments\":[1101]") != std::string::npos) chat = true;
    }
    // the host ends the game while the reader threads run: the end event comes at once, in this call
    rc.on_live("");
    bool ended = false;
    {
      std::lock_guard<std::mutex> g(mu);
      for (auto& e : got)
        if (e.kind == ReaderEvent::Kind::Game && e.line.find("\"end\"") != std::string::npos) ended = true;
    }
    rc.stop();
    CHECK(chat);
    CHECK(ended);
  }
  {
    // a game's first read sets up the capture (2026-12-06: 140-1,008 ms in every game): that setup isn't counted
    // against the 50 ms limit, so the round is still read; a slow read with no setup still makes the readers quiet
    Script q;
    std::vector<ReaderEvent> got;
    Readers rq(o, [&](const ReaderEvent& e) { got.push_back(e); }, std::make_unique<FakePlatform>(&q));
    auto quiet = [&] {
      for (auto& e : got)
        if (e.kind == ReaderEvent::Kind::Health && e.line.find("\"quiet\"") != std::string::npos) return true;
      return false;
    };
    q.clock = 50;
    rq.on_live(live(5, 3, true));
    q.lines = {{"Can't Touch This", 576, 400, 180, 24}, {"Ethereal Weapon", 960, 400, 180, 24},
               {"Mystic Punch", 1344, 400, 180, 24}};
    q.cost = 0.42, q.setup = 0.40;
    rq.scan_now();
    q.cost = 0.01, q.setup = 0;
    for (int k = 0; k < 3; ++k) {
      q.clock += 0.3;
      rq.scan_now();
    }
    bool offered = false;
    for (auto& e : got)
      if (e.kind == ReaderEvent::Kind::Offer) offered = true;
    CHECK(offered);
    CHECK(!quiet());
    // slowReadPause: a slow read pauses captures for 5 s (none while cards are up), not the game; the third within 5
    // minutes goes quiet
    auto paused = [&] {
      int n = 0;
      for (auto& e : got)
        if (e.kind == ReaderEvent::Kind::Health && e.line.find("\"pause\"") != std::string::npos) ++n;
      return n;
    };
    q.cost = 0.08;
    q.clock += 0.3;
    rq.scan_now();
    CHECK(!quiet());
    CHECK(paused() == 1);
    for (int k = 0; k < 2; ++k) {
      q.clock += 6;
      rq.on_live(live(5, 3, true));
      rq.scan_now();
    }
    CHECK(quiet());
    CHECK(paused() == 2);
    // quietRetry (Nico 2026-12-19): a quiet from slow reads is lifted after 120 s and the readers read again
    auto has = [&](const char* key) {
      for (auto& e : got)
        if (e.line.find(key) != std::string::npos) return true;
      return false;
    };
    CHECK(has("\"retry_in_s\""));
    q.cost = 0.01;
    q.clock += 60;
    rq.on_live(live(5, 3, true));
    CHECK(!has("\"resume\""));
    q.clock += 61;
    rq.on_live(live(5, 3, true));
    CHECK(has("\"resume\""));
    rq.on_live("");
    bool why = false;
    for (auto& e : got)
      if (e.kind == ReaderEvent::Kind::Game && e.line.find("\"end\"") != std::string::npos)
        why = e.line.find("\"quiet_n\":1") != std::string::npos && e.line.find("\"resumed\":1") != std::string::npos;
    CHECK(why);
  }
  {
    // quietRetry, PR #1430 review: the CPU limit tripping during a slow-read quiet keeps it quiet for the rest of the
    // game. The retry deadline is dropped, so 120 s later nothing turns capture back on.
    Script q;
    std::vector<ReaderEvent> got;
    Readers rq(o, [&](const ReaderEvent& e) { got.push_back(e); }, std::make_unique<FakePlatform>(&q));
    auto count = [&](const char* key) {
      int n = 0;
      for (auto& e : got)
        if (e.line.find(key) != std::string::npos) ++n;
      return n;
    };
    q.clock = 50;
    rq.on_live(live(5, 3, true));
    q.lines = {{"Can't Touch This", 576, 400, 180, 24}, {"Ethereal Weapon", 960, 400, 180, 24},
               {"Mystic Punch", 1344, 400, 180, 24}};
    for (int k = 0; k < 3; ++k) {
      q.clock += 0.3;
      rq.scan_now();
    }
    q.cost = 0.08;
    q.clock += 0.3;
    rq.scan_now();
    for (int k = 0; k < 2; ++k) {
      q.clock += 6;
      rq.on_live(live(5, 3, true));
      rq.scan_now();
    }
    CHECK_EQ(count("\"retry_in_s\""), 1);
    q.cost = 0.01;
    q.cpu += 1e6;  // far past 2% of the PC over the minute
    rq.health_now();
    CHECK_EQ(count("\"quiet\":\"CPU"), 1);
    q.clock += 121;
    rq.on_live(live(130, 3, true));
    CHECK_EQ(count("\"resume\""), 0);
    q.clock += 300;
    rq.on_live(live(430, 3, true));
    CHECK_EQ(count("\"resume\""), 0);
  }
  {
    // noPlayerRow (shadow games 5700921800, 5700930762): the first answer, on the loading screen, had no name yet. His
    // row was never found, no death was seen, and nothing was read after the first 90 s. The name is asked again.
    Script q;
    std::vector<ReaderEvent> got;
    Readers rq(o, [&](const ReaderEvent& e) { got.push_back(e); }, std::make_unique<FakePlatform>(&q));
    q.clock = 50;
    rq.on_live(live(0, 1, false, ""));
    q.clock += 40;
    rq.on_live(live(40, 1, false, ""));
    bool noted = false;
    for (auto& e : got)
      if (e.line.find("\"no_player_row\":\"no name yet\"") != std::string::npos) noted = true;
    CHECK(noted);
    q.clock += 200;
    rq.on_live(live(240, 7, true));
    q.lines = {{"Can't Touch This", 576, 400, 180, 24}, {"Ethereal Weapon", 960, 400, 180, 24},
               {"Mystic Punch", 1344, 400, 180, 24}};
    for (int k = 0; k < 3; ++k) {
      q.clock += 0.3;
      rq.scan_now();
    }
    bool offered = false;
    for (auto& e : got)
      if (e.kind == ReaderEvent::Kind::Offer) offered = true;
    CHECK(offered);
    rq.on_live("");
    bool missing = false;
    for (auto& e : got)
      if (e.kind == ReaderEvent::Kind::Game && e.line.find("\"end\"") != std::string::npos)
        missing = e.line.find("\"row_missing_s\":0") == std::string::npos;
    CHECK(missing);
  }
  return done("readers");
}
