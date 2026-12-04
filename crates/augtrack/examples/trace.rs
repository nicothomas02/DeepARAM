//! Replays one recorded game (inputs.jsonl) through the tracker and prints what it decided, input by input:
//! every click with the screen up at that moment, every event, and the reads that changed the cards.
//! `cargo run --example trace -- <path to inputs.jsonl>`. Read-only; for finding why a round stayed unmarked.
use augtrack::{Headliner, Read, Tracker};
use serde_json::Value;

fn ids(v: &Value) -> Vec<i64> {
    v.as_array()
        .map(|a| a.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default()
}
fn nums(v: &Value) -> Vec<f64> {
    v.as_array()
        .map(|a| a.iter().filter_map(Value::as_f64).collect())
        .unwrap_or_default()
}

fn main() {
    let path = std::env::args().nth(1).expect("path to inputs.jsonl");
    let text = std::fs::read_to_string(path).expect("read inputs.jsonl");
    let mut t = Tracker::new();
    let mut level = 0;
    let mut last_ids: Vec<i64> = Vec::new();
    // the app's own resume (apps/desktop ingame.rs replay_inputs) joins up a restart's clock jump the same way
    let (mut shift, mut last_raw, mut last_now) = (0.0, f64::NEG_INFINITY, 0.0);
    for line in text.lines() {
        let Ok(e) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let raw = e["now"].as_f64().unwrap_or(0.0);
        if raw + 1.0 < last_raw {
            shift = last_now - raw;
            println!(
                "{last_now:8.2} -- the app restarted: its clock went back to {raw:.2}, joined up"
            );
        }
        last_raw = raw;
        let now = raw + shift;
        last_now = now;
        if let Some(g) = e.get("game").and_then(Value::as_array) {
            let gt = g.first().and_then(Value::as_f64).unwrap_or(0.0);
            let lv = g.get(1).and_then(Value::as_u64).unwrap_or(0) as u32;
            let dead = g.get(2).and_then(Value::as_bool).unwrap_or(false);
            let width = g.get(3).and_then(Value::as_f64).unwrap_or(1920.0);
            if lv != level {
                println!(
                    "{now:8.2} level {lv} (game {gt:.0} s){}",
                    if dead { " dead" } else { "" }
                );
                level = lv;
            }
            t.game(now, gt, lv, dead, Headliner::None, width);
        } else if e.get("read").is_some() {
            let r = &e["read"];
            let read = (!r.is_null()).then(|| Read {
                ids: ids(&r["ids"]),
                xs: nums(&r["xs"]),
                from_window: r["from_window"].as_bool().unwrap_or(false),
                blank: r["blank"].as_bool().unwrap_or(false),
            });
            if let Some(rd) = &read {
                if rd.ids != last_ids {
                    println!("{now:8.2}   read {:?} xs {:?}", rd.ids, rd.xs);
                    last_ids = rd.ids.clone();
                }
            }
            let c = nums(&e["cursor"]);
            t.read(now, read, (c.len() == 2).then(|| (c[0], c[1])));
        } else if let Some(c) = e.get("click") {
            let c = nums(c);
            if c.len() == 2 {
                println!(
                    "{now:8.2}   click x {:.0} y {:.3} | offer {:?} window {}",
                    c[0], c[1], t.offer, t.window
                );
                t.click(now, c[0], c[1]);
            }
        } else if let Some(f) = e.get("hud").and_then(Value::as_u64) {
            if let Some(shows) = e.get("shows").and_then(Value::as_i64) {
                t.hud(f as usize, shows);
            }
        }
        for ev in std::mem::take(&mut t.events) {
            println!("{now:8.2} >> {ev:?}");
        }
    }
    println!("picked {:?}, rounds {}", t.picked, t.rounds);
}
