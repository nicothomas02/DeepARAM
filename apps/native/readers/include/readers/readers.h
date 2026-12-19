// DeepARAM overlay: the screen readers (stage B of https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg).
//
// What it reads, all from what League already shows on the player's own screen:
//   - augment offers, rerolls and picks all game (tracker.h, a port of crates/augtrack), with each pick confirmed by
//     the HUD's taken-augment icons (hud_icons.h) and finally by the post-game list (on_eog),
//   - the headliner (headliner.h), the Tab scoreboard's augment icons (owner build), the death recap's text, and the
//     Stat Anvil / Transmute choice text (shadow logs only until their layout is learned).
//
// How it sees the screen: Windows Graphics Capture of League's own window (works alt-tabbed and covered, GPU-side
// crop, frames stay in memory), with PrintWindow and then a plain screen copy as fallbacks. It never hooks, injects
// into or reads the memory of League; the mouse is only asked about (GetAsyncKeyState), never hooked.
//
// Event-driven: capture runs only while a screen may be up (the game's first 90 s, 60 s after levels 7/11/15, while
// dead with a round owed, after a click on the cards, after an anvil buy), plus one heartbeat read every 10 s in game
// so an unexpected screen is still caught. It never gives up: every failure is retried with backoff, the capture is
// re-acquired when League's window changes, and a watchdog restarts a stalled reader.
#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace readers {

struct ReaderEvent {
  enum class Kind {
    Offer,      // a screen accepted (a new round's cards, or a reroll's: `reroll` says which)
    Closed,     // a screen closed, with the card marked (if any)
    Unmark,     // a mark taken back (the "close" was a reroll's card flip)
    Late,       // a pick marked from a click just after the close
    Hud,        // a pick confirmed or corrected from the HUD icons
    Final,      // the post-game list replaced the live picks (on_eog)
    Headliner,  // this game's headliner, and how it was found
    Scoreboard, // Tab scoreboard icons (owner build; shadow)
    Recap,      // death recap text (shadow)
    Anvil,      // Stat Anvil / Transmute choice text (shadow)
    Capture,    // capture source changed, failed, or recovered
    Health,     // once a minute in game: reads, CPU time, failures, source
    Game,       // game start / end
    Chat,       // owner build: chat lines that name an augment (while dead; shadow)
    Unit,       // owner build: the stats box of a champion he clicked (while dead; shadow)
    Flag,       // owner build: a read_conflict for the test-case miner, one line in the overlay's flags.jsonl schema
  };
  Kind kind;
  double t = 0;      // seconds since the game started (the readers' clock)
  bool reroll = false;
  std::string line;  // one JSON line, ready to append to a log
};

struct Options {
  /// Where the readers write their own logs (reads.jsonl, clicks.jsonl, readers.jsonl). Empty: no files.
  /// set_game_dir() overrides it per game.
  std::wstring log_dir;
  /// Owner build: Tab scoreboard reads (enemy augments) are on.
  bool owner = false;
  /// augment-picks.json text (the site's feed); without it no offer can be matched.
  std::string names_json;
  /// Optional localized names ({"<id>": ["name", ...]}), for a client not in English.
  std::string localized_names_json;
  /// Shadow mode: read and log everything, never show.
  bool shadow = true;
  /// League's Config folder (game.cfg, LeagueClientSettings.yaml). Empty: C:\ and D:\Riot Games are tried.
  std::wstring league_config_dir;
};

class Platform;

class Readers {
 public:
  using Callback = std::function<void(const ReaderEvent&)>;
  Readers(Options options, Callback callback);
  /// For tests: a scripted platform (fake screen, clock and mouse).
  Readers(Options options, Callback callback, std::unique_ptr<Platform> platform);
  ~Readers();
  Readers(const Readers&) = delete;
  Readers& operator=(const Readers&) = delete;

  /// Starts the reader, click and watchdog threads (below-normal priority).
  void start();
  /// Stops and joins them; releases the capture. Safe to call twice.
  void stop();
  /// Each Live Client Data tick: the /liveclientdata/allgamedata JSON. A non-Mayhem or missing game ends the game.
  void on_live(std::string_view allgamedata_json);
  /// The post-game list of the player's augments (exact): replaces what was read live.
  void on_eog(const std::vector<int64_t>& augments);
  /// Per-game log folder (the host's game-<unix> folder).
  void set_game_dir(const std::wstring& dir);
  /// For tests and replays: one left click at screen (x, y). The real app samples the mouse itself.
  void on_click(double x, double y);

  /// Tests and replays: one read of the card area now, on the calling thread.
  void scan_now();
  /// Tests: the once-a-minute self-check (CPU limit) now, on the calling thread.
  void health_now();

  /// Picks so far (thread-safe copy).
  std::vector<int64_t> picked() const;

  struct Impl;

 private:
  std::shared_ptr<Impl> holder_;  // threads hold it too, so a stalled thread never outlives its state
  Impl* impl_;
};

}  // namespace readers
