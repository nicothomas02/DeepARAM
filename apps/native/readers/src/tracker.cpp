// Line-for-line port of crates/augtrack/src/lib.rs. The comments on each rule
// name the live game it came from; the Rust file has the long versions. Keep
// the two identical (apps/native/readers/parity runs the Rust tests on this).
#include "readers/tracker.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace readers {

namespace {
constexpr double NEVER = -std::numeric_limits<double>::infinity();
constexpr double INF = std::numeric_limits<double>::infinity();

bool has(const Ids &v, int64_t a) {
  return std::find(v.begin(), v.end(), a) != v.end();
}
bool all_band(const Ids &v) {
  return std::all_of(v.begin(), v.end(), [](int64_t i) { return is_band(i); });
}
uint32_t sat_sub(uint32_t a, uint32_t b) { return a > b ? a - b : 0; }
} // namespace

bool zone(double y_rel, Zone *out) {
  if (y_rel >= 0.1 && y_rel <= 0.65) {
    if (out)
      *out = Zone::Pick;
    return true;
  }
  if (y_rel > 0.65 && y_rel <= 0.8) {
    if (out)
      *out = Zone::Reroll;
    return true;
  }
  return false;
}

static bool is_low(double y_rel) {
  Zone z;
  return zone(y_rel, &z) && z == Zone::Reroll;
}
static bool is_pick_zone(double y_rel) {
  Zone z;
  return zone(y_rel, &z) && z == Zone::Pick;
}

Tracker::Tracker()
    : alive_at_(NEVER), died_at_(NEVER), seen_at_(NEVER), replaced_at_(NEVER),
      low_at_(NEVER) {}

bool Tracker::contains_picked(int64_t a) const { return has(picked, a); }

void Tracker::restore(Ids picked_, uint32_t rounds_) {
  picked = std::move(picked_);
  rounds = rounds_;
}

double Tracker::nap(double now, bool in_front) const {
  // an offer on screen, or the shop open with a round owed: read nonstop (Nico
  // 2026-11-28)
  if (now < burst_until_ ||
      (in_front && (!offer.empty() || (owed > 0 && dead_))))
    return 0.15;
  // alive in a fight a screen can't open: the read window checks once a second
  // there (Nico 2026-11-29: the overlay must not interfere with the game, "ok
  // on my death timers")
  if (window && in_front &&
      (dead_ || now - alive_at_ < 15.0 || game_time_ < 90.0))
    return 0.3;
  return 1.0;
}

bool Tracker::game(double now, double game_time, uint32_t level, bool dead,
                   Headliner headliner, double width) {
  now_ = now;
  width_ = width;
  game_time_ = game_time;
  level_ = level;
  // the start screen can wait and be opened later in the shop: owed like the
  // others (Zeri 2026-11-27)
  if (last_lvl_ == 0 && level > 0 && game_time < 120.0 && !started_)
    owed += 1;
  if (level > 0)
    started_ = true;
  for (uint32_t l : AUG_LEVELS) {
    if (last_lvl_ < l && l <= level) {
      reached_.push_back({l, now});
      owed += 1;
    }
  }
  // Pentakill's own cards at 18, Superfans' 5th augment at 21
  std::vector<uint32_t> extra;
  if (headliner == Headliner::Pentakill)
    extra = {18};
  if (headliner == Headliner::Superfans)
    extra = {21};
  for (uint32_t l : extra) {
    if (last_lvl_ < l && l <= level) {
      reached_.push_back({l, now});
      owed += 1;
    }
  }
  kda_ = headliner == Headliner::Kda;
  if (kda_) {
    for (uint32_t l = 16; l <= 20; ++l)
      if (last_lvl_ < l && l <= level)
        reached_.push_back({l, now});
  }
  last_lvl_ = level;
  // deaths no longer clear what is owed (Shaco 2026-11-27)
  if (was_dead_ && !dead)
    alive_at_ = now;
  if (!was_dead_ && dead)
    died_at_ = now;
  was_dead_ = dead;
  dead_ = dead;
  bool recent = std::any_of(reached_.begin(), reached_.end(),
                            [&](auto &r) { return now - r.second < 60.0; });
  // the first 90 s only until the start screen is done (a close stays watched
  // 20 s: a reroll's flip can read as one)
  bool just_closed = closed_ && now - closed_->at < 20.0;
  window = (game_time < 90.0 && (owed > 0 || rounds == 0 || just_closed)) ||
           recent || !offer.empty() ||
           (owed > 0 && (dead || now - alive_at_ < 15.0)) ||
           // K/DA's extra screen opens at the next death once the 4 Photocards
           // are in (57% mid-game, 24 games)
           (kda_ && dead);
  return window;
}

