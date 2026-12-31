// The in-game watcher. During a Mayhem game it follows League's Live Client Data API on 127.0.0.1:2999 (which
// Riot documents for apps) for the after-game review and for the moments Mayhem offers augments; at those
// moments it reads the offer off the screen (augscan.rs) for the companion window.
//
// Nothing is ever drawn over the game (Nico 2026-11-21): everything shows in the companion window, a normal
// window that goes full screen on a second monitor. That also keeps the game's frame rate: no always-on-top
// window for Windows to blend over League, no global hotkey hook, and few requests to the game.
// No game memory is read and nothing is injected.
use std::{
    collections::HashMap,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::{
    augscan, companion, notify,
    review::{self, Sample},
    Store,
};

const LIVE: &str = "https://127.0.0.1:2999/liveclientdata";
/// Augment names, to match the offer read off the screen.
const PICKS_URL: &str = "https://deeparam.com/data/augment-picks.json";
/// Every augment's name, scored or not (augscan::add_unscored).
const NAMES_URL: &str = "https://deeparam.com/data/game-names.json";
/// Each champion's expected win rate, for the after-game review's team strength.
const FIT_URL: &str = "https://deeparam.com/data/team-fit.json";
/// Games shorter than this (remakes) get no review.
const REVIEW_MIN_SECONDS: f64 = 300.0;
/// The game mode the Live Client Data API reports for ARAM Mayhem.
pub(crate) const MAYHEM_MODE: &str = "KIWI";
/// How often to look for a game, and how often to ask the game for its state during one.
const CHECK_EVERY: Duration = Duration::from_secs(5);
const CHECK_IN_GAME: Duration = Duration::from_secs(2);
/// How often the mouse is checked while a screen may be up (only then), to see which card the player clicks.
const CLICK_EVERY: Duration = Duration::from_millis(40);
/// At most this many card reads are kept per game for sharing (a game has 4-6 screens of up to 4 reads each).
const MAX_READS: usize = 60;
/// Stats!, Stats on Stats! and Stats on Stats on Stats! (augment-names.json): their anvils open right after the pick.
const STATS_AUGMENTS: [i64; 3] = [1404, 1403, 1402];
/// How long after a Stats! pick its anvils may still be picked (tracker seconds; estimated).
const STATS_WINDOW: f64 = 60.0;

#[derive(Default)]
pub struct State {
    /// A Mayhem game is running.
    in_game: bool,
    /// The player's Riot ID, to find their row in /playerlist.
    me: Option<String>,
    team: Option<String>,
    level: u64,
    /// The player is dead right now.
    dead: bool,
    /// Which card was taken, from screen reads and clicks: the shared tracker (crates/augtrack), the same rules as
    /// the owner's app (PC 1.26.58) and the same simulator gate.
    track: augtrack::Tracker,
    /// The tracker's clock starts with the game.
    clock: Option<Instant>,
    /// The augments on offer right now, left to right (what the companion shows).
    pub offer: Vec<i64>,
    /// HEARTSTEEL stickers seen on the cards on offer: (augment, band member) (augscan::stickers).
    pub stickers: Vec<(i64, &'static str)>,
    /// This game's headliner, once the app has seen it (headliner.rs).
    pub headliner: crate::headliner::Detector,
    ticks: u64,
    /// Stat Bonus anvils (anvil.rs): shop anvils bought this game, and until when (tracker clock) an anvil screen
    /// may be up, so its text and pictures are recorded to learn what the choice looks like (Nico 2026-11-28).
    anvils: u32,
    anvil_until: f64,
    /// shop anvils bought whose shard is not seen yet, and the watcher
    anvil_owed: u32,
    anvil: crate::anvil::Watch,
    /// True Damage: anvils the buff bar shows queued for the next death (anvilbar.rs), and those owed since a death
    anvil_bar: Option<u32>,
    anvil_queued: u32,
    /// Stats! augments taken so far, and until when (tracker clock) the anvils they give may be picked
    stat_picks: usize,
    stats_until: f64,
    /// Elixirs running: which, and when each runs out (app clock; they last 3 minutes and stack across types).
    elixirs: Vec<(&'static str, f64)>,
    /// The last HUD check's answer (hud.rs): a pick is marked from the HUD only when two checks in a row agree.
    hud_seen: Option<(usize, i64)>,
    /// Owner recording: what the last logged stat sheet was for (level, items, augments), so each is logged once.
    sheet_for: Option<(u64, Vec<i64>, Vec<i64>)>,
    /// The last augment tooltip read (tooltip.rs) and the scoreboard cell under the pointer, so each is logged once.
    tip_seen: Option<crate::tooltip::Read>,
    /// HUD slots named by a tooltip read on them after a random-draw augment (Pandora's Box, Transmute), sent once each.
    slot_named: [Option<i64>; 6],
    /// Owner recording of the Tab scoreboard's augment cells: when the last was saved (app clock) and how many.
    tab_saved: (f64, u32),
    /// Augments named by a tooltip on a Tab scoreboard cell this game, for the enemies' augments (tabaugs.rs).
    pub tab: crate::tabaugs::Board,
    /// Each augment round's rarity as Tab's icon colours show it this game ("" unknown; tabtiers.rs), and when Tab was
    /// last read for it (app clock).
    pub tab_rounds: [&'static str; 4],
    tab_read: f64,
    /// Owner recording of the HUD after a click while dead (save_panel): when the last was saved (app clock), how many.
    panel_saved: (f64, u32),
    /// The game time of the last tick (game seconds), for tooltips read between ticks (watch_tips).
    game_time: f64,
    names: Option<Vec<(i64, String)>>,
    /// This game's card reads, for opt-in sharing (sharing::keep_offers): [game seconds, level, cards], and when the
    /// game started (Unix seconds).
    reads: Vec<(u64, u64, Vec<i64>)>,
    started: u64,
    /// The player's champion id this game (sharing::take_champion), so its reads go only with a game on it; 0 unknown.
    champ: u64,
    /// After-game review: this game's samples, champion strengths and the game's result.
    samples: Vec<Sample>,
    strengths: Option<HashMap<String, f64>>,
    next_sample: f64,
    result: Option<String>,
    /// Turret and inhibitor events already written to the owner log (record_structures).
    structures_logged: usize,
}

impl State {
    /// Owner build only (the caller checks): the team's chance to win now and whether a surrender pays off, from
    /// this game's samples (review.rs model). The surrender call needs the chance under the line for FF_HOLD seconds
    /// straight, as the after-game review counts it. The owner's old app showed both during the game; the Tauri port
    /// always sent none, so "Surrender: yes" never appeared (Nico 2026-12-03).
    pub fn live_call(&self) -> Option<(f64, bool)> {
        let last = self.samples.last()?;
        let win = review::chance(last);
        let under = |s: &Sample| review::ff_line(s.t / 60.0).is_some_and(|line| review::chance(s) < line);
        let recent: Vec<&Sample> = self.samples.iter().filter(|s| last.t - s.t <= review::FF_HOLD).collect();
        let held = recent.first().is_some_and(|f| last.t - f.t >= review::FF_HOLD - review::SAMPLE_EVERY)
            && recent.iter().all(|s| under(s));
        Some((win, held))
    }

    /// Elixirs running now, as item ids (Iron 2138, Sorcery 2139, Wrath 2140), for the shop advice: one already
    /// running isn't offered again.
    pub fn elixirs_on(&self) -> Vec<i64> {
        let now = clock(self);
        self.elixirs
            .iter()
            .filter(|(_, until)| *until > now)
            .filter_map(|(k, _)| match *k {
                "iron" => Some(2138),
                "sorcery" => Some(2139),
                "wrath" => Some(2140),
                _ => None,
            })
            .collect()
    }
}

pub type Shared = Mutex<State>;

/// `rawChampionName` is "game_character_displayname_<Alias>", whatever language the game runs in, except for a few
/// champions whose name string has another key: Seraphine's is "Character_Seraphine_Name" (archive/probe, 6 of 6
/// rows). Before 2026-12-22 the app read those as no champion: Aatrox and Seraphine were blank in all 29 lobbies
/// they were in, so their items and augments never counted (anti-heal against Aatrox, Seraphine's shields).
pub fn champion_alias(raw: &str) -> Option<&str> {
    raw.strip_prefix("game_character_displayname_")
        .or_else(|| raw.strip_prefix("Character_").and_then(|r| r.strip_suffix("_Name")))
        .filter(|a| !a.is_empty() && a.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// A player row's champion alias: its `rawChampionName`, else the champion in its `rawSkinName`
/// ("game_character_displayname_<Alias>" for the base skin, "game_character_skin_displayname_<Alias>_<n>" for others),
/// so a champion whose name key has yet another shape is still known.
pub fn row_alias(p: &Value) -> Option<&str> {
    p.get("rawChampionName").and_then(Value::as_str).and_then(champion_alias).or_else(|| {
        let skin = p.get("rawSkinName").and_then(Value::as_str)?;
        match skin.strip_prefix("game_character_skin_displayname_") {
            Some(rest) => rest.rsplit_once('_').map(|(a, _)| a).filter(|a| !a.is_empty()),
            None => champion_alias(skin),
        }
    })
}

/// The player's own row in /playerlist, by the Riot ID from /activeplayername.
pub fn my_row<'a>(me: &str, players: &'a [Value]) -> Option<&'a Value> {
    let id = |p: &Value, key: &str| p.get(key).and_then(Value::as_str).map(str::to_owned);
    players.iter().find(|p| id(p, "riotId").as_deref() == Some(me) || id(p, "summonerName").as_deref() == Some(me))
}

/// Seconds since the game started, on the tracker's clock.
fn clock(s: &State) -> f64 {
    s.clock.map_or(0.0, |c| c.elapsed().as_secs_f64())
}

/// What the tracker decided since the last look: the companion shows offers and marks picks (no tap in game).
fn publish(app: &AppHandle, events: Vec<augtrack::Event>) {
    for e in events {
        record(app, &e);
        match e {
            augtrack::Event::Offer(ids) => companion::show_offer(app, &ids),
            augtrack::Event::Closed { pick, .. } => {
                companion::show_offer(app, &[]);
                if let Some(id) = pick {
                    companion::auto_taken(app, id);
                }
            }
            augtrack::Event::Late(id) => companion::auto_taken(app, id),
            augtrack::Event::Hud { pick, replaced } => companion::hud_taken(app, pick, replaced),
            // a "close" that was a reroll's card flip: the companion keeps its mark until the next pick replaces it
            augtrack::Event::Unmark(_) => {}
        }
    }
}

/// Owner test recording (off unless a file named `record-offers` is in the app's data folder; never on for the
/// public): each offer's screen as a PNG plus a line per tracker event in offers/offers.jsonl, to replay offer
/// screens to augment readers (ours and others) without a live game, and to check picks against the game's own
/// post-game list.
/// Owner recording: the tracker's raw inputs (game ticks, screen reads, clicks) on its own clock, to
/// offers/inputs.jsonl, so a recorded game can be replayed through the real tracker (crates/augtrack) in tests.
fn input_log(app: &AppHandle, line: serde_json::Value) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("inputs.jsonl");
    // a new game's log opens with the app version that played it, for the per-release read accuracy (after-game
    // read_accuracy.py, Nico 2026-12-11); a restart mid-game adds its own on the resumed line
    let first = !path.exists();
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        if first {
            let v = serde_json::json!({"now": line["now"], "app": app.package_info().version.to_string()});
            let _ = crate::append_line(&mut f, &v.to_string());
        }
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// Owner recording, for a screen read as only one or two cards (or a click on cards no read found) (Nico 2026-11-28: the first round of a K/DA game was
/// read one card at a time and never shown): every text line the reader saw, and a picture of the screen at most
/// every 5 seconds (24 a game), so the miss can be seen and replayed.
fn partial_read(app: &AppHandle, now: f64, lines: &[augscan::Line]) {
    static LAST: std::sync::Mutex<(f64, u32)> = std::sync::Mutex::new((f64::NEG_INFINITY, 0));
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let seen: Vec<_> = lines.iter().take(60).map(|l| serde_json::json!([l.text, l.x, l.y, l.w, l.h])).collect();
    let mut png = None;
    {
        let mut last = LAST.lock().unwrap();
        if now < last.0 {
            *last = (f64::NEG_INFINITY, 0); // a new game's clock
        }
        if now - last.0 >= 5.0 && last.1 < 24 {
            let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
            let name = format!("{ms}-partial.jpg");
            if augscan::save_game_frame(&base.join("offers").join(&name)) {
                png = Some(name);
            }
            *last = (now, last.1 + 1);
        }
    }
    input_log(app, serde_json::json!({"now": now, "lines": seen, "png": png}));
}

/// Owner recording while the headliner is unknown: every text line the HUD strip read (it is read about every 6 s
/// until one is found), and a picture of the strip now and then. K/DA is found only at 3.9-5.8 min in every game and
/// Superfans only by its level cap at 12-14 min, while the others are found within a minute (game review 2026-12-10,
/// 73 games); nothing logged what the strip showed before, so the next such game shows what to read instead.
/// Pictures: from 15 s of game time, then each minute, at most 8 a game.
fn hud_strip_log(app: &AppHandle, now: f64, game_time: f64, lines: &[augscan::Line]) {
    static LAST: std::sync::Mutex<(f64, u32)> = std::sync::Mutex::new((f64::NEG_INFINITY, 0));
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let seen: Vec<_> = lines.iter().take(60).map(|l| serde_json::json!([l.text, l.x, l.y, l.w, l.h])).collect();
    let mut png = None;
    {
        let mut last = LAST.lock().unwrap();
        if game_time < last.0 {
            *last = (f64::NEG_INFINITY, 0); // a new game
        }
        if game_time >= 15.0 && game_time - last.0 >= 60.0 && last.1 < 8 {
            if let Some((_, _, gw, gh)) = augscan::game_window() {
                let ms =
                    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
                let name = format!("{ms}-hud-strip.png");
                if augscan::save_window_part(&base.join("offers").join(&name), augscan::hud_area(0, 0, gw, gh)) {
                    png = Some(name);
                }
            }
            *last = (game_time, last.1 + 1);
        }
    }
    input_log(app, serde_json::json!({"now": now, "game_time": game_time, "hud_lines": seen, "png": png}));
}

/// Owner recording: the game's own list of your augments, in pick order, from the client's end-of-game stats, as a
/// last `{"final": [ids]}` line. A close's `pick` is the tracker's guess when the screen shut (it was wrong in 5 of 20
/// games in the 2026-12-05 weekly maintenance: Katarina, Karma, Zeri, Xayah, Janna, where a reroll or an unread last
/// card fooled it), so readers take `final` when a game has one.
pub(crate) fn record_final(app: &AppHandle, picks: &[i64]) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if picks.is_empty() || !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &serde_json::json!({"t": ms, "final": picks}).to_string());
    }
}

/// A Stat Bonus shard taken, for the owner's offers log: game seconds, level, the shard, where the anvil came from
/// (shop, augment or death) and the stat jump that named it.
fn record_anvil(
    app: &AppHandle,
    gt: u64,
    level: u64,
    key: &str,
    from: &str,
    jump: &std::collections::BTreeMap<String, f64>,
) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let name = crate::anvil::shards().iter().find(|s| s.key == key).map(|s| s.name.as_str());
    let line =
        serde_json::json!({"t": ms, "anvil": key, "name": name, "from": from, "at": gt, "level": level, "jump": jump});
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// An augment tooltip read, for the owner's offers log: game seconds, the augment, its running totals and, when the
/// pointer was on a Tab scoreboard cell, which one ([side 0 left / 1 right, row, slot]; labels that cell's icon).
fn record_tip(app: &AppHandle, gt: u64, tip: &crate::tooltip::Tip, cell: Option<crate::tooltip::Cell>) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let stats: serde_json::Map<String, Value> = tip.stats.iter().map(|(k, v)| (k.clone(), (*v).into())).collect();
    let line = serde_json::json!({"t": ms, "tooltip": tip.id, "stats": stats, "cell": cell, "at": gt});
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// Owner recording: each side's augment cells on the Tab scoreboard as two small PNGs and a line in offers.jsonl with
/// where they were cut from (window pixels), so the Tab augment reader can learn the icons after the game.
fn save_tab(app: &AppHandle, gt: u64) {
    let Ok(base) = app.path().app_data_dir() else { return };
    let Some((_, _, gw, gh)) = augscan::game_window() else { return };
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let rects = crate::tooltip::tab_strips(gw, gh);
    let names: Vec<Option<String>> = rects
        .iter()
        .zip(["left", "right"])
        .map(|(r, side)| {
            let name = format!("{ms}-tab-{side}.png");
            augscan::save_window_part(&dir.join(&name), *r).then_some(name)
        })
        .collect();
    if names.iter().all(Option::is_none) {
        return;
    }
    let line = serde_json::json!({"t": ms, "tab": names, "rects": rects, "window": [gw, gh], "at": gt});
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// Owner recording, to learn whether and where the game shows a clicked champion's stats (Nico 2026-12-14: read enemy
/// stats by clicking them on the death timer): after a left click on League while dead, the HUD's bottom middle (the
/// stat panel, portrait and items) and the top middle (the selected unit's frame) as two PNGs, and a line in
/// offers.jsonl. At most every 3 s and 12 times a game. Nothing is read from them in game yet.
fn save_panel(app: &AppHandle) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let (now, gt) = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        let now = clock(&s);
        if now - s.panel_saved.0 < 3.0 || s.panel_saved.1 >= 12 {
            return;
        }
        s.panel_saved = (now, s.panel_saved.1 + 1);
        (now, s.game_time)
    };
    let Some((_, _, gw, gh)) = augscan::game_window() else { return };
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let rects = [(gw / 4, gh * 4 / 5, gw / 2, gh / 5), (gw * 7 / 20, 0, gw * 3 / 10, gh / 8)];
    let names: Vec<Option<String>> = rects
        .iter()
        .zip(["hud", "target"])
        .map(|(r, part)| {
            let name = format!("{ms}-click-{part}.png");
            augscan::save_window_part(&dir.join(&name), *r).then_some(name)
        })
        .collect();
    if names.iter().all(Option::is_none) {
        return;
    }
    let line = serde_json::json!({"t": ms, "click_dead": names, "rects": rects, "window": [gw, gh], "at": gt.max(0.0).round(), "now": now});
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// Turret and inhibitor events, raw, for the owner's offers log, each once, with the team the app counted for it:
/// the live chance's structure count read none in Mayhem until 2026-12-10 (companion::structure_destroyer), and
/// these lines show what the game really sends. Returns how many structure events are logged now.
fn record_structures(app: &AppHandle, events: &[Value], players: &[Value], logged: usize, gt: f64) -> usize {
    let structures: Vec<&Value> = events
        .iter()
        .filter(|e| matches!(e.get("EventName").and_then(Value::as_str), Some("TurretKilled" | "InhibKilled")))
        .collect();
    if structures.len() <= logged {
        return structures.len().max(logged);
    }
    let Ok(base) = app.path().app_data_dir() else { return structures.len() };
    if !crate::owner_dir(&base) {
        return structures.len();
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        for e in &structures[logged..] {
            let by = companion::structure_destroyer(e, players);
            let line = serde_json::json!({"t": ms, "structure": e, "by": by, "at": gt as u64});
            let _ = crate::append_line(&mut f, &line.to_string());
        }
    }
    structures.len()
}

/// An elixir bought, for the owner's offers log: game seconds, level and which (its buff lasts 3 minutes).
fn record_elixir(app: &AppHandle, gt: u64, level: u64, kind: &str) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let line = serde_json::json!({"t": ms, "elixir": kind, "at": gt, "level": level, "until": gt + 180});
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

fn record(app: &AppHandle, e: &augtrack::Event) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let dir = base.join("offers");
    let _ = std::fs::create_dir_all(&dir);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let line = match e {
        augtrack::Event::Offer(ids) => {
            let png = format!("{ms}.jpg");
            let saved = augscan::save_game_frame(&dir.join(&png));
            serde_json::json!({"t": ms, "offer": ids, "png": saved.then_some(png)})
        }
        augtrack::Event::Closed { cards, pick, replaced, cols } => {
            serde_json::json!({"t": ms, "closed": cards, "pick": pick, "replaced": replaced, "cols": cols})
        }
        augtrack::Event::Unmark(id) => serde_json::json!({"t": ms, "unmark": id}),
        augtrack::Event::Late(id) => serde_json::json!({"t": ms, "late": id}),
        augtrack::Event::Hud { pick, replaced } => serde_json::json!({"t": ms, "hud": pick, "replaced": replaced}),
    };
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("offers.jsonl")) {
        let _ = crate::append_line(&mut f, &line.to_string());
    }
}

