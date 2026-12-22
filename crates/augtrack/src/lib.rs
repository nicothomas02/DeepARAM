//! Augment pick tracking for the DeepARAM desktop apps.
//!
//! League's live data has no augments, so the apps read the card titles off the player's own screen and watch where
//! left clicks land. This crate turns those reads and clicks into "which card was taken", with the rules learned from
//! live games (PC app 1.26.41-1.26.58, Nico 2026-11-27). It has no screen, mouse or OS code: the app feeds it
//!   - the game state each tick (`game`), which also says whether a screen may be up (the read window),
//!   - each screen read (`read`): augment ids found and the screen x of each title,
//!   - each left click on League's window (`click`): screen x and how far down the window (0-1).
//!
//! It reads back `picked`, `rounds`, `offer` and the `events` it emits.
//!
//! The rule above all (Nico 2026-11-27): never mark a wrong pick. A round left unknown is acceptable (the post-game
//! screen fills it), a wrong one is not. Every rule below says which live game it came from.
//!
//! Time is seconds on any monotonic clock, passed in, so the simulator (tests/sim.rs) runs it on a scripted clock.

use std::collections::HashSet;

/// Augment levels after the start screen (Mayhem: 7, 11, 15).
pub const AUG_LEVELS: [u32; 3] = [7, 11, 15];
/// Seconds a screen must stay gone after a low click (reroll strip) before it counts as closed: a reroll's new cards
/// take up to ~4 s (Yunara 2026-11-27).
pub const LOW_WAIT: f64 = 6.0;
/// A click this soon after new cards replaced a screen was aimed at the old cards (Briar 2026-11-27, La Ilusion).
pub const REACT: f64 = 0.35;

/// Pentakill's own cards (HEAVY/POWER/THRASH...): an extra screen, never an augment round.
pub fn is_band(id: i64) -> bool {
    (3170..=3176).contains(&id)
}

/// Augments that hand out random augments in their own HUD slot (Transmute: Silver, Gold, Prismatic, Chaos) or swap
/// every held one (Pandora's Box): Arena ids and their Mayhem ids.
pub const RANDOM_DRAW: [i64; 9] = [237, 238, 243, 317, 378, 1237, 1238, 1243, 12317];

pub fn is_random_draw(id: i64) -> bool {
    RANDOM_DRAW.contains(&id)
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
    /// On a card's body (10-65% down the window)
    Pick,
    /// The reroll button under a card, which is also the card's lower edge (65-80% down)
    Reroll,
}

/// Where a click sits up the window, from clicks logged on NicoPC (Zeri 2026-11-27): picks at 27% / 40%, each card's
/// reroll button at 71-72%.
pub fn zone(y_rel: f64) -> Option<Zone> {
    if (0.1..=0.65).contains(&y_rel) {
        Some(Zone::Pick)
    } else if y_rel > 0.65 && y_rel <= 0.8 {
        Some(Zone::Reroll)
    } else {
        None
    }
}

/// The left button, sampled every few ms by the app (ingame.rs: every 40 ms), turned into clicks.
///
/// Each sample gives two bits from the OS (Windows' GetAsyncKeyState): `down`, the button is down right now, and
/// `since`, it was pressed at some point since the last sample. A quick click, pressed and released between two
/// samples, shows only in `since`. Shaco 2026-11-27 (round 3, cards 1057/1308/2018): the pick fell between two
/// 40 ms samples, no click was seen, and the round stayed unknown. The owner's old app fixed it with the same bit;
/// the desktop app's port had only `down`.
///
/// `down` alone still starts a click when `since` reads false (another program can take that bit first). The app
/// keeps sampling while no screen can be up and throws those clicks away, so an old press never counts later.
#[derive(Clone, Copy, Debug, Default)]
pub struct Button {
    down: bool,
}

impl Button {
    /// One sample. Returns true when a new click started since the last sample.
    pub fn sample(&mut self, down: bool, since: bool) -> bool {
        let new = since || (down && !self.down);
        self.down = down;
        new
    }
}

/// One read of the card area.
#[derive(Clone, Debug, Default)]
pub struct Read {
    /// Augment ids matched, left to right
    pub ids: Vec<i64>,
    /// Screen x of each id's title (same length as ids when known)
    pub xs: Vec<f64>,
    /// Copied from League's own window while it was covered (may be stale: it can open or change a screen, never
    /// close one)
    pub from_window: bool,
    /// The card area read black (exclusive Fullscreen)
    pub blank: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    /// A screen was accepted (new or rerolled)
    Offer(Vec<i64>),
    /// A screen closed; `pick` is the card marked, if any
    Closed {
        cards: Vec<i64>,
        pick: Option<i64>,
        replaced: bool,
        cols: bool,
    },
    /// A mark was taken back (the "close" was a reroll's card flip)
    Unmark(i64),
    /// A pick was marked late (the click came just after the close was read)
    Late(i64),
    /// A pick marked from the HUD's augment icons: the round's pick was missed, or `replaced` was marked wrongly
    Hud { pick: i64, replaced: Option<i64> },
}

#[derive(Clone, Debug)]
struct Click {
    cards: Vec<i64>,
    i: usize,
    at: f64,
}

#[derive(Clone, Debug)]
struct Closed {
    cards: Vec<i64>,
    at: f64,
    level: u32,
    low: bool,
    unmarked: bool,
    /// It was K/DA's extra screen
    extra: bool,
}

