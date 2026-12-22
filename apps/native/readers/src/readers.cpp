// The readers' threads and rules, on any Platform. The rules are the Tauri app's ingame.rs (read cadence, HUD check
// every third tick with two agreeing checks, headliner strip until known, anvil window) with the new capture: reads
// go on while League is covered or alt-tabbed, because Windows Graphics Capture copies League's own window.
#include "readers/readers.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <deque>
#include <map>
#include <functional>
#include <mutex>
#include <set>
#include <sstream>
#include <thread>

#include "readers/headliner.h"
#include "readers/hud_icons.h"
#include "readers/json.h"
#include "readers/ocr_match.h"
#include "readers/platform.h"
#include "readers/tracker.h"

namespace readers {

std::unique_ptr<Platform> make_platform();  // platform_win.cpp, or platform_none.cpp elsewhere

const char* source_name(Source s) {
  switch (s) {
    case Source::Wgc: return "wgc";
    case Source::PrintWindow: return "window";
    case Source::Screen: return "screen";
    case Source::Fake: return "fake";
    default: return "none";
  }
}

namespace {

constexpr const char* MAYHEM_MODE = "KIWI";
constexpr int64_t ANVIL_ITEM = 6032;
// slowReadPause: how long one slow frame read pauses captures (none while cards are up)
constexpr double SLOW_PAUSE_S = 5.0;
// quietRetry (Nico 2026-12-19, "retry the read and log why it saw nothing"): a quiet from slow frame reads is lifted
// after this long, at most QUIET_RETRIES times a game; the next trip after that is for the rest of the game. CPU
// quiets stay for the rest of the game. 4 of the 6 shadow games that missed rounds 12-12..12-18 went quiet on 3 slow
// reads within seconds (127-129 s, one 76-198 ms burst) and never read again.
constexpr double QUIET_RETRY_S = 120.0;
constexpr int QUIET_RETRIES = 2;
// noPlayerRow: seconds in game without finding his own row before it is logged (once a game)
constexpr double NO_ROW_NOTE_S = 30.0;
constexpr double HEARTBEAT_READ = 10.0;  // one read every 10 s in game, so an unexpected screen is still caught
constexpr double CLICK_EVERY = 0.040;
constexpr int VK_TAB_ = 0x09;
constexpr double BAD_LIVE_END = 20.0;  // seconds of answers that aren't a game state before a game is taken as over
constexpr double CHAT_EVERY = 5.0;   // owner: chat box read while dead, at most every 5 s
constexpr int CHAT_MAX = 80;          // and at most this many a game
constexpr double UNIT_GAP = 4.0;      // owner: a clicked champion's stats box, at most every 4 s
constexpr int UNIT_MAX = 30;
constexpr size_t LOG_CAP = 5u << 20;  // 5 MB per log file per game

std::string ids_json(const Ids& v) {
  std::string s = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) s += ',';
    s += std::to_string(v[i]);
  }
  return s + "]";
}

std::string num(double v) {
  char b[32];
  std::snprintf(b, sizeof b, "%.3f", v);
  // trim trailing zeros
  std::string s = b;
  while (s.size() > 1 && s.back() == '0') s.pop_back();
  if (!s.empty() && s.back() == '.') s.pop_back();
  return s;
}

std::string xs_json(const std::vector<double>& v) {
  std::string s = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) s += ',';
    s += num(v[i]);
  }
  return s + "]";
}

std::string strs_json(const std::vector<std::string>& v, size_t cap = 60) {
  std::string s = "[";
  for (size_t i = 0; i < v.size() && i < cap; ++i) {
    if (i) s += ',';
    s += json::quote(v[i]);
  }
  return s + "]";
}

}  // namespace

struct Readers::Impl : std::enable_shared_from_this<Readers::Impl> {
  Options opt;
  Callback cb;
  std::unique_ptr<Platform> p;
  Names names;

  mutable std::mutex m;
  std::condition_variable cv;
  std::deque<std::string> live_queue;
  std::atomic<bool> running{false};
  std::atomic<uint64_t> generation{0};
  std::atomic<double> beat{0};
  std::vector<std::thread> threads;

  // game state (under m)
  bool in_game = false;
  std::string me;
  uint64_t level = 0, top = 0;
  bool dead = false, was_dead = false;
  size_t anvils = 0;
  double anvil_until = -1e18;
  double clock0 = 0;
  uint64_t ticks = 0;
  Tracker track;
  HeadlinerDetector hl;
  std::optional<std::pair<size_t, int64_t>> hud_seen;
  Settings settings;
  std::wstring game_dir;
  std::map<std::wstring, size_t> written;
  double last_read = -1e18;
  double recap_at = -1;
  double tab_held_since = -1, last_tab = -1e18;
  int tab_shots = 0;
  // owner: other players' augments from chat lines and the clicked champion's stats box (Nico 2026-11-29)
  double last_chat = -1e18, unit_due = -1, last_unit = -1e18;
  int chat_reads = 0, unit_reads = 0;
  std::string last_chat_text;
  std::string last_reads_line, last_anvil_text;
  Source last_source = Source::None;
  std::string last_fail_note;
  int blank_reads = 0;
  bool blank_noted = false;
  double last_game_time = 0;
  double last_good_at = 0;  // platform clock of the last tick that was a game state
  bool bad_noted = false;
  // owner build: read_conflict flags for the test-case miner (DeepARAM-PC tools/replay/mine.py overlay_flags)
  std::string champ;
  Ids items;
  std::set<std::string> flagged;
  // Nico 2026-11-29: never interfere with the game. Capture only while a screen may be up AND it can't cost him a
  // fight (dead, on the platform at the start, a screen read up now, or just respawned with a round owed), and drop
  // to logging only for the rest of the game when the readers cost too much.
  bool quiet = false;            // logging only (self-check tripped)
  double quiet_at = -1;          // readers' clock when the current quiet began
  double quiet_until = -1;       // a slow-read quiet is lifted then (quietRetry); -1: for the rest of the game
  int quiet_n = 0, resumed = 0;  // quiets this game, and how many were lifted
  double quiet_s = 0;            // seconds spent quiet this game (closed spans)
  double row_since = -1;         // readers' clock of the first tick without his own row (-1: found)
  double row_missing_s = 0;      // seconds this game without his own row (no deaths seen: captures stay off)
  bool row_noted = false;
  double paused_until = -1e18;   // readers' clock: a slow frame read pauses captures until then (slowReadPause)
  std::vector<double> slow_at;   // readers' clock of each slow frame read this game
  double game_time_now = 0;      // last tick's game clock
  double alive_since = -1e18;    // readers' clock when he last respawned
  // health
  uint64_t n_reads = 0, n_failed = 0, n_errors = 0, n_clicks = 0;
  double next_health = 60, cpu_at_health = 0;