/// The League client and the game serve their local APIs with Riot's own certificate, not one a public authority
/// signs, so this client skips certificate checks. It only ever talks to 127.0.0.1, so nothing leaves the PC.
pub(crate) fn local_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .tls_config(ureq::tls::TlsConfig::builder().disable_verification(true).build())
        // Never send 127.0.0.1 through a proxy set for the internet.
        .proxy(None)
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .into()
}

pub(crate) fn live(agent: &ureq::Agent, path: &str) -> Option<Value> {
    agent.get(format!("{LIVE}{path}")).call().ok()?.body_mut().read_json().ok()
}

/// A Mayhem game is running (as the game's own API reports it).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn in_game(app: &AppHandle) -> bool {
    app.state::<Shared>().lock().unwrap().in_game
}

/// The League client stopped answering during a game, or answers again: a line in the owner's input log, so a game
/// where something that needs the client is missing says why.
pub fn note_client(app: &AppHandle, up: bool) {
    let now = {
        let state = app.state::<Shared>();
        let s = state.lock().unwrap();
        s.in_game.then(|| clock(&s))
    };
    if let Some(now) = now {
        input_log(app, serde_json::json!({"now": now, "client": up}));
    }
}

/// The watcher runs while the companion window is on (it's where everything shows).
pub fn enabled(app: &AppHandle) -> bool {
    companion::enabled(app)
}