#[derive(Debug, Default)]
pub struct Tracker {
    /// Augments taken this game, in order
    pub picked: Vec<i64>,
    /// Screens closed this game (Pentakill's excluded): rounds count even when the pick is unknown
    pub rounds: u32,
    /// The screen up now
    pub offer: Vec<i64>,
    /// Titles glimpsed in the last 8 s (newest first, max 4), for the round's tier
    pub glimpse: Vec<i64>,
    pub events: Vec<Event>,
    /// A screen may be up: read every `nap()` seconds
    pub window: bool,
    /// Screens owed (levels reached, start screen) not yet closed
    pub owed: u32,
    /// The screen up now is K/DA's extra one: it opened with no regular round owed (engine `extraScreen`)
    pub extra_screen: bool,
    /// K/DA extra screens closed this game (engine `extraTaken`): not counted in `rounds`
    pub extra_taken: u32,
    kda: bool,
    extra_sent: Option<(bool, u32)>,
    width: f64,
    reached: Vec<(u32, f64)>,
    last_lvl: u32,
    level: u32,
    dead: bool,
    was_dead: bool,
    alive_at: f64,
    /// When the player was first reported dead in their latest death
    died_at: f64,
    game_time: f64,
    misses: u32,
    /// When the screen up now first read gone (an empty read that counted as a miss); None while it reads whole
    gone_at: Option<f64>,
    seen_at: f64,
    prev_raw: Option<Vec<i64>>,
    closed: Option<Closed>,
    close_marked: Option<i64>,
    replaced_at: f64,
    last_click: Option<Click>,
    /// A pick-zone click on a card place with no card read there: the screen's cards then, and when
    unread_click: Option<(Vec<i64>, f64)>,
    /// The card a pick click on an unread place landed on, from a title read alone at that place in the last 8 s
    /// (Katarina 2026-12-11, round 2: the rerolled left card, Take'em Down Down Down, read once on its own).
    unread_card: Option<(Vec<i64>, i64)>,
    card_clicks: Vec<(Vec<i64>, usize, bool)>,
    /// When the screen up now first read empty since its cards last read whole (hover reads included): None while
    /// they read whole
    blank_at: Option<f64>,
    /// The card of the last pick-zone click made while this screen's cards still read whole
    seen_pick: Option<(Vec<i64>, usize)>,
    /// A screen whose pick clicks disagree: a pick click while the cards read whole, then one on another card after
    /// they read empty. Its close marks nothing; the HUD icon, read the same twice in a row, names the pick
    conflict: Option<Vec<i64>>,
    early_clicks: Vec<(f64, f64, f64)>,
    low_at: f64,
    hover_since: Option<f64>,
    auto_pick: Option<i64>,
    unmarked: HashSet<i64>,
    col_seen: Vec<(i64, f64, f64)>,
    layout: Vec<f64>,
    last_xs: Vec<f64>,
    /// Distance between two neighbouring cards, from the last whole row read (0: none yet)
    spacing: f64,
    burst_until: f64,
    started: bool,
    now: f64,
    /// Every screen accepted, with when
    screens: Vec<(f64, Vec<i64>)>,
}

impl Tracker {
    pub fn new() -> Self {
        // "never" for the times the rules measure from (the clock may start at 0)
        let never = f64::NEG_INFINITY;
        Self {
            low_at: never,
            replaced_at: never,
            alive_at: never,
            died_at: never,
            seen_at: never,
            ..Self::default()
        }
    }

    /// Restores a game's picks and rounds after an app restart mid-game.
    pub fn restore(&mut self, picked: Vec<i64>, rounds: u32) {
        self.picked = picked;
        self.rounds = rounds;
    }

    /// Seconds until the next read: 0.15 just after a click on the cards, while an offer is up or while dead with a
    /// round owed; 0.3 while a screen may be up, League is in front and the shop can be open (dead, the first 90 s, or
    /// 15 s after respawn on the platform), else 1. Alive in a fight a screen can't open, so the read window only checks once a
    /// second there (Nico 2026-11-29: the overlay must not interfere with the game, "ok on my death timers").
    pub fn nap(&self, now: f64, in_front: bool) -> f64 {
        // an offer on screen, or the shop open with a round owed: read nonstop (Nico 2026-11-28, "augment rounds
        // should capture continuously"), so a reroll and the pick right after it are seen
        if now < self.burst_until
            || (in_front && (!self.offer.is_empty() || (self.owed > 0 && self.dead)))
        {
            0.15
        } else if self.window
            && in_front
            && (self.dead || now - self.alive_at < 15.0 || self.game_time < 90.0)
        {
            0.3
        } else {
            1.0
        }
    }