std::optional<size_t> Tracker::card_at(double x, double y_rel) const {
  if (!zone(y_rel, nullptr))
    return std::nullopt;
  const std::vector<double> &xs = !layout_.empty() ? layout_ : last_xs_;
  if (xs.empty())
    return std::nullopt;
  double gap = INF;
  for (size_t k = 1; k < xs.size(); ++k)
    gap = std::min(gap, xs[k] - xs[k - 1]);
  if (!std::isfinite(gap))
    gap = width_ / 3.0;
  // a screen read without its middle card has its outer two twice a card apart:
  // at most a card apart (Zeri 2026-12-04, round 3), the last whole row's
  // spacing, else 409 px at 1920 wide
  double card = spacing_ > 0.0 ? spacing_ : width_ * 409.0 / 1920.0;
  if (card > 0.0)
    gap = std::min(gap, card);
  // min_by: the first of equal minima
  size_t best = 0;
  for (size_t k = 1; k < xs.size(); ++k)
    if (std::abs(x - xs[k]) < std::abs(x - xs[best]))
      best = k;
  if (std::abs(x - xs[best]) <= gap / 2.0)
    return best;
  return std::nullopt;
}

// a click on a card place of the row (3 cards centred, a card apart) with no
// card read there (Aurora 2026-12-07, R3)
bool Tracker::unread_slot(double x, double y_rel) const {
  if (!zone(y_rel, nullptr) || width_ <= 0.0)
    return false;
  const std::vector<double> &xs = !layout_.empty() ? layout_ : last_xs_;
  if (xs.size() >= 3)
    return false;
  double card = spacing_ > 0.0 ? spacing_ : width_ * 409.0 / 1920.0;
  for (double k : {-1.0, 0.0, 1.0}) {
    double slot = width_ / 2.0 + k * card;
    if (std::abs(x - slot) <= card / 2.0 &&
        std::all_of(xs.begin(), xs.end(),
                    [&](double c) { return std::abs(c - slot) > card / 2.0; }))
      return true;
  }
  return false;
}

// a title read alone at a click's place in the last 8 s, not on any of this
// screen's offers nor taken: the card an unread place holds (Katarina
// 2026-12-10, round 2). The latest such title.
std::optional<int64_t> Tracker::title_at(double now, double x,
                                         const Ids &cards) const {
  double card = spacing_ > 0.0 ? spacing_ : width_ * 409.0 / 1920.0;
  for (auto it = col_seen_.rbegin(); it != col_seen_.rend(); ++it) {
    if (!(std::abs(it->x - x) <= card / 2.0 && now - it->at < 8.0 &&
          it->at <= now))
      continue;
    if (has(cards, it->id) || contains_picked(it->id) || is_band(it->id))
      continue;
    // nor a card rerolled away from this screen (Sylas 2026-12-09, round 3)
    bool offered = false;
    for (const auto &[t, ids] : screens_)
      if (now - t < 60.0 && has(ids, it->id))
        offered = true;
    if (offered)
      continue;
    return it->id;
  }
  return std::nullopt;
}

