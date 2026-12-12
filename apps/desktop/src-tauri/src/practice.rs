// Practice Tool sessions (owner's PC; Nico 2026-12-10 idea 5, sessions 2026-12-11): checks League's Practice Tool can
// settle for the items the simulator may have wrong (deeparam.com/data/practice-drills.json,
// simulator/tools/practice_drills.py). One session per champion, most played first (this account's own games), so
// one Practice Tool game covers all of that champion's items: at level 18 the champion alone, then with its two usual
// items, then each item to check in turn on top of those (sell the last, buy the next, stand still a moment). Items
// the simulator is unsure of come first, then the champion's other usual items.
//
// While the Practice Tool runs, the in-game watcher hands each Live Client Data check here (every second): the game's
// own stat sheet (activePlayer.championStats) is noted once it holds still for two checks (a buy or level-up in
// between is never taken half done), to practice/readings.jsonl. Each item's verdict compares its step (its reading
// minus the usual items') with the simulator's, whose sheets use Summoner's Rift's numbers (the Practice Tool is
// Summoner's Rift: no Mayhem values). The companion shows the sessions and verdicts between games, never in one
// (Practice Tool games aren't Mayhem games, and Mayhem games never come here). Readings go up with the archive
// (archive.rs) for `practice_drills.py grade --lock`, which locks the matched ones as game-verified simulator tests.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::ingame::{champion_alias, my_row};

/// The game mode Live Client Data reports for the Practice Tool.
pub(crate) const PRACTICE_MODE: &str = "PRACTICETOOL";
const DRILLS_URL: &str = "https://deeparam.com/data/practice-drills.json";
/// The sessions change once a week (the Simulator accuracy run); a fresh copy at most every 6 hours.
const REFRESH: Duration = Duration::from_secs(6 * 3600);
/// Trinkets, wards, potions, elixirs and Poro-Snax: never part of a step, so they don't spoil a match.
const IGNORED_ITEMS: [u64; 15] =
    [3340, 3363, 3364, 2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3513, 2052];
/// Sessions shown at once (the rest wait their turn).
const SHOW_OPEN: usize = 3;
/// How often the watcher checks while the Practice Tool runs (a buy is read after about two of these).
pub(crate) const PRACTICE_EVERY: Duration = Duration::from_secs(1);

/// The last sheet seen (its signature) and whether it was noted.
static LAST: Mutex<Option<(String, bool)>> = Mutex::new(None);