    /// The game state, every tick. `width` is League's window width in screen pixels. Returns whether to read.
    pub fn game(
        &mut self,
        now: f64,
        game_time: f64,
        level: u32,
        dead: bool,
        headliner: Headliner,
        width: f64,
    ) -> bool {
        self.now = now;
        self.width = width;
        self.game_time = game_time;
        self.level = level;
        // the first screen comes at the start; it can wait and be opened later in the shop, so it is owed like the
        // others until a screen closes (Zeri 2026-11-27, Command Line game)
        if self.last_lvl == 0 && level > 0 && game_time < 120.0 && !self.started {
            self.owed += 1;
        }
        if level > 0 {
            self.started = true;
        }
        for l in AUG_LEVELS {
            if self.last_lvl < l && l <= level {
                self.reached.push((l, now));
                self.owed += 1;
            }
        }
        // Headliners with screens past 15: Pentakill's own cards at 18, Superfans' 5th augment at 21, K/DA's 5th
        // screen somewhere 16-20 (opens the read window, owed once seen)
        let extra: &[u32] = match headliner {
            Headliner::Pentakill => &[18],
            Headliner::Superfans => &[21],
            _ => &[],
        };
        for &l in extra {
            if self.last_lvl < l && l <= level {
                self.reached.push((l, now));
                self.owed += 1;
            }
        }
        self.kda = headliner == Headliner::Kda;
        if self.kda {
            for l in 16..=20 {
                if self.last_lvl < l && l <= level {
                    self.reached.push((l, now));
                }
            }
        }
        self.last_lvl = level;
        // a screen only opens with the shop open (dead or on the spawn platform). Deaths no longer clear what is
        // owed (Shaco 2026-11-27: the last screen, opened later, was never read)
        if self.was_dead && !dead {
            self.alive_at = now;
        }
        if !self.was_dead && dead {
            self.died_at = now;
        }
        self.was_dead = dead;
        self.dead = dead;
        // the first 90 s only until the start screen is done: once it closed with nothing owed, reading on while
        // alive in the fountain found nothing (practice self-play: 48% of the reads made while alive, ~200 a game);
        // a close stays watched 20 s, since a reroll's flip can read as one (Fiora 2026-11-27)
        let just_closed = self.closed.as_ref().is_some_and(|c| now - c.at < 20.0);
        self.window = (game_time < 90.0 && (self.owed > 0 || self.rounds == 0 || just_closed))
            || self.reached.iter().any(|&(_, at)| now - at < 60.0)
            || !self.offer.is_empty()
            || (self.owed > 0 && (dead || now - self.alive_at < 15.0))
            // K/DA's extra screen opens at the next death once the 4 Photocards are in, at any level: owner archive
            // (24 K/DA games, 225 players) has it mid-game for 57% (before round 2 10%, R2-R3 18%, R3-R4 29%, after
            // R4 43%), so under K/DA every death is read (thread "Test every headliner's effect on picks")
            || (self.kda && dead);
        self.window
    }

    fn card_at(&self, x: f64, y_rel: f64) -> Option<usize> {
        zone(y_rel)?;
        let xs = if !self.layout.is_empty() {
            &self.layout
        } else {
            &self.last_xs
        };
        if xs.is_empty() {
            return None;
        }
        let gap = xs
            .windows(2)
            .map(|w| w[1] - w[0])
            .fold(f64::INFINITY, f64::min);
        let gap = if gap.is_finite() {
            gap
        } else {
            self.width / 3.0
        };
        // A screen read without its middle card has its outer two twice a card apart: a click on that middle card
        // went to the nearer outer one (Zeri 2026-12-04, round 3: Take'em Down Down Down's title was read only now and
        // then, the screen became its two neighbours, and the pick marked It's Killing Time). At most a card apart:
        // the last whole row's spacing, else 409 px at 1920 wide (NicoPC's rows: 550 / 959 / 1368).
        let card = if self.spacing > 0.0 {
            self.spacing
        } else {
            self.width * 409.0 / 1920.0
        };
        let gap = if card > 0.0 { gap.min(card) } else { gap };
        let i = (0..xs.len()).min_by(|&a, &b| (x - xs[a]).abs().total_cmp(&(x - xs[b]).abs()))?;
        ((x - xs[i]).abs() <= gap / 2.0).then_some(i)
    }

    /// A click on a card place of the row (3 cards centred in the window, a card apart) with no card read there
    /// (Aurora 2026-12-07, round 3: a reroll's new left card never read, the screen was its two neighbours, and the pick
    /// on it left an earlier click on It's Killing Time to mark at the close).
    fn unread_slot(&self, x: f64, y_rel: f64) -> bool {
        if zone(y_rel).is_none() || self.width <= 0.0 {
            return false;
        }
        let xs = if !self.layout.is_empty() {
            &self.layout
        } else {
            &self.last_xs
        };
        if xs.len() >= 3 {
            return false;
        }
        let card = if self.spacing > 0.0 {
            self.spacing
        } else {
            self.width * 409.0 / 1920.0
        };
        [-1.0, 0.0, 1.0].iter().any(|&k| {
            let slot = self.width / 2.0 + k * card;
            (x - slot).abs() <= card / 2.0 && xs.iter().all(|&c| (c - slot).abs() > card / 2.0)
        })
    }

    /// A title read alone at a click's place in the last 8 s, not on any of this screen's offers nor taken: the card an
    /// unread place holds (Katarina 2026-12-11, round 2). The latest such title.
    fn title_at(&self, now: f64, x: f64, cards: &[i64]) -> Option<i64> {
        let card = if self.spacing > 0.0 {
            self.spacing
        } else {
            self.width * 409.0 / 1920.0
        };
        self.col_seen
            .iter()
            .rev()
            .find(|c| {
                (c.1 - x).abs() <= card / 2.0
                    && now - c.2 < 8.0
                    && c.2 <= now
                    && !cards.contains(&c.0)
                    // nor a card rerolled away from this screen (Sylas 2026-12-09, round 3: the left card's old title
                    // was still in view as the reroll flipped, and the new one never read)
                    && !self.screens.iter().any(|(t, ids)| now - t < 60.0 && ids.contains(&c.0))
                    && !self.picked.contains(&c.0)
                    && !is_band(c.0)
            })
            .map(|c| c.0)
    }

