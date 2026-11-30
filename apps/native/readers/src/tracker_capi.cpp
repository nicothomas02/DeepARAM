#include "readers/tracker_capi.h"

#include <algorithm>

#include "readers/tracker.h"

using readers::Tracker;

struct rt_tracker {
  Tracker t;
};

static size_t copy_ids(const readers::Ids& v, int64_t* out, size_t cap) {
  if (out) std::copy_n(v.begin(), std::min(cap, v.size()), out);
  return v.size();
}

extern "C" {

rt_tracker* rt_new(void) { return new rt_tracker(); }
void rt_free(rt_tracker* p) { delete p; }
void rt_restore(rt_tracker* p, const int64_t* picked, size_t n, uint32_t rounds) {
  p->t.restore(readers::Ids(picked, picked + n), rounds);
}
double rt_nap(const rt_tracker* p, double now, int32_t in_front) { return p->t.nap(now, in_front != 0); }
int32_t rt_game(rt_tracker* p, double now, double game_time, uint32_t level, int32_t dead, int32_t hl, double width) {
  readers::Headliner h = readers::Headliner::None;
  if (hl == 1) h = readers::Headliner::Pentakill;
  if (hl == 2) h = readers::Headliner::Superfans;
  if (hl == 3) h = readers::Headliner::Kda;
  return p->t.game(now, game_time, level, dead != 0, h, width) ? 1 : 0;
}
void rt_read(rt_tracker* p, double now, int32_t has_read, const int64_t* ids, size_t n_ids, const double* xs,
             size_t n_xs, int32_t from_window, int32_t blank, int32_t has_cursor, double cx, double cy) {
  std::optional<readers::Read> r;
  if (has_read) {
    readers::Read rd;
    if (n_ids) rd.ids.assign(ids, ids + n_ids);
    if (n_xs) rd.xs.assign(xs, xs + n_xs);
    rd.from_window = from_window != 0;
    rd.blank = blank != 0;
    r = rd;
  }
  std::optional<std::pair<double, double>> cur;
  if (has_cursor) cur = std::make_pair(cx, cy);
  p->t.read(now, r, cur);
}
void rt_click(rt_tracker* p, double now, double x, double y_rel) { p->t.click(now, x, y_rel); }
void rt_hud(rt_tracker* p, size_t filled, int64_t shown) { p->t.hud(filled, shown); }
void rt_end_of_game(rt_tracker* p, const int64_t* augs, size_t n) {
  p->t.end_of_game(n ? readers::Ids(augs, augs + n) : readers::Ids{});
}
double rt_game_time(const rt_tracker* p) { return p->t.game_time(); }
int32_t rt_extra_changed(rt_tracker* p, int32_t* screen, uint32_t* taken) {
  auto c = p->t.extra_changed();
  if (!c) return 0;
  *screen = c->first ? 1 : 0;
  *taken = c->second;
  return 1;
}
size_t rt_picked(const rt_tracker* p, int64_t* out, size_t cap) { return copy_ids(p->t.picked, out, cap); }
size_t rt_offer(const rt_tracker* p, int64_t* out, size_t cap) { return copy_ids(p->t.offer, out, cap); }
size_t rt_glimpse(const rt_tracker* p, int64_t* out, size_t cap) { return copy_ids(p->t.glimpse, out, cap); }
size_t rt_round_cards(const rt_tracker* p, int64_t* out, size_t cap) { return copy_ids(p->t.round_cards(), out, cap); }
uint32_t rt_rounds(const rt_tracker* p) { return p->t.rounds; }
uint32_t rt_owed(const rt_tracker* p) { return p->t.owed; }
int32_t rt_window(const rt_tracker* p) { return p->t.window ? 1 : 0; }
int32_t rt_extra_screen(const rt_tracker* p) { return p->t.extra_screen ? 1 : 0; }
uint32_t rt_extra_taken(const rt_tracker* p) { return p->t.extra_taken; }
size_t rt_events(const rt_tracker* p) { return p->t.events.size(); }
rt_event rt_event_at(const rt_tracker* p, size_t i) {
  const readers::Event& e = p->t.events.at(i);
  rt_event out{};
  out.kind = static_cast<int32_t>(e.kind);
  out.cards = e.cards.data();
  out.n_cards = e.cards.size();
  out.has_pick = e.pick.has_value();
  out.pick = e.pick.value_or(0);
  out.replaced = e.replaced;
  out.cols = e.cols;
  out.has_hud_replaced = e.hud_replaced.has_value();
  out.hud_replaced = e.hud_replaced.value_or(0);
  return out;
}
void rt_events_clear(rt_tracker* p) { p->t.events.clear(); }
int32_t rt_zone(double y_rel) {
  readers::Zone z;
  if (!readers::zone(y_rel, &z)) return -1;
  return z == readers::Zone::Pick ? 0 : 1;
}
}
