//! Whole games from practice self-play (Nico 2026-11-29: "For hardest/least predictable, try to find solutions and use
//! practice simulator to test"). web/tests/unit/engine-selfplay.test.ts plays games through the engine and records
//! every augment screen with its rerolls and pick, the level each minute and the headliner (tests/data/
//! selfplay-seq.json, ENGINE_SELFPLAY_SEQUENCES). This test turns each game into what the app would see: the screen
//! reads, the clicks, deaths, the HUD icon after each pick and the post-game list, with faults injected per screen, and
//! scores the tracker's picks against the truth.
//!
//! Release gate (same as sim.rs): no game may end with a wrong pick live or after the post-game list, and every
//! game's rounds and K/DA extra screens must count right. Unknown picks are counted and reported, not failed (the HUD
//! and the post-game list fill them).
//!
//! The cases nothing else covered: K/DA's extra screen at a later death, Superfans' 5th augment at 21, Maestro's 4 cards,
//! several rerolls on one screen, and the HUD's role over a whole game. AUGTRACK_SELFPLAY=<file> runs another file,
//! AUGTRACK_SELFPLAY_OUT=<file> writes the score table as JSON.

use augtrack::{Headliner, Read, Tracker};
use serde_json::Value;
use std::collections::BTreeMap;

/// League's window widths tried (16:9 at 720p-1440p, and a 21:9 width); card columns scale with it
const WIDTHS: [f64; 5] = [1280.0, 1600.0, 1920.0, 2560.0, 3440.0];
const PICK_Y: f64 = 0.40;
const LOW_Y: f64 = 0.72;
/// The read is one tick behind a click (the app samples the button every 40 ms)
const CLICK_TICK: f64 = 0.04;

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.f()
    }
}

/// Card columns: 3 cards at 30/50/70% of the width, Maestro's 4 spread the same way (estimated layout)
fn cols(n: usize, w: f64) -> Vec<f64> {
    let f: &[f64] = match n {
        4 => &[0.23, 0.41, 0.59, 0.77],
        _ => &[0.3, 0.5, 0.7],
    };
    f.iter().map(|x| x * w).collect()
}

#[derive(Clone, Debug)]
enum Show {
    Empty,
    Cards(Vec<i64>),
    /// Some titles only (a card mid-flip, a screen sliding in), at their columns
    Lone(Vec<(i64, f64)>),
}

/// Faults, one per screen (none for most)
const FAULTS: [&str; 11] = [
    "none",
    "drop",         // 30% of reads fail (None) or come back empty
    "capture_gap",  // no read at all for 1-3 s around the pick
    "alt_tab", // League covered while the last cards are up: reads copied from its window, possibly stale
    "rapid",   // rerolls and the pick as fast as a person can click (0.4-0.7 s after each new card)
    "partial_flip", // during a reroll's flip the other cards still read
    "late_open", // the screen opens up to 50 s after the death started (the shop opened later)
    "hud_missing", // no HUD icon after the pick
    "blank",   // exclusive Fullscreen: every read black
    "misread", // OCR names one card as another augment on 15% of reads (one card, one frame at a time)
    "slow_flip", // a reroll's new card takes 2-5.5 s to show (Yunara 2026-11-27: up to ~4 s)
];

struct Script {
    spans: Vec<(f64, f64, Show)>,
    clicks: Vec<(f64, f64, f64)>,
    dead: Vec<(f64, f64)>,
    /// No read possible
    gaps: Vec<(f64, f64)>,
    /// League covered: reads from its window; `stale` keeps showing what was up when it was covered
    away: Vec<(f64, f64, bool)>,
    drop: Vec<(f64, f64)>,
    blank: Vec<(f64, f64)>,
    hud: Vec<(f64, usize, i64)>,
    misread: Vec<(f64, f64)>,
    width: f64,
    /// level from this game time on (screens reached)
    level_at: Vec<(f64, u32)>,
}

struct Screen {
    open: f64,
    close: f64,
    extra: bool,
    pick: i64,
    fault: &'static str,
}

fn headliner(h: &Value) -> (Headliner, &'static str) {
    match h.as_str() {
        Some("K/DA") => (Headliner::Kda, "K/DA"),
        Some("Superfans") => (Headliner::Superfans, "Superfans"),
        Some("Maestro") => (Headliner::None, "Maestro"),
        Some("Command Line") => (Headliner::None, "Command Line"),
        Some("HEARTSTEEL") => (Headliner::None, "HEARTSTEEL"),
        _ => (Headliner::None, "none"),
    }
}