    /// One read of the card area (`None`: no read was possible). `cursor`: where the pointer rests (x, y_rel).
    pub fn read(&mut self, now: f64, read: Option<Read>, cursor: Option<(f64, f64)>) {
        self.now = now;
        let Some(r) = read else { return };
        // every title read, at its place on screen (also lone ones from a screen still sliding in): a quick pick on
        // cards never read whole is placed by its click (Yunara 2026-11-27)
        self.col_seen.retain(|c| now - c.2 < 8.0);
        if !r.ids.is_empty() {
            for (k, &a) in r.ids.iter().enumerate() {
                if let Some(&x) = r.xs.get(k) {
                    self.col_seen.push((a, x, now));
                }
            }
        }
        let mut g: Vec<i64> = Vec::new();
        for c in self.col_seen.iter().rev() {
            if !is_band(c.0) && !self.picked.contains(&c.0) && !g.contains(&c.0) {
                g.push(c.0);
            }
        }
        g.truncate(4);
        self.glimpse = g;
        // a copy from League's covered window may open or change an offer but never closes one
        if r.ids.is_empty() && r.from_window {
            return;
        }
        let xs = r.xs.clone();
        // An augment you already took can't be offered again; a screen has 3 cards (4 with Maestro); text outside
        // the cards can match names, so anything less than a whole evenly spaced row must read the same twice
        // (Nami/Ashe 2026-11-25, "only sees Get Excited" 2026-11-24)
        let mut ids: Option<Vec<i64>> = Some(Vec::new());
        if !r.ids.is_empty() {
            let keep: Vec<usize> = (0..r.ids.len())
                .filter(|&k| !self.picked.contains(&r.ids[k]))
                .collect();
            let raw: Vec<i64> = keep.iter().map(|&k| r.ids[k]).collect();
            let cs: Vec<f64> = if xs.len() == r.ids.len() {
                keep.iter().map(|&k| xs[k]).collect()
            } else {
                Vec::new()
            };
            let prev = self.prev_raw.replace(raw.clone());
            let gaps: Vec<f64> = cs.windows(2).map(|w| w[1] - w[0]).collect();
            let spaced = gaps.len() >= 2
                && gaps.iter().cloned().fold(f64::INFINITY, f64::min) > 0.0
                && gaps.iter().cloned().fold(0.0, f64::max)
                    <= 1.25 * gaps.iter().cloned().fold(f64::INFINITY, f64::min);
            let even = gaps.len() == 3 && spaced;
            let whole = (raw.len() == 3 || raw.len() == 4) && cs.len() == raw.len() && spaced;
            // any read that adds a card not on the offer (a new screen, a reroll) must read the same twice. One misread
            // title, on a screen's first read or during a reroll's flip, was marked as the pick, or made a new screen
            // and an extra round (tests/selfplay.rs, "misread" frames: 87.8% of those picks known before, 100% after;
            // costs one read, 0.15 s, on each new card)
            let changed = raw.iter().filter(|a| !self.offer.contains(a)).count();
            if changed >= 1 && Some(&raw) != prev.as_ref() {
                return;
            }
            if raw.len() < 2
                || raw.len() > 4
                || (raw.len() == 4 && !even)
                || (Some(&raw) != prev.as_ref() && raw != self.offer && !whole)
            {
                ids = if self.offer.is_empty() {
                    Some(Vec::new())
                } else {
                    None
                };
            } else {
                if cs.len() == raw.len() {
                    if whole && raw.len() >= 3 {
                        self.spacing = gaps.iter().cloned().fold(f64::INFINITY, f64::min);
                    }
                    self.last_xs = cs;
                }
                ids = Some(raw);
            }
        } else {
            self.prev_raw = None;
        }
        let Some(ids) = ids else { return };
        if !ids.is_empty() {
            self.accept(now, ids);
        } else if self.offer.is_empty() && self.owed > 0 && !self.early_clicks.is_empty() {
            // only while a round is still owed: after this level's screen closed, clicks are play (Briar R1)
            if let Some(aid) = self.pick_from_columns(now) {
                self.events.push(Event::Closed {
                    cards: vec![aid],
                    pick: Some(aid),
                    replaced: false,
                    cols: true,
                });
                if !is_band(aid) {
                    self.owed = self.owed.saturating_sub(1);
                    self.rounds += 1;
                }
            }
        } else if !self.offer.is_empty() {
            self.gone(now, cursor);
        }
    }

