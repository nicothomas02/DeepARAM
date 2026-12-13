// Match sharing: off until the player says yes. On first launch DeepARAM asks once (ui/share.html); the tray's
// "Share match data" item changes it at any time. When it's on, the app reads finished ARAM Mayhem games from the
// League client on this computer and sends them to the site with no names, Riot IDs or account ids: champions,
// items, augments, runes, spells, scores and the result. Turning it off asks the site to remove what was sent.
//
// Each send carries a random key made on this computer (never a Riot sign-in token, Nico 2026-11-27); the site keeps
// only a salted hash of it (web/src/lib/shared-games.ts), which is what lets "off" remove the games again. Players who
// shared before the key send their token once so the site can move those games to the key.

use std::{
    collections::BTreeSet,
    fs,
    path::PathBuf,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{menu::CheckMenuItem, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, Wry};

const GAMES_URL: &str = "https://deeparam.com/api/games";
/// ARAM Mayhem queues. 2450 also serves Mayhem games but isn't on Riot's public queue list.
const MAYHEM_QUEUES: [u64; 2] = [2400, 2450];
const CHECK_EVERY: Duration = Duration::from_secs(90);
/// How many recent games to look through, and how many sent game ids to remember.
const RECENT: usize = 20;
/// When sharing is turned on, look further back once (the player's own games, which they just agreed to share), so
/// one opt-in brings more than a single page of games and their trends start full.
const BACKFILL: usize = 100;
/// The client's match history is read a page at a time.
const PAGE: usize = 20;
/// The site takes up to 50 games a send (web/src/app/api/games/route.ts); stay under it.
const SEND_MAX: usize = 40;
/// How many times to try moving games shared by sign-in token to the key before giving up (each try sends the
/// token, which the app otherwise never does).
const MIGRATE_TRIES: u32 = 10;
const KEEP_SENT: usize = 400;
/// How many of the player's own games the trends keep.
const KEEP_TRENDS: usize = 50;
const ASK_AFTER: Duration = Duration::from_secs(4);

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct State {
    /// The first-launch question was answered (either way).
    asked: bool,
    enabled: bool,
    /// Game ids already sent, newest last.
    sent: Vec<u64>,
    /// A random key made on this computer that ties this player's shares together, so turning sharing off can remove
    /// them. Sent instead of a Riot sign-in token (Riot's developer policies, Nico 2026-11-27).
    key: String,
    /// Games shared before the key (by sign-in token) were moved to it, or there were none.
    migrated: bool,
    /// Tries at that move so far. New games are shared under the key while it's pending, so a failing move never
    /// stops sharing (before 0.3.17 it did).
    migrate_tries: u32,
    /// The player agreed to sharing under the wording that says which of the ten players they were is shared too
    /// (their seat in the game, no name), so a player can be compared to themselves over time (Nico 2026-11-28).
    /// Players who turned sharing on before that wording never send it unless they agree again.
    seat_ok: bool,
    /// A player who already shared was asked once after a game whether to add the seat (yes or no).
    seat_asked: bool,
    /// The player agreed to the wording that also shares the augment cards DeepARAM read on their screen each round
    /// (rerolls included), with which of the ten players they were (Nico 2026-11-28: real offer rates per augment and
    /// champion). Sent only with the seat; players who agreed before that wording are asked once in the review.
    offers_ok: bool,
    /// A sharer was asked once after a game whether to add the cards (yes or no).
    offers_asked: bool,
    /// The one look further back since sharing was last turned on is done.
    backfilled: bool,
    /// The player's own line from each recent Mayhem game, newest last, kept on this computer only: what the
    /// review's "Your trends" shows to players who share. Never sent anywhere.
    trends: Vec<Trend>,
}

/// One game of the player's own, as shares of their team (so a long game doesn't look better than a short one).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Trend {
    pub id: u64,
    pub champ: u64,
    pub played: String,
    pub minutes: f64,
    /// Your damage to champions over your team's.
    pub dmg_share: f64,
    /// Damage you took over what your team took.
    pub taken_share: f64,
    /// (Kills + assists) over your team's kills.
    pub kp: f64,
    pub deaths_per10: f64,
    /// For champion select's "your record", worked out on this computer.
    pub win: bool,
}

pub struct Sharing {
    file: PathBuf,
    state: Mutex<State>,
    item: Mutex<Option<CheckMenuItem<Wry>>>,
}

impl Sharing {
    pub fn load(app: &AppHandle) -> Self {
        let dir = app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."));
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("sharing.json");
        let state = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Sharing { file, state: Mutex::new(state), item: Mutex::new(None) }
    }

    fn update<R>(&self, f: impl FnOnce(&mut State) -> R) -> R {
        let mut state = self.state.lock().unwrap();
        let out = f(&mut state);
        if let Ok(json) = serde_json::to_vec_pretty(&*state) {
            let _ = fs::write(&self.file, json);
        }
        out
    }

    fn enabled(&self) -> bool {
        self.state.lock().unwrap().enabled
    }

    /// The sharing key, made on first use.
    fn key(&self) -> Option<String> {
        if let Some(k) = Some(self.state.lock().unwrap().key.clone()).filter(|k| k.len() == 64) {
            return Some(k);
        }
        let k = new_key()?;
        self.update(|s| s.key = k.clone());
        Some(k)
    }
}

/// The tray item. Its tick follows the saved choice, also when the first-launch window changes it.
pub fn menu_item(app: &AppHandle) -> tauri::Result<CheckMenuItem<Wry>> {
    let sharing = app.state::<Sharing>();
    let item =
        CheckMenuItem::with_id(app, "share", "Share match data (anonymous)", true, sharing.enabled(), None::<&str>)?;
    *sharing.item.lock().unwrap() = Some(item.clone());
    Ok(item)
}