void Tracker::read(double now, const std::optional<Read> &rr,
                   std::optional<std::pair<double, double>> cursor) {
  now_ = now;
  if (!rr)
    return;
  const Read &r = *rr;
  // every title read, at its place on screen (Yunara 2026-11-27)
  col_seen_.erase(
      std::remove_if(col_seen_.begin(), col_seen_.end(),
                     [&](const Col &c) { return !(now - c.at < 8.0); }),
      col_seen_.end());
  for (size_t k = 0; k < r.ids.size(); ++k)
    if (k < r.xs.size())
      col_seen_.push_back({r.ids[k], r.xs[k], now});
  Ids g;
  for (auto it = col_seen_.rbegin(); it != col_seen_.rend(); ++it)
    if (!is_band(it->id) && !contains_picked(it->id) && !has(g, it->id))
      g.push_back(it->id);
  if (g.size() > 4)
    g.resize(4);
  glimpse = g;
  // a copy from League's covered window may open or change an offer but never
  // closes one
  if (r.ids.empty() && r.from_window)
    return;
  const std::vector<double> &xs = r.xs;
  std::optional<Ids> ids = Ids{};
  if (!r.ids.empty()) {
    std::vector<size_t> keep;
    for (size_t k = 0; k < r.ids.size(); ++k)
      if (!contains_picked(r.ids[k]))
        keep.push_back(k);
    Ids raw;
    for (size_t k : keep)
      raw.push_back(r.ids[k]);
    std::vector<double> cs;
    if (xs.size() == r.ids.size())
      for (size_t k : keep)
        cs.push_back(xs[k]);
    std::optional<Ids> prev = prev_raw_;
    prev_raw_ = raw;
    std::vector<double> gaps;
    for (size_t k = 1; k < cs.size(); ++k)
      gaps.push_back(cs[k] - cs[k - 1]);
    double gmin = INF, gmax = 0.0;
    for (double gp : gaps) {
      gmin = std::min(gmin, gp);
      gmax = std::max(gmax, gp);
    }
    bool spaced = gaps.size() >= 2 && gmin > 0.0 && gmax <= 1.25 * gmin;
    bool even = gaps.size() == 3 && spaced;
    bool whole = (raw.size() == 3 || raw.size() == 4) &&
                 cs.size() == raw.size() && spaced;
    bool prev_differs = !prev || *prev != raw;
    // any read that adds a card not on the offer (a new screen, a reroll) must
    // read the same twice
    size_t changed = 0;
    for (int64_t a : raw)
      if (!has(offer, a))
        ++changed;
    if (changed >= 1 && prev_differs)
      return;
    // a screen has 3 cards (4 with Maestro); less than a whole evenly spaced
    // row must read the same twice
    if (raw.size() < 2 || raw.size() > 4 || (raw.size() == 4 && !even) ||
        (prev_differs && raw != offer && !whole)) {
      if (offer.empty())
        ids = Ids{};
      else
        ids = std::nullopt;
    } else {
      if (cs.size() == raw.size()) {
        if (whole && raw.size() >= 3)
          spacing_ = gmin;
        last_xs_ = cs;
      }
      ids = raw;
    }
  } else {
    prev_raw_.reset();
  }
  if (!ids)
    return;
  if (!ids->empty()) {
    accept(now, *ids);
  } else if (offer.empty() && owed > 0 && !early_clicks_.empty()) {
    // only while a round is still owed: after this level's screen closed,
    // clicks are play (Briar R1)
    if (auto aid = pick_from_columns(now)) {
      Event e;
      e.kind = Event::Kind::Closed;
      e.cards = {*aid};
      e.pick = *aid;
      e.cols = true;
      events.push_back(e);
      if (!is_band(*aid)) {
        owed = sat_sub(owed, 1);
        rounds += 1;
      }
    }
  } else if (!offer.empty()) {
    gone(now, cursor);
  }
}