    fn accept(&mut self, now: f64, ids: Vec<i64>) {
        self.misses = 0;
        self.gone_at = None;
        self.blank_at = None;
        self.seen_at = now;
        if self.last_xs.len() == ids.len() {
            self.layout = self.last_xs.clone();
        }
        let (closed_cards, closed_at, closed_level, closed_low, closed_unmarked) =
            match &self.closed {
                Some(c) => (c.cards.clone(), c.at, c.level, c.low, c.unmarked),
                None => (Vec::new(), 0.0, 0, false, false),
            };
        // a reroll's card flip can read as a close: the cards back at the same level with one changed, within 20 s,
        // are that screen rerolled (Fiora 2026-11-27); after a low click any shared card counts (Yunara 2026-11-27)
        let keep = if closed_low {
            1
        } else {
            ids.len().saturating_sub(1)
        };
        let shared = ids.iter().filter(|a| closed_cards.contains(a)).count();
        let rerolled = !closed_cards.is_empty()
            && ids.len() == closed_cards.len()
            && ids.len() > shared
            && shared >= keep
            && closed_level == self.level
            && now - closed_at < 20.0;
        // a screen closed with no pick seen, back with the same cards at the same level, is that round reopened
        // however late (Zeri 2026-12-04, round 3: back 6.4 s after a death's first close)
        let reopened = ids == closed_cards && closed_unmarked && closed_level == self.level;
        if self.offer.is_empty()
            && ((ids == closed_cards && now - closed_at < 6.0) || reopened || rerolled)
        {
            // the same cards again just after a close (alt-tab, card flip): that close was early. Same screen, same
            // round, and the last click on it still counts
            self.offer = ids.clone();
            if self.closed.as_ref().is_some_and(|c| c.extra) {
                // K/DA's extra screen back: not taken yet
                self.extra_taken = self.extra_taken.saturating_sub(1);
                self.extra_screen = true;
                if let Some(c) = self.closed.as_mut() {
                    c.extra = false;
                }
            } else if !ids.iter().all(|&i| is_band(i)) {
                self.rounds = self.rounds.saturating_sub(1);
                self.owed += 1;
            }
            if let Some(c) = self.closed.as_mut() {
                c.unmarked = false;
            }
            if let Some(cm) = self.close_marked.take() {
                if let Some(p) = self.picked.iter().position(|&x| x == cm) {
                    // that close was the screen flipping, so what it marked wasn't picked (Yunara, Irelia 2026-11-27)
                    self.picked.remove(p);
                    self.unmarked.insert(cm);
                    self.events.push(Event::Unmark(cm));
                    if self.auto_pick == Some(cm) {
                        self.auto_pick = None;
                    }
                }
            }
            if rerolled {
                self.last_click = None;
                self.card_clicks.clear();
                self.screens.push((now, ids.clone()));
                self.events.push(Event::Offer(ids));
            }
        } else if ids != self.offer {
            let old = self.offer.clone();
            if !old.is_empty() && !old.iter().any(|a| ids.contains(a)) {
                // a whole new screen straight after another (Shaco 2026-11-27: Pentakill's cards right after round 1's
                // pick): the old screen closed, its last click is its pick
                let click = self.mark_clicked(&old);
                let pick = click.map(|i| old[i]);
                self.events.push(Event::Closed {
                    cards: old.clone(),
                    pick,
                    replaced: true,
                    cols: false,
                });
                let extra = self.count_close(&old);
                self.closed = Some(Closed {
                    cards: old.clone(),
                    at: now,
                    level: self.level,
                    low: false,
                    unmarked: click.is_none(),
                    extra,
                });
                self.close_marked = None;
                self.replaced_at = now;
                self.last_click = None;
            }
            if old.is_empty() || !old.iter().any(|a| ids.contains(a)) {
                // a new screen with no regular round owed, under K/DA: the extra screen (one per game)
                self.extra_screen = self.kda
                    && self.owed == 0
                    && self.extra_taken == 0
                    && !ids.iter().all(|&i| is_band(i));
            }
            self.offer = ids.clone();
            self.last_click = carry_click(self.last_click.take(), &self.card_clicks, &old, &ids);
            // a reroll or a new screen: only clicks on these cards count (a pick on a card the reroll didn't change
            // carries over: Alistar 2026-11-27)
            self.card_clicks.clear();
            self.seen_pick = None;
            self.conflict = None;
            // the carried pick is this screen's last card click, so a play click after the screen goes doesn't replace
            // it (Ahri 2026-12-08, round 3: the pick on No Mana, No Problem came 0.01 s before the reroll's new card
            // was read; a click over the middle card 3 s after the screen went marked Upgrade Zhonya's)
            if let Some(c) = &self.last_click {
                self.card_clicks.push((ids.clone(), c.i, false));
            }
            if old.is_empty() {
                // clicks made before the cards were first read (Alistar 2026-11-27: picked 2 s after the screen opened)
                let early = std::mem::take(&mut self.early_clicks);
                for (x, y, at) in early {
                    // a click made while still reported alive, before the death that opened the shop, was play
                    // (Zeri 2026-12-04, round 3: clicks in a fight 1 s before dying marked Salvation on the screen
                    // read 2 s later)
                    if now - at < 6.0 && at >= self.died_at {
                        if let Some(i) = self.card_at(x, y) {
                            if i < ids.len() {
                                let low = zone(y) == Some(Zone::Reroll);
                                self.card_clicks.push((ids.clone(), i, low));
                                if low {
                                    self.low_at = at;
                                } else {
                                    self.last_click = Some(Click {
                                        cards: ids.clone(),
                                        i,
                                        at,
                                    });
                                }
                            }
                        }
                    }
                }
            }
            self.early_clicks.clear();
            self.screens.push((now, ids.clone()));
            self.events.push(Event::Offer(ids));
        }
    }