/// The tray item was clicked: it has already flipped its tick, so follow it.
pub fn on_menu(app: &AppHandle) {
    let on = app.state::<Sharing>().item.lock().unwrap().as_ref().and_then(|i| i.is_checked().ok()).unwrap_or(false);
    set(app, on);
}

/// Saves the player's choice. Turning sharing off removes the games already sent.
pub fn set(app: &AppHandle, on: bool) {
    let sharing = app.state::<Sharing>();
    let was = sharing.update(|s| {
        s.asked = true;
        if on && !s.enabled {
            s.backfilled = false;
        }
        std::mem::replace(&mut s.enabled, on)
    });
    if let Some(item) = sharing.item.lock().unwrap().as_ref() {
        let _ = item.set_checked(on);
    }
    if was && !on {
        let app = app.clone();
        thread::spawn(move || {
            let key = app.state::<Sharing>().key();
            if key.is_some_and(|k| post(json!({ "action": "remove", "key": k })).is_ok()) {
                app.state::<Sharing>().update(|s| s.sent.clear());
            }
        });
    }
}

/// Whether sharing is on, for the companion's occasional invitation after a won game.
#[tauri::command]
pub fn share_status(app: AppHandle) -> bool {
    app.state::<Sharing>().enabled()
}

/// The player's own recent games for the review's "Your trends", only while sharing is on (the thanks for sharing):
/// {sharing, games: [Trend], oldest first}.
#[tauri::command]
pub fn my_trends(app: AppHandle) -> Value {
    let s = app.state::<Sharing>();
    let st = s.state.lock().unwrap();
    if !st.enabled {
        return json!({ "sharing": false, "games": [] });
    }
    json!({ "sharing": true, "games": st.trends, "seat": st.seat_ok, "seatAsked": st.seat_asked, "offers": st.offers_ok, "offersAsked": st.offers_asked })
}

/// The signed-in player's own line from a full match-history game, found by their puuid. None when they aren't in it.
pub fn own_line(game: &Value, puuid: &str) -> Option<Trend> {
    let id = game["gameId"].as_u64()?;
    let pid =
        game["participantIdentities"].as_array()?.iter().find(|p| p["player"]["puuid"].as_str() == Some(puuid))?
            ["participantId"]
            .as_u64()?;
    let parts = game["participants"].as_array()?;
    let me = parts.iter().find(|p| p["participantId"].as_u64() == Some(pid))?;
    let team = me["teamId"].as_u64()?;
    let num = |p: &Value, k: &str| p["stats"][k].as_f64().unwrap_or(0.0);
    let mates: Vec<&Value> = parts.iter().filter(|p| p["teamId"].as_u64() == Some(team)).collect();
    let sum = |k: &str| mates.iter().map(|p| num(p, k)).sum::<f64>();
    let share = |mine: f64, all: f64| if all > 0.0 { mine / all } else { 0.0 };
    let duration = game["gameDuration"].as_f64().unwrap_or(0.0);
    let secs = if duration > 20_000.0 { duration / 1000.0 } else { duration };
    if secs < 60.0 {
        return None;
    }
    let created = game["gameCreation"].as_u64().unwrap_or(0);
    let round = |v: f64| (v * 1000.0).round() / 1000.0;
    Some(Trend {
        id,
        champ: me["championId"].as_u64()?,
        played: ymd(created / 1000),
        minutes: round(secs / 60.0),
        dmg_share: round(share(num(me, "totalDamageDealtToChampions"), sum("totalDamageDealtToChampions"))),
        taken_share: round(share(num(me, "totalDamageTaken"), sum("totalDamageTaken"))),
        kp: round(share(num(me, "kills") + num(me, "assists"), sum("kills")).min(1.0)),
        deaths_per10: round(num(me, "deaths") / (secs / 600.0)),
        win: me["stats"]["win"].as_bool().unwrap_or(false),
    })
}

/// Called from ui/share.html with the player's answer.
#[tauri::command]
pub fn share_choice(app: AppHandle, enabled: bool, seat: Option<bool>, offers: Option<bool>) {
    // ui/share.html and the review's invitation list "which of the ten players you were" as shared, so yes covers the
    // seat too; a yes from a place that doesn't say so passes seat: false. The augment cards go only from places whose
    // wording lists them (offers: true).
    app.state::<Sharing>().update(|s| {
        s.seat_ok = enabled && seat.unwrap_or(true);
        s.offers_ok = s.seat_ok && offers.unwrap_or(false);
    });
    set(&app, enabled);
    if let Some(win) = app.get_webview_window("share") {
        let _ = win.close();
    }
}

/// A sharer's answer to the review's one-time question about also sharing which player they were.
#[tauri::command]
pub fn seat_choice(app: AppHandle, ok: bool) {
    app.state::<Sharing>().update(|s| {
        s.seat_ok = ok && s.enabled;
        s.seat_asked = true;
    });
}

/// A sharer's answer to the review's one-time question about also sharing the augment cards read on their screen.
#[tauri::command]
pub fn offers_choice(app: AppHandle, ok: bool) {
    app.state::<Sharing>().update(|s| {
        s.offers_ok = ok && s.enabled && s.seat_ok;
        s.offers_asked = true;
    });
}

/// One game's augment cards as the app read them: when it started (Unix seconds), the player's champion (champion id;
/// 0 when unknown, as in reads kept before it was recorded) and each read, in order:
/// [game seconds, champion level, [card ids left to right]] (a reroll shows as the next read with one card changed).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GameOffers {
    pub start: u64,
    pub champ: u64,
    pub reads: Vec<(u64, u64, Vec<i64>)>,
}