  double clock() const { return p->now() - clock0; }

  // ---- logging ----
  std::wstring dir() const { return !game_dir.empty() ? game_dir : opt.log_dir; }
  void write(const wchar_t* file, const std::string& line) {
    std::wstring d = dir();
    if (d.empty()) return;
    std::wstring path = d + L"\\" + file;
    size_t& n = written[path];
    if (n > LOG_CAP) return;
    n += line.size() + 1;
    p->append(path, line);
  }
  void emit(ReaderEvent::Kind k, double t, std::string line, bool reroll = false) {
    write(L"readers.jsonl", line);
    if (cb) {
      try {
        cb(ReaderEvent{k, t, reroll, line});
      } catch (...) {
      }
    }
  }

  // One read_conflict flag in the overlay's flags.jsonl schema ({at, gameId, t, kind, what, champ, augments, items,
  // expected, seen, note}); each (what, expected, seen) once per game. The host writes it to flags.jsonl.
  void flag(const char* what, const Ids& expected, const Ids& seen, const std::string& note) {
    if (!opt.owner || !in_game) return;
    std::string key = std::string(what) + "|" + ids_json(expected) + "|" + ids_json(seen);
    if (!flagged.insert(key).second || flagged.size() > 50) return;
    double at = std::chrono::duration<double>(std::chrono::system_clock::now().time_since_epoch()).count();
    std::string line = "{\"at\":" + num(at) + ",\"gameId\":null,\"t\":" + num(last_game_time) +
                       ",\"kind\":\"read_conflict\",\"what\":" + json::quote(what) +
                       ",\"champ\":" + json::quote(champ) + ",\"augments\":" + ids_json(track.picked) +
                       ",\"items\":" + ids_json(items) + ",\"expected\":" + ids_json(expected) +
                       ",\"seen\":" + ids_json(seen) + ",\"note\":" + json::quote(note) + "}";
    if (cb) {
      try {
        cb(ReaderEvent{ReaderEvent::Kind::Flag, clock(), false, line});
      } catch (...) {
      }
    }
  }

  // ---- tracker events -> host ----
  void publish(double t) {
    auto events = std::move(track.events);
    track.events.clear();
    for (const Event& e : events) {
      std::string pre = "{\"t\":" + num(t) + ",";
      switch (e.kind) {
        case Event::Kind::Offer: {
          // a reroll: the new screen shares cards with the last one (same round)
          bool reroll = false;
          if (!e.cards.empty()) {
            auto rc = track.round_cards();
            size_t shared = 0;
            for (int64_t a : e.cards)
              if (std::find(rc.begin(), rc.end(), a) != rc.end()) ++shared;
            reroll = shared > 0 && shared < e.cards.size() + rc.size() - shared && rc.size() > e.cards.size();
          }
          emit(ReaderEvent::Kind::Offer, t,
               pre + "\"offer\":" + ids_json(e.cards) + ",\"reroll\":" + (reroll ? "true" : "false") +
                   ",\"level\":" + std::to_string(level) + ",\"gt\":" + num(last_game_time) + "}",
               reroll);
          break;
        }
        case Event::Kind::Closed:
          emit(ReaderEvent::Kind::Closed, t,
               pre + "\"closed\":" + ids_json(e.cards) + ",\"pick\":" + (e.pick ? std::to_string(*e.pick) : "null") +
                   ",\"replaced\":" + (e.replaced ? "true" : "false") + ",\"cols\":" + (e.cols ? "true" : "false") +
                   ",\"picked\":" + ids_json(track.picked) + "}");
          break;
        case Event::Kind::Unmark:
          emit(ReaderEvent::Kind::Unmark, t, pre + "\"unmark\":" + std::to_string(e.pick.value_or(0)) + "}");
          // the click looked like a pick but the screen came back: a reroll's card flip, or a misread close
          flag("pick_unmarked", e.pick ? Ids{*e.pick} : Ids{}, track.offer, "mark taken back: the screen reopened");
          break;
        case Event::Kind::Late:
          emit(ReaderEvent::Kind::Late, t, pre + "\"late\":" + std::to_string(e.pick.value_or(0)) + "}");
          break;
        case Event::Kind::Hud:
          emit(ReaderEvent::Kind::Hud, t,
               pre + "\"hud\":" + std::to_string(e.pick.value_or(0)) +
                   ",\"replaced\":" + (e.hud_replaced ? std::to_string(*e.hud_replaced) : "null") +
                   ",\"picked\":" + ids_json(track.picked) + "}");
          // the HUD icon names a different augment than the one marked live
          if (e.hud_replaced)
            flag("hud_vs_pick", Ids{*e.hud_replaced}, e.pick ? Ids{*e.pick} : Ids{}, "HUD icon replaced the marked pick");
          break;
      }
    }
  }

  // ---- game start / end ----
  void start_game(const json::Value& v) {
    in_game = true;
    me = v["activePlayer"]["riotId"].as_str();
    if (me.empty()) me = v["activePlayer"]["summonerName"].as_str();
    level = top = 0;
    dead = was_dead = false;
    anvils = 0;
    anvil_until = -1e18;
    clock0 = p->now();
    ticks = 0;
    track = Tracker();
    hl = HeadlinerDetector();
    hud_seen.reset();
    last_read = -1e18;
    recap_at = -1;
    tab_held_since = -1;
    last_tab = -1e18;
    tab_shots = 0;
    last_chat = last_unit = -1e18;
    unit_due = -1;
    chat_reads = unit_reads = 0;
    last_chat_text.clear();
    last_reads_line.clear();
    last_anvil_text.clear();
    blank_reads = 0;
    blank_noted = false;
    n_reads = n_failed = n_errors = n_clicks = 0;
    quiet = false;
    quiet_at = quiet_until = -1;
    quiet_n = resumed = 0;
    quiet_s = 0;
    row_since = -1;
    row_missing_s = 0;
    row_noted = false;
    paused_until = -1e18;
    slow_at.clear();
    alive_since = -1e18;
    next_health = 60;
    cpu_at_health = p->cpu_seconds();
    written.clear();
    flagged.clear();
    bad_noted = false;
    items.clear();
    champ.clear();
    settings = p->league_settings();
    GameWindow gw;
    bool have = p->game_window(&gw);
    std::string line = "{\"t\":0,\"game\":\"start\",\"gt\":" + num(v["gameData"]["gameTime"].as_num()) +
                       ",\"window\":" +
                       (have ? "[" + std::to_string(gw.w) + "," + std::to_string(gw.h) + "]" : std::string("null")) +
                       ",\"cfg\":{\"found\":" + (settings.found ? "true" : "false") +
                       ",\"w\":" + std::to_string(settings.width) + ",\"h\":" + std::to_string(settings.height) +
                       ",\"mode\":" + std::to_string(settings.window_mode) + ",\"hud\":" + num(settings.hud_scale) +
                       ",\"locale\":" + json::quote(settings.locale) + "}}";
    emit(ReaderEvent::Kind::Game, 0, line);
    if (settings.window_mode == 0)
      emit(ReaderEvent::Kind::Capture, 0,
           "{\"t\":0,\"notice\":\"League is in Fullscreen; Borderless or Windowed reads more reliably\"}");
  }