void Tracker::accept(double now, Ids ids) {
  misses_ = 0;
  gone_at_.reset();
  seen_at_ = now;
  if (last_xs_.size() == ids.size())
    layout_ = last_xs_;
  Ids closed_cards;
  double closed_at = 0.0;
  uint32_t closed_level = 0;
  bool closed_low = false;
  bool closed_unmarked = false;
  if (closed_) {
    closed_cards = closed_->cards;
    closed_at = closed_->at;
    closed_level = closed_->level;
    closed_low = closed_->low;
    closed_unmarked = closed_->unmarked;
  }
  // a reroll's card flip can read as a close (Fiora 2026-11-27); after a low
  // click any shared card counts (Yunara)
  size_t keep = closed_low ? 1 : (ids.size() > 0 ? ids.size() - 1 : 0);
  size_t shared = 0;
  for (int64_t a : ids)
    if (has(closed_cards, a))
      ++shared;
  bool rerolled = !closed_cards.empty() && ids.size() == closed_cards.size() &&
                  ids.size() > shared && shared >= keep &&
                  closed_level == level_ && now - closed_at < 20.0;
  // a screen closed with no pick seen, back with the same cards at the same
  // level, is that round reopened however late (Zeri 2026-12-04, round 3:
  // back 6.4 s after a death's first close)
  bool reopened =
      ids == closed_cards && closed_unmarked && closed_level == level_;
  if (offer.empty() && ((ids == closed_cards && now - closed_at < 6.0) ||
                        reopened || rerolled)) {
    // the same cards again just after a close (alt-tab, card flip): that close
    // was early
    offer = ids;
    if (closed_ && closed_->extra) {
      extra_taken = sat_sub(extra_taken, 1);
      extra_screen = true;
      closed_->extra = false;
    } else if (!all_band(ids)) {
      rounds = sat_sub(rounds, 1);
      owed += 1;
    }
    if (closed_)
      closed_->unmarked = false;
    if (close_marked_) {
      int64_t cm = *close_marked_;
      close_marked_.reset();
      auto p = std::find(picked.begin(), picked.end(), cm);
      if (p != picked.end()) {
        // that close was the screen flipping, so what it marked wasn't picked
        // (Yunara, Irelia 2026-11-27)
        picked.erase(p);
        unmarked_.insert(cm);
        Event e;
        e.kind = Event::Kind::Unmark;
        e.pick = cm;
        events.push_back(e);
        if (auto_pick_ == cm)
          auto_pick_.reset();
      }
    }
    if (rerolled) {
      last_click_.reset();
      card_clicks_.clear();
      screens_.push_back({now, ids});
      Event e;
      e.kind = Event::Kind::Offer;
      e.cards = ids;
      events.push_back(e);
    }
  } else if (ids != offer) {
    Ids old = offer;
    bool disjoint = std::none_of(old.begin(), old.end(),
                                 [&](int64_t a) { return has(ids, a); });
    if (!old.empty() && disjoint) {
      // a whole new screen straight after another (Shaco 2026-11-27): the old
      // one closed, its last click is its pick
      auto click = mark_clicked(old);
      Event e;
      e.kind = Event::Kind::Closed;
      e.cards = old;
      if (click)
        e.pick = old[*click];
      e.replaced = true;
      events.push_back(e);
      bool extra = count_close(old);
      closed_ = Closed{old, now, level_, false, !click.has_value(), extra};
      close_marked_.reset();
      replaced_at_ = now;
      last_click_.reset();
    }
    if (old.empty() || disjoint) {
      // a new screen with no regular round owed, under K/DA: the extra screen
      // (one per game)
      extra_screen = kda_ && owed == 0 && extra_taken == 0 && !all_band(ids);
    }
    offer = ids;
    last_click_ = carry_click(std::move(last_click_), card_clicks_, old, ids);
    card_clicks_.clear();
    // the carried pick is this screen's last card click, so a play click after
    // the screen goes doesn't replace it (Ahri 2026-12-08, round 3)
    if (last_click_)
      card_clicks_.push_back({ids, last_click_->i, false});
    if (old.empty()) {
      // clicks made before the cards were first read (Alistar 2026-11-27)
      std::vector<Early> early;
      early.swap(early_clicks_);
      for (const Early &ec : early) {
        // a click made while still reported alive, before the death that opened
        // the shop, was play (Zeri 2026-12-04)
        if (now - ec.at < 6.0 && ec.at >= died_at_) {
          if (auto i = card_at(ec.x, ec.y)) {
            if (*i < ids.size()) {
              bool low = is_low(ec.y);
              card_clicks_.push_back({ids, *i, low});
              if (low)
                low_at_ = ec.at;
              else
                last_click_ = Click{ids, *i, ec.at};
            }
          }
        }
      }
    }
    early_clicks_.clear();
    screens_.push_back({now, ids});
    Event e;
    e.kind = Event::Kind::Offer;
    e.cards = ids;
    events.push_back(e);
  }
}