/// One game's screens turned into reads and clicks.
fn script(g: &Value, rng: &mut Rng, fault_rate: f64) -> (Script, Vec<Screen>) {
    let mut s = Script {
        spans: vec![],
        clicks: vec![],
        dead: vec![],
        gaps: vec![],
        away: vec![],
        drop: vec![],
        blank: vec![],
        hud: vec![],
        misread: vec![],
        width: WIDTHS[(rng.next() % WIDTHS.len() as u64) as usize],
        level_at: vec![],
    };
    let mut out = vec![];
    let mut busy_until = 0.0f64;
    let mut picks = 0usize;
    let hl = g["headliner"].as_str().unwrap_or("");
    for sc in g["screens"].as_array().unwrap() {
        let t = sc["t"].as_f64().unwrap();
        let extra = sc["extra"].as_bool().unwrap();
        let level = sc["level"].as_u64().unwrap() as u32;
        let mut cards: Vec<i64> = sc["cards"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_i64().unwrap())
            .collect();
        let xs = cols(cards.len(), s.width);
        let fault = if rng.f() < fault_rate {
            FAULTS[1 + (rng.next() % (FAULTS.len() as u64 - 1)) as usize]
        } else {
            "none"
        };
        // when the shop opens: the start screen on the platform; a regular one at a death after the level; K/DA's
        // extra at a later death (the self-play draws it right after its round); Superfans' 5th at level 21
        let death = if t == 0.0 && !extra {
            rng.u(1.0, 8.0)
        } else if extra {
            (t + rng.u(40.0, 120.0)).max(busy_until + 30.0)
        } else {
            (t + rng.u(0.0, 40.0)).max(busy_until + 20.0)
        };
        if extra && hl == "Superfans" {
            s.level_at.push((death - 5.0, 21));
        } else if !extra {
            s.level_at.push((death - 5.0, level));
        }
        let wait = if fault == "late_open" {
            rng.u(10.0, 50.0)
        } else {
            rng.u(0.3, 2.5)
        };
        let open = death + wait;
        let mut now = open;
        // slides in: one title first, a third of the time
        if rng.f() < 0.33 {
            let k = (rng.next() % cards.len() as u64) as usize;
            let a = rng.u(0.2, 0.6);
            s.spans
                .push((now, now + a, Show::Lone(vec![(cards[k], xs[k])])));
            now += a;
        }
        let react = |rng: &mut Rng| {
            if fault == "rapid" {
                rng.u(0.4, 0.7)
            } else {
                rng.u(0.6, 3.5)
            }
        };
        let mut pick = 0;
        let mut close = now;
        for st in sc["steps"].as_array().unwrap() {
            let dwell = react(rng);
            if let Some(col) = st.get("reroll") {
                let col = col.as_u64().unwrap() as usize;
                let to = st["to"].as_i64().unwrap();
                let lc = now + dwell;
                s.spans.push((now, lc + 0.15, Show::Cards(cards.clone())));
                s.clicks.push((lc, xs[col], LOW_Y));
                let flip = if fault == "slow_flip" {
                    rng.u(2.0, 5.5)
                } else {
                    rng.u(0.3, 1.6)
                };
                let mid = if fault == "partial_flip" {
                    Show::Lone(
                        cards
                            .iter()
                            .enumerate()
                            .filter(|(k, _)| *k != col)
                            .map(|(k, &a)| (a, xs[k]))
                            .collect(),
                    )
                } else {
                    Show::Empty
                };
                s.spans.push((lc + 0.15, lc + flip, mid));
                cards[col] = to;
                now = lc + flip;
            } else {
                let col = st["pick"].as_u64().unwrap() as usize;
                pick = st["id"].as_i64().unwrap();
                assert_eq!(
                    cards[col], pick,
                    "game {} screen {t}: pick not on its column",
                    g["g"]
                );
                // alt-tab: League covered while the last cards are up (no click can reach it then), back before the pick
                let dwell = if fault == "alt_tab" {
                    rng.u(3.0, 15.0)
                } else {
                    dwell
                };
                let pc = now + dwell;
                let gone = pc + rng.u(0.1, 0.35);
                s.spans.push((now, gone, Show::Cards(cards.clone())));
                s.clicks.push((pc, xs[col], PICK_Y));
                close = gone;
                if fault == "capture_gap" {
                    let a = pc - rng.u(0.2, 1.5);
                    s.gaps.push((a, a + rng.u(1.0, 3.0)));
                }
                if fault == "alt_tab" {
                    let a = now + rng.u(0.3, dwell - 1.5);
                    s.away.push((a, pc - rng.u(0.3, 1.0), rng.f() < 0.5));
                }
                break;
            }
        }
        if fault == "drop" {
            s.drop.push((open, close + 1.0));
        }
        if fault == "misread" {
            s.misread.push((open, close + 1.0));
        }
        if fault == "blank" {
            s.blank.push((open - 1.0, close + 1.0));
        }
        picks += 1;
        if fault != "hud_missing" {
            s.hud.push((close + rng.u(1.5, 20.0), picks, pick));
        }
        let end = close + rng.u(1.0, 8.0);
        // the start screen is on the spawn platform, alive (Live Client Data says not dead)
        if !(t == 0.0 && !extra) {
            s.dead.push((death, end));
        }
        busy_until = end;
        out.push(Screen {
            open,
            close,
            extra,
            pick,
            fault,
        });
    }
    // other deaths with no screen (every one is read under K/DA)
    let length = g["length"].as_f64().unwrap();
    let mut t = 60.0;
    while t < length {
        t += rng.u(60.0, 180.0);
        let d = rng.u(8.0, 30.0);
        if !s
            .dead
            .iter()
            .any(|&(a, b)| t < b + 10.0 && a < t + d + 10.0)
            && t + d < length
        {
            s.dead.push((t, t + d));
        }
    }
    (s, out)
}