  void end_game(double t) {
    if (!in_game) return;
    in_game = false;
    p->capture_wanted(false);
    emit(ReaderEvent::Kind::Game, t,
         "{\"t\":" + num(t) + ",\"game\":\"end\",\"picked\":" + ids_json(track.picked) +
             ",\"rounds\":" + std::to_string(track.rounds) + ",\"reads\":" + std::to_string(n_reads) +
             ",\"failed\":" + std::to_string(n_failed) + ",\"errors\":" + std::to_string(n_errors) +
             // why a round could go unseen (Nico 2026-12-19): time quiet, quiets and retries, time without his row
             ",\"quiet_s\":" + num(quiet_s + (quiet ? t - quiet_at : 0)) + ",\"quiet_n\":" + std::to_string(quiet_n) +
             ",\"resumed\":" + std::to_string(resumed) +
             ",\"row_missing_s\":" + num(row_missing_s + (row_since >= 0 ? t - row_since : 0)) + "}");
  }

  // ---- one Live Client Data tick (ingame.rs tick) ----
  void tick(const std::string& text) {
    if (text.empty()) {  // the host says the game is over
      std::lock_guard<std::mutex> g(m);
      if (in_game) end_game(clock());
      return;
    }
    bool ok = false;
    json::Value v = json::parse(text, &ok);
    std::string mode = v["gameData"]["gameMode"].as_str();
    if (!ok || mode.empty()) {
      // not a game state (an error body while League loads or changes screens, or a cut-off answer): ignore it. Only
      // a long run of them ends a game (2026-11-30: one such answer 104 s in split a game in two)
      std::lock_guard<std::mutex> g(m);
      if (in_game) {
        double now = p->now();
        if (!bad_noted) {
          bad_noted = true;
          emit(ReaderEvent::Kind::Game, clock(),
               "{\"t\":" + num(clock()) + ",\"ignored\":" + json::quote(text.substr(0, 120)) + "}");
        }
        if (now - last_good_at > BAD_LIVE_END) end_game(clock());
      }
      return;
    }
    if (mode != MAYHEM_MODE) {
      std::lock_guard<std::mutex> g(m);
      if (in_game) end_game(clock());
      return;
    }
    double game_time = v["gameData"]["gameTime"].as_num();
    {
      std::lock_guard<std::mutex> g(m);
      // a new game (the clock went back a lot) while one was running: end the old one first
      if (in_game && game_time + 30 < last_game_time) end_game(clock());
      if (!in_game) start_game(v);
      last_game_time = game_time;
      last_good_at = p->now();
    }
    {
      // noPlayerRow: a game started on its loading screen can answer before the active player has a name, and an
      // empty name never finds his row, so no death was ever seen and captures stopped after the first 90 s (2 of the
      // 6 shadow games that missed rounds 12-12..12-18, both started at game time 0). Ask again on every tick.
      std::lock_guard<std::mutex> g(m);
      if (me.empty()) {
        me = v["activePlayer"]["riotId"].as_str();
        if (me.empty()) me = v["activePlayer"]["summonerName"].as_str();
      }
    }
    const json::Value* row = nullptr;
    uint64_t top_lvl = 0;
    for (const auto& pl : v["allPlayers"].arr) {
      top_lvl = std::max<uint64_t>(top_lvl, static_cast<uint64_t>(pl["level"].as_num()));
      if (!row && !me.empty() && (pl["riotId"].as_str() == me || pl["summonerName"].as_str() == me)) row = &pl;
    }
    uint64_t lvl = row ? static_cast<uint64_t>((*row)["level"].as_num()) : 0;
    if (!lvl) lvl = static_cast<uint64_t>(v["activePlayer"]["level"].as_num());
    bool is_dead = row ? (*row)["isDead"].as_bool() : false;
    size_t anv = 0;
    if (row)
      for (const auto& it : (*row)["items"].arr)
        if (it["itemID"].as_int() == ANVIL_ITEM) ++anv;

    bool look_strip, check_hud;
    Ids cards;
    {
      std::lock_guard<std::mutex> g(m);
      ticks += 1;
      double now0 = clock();
      look_strip = hl.name == nullptr && ticks % 3 == 1 && may_capture(now0);
      cards = track.round_cards();
      bool pentakill = hl.name && std::strcmp(hl.name, "Pentakill") == 0;
      check_hud = ticks % 3 == 2 && track.offer.empty() && !cards.empty() && !pentakill && may_capture(now0);
    }
    // the HUD strip until the headliner is known (its announcement, or its own panel)
    std::vector<std::string> strip;
    if (look_strip) read_strip(&strip);
    // the HUD's augment icons: confirms the round's pick or catches one the cards missed
    std::optional<std::pair<size_t, std::optional<std::pair<size_t, int64_t>>>> shown;
    if (check_hud) shown = read_hud(cards);

    std::lock_guard<std::mutex> g(m);
    double now = clock();
    if (row && row_since >= 0) {
      row_missing_s += now - row_since;
      row_since = -1;
    } else if (!row && row_since < 0) {
      row_since = now;
    }
    if (!row && !row_noted && row_missing_s + (row_since >= 0 ? now - row_since : 0) >= NO_ROW_NOTE_S) {
      row_noted = true;
      emit(ReaderEvent::Kind::Health, now,
           "{\"t\":" + num(now) + ",\"no_player_row\":" + json::quote(me.empty() ? "no name yet" : "name not in the list") +
               "}");
    }
    maybe_resume(now);
    level = lvl;
    if (was_dead && !is_dead) alive_since = now;
    dead = is_dead;
    game_time_now = game_time;
    if (dead && !was_dead) recap_at = now + 1.5;  // the death recap opens on death
    was_dead = dead;
    const char* was = hl.name;
    hl.top_level(top_lvl);
    if (!strip.empty() && game_time >= ANNOUNCE_FROM) hl.lines(strip);
    if (hl.name != was)
      emit(ReaderEvent::Kind::Headliner, now,
           "{\"t\":" + num(now) + ",\"headliner\":[" + json::quote(hl.name) + "," + json::quote(hl.how) + "]}");
    if (anv > anvils) {
      anvil_until = now + 20.0;
      emit(ReaderEvent::Kind::Anvil, now, "{\"t\":" + num(now) + ",\"anvil\":" + std::to_string(anv) + "}");
    }
    anvils = std::max(anvils, anv);
    if (row) {
      champ = (*row)["championName"].as_str();
      items.clear();
      for (const auto& it : (*row)["items"].arr) items.push_back(it["itemID"].as_int());
    }
    if (shown) {
      auto [filled, pick] = *shown;
      if (hud_seen != pick || pick)
        write(L"hud.jsonl", "{\"t\":" + num(now) + ",\"hud\":" + std::to_string(filled) + ",\"shows\":" +
                                (pick ? std::to_string(pick->second) : "null") + ",\"round\":" + ids_json(cards) + "}");
      // a pick is marked from the HUD only when two checks in a row agree, and only at the calibrated HUD scale
      if (pick && hud_seen == pick && hud_factor() == 1.0) track.hud(pick->first, pick->second);
      hud_seen = pick;
    }
    GameWindow gw;
    double width = p->game_window(&gw) ? gw.w : 1920.0;
    track.game(now, game_time, static_cast<uint32_t>(level), dead, hl.for_tracker(), width);
    publish(now);
    cv.notify_all();
  }

