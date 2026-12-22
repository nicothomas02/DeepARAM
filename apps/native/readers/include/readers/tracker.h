// Augment pick tracking: which card was taken, from screen reads and clicks.
//
// A line-for-line C++ port of crates/augtrack (src/lib.rs), the tracker the Tauri app and the owner's old app ship
// today, with the rules learned from live games (PC app 1.26.41-1.26.58, Nico 2026-11-27). It has no screen, mouse
// or OS code: the readers feed it
//   - the game state each tick (`game`), which also says whether a screen may be up (the read window),
//   - each screen read (`read`): augment ids found and the screen x of each title,
//   - each left click on League's window (`click`): screen x and how far down the window (0-1),
//   - the HUD's newest augment icon (`hud`) and the post-game list (`end_of_game`).
//
// The rule above all (Nico 2026-11-27): never mark a wrong pick. A round left unknown is acceptable (the HUD check or
// the post-game screen fills it), a wrong one is not.
//
// Parity: apps/native/readers/parity runs crates/augtrack's own 7 test files against this class (through c_api.h),
// so the two can't drift. Change a rule in both places, or not at all.
//
// Time is seconds on any monotonic clock, passed in, so tests run it on a scripted clock.
#pragma once

#include <cstdint>
#include <optional>
#include <set>
#include <utility>
#include <vector>

namespace readers {

using Ids = std::vector<int64_t>;

/// Augment levels after the start screen (Mayhem: 7, 11, 15).
inline constexpr uint32_t AUG_LEVELS[3] = {7, 11, 15};
/// Seconds a screen must stay gone after a low click (reroll strip) before it counts as closed: a reroll's new cards
/// take up to ~4 s (Yunara 2026-11-27).
inline constexpr double LOW_WAIT = 6.0;
/// A click this soon after new cards replaced a screen was aimed at the old cards (Briar 2026-11-27, La Ilusion).
inline constexpr double REACT = 0.35;

/// Pentakill's own cards (HEAVY/POWER/THRASH...): an extra screen, never an augment round.
inline bool is_band(int64_t id) { return id >= 3170 && id <= 3176; }
// Transmute (Silver, Gold, Prismatic, Chaos) and Pandora's Box: their HUD slot turns into a random augment
inline bool is_random_draw(int64_t id) {
  for (int64_t r : {237, 238, 243, 317, 378, 1237, 1238, 1243, 12317})
    if (id == r) return true;
  return false;
}

enum class Headliner { None, Pentakill, Superfans, Kda };

enum class Zone { Pick, Reroll };

/// Where a click sits up the window, from clicks logged on NicoPC (Zeri 2026-11-27): picks at 27% / 40%, each card's
/// reroll button at 71-72%. Returns false when the click is on neither.
bool zone(double y_rel, Zone* out);

/// The left button, sampled every few ms (GetAsyncKeyState): `down` now, and `since` (pressed since the last sample),
/// which catches a click between two samples (Shaco 2026-11-27). Returns true when a new click started.
struct Button {
  bool down = false;
  bool sample(bool now_down, bool since) {
    bool fresh = since || (now_down && !down);
    down = now_down;
    return fresh;
  }
};

/// One read of the card area.
struct Read {
  Ids ids;                  // augment ids matched, left to right
  std::vector<double> xs;   // screen x of each id's title (same length as ids when known)
  bool from_window = false; // copied while League was covered: may open or change a screen, never close one
  bool blank = false;       // the card area read black (exclusive Fullscreen)
};

struct Event {
  enum class Kind {
    Offer,   // a screen was accepted (new or rerolled): `cards`
    Closed,  // a screen closed: `cards`, `pick` (if marked), `replaced`, `cols`
    Unmark,  // a mark was taken back (the "close" was a reroll's card flip): `pick`
    Late,    // a pick was marked late (the click came just after the close was read): `pick`
    Hud,     // a pick marked from the HUD's icons: `pick`, `hud_replaced` (the wrong mark it replaced, if any)
  };
  Kind kind = Kind::Offer;
  Ids cards;
  std::optional<int64_t> pick;
  bool replaced = false;
  bool cols = false;
  std::optional<int64_t> hud_replaced;
  bool operator==(const Event&) const = default;
};

class Tracker {
 public:
  Tracker();