fn scan_on(app: &AppHandle) -> bool {
    augscan::available() && !app.state::<Store>().saved.lock().unwrap().scan_off
}

/// The game started: notes who the player is and resets the game's state.
fn start(app: &AppHandle, agent: &ureq::Agent, game_time: f64) -> bool {
    let Some(me) = live(agent, "/activeplayername").and_then(|v| v.as_str().map(str::to_owned)) else {
        return false;
    };
    let players = live(agent, "/playerlist").and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let Some(row) = my_row(&me, &players) else { return false };
    let team = row.get("team").and_then(Value::as_str).map(str::to_owned);
    {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.in_game = true;
        s.me = Some(me);
        s.team = team;
        s.level = 0;
        s.dead = false;
        s.track = augtrack::Tracker::new();
        s.clock = Some(Instant::now());
        s.offer.clear();
        s.headliner = crate::headliner::Detector::default();
        s.ticks = 0;
        s.anvils = 0;
        s.anvil_until = f64::NEG_INFINITY;
        s.anvil_owed = 0;
        s.anvil = crate::anvil::Watch::default();
        s.anvil_bar = None;
        s.anvil_queued = 0;
        s.stat_picks = 0;
        s.stats_until = f64::NEG_INFINITY;
        s.elixirs.clear();
        s.hud_seen = None;
        s.sheet_for = None;
        s.tip_seen = None;
        s.slot_named = [None; 6];
        s.tab_saved = (f64::NEG_INFINITY, 0);
        s.tab_rounds = [""; 4];
        s.tab_read = f64::NEG_INFINITY;
        // "12 times a game" (save_panel): kept for the whole session, the first game used them up, and this game's
        // clock, starting again from 0, stayed under the last save time. The clicked-stats captures came only from the
        // first game after the app started: 58 of the 68 games since the first capture had none.
        s.panel_saved = (f64::NEG_INFINITY, 0);
        s.tab = crate::tabaugs::Board::default();
        s.samples.clear();
        s.next_sample = 0.0;
        s.result = None;
        s.structures_logged = 0;
        s.reads.clear();
        s.started =
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        s.champ = crate::sharing::take_champion();
    }
    augscan::give_way(true);
    if game_time >= RESUME_AFTER {
        resume(app, game_time);
    }
    if scan_on(app) {
        let first = app.state::<Store>().update(|s| !std::mem::replace(&mut s.scan_hint_shown, true));
        if first {
            notify(
                app,
                "Augment offers show in DeepARAM",
                "The companion window reads the augment cards off your screen. Play in Borderless or Windowed mode.",
            );
        }
    }
    true
}

/// The app found a game already this far in (seconds): it was restarted mid-game (closed and opened, or updated).
const RESUME_AFTER: f64 = 30.0;
/// This game's input log must have been written this recently (seconds) to be the game now running: a log left from
/// an earlier game (the app wasn't running in champion select to file it away) is older than that.
const RESUME_LOG_AGE: u64 = 240;

/// What a game's input log (offers/inputs.jsonl) rebuilds: the tracker as it was, the headliner lines it saw, and the
/// last tracker clock and game time it recorded.
struct Resumed {
    track: augtrack::Tracker,
    headliners: Vec<String>,
    /// the Tab scoreboard tooltips read so far (enemy augments)
    tab: crate::tabaugs::Board,
    last_now: f64,
    last_game_time: f64,
}

/// Replays an input log through a fresh tracker, the same way crates/augtrack/examples/trace.rs does. Only the part
/// since the log's newest game start counts. An earlier restart's clock jump (the clock starting again at 0) is
/// joined up so the replayed clock never runs backwards.
fn replay_inputs(text: &str) -> Option<Resumed> {
    let lines: Vec<Value> = text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).collect();
    let gt_of = |e: &Value| e.get("game").and_then(Value::as_array).and_then(|g| g.first()?.as_f64());
    // the newest game start: the last place the game time drops back
    let mut from = 0;
    let mut prev_gt = f64::NEG_INFINITY;
    for (i, e) in lines.iter().enumerate() {
        if let Some(gt) = gt_of(e) {
            if gt + 30.0 < prev_gt {
                from = i;
            }
            prev_gt = gt;
        }
    }
    let ids = |v: &Value| -> Vec<i64> {
        v.as_array().map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default()
    };
    let nums = |v: &Value| -> Vec<f64> {
        v.as_array().map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default()
    };
    let mut t = augtrack::Tracker::new();
    let mut headliners = Vec::new();
    let mut tab = crate::tabaugs::Board::default();
    let mut hl = augtrack::Headliner::None;
    let (mut shift, mut last_raw, mut last_now, mut last_gt) = (0.0, f64::NEG_INFINITY, 0.0, None);
    for e in &lines[from..] {
        let Some(raw) = e.get("now").and_then(Value::as_f64) else { continue };
        if raw + 1.0 < last_raw {
            shift = last_now - raw;
        }
        last_raw = raw;
        let now = raw + shift;
        last_now = now;
        if let Some(g) = e.get("game").and_then(Value::as_array) {
            let gt = g.first().and_then(Value::as_f64).unwrap_or(0.0);
            let lv = g.get(1).and_then(Value::as_u64).unwrap_or(0) as u32;
            let dead = g.get(2).and_then(Value::as_bool).unwrap_or(false);
            let width = g.get(3).and_then(Value::as_f64).unwrap_or(1920.0);
            t.game(now, gt, lv, dead, hl, width);
            last_gt = Some(gt);
        } else if let Some(r) = e.get("read") {
            let read = (!r.is_null()).then(|| augtrack::Read {
                ids: ids(&r["ids"]),
                xs: nums(&r["xs"]),
                from_window: r["from_window"].as_bool().unwrap_or(false),
                blank: r["blank"].as_bool().unwrap_or(false),
            });
            let c = nums(&e["cursor"]);
            t.read(now, read, (c.len() == 2).then(|| (c[0], c[1])));
        } else if let Some(c) = e.get("click") {
            let c = nums(c);
            if c.len() == 2 {
                t.click(now, c[0], c[1]);
            }
        } else if let Some(f) = e.get("hud").and_then(Value::as_u64) {
            if let Some(shows) = e.get("shows").and_then(Value::as_i64) {
                t.hud(f as usize, shows);
            }
        } else if let (Some(id), Some(cell)) =
            (e.get("tooltip").and_then(Value::as_i64), e.get("cell").and_then(crate::tabaugs::cell_of))
        {
            tab.saw(cell, id);
        } else if let Some(name) = e.get("headliner").and_then(|h| h.get(0)?.as_str()) {
            let mut d = crate::headliner::Detector::default();
            d.lines([name]);
            hl = d.for_tracker();
            headliners.push(name.to_owned());
        }
        t.events.clear();
    }
    Some(Resumed { track: t, headliners, tab, last_now, last_game_time: last_gt? })
}