  // HUD scale factor for the icon grid: 1.0 at GlobalScale 1.0 (calibrated); other scales are untested.
  double hud_factor() const {
    if (!settings.found || settings.hud_scale < 0 || std::abs(settings.hud_scale - 1.0) < 1e-3) return 1.0;
    return 0.0;  // unknown mapping: read for the logs at 1.0 geometry, never act
  }

  // Whether a capture may run now (under m): never in play. Dead (the shop is open), the game's first 90 s (on the
  // platform with the start screen), a screen read up right now, or the first 15 s after a respawn with a round owed
  // (a screen opened on the platform). Off for the rest of the game once the self-check tripped.
  bool may_capture(double now) const {
    if (quiet || !in_game || now < paused_until) return false;
    return dead || game_time_now < 90.0 || !track.offer.empty() || (track.owed > 0 && now - alive_since < 15.0);
  }

  void go_quiet(double now, const std::string& why, bool may_retry = false) {
    if (quiet) {
      // a permanent reason (the CPU limit) during a retryable quiet: no retry, the quiet holds for the rest of the game
      if (!may_retry && quiet_until >= 0) {
        quiet_until = -1;
        emit(ReaderEvent::Kind::Health, now, "{\"t\":" + num(now) + ",\"quiet\":" + json::quote(why) + "}");
      }
      return;
    }
    quiet = true;
    quiet_at = now;
    ++quiet_n;
    quiet_until = may_retry && resumed < QUIET_RETRIES ? now + QUIET_RETRY_S : -1;
    p->capture_wanted(false);
    emit(ReaderEvent::Kind::Health, now,
         "{\"t\":" + num(now) + ",\"quiet\":" + json::quote(why) +
             (quiet_until >= 0 ? ",\"retry_in_s\":" + num(QUIET_RETRY_S) : std::string()) + "}");
  }

  // quietRetry: a slow-read quiet whose wait is over reads again (under m)
  void maybe_resume(double now) {
    if (!quiet || quiet_until < 0 || now < quiet_until) return;
    quiet = false;
    quiet_s += now - quiet_at;
    quiet_at = quiet_until = -1;
    ++resumed;
    slow_at.clear();
    emit(ReaderEvent::Kind::Health, now, "{\"t\":" + num(now) + ",\"resume\":\"quiet lifted, reading again\"}");
  }

  bool capture_client(Rect r, int out_w, int out_h, Picture* pic) {
    {
      std::lock_guard<std::mutex> g(m);
      if (!may_capture(clock())) return false;
    }
    double t0 = p->now();
    bool ok = false;
    pic->waited = 0;
    try {
      ok = p->capture(r.x, r.y, r.w, r.h, out_w, out_h, pic);
    } catch (...) {
      ok = false;
    }
    double took = p->now() - t0;
    // the work of a read, without one-off setup and idle waits (logged on their own), also when the read failed
    double work = took - pic->waited;
    if (work > 0.050) {
      // slowReadPause (2026-12-07): a slow read pauses captures; the third within 5 minutes sends the readers to
      // logging only for the rest of the game. Before, the first one did (12 of 14 games quiet, most in their first
      // seconds, from one 69-157 ms read). 2026-12-11: 5 s, not 60, and no pause while cards are up: the 60 s pause cost
      // a whole round in 9 of 14 games (Leona 5696540167 R1, Taliyah 5696531013 R2), from one 79-142 ms capture whose
      // next read took 3-5 ms. A slow read on a card screen still counts toward the 3.
      std::lock_guard<std::mutex> g(m);
      const double now = clock();
      slow_at.erase(std::remove_if(slow_at.begin(), slow_at.end(), [&](double x) { return now - x > 300.0; }), slow_at.end());
      slow_at.push_back(now);
      const std::string why = "a frame read took " + num(work * 1000) + " ms (limit 50)";
      if (slow_at.size() >= 3) {
        go_quiet(now, why + ", 3 within 5 minutes", true);
      } else {
        const double for_s = track.offer.empty() ? SLOW_PAUSE_S : 0.0;
        paused_until = now + for_s;
        emit(ReaderEvent::Kind::Health, now, "{\"t\":" + num(now) + ",\"pause\":" + json::quote(why) + ",\"for_s\":" + num(for_s) + "}");
      }
    }
    if (!ok) {
      ++n_failed;
      std::string why = p->capture_note();
      std::lock_guard<std::mutex> g(m);
      if (why != last_fail_note) {
        last_fail_note = why;
        double t = clock();
        emit(ReaderEvent::Kind::Capture, t, "{\"t\":" + num(t) + ",\"failed\":" + json::quote(why) + "}");
      }
      return false;
    }
    if (pic->waited > 0.005) {
      std::lock_guard<std::mutex> g(m);
      double t = clock();
      emit(ReaderEvent::Kind::Capture, t,
           "{\"t\":" + num(t) + ",\"setup_ms\":" + num(pic->waited * 1000) + ",\"read_ms\":" + num(work * 1000) + "}");
    }
    {
      std::lock_guard<std::mutex> g(m);
      last_fail_note.clear();
    }
    if (pic->source != last_source) {
      double t = clock();
      emit(ReaderEvent::Kind::Capture, t,
           "{\"t\":" + num(t) + ",\"source\":\"" + source_name(pic->source) + "\",\"was\":\"" +
               source_name(last_source) + "\"}");
      last_source = pic->source;
    }
    return true;
  }