    fn gone(&mut self, now: f64, cursor: Option<(f64, f64)>) {
        // The cursor resting on the cards can cover the titles, so an empty read then proves nothing (Irelia
        // 2026-11-27). Empty reads count once the cursor is off the cards, or after 20 s.
        let hover = cursor.is_some_and(|(x, y)| self.card_at(x, y).is_some());
        self.blank_at.get_or_insert(now);
        self.hover_since = if hover {
            Some(self.hover_since.unwrap_or(now))
        } else {
            None
        };
        if !hover || self.hover_since.is_some_and(|h| now - h > 20.0) {
            self.misses += 1;
            self.gone_at.get_or_insert(now);
        }
        // gone for 2 reads and 1.5 s; after a low click only a screen still gone LOW_WAIT s later is a pick
        if self.misses >= 2 && now - self.seen_at >= 1.5 && now - self.low_at >= LOW_WAIT {
            let offer = self.offer.clone();
            let click = self.mark_clicked(&offer);
            let mut pick = click.map(|i| offer[i]);
            let mut cards = offer.clone();
            let unread = self
                .unread_card
                .take()
                .filter(|(c, _)| *c == offer)
                .map(|(_, a)| a);
            if let (None, Some(aid)) = (pick, unread) {
                // the pick was the card at an unread place, its title read alone there before the click
                if !self.picked.contains(&aid) {
                    self.picked.push(aid);
                }
                self.auto_pick = Some(aid);
                cards.push(aid);
                pick = Some(aid);
            }
            self.close_marked = pick;
            self.events.push(Event::Closed {
                cards,
                pick,
                replaced: false,
                cols: unread.is_some() && click.is_none(),
            });
            let extra = self.count_close(&offer);
            self.closed = Some(Closed {
                cards: offer,
                at: now,
                level: self.level,
                low: now - self.low_at < LOW_WAIT + 4.0,
                unmarked: pick.is_none(),
                extra,
            });
            self.offer.clear();
            self.misses = 0;
            self.gone_at = None;
            self.blank_at = None;
            for r in self.reached.iter_mut() {
                r.1 = f64::NEG_INFINITY;
            }
        }
    }

    /// A screen closed: a regular round (owed one fewer, one more round), Pentakill's cards (nothing), or K/DA's extra
    /// screen (one more extra pick). Returns whether it was the extra screen.
    fn count_close(&mut self, cards: &[i64]) -> bool {
        let extra = std::mem::take(&mut self.extra_screen);
        if extra {
            self.extra_taken += 1;
        } else if !cards.iter().all(|&i| is_band(i)) {
            self.owed = self.owed.saturating_sub(1);
            self.rounds += 1;
        }
        extra
    }

    /// The game clock (seconds) from the last `game` tick.
    pub fn game_time(&self) -> f64 {
        self.game_time
    }

    /// K/DA's extra-screen state (`extra_screen`, `extra_taken`) when it changed since the last call, under K/DA only:
    /// what the companion passes to the engine (extraScreen, extraTaken).
    pub fn extra_changed(&mut self) -> Option<(bool, u32)> {
        let now = (self.extra_screen, self.extra_taken);
        (self.kda && self.extra_sent != Some(now)).then(|| {
            self.extra_sent = Some(now);
            now
        })
    }

    /// Marks the card the last click landed on, when it was on these cards. Returns its index.
    fn mark_clicked(&mut self, offer: &[i64]) -> Option<usize> {
        let lc = self.last_click.take()?;
        if lc.cards != offer || self.game_clock() - lc.at > 60.0 {
            return None;
        }
        // two pick clicks on this screen disagree: no mark until a second read agrees (the HUD check, two in a row).
        // Riven 2026-12-18, round 1: Mad Scientist clicked while the 4 cards read whole, the screen read empty under
        // the resting cursor, and a click 4 s later near the top over Fey Magic was marked as the pick
        if self.conflict.as_deref() == Some(offer) {
            self.conflict = None;
            return None;
        }
        // the same card clicked low and again with no new read between: if that was a reroll, the card taken isn't
        // the one read. Better unmarked than wrong
        let same: Vec<&(Vec<i64>, usize, bool)> = self
            .card_clicks
            .iter()
            .filter(|c| c.0 == offer && c.1 == lc.i)
            .collect();
        if same.len() >= 2 && same[..same.len() - 1].iter().any(|c| c.2) {
            return None;
        }
        // a click on the reroll strip is a reroll at least as often as a pick: it marks nothing (Nico 2026-11-27)
        if same.last().is_some_and(|c| c.2) {
            return None;
        }
        let aid = offer[lc.i];
        // a new mark replaces the last one only when that was a card of this same screen (Shaco 2026-11-27)
        if let Some(auto) = self.auto_pick {
            if auto != aid && offer.contains(&auto) {
                self.picked.retain(|&x| x != auto);
            }
        }
        if !self.picked.contains(&aid) {
            self.picked.push(aid);
        }
        self.auto_pick = Some(aid);
        Some(lc.i)
    }

    fn game_clock(&self) -> f64 {
        self.now
    }