/// The app started while a game was already running: rebuilds what it knew from this game's input log (owner app
/// only, where the log is kept), so a restart mid-game keeps the picks, the headliner and the rounds (Nico 2026-12-04:
/// restarting the app in the Akali game at 8:41 lost every pick it had seen).
fn resume(app: &AppHandle, game_time: f64) {
    let Ok(base) = app.path().app_data_dir() else { return };
    if !crate::owner_dir(&base) {
        return;
    }
    let path = base.join("offers").join("inputs.jsonl");
    let fresh = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() <= RESUME_LOG_AGE);
    let Some(r) = fresh.then(|| std::fs::read_to_string(&path).ok()).flatten().and_then(|t| replay_inputs(&t)) else {
        return;
    };
    if !resumable(r.last_game_time, game_time) {
        return;
    }
    let picked = r.track.picked.clone();
    {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        // the clock goes on from the log's: the replayed tracker's times stay right
        let since = r.last_now + (game_time - r.last_game_time).max(0.0);
        s.clock = Instant::now().checked_sub(Duration::from_secs_f64(since)).or(s.clock);
        s.track = r.track;
        s.tab = r.tab;
        s.headliner.lines(r.headliners.iter().map(String::as_str));
        let now = clock(&s);
        input_log(
            app,
            serde_json::json!({"now": now, "resumed": [game_time, picked], "app": app.package_info().version.to_string()}),
        );
    }
    for id in picked {
        companion::auto_taken(app, id);
    }
}

/// The log is this game's: its last game time isn't after the game's time now, and not long before it.
fn resumable(last_game_time: f64, game_time: f64) -> bool {
    last_game_time <= game_time + 5.0 && game_time - last_game_time <= RESUME_LOG_AGE as f64
}

/// The game ended or the watcher was turned off.
pub fn stop(app: &AppHandle) {
    let (was, samples, result, reads, started, champ) = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.offer.clear();
        s.track = augtrack::Tracker::new();
        // The next game's first seconds showed this game's headliner until its own start (Katarina showed La
        // Ilusion, the Akali game's, 2026-12-03): the companion reads it before the next game's start resets it.
        s.headliner = crate::headliner::Detector::default();
        // The same for the Tab scoreboard's augments and the elixirs running: the next game's first screen put this
        // game's enemy augments on whoever sat in the same scoreboard rows (49 of the 64 owner games since 2026-12-14
        // opened with them, e.g. the last game's Lissandra augments on this game's Galio), and an Elixir of Wrath
        // drunk near the end showed as running at the next game's start (5699691082).
        s.tab = crate::tabaugs::Board::default();
        s.tab_rounds = [""; 4];
        s.elixirs.clear();
        (
            std::mem::take(&mut s.in_game),
            std::mem::take(&mut s.samples),
            s.result.take(),
            std::mem::take(&mut s.reads),
            s.started,
            s.champ,
        )
    };
    if was {
        augscan::give_way(false);
        crate::sharing::keep_offers(app, crate::sharing::GameOffers { start: started, champ, reads });
    }
    if was && samples.last().is_some_and(|s| s.t >= REVIEW_MIN_SECONDS) {
        show_review(app, &samples, result);
    }
}

fn strengths(app: &AppHandle) -> HashMap<String, f64> {
    if let Some(s) = app.state::<Shared>().lock().unwrap().strengths.clone() {
        return s;
    }
    let fit: Option<Value> = ureq::get(FIT_URL).call().ok().and_then(|mut r| r.body_mut().read_json().ok());
    let map: HashMap<String, f64> = fit
        .as_ref()
        .and_then(|f| f.get("champions")?.as_object())
        .map(|o| o.iter().filter_map(|(k, v)| Some((k.clone(), v.get(0)?.as_f64()?))).collect())
        .unwrap_or_default();
    if !map.is_empty() {
        app.state::<Shared>().lock().unwrap().strengths = Some(map.clone());
    }
    map
}

/// During a game, every review::SAMPLE_EVERY seconds: team kills, structures and levels, ally minus enemy.
fn sample(app: &AppHandle, agent: &ureq::Agent, game_time: f64, players: &[Value]) {
    let team = {
        let state = app.state::<Shared>();
        let s = state.lock().unwrap();
        if game_time < s.next_sample {
            return;
        }
        s.team.clone()
    };
    let Some(team) = team else { return };
    if players.is_empty() {
        return;
    }
    let events = live(agent, "/eventdata").and_then(|v| v.get("Events")?.as_array().cloned()).unwrap_or_default();
    let fit = strengths(app);
    let s = companion::sample_from(game_time, &team, players, &events, &fit);
    let result = events
        .iter()
        .find(|e| e.get("EventName").and_then(Value::as_str) == Some("GameEnd"))
        .and_then(|e| e.get("Result")?.as_str().map(str::to_owned));
    let state = app.state::<Shared>();
    let mut st = state.lock().unwrap();
    st.samples.push(s);
    st.next_sample = game_time + review::SAMPLE_EVERY;
    st.structures_logged = record_structures(app, &events, players, st.structures_logged, game_time);
    if result.is_some() {
        st.result = result;
    }
}

/// After the game: the predicted chance over time, in the companion window.
fn show_review(app: &AppHandle, samples: &[Sample], result: Option<String>) {
    let r = review::analyse(samples);
    let turns: Vec<Value> = r
        .turns
        .iter()
        .map(|t| serde_json::json!({ "from": t.from, "to": t.to, "before": t.before, "after": t.after, "kills": t.kills, "towers": t.towers }))
        .collect();
    let points: Vec<Value> = r.points.iter().map(|(t, p)| serde_json::json!([t, p])).collect();
    companion::show_review(
        app,
        serde_json::json!({ "points": points, "turns": turns, "ffFrom": r.ff_from, "result": result }),
    );
}