  void read_strip(std::vector<std::string>* out) {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized) return;
    Rect r = hud_area(0, 0, gw.w, gw.h);
    Picture pic;
    if (!capture_client(r, 0, 0, &pic)) return;
    std::vector<Line> lines;
    if (p->ocr(pic, &lines))
      for (auto& l : lines) out->push_back(l.text);
  }

  std::optional<std::pair<size_t, std::optional<std::pair<size_t, int64_t>>>> read_hud(const Ids& cards) {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized || gw.w < 640) return std::nullopt;
    // one capture around the 3x2 grid, cut into the six squares
    hud::Square sq[6];
    int x0 = 1 << 30, y0 = 1 << 30, x1 = -(1 << 30), y1 = -(1 << 30);
    for (size_t k = 0; k < 6; ++k) {
      sq[k] = hud::slot_square(gw.w, gw.h, k);
      x0 = std::min(x0, sq[k].left);
      y0 = std::min(y0, sq[k].top);
      x1 = std::max(x1, sq[k].left + sq[k].side);
      y1 = std::max(y1, sq[k].top + sq[k].side);
    }
    Picture pic;
    if (!capture_client(Rect{x0, y0, x1 - x0, y1 - y0}, 0, 0, &pic)) return std::nullopt;
    if (pic.w != x1 - x0 || pic.h != y1 - y0) return std::nullopt;
    std::vector<hud::Vec> slots;
    for (size_t k = 0; k < 6; ++k) {
      int s = sq[k].side;
      std::vector<uint8_t> px(static_cast<size_t>(s) * s * 4);
      for (int yy = 0; yy < s; ++yy) {
        const uint8_t* src = pic.bgra.data() + ((static_cast<size_t>(sq[k].top - y0 + yy) * pic.w) + (sq[k].left - x0)) * 4;
        std::memcpy(px.data() + static_cast<size_t>(yy) * s * 4, src, static_cast<size_t>(s) * 4);
      }
      slots.push_back(hud::thumb(px.data(), px.size(), s));
    }
    size_t filled = 0;
    while (filled < slots.size() && hud::filled(slots[filled])) ++filled;
    return std::make_pair(filled, hud::last_pick(slots, cards));
  }

  // ---- one read of the card area (ingame.rs scan) ----
  void scan() {
    GameWindow gw;
    std::optional<Read> read;
    std::vector<std::string> texts;
    bool have_window = p->game_window(&gw) && !gw.minimized && gw.w >= 64 && gw.h >= 64;
    Source src = Source::None;
    if (have_window) {
      Rect r = card_area(0, 0, gw.w, gw.h);
      int pw = r.w, ph = r.h;
      while (pw > 2000) pw /= 2, ph /= 2;
      Picture pic;
      if (capture_client(r, pw == r.w ? 0 : pw, pw == r.w ? 0 : ph, &pic)) {
        ++n_reads;
        src = pic.source;
        Read rd;
        if (is_blank(pic.bgra.data(), pic.bgra.size())) {
          rd.blank = true;
          if (++blank_reads >= 20 && !blank_noted) {
            blank_noted = true;
            double t = clock();
            emit(ReaderEvent::Kind::Capture, t,
                 "{\"t\":" + num(t) + ",\"notice\":\"20 blank reads: switch League to Borderless\"}");
          }
          read = rd;
        } else {
          std::vector<Line> lines;
          if (p->ocr(pic, &lines)) {
            double scale = static_cast<double>(r.w) / pic.w;
            for (auto& l : lines) {
              l.x = gw.x + r.x + l.x * scale;
              l.y = gw.y + r.y + l.y * scale;
              l.w *= scale;
              l.h *= scale;
              texts.push_back(l.text);
            }
            auto cards = check_four(match_offer_at(lines, names));
            for (auto& c : cards) {
              rd.ids.push_back(c.first);
              rd.xs.push_back(c.second);
            }
            // a frame League composed a while ago (minimized, or a PrintWindow copy) may be stale: it can open or
            // change a screen, never close one
            rd.from_window = pic.source == Source::PrintWindow || (pic.source == Source::Wgc && pic.age > 1.0);
            read = rd;
          } else {
            ++n_failed;
          }
        }
      }
    }
    std::optional<std::pair<double, double>> cursor;
    int cx, cy;
    if (have_window && p->pointer(&cx, &cy)) cursor = std::make_pair(double(cx), double(cy - gw.y) / std::max(1, gw.h));

    std::lock_guard<std::mutex> g(m);
    double now = clock();
    last_read = now;
    const char* was = hl.name;
    if (read) hl.cards(read->ids);
    if (read && track.window && game_time_now >= ANNOUNCE_FROM) hl.lines(texts);
    if (hl.name != was)
      emit(ReaderEvent::Kind::Headliner, now,
           "{\"t\":" + num(now) + ",\"headliner\":[" + json::quote(hl.name) + "," + json::quote(hl.how) + "]}");
    track.read(now, read, cursor);
    // reads.jsonl: every read that differs from the last (the miner's shape plus the capture source)
    std::string body = read ? "\"ids\":" + ids_json(read->ids) + ",\"xs\":" + xs_json(read->xs) +
                                  ",\"from_window\":" + (read->from_window ? "true" : "false") +
                                  ",\"blank\":" + (read->blank ? "true" : "false")
                            : std::string("\"read\":null");
    std::string key = body + ids_json(track.offer);
    if (key != last_reads_line) {
      last_reads_line = key;
      write(L"reads.jsonl", "{\"t\":" + num(now) + ",\"gt\":" + num(last_game_time) + ",\"lvl\":" +
                                std::to_string(level) + "," + body + ",\"src\":\"" + source_name(src) +
                                "\",\"n\":" + std::to_string(texts.size()) + ",\"offer\":" + ids_json(track.offer) +
                                ",\"window\":" + (track.window ? "true" : "false") + "}");
    }
    // a Stat Anvil (or Transmute) just bought: its choice text, to learn the layout (shadow)
    if (now < anvil_until && track.offer.empty() && !texts.empty()) {
      std::string t = strs_json(texts);
      if (t != last_anvil_text) {
        last_anvil_text = t;
        emit(ReaderEvent::Kind::Anvil, now, "{\"t\":" + num(now) + ",\"anvil_lines\":" + t + "}");
      }
    }
    publish(now);
  }

  // ---- the death recap's text (shadow: layout to be learned) ----
  void read_recap() {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized) return;
    Rect r{gw.w / 5, gw.h / 6, gw.w * 3 / 5, gw.h * 2 / 3};
    Picture pic;
    if (!capture_client(r, 0, 0, &pic)) return;
    std::vector<Line> lines;
    if (!p->ocr(pic, &lines)) return;
    std::vector<std::string> texts;
    for (auto& l : lines) texts.push_back(l.text);
    std::lock_guard<std::mutex> g(m);
    double now = clock();
    emit(ReaderEvent::Kind::Recap, now, "{\"t\":" + num(now) + ",\"recap_lines\":" + strs_json(texts, 80) + "}");
  }

  // ---- the Tab scoreboard's augment icons (owner build; shadow) ----
  // Measured on NicoPC tab.png (1920x1200, HUD 100%): a 3x2 icon grid per player beside each team's table.
  void read_scoreboard() {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized || gw.w < 640) return;
    static const double COLS[2][3] = {{0.1177, 0.1352, 0.1529}, {0.8471, 0.8643, 0.8815}};
    static const double ROWS[5] = {0.3063, 0.3746, 0.4438, 0.5129, 0.5829};
    const double ROW2 = 0.0296, SIDE = 0.0130;  // second grid row below; inner square of a 30 px cell
    int side = std::max(12, static_cast<int>(std::lround(SIDE * gw.w)));
    std::string out = "[";
    bool first = true;
    for (int team = 0; team < 2; ++team) {
      int x0 = static_cast<int>(COLS[team][0] * gw.w) - side, x1 = static_cast<int>(COLS[team][2] * gw.w) + side;
      int y0 = static_cast<int>(ROWS[0] * gw.h) - side, y1 = static_cast<int>((ROWS[4] + ROW2) * gw.h) + side;
      Picture pic;
      if (!capture_client(Rect{x0, y0, x1 - x0, y1 - y0}, 0, 0, &pic)) return;
      if (pic.w != x1 - x0 || pic.h != y1 - y0) return;
      for (int pl = 0; pl < 5; ++pl) {
        std::string cells = "[";
        for (int k = 0; k < 6; ++k) {
          double cxf = COLS[team][k % 3], cyf = ROWS[pl] + (k / 3) * ROW2;
          int l = static_cast<int>(std::lround(cxf * gw.w - side / 2.0)) - x0;
          int t = static_cast<int>(std::lround(cyf * gw.h - side / 2.0)) - y0;
          if (l < 0 || t < 0 || l + side > pic.w || t + side > pic.h) continue;
          std::vector<uint8_t> px(static_cast<size_t>(side) * side * 4);
          for (int yy = 0; yy < side; ++yy)
            std::memcpy(px.data() + static_cast<size_t>(yy) * side * 4,
                        pic.bgra.data() + (static_cast<size_t>(t + yy) * pic.w + l) * 4, static_cast<size_t>(side) * 4);
          hud::Vec v = hud::thumb(px.data(), px.size(), side);
          if (!hud::filled(v)) break;
          // best three icons over the whole library (no candidates on the scoreboard): scored offline vs post-game
          auto r = hud::rank(v, hud::icon_ids());
          if (cells.size() > 1) cells += ',';
          cells += "[";
          for (size_t q = 0; q < 3 && q < r.size(); ++q) {
            if (q) cells += ',';
            cells += "[" + std::to_string(r[q].second) + "," + num(r[q].first) + "]";
          }
          cells += "]";
        }
        cells += "]";
        if (!first) out += ',';
        first = false;
        out += "{\"side\":" + std::to_string(team) + ",\"row\":" + std::to_string(pl) + ",\"cells\":" + cells + "}";
      }
    }
    out += "]";
    std::lock_guard<std::mutex> g(m);
    double now = clock();
    emit(ReaderEvent::Kind::Scoreboard, now, "{\"t\":" + num(now) + ",\"scoreboard\":" + out + "}");
  }

  void health(double now) {
    double cpu = p->cpu_seconds();
    // self-check: the process's CPU over the last minute past 2% of the PC -> logging only for the rest of the game
    unsigned cores = std::max(1u, std::thread::hardware_concurrency());
    double share = (cpu - cpu_at_health) / (60.0 * cores);
    if (share > 0.02) go_quiet(now, "CPU " + num(share * 100) + "% of the PC over a minute (limit 2%)");
    emit(ReaderEvent::Kind::Health, now,
         "{\"t\":" + num(now) + ",\"health\":{\"reads\":" + std::to_string(n_reads) +
             ",\"failed\":" + std::to_string(n_failed) + ",\"errors\":" + std::to_string(n_errors) +
             ",\"clicks\":" + std::to_string(n_clicks) + ",\"source\":\"" + source_name(last_source) +
             "\",\"cpu_s\":" + num(cpu - cpu_at_health) + ",\"quiet\":" + (quiet ? "true" : "false") + "}}");
    cpu_at_health = cpu;
  }

  // ---- threads ----
  void reader_loop(uint64_t gen) {
    p->lower_priority();
    p->thread_init();
    try {
      std::string got = p->prepare();
      if (!got.empty()) {
        std::lock_guard<std::mutex> g(m);
        double t = in_game ? clock() : 0;
        emit(ReaderEvent::Kind::Capture, t, "{\"t\":" + num(t) + ",\"prepare\":" + got + "}");
      }
    } catch (...) {
    }
    double backoff = 0.25;
    while (running && generation == gen) {
      beat = p->now();
      try {
        std::string live;
        {
          std::unique_lock<std::mutex> g(m);
          if (!live_queue.empty()) {
            live = std::move(live_queue.back());  // only the newest tick matters
            live_queue.clear();
          }
        }
        if (!live.empty()) tick(live);
        bool ingame, want, heartbeat, recap_due, chat_due = false, unit_now = false;
        double nap;
        {
          std::lock_guard<std::mutex> g(m);
          ingame = in_game;
          double now = ingame ? clock() : 0;
          if (ingame) maybe_resume(now);
          bool may = may_capture(now);
          want = may && (track.window || now < anvil_until);
          // the 10 s heartbeat read only while it can't cost anything (dead): catches a screen nothing announced
          heartbeat = may && dead && !want && now - last_read >= HEARTBEAT_READ;
          recap_due = ingame && recap_at >= 0 && now >= recap_at;
          if (recap_due) recap_at = -1;
          // window capture reads League covered too, so the in-front cadence holds alt-tabbed
          nap = ingame ? track.nap(now, true) : 1.0;
          if (ingame && now >= next_health) {
            next_health = now + 60;
            health(now);
          }
          if (ingame && !may) recap_due = false;
          // owner, dead only (never in play): the chat box every 5 s, a clicked champion's stats box once per click
          if (ingame && opt.owner && may && dead && !want) {
            chat_due = now - last_chat >= CHAT_EVERY && chat_reads < CHAT_MAX;
            if (chat_due) {
              last_chat = now;
              ++chat_reads;
            }
            unit_now = unit_due >= 0 && now >= unit_due;
            if (unit_now) unit_due = -1;
          }
          if (!dead) unit_due = -1;
        }
        p->capture_wanted(want || heartbeat || recap_due || chat_due || unit_now);
        if (want || heartbeat) scan();
        if (recap_due) read_recap();
        if (chat_due) read_chat();
        if (unit_now) read_unit();
        if (ingame && opt.owner && dead) scoreboard_check();  // Tab while dead only (Nico: never in play)
        backoff = 0.25;
        if (want) {
          p->sleep(nap);
        } else {
          std::unique_lock<std::mutex> g(m);
          cv.wait_for(g, std::chrono::milliseconds(ingame ? 200 : 1000),
                      [&] { return !live_queue.empty() || !running; });
        }
      } catch (...) {
        // never give up: count it, back off (max 5 s), drop the capture session and go on
        ++n_errors;
        try {
          p->capture_reset();
        } catch (...) {
        }
        {
          std::lock_guard<std::mutex> g(m);
          double t = in_game ? clock() : 0;
          emit(ReaderEvent::Kind::Capture, t, "{\"t\":" + num(t) + ",\"error\":\"reader step failed; retrying\"}");
        }
        p->sleep(backoff);
        backoff = std::min(5.0, backoff * 2);
      }
    }
  }

  // Augments a free text line names: a normalised name (6+ bytes) inside the normalised line, or the whole line
  // close to one name. For chat and the stats box, where names sit among other words.
  Ids names_in(const std::string& text) const {
    Ids out;
    std::string n = norm(text);
    for (const auto& [id, name] : names)
      if (name.size() >= 6 && n.find(name) != std::string::npos && std::find(out.begin(), out.end(), id) == out.end())
        out.push_back(id);
    return out;
  }
  std::string lines_with_names(const std::vector<Line>& lines, Ids* all) const {
    std::string out = "[";
    size_t k = 0;
    for (const auto& l : lines) {
      Ids ids = names_in(l.text);
      for (int64_t a : ids)
        if (std::find(all->begin(), all->end(), a) == all->end()) all->push_back(a);
      if (k >= 40) continue;
      out += std::string(k++ ? "," : "") + "[" + json::quote(l.text.substr(0, 160)) + "," + ids_json(ids) + "]";
    }
    return out + "]";
  }

  // Chat box (lower left): a line naming an augment, such as an augment ping. Logged only when the text changed.
  void read_chat() {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized) return;
    Rect r{0, gw.h * 55 / 100, gw.w * 32 / 100, gw.h * 30 / 100};
    Picture pic;
    if (!capture_client(r, 0, 0, &pic)) return;
    std::vector<Line> lines;
    if (!p->ocr(pic, &lines)) return;
    std::string joined;
    for (auto& l : lines) joined += l.text + "\n";
    std::lock_guard<std::mutex> g(m);
    if (joined == last_chat_text) return;
    last_chat_text = joined;
    Ids all;
    std::string ls = lines_with_names(lines, &all);
    if (all.empty()) return;  // only lines that name an augment are kept
    double now = clock();
    emit(ReaderEvent::Kind::Chat, now,
         "{\"t\":" + num(now) + ",\"gt\":" + num(last_game_time) + ",\"chat\":" + ls + ",\"augments\":" + ids_json(all) + "}");
  }

  // A champion he left-clicked shows a stats box (upper left). OCR it once, log any augment names with the time.
  void read_unit() {
    GameWindow gw;
    if (!p->game_window(&gw) || gw.minimized) return;
    Rect r{0, 0, gw.w * 30 / 100, gw.h * 35 / 100};
    Picture pic;
    if (!capture_client(r, 0, 0, &pic)) return;
    std::vector<Line> lines;
    if (!p->ocr(pic, &lines)) return;
    std::lock_guard<std::mutex> g(m);
    Ids all;
    std::string ls = lines_with_names(lines, &all);
    double now = clock();
    emit(ReaderEvent::Kind::Unit, now,
         "{\"t\":" + num(now) + ",\"gt\":" + num(last_game_time) + ",\"unit\":" + ls + ",\"augments\":" + ids_json(all) + "}");
  }

  void scoreboard_check() {
    bool down = false;
    GameWindow gw;
    if (p->game_window(&gw) && gw.in_front) down = p->key_down(VK_TAB_);
    double now;
    {
      std::lock_guard<std::mutex> g(m);
      now = clock();
      if (!down) {
        tab_held_since = -1;
        return;
      }
      if (tab_held_since < 0) tab_held_since = now;
      if (now - tab_held_since < 0.4 || now - last_tab < 15.0 || tab_shots >= 40) return;
      last_tab = now;
      ++tab_shots;
    }
    read_scoreboard();
  }

  void click_loop(uint64_t gen) {
    p->lower_priority();
    Button button;
    bool fresh_watch = true;
    while (running && generation == gen) {
      try {
        bool watching;
        {
          // nothing polled while no screen can be up: wait for a tick to change that
          std::unique_lock<std::mutex> g(m);
          auto is_watching = [&] {
            return !running || (in_game && !quiet && (track.window || !track.offer.empty() || (opt.owner && dead)) &&
                                may_capture(clock()));
          };
          if (!is_watching()) {
            cv.wait_for(g, std::chrono::milliseconds(1000), is_watching);
            fresh_watch = true;
            continue;
          }
          watching = true;
        }
        if (fresh_watch) {
          // throw away the button's "pressed since" bit from before watching started (an old press never counts)
          bool d0, s0;
          int x0, y0;
          p->mouse(&d0, &s0, &x0, &y0);
          button.sample(d0, false);
          fresh_watch = false;
          p->sleep(CLICK_EVERY);
          continue;
        }
        bool down = false, since = false;
        int sx = 0, sy = 0;
        if (!p->mouse(&down, &since, &sx, &sy)) {
          p->sleep(1.0);
          continue;
        }
        // every sample goes through the button, so a press made while no screen could be up never counts later
        bool clicked = button.sample(down, since);
        (void)watching;
        GameWindow gw;
        if (clicked && p->game_window(&gw) && (gw.in_front || p->point_on_league(sx, sy))) click_at(sx, sy, gw);
        p->sleep(CLICK_EVERY);
      } catch (...) {
        ++n_errors;
        p->sleep(0.5);
      }
    }
  }

  void click_at(int sx, int sy, const GameWindow& gw) {
    double x = sx, y = double(sy - gw.y) / std::max(1, gw.h);
    std::lock_guard<std::mutex> g(m);
    if (!in_game) return;
    double now = clock();
    ++n_clicks;
    write(L"clicks.jsonl", "{\"t\":" + num(now) + ",\"click\":[" + num(x) + "," + num(y) + "]}");
    // the tracker only gets clicks made while a screen may be up (as before); the rest only feed the stats box read
    if (track.window || !track.offer.empty()) {
      track.click(now, x, y);
      publish(now);
    }
    // owner: a click while dead with no screen up may select a champion; read its stats box just after
    if (opt.owner && dead && track.offer.empty() && now - last_unit >= UNIT_GAP && unit_reads < UNIT_MAX) {
      last_unit = now;
      ++unit_reads;
      unit_due = now + 0.3;
    }
  }

  // A reader thread's body: an exception that gets out (2026-12-03: a new build left with no crash, no WER and no
  // exit line, about 4 s after start) is logged and ends that thread only, never the overlay.
  void guarded(const char* name, const std::function<void()>& body) {
    try {
      body();
    } catch (const std::exception& e) {
      thread_died(name, e.what());
    } catch (...) {
      thread_died(name, "unknown exception");
    }
  }
  void thread_died(const char* name, const std::string& what) {
    try {
      std::lock_guard<std::mutex> g(m);
      ++n_errors;
      double t = in_game ? clock() : 0;
      emit(ReaderEvent::Kind::Capture, t,
           "{\"t\":" + num(t) + ",\"thread_died\":\"" + name + "\",\"what\":" + json::quote(what) + "}");
    } catch (...) {
    }
  }

  void watchdog_loop() {
    while (running) {
      p->sleep(2.0);
      double age = p->now() - beat.load();
      if (running && age > 30.0) {
        // the reader is stuck (a capture or OCR call that never returns): start a fresh reader; the old thread exits
        // by itself if it ever comes back (generation changed)
        uint64_t gen = ++generation;
        beat = p->now();
        {
          std::lock_guard<std::mutex> g(m);
          ++n_errors;
          double t = in_game ? clock() : 0;
          emit(ReaderEvent::Kind::Capture, t,
               "{\"t\":" + num(t) + ",\"watchdog\":\"reader stalled " + num(age) + " s; restarted\"}");
        }
        try {
          p->capture_reset();
        } catch (...) {
        }
        auto self = shared_from_this();
        std::thread([self, gen] { self->guarded("reader", [&] { self->reader_loop(gen); }); }).detach();
        std::thread([self, gen] { self->guarded("click", [&] { self->click_loop(gen); }); }).detach();
      }
    }
  }
};