fn inside(v: &[(f64, f64)], t: f64) -> bool {
    v.iter().any(|&(a, b)| a <= t && t < b)
}

fn show_at(s: &Script, t: f64) -> Show {
    s.spans
        .iter()
        .find(|(a, b, _)| *a <= t && t < *b)
        .map(|x| x.2.clone())
        .unwrap_or(Show::Empty)
}

fn to_read(sh: &Show, xs_for: impl Fn(usize) -> Vec<f64>) -> Read {
    match sh {
        Show::Empty => Read::default(),
        Show::Cards(ids) => Read {
            ids: ids.clone(),
            xs: xs_for(ids.len()),
            ..Default::default()
        },
        Show::Lone(v) => Read {
            ids: v.iter().map(|p| p.0).collect(),
            xs: v.iter().map(|p| p.1).collect(),
            ..Default::default()
        },
    }
}

struct Outcome {
    /// per screen: fault, extra screen, headliner, pick known live
    rows: Vec<(&'static str, bool, &'static str, bool)>,
    wrong_live: Vec<i64>,
    wrong_final: Vec<i64>,
    rounds: (u32, u32),
    extra: (u32, u32),
    faults: Vec<&'static str>,
    /// screen reads made while alive and while dead, and seconds of the game
    reads: (u32, u32, f64),
}