/// How many games' card reads are kept on this computer to go with their shared game.
const KEEP_OFFERS: usize = 30;
/// A game's card reads go with the shared game that started within this many seconds of them (the game is created
/// when loading starts; the app sees it once the game runs).
const OFFERS_WITHIN: u64 = 900;

fn offers_file(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".")).join("offers.json")
}

/// Whether this sharer agreed to share their card reads (so a game's reads are kept).
pub fn keeps_offers(app: &AppHandle) -> bool {
    let st = app.state::<Sharing>();
    let s = st.state.lock().unwrap();
    s.enabled && s.seat_ok && s.offers_ok
}

/// The player's champion in the game running now, from the client's game session (0 when it can't be read), so the
/// game's card reads go only with a shared game on that champion (offers_for).
pub fn champion_now() -> u64 {
    let Some(lcu) = Lcu::find() else { return 0 };
    let Some(puuid) =
        lcu.get("/lol-summoner/v1/current-summoner").ok().and_then(|s| s["puuid"].as_str().map(String::from))
    else {
        return 0;
    };
    lcu.get("/lol-gameflow/v1/session").ok().and_then(|s| session_champion(&s, &puuid)).unwrap_or(0)
}

/// The champion id of the player `puuid` in a gameflow session (gameData.teamOne/teamTwo).
fn session_champion(session: &Value, puuid: &str) -> Option<u64> {
    ["teamOne", "teamTwo"]
        .iter()
        .filter_map(|k| session["gameData"][k].as_array())
        .flatten()
        .find(|p| p["puuid"].as_str() == Some(puuid))?["championId"]
        .as_u64()
        .filter(|c| *c > 0)
}

/// Keeps a finished game's card reads for sharing, only for a sharer who agreed to share them.
pub fn keep_offers(app: &AppHandle, game: GameOffers) {
    if !keeps_offers(app) || game.reads.is_empty() {
        return;
    }
    let file = offers_file(app);
    let mut all: Vec<GameOffers> =
        fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    all.push(game);
    let extra = all.len().saturating_sub(KEEP_OFFERS);
    all.drain(..extra);
    if let Ok(json) = serde_json::to_vec(&all) {
        let _ = fs::write(&file, json);
    }
}

/// The card reads of the game created at `created` (Unix seconds) that the sharer played on `champ` and finished with
/// augments `augs`: among the kept games within OFFERS_WITHIN on the same champion, the one whose reads hold the
/// final augments first, then the closest in time. Matching on time alone gave one game's reads to two shared games
/// (3 of the first 91 shared rows). Reads kept before the champion was recorded (champ 0) go only with a game whose
/// final augments they hold.
pub fn offers_for<'a>(all: &'a [GameOffers], created: u64, champ: u64, augs: &[i64]) -> Option<&'a GameOffers> {
    let holds = |g: &GameOffers| augs.iter().any(|a| g.reads.iter().any(|r| r.2.contains(a)));
    all.iter()
        .filter(|g| g.start.abs_diff(created) <= OFFERS_WITHIN)
        .filter(|g| if g.champ == 0 || champ == 0 { holds(g) } else { g.champ == champ })
        .min_by_key(|g| (!holds(g), g.start.abs_diff(created)))
}

/// The sharer's champion and final augments in a match-history game, by their puuid.
fn my_pick(game: &Value, puuid: &str) -> Option<(u64, Vec<i64>)> {
    let pid =
        game["participantIdentities"].as_array()?.iter().find(|p| p["player"]["puuid"].as_str() == Some(puuid))?
            ["participantId"]
            .as_u64()?;
    let me = game["participants"].as_array()?.iter().find(|p| p["participantId"].as_u64() == Some(pid))?;
    let augs = (1..=6).filter_map(|i| me["stats"][format!("playerAugment{i}")].as_i64()).filter(|a| *a > 0).collect();
    Some((me["championId"].as_u64().unwrap_or(0), augs))
}

/// Asks once, a moment after the first launch, whether the player wants to share.
pub fn ask_once(app: &AppHandle) {
    if app.state::<Sharing>().state.lock().unwrap().asked {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(ASK_AFTER);
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || open_question(&handle));
    });
}