Readers::Readers(Options options, Callback callback) : Readers(std::move(options), std::move(callback), make_platform()) {}

Readers::Readers(Options options, Callback callback, std::unique_ptr<Platform> platform) : impl_(nullptr) {
  auto impl = std::make_shared<Impl>();
  impl->opt = std::move(options);
  impl->cb = std::move(callback);
  impl->p = std::move(platform);
  impl->names = names_from_json(impl->opt.names_json);
  if (!impl->opt.localized_names_json.empty()) add_names_json(impl->names, impl->opt.localized_names_json);
  holder_ = impl;
  impl_ = impl.get();
}

Readers::~Readers() { stop(); }

void Readers::start() {
  auto self = holder_;
  if (self->running.exchange(true)) return;
  uint64_t gen = self->generation;
  self->beat = self->p->now();
  self->threads.emplace_back([self, gen] { self->guarded("reader", [&] { self->reader_loop(gen); }); });
  self->threads.emplace_back([self, gen] { self->guarded("click", [&] { self->click_loop(gen); }); });
  self->threads.emplace_back([self] { self->guarded("watchdog", [&] { self->watchdog_loop(); }); });
}

void Readers::stop() {
  auto self = holder_;
  if (!self || !self->running.exchange(false)) return;
  self->cv.notify_all();
  for (auto& t : self->threads)
    if (t.joinable()) t.join();
  self->threads.clear();
  std::lock_guard<std::mutex> g(self->m);
  if (self->in_game) self->end_game(self->clock());
  try {
    self->p->capture_wanted(false);
  } catch (...) {
  }
}