/// During a game: the player's level (an augment level starts a read of the screen) and the review's samples.
fn tick(app: &AppHandle, agent: &ureq::Agent, game_time: f64) {
    let me = app.state::<Shared>().lock().unwrap().me.clone();
    let players = live(agent, "/playerlist").and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let row = me.as_deref().and_then(|me| my_row(me, &players));
    let level = row.and_then(|r| r.get("level")?.as_u64()).unwrap_or(0);
    let dead = row.and_then(|r| r.get("isDead")?.as_bool()).unwrap_or(false);
    let levels: Vec<u64> = players.iter().filter_map(|p| p.get("level")?.as_u64()).collect();
    // gold, level and stats for the anvil watcher: a shop anvil is used up at once, so it never shows in items
    let active = live(agent, "/activeplayer");
    let mut items: Vec<i64> = row
        .and_then(|r| r.get("items")?.as_array().cloned())
        .map(|items| items.iter().filter_map(|i| i.get("itemID")?.as_i64()).collect())
        .unwrap_or_default();
    items.sort_unstable();
    // The HUD strip every third tick (about 6 s) until the headliner is known: its announcement, or its own panel.
    let look = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.ticks += 1;
        s.headliner.name.is_none() && s.ticks % 3 == 1
    };
    let hud = if look { augscan::read_hud() } else { None };
    // True Damage's queued anvils on the buff bar, on the free third tick: before and right after a death
    let bar = {
        let state = app.state::<Shared>();
        let s = state.lock().unwrap();
        (s.ticks % 3 == 0 && s.headliner.name == Some("True Damage")).then(augscan::anvil_bar).flatten()
    };
    // The HUD's augment icons every third tick (the other two) while a round was offered in the last 90 s and no
    // screen is up: confirms the round's pick, or catches one the card screen missed (hud.rs). Not with Pentakill,
    // whose own cards may take slots too (not seen yet).
    let check = {
        let state = app.state::<Shared>();
        let s = state.lock().unwrap();
        let cards = s.track.round_cards();
        (s.ticks % 3 == 2 && s.track.offer.is_empty() && !cards.is_empty() && s.headliner.name != Some("Pentakill"))
            .then_some(cards)
    };
    // An augment's tooltip while dead or with Tab held, unless an offer screen is up (Nico 2026-12-05: "tooltips on
    // augments when possible (often check on death timer)"). Owner only: logged, and one on a Tab scoreboard cell gives
    // that player's augment to the engine (tabaugs.rs).
    let want = (dead || augscan::tab_held())
        && {
            let state = app.state::<Shared>();
            let s = state.lock().unwrap();
            s.track.offer.is_empty()
        }
        && app.path().app_data_dir().is_ok_and(|b| crate::owner_dir(&b));
    let tip = if want { read_tip(app) } else { None };
    // the HUD augment slot under the pointer when a tooltip is up: hovering your own augments names them
    let tip_slot = tip.as_ref().and(augscan::game_window()).and_then(|(gx, gy, gw, gh)| {
        augscan::pointer_at().and_then(|(x, y)| crate::hud::slot_at(gw, gh, x - gx, y - gy))
    });
    let tab = augscan::tab_held() && app.path().app_data_dir().is_ok_and(|b| crate::owner_dir(&b));
    let shown = check.and_then(|cards| Some((augscan::hud_slots()?, cards))).map(|(slots, cards)| {
        let filled = slots.iter().take_while(|v| crate::hud::filled(v)).count();
        (filled, crate::hud::last_pick(&slots, &cards), cards)
    });
    {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.level = level;
        let died = dead && !s.dead;
        s.dead = dead;
        let was = s.headliner.name;
        s.headliner.levels(levels);
        if let (Some(lines), true) = (&hud, s.game_time >= crate::headliner::ANNOUNCE_FROM) {
            s.headliner.lines(lines.iter().map(|l| l.text.as_str()));
        }
        let now = clock(&s);
        if s.headliner.name != was {
            input_log(app, serde_json::json!({"now": now, "headliner": [s.headliner.name, s.headliner.how]}));
        }
        if let (Some(lines), None) = (&hud, s.headliner.name) {
            hud_strip_log(app, now, game_time, lines);
        }
        // True Damage's orbs give an anvil on the death timer (Nico 2026-12-05): read the screen as a death starts
        if died && s.headliner.name == Some("True Damage") {
            s.anvil_until = now + 20.0;
            // what the bar showed last is what this death offers
            s.anvil_queued = s.anvil_bar.unwrap_or(0);
            if s.anvil_queued > 0 {
                input_log(app, serde_json::json!({"now": now, "anvil_queued": s.anvil_queued}));
            }
        }
        if let Some(bar) = bar {
            let count = bar.seen.then_some(bar.count.unwrap_or(0));
            // a count read as nothing keeps the last one, and the log keeps the text to learn from
            let count = match (count, bar.count) {
                (Some(0), None) => s.anvil_bar.or(Some(1)),
                (c, _) => c,
            };
            if count != s.anvil_bar || (bar.seen && bar.count.is_none()) {
                input_log(app, serde_json::json!({"now": now, "anvil_bar": count, "read": bar.text}));
            }
            s.anvil_bar = count;
        }
        if let Some(a) = &active {
            let gold = a.get("currentGold").and_then(Value::as_f64).unwrap_or(0.0);
            let lvl = a.get("level").and_then(Value::as_u64).unwrap_or(level);
            // Anvils come from the shop, from the Stats! augments, and from True Damage's orbs on a death. A stat
            // jump is read as a shard only while one of those can be up: on any death, or for 90 s after any
            // augment screen, kit buffs (Irelia's passive attack speed, Neeko's W move speed, Phenomenal Evil's AP)
            // were logged as 12 of the 13 shards on 2026-12-06.
            let stat_picks = s.track.picked.iter().filter(|a| STATS_AUGMENTS.contains(*a)).count();
            if stat_picks > s.stat_picks {
                s.stats_until = now + STATS_WINDOW;
                s.anvil_until = s.anvil_until.max(s.stats_until);
            }
            s.stat_picks = stat_picks;
            let round = now < s.stats_until;
            let open = now < s.anvil_until || s.anvil_owed > 0 || s.anvil_queued > 0;
            for seen in s.anvil.tick(gold, items.clone(), lvl, crate::anvil::stats_of(a), open) {
                match seen {
                    crate::anvil::Seen::Bought(n) => {
                        s.anvils += n;
                        s.anvil_owed += n;
                        s.anvil_until = now + 20.0;
                        input_log(app, serde_json::json!({"now": now, "anvil": s.anvils}));
                    }
                    crate::anvil::Seen::Elixir(kind) => {
                        s.elixirs.retain(|(k, until)| *k != kind && *until > now);
                        s.elixirs.push((kind, now + 180.0));
                        let gt = game_time.max(0.0).round() as u64;
                        input_log(app, serde_json::json!({"now": now, "elixir": kind}));
                        record_elixir(app, gt, lvl, kind);
                    }
                    crate::anvil::Seen::Took(key, jump) => {
                        let from = if s.anvil_owed > 0 {
                            s.anvil_owed -= 1;
                            "shop"
                        } else if s.anvil_queued > 0 {
                            s.anvil_queued -= 1;
                            "orbs"
                        } else if round {
                            "augment"
                        } else {
                            "death"
                        };
                        let gt = game_time.max(0.0).round() as u64;
                        input_log(app, serde_json::json!({"now": now, "anvil_pick": key, "from": from, "jump": jump}));
                        record_anvil(app, gt, lvl, &key, from, &jump);
                    }
                }
            }
        }
        // later rounds' rarity off the scoreboard's icon colours, at most every 5 s while Tab is held: two small copies
        if tab && now - s.tab_read >= 5.0 {
            s.tab_read = now;
            if let Some(read) = augscan::tab_rounds() {
                for (k, t) in read.into_iter().enumerate() {
                    if !t.is_empty() {
                        s.tab_rounds[k] = t;
                    }
                }
            }
        }
        // the scoreboard's augment cells, at most every 15 s and 20 times a game, to learn their icons from
        if tab && now - s.tab_saved.0 >= 15.0 && s.tab_saved.1 < 20 {
            s.tab_saved = (now, s.tab_saved.1 + 1);
            save_tab(app, game_time.max(0.0).round() as u64);
        }
        s.game_time = game_time;
        if let Some(seen) = tip {
            take_tip(app, &mut s, seen, tip_slot, now, game_time);
        }
        if let Some((filled, pick, cards)) = shown {
            if s.hud_seen != pick || pick.is_some() {
                input_log(
                    app,
                    serde_json::json!({"now": now, "hud": filled, "shows": pick.map(|p| p.1), "round": cards}),
                );
            }
            if let (Some((n, id)), true) = (pick, s.hud_seen == pick) {
                s.track.hud(n, id);
            }
            s.hud_seen = pick;
        }
        let width = augscan::game_window().map_or(1920.0, |(_, _, w, _)| f64::from(w));
        let hl = s.headliner.for_tracker();
        s.track.game(now, game_time, level as u32, dead, hl, width);
        // the game's own stat sheet each time the level, items or augments change, for the after-game check of the
        // Simulator's stats (DeepARAM-PC stat_sheets.py); the answer is one this tick already has
        let sheet_for = (level, items.clone(), s.track.picked.clone());
        let sheet = (s.sheet_for.as_ref() != Some(&sheet_for))
            .then(|| sheet(active.as_ref()?, row?, &sheet_for, game_time))
            .flatten();
        if sheet.is_some() {
            s.sheet_for = Some(sheet_for);
        }
        let look_busy = s.ticks % 5 == 0;
        drop(s);
        if let Some(sheet) = sheet {
            input_log(app, serde_json::json!({"now": now, "sheet": sheet}));
        }
        let mut line = serde_json::json!({"now": now, "game": [game_time, level, dead, width]});
        // the player's mana (or energy, fury...) at this moment, from the /activeplayer answer this tick already has,
        // to test a "Tear when short on mana" rule on real fights later; logged only, nothing reads it in game
        if let Some(res) = active.as_ref().and_then(resource_of) {
            line["res"] = res;
        }
        // the screen copies since the last tick: [how many, total ms, longest ms], to see what reading costs in game
        let (n, total, longest) = augscan::copies();
        if n > 0 {
            line["copies"] = serde_json::json!([n, total as f64 / 1000.0, longest as f64 / 1000.0]);
        }
        // every fifth tick (about 10 s): what kept the processor busy since the last look, to trace a stutter: [the
        // whole PC in %, [[program, % of the PC, page reads from disk]...], this app with what it started in %]
        if look_busy && app.path().app_data_dir().is_ok_and(|b| crate::owner_dir(&b)) {
            if let Some((total, top, own)) = crate::procs::busy() {
                line["busy"] = serde_json::json!([total, top, own]);
            }
        }
        input_log(app, line);
    }
    sample(app, agent, game_time, &players);
}

/// The active player's resource from Live Client Data /activeplayer, for the owner's input log: [current, max, type]
/// (championStats resourceValue, resourceMax, resourceType: "MANA", "ENERGY", "NONE"...), so champions without mana
/// can be left out later. Rounded to a tenth to keep the line short. None when the game sends no numbers.
fn resource_of(active: &Value) -> Option<Value> {
    let cs = active.get("championStats")?;
    let tenth = |k: &str| cs.get(k).and_then(Value::as_f64).map(|v| (v * 10.0).round() / 10.0);
    let (value, max) = (tenth("resourceValue")?, tenth("resourceMax")?);
    let kind = cs.get("resourceType").and_then(Value::as_str).unwrap_or("");
    Some(serde_json::json!([value, max, kind]))
}

/// The game's own stat sheet for the owner's input log: every championStats field as the game reports it, with what it
/// depends on (champion, level, items, augments taken, skill points), as simulator/tools/stat_check.py reads it. None
/// while the game sends no stats, level or champion.
fn sheet(active: &Value, row: &Value, held: &(u64, Vec<i64>, Vec<i64>), game_time: f64) -> Option<Value> {
    let stats = active.get("championStats").filter(|s| s.as_object().is_some_and(|o| !o.is_empty()))?;
    let champ = row_alias(row)?;
    let (level, items, augments) = held;
    if *level == 0 {
        return None;
    }
    let skill = |k: &str| active.get("abilities")?.get(k)?.get("abilityLevel")?.as_u64();
    let skills = ["Q", "W", "E", "R"].map(|k| skill(k).unwrap_or(0));
    Some(serde_json::json!({
        "t": game_time, "champ": champ, "level": level, "items": items, "augments": augments, "skills": skills,
        "stats": stats,
    }))
}