fn dir(app: &AppHandle) -> Option<PathBuf> {
    let base = app.path().app_data_dir().ok()?;
    crate::owner_dir(&base).then(|| base.join("practice"))
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// A step's items, or a reading's, as compared: sorted, without the ones that never count.
pub fn own_items(ids: impl IntoIterator<Item = u64>) -> Vec<u64> {
    let mut v: Vec<u64> = ids.into_iter().filter(|i| *i != 0 && !IGNORED_ITEMS.contains(i)).collect();
    v.sort_unstable();
    v
}

/// One Live Client Data answer (/allgamedata) -> {champ, level, items, stats}, or None when it isn't a full one.
pub fn reading(all: &Value) -> Option<Value> {
    let me = all["activePlayer"]["riotId"].as_str().or_else(|| all["activePlayer"]["summonerName"].as_str())?;
    let row = my_row(me, all["allPlayers"].as_array()?)?;
    let champ = row["rawChampionName"].as_str().and_then(champion_alias)?;
    let level = all["activePlayer"]["level"].as_u64()?;
    let stats = all["activePlayer"]["championStats"].as_object().filter(|s| !s.is_empty())?;
    let items = own_items(row["items"].as_array()?.iter().filter_map(|i| i["itemID"].as_u64()));
    Some(json!({"champ": champ, "level": level, "items": items, "stats": stats}))
}

fn sig(r: &Value) -> String {
    json!([r["champ"], r["level"], r["items"]]).to_string()
}

/// A Live Client Data check while the Practice Tool runs (in-game watcher, every PRACTICE_EVERY). Notes the sheet once it
/// held still for two checks, then tells the companion.
pub fn tick(app: &AppHandle, agent: &ureq::Agent) {
    let Some(dir) = dir(app) else { return };
    let Some(r) = crate::ingame::live(agent, "/allgamedata").as_ref().and_then(reading) else { return };
    let s = sig(&r);
    let note = {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        match last.as_mut() {
            Some((was, noted)) if *was == s => !std::mem::replace(noted, true),
            _ => {
                *last = Some((s, false));
                false
            }
        }
    };
    if !note {
        return;
    }
    let _ = fs::create_dir_all(&dir);
    let mut line = r;
    line["at"] = json!(now_secs());
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(dir.join("readings.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
    if let Some(win) = app.get_webview_window(crate::companion::LABEL) {
        let _ = win.eval("window.drillsChanged && window.drillsChanged()");
    }
}

fn readings(dir: &Path) -> Vec<Value> {
    fs::read_to_string(dir.join("readings.jsonl"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect()
}

/// The sessions: the saved copy, refreshed from the site when it's older than REFRESH (or missing).
fn drills(dir: &Path) -> Value {
    let path = dir.join("drills.json");
    let fresh = fs::metadata(&path).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e < REFRESH));
    if !fresh {
        if let Some(d) = ureq::get(DRILLS_URL).call().ok().and_then(|mut r| r.body_mut().read_json::<Value>().ok()) {
            if d["sessions"].is_array() {
                let _ = fs::create_dir_all(dir);
                let _ = fs::write(&path, d.to_string());
                return d;
            }
        }
    }
    fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

fn ids(v: &Value) -> Vec<u64> {
    own_items(v.as_array().into_iter().flatten().filter_map(Value::as_u64))
}

/// Whether two values of a stat differ past the drill file's tolerance ([kind "rel" | "abs", tolerance]).
fn past(tol: &Value, game: f64, sim: f64, scale: f64) -> bool {
    let t = tol[1].as_f64().unwrap_or(0.02);
    let allow = if tol[0].as_str() == Some("abs") { t } else { t * scale.abs().max(1.0) };
    (game - sim).abs() > allow
}

/// The items a step's reading holds: none alone, the usual items (context), or those plus the step's item.
fn step_items(session: &Value, step: &Value) -> Vec<u64> {
    match step["step"].as_str() {
        Some("alone") => Vec::new(),
        Some("item") => {
            let mut v = ids(&session["steps"][1]["items"]);
            v.extend(step["item"]["id"].as_u64());
            own_items(v)
        }
        _ => ids(&session["steps"][1]["items"]),
    }
}

/// A session's state from the readings, the same as simulator/tools/practice_drills.py verdict(): which steps are
/// read, and for each item step read after the usual items, its verdict (the item's step, game vs simulator, stat by
/// stat: "match" or "off"); null for an item not read yet.
pub fn verdict(session: &Value, tolerance: &Value, readings: &[Value]) -> Value {
    let steps = session["steps"].as_array().cloned().unwrap_or_default();
    let level = session["level"].as_u64();
    let want: Vec<Vec<u64>> = steps.iter().map(|st| step_items(session, st)).collect();
    let mut got: Vec<Option<&Value>> = vec![None; steps.len()];
    for r in readings.iter().filter(|r| r["champ"] == session["champ"] && r["stats"].is_object()) {
        if r["level"].as_u64() != level {
            continue;
        }
        let have = ids(&r["items"]);
        for (n, w) in want.iter().enumerate() {
            if *w == have {
                got[n] = Some(&r["stats"]); // the latest reading of a step wins
            }
        }
    }
    let read: Vec<bool> = got.iter().map(Option::is_some).collect();
    let mut out = json!({"read": read, "items": []});
    if let (Some(alone), Some(exp)) = (got.first().copied().flatten(), steps.first()) {
        let off: Vec<&str> = exp["expect"]
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(s, e)| {
                alone[s.as_str()].as_f64().is_some_and(|g| {
                    tolerance[s.as_str()].is_array() && past(&tolerance[s.as_str()], g, e.as_f64().unwrap_or(0.0), g)
                })
            })
            .map(|(s, _)| s.as_str())
            .collect();
        out["aloneOff"] = json!(off);
    }
    let ctx = got.get(1).copied().flatten();
    let items: Vec<Value> = steps
        .iter()
        .zip(&got)
        .skip(2)
        .map(|(st, g)| {
            let (Some(ctx), Some(g)) = (ctx, g) else { return Value::Null };
            let mut step = serde_json::Map::new();
            let mut off = Vec::new();
            for s in st["checks"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                let (Some(g0), Some(g1)) = (ctx[s].as_f64(), g[s].as_f64()) else { continue };
                let (e0, e1) =
                    (steps[1]["expect"][s].as_f64().unwrap_or(0.0), st["expect"][s].as_f64().unwrap_or(0.0));
                let (game, sim) = (g1 - g0, e1 - e0);
                step.insert(s.into(), json!([game, sim]));
                if past(&tolerance[s], game, sim, g1) {
                    off.push(s);
                }
            }
            json!({"id": st["id"], "status": if off.is_empty() { "match" } else { "off" }, "off": off, "itemStep": step})
        })
        .collect();
    out["items"] = json!(items);
    out
}

/// Champions this account can play in the Practice Tool (owned or free this week), from the League client; None
/// while it's closed.
fn playable() -> Option<Vec<String>> {
    let lcu = crate::sharing::Lcu::find()?;
    let list = lcu.get("/lol-champions/v1/owned-champions-minimal").ok()?;
    Some(
        list.as_array()?
            .iter()
            .filter(|c| c["ownership"]["owned"].as_bool() == Some(true) || c["freeToPlay"].as_bool() == Some(true))
            .filter_map(|c| c["alias"].as_str().map(str::to_owned))
            .collect(),
    )
}

/// The companion's Practice Tool card (owner's PC; null elsewhere): up to three unfinished sessions this account can
/// play, most played champion first (its own games in the archive; Nico 2026-12-11), each with its steps and which
/// are read; and every item verdict so far, the ones the simulator gets wrong first.
#[tauri::command]
pub fn practice_drills(app: AppHandle) -> Value {
    let Some(dir) = dir(&app) else { return Value::Null };
    let d = drills(&dir);
    let Some(list) = d["sessions"].as_array() else { return Value::Null };
    let rs = readings(&dir);
    let can = playable();
    let games = crate::stats::champion_games(&app);
    let mut done = Vec::new();
    let mut open = Vec::new();
    let mut left = 0;
    for (rank, s) in list.iter().enumerate() {
        let v = verdict(s, &d["tolerance"], &rs);
        let steps = s["steps"].as_array().map_or(&[][..], Vec::as_slice);
        for (st, it) in steps.iter().skip(2).zip(v["items"].as_array().into_iter().flatten()) {
            if it.is_object() {
                done.push(json!({"champ": s["champ"], "champName": s["champName"], "item": st["item"],
                    "why": st["why"], "status": it["status"], "off": it["off"], "itemStep": it["itemStep"]}));
            }
        }
        let finished = v["read"].as_array().is_some_and(|r| r.iter().all(|b| b.as_bool() == Some(true)));
        let mine =
            can.as_ref().is_none_or(|c| c.iter().any(|a| a.eq_ignore_ascii_case(s["champ"].as_str().unwrap_or(""))));
        if finished || !mine {
            continue;
        }
        left += 1;
        let played = s["championId"].as_u64().and_then(|c| games.get(&c)).copied().unwrap_or(0);
        let mut row = s.clone();
        row["games"] = json!(played);
        row["verdict"] = v;
        open.push((played, rank, row));
    }
    // most played first; the file's order (most unsure first) breaks ties and orders champions never played
    open.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    done.sort_by_key(|x| x["status"] != "off");
    let open: Vec<Value> = open.into_iter().take(SHOW_OPEN).map(|(_, _, r)| r).collect();
    let _ = fs::write(dir.join("verdicts.json"), json!({"at": now_secs(), "done": done}).to_string());
    json!({"date": d["date"], "level": d["level"], "done": done, "open": open, "left": left})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> Value {
        json!({
            "id": "jhin", "champ": "Jhin", "championId": 202, "level": 18,
            "steps": [
                {"step": "alone", "items": [], "expect": {"attackDamage": 190.0, "maxHealth": 2274.0}},
                {"step": "context", "items": [6676, 3031], "expect": {"attackDamage": 300.0, "abilityHaste": 0.0}},
                {"step": "item", "id": "jhin-axiom_arc", "item": {"key": "axiom_arc", "id": 6696},
                 "checks": ["attackDamage", "abilityHaste"], "expect": {"attackDamage": 379.2, "abilityHaste": 20.0}},
                {"step": "item", "id": "jhin-bloodthirster", "item": {"key": "bloodthirster", "id": 3072},
                 "checks": ["attackDamage"], "expect": {"attackDamage": 374.0}},
            ]
        })
    }

    fn tol() -> Value {
        json!({"attackDamage": ["rel", 0.02], "abilityHaste": ["abs", 1.0], "maxHealth": ["rel", 0.02]})
    }

    fn read(items: &[u64], ad: f64, ah: f64, hp: f64) -> Value {
        json!({"champ": "Jhin", "level": 18, "items": items, "stats": {"attackDamage": ad, "abilityHaste": ah, "maxHealth": hp}})
    }

    #[test]
    fn a_reading_comes_from_the_players_own_row() {
        let all = json!({
            "activePlayer": {"riotId": "Me#1", "level": 18, "championStats": {"attackDamage": 190.0}},
            "allPlayers": [
                {"riotId": "Dummy#1", "rawChampionName": "game_character_displayname_Ahri", "items": []},
                {"riotId": "Me#1", "rawChampionName": "game_character_displayname_Jhin",
                 "items": [{"itemID": 3340}, {"itemID": 6696}, {"itemID": 3031}]},
            ],
        });
        let r = reading(&all).unwrap();
        assert_eq!(r["champ"], "Jhin");
        assert_eq!(r["items"], json!([3031, 6696])); // trinket left out, sorted
        assert!(reading(&json!({"activePlayer": {"riotId": "Me#1"}})).is_none());
    }

    #[test]
    fn each_item_gets_its_verdict_once_it_and_the_usual_items_are_read() {
        let v = verdict(&session(), &tol(), &[read(&[], 190.0, 0.0, 2274.0)]);
        assert_eq!(v["read"], json!([true, false, false, false]));
        assert_eq!(v["items"], json!([null, null]));
        let v = verdict(
            &session(),
            &tol(),
            &[read(&[6676, 3031], 300.0, 0.0, 2274.0), read(&[6696, 3031, 6676], 379.0, 20.0, 2274.0)],
        );
        assert_eq!(v["read"], json!([false, true, true, false]));
        assert_eq!(v["items"][0]["status"], "match");
        assert!(v["items"][1].is_null());
        assert!(v["aloneOff"].is_null());
    }

    #[test]
    fn the_items_step_settles_it_whatever_the_champion_alone_shows() {
        // a base-stat difference on the champion alone (+600 health) shows on the first step only
        let rs = [
            read(&[3340], 190.0, 0.0, 2874.0),
            read(&[3031, 6676], 300.0, 0.0, 2874.0),
            read(&[6696, 3031, 6676], 379.0, 20.0, 2874.0),
            read(&[3072, 3031, 6676], 374.0, 0.0, 2874.0),
        ];
        let v = verdict(&session(), &tol(), &rs);
        assert_eq!(v["items"][0]["status"], "match");
        assert_eq!(v["items"][1]["status"], "match");
        assert_eq!(v["aloneOff"], json!(["maxHealth"]));
        // the game gives 10 more AD for Axiom Arc than the simulator: off on attackDamage only
        let mut rs = rs.to_vec();
        rs.push(read(&[6696, 3031, 6676], 389.2, 20.0, 2874.0));
        let v = verdict(&session(), &tol(), &rs);
        assert_eq!(v["items"][0]["status"], "off");
        assert_eq!(v["items"][0]["off"], json!(["attackDamage"]));
        assert_eq!(v["items"][1]["status"], "match");
        // another level doesn't count
        let v = verdict(
            &session(),
            &tol(),
            &[json!({"champ": "Jhin", "level": 17, "items": [], "stats": {"attackDamage": 1.0}})],
        );
        assert_eq!(v["read"], json!([false, false, false, false]));
    }
}
