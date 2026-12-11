// Practice Tool drills (owner's PC; Nico 2026-12-10, idea 5): short checks for the items the simulator gets most
// wrong that League's Practice Tool can test (deeparam.com/data/practice-drills.json, simulator/tools/practice_drills.py).
//
// Each drill is three readings at level 18: the champion alone, with its two usual items, then with the drill's item.
// While the Practice Tool runs, the in-game watcher hands each Live Client Data check here: the game's own stat sheet
// (activePlayer.championStats) is noted once it holds still for two checks (a buy or level-up in between is never
// taken half done), to practice/readings.jsonl. A drill's verdict compares the item's step (third reading minus the
// second) with the simulator's, so what Summoner's Rift does differently to the champion alone cancels out. The
// companion shows the drills and their verdicts between games, never in one (Practice Tool games aren't Mayhem
// games, and Mayhem games never come here). Readings go up with the archive (archive.rs) for
// `practice_drills.py grade --lock`, which locks the matched ones as game-verified simulator tests.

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
/// The drills change once a week (the Simulator accuracy run); a fresh copy at most every 6 hours.
const REFRESH: Duration = Duration::from_secs(6 * 3600);
/// Trinkets, wards, potions, elixirs and Poro-Snax: never part of a drill, so they don't spoil a match.
const IGNORED_ITEMS: [u64; 15] =
    [3340, 3363, 3364, 2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3513, 2052];
/// Open drills shown at once (the rest wait their turn).
const SHOW_OPEN: usize = 3;

/// The last sheet seen (its signature) and whether it was noted.
static LAST: Mutex<Option<(String, bool)>> = Mutex::new(None);

fn dir(app: &AppHandle) -> Option<PathBuf> {
    let base = app.path().app_data_dir().ok()?;
    crate::owner_dir(&base).then(|| base.join("practice"))
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// A drill's items, or a reading's, as compared: sorted, without the ones that never count.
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

/// A Live Client Data check while the Practice Tool runs (in-game watcher, every 5 seconds). Notes the sheet once it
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

/// The drills: the saved copy, refreshed from the site when it's older than REFRESH (or missing).
fn drills(dir: &Path) -> Value {
    let path = dir.join("drills.json");
    let fresh = fs::metadata(&path).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e < REFRESH));
    if !fresh {
        if let Some(d) = ureq::get(DRILLS_URL).call().ok().and_then(|mut r| r.body_mut().read_json::<Value>().ok()) {
            if d["drills"].is_array() {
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

/// A drill's state from the readings: which steps are read and, once all are, its verdict (the item's step, game vs
/// simulator, stat by stat: "match" or "off"), the same as simulator/tools/practice_drills.py verdict().
pub fn verdict(drill: &Value, tolerance: &Value, readings: &[Value]) -> Value {
    let steps = drill["steps"].as_array().cloned().unwrap_or_default();
    let mut got: Vec<Option<&Value>> = vec![None; steps.len()];
    for r in readings.iter().filter(|r| r["champ"] == drill["champ"] && r["stats"].is_object()) {
        for (n, st) in steps.iter().enumerate() {
            if r["level"].as_u64() == st["level"].as_u64() && ids(&r["items"]) == ids(&st["items"]) {
                got[n] = Some(&r["stats"]); // the latest reading of a step wins
            }
        }
    }
    let read: Vec<bool> = got.iter().map(Option::is_some).collect();
    if steps.len() != 3 || got.iter().any(Option::is_none) {
        return json!({"read": read});
    }
    let (ctx, full) = (got[1].unwrap(), got[2].unwrap());
    let mut step = serde_json::Map::new();
    let mut off = Vec::new();
    for s in drill["checks"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        let (Some(g0), Some(g1)) = (ctx[s].as_f64(), full[s].as_f64()) else { continue };
        let (e0, e1) = (steps[1]["expect"][s].as_f64().unwrap_or(0.0), steps[2]["expect"][s].as_f64().unwrap_or(0.0));
        let (game, sim) = (g1 - g0, e1 - e0);
        step.insert(s.into(), json!([game, sim]));
        if past(&tolerance[s], game, sim, g1) {
            off.push(s);
        }
    }
    let alone = got[0].unwrap();
    let alone_off: Vec<&str> = steps[0]["expect"]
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
    json!({"read": read, "status": if off.is_empty() { "match" } else { "off" }, "off": off, "itemStep": step,
           "aloneOff": alone_off})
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

/// The companion's drills list (owner's PC; null elsewhere): finished drills with their verdicts, then up to three
/// open ones, best first, that this account can play.
#[tauri::command]
pub fn practice_drills(app: AppHandle) -> Value {
    let Some(dir) = dir(&app) else { return Value::Null };
    let d = drills(&dir);
    let Some(list) = d["drills"].as_array() else { return Value::Null };
    let rs = readings(&dir);
    let can = playable();
    let mut done = Vec::new();
    let mut open = Vec::new();
    for drill in list {
        let mut row = drill.clone();
        row["verdict"] = verdict(drill, &d["tolerance"], &rs);
        if row["verdict"]["status"].is_string() {
            done.push(row);
        } else if can
            .as_ref()
            .is_none_or(|c| c.iter().any(|a| a.eq_ignore_ascii_case(drill["champ"].as_str().unwrap_or(""))))
        {
            open.push(row);
        }
    }
    open.truncate(SHOW_OPEN);
    let _ = fs::write(dir.join("verdicts.json"), json!({"at": now_secs(), "done": done}).to_string());
    json!({"date": d["date"], "level": d["level"], "done": done, "open": open})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drill() -> Value {
        json!({
            "id": "jhin-axiom_arc", "champ": "Jhin", "checks": ["attackDamage", "abilityHaste"],
            "steps": [
                {"step": "alone", "level": 18, "items": [], "expect": {"attackDamage": 190.0, "maxHealth": 2274.0}},
                {"step": "context", "level": 18, "items": [6676, 3031], "expect": {"attackDamage": 300.0, "abilityHaste": 0.0}},
                {"step": "with item", "level": 18, "items": [6676, 3031, 6696], "expect": {"attackDamage": 379.2, "abilityHaste": 20.0}},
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
    fn no_verdict_until_every_step_is_read() {
        let v = verdict(&drill(), &tol(), &[read(&[], 190.0, 0.0, 2274.0), read(&[6676, 3031], 300.0, 0.0, 2274.0)]);
        assert_eq!(v["read"], json!([true, true, false]));
        assert!(v["status"].is_null());
    }

    #[test]
    fn the_items_step_settles_it_whatever_the_champion_alone_shows() {
        // Mayhem-vs-Rift differences on the champion alone (+600 health) show on the first step only
        let rs = [
            read(&[3340], 190.0, 0.0, 2874.0),
            read(&[3031, 6676], 300.0, 0.0, 2874.0),
            read(&[6696, 3031, 6676], 379.0, 20.0, 2874.0),
        ];
        let v = verdict(&drill(), &tol(), &rs);
        assert_eq!(v["status"], "match");
        assert_eq!(v["aloneOff"], json!(["maxHealth"]));
        // the game gives 10 more AD for the item than the simulator: off on attackDamage only
        let mut rs = rs.to_vec();
        rs.push(read(&[6696, 3031, 6676], 389.2, 20.0, 2874.0));
        let v = verdict(&drill(), &tol(), &rs);
        assert_eq!(v["status"], "off");
        assert_eq!(v["off"], json!(["attackDamage"]));
    }
}