    /// A pick on a screen never read whole: a click on a card body at least 2 s ago and a title read in that card's
    /// column within 4 s of it, with another column's title read within 1.5 s of that one (a screen, not a tooltip).
    fn pick_from_columns(&mut self, now: f64) -> Option<i64> {
        let clicks: Vec<(f64, f64, f64)> = self
            .early_clicks
            .iter()
            .cloned()
            .filter(|e| now - e.2 < 8.0)
            .collect();
        self.early_clicks = clicks.iter().cloned().filter(|e| now - e.2 < 2.0).collect();
        // Briar 2026-11-27: clicks from before the last close were that screen's, and a closed screen's cards (last
        // minute) can't be picked again
        let (closed_at, stale): (f64, Vec<i64>) = match &self.closed {
            Some(c) => (
                c.at,
                if now - c.at < 60.0 {
                    c.cards.clone()
                } else {
                    Vec::new()
                },
            ),
            None => (0.0, Vec::new()),
        };
        let w = if self.width > 0.0 { self.width } else { 1920.0 };
        for &(x, y, at) in clicks.iter().rev() {
            if !(now - at >= 2.0 && at > closed_at + 0.5) || zone(y) != Some(Zone::Pick) {
                continue;
            }
            let near: Vec<&(i64, f64, f64)> = self
                .col_seen
                .iter()
                .filter(|c| {
                    // seen before the click (up to 4 s), never only after it: clicks before a screen are play
                    // (Riven 2026-11-28: clicks while alive just before death picked a card that came 2 s later)
                    at - c.2 < 4.0
                        && c.2 - at <= 0.5
                        && !self.picked.contains(&c.0)
                        && !stale.contains(&c.0)
                })
                .collect();
            let here: Vec<&&(i64, f64, f64)> =
                near.iter().filter(|c| (c.1 - x).abs() < 0.1 * w).collect();
            let other = near.iter().any(|c| {
                (c.1 - x).abs() >= 0.15 * w && here.iter().any(|h| (c.2 - h.2).abs() < 1.5)
            });
            if here.is_empty() || !other {
                continue;
            }
            // titles that disagree at the click's column (a misread frame): the one read most, seen at least twice,
            // else unknown (practice self-play: a start screen up 1 s took a misread title)
            let count = |a: i64| here.iter().filter(|c| c.0 == a).count();
            let latest = here.iter().max_by(|a, b| a.2.total_cmp(&b.2))?.0;
            let aid = if here.iter().all(|c| c.0 == latest) {
                latest
            } else {
                let best = here
                    .iter()
                    .map(|c| c.0)
                    .max_by_key(|&a| (count(a), a == latest))?;
                let tied = here
                    .iter()
                    .any(|c| c.0 != best && count(c.0) == count(best));
                if count(best) < 2 || tied {
                    continue;
                }
                best
            };
            self.early_clicks.clear();
            if !self.picked.contains(&aid) {
                self.picked.push(aid);
            }
            self.auto_pick = Some(aid);
            return Some(aid);
        }
        None
    }

    /// A left click on League's window: x in screen pixels, y_rel how far down the window (0 top, 1 bottom).
    pub fn click(&mut self, now: f64, x: f64, y_rel: f64) {
        self.now = now;
        let (closed_cards, closed_at, closed_unmarked) = match &self.closed {
            Some(c) => (c.cards.clone(), c.at, c.unmarked),
            None => (Vec::new(), 0.0, false),
        };
        let mut late = self.offer.is_empty()
            && !closed_cards.is_empty()
            && closed_unmarked
            && now - closed_at < 4.0;
        // ... only for a screen you were clicking on (Briar 2026-11-27: a card set nobody clicked went away and play
        // clicks 2 s later "picked" Biggest Snowball Ever)
        late = late && self.card_clicks.iter().any(|c| c.0 == closed_cards);
        // new cards replaced the screen under the cursor: a click within a reaction time was meant for the old ones
        if !self.offer.is_empty()
            && !closed_cards.is_empty()
            && closed_unmarked
            && now - self.replaced_at < REACT
        {
            late = true;
        }
        let cards = if late {
            closed_cards
        } else {
            self.offer.clone()
        };
        if cards.is_empty() {
            if self.window {
                self.early_clicks.retain(|e| now - e.2 < 6.0);
                let n = self.early_clicks.len();
                if n > 5 {
                    self.early_clicks.drain(..n - 5);
                }
                self.early_clicks.push((x, y_rel, now));
                self.burst_until = now + 2.5;
            }
            return;
        }
        // A card body of this screen was clicked, then the screen read gone: clicks now are play, not picks. The close
        // waits LOW_WAIT s after a reroll click, and a click in that wait replaced the pick (Karma 2026-12-04, round 4:
        // Critical Healing clicked, the screen gone 0.25 s later, then a click 3 s later near the top of the window,
        // above the middle card, "picked" Searing Dawn). Not after a reroll click: the flip reads empty too, and the
        // pick comes during it (Yuumi 2026-12-03, round 4: Circle of Death clicked while a reroll flipped).
        // Also after a pick on a card never read (Aurora 2026-12-07, round 3: Take'em Down Down Down rerolled in
        // unread, clicked, the screen gone, then a play click 3 s later near the top "picked" It's Killing Time).
        let picked_then_gone = self.gone_at.is_some_and(|g| {
            now - g > REACT
                && (self
                    .last_click
                    .as_ref()
                    .is_some_and(|c| c.cards == cards && c.at < g)
                    && self
                        .card_clicks
                        .last()
                        .is_some_and(|c| c.0 == cards && !c.2)
                    || self
                        .unread_click
                        .as_ref()
                        .is_some_and(|(c, at)| *c == cards && *at < g))
        });
        if !late && picked_then_gone {
            return;
        }
        self.burst_until = now + 2.5;
        let Some(i) = self.card_at(x, y_rel) else {
            // a pick on a card never read: an earlier click on a read card isn't the pick (Aurora 2026-12-07, round 3)
            if self.unread_slot(x, y_rel) {
                self.last_click = None;
                if zone(y_rel) == Some(Zone::Pick) {
                    self.unread_click = Some((cards.clone(), now));
                    self.unread_card = self.title_at(now, x, &cards).map(|a| (cards.clone(), a));
                }
            }
            return;
        };
        if zone(y_rel) == Some(Zone::Pick) {
            // a pick click on a read card replaces one on an unread place
            self.unread_card = None;
        }
        if i >= cards.len() {
            return;
        }
        let low = zone(y_rel) == Some(Zone::Reroll);
        if low {
            self.low_at = now;
            self.burst_until = now + LOW_WAIT + 1.0;
        }
        self.card_clicks.retain(|c| c.0 == cards);
        self.card_clicks.push((cards.clone(), i, low));
        if !low && zone(y_rel) == Some(Zone::Pick) {
            if self.blank_at.is_none() && !late {
                self.seen_pick = Some((cards.clone(), i));
                self.conflict = None;
            } else if self
                .seen_pick
                .as_ref()
                .is_some_and(|(c, k)| *c == cards && *k != i)
            {
                self.conflict = Some(cards.clone());
            }
        }
        self.last_click = Some(Click {
            cards: cards.clone(),
            i,
            at: now,
        });
        if late && !low {
            if let Some(c) = self.closed.as_mut() {
                c.unmarked = false;
            }
            if let Some(k) = self.mark_clicked(&cards) {
                self.events.push(Event::Late(cards[k]));
            }
        }
    }