/// A tooltip read (tick, or watch_tips between ticks): logged once, and one on a Tab scoreboard cell names that
/// player's augment for the engine (tabaugs.rs). Called with the state locked.
fn take_tip(
    app: &AppHandle,
    s: &mut State,
    seen: crate::tooltip::Read,
    tip_slot: Option<usize>,
    now: f64,
    game_time: f64,
) {
    if s.tip_seen.as_ref() != Some(&seen) {
        let (t, cell) = &seen;
        let stats: Vec<_> = t.stats.iter().map(|(k, v)| serde_json::json!([k, v])).collect();
        input_log(app, serde_json::json!({"now": now, "tooltip": t.id, "stats": stats, "cell": cell}));
        record_tip(app, game_time.max(0.0).round() as u64, t, *cell);
        if !t.stats.is_empty() {
            crate::companion::tip_read(app, t.id);
        }
        // whose augment it is: the enemies' go to the engine with them (companion.rs, tabaugs.rs)
        if let Some(c) = cell {
            s.tab.saw(*c, t.id);
        }
    }
    // Pandora's Box and Transmute hand out random augments no card screen shows: a tooltip on one of your HUD
    // slots names it (Nico 2026-12-11). Only once one of those is held, and only a slot not named this way yet.
    if let Some(k) = tip_slot.filter(|_| seen.1.is_none()) {
        let id = seen.0.id;
        // (full ids: the old `% 10000` check never matched a Mayhem id, 1237 or 12317, so no slot was ever named)
        if s.track.picked.iter().any(|&p| augtrack::is_random_draw(p))
            && s.slot_named[k] != Some(id)
            && !s.track.picked.contains(&id)
        {
            s.slot_named[k] = Some(id);
            input_log(app, serde_json::json!({"now": now, "slot_named": [k, id]}));
            crate::companion::held_slot(app, k, id);
        }
    }
    s.tip_seen = Some(seen);
}

/// Where the pointer rests: a Tab scoreboard augment cell, or one of your own HUD augment slots.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Spot {
    Cell(crate::tooltip::Cell),
    Hud(usize),
}

fn spot_now() -> Option<Spot> {
    let (gx, gy, gw, gh) = augscan::game_window()?;
    let (x, y) = augscan::pointer_at()?;
    crate::tooltip::tab_cell(gw, gh, x - gx, y - gy)
        .map(Spot::Cell)
        .or_else(|| crate::hud::slot_at(gw, gh, x - gx, y - gy).map(Spot::Hud))
}

/// How often the pointer is looked at while dead or with Tab held, and how long it must rest on an augment icon
/// before that icon's tooltip is read (the tooltip opens after a short hover).
const TIP_POLL: Duration = Duration::from_millis(80);
const TIP_REST: Duration = Duration::from_millis(250);

/// Hover reads for enemy augments (Nico 2026-12-14: "Usually check enemy augments during death timer ... make app
/// scan more frequently if it doesn't interfere with performance"). The 2 s tick read a tooltip only if one happened
/// to be up at that moment, so a quick hover over an enemy's augment was often missed. Now: while dead or with Tab
/// held, the pointer is looked at every 80 ms (where it is, as any app may ask the OS), and once it has rested
/// 250 ms on a scoreboard augment cell or a HUD augment slot, that tooltip is read, once per rest. No other screen
/// read: nothing outside the death timer or Tab, and nothing while an augment screen is up. Owner build only, as
/// the tick's reads.
fn watch_tips(app: AppHandle) {
    thread::spawn(move || {
        let mut rest: Option<(Spot, Instant)> = None;
        let mut read_on: Option<Spot> = None;
        loop {
            let on = {
                let state = app.state::<Shared>();
                let s = state.lock().unwrap();
                s.in_game && s.track.offer.is_empty() && (s.dead || augscan::tab_held())
            } && app.path().app_data_dir().is_ok_and(|b| crate::owner_dir(&b));
            if !on {
                (rest, read_on) = (None, None);
                thread::sleep(Duration::from_millis(250));
                continue;
            }
            let spot = spot_now();
            if spot != rest.map(|r| r.0) {
                rest = spot.map(|p| (p, Instant::now()));
                read_on = None;
            }
            if let Some((p, since)) = rest {
                if read_on != Some(p) && since.elapsed() >= TIP_REST {
                    read_on = Some(p);
                    if let Some(seen) = read_tip(&app) {
                        let slot = match p {
                            Spot::Hud(k) => Some(k),
                            Spot::Cell(_) => None,
                        };
                        let state = app.state::<Shared>();
                        let mut s = state.lock().unwrap();
                        let (now, gt) = (clock(&s), s.game_time);
                        take_tip(&app, &mut s, seen, slot, now, gt);
                    }
                }
            }
            thread::sleep(TIP_POLL);
        }
    });
}

/// The augment tooltip on screen, if any, and the Tab scoreboard cell under the pointer: the cell only when the pointer
/// was on it both before the screen copy and after the text was read. Asked only after the read, a fifth of the cells
/// were a row off, the pointer already on the next player (owner archive, 103 of 490 reads; tabaugs.rs).
fn read_tip(app: &AppHandle) -> Option<crate::tooltip::Read> {
    // one read at a time: the tick and watch_tips both read, and the screen copy and text recognition are shared
    static READING: Mutex<()> = Mutex::new(());
    let _one = READING.lock().unwrap_or_else(|e| e.into_inner());
    let (gx, gy, gw, gh) = augscan::game_window()?;
    let cell_now = || augscan::pointer_at().and_then(|(x, y)| crate::tooltip::tab_cell(gw, gh, x - gx, y - gy));
    let before = cell_now();
    let lines = augscan::read_tooltip()?;
    let tip = crate::tooltip::parse(&lines, &names(app)?, gh)?;
    let cell = before.filter(|c| cell_now() == Some(*c));
    Some((tip, cell))
}

fn names(app: &AppHandle) -> Option<Vec<(i64, String)>> {
    if let Some(n) = app.state::<Shared>().lock().unwrap().names.clone() {
        return Some(n);
    }
    let picks: Value = ureq::get(PICKS_URL).call().ok()?.body_mut().read_json().ok()?;
    let mut names = augscan::names_from(&picks);
    if names.is_empty() {
        return None;
    }
    if let Some(all) = ureq::get(NAMES_URL).call().ok().and_then(|mut r| r.body_mut().read_json::<Value>().ok()) {
        augscan::add_unscored(&mut names, &all);
    }
    app.state::<Shared>().lock().unwrap().names = Some(names.clone());
    Some(names)
}

/// A screen point as (x, how far down League's window 0-1), for the tracker.
fn to_game(x: i32, y: i32) -> Option<(f64, f64)> {
    let (_, gy, _, gh) = augscan::game_window()?;
    Some((f64::from(x), (f64::from(y) - f64::from(gy)) / f64::from(gh.max(1))))
}