fn play(g: &Value, seed: u64, fault_rate: f64, use_hud: bool) -> Outcome {
    let mut rng = Rng::new(seed);
    let (s, screens) = script(g, &mut rng, fault_rate);
    let (hl, hl_name) = headliner(&g["headliner"]);
    let levels: Vec<u32> = g["levels"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_u64().unwrap() as u32)
        .collect();
    // the game runs past its recorded length when a screen was drawn near the end (the nexus falls after it closes)
    let length = g["length"]
        .as_f64()
        .unwrap()
        .max(screens.last().map_or(0.0, |x| x.close + 15.0));
    let level = |t: f64| {
        let m = ((t / 60.0) as usize).min(levels.len() - 1);
        let reached = s
            .level_at
            .iter()
            .filter(|x| x.0 <= t)
            .map(|x| x.1)
            .max()
            .unwrap_or(1);
        levels[m].max(reached)
    };
    let mut t = Tracker::new();
    let mut now = 0.0;
    let (mut reads_alive, mut reads_dead) = (0u32, 0u32);
    let mut ci = 0;
    let mut clicks = s.clicks.clone();
    clicks.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut hud = s.hud.clone();
    hud.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut hi = 0;
    let mut cursor: Option<(f64, f64)> = None;
    // what League's own window showed when it was covered (a stale copy)
    let mut frozen: Option<Show> = None;
    let w = s.width;
    let xs_for = |n: usize| cols(n, w);
    while now <= length {
        let dead = inside(&s.dead, now);
        let in_front = !s.away.iter().any(|&(a, b, _)| a <= now && now < b);
        let want = t.game(now, now, level(now), dead, hl, w);
        while ci < clicks.len() && clicks[ci].0 <= now {
            let (at, x, y) = clicks[ci];
            t.click(at + CLICK_TICK, x, y);
            cursor = Some((x, y));
            ci += 1;
        }
        while use_hud && hi < hud.len() && hud[hi].0 <= now {
            t.hud(hud[hi].1, hud[hi].2);
            hi += 1;
        }
        let sh = show_at(&s, now);
        let read = if inside(&s.gaps, now) {
            None
        } else if inside(&s.blank, now) {
            Some(Read {
                blank: true,
                ..Default::default()
            })
        } else if let Some(&(_, _, stale)) = s.away.iter().find(|&&(a, b, _)| a <= now && now < b) {
            if frozen.is_none() {
                frozen = Some(sh.clone());
            }
            let src = if stale {
                frozen.clone().unwrap()
            } else {
                sh.clone()
            };
            Some(Read {
                from_window: true,
                ..to_read(&src, xs_for)
            })
        } else if inside(&s.drop, now) && rng.f() < 0.3 {
            if rng.f() < 0.5 {
                None
            } else {
                Some(Read::default())
            }
        } else if inside(&s.misread, now) && rng.f() < misread_rate() {
            let mut r = to_read(&sh, xs_for);
            if !r.ids.is_empty() {
                let k = (rng.next() % r.ids.len() as u64) as usize;
                r.ids[k] = 1000 + (rng.next() % 2300) as i64;
            }
            Some(r)
        } else {
            Some(to_read(&sh, xs_for))
        };
        if in_front {
            frozen = None;
        }
        if want {
            if dead {
                reads_dead += 1;
            } else {
                reads_alive += 1;
            }
            t.read(now, read, cursor);
        }
        now += t.nap(now, in_front);
    }
    if std::env::var("AUGTRACK_SELFPLAY_DEBUG")
        .is_ok_and(|v| v.parse::<u64>().ok() == g["g"].as_u64())
    {
        for sc in &screens {
            eprintln!(
                "screen open {:.1} close {:.1} extra {} pick {} fault {}",
                sc.open, sc.close, sc.extra, sc.pick, sc.fault
            );
        }
        eprintln!(
            "dead {:?}\nlevel_at {:?}\naway {:?}\nclicks {:?}\ndrop {:?}",
            s.dead, s.level_at, s.away, s.clicks, s.drop
        );
        for e in &t.events {
            eprintln!("{e:?}");
        }
        eprintln!("picked {:?} rounds {} owed {}", t.picked, t.rounds, t.owed);
    }
    let truth: Vec<i64> = screens.iter().map(|x| x.pick).collect();
    let live = t.picked.clone();
    let rounds = (t.rounds, screens.iter().filter(|x| !x.extra).count() as u32);
    let extra = (
        t.extra_taken,
        screens.iter().filter(|x| x.extra).count() as u32,
    );
    let wrong_live: Vec<i64> = live
        .iter()
        .copied()
        .filter(|a| !truth.contains(a))
        .collect();
    let rows = screens
        .iter()
        .map(|sc| (sc.fault, sc.extra, hl_name, live.contains(&sc.pick)))
        .collect();
    t.end_of_game(&truth);
    let wrong_final = t
        .picked
        .iter()
        .copied()
        .filter(|a| !truth.contains(a))
        .collect();
    let faults = screens
        .iter()
        .map(|x| x.fault)
        .filter(|f| *f != "none")
        .collect();
    Outcome {
        rows,
        wrong_live,
        wrong_final,
        rounds,
        extra,
        faults,
        reads: (reads_alive, reads_dead, length),
    }
}

fn load() -> Value {
    let path = std::env::var("AUGTRACK_SELFPLAY").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/selfplay-seq.json").to_string()
    });
    serde_json::from_str(&std::fs::read_to_string(path).expect("self-play sequences")).unwrap()
}

#[derive(Default, Clone, Copy)]
struct Tally {
    screens: u32,
    at_close: u32,
    live: u32,
}

fn pct(a: u32, n: u32) -> f64 {
    if n == 0 {
        0.0
    } else {
        (1000.0 * a as f64 / n as f64).round() / 10.0
    }
}