void Tracker::gone(double now,
                   std::optional<std::pair<double, double>> cursor) {
  // The cursor resting on the cards can cover the titles (Irelia 2026-11-27)
  bool hover = cursor && card_at(cursor->first, cursor->second).has_value();
  if (hover)
    hover_since_ = hover_since_.value_or(now);
  else
    hover_since_.reset();
  if (!hover || (hover_since_ && now - *hover_since_ > 20.0)) {
    misses_ += 1;
    if (!gone_at_)
      gone_at_ = now;
  }
  // gone for 2 reads and 1.5 s; after a low click only a screen still gone
  // LOW_WAIT s later is a pick
  if (misses_ >= 2 && now - seen_at_ >= 1.5 && now - low_at_ >= LOW_WAIT) {
    Ids off = offer;
    auto click = mark_clicked(off);
    std::optional<int64_t> pick;
    if (click)
      pick = off[*click];
    Ids cards = off;
    std::optional<int64_t> unread;
    if (unread_card_ && unread_card_->first == off)
      unread = unread_card_->second;
    unread_card_.reset();
    if (!pick && unread) {
      // the pick was the card at an unread place, its title read alone there
      // before the click
      if (!contains_picked(*unread))
        picked.push_back(*unread);
      auto_pick_ = *unread;
      cards.push_back(*unread);
      pick = unread;
    }
    close_marked_ = pick;
    Event e;
    e.kind = Event::Kind::Closed;
    e.cards = cards;
    e.pick = pick;
    e.cols = unread.has_value() && !click.has_value();
    events.push_back(e);
    bool extra = count_close(off);
    closed_ = Closed{
        off,  now, level_, now - low_at_ < LOW_WAIT + 4.0, !pick.has_value(),
        extra};
    offer.clear();
    misses_ = 0;
    gone_at_.reset();
    for (auto &r : reached_)
      r.second = NEVER;
  }
}

bool Tracker::count_close(const Ids &cards) {
  bool extra = extra_screen;
  extra_screen = false;
  if (extra) {
    extra_taken += 1;
  } else if (!all_band(cards)) {
    owed = sat_sub(owed, 1);
    rounds += 1;
  }
  return extra;
}

std::optional<std::pair<bool, uint32_t>> Tracker::extra_changed() {
  std::pair<bool, uint32_t> now{extra_screen, extra_taken};
  if (kda_ && extra_sent_ != now) {
    extra_sent_ = now;
    return now;
  }
  return std::nullopt;
}

std::optional<size_t> Tracker::mark_clicked(const Ids &off) {
  if (!last_click_)
    return std::nullopt;
  Click lc = *last_click_;
  last_click_.reset();
  if (lc.cards != off || now_ - lc.at > 60.0)
    return std::nullopt;
  // the same card clicked low and again with no new read between: better
  // unmarked than wrong
  std::vector<const CardClick *> same;
  for (const auto &c : card_clicks_)
    if (c.cards == off && c.i == lc.i)
      same.push_back(&c);
  if (same.size() >= 2) {
    for (size_t k = 0; k + 1 < same.size(); ++k)
      if (same[k]->low)
        return std::nullopt;
  }
  // a click on the reroll strip is a reroll at least as often as a pick: it
  // marks nothing (Nico 2026-11-27)
  if (!same.empty() && same.back()->low)
    return std::nullopt;
  int64_t aid = off[lc.i];
  // a new mark replaces the last one only when that was a card of this same
  // screen (Shaco 2026-11-27)
  if (auto_pick_ && *auto_pick_ != aid && has(off, *auto_pick_)) {
    int64_t ap = *auto_pick_;
    picked.erase(std::remove(picked.begin(), picked.end(), ap), picked.end());
  }
  if (!contains_picked(aid))
    picked.push_back(aid);
  auto_pick_ = aid;
  return lc.i;
}

