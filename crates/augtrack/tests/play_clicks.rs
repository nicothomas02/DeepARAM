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

fn replay(file: &str) -> Tracker {
    let text = std::fs::read_to_string(format!("{}/tests/data/{file}", env!("CARGO_MANIFEST_DIR")))
        .unwrap();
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
    let t = replay("karma-2026-12-04-round4.jsonl");
    assert!(t.picked.contains(&1118), "Critical Healing: {:?}", t.picked);
    assert!(
        !t.picked.contains(&1072),
        "Searing Dawn wasn't picked: {:?}",
        t.picked
    );
}

#[test]
fn a_pick_during_a_reroll_flip_still_counts() {
    let t = replay("yuumi-2026-12-03-round4.jsonl");
    assert_eq!(t.picked, vec![1015]);
}

#[test]
fn a_click_on_an_unread_middle_card_marks_neither_neighbour() {
    // Zeri 2026-12-04, round 3: Take'em Down Down Down's title (the middle card) read only now and then, so the screen
    // was its two neighbours, 818 px apart; the pick on the middle card marked It's Killing Time, the right one
    let t = replay("zeri-2026-12-04-round3.jsonl");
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
    let t = replay("zeri-2026-12-04-round3-death.jsonl");
    assert_eq!(t.picked, vec![1077, 3131]);
    assert_eq!(t.rounds, 2);
}