#[test]
fn selfplay_games_mark_no_wrong_pick() {
    let d = load();
    let games = d["games"].as_array().unwrap();
    let runs: u64 = std::env::var("AUGTRACK_SELFPLAY_RUNS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3);
    let mut by_fault: BTreeMap<String, Tally> = BTreeMap::new();
    let mut by_hl: BTreeMap<String, Tally> = BTreeMap::new();
    let mut fails: Vec<String> = vec![];
    let mut n_games = 0;
    // the reader's load on the game: reads while alive (in a fight) and while dead, per minute of game
    let (mut alive_reads, mut dead_reads, mut minutes) = (0u64, 0u64, 0.0f64);
    for run in 0..runs {
        for g in games {
            let gid = g["g"].as_u64().unwrap();
            let seed = gid * 7919 + run * 104_729 + 1;
            let rate: f64 = std::env::var("AUGTRACK_SELFPLAY_FAULTS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(0.5);
            let tag = format!(
                "game {gid} run {run} ({})",
                g["headliner"].as_str().unwrap_or("none")
            );
            for use_hud in [false, true] {
                let o = play(g, seed, rate, use_hud);
                let tag = format!(
                    "{tag} {:?}{}",
                    o.faults,
                    if use_hud { "" } else { " no HUD" }
                );
                if !o.wrong_live.is_empty() {
                    fails.push(format!("{tag}: wrong live pick {:?}", o.wrong_live));
                }
                if !o.wrong_final.is_empty() {
                    fails.push(format!("{tag}: wrong final pick {:?}", o.wrong_final));
                }
                // rounds: never more than were played; exact unless a screen was never readable (exclusive
                // Fullscreen, or no capture for its whole time up). Superfans' 5th augment at 21 is counted as a round
                // by the tracker (only K/DA's screen is `extra_screen`), so it is expected among the rounds.
                let unreadable = o
                    .faults
                    .iter()
                    .any(|f| *f == "blank" || *f == "capture_gap");
                let (want_r, want_x) = if g["headliner"] == "Superfans" {
                    (o.rounds.1 + o.extra.1, 0)
                } else {
                    (o.rounds.1, o.extra.1)
                };
                if o.rounds.0 > want_r || (!unreadable && o.rounds.0 != want_r) {
                    fails.push(format!("{tag}: rounds {} of {want_r}", o.rounds.0));
                }
                if o.extra.0 > want_x || (!unreadable && o.extra.0 != want_x) {
                    fails.push(format!("{tag}: extra screens {} of {want_x}", o.extra.0));
                }
                if !use_hud {
                    n_games += 1;
                    alive_reads += o.reads.0 as u64;
                    dead_reads += o.reads.1 as u64;
                    minutes += o.reads.2 / 60.0;
                }
                for (fault, extra, hl, live) in o.rows {
                    let key = if extra {
                        format!("{hl} extra")
                    } else {
                        hl.to_string()
                    };
                    for (m, k) in [(&mut by_fault, fault.to_string()), (&mut by_hl, key)] {
                        let e = m.entry(k).or_default();
                        if use_hud {
                            e.screens += 1;
                            e.live += live as u32;
                        } else {
                            e.at_close += live as u32;
                        }
                    }
                }
            }
        }
    }
    let table = |m: &BTreeMap<String, Tally>| {
        m.iter()
            .map(|(k, v)| {
                serde_json::json!({ "key": k, "screens": v.screens, "known_screen_only_pct": pct(v.at_close, v.screens),
                    "known_with_hud_pct": pct(v.live, v.screens) })
            })
            .collect::<Vec<_>>()
    };
    let report = serde_json::json!({
        "engine": d["engine"], "games": n_games, "runs": runs, "fault_rate": 0.5,
        "reads_per_min_alive": (alive_reads as f64 / minutes * 100.0).round() / 100.0,
        "reads_per_min_dead": (dead_reads as f64 / minutes * 100.0).round() / 100.0,
        "failures": fails.len(), "failure_list": fails, "by_fault": table(&by_fault), "by_headliner": table(&by_hl),
    });
    eprintln!("{}", serde_json::to_string_pretty(&report).unwrap());
    if let Ok(p) = std::env::var("AUGTRACK_SELFPLAY_OUT") {
        std::fs::write(p, serde_json::to_string_pretty(&report).unwrap()).unwrap();
    }
    assert!(
        fails.is_empty(),
        "{} failures:\n{}",
        fails.len(),
        fails
            .iter()
            .take(40)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

/// Share of reads with one card misnamed on a "misread" screen (AUGTRACK_SELFPLAY_MISREAD, default 0.15)
fn misread_rate() -> f64 {
    std::env::var("AUGTRACK_SELFPLAY_MISREAD")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0.15)
}
