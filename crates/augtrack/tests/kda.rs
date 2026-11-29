//! K/DA's extra screen (engine #849, thread "Test every headliner's effect on picks"): it opens at the next death once
//! the 4 Photocards are in, at any level (owner archive: mid-game for 57% of players). A screen that opens with no
//! regular round owed is that extra screen: it is read while dead at any level, is not counted as a round, and is
//! reported as `extra_screen` while up and in `extra_taken` once closed.
use augtrack::{Headliner, Read, Tracker};

const XS: [f64; 3] = [550.5, 959.5, 1368.5];

fn read(t: &mut Tracker, now: f64, ids: &[i64]) {
    t.read(
        now,
        Some(Read {
            ids: ids.to_vec(),
            xs: XS[..ids.len()].to_vec(),
            from_window: false,
            blank: false,
        }),
        None,
    );
}

/// A screen up for 3 s, picked (card 0), then gone for 3 s.
fn screen(t: &mut Tracker, now: &mut f64, gt: f64, lvl: u32, hl: Headliner, ids: &[i64]) {
    for _ in 0..10 {
        t.game(*now, gt, lvl, true, hl, 1920.0);
        read(t, *now, ids);
        *now += 0.3;
    }
    t.click(*now, XS[0], 0.40);
    *now += 0.3;
    for _ in 0..10 {
        t.game(*now, gt, lvl, true, hl, 1920.0);
        read(t, *now, &[]);
        *now += 0.3;
    }
}

fn alive(t: &mut Tracker, now: &mut f64, gt: f64, lvl: u32, hl: Headliner) {
    t.game(*now, gt, lvl, false, hl, 1920.0);
    *now += 100.0;
    t.game(*now, gt + 100.0, lvl, false, hl, 1920.0);
}

#[test]
fn kda_extra_screen_between_rounds_is_not_a_round() {
    let hl = Headliner::Kda;
    let mut t = Tracker::new();
    let mut now = 0.0;
    screen(&mut t, &mut now, 30.0, 3, hl, &[1001, 1002, 1003]); // start screen
    assert_eq!((t.rounds, t.extra_taken, t.owed), (1, 0, 0));
    alive(&mut t, &mut now, 200.0, 7, hl);
    screen(&mut t, &mut now, 400.0, 7, hl, &[1011, 1012, 1013]); // level 7
    assert_eq!((t.rounds, t.extra_taken), (2, 0));
    alive(&mut t, &mut now, 500.0, 9, hl);
    // a death at level 9 with nothing owed: the read window is open under K/DA
    assert!(t.game(now, 700.0, 9, true, hl, 1920.0));
    for _ in 0..10 {
        t.game(now, 700.0, 9, true, hl, 1920.0);
        read(&mut t, now, &[1021, 1022, 1023]);
        now += 0.3;
    }
    assert!(
        t.extra_screen,
        "a screen with no round owed under K/DA is the extra one"
    );
    t.click(now, XS[0], 0.40);
    now += 0.3;
    for _ in 0..10 {
        t.game(now, 700.0, 9, true, hl, 1920.0);
        read(&mut t, now, &[]);
        now += 0.3;
    }
    assert!(!t.extra_screen);
    assert_eq!((t.rounds, t.extra_taken, t.picked.len()), (2, 1, 3));
    // level 11 is a regular round again, and a second screen with nothing owed is not taken as another extra
    alive(&mut t, &mut now, 800.0, 11, hl);
    screen(&mut t, &mut now, 1000.0, 11, hl, &[1031, 1032, 1033]);
    assert_eq!((t.rounds, t.extra_taken), (3, 1));
    alive(&mut t, &mut now, 1100.0, 12, hl);
    for _ in 0..10 {
        t.game(now, 1300.0, 12, true, hl, 1920.0);
        read(&mut t, now, &[1041, 1042, 1043]);
        now += 0.3;
    }
    assert!(!t.extra_screen);
}

#[test]
fn without_kda_a_death_with_nothing_owed_reads_nothing() {
    let hl = Headliner::None;
    let mut t = Tracker::new();
    let mut now = 0.0;
    screen(&mut t, &mut now, 30.0, 3, hl, &[1001, 1002, 1003]);
    alive(&mut t, &mut now, 400.0, 5, hl);
    assert!(!t.game(now, 700.0, 5, true, hl, 1920.0));
    assert_eq!(t.extra_taken, 0);
}

#[test]
fn kda_extra_screen_rerolled_stays_extra() {
    let hl = Headliner::Kda;
    let mut t = Tracker::new();
    let mut now = 0.0;
    screen(&mut t, &mut now, 30.0, 3, hl, &[1001, 1002, 1003]);
    alive(&mut t, &mut now, 400.0, 5, hl);
    for _ in 0..10 {
        t.game(now, 600.0, 5, true, hl, 1920.0);
        read(&mut t, now, &[1021, 1022, 1023]);
        now += 0.3;
    }
    assert!(t.extra_screen);
    // a reroll of one card: the cards flip (a short gap), then the same screen with one card changed
    t.click(now, XS[1], 0.72);
    now += 0.3;
    for _ in 0..3 {
        t.game(now, 600.0, 5, true, hl, 1920.0);
        read(&mut t, now, &[]);
        now += 0.3;
    }
    for _ in 0..10 {
        t.game(now, 600.0, 5, true, hl, 1920.0);
        read(&mut t, now, &[1021, 1029, 1023]);
        now += 0.3;
    }
    assert!(t.extra_screen, "a reroll keeps the extra screen");
    assert_eq!((t.rounds, t.extra_taken), (1, 0));
}