fn open_question(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("share") {
        let _ = win.set_focus();
        return;
    }
    let _ = crate::shared_profile(app, WebviewWindowBuilder::new(app, "share", WebviewUrl::App("share.html".into())))
        .title("See your trends")
        .inner_size(460.0, 860.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .center()
        .focused(true)
        .background_color(tauri::window::Color(9, 11, 15, 255))
        .build();
}

/// Checks for newly finished Mayhem games every so often while sharing is on.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut pending: Vec<(u64, u8)> = Vec::new();
        let mut last = Instant::now() - CHECK_EVERY;
        loop {
            thread::sleep(Duration::from_secs(15));
            let sharing = app.state::<Sharing>();
            if !sharing.enabled() {
                pending.clear();
                continue;
            }
            let Some(lcu) = Lcu::find() else { continue };
            // During a game, only note its id; reading and sending waits until it's over.
            let session = lcu.get("/lol-gameflow/v1/session").unwrap_or(Value::Null);
            let phase = session["phase"].as_str().unwrap_or("");
            if matches!(phase, "GameStart" | "InProgress" | "Reconnect") {
                let id = session["gameData"]["gameId"].as_u64().unwrap_or(0);
                let queue = session["gameData"]["queue"]["id"].as_u64().unwrap_or(0);
                if id > 0 && MAYHEM_QUEUES.contains(&queue) && !pending.iter().any(|(p, _)| *p == id) {
                    pending.push((id, 0));
                }
                continue;
            }
            if last.elapsed() < CHECK_EVERY && pending.is_empty() {
                continue;
            }
            last = Instant::now();
            let (sent, traced): (BTreeSet<u64>, BTreeSet<u64>) = {
                let s = sharing.state.lock().unwrap();
                (s.sent.iter().copied().collect(), s.trends.iter().map(|t| t.id).collect())
            };
            let me =
                lcu.get("/lol-summoner/v1/current-summoner").ok().and_then(|s| s["puuid"].as_str().map(String::from));
            let (backfilled, seat_ok, offers_ok) = {
                let s = sharing.state.lock().unwrap();
                (s.backfilled, s.seat_ok, s.offers_ok)
            };
            let seat = if seat_ok { me.as_deref() } else { None };
            let kept: Vec<GameOffers> = if seat_ok && offers_ok {
                fs::read(offers_file(&app)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
            } else {
                Vec::new()
            };
            let Some(recent) = recent_mayhem(&lcu, if backfilled { RECENT } else { BACKFILL }) else { continue };
            let mut ids: Vec<u64> = pending.iter().map(|(id, _)| *id).collect();
            // Trends only want the newest games; older ones are read just to be sent.
            let near: BTreeSet<u64> = ids.iter().chain(recent.iter().take(RECENT)).copied().collect();
            ids.extend(recent);
            // A game is read if it still has to be sent, or is recent and isn't in the player's trends yet.
            ids.retain(|id| !sent.contains(id) || (me.is_some() && near.contains(id) && !traced.contains(id)));
            let (ids, caught_up) = this_round(ids);
            let mut games = Vec::new();
            let mut done = Vec::new();
            let mut lines = Vec::new();
            for id in ids {
                // Stats can take a minute to appear after a game; a missing one is tried again next time.
                if let Ok(game) = lcu.get(&format!("/lol-match-history/v1/games/{id}")) {
                    if !traced.contains(&id) {
                        if let Some(line) = me.as_deref().and_then(|me| own_line(&game, me)) {
                            lines.push(line);
                        }
                    }
                    if sent.contains(&id) {
                        continue;
                    }
                    done.push(id);
                    let created = game["gameCreation"].as_u64().unwrap_or(0) / 1000;
                    let offers = seat
                        .and_then(|me| my_pick(&game, me))
                        .and_then(|(champ, augs)| offers_for(&kept, created, champ, &augs));
                    if let Some(clean) = anonymise(&game, seat, offers) {
                        games.push(clean);
                    }
                }
            }
            if !lines.is_empty() {
                sharing.update(|s| {
                    s.trends.extend(lines);
                    s.trends.sort_by_key(|t| t.id);
                    s.trends.dedup_by_key(|t| t.id);
                    let extra = s.trends.len().saturating_sub(KEEP_TRENDS);
                    s.trends.drain(..extra);
                });
            }
            let Some(key) = sharing.key() else { continue };
            // Once, for players who shared before the key: the sign-in token proves the account one last time so the
            // site can move those games to the key. After that the token is never sent. A failed move is tried again
            // next round (at most MIGRATE_TRIES times) and never holds back new games.
            let (migrated, had) = {
                let s = sharing.state.lock().unwrap();
                (s.migrated, !s.sent.is_empty())
            };
            if !migrated {
                let ok = !had || send_to(&lcu, GAMES_URL, json!({ "action": "migrate", "key": key })).is_ok();
                sharing.update(|s| {
                    s.migrate_tries += 1;
                    s.migrated = ok || s.migrate_tries >= MIGRATE_TRIES;
                });
            }
            if !games.is_empty() && post(json!({ "action": "share", "key": key, "games": games })).is_err() {
                continue;
            }
            if caught_up && !backfilled {
                sharing.update(|s| s.backfilled = true);
            }
            for (_, tries) in pending.iter_mut() {
                *tries += 1;
            }
            pending.retain(|(id, tries)| !done.contains(id) && *tries < 20);
            if !done.is_empty() {
                sharing.update(|s| {
                    s.sent.extend(done);
                    let extra = s.sent.len().saturating_sub(KEEP_SENT);
                    s.sent.drain(..extra);
                });
            }
        }
    });
}

/// The Mayhem game ids among the player's last `count` games, newest first, once each. None when the first page can't
/// be read (client still starting), so a backfill isn't marked done early.
/// The owner's build asks Riot's match-history service first (archive::history_ids, signed in with the client's own
/// session, as the old importer did): the client's own list ignores its page numbers and only ever gives the latest
/// ~20 games, so asking it for 100 returned the same 20 five times (archive-sent.json, 2026-12-10) and anything older
/// could never be caught up. The client's list stays the fallback, read until a page brings nothing new (#1189).
pub(crate) fn recent_mayhem(lcu: &Lcu, count: usize) -> Option<Vec<u64>> {
    #[cfg(feature = "owner")]
    if count > PAGE {
        if let Some(ids) = crate::archive::history_ids(lcu, count) {
            return Some(ids);
        }
    }
    let mut ids = Vec::new();
    let mut seen: Vec<u64> = Vec::new();
    let mut beg = 0;
    while beg < count {
        let end = (beg + PAGE).min(count);
        let path = format!("/lol-match-history/v1/products/lol/current-summoner/matches?begIndex={beg}&endIndex={end}");
        let Some(games) = lcu.get(&path).ok().and_then(|l| l["games"]["games"].as_array().cloned()) else {
            if beg == 0 {
                return None;
            }
            break;
        };
        // The client can answer a later page with the same games again (NicoPC 12-10: archive-sent.json held each
        // of 21 games 5 times, and every archive push said "5 new games" for one): a page with nothing new ends it.
        let page_ids = page_game_ids(&games);
        add_new(&mut ids, mayhem_ids(&games));
        if games.len() < end - beg || (!page_ids.is_empty() && page_ids.iter().all(|g| seen.contains(g))) {
            break;
        }
        seen.extend(page_ids);
        beg = end;
    }
    ids.sort_unstable_by(|a, b| b.cmp(a));
    ids.dedup();
    Some(ids)
}

