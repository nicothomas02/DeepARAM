//! Clicks after a screen went away are play, not picks. Two logged rounds from the owner's PC (inputs.jsonl
//! excerpts), replayed through the tracker as the app feeds it.
//!
//! Karma 2026-12-04, round 4: Critical Healing clicked, the screen read gone 0.25 s later, then the close waited for
//! the reroll click's LOW_WAIT, and a click 3 s later near the top of the window (above the middle card) marked
//! Searing Dawn. Yuumi 2026-12-03, round 4: a reroll's flip read empty, and the pick (Circle of Death) came during it:
//! that click must still count.
use augtrack::{Headliner, Read, Tracker};
use serde_json::Value;

fn nums(v: &Value) -> Vec<f64> {
    v.as_array()
        .map(|a| a.iter().filter_map(Value::as_f64).collect())
        .unwrap_or_default()
}

// the logs are read next to this file, so the C++ parity crate (apps/native/readers/parity) runs these too
fn replay(text: &str) -> Tracker {
    let mut t = Tracker::new();
    for line in text.lines() {
        let e: Value = serde_json::from_str(line).unwrap();
        let now = e["now"].as_f64().unwrap();
        if let Some(g) = e.get("game").and_then(Value::as_array) {
            let gt = g[0].as_f64().unwrap();
            let lv = g[1].as_u64().unwrap() as u32;
            let dead = g[2].as_bool().unwrap_or(false);
            t.game(
                now,
                gt,
                lv,
                dead,
                Headliner::None,
                g[3].as_f64().unwrap_or(1920.0),
            );
        } else if e.get("read").is_some() {
            let r = &e["read"];
            let read = (!r.is_null()).then(|| Read {
                ids: r["ids"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(Value::as_i64)
                    .collect(),
                xs: nums(&r["xs"]),
                from_window: r["from_window"].as_bool().unwrap_or(false),
                blank: r["blank"].as_bool().unwrap_or(false),
            });
            let c = nums(&e["cursor"]);
            t.read(now, read, (c.len() == 2).then(|| (c[0], c[1])));
        } else if let Some(c) = e.get("click") {
            let c = nums(c);
            t.click(now, c[0], c[1]);
        }
    }
    t
}

#[test]
fn a_click_after_the_screen_went_away_does_not_replace_the_pick() {
    let t = replay(include_str!("data/karma-2026-12-04-round4.jsonl"));
    assert!(t.picked.contains(&1118), "Critical Healing: {:?}", t.picked);
    assert!(
        !t.picked.contains(&1072),
        "Searing Dawn wasn't picked: {:?}",
        t.picked
    );
}

#[test]
fn a_pick_during_a_reroll_flip_still_counts() {
    let t = replay(include_str!("data/yuumi-2026-12-03-round4.jsonl"));
    assert_eq!(t.picked, vec![1015]);
}

#[test]
fn a_click_on_an_unread_middle_card_marks_neither_neighbour() {
    // Zeri 2026-12-04, round 3: Take'em Down Down Down's title (the middle card) read only now and then, so the screen
    // was its two neighbours, 818 px apart; the pick on the middle card marked It's Killing Time, the right one
    let t = replay(include_str!("data/zeri-2026-12-04-round3.jsonl"));
    assert!(
        !t.picked.contains(&1211),
        "It's Killing Time wasn't picked: {:?}",
        t.picked
    );
    assert!(
        !t.picked.contains(&1092),
        "Vulnerability wasn't picked: {:?}",
        t.picked
    );
}

#[test]
fn a_click_in_a_fight_just_before_dying_is_not_a_pick() {
    // Zeri 2026-12-04, round 3 (level 15): two clicks in a fight, then a death 1 s later; the screen that death opened
    // was first read 2 s after the clicks, and they marked Salvation (the middle card). The screen read gone once,
    // came back with the same cards 6.4 s later, and Still Here (the right card) was picked: one round, one pick.
    // The excerpt starts at round 2 (Soul Siphon), whose whole row sets the card layout.
    let t = replay(include_str!("data/zeri-2026-12-04-round3-death.jsonl"));
    assert_eq!(t.picked, vec![1077, 3131]);
    assert_eq!(t.rounds, 2);
}

fn row(ids: &[i64], xs: &[f64]) -> Option<Read> {
    Some(Read {
        ids: ids.to_vec(),
        xs: xs.to_vec(),
        from_window: false,
        blank: false,
    })
}

/// A screen read as two cards: an earlier click on a read card, then the pick on the place of the card never read.
fn unread_left_card(last: (f64, f64)) -> Tracker {
    let mut t = Tracker::new();
    t.game(0.0, 30.0, 1, false, Headliner::None, 1920.0);
    // the start screen, read whole (sets the card spacing), picked on the right card
    t.read(1.0, row(&[1077, 1092, 1131], &[550.0, 959.0, 1368.0]), None);
    t.read(1.2, row(&[1077, 1092, 1131], &[550.0, 959.0, 1368.0]), None);
    t.click(2.0, 1368.0, 0.3);
    for k in 0..4 {
        t.read(2.5 + k as f64 * 0.3, row(&[], &[]), None);
    }
    t.game(30.0, 400.0, 7, true, Headliner::None, 1920.0);
    // Aurora 2026-12-07, round 3: the left card was rerolled and never read again
    t.read(31.0, row(&[1211, 1129], &[959.5, 1369.0]), None);
    t.read(31.2, row(&[1211, 1129], &[959.5, 1369.0]), None);
    t.click(33.0, 959.5, 0.3);
    t.read(33.5, row(&[1211, 1129], &[959.5, 1369.0]), None);
    t.click(35.0, last.0, last.1);
    for k in 0..6 {
        t.read(35.3 + k as f64 * 0.4, row(&[], &[]), None);
    }
    t
}

#[test]
fn a_pick_on_a_card_never_read_leaves_the_round_unmarked() {
    let t = unread_left_card((489.0, 0.335));
    assert_eq!(t.rounds, 2, "{:?}", t.picked);
    assert!(
        !t.picked.contains(&1211),
        "It's Killing Time wasn't picked: {:?}",
        t.picked
    );
    // the HUD then shows the real pick, which isn't a card read this round: nothing else gets marked
    assert_eq!(t.picked, vec![1131]);
}

#[test]
fn a_click_off_the_row_keeps_the_earlier_pick() {
    // a click outside every card place (the window's far left) is play: the click on It's Killing Time still counts
    let t = unread_left_card((60.0, 0.335));
    assert_eq!(t.picked, vec![1131, 1211]);
}

#[test]
fn a_play_click_after_a_pick_on_a_card_never_read_marks_nothing() {
    // Aurora 2026-12-07, round 3 as logged (game 5693756059): the left card's reroll was never read, the pick on its
    // place came 1.8 s later, the screen read gone, and a play click 3 s after that (near the top, over the middle
    // card) marked It's Killing Time while the close still waited for the reroll click
    let mut t = Tracker::new();
    t.game(0.0, 30.0, 1, false, Headliner::None, 1920.0);
    t.read(1.0, row(&[1077, 1092, 1131], &[550.0, 959.0, 1368.0]), None);
    t.read(1.2, row(&[1077, 1092, 1131], &[550.0, 959.0, 1368.0]), None);
    t.click(2.0, 1368.0, 0.3);
    for k in 0..4 {
        t.read(2.5 + k as f64 * 0.3, row(&[], &[]), None);
    }
    t.game(30.0, 400.0, 7, true, Headliner::None, 1920.0);
    t.read(
        31.0,
        row(&[1098, 1211, 1129], &[550.5, 959.5, 1369.0]),
        None,
    );
    t.read(
        31.2,
        row(&[1098, 1211, 1129], &[550.5, 959.5, 1369.0]),
        None,
    );
    t.click(38.5, 538.0, 0.704);
    t.read(38.85, row(&[1211, 1129], &[959.5, 1369.0]), None);
    t.read(39.2, row(&[1211, 1129], &[959.5, 1369.0]), None);
    t.click(40.33, 489.0, 0.335);
    t.read(40.65, row(&[], &[]), None);
    t.click(41.32, 1254.0, 0.976);
    t.read(41.6, row(&[], &[]), None);
    t.click(42.9, 1221.0, 0.983);
    t.read(43.1, row(&[], &[]), None);
    t.click(43.46, 1111.0, 0.161);
    for k in 0..6 {
        t.read(43.8 + k as f64 * 0.4, row(&[], &[]), None);
    }
    assert_eq!(t.rounds, 2, "{:?}", t.picked);
    assert_eq!(t.picked, vec![1131], "It's Killing Time wasn't picked");
}

#[test]
fn a_play_click_after_a_carried_pick_does_not_replace_it() {
    // Ahri 2026-12-08, round 3 (game 5695142222): the middle and left cards rerolled, the pick on the right card (No
    // Mana, No Problem) came 0.01 s before the left reroll's new card was read, so it was carried onto the new row;
    // the screen read gone, and a play click 3 s later near the top, over the middle card, marked Upgrade Zhonya's.
    // The excerpt starts at round 2 (Electrocute), whose whole row sets the card layout.
    let t = replay(include_str!("data/ahri-2026-12-08-round3.jsonl"));
    assert_eq!(t.picked, vec![3051, 3059]);
}

#[test]
fn a_pick_on_an_unread_place_takes_the_title_read_alone_there() {
    // Katarina 2026-12-10, round 2 (game 5695859350): the left card rerolled into Take'em Down Down Down, read once on
    // its own at the left place, then the screen read as its two neighbours; the pick click on the left place marked
    // nothing. The excerpt starts at round 2's screen.
    let t = replay(include_str!("data/katarina-2026-12-10-round2.jsonl"));
    assert_eq!(t.picked, vec![3116]);
}

#[test]
fn the_hud_never_renames_a_pandoras_box_pick() {
    // Singed 2026-12-18, round 3 (game 5700792399): Triggered Inferno rerolled into Pandora's Box, taken; Pandora's
    // slot then showed a drawn augment the HUD reader matched to Triggered Inferno, a card of that round, and the pick
    // became Triggered Inferno. Pandora's Box and Transmute change their own slot, so its icon can't name the pick.
    let mut t = Tracker::new();
    t.game(0.0, 600.0, 11, true, Headliner::None, 1920.0);
    t.read(1.0, row(&[2005, 1323, 2115], &[550.0, 959.5, 1368.5]), None);
    t.read(1.2, row(&[2005, 1323, 2115], &[550.0, 959.5, 1368.5]), None);
    t.click(3.0, 550.0, 0.85); // reroll the left card
    t.read(
        4.0,
        row(&[12317, 1323, 2115], &[550.0, 959.5, 1368.5]),
        None,
    );
    t.read(
        4.2,
        row(&[12317, 1323, 2115], &[550.0, 959.5, 1368.5]),
        None,
    );
    t.click(6.0, 550.0, 0.45);
    for k in 0..12 {
        t.read(6.5 + k as f64 * 0.5, row(&[], &[]), None);
    }
    assert_eq!(t.picked, vec![12317]);
    t.hud(1, 2005);
    t.hud(1, 2005);
    assert_eq!(t.picked, vec![12317]);
}