  // ---- what the readers read back (the Rust crate's pub fields) ----
  Ids picked;                // augments taken this game, in order
  uint32_t rounds = 0;       // screens closed this game (Pentakill's excluded)
  Ids offer;                 // the screen up now
  Ids glimpse;               // titles glimpsed in the last 8 s (newest first, max 4), for the round's tier
  std::vector<Event> events; // what happened since the caller last cleared it
  bool window = false;       // a screen may be up
  uint32_t owed = 0;         // screens owed (levels reached, start screen) not yet closed
  bool extra_screen = false; // the screen up now is K/DA's extra one
  uint32_t extra_taken = 0;  // K/DA extra screens closed this game

  void restore(Ids picked_, uint32_t rounds_);
  double nap(double now, bool in_front) const;
  bool game(double now, double game_time, uint32_t level, bool dead, Headliner headliner, double width);
  void read(double now, const std::optional<Read>& r, std::optional<std::pair<double, double>> cursor);
  void click(double now, double x, double y_rel);
  Ids round_cards() const;
  void hud(size_t filled, int64_t shown);
  void end_of_game(const Ids& augs);
  double game_time() const { return game_time_; }
  /// K/DA's extra-screen state when it changed since the last call, under K/DA only.
  std::optional<std::pair<bool, uint32_t>> extra_changed();

 private:
  struct Click {
    Ids cards;
    size_t i = 0;
    double at = 0;
  };
  struct Closed {
    Ids cards;
    double at = 0;
    uint32_t level = 0;
    bool low = false;
    bool unmarked = false;
    bool extra = false;
  };
  struct CardClick {
    Ids cards;
    size_t i;
    bool low;
  };
  struct Early {
    double x, y, at;
  };
  struct Col {
    int64_t id;
    double x, at;
  };

  std::optional<size_t> card_at(double x, double y_rel) const;
  bool unread_slot(double x, double y_rel) const;
  std::optional<int64_t> title_at(double now, double x, const Ids& cards) const;
  void accept(double now, Ids ids);
  void gone(double now, std::optional<std::pair<double, double>> cursor);
  bool count_close(const Ids& cards);
  std::optional<size_t> mark_clicked(const Ids& offer_);
  std::optional<int64_t> pick_from_columns(double now);
  static std::optional<Click> carry_click(std::optional<Click> last, const std::vector<CardClick>& clicks,
                                          const Ids& old, const Ids& now_ids);
  bool contains_picked(int64_t a) const;

  bool kda_ = false;
  std::optional<std::pair<bool, uint32_t>> extra_sent_;
  double width_ = 0;
  std::vector<std::pair<uint32_t, double>> reached_;
  uint32_t last_lvl_ = 0;
  uint32_t level_ = 0;
  bool dead_ = false;
  bool was_dead_ = false;
  double alive_at_;
  // when the player was first reported dead in their latest death
  double died_at_;
  double game_time_ = 0;
  uint32_t misses_ = 0;
  // when the screen up now first read gone; empty while it reads whole
  std::optional<double> gone_at_;
  double seen_at_;
  std::optional<Ids> prev_raw_;
  std::optional<Closed> closed_;
  std::optional<int64_t> close_marked_;
  double replaced_at_;
  std::optional<Click> last_click_;
  // a pick-zone click on a card place with no card read there: the screen's cards then, and when
  std::optional<std::pair<Ids, double>> unread_click_;
  // the card such a pick click landed on, from a title read alone at that place (Katarina 2026-12-10, round 2)
  std::optional<std::pair<Ids, int64_t>> unread_card_;
  std::vector<CardClick> card_clicks_;
  // when the screen up now first read empty since its cards last read whole (hover reads included)
  std::optional<double> blank_at_;
  // the card of the last pick-zone click made while this screen's cards still read whole
  std::optional<std::pair<Ids, size_t>> seen_pick_;
  // a screen whose pick clicks disagree: its close marks nothing (the HUD check names the pick)
  std::optional<Ids> conflict_;
  std::vector<Early> early_clicks_;
  double low_at_;
  std::optional<double> hover_since_;
  std::optional<int64_t> auto_pick_;
  std::set<int64_t> unmarked_;
  std::vector<Col> col_seen_;
  std::vector<double> layout_;
  std::vector<double> last_xs_;
  // distance between two neighbouring cards, from the last whole row read (0: none yet)
  double spacing_ = 0;
  double burst_until_ = 0;
  bool started_ = false;
  double now_ = 0;
  std::vector<std::pair<double, Ids>> screens_;
};

}  // namespace readers