/// Every game id on a page of match history, Mayhem or not.
fn page_game_ids(games: &[Value]) -> Vec<u64> {
    games.iter().filter_map(|g| g["gameId"].as_u64()).collect()
}

/// Adds the ids not yet in `ids`.
fn add_new(ids: &mut Vec<u64>, more: Vec<u64>) {
    for id in more {
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
}

fn mayhem_ids(games: &[Value]) -> Vec<u64> {
    games
        .iter()
        .filter(|g| g["queueId"].as_u64().is_some_and(|q| MAYHEM_QUEUES.contains(&q)))
        .filter_map(|g| g["gameId"].as_u64())
        .collect()
}

/// The ids to read this round, newest first, at most what one send carries; true when nothing is left for later.
fn this_round(mut ids: Vec<u64>) -> (Vec<u64>, bool) {
    ids.sort_unstable_by(|a, b| b.cmp(a));
    ids.dedup();
    let caught_up = ids.len() <= SEND_MAX;
    ids.truncate(SEND_MAX);
    (ids, caught_up)
}

/// Posts to the site with the sharing key; no sign-in token.
fn post(body: Value) -> Result<Value, ()> {
    ureq::post(GAMES_URL).send_json(&body).map_err(|_| ())?.body_mut().read_json::<Value>().map_err(|_| ())
}

/// 32 random bytes from the operating system, as hex.
fn new_key() -> Option<String> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).ok()?;
    Some(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// Posts with the client's sign-in token and server: the one-time move of games shared before the key, and the owner's
/// "App vs you" card (archive.rs relay_advice).
pub(crate) fn send_to(lcu: &Lcu, url: &str, mut body: Value) -> Result<Value, ()> {
    let region = lcu.get("/riotclient/region-locale").unwrap_or(Value::Null);
    let platform = platform_for(region["region"].as_str().unwrap_or("")).ok_or(())?;
    let token = lcu
        .get("/lol-rso-auth/v1/authorization/access-token")
        .ok()
        .and_then(|t| t["token"].as_str().map(String::from))
        .or_else(|| {
            lcu.get("/lol-league-session/v1/league-session-token").ok().and_then(|t| t.as_str().map(String::from))
        })
        .ok_or(())?;
    body["token"] = json!(token);
    body["platform"] = json!(platform);
    ureq::post(url).send_json(&body).map_err(|_| ())?.body_mut().read_json::<Value>().map_err(|_| ())
}

/// The game server the site uses for a client region, as the My Stats helper maps it.
pub(crate) fn platform_for(region: &str) -> Option<&'static str> {
    Some(match region.to_uppercase().as_str() {
        "NA" | "NA1" => "na1",
        "EUW" | "EUW1" => "euw1",
        "EUNE" | "EUN" | "EUN1" => "eun1",
        "BR" | "BR1" => "br1",
        "LAN" | "LA1" => "la1",
        "LAS" | "LA2" => "la2",
        "TR" | "TR1" => "tr1",
        "RU" => "ru",
        "ME" | "ME1" => "me1",
        "KR" => "kr",
        "JP" | "JP1" => "jp1",
        "OCE" | "OC1" => "oc1",
        "SG" | "SG2" | "PH" | "TH" => "sg2",
        "TW" | "TW2" => "tw2",
        "VN" | "VN2" => "vn2",
        _ => return None,
    })
}