void Readers::on_live(std::string_view allgamedata_json) {
  if (allgamedata_json.empty()) {
    // the game is over: end it here, now, so its end line lands in this game's folder before the host moves on
    // (2026-11-30: handled on the reader thread, the end was written after set_game_dir(L"") and lost)
    impl_->tick(std::string());
    return;
  }
  {
    std::lock_guard<std::mutex> g(impl_->m);
    impl_->live_queue.emplace_back(allgamedata_json);
    if (impl_->live_queue.size() > 4) impl_->live_queue.pop_front();
  }
  impl_->cv.notify_all();
  if (!impl_->running) {
    // no threads (tests, replays): handle it here
    std::string s = std::move(impl_->live_queue.back());
    impl_->live_queue.clear();
    impl_->tick(s);
  }
}

void Readers::on_eog(const std::vector<int64_t>& augments) {
  std::lock_guard<std::mutex> g(impl_->m);
  double t = impl_->in_game || impl_->clock0 ? impl_->clock() : 0;
  Ids before = impl_->track.picked;
  impl_->track.end_of_game(augments);
  std::string wrong = "[", missed = "[";
  for (int64_t a : before)
    if (std::find(augments.begin(), augments.end(), a) == augments.end()) wrong += (wrong.size() > 1 ? "," : "") + std::to_string(a);
  for (int64_t a : augments)
    if (std::find(before.begin(), before.end(), a) == before.end()) missed += (missed.size() > 1 ? "," : "") + std::to_string(a);
  impl_->emit(ReaderEvent::Kind::Final, t,
              "{\"t\":" + num(t) + ",\"eog\":" + ids_json(augments) + ",\"live\":" + ids_json(before) +
                  ",\"wrong\":" + wrong + "],\"missed\":" + missed + "]}");
}

void Readers::set_game_dir(const std::wstring& dir) {
  std::lock_guard<std::mutex> g(impl_->m);
  impl_->game_dir = dir;
}

void Readers::on_click(double x, double y) {
  GameWindow gw;
  if (!impl_->p->game_window(&gw)) return;
  impl_->click_at(static_cast<int>(x), static_cast<int>(y), gw);
}

std::vector<int64_t> Readers::picked() const {
  std::lock_guard<std::mutex> g(impl_->m);
  return impl_->track.picked;
}

void Readers::scan_now() { impl_->scan(); }

void Readers::health_now() {
  std::lock_guard<std::mutex> g(impl_->m);
  if (impl_->in_game) impl_->health(impl_->clock());
}

}  // namespace readers