std::optional<int64_t> Tracker::pick_from_columns(double now) {
  std::vector<Early> clicks;
  for (const auto &e : early_clicks_)
    if (now - e.at < 8.0)
      clicks.push_back(e);
  early_clicks_.clear();
  for (const auto &e : clicks)
    if (now - e.at < 2.0)
      early_clicks_.push_back(e);
  // Briar 2026-11-27: clicks from before the last close were that screen's, and
  // its cards can't be picked again
  double closed_at = 0.0;
  Ids stale;
  if (closed_) {
    closed_at = closed_->at;
    if (now - closed_->at < 60.0)
      stale = closed_->cards;
  }
  double w = width_ > 0.0 ? width_ : 1920.0;
  for (auto it = clicks.rbegin(); it != clicks.rend(); ++it) {
    const Early &c = *it;
    if (!(now - c.at >= 2.0 && c.at > closed_at + 0.5) || !is_pick_zone(c.y))
      continue;
    std::vector<const Col *> near;
    for (const auto &s : col_seen_) {
      // seen before the click (up to 4 s), never only after it (Riven
      // 2026-11-28)
      if (c.at - s.at < 4.0 && s.at - c.at <= 0.5 && !contains_picked(s.id) &&
          !has(stale, s.id))
        near.push_back(&s);
    }
    std::vector<const Col *> here;
    for (const Col *s : near)
      if (std::abs(s->x - c.x) < 0.1 * w)
        here.push_back(s);
    bool other = false;
    for (const Col *s : near) {
      if (std::abs(s->x - c.x) >= 0.15 * w) {
        for (const Col *h : here)
          if (std::abs(s->at - h->at) < 1.5)
            other = true;
      }
    }
    if (here.empty() || !other)
      continue;
    // max_by: the last of equal maxima
    const Col *last = here[0];
    for (const Col *h : here)
      if (h->at >= last->at)
        last = h;
    const int64_t latest = last->id;
    auto count = [&](int64_t a) {
      return static_cast<size_t>(std::count_if(
          here.begin(), here.end(), [&](const Col *h) { return h->id == a; }));
    };
    int64_t aid = latest;
    if (!std::all_of(here.begin(), here.end(),
                     [&](const Col *h) { return h->id == latest; })) {
      // titles that disagree at the click's column (a misread frame): the one
      // read most, at least twice, else unknown
      int64_t best = here[0]->id;
      for (const Col *h : here) { // max_by_key: the last of equal maxima
        auto kb = std::make_pair(count(best), best == latest),
             kh = std::make_pair(count(h->id), h->id == latest);
        if (kh >= kb)
          best = h->id;
      }
      bool tied = std::any_of(here.begin(), here.end(), [&](const Col *h) {
        return h->id != best && count(h->id) == count(best);
      });
      if (count(best) < 2 || tied)
        continue;
      aid = best;
    }
    early_clicks_.clear();
    if (!contains_picked(aid))
      picked.push_back(aid);
    auto_pick_ = aid;
    return aid;
  }
  return std::nullopt;
}

void Tracker::click(double now, double x, double y_rel) {
  now_ = now;
  Ids closed_cards;
  double closed_at = 0.0;
  bool closed_unmarked = false;
  if (closed_) {
    closed_cards = closed_->cards;
    closed_at = closed_->at;
    closed_unmarked = closed_->unmarked;
  }
  bool late = offer.empty() && !closed_cards.empty() && closed_unmarked &&
              now - closed_at < 4.0;
  // ... only for a screen you were clicking on (Briar 2026-11-27)
  late = late && std::any_of(card_clicks_.begin(), card_clicks_.end(),
                             [&](const CardClick &c) {
                               return c.cards == closed_cards;
                             });
  // new cards replaced the screen under the cursor: a click within a reaction
  // time was meant for the old ones
  if (!offer.empty() && !closed_cards.empty() && closed_unmarked &&
      now - replaced_at_ < REACT)
    late = true;
  Ids cards = late ? closed_cards : offer;
  if (cards.empty()) {
    if (window) {
      early_clicks_.erase(
          std::remove_if(early_clicks_.begin(), early_clicks_.end(),
                         [&](const Early &e) { return !(now - e.at < 6.0); }),
          early_clicks_.end());
      size_t n = early_clicks_.size();
      if (n > 5)
        early_clicks_.erase(early_clicks_.begin(),
                            early_clicks_.begin() + (n - 5));
      early_clicks_.push_back({x, y_rel, now});
      burst_until_ = now + 2.5;
    }
    return;
  }
  // a card body of this screen was clicked, then the screen read gone: clicks
  // now are play, not picks (Karma 2026-12-04, round 4); not after a reroll
  // click, whose flip reads empty too (Yuumi 2026-12-03, round 4) also after a
  // pick on a card never read (Aurora 2026-12-07, round 3, as logged)
  bool picked_then_gone =
      gone_at_ && now - *gone_at_ > REACT &&
      ((last_click_ && last_click_->cards == cards &&
        last_click_->at < *gone_at_ && !card_clicks_.empty() &&
        card_clicks_.back().cards == cards && !card_clicks_.back().low) ||
       (unread_click_ && unread_click_->first == cards &&
        unread_click_->second < *gone_at_));
  if (!late && picked_then_gone)
    return;
  burst_until_ = now + 2.5;
  auto i = card_at(x, y_rel);
  if (!i) {
    // a pick on a card never read: an earlier click on a read card isn't the
    // pick (Aurora 2026-12-07, round 3)
    if (unread_slot(x, y_rel)) {
      last_click_.reset();
      if (is_pick_zone(y_rel)) {
        unread_click_ = std::make_pair(cards, now);
        unread_card_.reset();
        if (auto a = title_at(now, x, cards))
          unread_card_ = std::make_pair(cards, *a);
      }
    }
    return;
  }
  // a pick click on a read card replaces one on an unread place
  if (is_pick_zone(y_rel))
    unread_card_.reset();
  if (*i >= cards.size())
    return;
  bool low = is_low(y_rel);
  if (low) {
    low_at_ = now;
    burst_until_ = now + LOW_WAIT + 1.0;
  }
  card_clicks_.erase(
      std::remove_if(card_clicks_.begin(), card_clicks_.end(),
                     [&](const CardClick &c) { return c.cards != cards; }),
      card_clicks_.end());
  card_clicks_.push_back({cards, *i, low});
  last_click_ = Click{cards, *i, now};
  if (late && !low) {
    if (closed_)
      closed_->unmarked = false;
    if (auto k = mark_clicked(cards)) {
      Event e;
      e.kind = Event::Kind::Late;
      e.pick = cards[*k];
      events.push_back(e);
    }
  }
}