    /// The cards of the screens offered in the last 90 s (the round just played, rerolls included; Pentakill's own
    /// cards left out), for the HUD check.
    pub fn round_cards(&self) -> Vec<i64> {
        let mut out: Vec<i64> = Vec::new();
        for (at, ids) in &self.screens {
            if self.now - at < 90.0 {
                for &a in ids {
                    if !is_band(a) && !out.contains(&a) {
                        out.push(a);
                    }
                }
            }
        }
        out
    }

    /// The HUD's newest augment slot shows `shown`, one of `round_cards()`, with `filled` slots in all (the app's
    /// hud.rs). It becomes this round's pick: it replaces a different card of the same round marked as picked (a
    /// wrong mark; only the newest pick), or is added when fewer picks are known than slots are filled (a missed pick).
    pub fn hud(&mut self, filled: usize, shown: i64) {
        if !self.offer.is_empty() || self.picked.contains(&shown) {
            return;
        }
        let round = self.round_cards();
        if !round.contains(&shown) {
            return;
        }
        // a HUD slot with no pick fills first: rounds opened back to back share the 90 s card window, so the round
        // before's pick is among "this round's" cards (Yuumi 2026-12-07: level 15's second round, missed, replaced
        // the first round's pick). Only then can the newest pick be a wrong mark of this round (an earlier round's
        // card read again must stay).
        // A missed pick only when a closed round has none: the HUD's slot count also holds K/DA's band augments, so
        // more slots than picks alone is no missed round (Katarina 2026-12-09: the band slot made round 1's HUD read
        // an extra pick, and the wrong click mark stayed). The newest slot is this round's only if the HUD shows at
        // least as many slots as picks: a short count reads an older slot (Ashe 2026-12-09: 1 slot filled at round 3,
        // whose Scopier Weapons icon matched Scopiest Weapons and replaced the right Dual Wield).
        let missed = (self.picked.len() as u32) < self.rounds + self.extra_taken;
        let last = self.picked.len().checked_sub(1);
        let replaced = if missed && self.picked.len() < filled {
            self.picked.push(shown);
            None
        } else if let Some(p) = last.filter(|&p| {
            // Pandora's Box and Transmute turn their own slot into a random augment, so that slot's icon never names
            // the pick (Singed 2026-12-18: Pandora's Box's slot showed a drawn augment that looked like Triggered
            // Inferno, a card of the same round, and the pick became Triggered Inferno)
            filled >= self.picked.len()
                && round.contains(&self.picked[p])
                && !is_random_draw(self.picked[p])
        }) {
            Some(std::mem::replace(&mut self.picked[p], shown))
        } else {
            return;
        };
        self.auto_pick = Some(shown);
        self.events.push(Event::Hud {
            pick: shown,
            replaced,
        });
    }

    /// The post-game list (exact): replaces what was read live.
    pub fn end_of_game(&mut self, augs: &[i64]) {
        if !augs.is_empty() {
            self.picked = augs.to_vec();
        }
    }
}

/// A click on the cards before a reroll's new cards were read: kept when it was a pick (not on the reroll strip) on
/// a card still offered, at that card's new place.
fn carry_click(
    last: Option<Click>,
    clicks: &[(Vec<i64>, usize, bool)],
    old: &[i64],
    new: &[i64],
) -> Option<Click> {
    let last = last?;
    if last.cards != old || new.is_empty() {
        return None;
    }
    let id = *old.get(last.i)?;
    let j = new.iter().position(|&a| a == id)?;
    if clicks
        .last()
        .is_some_and(|c| c.0 == old && c.1 == last.i && c.2)
    {
        return None;
    }
    Some(Click {
        cards: new.to_vec(),
        i: j,
        at: last.at,
    })
}