/// A game with no names, Riot IDs or account ids, players in a fixed order so the sharer can't be picked out
/// by position. With `seat` (the sharer's puuid, only when they agreed to it), `me` says which player in that order
/// is the sharer: an index, never a name or id. None when the game is missing what makes it usable. Mirrors
/// importer/mayhem_import.py.
fn anonymise(game: &Value, seat: Option<&str>, offers: Option<&GameOffers>) -> Option<Value> {
    let id = game["gameId"].as_u64()?;
    let version: Vec<&str> = game["gameVersion"].as_str()?.split('.').collect();
    let created = game["gameCreation"].as_u64().filter(|c| *c > 0)?;
    if version.len() < 2 {
        return None;
    }
    let num = |v: &Value| v.as_u64().unwrap_or(0);
    let present = |s: &Value, keys: &mut dyn Iterator<Item = String>| -> Vec<u64> {
        keys.map(|k| num(&s[k.as_str()])).filter(|v| *v > 0).collect()
    };
    let mine = seat.and_then(|puuid| {
        game["participantIdentities"].as_array()?.iter().find(|p| p["player"]["puuid"].as_str() == Some(puuid))?
            ["participantId"]
            .as_u64()
    });
    let mut players: Vec<(bool, Value)> = game["participants"]
        .as_array()?
        .iter()
        .map(|p| {
            let s = &p["stats"];
            let is_me = mine.is_some() && p["participantId"].as_u64() == mine;
            let multi = ["doubleKills", "tripleKills", "quadraKills", "pentaKills"].map(|k| num(&s[k]));
            let line = json!({
                "team": num(&p["teamId"]), "champ": num(&p["championId"]), "win": s["win"].as_bool().unwrap_or(false),
                "k": num(&s["kills"]), "d": num(&s["deaths"]), "a": num(&s["assists"]),
                "dmg": num(&s["totalDamageDealtToChampions"]), "taken": num(&s["totalDamageTaken"]), "heal": num(&s["totalHeal"]),
                "gold": num(&s["goldEarned"]), "cs": num(&s["totalMinionsKilled"]) + num(&s["neutralMinionsKilled"]),
                "level": num(&s["champLevel"]),
                "multi": multi,
                "spree": num(&s["largestKillingSpree"]),
                "augs": present(s, &mut (1..=6).map(|i| format!("playerAugment{i}"))),
                "items": present(s, &mut (0..7).map(|i| format!("item{i}"))),
                "spells": [num(&p["spell1Id"]), num(&p["spell2Id"])],
                "styles": [num(&s["perkPrimaryStyle"]), num(&s["perkSubStyle"])],
                "perks": present(s, &mut (0..6).map(|i| format!("perk{i}"))),
            });
            (is_me, line)
        })
        .collect();
    players.sort_by_key(|(_, p)| (num(&p["team"]), num(&p["champ"])));
    let me = players.iter().position(|(m, _)| *m);
    let players: Vec<Value> = players.into_iter().map(|(_, p)| p).collect();
    let teams: Vec<Value> = game["teams"]
        .as_array()
        .map(|ts| {
            ts.iter()
                .map(|t| {
                    json!({
                        "id": num(&t["teamId"]),
                        "win": t["win"].as_str() == Some("Win") || t["win"].as_bool() == Some(true),
                        "towers": num(&t["towerKills"]), "inhibs": num(&t["inhibitorKills"]),
                        "firstBlood": t["firstBlood"].as_bool().unwrap_or(false),
                        "firstTower": t["firstTower"].as_bool().unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let duration = num(&game["gameDuration"]);
    let mut out = json!({
        "id": id.to_string(),
        "platform": game["platformId"].as_str().unwrap_or("").to_lowercase(),
        "patch": format!("{}.{}", version[0], version[1]),
        "queue": num(&game["queueId"]),
        "played": ymd(created / 1000),
        "duration": if duration > 20_000 { (duration + 500) / 1000 } else { duration },
        "teams": teams,
        "players": players,
    });
    if let Some(i) = me {
        out["me"] = json!(i);
        // the sharer's own augment cards, read off their screen (only with the seat: an offer belongs to a champion)
        if let Some(o) = offers.filter(|o| !o.reads.is_empty()) {
            out["offers"] = json!(o.reads);
        }
    }
    Some(out)
}

/// A Unix time in seconds as YYYY-MM-DD (UTC).
fn ymd(secs: u64) -> String {
    // Howard Hinnant's days-to-civil.
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// The League client's local API on this computer, read-only.
pub(crate) struct Lcu {
    base: String,
    auth: String,
    agent: ureq::Agent,
}

impl Lcu {
    pub(crate) fn find() -> Option<Self> {
        let (port, password) = lockfile().or_else(command_line)?;
        // The client serves its local API with Riot's own certificate; the connection never leaves 127.0.0.1.
        let agent = ureq::Agent::config_builder()
            .tls_config(ureq::tls::TlsConfig::builder().disable_verification(true).build())
            .timeout_global(Some(Duration::from_secs(15)))
            .build()
            .into();
        Some(Lcu {
            base: format!("https://127.0.0.1:{port}"),
            auth: format!("Basic {}", base64(format!("riot:{password}").as_bytes())),
            agent,
        })
    }

    pub(crate) fn get(&self, path: &str) -> Result<Value, ()> {
        self.agent
            .get(format!("{}{path}", self.base))
            .header("Authorization", &self.auth)
            .call()
            .map_err(|_| ())?
            .body_mut()
            .read_json()
            .map_err(|_| ())
    }
}

fn lockfile() -> Option<(String, String)> {
    let candidates: &[&str] = if cfg!(windows) {
        &[r"C:\Riot Games\League of Legends\lockfile", r"D:\Riot Games\League of Legends\lockfile"]
    } else {
        &["/Applications/League of Legends.app/Contents/LoL/lockfile"]
    };
    let mut paths: Vec<PathBuf> = candidates.iter().map(PathBuf::from).collect();
    if let Some(home) = std::env::var_os("HOME") {
        paths.push(PathBuf::from(home).join("Applications/League of Legends.app/Contents/LoL/lockfile"));
    }
    paths.iter().find_map(|p| parse_lockfile(&fs::read_to_string(p).ok()?))
}

/// "LeagueClient:<pid>:<port>:<password>:<protocol>"
fn parse_lockfile(text: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = text.trim().split(':').collect();
    if parts.len() != 5 || !parts[2].chars().all(|c| c.is_ascii_digit()) || parts[3].is_empty() {
        return None;
    }
    Some((parts[2].to_string(), parts[3].to_string()))
}

/// For installs outside the usual folder: the running client's command line has the port and password.
fn command_line() -> Option<(String, String)> {
    // PowerShell costs about a second of processor time: only ask it when the client is actually running.
    if !crate::procs::running("LeagueClientUx.exe") {
        return None;
    }
    let mut cmd = if cfg!(windows) {
        let mut c = std::process::Command::new("powershell");
        c.args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | ForEach-Object { $_.CommandLine }",
        ]);
        c
    } else {
        let mut c = std::process::Command::new("ps");
        c.args(["-A", "-o", "args="]);
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let out = String::from_utf8(cmd.output().ok()?.stdout).ok()?;
    out.lines().filter(|l| l.contains("LeagueClientUx")).find_map(|l| {
        let arg = |name: &str| {
            let start = l.find(name)? + name.len();
            let value: String =
                l[start..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
            (!value.is_empty()).then_some(value)
        };
        Some((arg("--app-port=")?, arg("--remoting-auth-token=")?))
    })
}

pub(crate) fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ABC[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_repeated_history_page_adds_no_game_twice() {
        let page = vec![json!({"gameId": 7, "queueId": super::MAYHEM_QUEUES[0]}), json!({"gameId": 8, "queueId": 420})];
        let mut ids = Vec::new();
        super::add_new(&mut ids, super::mayhem_ids(&page));
        super::add_new(&mut ids, super::mayhem_ids(&page));
        assert_eq!(ids, vec![7]);
        assert_eq!(super::page_game_ids(&page), vec![7, 8]);
    }

    use super::*;

    #[test]
    fn this_round_takes_newest_first_and_says_when_caught_up() {
        let (ids, done) = this_round(vec![3, 1, 2, 3]);
        assert_eq!(ids, vec![3, 2, 1]);
        assert!(done);
        let (ids, done) = this_round((1..=100).collect());
        assert_eq!(ids.len(), SEND_MAX);
        assert_eq!(ids[0], 100);
        assert!(!done);
    }

    #[test]
    fn mayhem_ids_keeps_only_mayhem_queues() {
        let games = vec![
            json!({"gameId": 1, "queueId": 2400}),
            json!({"gameId": 2, "queueId": 450}),
            json!({"gameId": 3, "queueId": 2450}),
        ];
        assert_eq!(mayhem_ids(&games), vec![1, 3]);
    }

    #[test]
    fn old_state_files_load_with_new_fields_off() {
        let old = r#"{"asked":true,"enabled":true,"sent":[1],"key":"","migrated":false}"#;
        let s: State = serde_json::from_str(old).unwrap();
        assert!(!s.backfilled);
        assert_eq!(s.migrate_tries, 0);
    }

    #[test]
    fn base64_matches_known_values() {
        assert_eq!(base64(b"riot:abc"), "cmlvdDphYmM=");
        assert_eq!(base64(b"riot:ab"), "cmlvdDphYg==");
        assert_eq!(base64(b"riot:a"), "cmlvdDph");
    }

    #[test]
    fn reads_the_lockfile() {
        assert_eq!(
            parse_lockfile("LeagueClient:1234:54321:s3cr-et_X:https\n"),
            Some(("54321".into(), "s3cr-et_X".into()))
        );
        assert_eq!(parse_lockfile("garbage"), None);
    }

    #[test]
    fn dates_are_utc_days() {
        assert_eq!(ymd(0), "1970-01-01");
        assert_eq!(ymd(1_795_132_800), "2026-11-20");
        assert_eq!(ymd(951_782_400), "2000-02-29");
    }

    #[test]
    fn regions_map_to_servers() {
        assert_eq!(platform_for("NA"), Some("na1"));
        assert_eq!(platform_for("euw"), Some("euw1"));
        assert_eq!(platform_for("PBE"), None);
    }

    #[test]
    fn sharing_keys_are_random_hex() {
        let (a, b) = (new_key().unwrap(), new_key().unwrap());
        assert_eq!(a.len(), 64);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
        assert_ne!(a, b);
    }

    #[test]
    fn own_line_is_shares_of_my_team() {
        let p = |pid: u64, team: u64, champ: u64, k: u64, d: u64, a: u64, dmg: u64, taken: u64| {
            json!({ "participantId": pid, "teamId": team, "championId": champ,
                "stats": { "kills": k, "deaths": d, "assists": a, "totalDamageDealtToChampions": dmg, "totalDamageTaken": taken } })
        };
        let game = json!({
            "gameId": 77u64, "gameDuration": 1200, "gameCreation": 1_795_132_800_000u64,
            "participantIdentities": [
                { "participantId": 1, "player": { "puuid": "me" } },
                { "participantId": 2, "player": { "puuid": "mate" } },
                { "participantId": 3, "player": { "puuid": "foe" } }
            ],
            "participants": [p(1, 100, 103, 6, 4, 2, 30000, 20000), p(2, 100, 1, 4, 2, 5, 10000, 20000), p(3, 200, 2, 9, 9, 9, 99999, 99999)]
        });
        let t = own_line(&game, "me").unwrap();
        assert_eq!((t.id, t.champ, t.minutes), (77, 103, 20.0));
        assert_eq!((t.dmg_share, t.taken_share), (0.75, 0.5));
        assert_eq!(t.kp, 0.8);
        assert_eq!(t.deaths_per10, 2.0);
        assert!(own_line(&game, "stranger").is_none());
    }

    #[test]
    fn anonymised_games_carry_no_names_or_ids() {
        let game = json!({
            "gameId": 5616465966u64, "platformId": "NA1", "gameVersion": "16.23.712.1234", "gameCreation": 1_795_132_800_000u64,
            "gameDuration": 1100, "queueId": 2400,
            "participantIdentities": [{"participantId": 1, "player": {"gameName": "Someone", "tagLine": "NA1", "puuid": "abc-123", "summonerName": "Someone", "accountId": 42}}],
            "participants": [
                {"participantId": 2, "teamId": 200, "championId": 99, "spell1Id": 4, "spell2Id": 32,
                 "stats": {"win": false, "kills": 3, "item0": 3089, "item1": 0, "playerAugment1": 1205, "perk0": 8214}},
                {"participantId": 1, "teamId": 100, "championId": 157, "spell1Id": 4, "spell2Id": 14,
                 "stats": {"win": true, "kills": 12, "item0": 6672, "playerAugment1": 1012, "playerAugment2": 1044}}
            ],
            "teams": [{"teamId": 100, "win": "Win", "towerKills": 4}, {"teamId": 200, "win": "Fail"}]
        });
        let clean = anonymise(&game, None, None).unwrap();
        let text = clean.to_string();
        for secret in ["Someone", "abc-123", "puuid", "summoner", "accountId", "gameName", "participantId"] {
            assert!(!text.contains(secret), "{secret} leaked: {text}");
        }
        assert_eq!(clean["patch"], "16.23");
        assert_eq!(clean["played"], "2026-11-20");
        assert_eq!(clean["platform"], "na1");
        assert_eq!(clean["players"][0]["champ"], 157);
        assert_eq!(clean["players"][0]["augs"], json!([1012, 1044]));
        assert_eq!(clean["players"][1]["items"], json!([3089]));
        assert_eq!(clean["teams"][0]["win"], true);
        assert!(clean.get("me").is_none());
        // Agreed to share the seat: only an index into the fixed order, still no names or ids.
        let seated = anonymise(&game, Some("abc-123"), None).unwrap();
        assert_eq!(seated["me"], 0);
        let text = seated.to_string();
        for secret in ["Someone", "abc-123", "puuid", "summoner", "accountId", "gameName", "participantId"] {
            assert!(!text.contains(secret), "{secret} leaked: {text}");
        }
        assert!(anonymise(&game, Some("stranger"), None).unwrap().get("me").is_none());
        // The sharer's augment cards go with the seat, never without it.
        let reads = GameOffers {
            start: 1_795_132_860,
            champ: 157,
            reads: vec![(9, 3, vec![1012, 1205, 1044]), (14, 3, vec![1012, 1300, 1044])],
        };
        let with = anonymise(&game, Some("abc-123"), Some(&reads)).unwrap();
        assert_eq!(with["offers"], json!([[9, 3, [1012, 1205, 1044]], [14, 3, [1012, 1300, 1044]]]));
        assert!(anonymise(&game, None, Some(&reads)).unwrap().get("offers").is_none());
        assert!(anonymise(&game, Some("stranger"), Some(&reads)).unwrap().get("offers").is_none());
    }

    #[test]
    fn card_reads_go_with_the_game_that_started_nearest() {
        let a = GameOffers { start: 1_000_000, champ: 29, reads: vec![(5, 3, vec![1, 2, 3])] };
        let b = GameOffers { start: 1_002_000, champ: 29, reads: vec![(5, 3, vec![4, 5, 6])] };
        let all = vec![a.clone(), b.clone()];
        assert_eq!(offers_for(&all, 999_880, 29, &[]), Some(&a)); // created 2 min before the app saw it
        assert_eq!(offers_for(&all, 1_001_900, 29, &[]), Some(&b));
        assert_eq!(offers_for(&all, 1_500_000, 29, &[]), None);
    }

    #[test]
    fn card_reads_go_only_with_a_game_on_the_same_champion() {
        // Two games 10 minutes apart: a shared game on another champion was created nearer this game's reads.
        let long = GameOffers { start: 1_000_000, champ: 29, reads: vec![(5, 3, vec![1115, 2, 3])] };
        let all = vec![long.clone()];
        assert_eq!(offers_for(&all, 1_000_600, 107, &[2141, 3085]), None); // another champion's game
        assert_eq!(offers_for(&all, 999_900, 29, &[1115]), Some(&long));
        assert_eq!(offers_for(&all, 999_900, 0, &[9]), None); // champion unknown: only with a final augment read

        // Same champion twice: the game whose final augments were read wins over the nearer one.
        let near = GameOffers { start: 1_000_700, champ: 29, reads: vec![(5, 3, vec![7, 8, 9])] };
        let all = vec![long.clone(), near.clone()];
        assert_eq!(offers_for(&all, 1_000_650, 29, &[1115]), Some(&long));
        assert_eq!(offers_for(&all, 1_000_650, 29, &[4242]), Some(&near));
        // Reads kept before the champion was recorded go only with a game whose final augments they hold.
        let old = GameOffers { start: 1_000_000, champ: 0, reads: vec![(5, 3, vec![1115, 2, 3])] };
        let all = vec![old.clone()];
        assert_eq!(offers_for(&all, 1_000_100, 29, &[1115]), Some(&old));
        assert_eq!(offers_for(&all, 1_000_100, 107, &[2141]), None);
        let kept: Vec<GameOffers> = serde_json::from_str(r#"[{"start":5,"reads":[[1,2,[3,4]]]}]"#).unwrap();
        assert_eq!(kept[0].champ, 0);
    }

    #[test]
    fn finds_my_pick_and_my_champion_in_the_session() {
        let game = json!({
            "participantIdentities": [{"participantId": 1, "player": {"puuid": "x"}}, {"participantId": 2, "player": {"puuid": "me"}}],
            "participants": [
                {"participantId": 1, "championId": 99, "stats": {"playerAugment1": 5}},
                {"participantId": 2, "championId": 157, "stats": {"playerAugment1": 1012, "playerAugment2": 0, "playerAugment3": 1044}}
            ]
        });
        assert_eq!(my_pick(&game, "me"), Some((157, vec![1012, 1044])));
        assert_eq!(my_pick(&game, "nobody"), None);
        let session = json!({"gameData": {"teamOne": [{"puuid": "x", "championId": 99}], "teamTwo": [{"puuid": "me", "championId": 157}]}});
        assert_eq!(session_champion(&session, "me"), Some(157));
        assert_eq!(session_champion(&session, "nobody"), None);
    }
}