Ids Tracker::round_cards() const {
  Ids out;
  for (const auto &[at, ids] : screens_) {
    if (now_ - at < 90.0)
      for (int64_t a : ids)
        if (!is_band(a) && !has(out, a))
          out.push_back(a);
  }
  return out;
}

void Tracker::hud(size_t filled, int64_t shown) {
  if (!offer.empty() || contains_picked(shown))
    return;
  Ids round = round_cards();
  if (!has(round, shown))
    return;
  // a HUD slot with no pick fills first: rounds opened back to back share the
  // 90 s card window, so the round before's pick is among "this round's" cards
  // (Yuumi 2026-12-07: level 15's second round, missed, replaced the first
  // round's pick). Only then can the newest pick be a wrong mark of this round
  // (an earlier round's card read again must stay). A missed pick only when a
  // closed round has none: the HUD's slot count also holds K/DA's band augments
  // (Katarina 2026-12-09). The newest slot is this round's only if the HUD
  // shows at least as many slots as picks: a short count reads an older slot
  // (Ashe 2026-12-09: Scopier Weapons' icon matched Scopiest Weapons and
  // replaced Dual Wield).
  bool missed = picked.size() < static_cast<size_t>(rounds) + extra_taken;
  std::optional<int64_t> replaced;
  if (missed && picked.size() < filled) {
    picked.push_back(shown);
  } else if (!picked.empty() && filled >= picked.size() &&
             has(round, picked.back())) {
    replaced = picked.back();
    picked.back() = shown;
  } else {
    return;
  }
  auto_pick_ = shown;
  Event e;
  e.kind = Event::Kind::Hud;
  e.pick = shown;
  e.hud_replaced = replaced;
  events.push_back(e);
}

void Tracker::end_of_game(const Ids &augs) {
  if (!augs.empty())
    picked = augs;
}

std::optional<Tracker::Click>
Tracker::carry_click(std::optional<Click> last,
                     const std::vector<CardClick> &clicks, const Ids &old,
                     const Ids &now_ids) {
  if (!last)
    return std::nullopt;
  if (last->cards != old || now_ids.empty())
    return std::nullopt;
  if (last->i >= old.size())
    return std::nullopt;
  int64_t id = old[last->i];
  auto j = std::find(now_ids.begin(), now_ids.end(), id);
  if (j == now_ids.end())
    return std::nullopt;
  if (!clicks.empty() && clicks.back().cards == old &&
      clicks.back().i == last->i && clicks.back().low)
    return std::nullopt;
  return Click{now_ids, static_cast<size_t>(j - now_ids.begin()), last->at};
}

} // namespace readers
