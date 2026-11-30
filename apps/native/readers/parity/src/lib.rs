//! The augtrack API, backed by the C++ tracker (apps/native/readers/src/tracker.cpp). crates/augtrack's test files
//! compile against this unchanged, so every rule they pin down is checked on the C++ port too. The pub fields are
//! copied from C++ after every call; events move into `events` (tests may clear or drain it freely).
#![allow(clippy::new_without_default)]

use std::os::raw::c_int;

pub const AUG_LEVELS: [u32; 3] = [7, 11, 15];
pub const LOW_WAIT: f64 = 6.0;
pub const REACT: f64 = 0.35;

pub fn is_band(id: i64) -> bool {
    (3170..=3176).contains(&id)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Headliner {
    None,
    Pentakill,
    Superfans,
    Kda,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Zone {
    Pick,
    Reroll,
}

pub fn zone(y_rel: f64) -> Option<Zone> {
    match unsafe { rt_zone(y_rel) } {
        0 => Some(Zone::Pick),
        1 => Some(Zone::Reroll),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Button {
    down: bool,
}

impl Button {
    pub fn sample(&mut self, down: bool, since: bool) -> bool {
        let new = since || (down && !self.down);
        self.down = down;
        new
    }
}

#[derive(Clone, Debug, Default)]
pub struct Read {
    pub ids: Vec<i64>,
    pub xs: Vec<f64>,
    pub from_window: bool,
    pub blank: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    Offer(Vec<i64>),
    Closed {
        cards: Vec<i64>,
        pick: Option<i64>,
        replaced: bool,
        cols: bool,
    },
    Unmark(i64),
    Late(i64),
    Hud { pick: i64, replaced: Option<i64> },
}

#[repr(C)]
struct RtEvent {
    kind: i32,
    cards: *const i64,
    n_cards: usize,
    has_pick: i32,
    pick: i64,
    replaced: i32,
    cols: i32,
    has_hud_replaced: i32,
    hud_replaced: i64,
}

#[repr(C)]
struct RtTracker {
    _p: [u8; 0],
}

extern "C" {
    fn rt_new() -> *mut RtTracker;
    fn rt_free(p: *mut RtTracker);
    fn rt_restore(p: *mut RtTracker, picked: *const i64, n: usize, rounds: u32);
    fn rt_nap(p: *const RtTracker, now: f64, in_front: i32) -> f64;
    fn rt_game(p: *mut RtTracker, now: f64, gt: f64, level: u32, dead: i32, hl: i32, width: f64) -> i32;
    fn rt_read(
        p: *mut RtTracker,
        now: f64,
        has_read: i32,
        ids: *const i64,
        n_ids: usize,
        xs: *const f64,
        n_xs: usize,
        from_window: i32,
        blank: i32,
        has_cursor: i32,
        cx: f64,
        cy: f64,
    );
    fn rt_click(p: *mut RtTracker, now: f64, x: f64, y: f64);
    fn rt_hud(p: *mut RtTracker, filled: usize, shown: i64);
    fn rt_end_of_game(p: *mut RtTracker, augs: *const i64, n: usize);
    fn rt_game_time(p: *const RtTracker) -> f64;
    fn rt_extra_changed(p: *mut RtTracker, screen: *mut i32, taken: *mut u32) -> i32;
    fn rt_picked(p: *const RtTracker, out: *mut i64, cap: usize) -> usize;
    fn rt_offer(p: *const RtTracker, out: *mut i64, cap: usize) -> usize;
    fn rt_glimpse(p: *const RtTracker, out: *mut i64, cap: usize) -> usize;
    fn rt_round_cards(p: *const RtTracker, out: *mut i64, cap: usize) -> usize;
    fn rt_rounds(p: *const RtTracker) -> u32;
    fn rt_owed(p: *const RtTracker) -> u32;
    fn rt_window(p: *const RtTracker) -> i32;
    fn rt_extra_screen(p: *const RtTracker) -> i32;
    fn rt_extra_taken(p: *const RtTracker) -> u32;
    fn rt_events(p: *const RtTracker) -> usize;
    fn rt_event_at(p: *const RtTracker, i: usize) -> RtEvent;
    fn rt_events_clear(p: *mut RtTracker);
    fn rt_zone(y: f64) -> c_int;
}

fn ids_of(p: *const RtTracker, f: unsafe extern "C" fn(*const RtTracker, *mut i64, usize) -> usize) -> Vec<i64> {
    unsafe {
        let n = f(p, std::ptr::null_mut(), 0);
        let mut v = vec![0i64; n];
        f(p, v.as_mut_ptr(), n);
        v
    }
}

#[derive(Debug)]
pub struct Tracker {
    pub picked: Vec<i64>,
    pub rounds: u32,
    pub offer: Vec<i64>,
    pub glimpse: Vec<i64>,
    pub events: Vec<Event>,
    pub window: bool,
    pub owed: u32,
    pub extra_screen: bool,
    pub extra_taken: u32,
    h: std::rc::Rc<Handle>,
    p: *mut RtTracker,
}

/// Owns the C++ tracker (a separate type, so tests can move fields out of `Tracker`).
#[derive(Debug)]
struct Handle(*mut RtTracker);

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { rt_free(self.0) }
    }
}

impl Default for Tracker {
    fn default() -> Self {
        Self::new()
    }
}

impl Tracker {
    pub fn new() -> Self {
        let mut t = Tracker {
            picked: vec![],
            rounds: 0,
            offer: vec![],
            glimpse: vec![],
            events: vec![],
            window: false,
            owed: 0,
            extra_screen: false,
            extra_taken: 0,
            h: std::rc::Rc::new(Handle(std::ptr::null_mut())),
            p: std::ptr::null_mut(),
        };
        t.p = unsafe { rt_new() };
        t.h = std::rc::Rc::new(Handle(t.p));
        t.sync();
        t
    }

    fn sync(&mut self) {
        let p = self.p as *const RtTracker;
        self.picked = ids_of(p, rt_picked);
        self.offer = ids_of(p, rt_offer);
        self.glimpse = ids_of(p, rt_glimpse);
        unsafe {
            self.rounds = rt_rounds(p);
            self.owed = rt_owed(p);
            self.window = rt_window(p) != 0;
            self.extra_screen = rt_extra_screen(p) != 0;
            self.extra_taken = rt_extra_taken(p);
            for i in 0..rt_events(p) {
                let e = rt_event_at(p, i);
                let cards = if e.n_cards == 0 {
                    vec![]
                } else {
                    std::slice::from_raw_parts(e.cards, e.n_cards).to_vec()
                };
                let pick = (e.has_pick != 0).then_some(e.pick);
                self.events.push(match e.kind {
                    0 => Event::Offer(cards),
                    1 => Event::Closed {
                        cards,
                        pick,
                        replaced: e.replaced != 0,
                        cols: e.cols != 0,
                    },
                    2 => Event::Unmark(e.pick),
                    3 => Event::Late(e.pick),
                    _ => Event::Hud {
                        pick: e.pick,
                        replaced: (e.has_hud_replaced != 0).then_some(e.hud_replaced),
                    },
                });
            }
            rt_events_clear(self.p);
        }
    }

    pub fn restore(&mut self, picked: Vec<i64>, rounds: u32) {
        unsafe { rt_restore(self.p, picked.as_ptr(), picked.len(), rounds) };
        self.sync();
    }

    pub fn nap(&self, now: f64, in_front: bool) -> f64 {
        unsafe { rt_nap(self.p, now, in_front as i32) }
    }

    pub fn game(&mut self, now: f64, game_time: f64, level: u32, dead: bool, headliner: Headliner, width: f64) -> bool {
        let hl = match headliner {
            Headliner::None => 0,
            Headliner::Pentakill => 1,
            Headliner::Superfans => 2,
            Headliner::Kda => 3,
        };
        let r = unsafe { rt_game(self.p, now, game_time, level, dead as i32, hl, width) } != 0;
        self.sync();
        r
    }

    pub fn read(&mut self, now: f64, read: Option<Read>, cursor: Option<(f64, f64)>) {
        let (has, r) = match &read {
            Some(r) => (1, r.clone()),
            None => (0, Read::default()),
        };
        let (hc, cx, cy) = match cursor {
            Some((x, y)) => (1, x, y),
            None => (0, 0.0, 0.0),
        };
        unsafe {
            rt_read(
                self.p,
                now,
                has,
                r.ids.as_ptr(),
                r.ids.len(),
                r.xs.as_ptr(),
                r.xs.len(),
                r.from_window as i32,
                r.blank as i32,
                hc,
                cx,
                cy,
            )
        };
        self.sync();
    }

    pub fn click(&mut self, now: f64, x: f64, y_rel: f64) {
        unsafe { rt_click(self.p, now, x, y_rel) };
        self.sync();
    }

    pub fn round_cards(&self) -> Vec<i64> {
        ids_of(self.p, rt_round_cards)
    }

    pub fn hud(&mut self, filled: usize, shown: i64) {
        unsafe { rt_hud(self.p, filled, shown) };
        self.sync();
    }

    pub fn end_of_game(&mut self, augs: &[i64]) {
        unsafe { rt_end_of_game(self.p, augs.as_ptr(), augs.len()) };
        self.sync();
    }

    pub fn game_time(&self) -> f64 {
        unsafe { rt_game_time(self.p) }
    }

    pub fn extra_changed(&mut self) -> Option<(bool, u32)> {
        let (mut s, mut t) = (0i32, 0u32);
        let r = unsafe { rt_extra_changed(self.p, &mut s, &mut t) } != 0;
        self.sync();
        r.then_some((s != 0, t))
    }
}