/// Reads the screen once and gives the tracker what it found (ids with their screen x) and where the pointer rests.
fn scan(app: &AppHandle) {
    let Some(names) = names(app) else { return };
    let mut partial: Option<Vec<augscan::Line>> = None;
    let mut texts: Option<Vec<String>> = None;
    let mut seen_stickers: Vec<(i64, &'static str)> = Vec::new();
    // The Tab scoreboard covers the card titles: a read with Tab held finds no cards on a screen still up, and two of
    // those closed it with no pick, which shut the read window, so the pick made after Tab was let go was never seen
    // (Irelia 2026-12-13, round 4: Tab right after Tank Engine's screen was read; 19 unmarked closes in the owner
    // archive came within 4 s of a Tab capture). With Tab held no read is possible, as with League minimized.
    let tab = augscan::tab_held();
    let read = (!tab).then(augscan::read_screen).flatten().map(|lines| {
        texts = Some(lines.iter().map(|l| l.text.clone()).collect());
        // a stray name plus three evenly spaced cards keeps the three (4 only with Maestro's even row)
        let cards = augscan::check_four(augscan::match_offer_at(&lines, &names));
        if cards.len() == 1 || cards.len() == 2 {
            partial = Some(lines.clone());
        }
        seen_stickers = augscan::stickers(&lines, &cards);
        augtrack::Read {
            ids: cards.iter().map(|c| c.0).collect(),
            xs: cards.iter().map(|c| c.1).collect(),
            from_window: false,
            blank: false,
        }
    });
    // only the pointer: asking about the button here would take the click watcher's "pressed since" bit
    let cursor = augscan::pointer_at().and_then(|(x, y)| to_game(x, y));
    let events = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        let now = clock(&s);
        let logged = read
            .as_ref()
            .map(|r| serde_json::json!({"ids": r.ids, "xs": r.xs, "from_window": r.from_window, "blank": r.blank}));
        let mut line = serde_json::json!({"now": now, "read": logged, "cursor": cursor});
        if tab {
            line["tab"] = true.into();
        }
        input_log(app, line);
        let had = read.is_some();
        // the announcement shows in the card area at the start; Pentakill's own cards name it later
        let was = s.headliner.name;
        if let Some(r) = &read {
            s.headliner.cards(&r.ids);
        }
        if let (Some(lines), true) = (&texts, s.track.window && s.game_time >= crate::headliner::ANNOUNCE_FROM) {
            s.headliner.lines(lines.iter().map(String::as_str));
        }
        if s.headliner.name != was {
            input_log(app, serde_json::json!({"now": now, "headliner": [s.headliner.name, s.headliner.how]}));
        }
        s.track.read(now, read, cursor);
        s.offer = s.track.offer.clone();
        // stickers on the cards on offer: new ones join, cards that left the offer drop theirs (Nico 2026-12-11)
        let offer = s.offer.clone();
        // the headliner from the game's own screens when no name was read (headliner.rs, 5.)
        let was = s.headliner.name;
        s.headliner.screen(&offer);
        if seen_stickers.iter().any(|(id, _)| offer.contains(id)) {
            s.headliner.sticker();
        }
        if s.headliner.name != was {
            input_log(app, serde_json::json!({"now": now, "headliner": [s.headliner.name, s.headliner.how]}));
        }
        let mut st: Vec<(i64, &'static str)> =
            s.stickers.iter().copied().filter(|(id, _)| offer.contains(id)).collect();
        for (id, m) in seen_stickers {
            if offer.contains(&id) && !st.iter().any(|(i, _)| *i == id) {
                st.push((id, m));
            }
        }
        if st != s.stickers {
            s.stickers = st.clone();
            companion::show_stickers(app, &st);
        }
        // a round owed, the shop open (dead) and no offer read: a screen may be up that the reader can't see; pictures
        // keep coming every few seconds (Nico 2026-11-28: "capturing continuous in select"), for the recording
        if partial.is_none() && had && s.track.owed > 0 && s.track.offer.is_empty() && s.dead {
            partial = Some(Vec::new());
        }
        // a Stat Bonus anvil just bought: its stat choice, as read and pictured
        if now < s.anvil_until && s.track.offer.is_empty() {
            if let Some(t) = &texts {
                input_log(app, serde_json::json!({"now": now, "anvil_lines": t}));
            }
            partial.get_or_insert_with(Vec::new);
        }
        // each screen accepted (new or rerolled), for opt-in sharing (#838): [game seconds, level, cards]
        let gt = s.track.game_time().max(0.0).round() as u64;
        let level = s.level;
        let offers: Vec<Vec<i64>> = s
            .track
            .events
            .iter()
            .filter_map(|e| match e {
                augtrack::Event::Offer(ids) => Some(ids.clone()),
                _ => None,
            })
            .collect();
        for ids in offers {
            if s.reads.len() < MAX_READS {
                s.reads.push((gt, level, ids));
            }
        }
        (std::mem::take(&mut s.track.events), now, s.track.extra_changed())
    };
    let (events, now, extra) = events;
    publish(app, events);
    if let Some((screen, taken)) = extra {
        companion::extra_picks(app, screen, taken);
    }
    // after the tracker's turn, so the picture never holds it up
    if let Some(lines) = &partial {
        partial_read(app, now, lines);
    }
}

/// While a screen may be up, notes each left click on League's window for the tracker. Read-only: it asks the OS
/// where the pointer is and whether the button is down, as any app can; nothing is hooked, moved or sent to the game.
fn watch_clicks(app: AppHandle) {
    thread::spawn(move || {
        augscan::keep_pace();
        let mut button = augtrack::Button::default();
        loop {
            let (watching, dead) = {
                let s = app.state::<Shared>();
                let s = s.lock().unwrap();
                (s.in_game && (s.track.window || !s.track.offer.is_empty()), s.in_game && s.dead)
            };
            let Some((down, since, sx, sy)) = augscan::mouse() else {
                // No mouse on this OS yet: stop. On Windows a failed read is passing (the lock screen, a UAC prompt or
                // Ctrl+Alt+Del own the input desktop and GetCursorPos fails there): wait and try again. Ending the
                // watcher there left every later game with no clicks and no picks marked until the app restarted
                // (Qiyana, Ashe and Aurora 2026-12-03: 0 clicks in 3 games, every round closed unmarked, the build
                // never re-planned for the augments taken).
                if !cfg!(windows) {
                    return;
                }
                thread::sleep(Duration::from_millis(250));
                continue;
            };
            // Every sample goes through the button, so a press made while no screen could be up is used up here and
            // never counts once one can.
            let clicked = button.sample(down, since);
            // a left click on League while dead (on an enemy, the HUD shows that champion): its pictures, to learn
            // the stat panel from (owner recording, save_panel)
            if clicked && dead && !watching && augscan::league_in_front() {
                save_panel(&app);
            }
            if !watching {
                thread::sleep(Duration::from_millis(250));
                continue;
            }
            // Only a click that lands in League counts: League is the active window, or the point is on League's
            // window with nothing over it (the click that brings League back from the companion is also the pick).
            // A click in a window over the game isn't a pick.
            if clicked && (augscan::league_in_front() || augscan::point_on_league(sx, sy)) {
                if let Some((x, y)) = to_game(sx, sy) {
                    let events = {
                        let state = app.state::<Shared>();
                        let mut s = state.lock().unwrap();
                        let now = clock(&s);
                        input_log(&app, serde_json::json!({"now": now, "click": [x, y]}));
                        s.track.click(now, x, y);
                        let unread = s.track.offer.is_empty() && augtrack::zone(y).is_some();
                        (std::mem::take(&mut s.track.events), unread.then_some(now))
                    };
                    let (events, unread) = events;
                    publish(&app, events);
                    // a click where cards would be while no offer is read: a screen the reader can't see (K/DA
                    // 2026-11-28, level 15 never read): its picture, for the owner's recording
                    if let Some(now) = unread {
                        partial_read(&app, now, &[]);
                    }
                }
            }
            thread::sleep(CLICK_EVERY);
        }
    });
}

/// Checks every few seconds whether a Mayhem game is running. A refused connection on 127.0.0.1 costs
/// next to nothing, so this is light enough to run all the time.
pub fn watch(app: AppHandle) {
    watch_clicks(app.clone());
    watch_tips(app.clone());
    thread::spawn(move || {
        let agent = local_agent();
        let mut last_check: Option<Instant> = None;
        // in the Practice Tool the owner's sessions read a buy within a couple of seconds (practice.rs)
        let mut practicing = false;
        loop {
            let in_game = app.state::<Shared>().lock().unwrap().in_game;
            let every = if in_game {
                CHECK_IN_GAME
            } else if practicing {
                crate::practice::PRACTICE_EVERY
            } else {
                CHECK_EVERY
            };
            if last_check.is_none_or(|at| at.elapsed() >= every) {
                last_check = Some(Instant::now());
                let stats = if enabled(&app) { live(&agent, "/gamestats") } else { None };
                let mode = stats.as_ref().and_then(|s| s.get("gameMode")?.as_str());
                let mayhem = mode == Some(MAYHEM_MODE);
                let game_time = stats.as_ref().and_then(|s| s.get("gameTime")?.as_f64()).unwrap_or(0.0);
                practicing = mode == Some(crate::practice::PRACTICE_MODE);
                if mayhem && !in_game {
                    start(&app, &agent, game_time);
                } else if mayhem {
                    tick(&app, &agent, game_time);
                } else if in_game {
                    stop(&app);
                } else if mode == Some(crate::practice::PRACTICE_MODE) {
                    // the owner's Practice Tool drills: the game's stat sheet, between Mayhem games (practice.rs)
                    crate::practice::tick(&app, &agent);
                }
            }
            let (in_game, read) = {
                let state = app.state::<Shared>();
                let s = state.lock().unwrap();
                (s.in_game, s.in_game && (s.track.window || clock(&s) < s.anvil_until))
            };
            if read && scan_on(&app) {
                scan(&app);
                // League covered or behind the companion reads too (League draws itself, augscan), so the pace is
                // the same either way (Nico 12-10: he tabbed to the companion before the cards were read)
                let nap = {
                    let s = app.state::<Shared>();
                    let s = s.lock().unwrap();
                    s.track.nap(clock(&s), true)
                };
                thread::sleep(Duration::from_secs_f64(nap));
            } else {
                thread::sleep(if in_game { CHECK_IN_GAME } else { every.min(CHECK_EVERY) });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_restart_mid_game_keeps_the_picks_from_the_input_log() {
        // a round read, then the HUD showing the pick twice (two checks agree), then the clock starting again at 0
        // after a restart (Akali 2026-12-03): the replay keeps the pick and never runs its clock backwards
        let log = [
            json!({"now": 1.0, "game": [1.0, 3, false, 1920.0]}),
            json!({"now": 10.0, "read": {"ids": [1420, 3150, 3036], "xs": [550.0, 959.5, 1368.5]}, "cursor": []}),
            json!({"now": 12.0, "read": null, "cursor": []}),
            json!({"now": 14.0, "game": [14.0, 3, false, 1920.0]}),
            json!({"now": 15.0, "hud": 1, "shows": 1420, "round": [1420, 3150, 3036]}),
            json!({"now": 40.0, "game": [40.0, 4, false, 1920.0]}),
            json!({"now": 2.0, "game": [45.0, 4, false, 1920.0]}),
        ]
        .iter()
        .map(|l| l.to_string())
        .collect::<Vec<_>>()
        .join("\n");
        let r = replay_inputs(&log).expect("replayed");
        assert_eq!(r.last_game_time, 45.0);
        assert!(r.last_now >= 40.0, "clock ran backwards: {}", r.last_now);
        assert!(resumable(r.last_game_time, 60.0));
        assert!(!resumable(r.last_game_time, 30.0), "a log ahead of the game is another game's");
        assert!(!resumable(r.last_game_time, 45.0 + 600.0), "a log long before is another game's");
    }

    /// Irelia 2026-12-13 (game 5698094461), round 4 as logged: dead at level 15, the cards (Divine Intervention,
    /// Nature is Healing, Tank Engine) read twice, then Tab held (scoreboard read, Tab capture at 772.8) until ~775.
    /// `tab` gives how scan() logs the reads made with Tab held: as empty reads before the fix, as no read after it.
    fn irelia_round4(tab: bool) -> Vec<Value> {
        let cards = json!({"ids": [1301, 2043, 1353], "xs": [550.5, 959.5, 1368.0]});
        let empty = json!({"ids": [], "xs": []});
        // rounds 1-3 as they went: Goliath, Growth Spurt, Sap Magic, each read and clicked
        let mut log = vec![json!({"now": 2.0, "game": [0.1, 1, false, 1920.0]})];
        for (now, gt, level, ids, pick) in [
            (30.0, 10.0, 3, [1081, 1019, 1041], 2),
            (320.0, 300.0, 8, [1063, 1401, 1020], 1),
            (590.0, 570.0, 12, [3129, 1322, 1029], 0),
        ] {
            let xs = [550.5, 959.5, 1368.0];
            let read = json!({"ids": ids, "xs": xs});
            log.extend([
                json!({"now": now, "game": [gt, level, true, 1920.0]}),
                json!({"now": now + 0.2, "read": read, "cursor": [0.0, 0.0]}),
                json!({"now": now + 0.4, "read": read, "cursor": [0.0, 0.0]}),
                json!({"now": now + 1.0, "click": [xs[pick], 0.42]}),
            ]);
            for k in 1..=4 {
                log.push(json!({"now": now + 1.0 + 0.5 * f64::from(k), "read": empty, "cursor": [0.0, 0.0]}));
            }
            log.push(json!({"now": now + 20.0, "game": [gt + 20.0, level, false, 1920.0]}));
        }
        log.extend([
            json!({"now": 755.0, "game": [735.0, 14, false, 1920.0]}),
            json!({"now": 759.8, "game": [739.5, 15, false, 1920.0]}),
            json!({"now": 770.8, "game": [750.3, 15, true, 1920.0]}),
            json!({"now": 771.44, "read": cards, "cursor": [1230.0, 0.97]}),
            json!({"now": 771.63, "read": cards, "cursor": [1226.0, 0.97]}),
        ]);
        for (k, now) in
            [771.94, 772.15, 772.37, 772.59, 772.87, 773.28, 773.65, 774.01, 774.37, 774.72].iter().enumerate()
        {
            let cursor = json!([[319.0, 0.67], [276.0, 0.63], [208.0, 0.63], [232.0, 0.62]][k.min(3)]);
            log.push(if tab {
                json!({"now": now, "read": null, "cursor": cursor, "tab": true})
            } else {
                json!({"now": now, "read": empty, "cursor": cursor})
            });
        }
        log.push(json!({"now": 774.9, "game": [754.4, 15, true, 1920.0]}));
        log
    }

    fn replayed(lines: &[Value]) -> augtrack::Tracker {
        let log = lines.iter().map(Value::to_string).collect::<Vec<_>>().join("\n");
        replay_inputs(&log).expect("replayed").track
    }

    #[test]
    fn the_tab_scoreboard_never_closes_an_augment_screen() {
        // before: the scoreboard's empty reads closed the screen with no pick, and with no round owed the read window
        // shut, so the screen back after Tab and the pick on Tank Engine went unseen (post-game list only)
        let t = replayed(&irelia_round4(false));
        assert_eq!(t.picked, vec![1041, 1401, 3129]);
        assert!(t.offer.is_empty() && t.rounds == 4 && !t.window, "the bug as logged: closed unmarked, window shut");
        // now: reads with Tab held are no reads, so the screen stays up and keeps being read
        let mut log = irelia_round4(true);
        let t = replayed(&log);
        assert_eq!(t.offer, vec![1301, 2043, 1353], "screen still up after Tab");
        assert!(t.window && t.rounds == 3);
        // Tab let go: the cards again, the click on Tank Engine, the screen gone: the pick is marked
        let cards = json!({"ids": [1301, 2043, 1353], "xs": [550.5, 959.5, 1368.0]});
        let empty = json!({"ids": [], "xs": []});
        log.extend([
            json!({"now": 775.2, "read": cards, "cursor": [900.0, 0.8]}),
            json!({"now": 775.4, "read": cards, "cursor": [1300.0, 0.5]}),
            json!({"now": 776.0, "click": [1368.0, 0.42]}),
            json!({"now": 776.3, "read": empty, "cursor": [1368.0, 0.9]}),
            json!({"now": 776.6, "read": empty, "cursor": [1368.0, 0.9]}),
            json!({"now": 777.1, "read": empty, "cursor": [1368.0, 0.9]}),
        ]);
        let t = replayed(&log);
        assert_eq!(t.picked, vec![1041, 1401, 3129, 1353]);
        assert!(t.offer.is_empty() && t.rounds == 4);
    }

    #[test]
    fn a_restart_mid_game_keeps_the_enemy_augments_read_on_tab() {
        // tooltip lines as tick() logs them: a scoreboard cell, then your own HUD (no cell), then the cell again
        let log = [
            json!({"now": 1.0, "game": [100.0, 7, false, 1920.0]}),
            json!({"now": 2.0, "tooltip": 1300, "stats": [], "cell": [1, 2, 0]}),
            json!({"now": 3.0, "tooltip": 1205, "stats": [], "cell": null}),
            json!({"now": 4.0, "tooltip": 1011, "stats": [["Damage Dealt", 3455.0]], "cell": [1, 2, 1]}),
            json!({"now": 5.0, "game": [104.0, 7, false, 1920.0]}),
        ]
        .iter()
        .map(|l| l.to_string())
        .collect::<Vec<_>>()
        .join("\n");
        let r = replay_inputs(&log).expect("replayed");
        assert_eq!(r.tab.rows(1)[2], vec![1300, 1011]);
        assert!(r.tab.rows(0).iter().all(Vec::is_empty));
        assert_eq!(r.last_game_time, 104.0);
    }

    #[test]
    fn resource_from_active_player() {
        let a = json!({"championStats": {"resourceValue": 312.456, "resourceMax": 1200.0, "resourceType": "MANA"}});
        assert_eq!(resource_of(&a), Some(json!([312.5, 1200.0, "MANA"])));
        let energy = json!({"championStats": {"resourceValue": 200, "resourceMax": 200, "resourceType": "ENERGY"}});
        assert_eq!(resource_of(&energy), Some(json!([200.0, 200.0, "ENERGY"])));
        // no type still logs the numbers; no numbers logs nothing
        let untyped = json!({"championStats": {"resourceValue": 5.0, "resourceMax": 10.0}});
        assert_eq!(resource_of(&untyped), Some(json!([5.0, 10.0, ""])));
        assert_eq!(resource_of(&json!({"championStats": {"resourceType": "MANA"}})), None);
        assert_eq!(resource_of(&json!({})), None);
    }

    #[test]
    fn the_stat_sheet_line_for_the_after_game_check() {
        let row = json!({"rawChampionName": "game_character_displayname_Senna"});
        let active = json!({
            "abilities": {"Q": {"abilityLevel": 5}, "W": {"abilityLevel": 5}, "E": {"abilityLevel": 4}, "R": {"abilityLevel": 3}},
            "championStats": {"attackDamage": 213.25, "critChance": 0.5, "resourceType": "MANA"},
        });
        let held = (18, vec![3087, 6620], vec![2133, 3051]);
        let line = sheet(&active, &row, &held, 1040.5).expect("a sheet");
        assert_eq!(
            line,
            json!({
                "t": 1040.5, "champ": "Senna", "level": 18, "items": [3087, 6620], "augments": [2133, 3051],
                "skills": [5, 5, 4, 3],
                "stats": {"attackDamage": 213.25, "critChance": 0.5, "resourceType": "MANA"},
            })
        );
        // before the game sends stats or a level, nothing is logged
        assert_eq!(sheet(&json!({"championStats": {}}), &row, &held, 0.0), None);
        assert_eq!(sheet(&active, &row, &(0, vec![], vec![]), 0.0), None);
        // a sheet line in the log doesn't disturb a restart's replay
        let log = [
            json!({"now": 1.0, "game": [1.0, 3, false, 1920.0]}).to_string(),
            json!({"now": 1.0, "sheet": line}).to_string(),
            json!({"now": 3.0, "game": [3.0, 3, false, 1920.0]}).to_string(),
        ]
        .join("\n");
        assert_eq!(replay_inputs(&log).expect("replayed").last_game_time, 3.0);
    }

    #[test]
    fn a_game_line_with_mana_still_replays() {
        let log = [
            r#"{"now":0.0,"game":[60.0,3,false,1920.0],"res":[300.0,600.0,"MANA"]}"#,
            r#"{"now":2.0,"game":[62.0,3,false,1920.0],"res":[280.5,600.0,"MANA"]}"#,
        ]
        .join("\n");
        let r = replay_inputs(&log).expect("replays");
        assert_eq!(r.last_game_time, 62.0);
        assert_eq!(r.last_now, 2.0);
    }

    #[test]
    fn alias_from_raw_champion_name() {
        assert_eq!(champion_alias("game_character_displayname_MonkeyKing"), Some("MonkeyKing"));
        assert_eq!(champion_alias("game_character_displayname_"), None);
        assert_eq!(champion_alias("Wukong"), None);
        // Seraphine's name key (archive/probe 5687300716): read as no champion before 2026-12-22
        assert_eq!(champion_alias("Character_Seraphine_Name"), Some("Seraphine"));
        assert_eq!(champion_alias("Character__Name"), None);
        let row = |raw: &str, skin: &str| serde_json::json!({"rawChampionName": raw, "rawSkinName": skin});
        assert_eq!(
            row_alias(&row("Character_Seraphine_Name", "game_character_skin_displayname_Seraphine_2")),
            Some("Seraphine")
        );
        // an unknown name key falls back to the skin's champion
        assert_eq!(row_alias(&row("Something_Else", "game_character_skin_displayname_Aatrox_7")), Some("Aatrox"));
        assert_eq!(row_alias(&row("Something_Else", "game_character_displayname_Aatrox")), Some("Aatrox"));
        assert_eq!(
            row_alias(&row("game_character_displayname_Viego", "game_character_skin_displayname_Aatrox_7")),
            Some("Viego")
        );
        assert_eq!(row_alias(&serde_json::json!({})), None);
    }

    #[test]
    fn finds_the_players_row() {
        let players = vec![
            json!({"riotId": "Someone#EUW", "level": 3}),
            json!({"riotId": "Nico#NA1", "summonerName": "Nico", "isDead": true, "level": 7}),
        ];
        assert_eq!(my_row("Nico#NA1", &players).unwrap()["level"].as_u64(), Some(7));
        assert_eq!(my_row("Nico", &players).unwrap()["level"].as_u64(), Some(7));
        assert!(my_row("Else#1", &players).is_none());
    }
}
