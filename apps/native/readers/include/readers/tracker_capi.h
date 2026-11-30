// C interface to readers::Tracker, for the parity shim (apps/native/readers/parity): crates/augtrack's own Rust tests
// run against the C++ tracker through it. Not used by the app itself.
#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct rt_tracker rt_tracker;

// One event, flattened. kind: 0 offer, 1 closed, 2 unmark, 3 late, 4 hud.
typedef struct {
  int32_t kind;
  const int64_t* cards;
  size_t n_cards;
  int32_t has_pick;
  int64_t pick;
  int32_t replaced;
  int32_t cols;
  int32_t has_hud_replaced;
  int64_t hud_replaced;
} rt_event;

rt_tracker* rt_new(void);
void rt_free(rt_tracker*);
void rt_restore(rt_tracker*, const int64_t* picked, size_t n, uint32_t rounds);
double rt_nap(const rt_tracker*, double now, int32_t in_front);
// headliner: 0 none, 1 Pentakill, 2 Superfans, 3 K/DA
int32_t rt_game(rt_tracker*, double now, double game_time, uint32_t level, int32_t dead, int32_t headliner, double width);
void rt_read(rt_tracker*, double now, int32_t has_read, const int64_t* ids, size_t n_ids, const double* xs, size_t n_xs,
             int32_t from_window, int32_t blank, int32_t has_cursor, double cx, double cy);
void rt_click(rt_tracker*, double now, double x, double y_rel);
void rt_hud(rt_tracker*, size_t filled, int64_t shown);
void rt_end_of_game(rt_tracker*, const int64_t* augs, size_t n);
double rt_game_time(const rt_tracker*);
// returns 1 and fills screen/taken when changed
int32_t rt_extra_changed(rt_tracker*, int32_t* screen, uint32_t* taken);

// state reads: each copies at most `cap` ids into `out` and returns the full count
size_t rt_picked(const rt_tracker*, int64_t* out, size_t cap);
size_t rt_offer(const rt_tracker*, int64_t* out, size_t cap);
size_t rt_glimpse(const rt_tracker*, int64_t* out, size_t cap);
size_t rt_round_cards(const rt_tracker*, int64_t* out, size_t cap);
uint32_t rt_rounds(const rt_tracker*);
uint32_t rt_owed(const rt_tracker*);
int32_t rt_window(const rt_tracker*);
int32_t rt_extra_screen(const rt_tracker*);
uint32_t rt_extra_taken(const rt_tracker*);
// events since the last drain: count, then each by index (valid until the next drain), then drain
size_t rt_events(const rt_tracker*);
rt_event rt_event_at(const rt_tracker*, size_t i);
void rt_events_clear(rt_tracker*);

// zone: 0 pick, 1 reroll, -1 none
int32_t rt_zone(double y_rel);

#ifdef __cplusplus
}
#endif
