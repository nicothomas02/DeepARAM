// The companion window: a normal window that opens by itself when a Mayhem champion select starts. Once the game
// is on, it goes full screen on a monitor League isn't on (Nico 2026-11-21: never over the game), and Esc or F11
// takes it out of full screen. With one monitor it stays an ordinary window behind the game.
//
//   champion select   best picks for your team from your bench and your own champion (public data: each
//                     champion's strength plus how it pairs with your allies, /data/team-fit.json). It only
//                     suggests; it never picks, and it shows no player names.
//   in game           everyone: the quick build, the augment panel (your champion's augments in ranking order,
//                     re-ranked by synergy with the ones you mark as taken, plus a search; during a pick, the
//                     offered augments read off the screen by augscan.rs) and the next item for your build. Build
//                     suggestions are allowed; augment win rates are not, so the panel shows a ranking only.
//                     No chance to win or surrender call during a game in the public build (Riot's rules); the
//                     owner build (record-offers) shows both, as the owner's old app did.
//   after the game    everyone: the predicted chance over the game, its turning points and from when a surrender
//                     would have paid off (overlay.rs samples the game, review.rs works it out).
//
// Light on purpose: one request to the League client every POLL seconds while it's open, one to the game every
// LIVE_EVERY seconds, none while League is closed (a lockfile and process-list check every IDLE seconds).
// It reads only the League client's and the game's own local APIs on 127.0.0.1; nothing is injected or read from
// game memory. The window's web view exists only while it's open.
use std::{
    collections::{HashMap, HashSet},
    fs,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde_json::{json, Value};
use tauri::{webview::PageLoadEvent, AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

use crate::{
    augscan,
    ingame::{self, local_agent, my_row, row_alias, MAYHEM_MODE},
    procs,
    review::{self, Sample},
    Store,
};

pub(crate) const LABEL: &str = "companion";
const POLL: Duration = Duration::from_secs(3);
const IDLE: Duration = Duration::from_secs(15);
const LIVE_EVERY: Duration = Duration::from_secs(5);
const LIVE: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";
const PLAYERS: &str = "https://127.0.0.1:2999/liveclientdata/playerlist";
/// How often the game is looked at while it runs: the scoreboard check in live_game keeps changes within a second.
const POLL_IN_GAME: Duration = Duration::from_secs(1);
/// How many polls of the end-of-game screen (POLL apart, about 30 s) ask for its stats before giving up.
const EOG_TRIES: u8 = 10;
#[cfg(windows)]
const LOCKFILES: &[&str] = &[r"C:\Riot Games\League of Legends\lockfile", r"D:\Riot Games\League of Legends\lockfile"];
#[cfg(not(windows))]
const LOCKFILES: &[&str] = &[];

/// What the League client last said about a Mayhem game: nothing while it's closed, doesn't answer or is elsewhere.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum ClientSays {
    #[default]
    Nothing,
    On,
    Ended,
}

fn client_says(phase: &str, mayhem: bool) -> ClientSays {
    match phase {
        "InProgress" if mayhem => ClientSays::On,
        "WaitForStats" | "PreEndOfGame" | "EndOfGame" => ClientSays::Ended,
        _ => ClientSays::Nothing,
    }
}

#[derive(Default)]
pub struct State {
    /// The last script sent to the window, sent again when its page (re)loads.
    script: Option<String>,
    /// Closed by the player during this phase: stays closed until the next champion select.
    dismissed: bool,
    phase: String,
    client_says: ClientSays,
    /// The client's id of the last Mayhem game it reported: a new one starts the view afresh, the same one again (a
    /// client restarted mid-game) doesn't.
    game_id: Option<i64>,
    last_live: Option<Instant>,
    /// The player's Riot ID and their scoreboard row (items, level, death, score) when the game's data was last read:
    /// a cheap look at the scoreboard between full reads shows a change within a second (Nico 2026-11-28).
    live_me: String,
    live_sig: String,
    /// Moved to the second monitor for this game.
    placed: bool,
    /// The game's result from the client's end-of-game screen ("Win" or "Lose").
    result: Option<String>,
    /// Champions this player can play (owned or in the free rotation), read once per champion select: only those can
    /// be taken from the bench or come from a reroll.
    playable: Option<Vec<i64>>,
    /// Each player's champion held steady for the game, and your skill points (Steady).
    steady: Steady,
    /// The game's data has been read this game: the loading-screen view (loading_game) stops.
    live_seen: bool,
    /// The last loading-screen teams sent, so the view is only redrawn when they change.
    loading_sent: String,
    /// End-of-game stats not read yet: the client can answer the first ask on its end-of-game screen with nothing
    /// (Qiyana 2026-12-07, game 5693644491: no eog.json), so it's asked again on later polls of that screen.
    eog_tries: u8,
}

/// Each player's champion, steady for the whole game (unusual kits audit 2026-12-05): Live Client Data reports a
/// possessing Viego as the champion he took, so a raw read would switch your build (and reset the augment tracker)
/// or count an enemy Viego as a second copy of his victim. The name seen on the most game-clock ticks wins, so a short
/// possession never outvotes the rest of the game. Skill points stay at their highest seen and don't move while you're
/// possessing (Viego's borrowed abilities, Sylas's stolen R). A clock that runs back past 30 s is a new game.
/// Same rule as the native overlay (apps/native/core/live_game.js).
/// Players are told apart by Riot ID, but two enemies can come through with the same one: the app then pooled their
/// names and, at a tie, showed the alphabetically first for both, all game (5697503502: Janna twice and no Varus;
/// 5698175491: Sion in place of Tristana). A key two players share keeps each player's raw champion instead.
#[derive(Default)]
pub struct Steady {
    t: f64,
    names: HashMap<String, HashMap<String, u32>>,
    shared: HashSet<String>,
    skills: Option<Vec<u64>>,
}

impl Steady {
    /// Counts this tick's champion names once per game-clock value.
    pub fn tick(&mut self, t: f64, players: &[Value]) {
        if t == self.t {
            return;
        }
        if t + 30.0 < self.t {
            *self = Steady::default();
        }
        self.t = t;
        let mut seen = HashSet::new();
        for p in players {
            let key = player_key(p);
            if !key.is_empty() && !seen.insert(key.clone()) {
                self.names.remove(&key);
                self.shared.insert(key);
            }
        }
        for p in players {
            let key = player_key(p);
            let name = row_alias(p);
            if let Some(name) = name.filter(|_| !key.is_empty() && !self.shared.contains(&key)) {
                *self.names.entry(key).or_default().entry(name.to_owned()).or_default() += 1;
            }
        }
    }
    /// The player's champion: the name seen most this game (a tie goes to the alphabetically first), else the raw one.
    pub fn champ(&self, p: &Value) -> String {
        let raw = row_alias(p).unwrap_or_default().to_owned();
        let key = player_key(p);
        if self.shared.contains(&key) {
            return raw;
        }
        self.names
            .get(&key)
            .and_then(|m| m.iter().max_by(|a, b| a.1.cmp(b.1).then_with(|| b.0.cmp(a.0))).map(|(n, _)| n.clone()))
            .unwrap_or(raw)
    }
    /// Skill points that never go down in a game, held while possessing.
    pub fn skills(&mut self, now: Vec<u64>, possessed: bool) -> Vec<u64> {
        let out = match &self.skills {
            Some(last) if possessed => last.clone(),
            Some(last) => now.iter().enumerate().map(|(i, v)| (*v).max(last.get(i).copied().unwrap_or(0))).collect(),
            None => now,
        };
        self.skills = Some(out.clone());
        out
    }
}

/// The owner's regular teammates' habits (owner PC only): partner-habits.json in the app's data folder, written from the
/// owner's own game archive by apps/desktop/tools/partner_habits.py and never published. Read again when it changes.
static HABITS: Mutex<Option<(std::time::SystemTime, Value)>> = Mutex::new(None);

fn partner_habits(app: &AppHandle) -> Option<Value> {
    let path = app.path().app_data_dir().ok()?.join("partner-habits.json");
    let at = fs::metadata(&path).and_then(|m| m.modified()).ok()?;
    let mut cache = HABITS.lock().unwrap();
    if cache.as_ref().is_none_or(|(t, _)| *t != at) {
        let v = fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok())?;
        *cache = Some((at, v));
    }
    cache.as_ref().map(|(_, v)| v.clone())
}

/// A regular teammate's chance of bringing anti-heal that isn't reactive this game (engine rule duoCover): their own
/// games on this champion, else the champion's base rate plus their usual lean. None for anyone else.
pub(crate) fn anti_heal_soon(habits: &Value, riot_id: &str, champ: &str) -> Option<f64> {
    let p = habits.get("partners")?.get(riot_id.to_lowercase())?;
    if let Some(x) = p.get("champions").and_then(|c| c.get(champ)).and_then(Value::as_f64) {
        return Some(x);
    }
    let base = habits.get("base")?.get(champ)?.as_f64()?;
    Some((base + p.get("offset").and_then(Value::as_f64).unwrap_or(0.0)).clamp(0.01, 0.95))
}

fn player_key(p: &Value) -> String {
    p.get("riotId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .or_else(|| p.get("summonerName").and_then(Value::as_str))
        .unwrap_or_default()
        .to_owned()
}

/// "Win" or "Lose" from the client's end-of-game stats (/lol-end-of-game/v1/eog-stats-block).
pub fn eog_result(block: &Value) -> Option<&'static str> {
    let mine =
        block.get("teams")?.as_array()?.iter().find(|t| t.get("isPlayerTeam").and_then(Value::as_bool) == Some(true));
    let won = mine
        .and_then(|t| t.get("isWinningTeam")?.as_bool())
        .or_else(|| Some(block.get("localPlayer")?.get("stats")?.get("WIN")?.as_f64()? > 0.0))?;
    Some(if won { "Win" } else { "Lose" })
}

/// Your augments in pick order from the client's end-of-game stats (PLAYER_AUGMENT_1-6, the same as the match data,
/// there the moment the game ends). Fills any pick the live reading missed. Empty when not found.
pub fn eog_augments(block: &Value) -> Vec<i64> {
    let local = block.get("localPlayer");
    let id = local.and_then(|l| l.get("summonerId"));
    let mut cands: Vec<&Value> = local.into_iter().collect();
    for t in block.get("teams").and_then(Value::as_array).into_iter().flatten() {
        for p in t.get("players").and_then(Value::as_array).into_iter().flatten() {
            if p.get("isLocalPlayer").and_then(Value::as_bool) == Some(true)
                || (id.is_some() && p.get("summonerId") == id)
            {
                cands.push(p);
            }
        }
    }
    for c in cands {
        let Some(st) = c.get("stats").and_then(Value::as_object) else { continue };
        if !st.keys().any(|k| k.to_ascii_uppercase().starts_with("PLAYER_AUGMENT_")) {
            continue;
        }
        return (1..=6)
            .filter_map(|i| st.get(&format!("PLAYER_AUGMENT_{i}")).or_else(|| st.get(&format!("playerAugment{i}"))))
            .filter_map(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)).or_else(|| v.as_str()?.parse().ok()))
            .filter(|&v| v > 0)
            .collect();
    }
    Vec::new()
}

pub type Shared = Mutex<State>;

pub fn enabled(app: &AppHandle) -> bool {
    !app.state::<Store>().saved.lock().unwrap().companion_off
}

/// "LeagueClient:<pid>:<port>:<password>:<protocol>" -> (port, password).
pub fn parse_lockfile(text: &str) -> Option<(u16, String)> {
    let parts: Vec<&str> = text.trim().split(':').collect();
    if parts.len() < 5 {
        return None;
    }
    let n = parts.len();
    Some((parts[2].parse().ok()?, parts[3..n - 1].join(":")))
}

/// The League client's game phase ("Lobby", "ChampSelect"...): Ok(None) when the client isn't running, Err when it
/// runs but doesn't answer.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn client_phase() -> Result<Option<String>, ()> {
    let Some((port, pw)) = find_client() else { return Ok(None) };
    Client::new(port, &pw)
        .get("/lol-gameflow/v1/gameflow-phase")
        .and_then(|v| v.as_str().map(str::to_owned))
        .map(Some)
        .ok_or(())
}

fn find_client() -> Option<(u16, String)> {
    // Debug builds: a test client named by DEEPARAM_LCU ("port:password").
    #[cfg(debug_assertions)]
    if let Some((port, pw)) = std::env::var("DEEPARAM_LCU").ok().as_deref().and_then(|v| v.split_once(':')) {
        return Some((port.parse().ok()?, pw.to_owned()));
    }
    for p in LOCKFILES {
        if let Some(found) = fs::read_to_string(p).ok().as_deref().and_then(parse_lockfile) {
            return Some(found);
        }
    }
    // Asking PowerShell costs about a second of processor time, so only when the client is actually running.
    if !procs::running("LeagueClientUx.exe") {
        return None;
    }
    from_process()
}

/// League installed somewhere else: the running client's command line names the port and password.
#[cfg(windows)]
fn from_process() -> Option<(u16, String)> {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | ForEach-Object { $_.CommandLine }",
        ])
        .creation_flags(NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let arg =
        |name: &str| text.split_whitespace().find_map(|a| a.trim_matches('"').strip_prefix(name).map(str::to_owned));
    Some((arg("--app-port=")?.parse().ok()?, arg("--remoting-auth-token=")?))
}

#[cfg(not(windows))]
fn from_process() -> Option<(u16, String)> {
    None
}

#[derive(Clone)]
struct Client {
    agent: ureq::Agent,
    base: String,
    auth: String,
}

impl Client {
    fn new(port: u16, password: &str) -> Self {
        Client { agent: local_agent(), base: format!("https://127.0.0.1:{port}"), auth: basic_auth(password) }
    }

    fn get(&self, path: &str) -> Option<Value> {
        self.agent
            .get(format!("{}{}", self.base, path))
            .header("Authorization", &self.auth)
            .call()
            .ok()?
            .body_mut()
            .read_json()
            .ok()
    }
}

fn basic_auth(password: &str) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let raw = format!("riot:{password}").into_bytes();
    let mut out = String::new();
    for c in raw.chunks(3) {
        let b = [c[0], *c.get(1).unwrap_or(&0), *c.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | (b[2] as u32);
        for i in 0..4 {
            out.push(if i <= c.len() { T[((n >> (18 - 6 * i)) & 63) as usize] as char } else { '=' });
        }
    }
    format!("Basic {out}")
}

/// The owner's post-game "what mattered" card (Nico approved 2026-11-28): the client's match-history game, which the
/// role-score norms are built from (data/estimates/role_scores.py), handed to the companion with your participant id.
/// The game can take a little while to appear after the end-of-game screen, so it's asked for a few times.
fn what_mattered(app: &AppHandle, c: Client, game_id: i64) {
    let app = app.clone();
    thread::spawn(move || {
        let puuid =
            c.get("/lol-summoner/v1/current-summoner").and_then(|v| v.get("puuid")?.as_str().map(str::to_owned));
        let Some(puuid) = puuid else { return };
        for _ in 0..12 {
            if let Some(game) = c.get(&format!("/lol-match-history/v1/games/{game_id}")) {
                if let Some(pid) = participant_of(&game, &puuid) {
                    let js = format!("window.whatMattered && window.whatMattered({game}, {pid})");
                    crate::phone::push(&js);
                    if let Some(win) = app.get_webview_window(LABEL) {
                        let _ = win.eval(js);
                    }
                    return;
                }
            }
            thread::sleep(Duration::from_secs(10));
        }
    });
}

/// Your participant id in a match-history game, by your account's puuid.
fn participant_of(game: &Value, puuid: &str) -> Option<i64> {
    game.get("participantIdentities")?.as_array()?.iter().find_map(|p| {
        (p.get("player")?.get("puuid")?.as_str()? == puuid).then(|| p.get("participantId")?.as_i64()).flatten()
    })
}

fn send(app: &AppHandle, script: String) {
    app.state::<Shared>().lock().unwrap().script = Some(script.clone());
    crate::phone::full(&script);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(&script);
        return;
    }
    let loaded = app.clone();
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("companion.html".into()))
        .title("DeepARAM")
        .inner_size(420.0, 680.0)
        .min_inner_size(320.0, 420.0)
        .focused(false)
        // The page's owner switch (window.DEEPARAM_OWNER): his augment ranking instead of the public offer view.
        .initialization_script(if crate::owner_pc(app.clone()) { "window.DEEPARAM_OWNER = true;" } else { "" });
    // Drawn on the processor unless the player turns the graphics card on: a few lines of text don't need it, and
    // the game keeps the whole card. WebView2 only takes other options in a profile of its own, so this window gets
    // its own folder (its saved choices, like Feeling lucky, live there).
    #[cfg(windows)]
    let builder = match app.path().app_local_data_dir() {
        Ok(dir) if !app.state::<Store>().saved.lock().unwrap().companion_gpu => builder
            .data_directory(dir.join("companion-cpu"))
            .additional_browser_args(
                "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-gpu --disable-gpu-compositing",
            ),
        _ => builder,
    };
    let built = builder
        .on_page_load(move |win, payload| {
            if payload.event() == PageLoadEvent::Finished {
                if let Some(script) = loaded.state::<Shared>().lock().unwrap().script.clone() {
                    let _ = win.eval(&script);
                }
            }
        })
        .build();
    if let Ok(win) = built {
        // One DeepARAM window at a time: the companion takes over from the main window, which stays in the tray.
        // Closed rather than hidden where a tray keeps DeepARAM running: a hidden page still holds its own WebView2
        // renderer (NicoPC 12-10: 425 MB private for the app's 6 WebView2 processes at idle). Opening DeepARAM
        // again builds it anew.
        if let Some(main) = app.get_webview_window("main") {
            if crate::can_free_main() {
                let _ = main.destroy();
            } else {
                let _ = main.hide();
            }
        }
        // Straight to the second monitor, from champion select on, so it's never in front of League.
        if second_screen_on(app) {
            to_second_screen(app);
        }
        let app = app.clone();
        win.on_window_event(move |e| {
            if let tauri::WindowEvent::CloseRequested { .. } = e {
                app.state::<Shared>().lock().unwrap().dismissed = true;
            }
        });
    }
}

/// The player changed which key Flash goes on: spell pairs redraw with Flash there.
pub fn flash_key(app: &AppHandle, key: &str) {
    let js = format!("window.setFlashKey && window.setFlashKey({})", json!(key));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// HEARTSTEEL stickers on the cards on offer ({augment id: band member}): the ranking adds each sticker's value.
pub fn show_stickers(app: &AppHandle, stickers: &[(i64, &str)]) {
    let map: serde_json::Map<String, Value> = stickers.iter().map(|(id, m)| (id.to_string(), json!(m))).collect();
    let js = format!("window.showStickers && window.showStickers({})", Value::Object(map));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// The augments on offer changed (read off the screen by the in-game watcher): shown right away.
pub fn show_offer(app: &AppHandle, offer: &[i64]) {
    let js = format!("window.showOffer && window.showOffer({})", json!(offer));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// K/DA's extra screen (engine #849): whether the screen up is the extra one, and how many extra picks are taken, so
/// the picks left count the regular rounds only.
pub fn extra_picks(app: &AppHandle, screen: bool, taken: u32) {
    let js = format!("window.setExtraPicks && window.setExtraPicks({})", json!({"screen": screen, "taken": taken}));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// The augment the player picked, learned from the card they clicked: the companion marks it taken by itself.
pub fn auto_taken(app: &AppHandle, id: i64) {
    let js = format!("window.autoTaken && window.autoTaken({id})");
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// A pick marked from the HUD's augment icons (ingame.rs, hud.rs), in place of `replaced` when that was marked wrongly.
pub fn hud_taken(app: &AppHandle, id: i64, replaced: Option<i64>) {
    let js = format!("window.hudTaken && window.hudTaken({id}, {})", replaced.map_or("null".into(), |r| r.to_string()));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// A tooltip read with the pointer on HUD slot `slot` named its augment: after Pandora's Box or Transmute the slot holds
/// a random augment the card screen never showed, and the item plan should go by it.
pub fn held_slot(app: &AppHandle, slot: usize, id: i64) {
    let js = format!("window.heldSlot && window.heldSlot({slot}, {id})");
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// An augment tooltip with its running totals was read (owner build): the page stops asking for a hover on it.
pub fn tip_read(app: &AppHandle, id: i64) {
    let js = format!("window.tipRead && window.tipRead({id})");
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// Which monitor the window goes full screen on: one that doesn't hold the game (or, without a game window to
/// go by, isn't the main monitor, where League runs). None with a single monitor. Monitors are (x, y, w, h).
pub fn other_monitor(monitors: &[(i32, i32, u32, u32)], game: Option<(i32, i32)>, primary: usize) -> Option<usize> {
    if monitors.len() < 2 {
        return None;
    }
    let holds = |m: &(i32, i32, u32, u32), (x, y): (i32, i32)| {
        x >= m.0
            && y >= m.1
            && i64::from(x) < i64::from(m.0) + i64::from(m.2)
            && i64::from(y) < i64::from(m.1) + i64::from(m.3)
    };
    let game_at = game.and_then(|g| monitors.iter().position(|m| holds(m, g))).unwrap_or(primary);
    (0..monitors.len()).find(|i| *i != game_at)
}

fn second_screen_on(app: &AppHandle) -> bool {
    !app.state::<Store>().saved.lock().unwrap().second_screen_off
}

/// Once per game: full screen on a monitor League isn't on.
fn to_second_screen(app: &AppHandle) {
    let Some(win) = app.get_webview_window(LABEL) else { return };
    let Ok(monitors) = win.available_monitors() else { return };
    let rects: Vec<(i32, i32, u32, u32)> =
        monitors.iter().map(|m| (m.position().x, m.position().y, m.size().width, m.size().height)).collect();
    let primary = win
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|p| rects.iter().position(|r| (r.0, r.1) == (p.position().x, p.position().y)))
        .unwrap_or(0);
    let game = augscan::game_window().map(|(x, y, w, h)| (x + w / 2, y + h / 2));
    let Some(i) = other_monitor(&rects, game, primary) else {
        // One screen (Nico's XPS, 2026-11-28: "automatic fullscreen"): full screen there too, but only before the
        // game is up (champion select), never popping over a running game.
        if game.is_none() && !win.is_fullscreen().unwrap_or(false) {
            let _ = win.set_fullscreen(true);
            let _ = win.eval("window.setFull && window.setFull(true)");
        }
        return;
    };
    let _ = win.set_fullscreen(false);
    let _ = win.set_position(PhysicalPosition::new(rects[i].0 + 40, rects[i].1 + 40));
    let _ = win.set_fullscreen(true);
    let _ = win.eval("window.setFull && window.setFull(true)");
}

/// The window's full-screen button, Esc and F11: `on` sets it, None flips it. Answers whether it's full screen now.
#[tauri::command]
pub fn companion_fullscreen(app: AppHandle, on: Option<bool>) -> bool {
    let Some(win) = app.get_webview_window(LABEL) else { return false };
    let now = win.is_fullscreen().unwrap_or(false);
    let want = on.unwrap_or(!now);
    if want != now {
        let _ = win.set_fullscreen(want);
    }
    want
}

pub fn close(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.destroy();
    }
}

/// The game's review, from overlay.rs once a game ends. Opens even if the player closed the window during
/// champion select, since it's a new thing to see.
pub fn show_review(app: &AppHandle, mut review: Value) {
    if !enabled(app) {
        return;
    }
    let known = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.dismissed = false;
        s.result.clone()
    };
    // The game's feed often closes before it reports the result; the client's end-of-game screen has it.
    if review.get("result").is_none_or(Value::is_null) {
        if let Some(r) = known {
            review["result"] = json!(r);
        }
    }
    send(app, format!("window.showReview({review})"));
}

/// One moment of a game for the model, ally minus enemy (players and events as the Live Client Data API gives them).
pub fn sample_from(t: f64, team: &str, players: &[Value], events: &[Value], fit: &HashMap<String, f64>) -> Sample {
    let sign = |p: &Value| if p.get("team").and_then(Value::as_str) == Some(team) { 1.0 } else { -1.0 };
    let num = |v: Option<&Value>| v.and_then(Value::as_f64).unwrap_or(0.0);
    let mut s = Sample { t, kills: 0.0, towers: 0.0, levels: 0.0, comp: 0.0 };
    for p in players {
        let k = sign(p);
        s.kills += k * num(p.get("scores").and_then(|x| x.get("kills")));
        s.levels += k * num(p.get("level"));
        let alias = row_alias(p).unwrap_or_default();
        s.comp += k * (fit.get(alias).copied().unwrap_or(0.5) - 0.5);
    }
    for e in events {
        if let Some(by) = structure_destroyer(e, players) {
            s.towers += if by == team { 1.0 } else { -1.0 };
        }
    }
    s
}

/// The team that destroyed a turret or inhibitor in a /eventdata event, or None for any other event. The
/// structure's name says whose it was ("Turret_T1_..." is ORDER's); when it doesn't, the killer does: a champion's
/// team from /playerlist, or a minion's or turret's own team tag ("Minion_T100...", "Turret_T2_..."). Until
/// 2026-12-10 only the name was read, and the app's live chance replayed against the archive's timelines matched
/// best with structures left out entirely (63 games, thread "Replace hand rules"), so Mayhem's events evidently
/// don't carry names in that form; the owner log now records the raw events to confirm (ingame.rs).
pub fn structure_destroyer<'a>(e: &Value, players: &'a [Value]) -> Option<&'a str> {
    let structure = match e.get("EventName").and_then(Value::as_str) {
        Some("TurretKilled") => e.get("TurretKilled"),
        Some("InhibKilled") => e.get("InhibKilled"),
        _ => return None,
    }
    .and_then(Value::as_str)
    .unwrap_or_default();
    let other = |team: &str| if team == "ORDER" { "CHAOS" } else { "ORDER" };
    let team_of = |name: &str| -> Option<&'static str> {
        let n = name.to_ascii_uppercase();
        if n.contains("T100") || n.contains("_T1_") || n.ends_with("_T1") || n.contains("ORDER") {
            Some("ORDER")
        } else if n.contains("T200") || n.contains("_T2_") || n.ends_with("_T2") || n.contains("CHAOS") {
            Some("CHAOS")
        } else {
            None
        }
    };
    // a team string from /playerlist, borrowed from it so the answer lives as long as the players
    let pick = |t: &str| players.iter().filter_map(|p| p.get("team").and_then(Value::as_str)).find(|x| *x == t);
    if let Some(owner) = review::structure_owner(structure).or_else(|| team_of(structure)) {
        return pick(other(owner));
    }
    let killer = e.get("KillerName").and_then(Value::as_str).unwrap_or_default();
    if killer.is_empty() {
        return None;
    }
    let field = |p: &Value, k: &str| p.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
    let champ = players.iter().find(|p| {
        ["riotIdGameName", "summonerName", "championName", "riotId"].iter().any(|k| {
            let v = field(p, k);
            !v.is_empty() && (v == killer || v.split('#').next() == Some(killer))
        })
    });
    match champ {
        Some(p) => p.get("team").and_then(Value::as_str),
        None => team_of(killer).and_then(pick),
    }
}

/// Champion ids from /lol-champions/v1/owned-champions-minimal that the player can take: owned or free to play.
fn playable_ids(v: &Value) -> Vec<i64> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter(|c| {
                    c.get("ownership").and_then(|o| o.get("owned")).and_then(Value::as_bool) == Some(true)
                        || c.get("freeToPlay").and_then(Value::as_bool) == Some(true)
                })
                .filter_map(|c| c.get("id")?.as_i64())
                .filter(|id| *id > 0)
                .collect()
        })
        .unwrap_or_default()
}

fn champ_select(app: &AppHandle, client: &Client) {
    let Some(session) = client.get("/lol-champ-select/v1/session") else { return };
    let me = session.get("localPlayerCellId").and_then(Value::as_i64);
    let ids = |v: Option<&Value>| -> Vec<i64> {
        v.and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.get("championId")?.as_i64()).filter(|id| *id > 0).collect())
            .unwrap_or_default()
    };
    let team = session.get("myTeam").and_then(Value::as_array).cloned().unwrap_or_default();
    let mine = team
        .iter()
        .find(|p| p.get("cellId").and_then(Value::as_i64) == me)
        .and_then(|p| p.get("championId")?.as_i64())
        .filter(|id| *id > 0);
    crate::sharing::note_champion(mine.unwrap_or(0) as u64);
    let allies: Vec<i64> = team
        .iter()
        .filter(|p| p.get("cellId").and_then(Value::as_i64) != me)
        .filter_map(|p| p.get("championId")?.as_i64())
        .filter(|id| *id > 0)
        .collect();
    let bench = ids(session.get("benchChampions"));
    let rerolls = client
        .get("/lol-summoner/v1/current-summoner/rerollPoints")
        .and_then(|r| r.get("numberOfRolls")?.as_i64())
        .unwrap_or(0);
    let state = app.state::<Shared>();
    let cached = state.lock().unwrap().playable.clone();
    let playable = match cached {
        Some(p) => p,
        None => {
            let p =
                client.get("/lol-champions/v1/owned-champions-minimal").map(|v| playable_ids(&v)).unwrap_or_default();
            if !p.is_empty() {
                state.lock().unwrap().playable = Some(p.clone());
            }
            p
        }
    };
    let script = format!(
        "window.showPick({})",
        json!({ "allies": allies, "mine": mine, "bench": bench, "rerolls": rerolls, "playable": playable })
    );
    let unchanged = state.lock().unwrap().script.as_deref() == Some(script.as_str());
    if !unchanged {
        send(app, script);
    }
}

/// During a game, for everyone: the player's champion, level, items and whether they're dead, plus the enemy
/// champions and their items (all on the scoreboard), for the augment panel and the next item (build suggestions, which Riot allows). For the owner only, also the live chance to win.
fn live_game(app: &AppHandle, agent: &ureq::Agent) {
    // All of the game's data is a big answer for the game to put together, so it's asked for every LIVE_EVERY
    // seconds only (before, it was fetched every POLL and most answers were thrown away).
    // Between full reads, the scoreboard alone (a small answer): a bought item, a level, a death or a kill reads the
    // whole game again right away instead of waiting out LIVE_EVERY (Nico 2026-11-28: "reflecting in-game changes
    // quicker").
    let (recent, me_was, sig_was) = {
        let s = app.state::<Shared>();
        let s = s.lock().unwrap();
        (s.last_live.is_some_and(|at| at.elapsed() < LIVE_EVERY), s.live_me.clone(), s.live_sig.clone())
    };
    if recent {
        let rows = agent.get(PLAYERS).call().ok().and_then(|mut r| r.body_mut().read_json::<Value>().ok());
        let now = rows.as_ref().and_then(Value::as_array).and_then(|ps| my_row(&me_was, ps)).map(row_sig);
        if me_was.is_empty() || now.is_none_or(|n| n == sig_was) {
            return;
        }
    }
    app.state::<Shared>().lock().unwrap().last_live = Some(Instant::now());
    let Some(data) = agent.get(LIVE).call().ok().and_then(|mut r| r.body_mut().read_json::<Value>().ok()) else {
        return;
    };
    let t = data.get("gameData").and_then(|g| g.get("gameTime")?.as_f64()).unwrap_or(0.0);
    let me = data.get("activePlayer").and_then(|p| p.get("riotId")?.as_str().map(str::to_owned)).unwrap_or_default();
    let players = data.get("allPlayers").and_then(Value::as_array).cloned().unwrap_or_default();
    let Some(row) = my_row(&me, &players) else {
        return;
    };
    {
        let s = app.state::<Shared>();
        let mut s = s.lock().unwrap();
        s.live_me = me.clone();
        s.live_sig = row_sig(row);
    }
    let team = row.get("team").and_then(Value::as_str).unwrap_or_default().to_owned();
    let steady = {
        let s = app.state::<Shared>();
        let mut s = s.lock().unwrap();
        s.steady.tick(t, &players);
        // a snapshot of the names (cheap: ten players), so the rest of the read needs no lock
        Steady { t: s.steady.t, names: s.steady.names.clone(), shared: s.steady.shared.clone(), skills: None }
    };
    let raw_champ = row_alias(row).unwrap_or_default();
    let champ = steady.champ(row);
    // In inventory slot order: Weapon of Destiny, King Me and Ornn's Masterwork upgrade the first Legendary in slots 1-6.
    let items_of = |p: &Value| -> Vec<i64> {
        let mut rows: Vec<(i64, i64)> = p
            .get("items")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|i| {
                        Some((i.get("slot").and_then(Value::as_i64).unwrap_or(99), i.get("itemID")?.as_i64()?))
                    })
                    .collect()
            })
            .unwrap_or_default();
        rows.sort_by_key(|r| r.0);
        rows.into_iter().map(|r| r.1).collect()
    };
    let items = items_of(row);
    // The enemy champions and the items they've bought, as the scoreboard shows them (no names), for the item tip.
    let mut enemies: Vec<Value> = players
        .iter()
        .filter(|p| p.get("team").and_then(Value::as_str).is_some_and(|x| x != team))
        .map(|p| json!({ "champ": steady.champ(p), "items": items_of(p), "level": p.get("level").and_then(Value::as_u64).unwrap_or(0) }))
        .collect();
    // Owner build only, as the Tab scoreboard reads are: the augments read off each enemy's scoreboard row (augment
    // ids, tabaugs.rs), for the engine's enemy-augment rules (Serpent's Fang vs Big Brain, anti-heal vs Still Here).
    // The slot of every augment read on Tab, both teams: a later round's rarity shows there once a faster player has
    // picked in it (engine knownTiers; the companion works out roundTiers).
    let mut tab_slots: Vec<[i64; 2]> = Vec::new();
    // Each round's rarity as Tab's icon colours show it, "" where unknown (tabtiers.rs).
    let mut tab_tiers: [&str; 4] = [""; 4];
    if app.path().app_data_dir().is_ok_and(|d| crate::owner_dir(&d)) {
        let (tab, tiers) = {
            let state = app.state::<ingame::Shared>();
            let s = state.lock().unwrap();
            (s.tab.clone(), s.tab_rounds)
        };
        tab_tiers = tiers;
        if let Some(side) = crate::tabaugs::enemy_side(&team) {
            crate::tabaugs::attach(&mut enemies, &tab.rows(side));
        }
        tab_slots = tab.slots();
    }
    // Teammates' champions, items and levels: Ornn's Masterwork upgrades (the slot-1 cue), and an ally's anti-heal
    // counting toward yours (the engine ignores items where it doesn't use them). A regular teammate also carries their
    // chance of bringing anti-heal from the owner's own games with them (duoCover; only where the owner's file exists).
    let habits = partner_habits(app);
    let allies: Vec<Value> = players
        .iter()
        .filter(|p| {
            p.get("team").and_then(Value::as_str).is_some_and(|x| x == team)
                && !std::ptr::eq(*p as *const Value, row as *const Value)
        })
        .map(|p| {
            let champ = steady.champ(p);
            let mut a = json!({ "champ": champ, "items": items_of(p), "level": p.get("level").and_then(Value::as_u64).unwrap_or(0) });
            if let Some(x) = habits.as_ref().and_then(|h| anti_heal_soon(h, &player_key(p), &champ)) {
                a["antiHealSoon"] = json!(x);
            }
            a
        })
        .collect();
    let skills: Vec<u64> = ["Q", "W", "E", "R"]
        .iter()
        .map(|k| {
            data.get("activePlayer")
                .and_then(|p| p.get("abilities")?.get(*k)?.get("abilityLevel")?.as_u64())
                .unwrap_or(0)
        })
        .collect();
    let skills = app.state::<Shared>().lock().unwrap().steady.skills(skills, raw_champ != champ);
    // lethality and flat magic pen too: the engine's augmentPen counts what augments add (Tooth Fairy)
    let stats: Vec<f64> = ["critChance", "attackSpeed", "abilityHaste", "physicalLethality", "magicPenetrationFlat"]
        .iter()
        .map(|k| data.get("activePlayer").and_then(|p| p.get("championStats")?.get(*k)?.as_f64()).unwrap_or(0.0))
        .collect();
    let kda: Vec<u64> = ["kills", "deaths", "assists"]
        .iter()
        .map(|k| row.get("scores").and_then(|s| s.get(*k)).and_then(Value::as_u64).unwrap_or(0))
        .collect();
    let game = json!({
        "t": t,
        "champ": champ,
        "level": row.get("level").and_then(Value::as_u64).unwrap_or(0),
        // Kills, deaths and assists, for the phone companion's Live Activity (apps/ios Companion.swift).
        "kda": kda,
        "dead": row.get("isDead").and_then(Value::as_bool).unwrap_or(false),
        "items": items,
        "enemies": enemies,
        "tabSlots": tab_slots,
        "tabTiers": tab_tiers,
        "allies": allies,
        "gold": data.get("activePlayer").and_then(|p| p.get("currentGold")?.as_f64()).unwrap_or(0.0),
        // Elixirs running now (item ids, from the gold and stat jumps: ingame.rs), so the shop advice skips them.
        "elixirs": app.state::<ingame::Shared>().lock().unwrap().elixirs_on(),
        // For the stat-cap guard: crit chance, attack speed and ability haste as the game reports them.
        "stats": stats,
        // Points in Q, W, E and R, for the skill-up note.
        "skills": skills,
        // The augments on offer right now, read off the screen (empty when no pick is on).
        "offer": app.state::<ingame::Shared>().lock().unwrap().offer.clone(),
        // This game's headliner once the app has seen it (headliner.rs), for the augment ranking and the items.
        "headliner": app.state::<ingame::Shared>().lock().unwrap().headliner.name,
        // Owner build only (Riot's rules keep these out of the public app): chance to win and the surrender call.
        "live": app
            .path()
            .app_data_dir()
            .ok()
            .filter(|d| crate::owner_dir(d))
            .and_then(|_| app.state::<ingame::Shared>().lock().unwrap().live_call())
            .map_or(Value::Null, |(win, ff)| json!({"win": win, "surrender": ff})),
        // Owner build only (Nico 2026-12-11, a fun tip): the skin you play and every other player's skin name, so the
        // page can suggest a form-changing skin's form (Elementalist Lux, DJ Sona, Gun Goddess Miss Fortune) that
        // matches the lobby's themes. Names only, never art.
        "skins": app
            .path()
            .app_data_dir()
            .ok()
            .filter(|d| crate::owner_dir(d))
            .map_or(Value::Null, |_| skins_of(&players, row)),
    });
    app.state::<Shared>().lock().unwrap().live_seen = true;
    send(app, format!("window.showGame({game})"));
    let place = {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        !std::mem::replace(&mut s.placed, true)
    };
    if place && second_screen_on(app) {
        to_second_screen(app);
    }
}

/// Your skin's name and the other nine players' (Live Client Data /playerlist skinName; empty for a default skin).
fn skins_of(players: &[Value], row: &Value) -> Value {
    let name =
        |p: &Value| p.get("skinName").and_then(Value::as_str).filter(|n| *n != "default").unwrap_or("").to_string();
    let others: Vec<String> = players
        .iter()
        .filter(|p| !std::ptr::eq(*p as *const Value, row as *const Value))
        .map(name)
        .filter(|n| !n.is_empty())
        .collect();
    json!({ "mine": name(row), "others": others })
}

/// The loading screen (Nico 2026-12-06: "See if build can already adjust based on enemy loading screen"): the game's
/// own data (Live Client Data) only answers once the game has loaded, but the client knows both teams from the start
/// (/lol-gameflow/v1/session gameData.teamOne/teamTwo, championId per player). Until the first in-game read, the view
/// shows your build already planned against the enemy team, so it can be read during the loading screen.
fn loading_game(app: &AppHandle, c: &Client) {
    let Some(session) = c.get("/lol-gameflow/v1/session") else { return };
    let Some(puuid) =
        c.get("/lol-summoner/v1/current-summoner").and_then(|v| v.get("puuid")?.as_str().map(str::to_owned))
    else {
        return;
    };
    let Some(teams) = loading_teams(&session, &puuid) else { return };
    crate::sharing::note_champion(teams["mine"].as_u64().unwrap_or(0));
    let js = format!("window.showLoading && window.showLoading({teams})");
    {
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        if s.loading_sent == js {
            return;
        }
        s.loading_sent = js.clone();
    }
    send(app, js);
}

/// Your champion, your teammates' and the enemies' (champion ids), from the client's game session.
fn loading_teams(session: &Value, puuid: &str) -> Option<Value> {
    let side = |k: &str| -> Vec<Value> {
        session.get("gameData").and_then(|g| g.get(k)).and_then(Value::as_array).cloned().unwrap_or_default()
    };
    let (one, two) = (side("teamOne"), side("teamTwo"));
    let has_me = |t: &[Value]| t.iter().any(|p| p.get("puuid").and_then(Value::as_str) == Some(puuid));
    let (mine, theirs) = if has_me(&one) {
        (one, two)
    } else if has_me(&two) {
        (two, one)
    } else {
        return None;
    };
    let id = |p: &Value| p.get("championId").and_then(Value::as_i64).filter(|i| *i > 0);
    let me = mine.iter().find(|p| p.get("puuid").and_then(Value::as_str) == Some(puuid)).and_then(id)?;
    let allies: Vec<i64> =
        mine.iter().filter(|p| p.get("puuid").and_then(Value::as_str) != Some(puuid)).filter_map(id).collect();
    let enemies: Vec<i64> = theirs.iter().filter_map(id).collect();
    if enemies.is_empty() {
        return None;
    }
    Some(json!({ "mine": me, "allies": allies, "enemies": enemies }))
}

/// What on a scoreboard row changes the in-game view: items (by slot), level, death, kills/deaths/assists.
pub fn row_sig(p: &Value) -> String {
    let mut items: Vec<(i64, i64)> = p
        .get("items")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|i| Some((i.get("slot").and_then(Value::as_i64).unwrap_or(99), i.get("itemID")?.as_i64()?)))
                .collect()
        })
        .unwrap_or_default();
    items.sort_unstable();
    let sc = |k: &str| p.get("scores").and_then(|s| s.get(k)).and_then(Value::as_u64).unwrap_or(0);
    format!(
        "{items:?}|{}|{}|{}/{}/{}",
        p.get("level").and_then(Value::as_u64).unwrap_or(0),
        p.get("isDead").and_then(Value::as_bool).unwrap_or(false),
        sc("kills"),
        sc("deaths"),
        sc("assists")
    )
}

/// The end-of-game stats are still being read (a few polls of the end-of-game screen): an update waits for them.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn eog_busy(app: &AppHandle) -> bool {
    app.state::<Shared>().lock().unwrap().eog_tries > 0
}

/// The companion is up on screen (after a game it shows the result, what mattered and the review).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn showing(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
}

/// What the in-game view does on one pass.
#[derive(Debug, PartialEq)]
enum Pass {
    Update,
    Over,
    Nothing,
}

/// A game is on while either the game itself or the League client says so. The game's word counts alone: the client
/// can close, crash or stop answering while the game runs on. Only its end-of-game screen overrules the game, which
/// answers for a moment longer. `up`: the window still shows the in-game view.
fn pass(in_game: bool, client: ClientSays, dismissed: bool, up: bool) -> Pass {
    match (client == ClientSays::On || (in_game && client != ClientSays::Ended), dismissed) {
        (true, false) => Pass::Update,
        (true, true) => Pass::Nothing,
        (false, _) if up => Pass::Over,
        (false, _) => Pass::Nothing,
    }
}

/// The game ended but no review is coming yet (it needs the overlay, and games of 5 minutes or more): don't leave the
/// in-game panel up as if the game were still on. The page takes the result only on this view, so one read just before
/// is told again.
fn show_over(app: &AppHandle) {
    if app.get_webview_window(LABEL).is_none() {
        return;
    }
    send(app, "window.showOver()".into());
    let result = app.state::<Shared>().lock().unwrap().result.clone();
    if let Some(r) = result {
        show_result(app, &r);
    }
}

fn show_result(app: &AppHandle, r: &str) {
    let js = format!("window.setResult && window.setResult({})", json!(r));
    crate::phone::push(&js);
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.eval(js);
    }
}

/// Keeps the in-game view up to date, on a thread of its own that never waits on the League client. It used to run
/// inside the client's loop, so when the client closed at 5:03 of Nico's Sona game (2026-12-30) the build advice
/// stopped for the other 19 minutes, restarting the app included, while the game's own data went on answering.
fn watch_game(app: AppHandle) {
    thread::spawn(move || {
        let agent = local_agent();
        loop {
            let in_game = ingame::in_game(&app);
            let what = {
                let state = app.state::<Shared>();
                let s = state.lock().unwrap();
                let up = s.script.as_deref().is_some_and(|x| x.starts_with("window.showGame"));
                pass(in_game, s.client_says, s.dismissed, up)
            };
            match what {
                Pass::Update if enabled(&app) => live_game(&app, &agent),
                Pass::Over => show_over(&app),
                _ => {}
            }
            thread::sleep(if what == Pass::Update { POLL_IN_GAME } else { POLL });
        }
    });
}

/// The League client answers again, or stopped answering: noted once each way, in the owner's log during a game.
fn client_up(app: &AppHandle, was: &mut bool, up: bool) {
    if *was != up {
        *was = up;
        ingame::note_client(app, up);
    }
    if !up {
        app.state::<Shared>().lock().unwrap().client_says = ClientSays::Nothing;
    }
}

/// Watches the League client's game phase and opens or fills the window.
pub fn watch(app: AppHandle) {
    watch_game(app.clone());
    thread::spawn(move || {
        let mut client: Option<Client> = None;
        let mut answered = false;
        loop {
            if !enabled(&app) {
                thread::sleep(IDLE);
                continue;
            }
            if client.is_none() {
                client = find_client().map(|(port, pw)| Client::new(port, &pw));
            }
            let Some(c) = client.as_ref() else {
                client_up(&app, &mut answered, false);
                thread::sleep(IDLE);
                continue;
            };
            let Some(phase) = c.get("/lol-gameflow/v1/gameflow-phase").and_then(|v| v.as_str().map(str::to_owned))
            else {
                client = None; // the client closed or restarted with a new port
                client_up(&app, &mut answered, false);
                thread::sleep(IDLE);
                continue;
            };
            let session = c.get("/lol-gameflow/v1/session").and_then(|mut s| s.get_mut("gameData").map(Value::take));
            let mode = session.as_ref().and_then(|g| g.get("queue")?.get("gameMode")?.as_str().map(str::to_owned));
            let mayhem = mode.as_deref() == Some(MAYHEM_MODE);
            client_up(&app, &mut answered, true);
            let says = client_says(&phase, mayhem);
            let id = session.as_ref().and_then(|g| g.get("gameId")?.as_i64()).filter(|i| *i > 0);
            let new_game = {
                let state = app.state::<Shared>();
                let mut s = state.lock().unwrap();
                let new_game = id.filter(|_| says == ClientSays::On && s.game_id != id);
                if new_game.is_some() {
                    s.game_id = new_game;
                    s.live_seen = false;
                    s.loading_sent.clear();
                    s.last_live = None;
                    s.placed = false;
                    s.result = None;
                }
                new_game
            };
            if let Some(id) = new_game {
                // Owner recording: the game's id from its start, so it's filed even when no end-of-game
                // screen comes (games 5687966815 and 5687975343 on 2026-11-28 never got one).
                crate::phone::game_started(&app, id);
            }
            {
                let state = app.state::<Shared>();
                let mut s = state.lock().unwrap();
                s.client_says = says;
                // the end-of-game stats are asked for again (a few times) while the end-of-game screen is up
                let eog_retry = phase == "EndOfGame" && s.phase == phase && s.eog_tries > 0;
                if s.phase != phase || eog_retry {
                    s.phase = phase.clone();
                    // Before the end-of-game stats below, which the page only takes once the in-game view is gone.
                    let up = s.script.as_deref().is_some_and(|x| x.starts_with("window.showGame"));
                    if says == ClientSays::Ended && up {
                        drop(s);
                        show_over(&app);
                        s = state.lock().unwrap();
                    }
                    if phase == "ChampSelect" {
                        crate::phone::file_last_game(&app);
                        s.dismissed = false;
                        s.playable = None;
                    }
                    if phase != "EndOfGame" {
                        s.eog_tries = 0;
                    } else if !eog_retry && mayhem {
                        s.eog_tries = EOG_TRIES;
                    }
                    if phase == "EndOfGame" && s.eog_tries > 0 {
                        s.eog_tries -= 1;
                        drop(s);
                        let block = c.get("/lol-end-of-game/v1/eog-stats-block");
                        if block.is_some() {
                            app.state::<Shared>().lock().unwrap().eog_tries = 0;
                        }
                        if let Some(b) = block.as_ref() {
                            crate::phone::game_ended(&app, b);
                        }
                        let result = block.as_ref().and_then(eog_result);
                        // Picks the live reading missed: the end-of-game list has them all (marking is idempotent).
                        // Owner only: the client's match-history game for the post-game "what mattered" card.
                        let owner = crate::owner_pc(app.clone());
                        if let (true, Some(id)) = (owner, block.as_ref().and_then(|b| b.get("gameId")?.as_i64())) {
                            what_mattered(&app, c.clone(), id);
                        }
                        let picks = block.as_ref().map(eog_augments).unwrap_or_default();
                        crate::ingame::record_final(&app, &picks);
                        if !picks.is_empty() {
                            let js = format!("window.eogPicks && window.eogPicks({})", json!(picks));
                            crate::phone::push(&js);
                            if let Some(win) = app.get_webview_window(LABEL) {
                                let _ = win.eval(js);
                            }
                        }
                        s = state.lock().unwrap();
                        if let Some(r) = result {
                            s.result = Some(r.to_owned());
                            drop(s);
                            show_result(&app, r);
                            s = state.lock().unwrap();
                        }
                    }
                }
            }
            let (dismissed, live_seen) = {
                let state = app.state::<Shared>();
                let s = state.lock().unwrap();
                (s.dismissed, s.live_seen)
            };
            let loading = says == ClientSays::On && !live_seen && !ingame::in_game(&app);
            match phase.as_str() {
                "ChampSelect" if mayhem && !dismissed => champ_select(&app, c),
                "InProgress" if loading && !dismissed => loading_game(&app, c),
                _ => {}
            }
            thread::sleep(if loading { POLL_IN_GAME } else { POLL });
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_game_view_goes_on_without_the_league_client() {
        use super::{client_says, pass, ClientSays::*, Pass};
        // the client closed mid-game (Sona 2026-12-30): the game itself still answers
        assert_eq!(pass(true, Nothing, false, true), Pass::Update);
        // the same after a restart of the app: nothing on screen yet
        assert_eq!(pass(true, Nothing, false, false), Pass::Update);
        // the client knows of the game before the game answers (loading screen)
        assert_eq!(pass(false, On, false, false), Pass::Update);
        // the player closed the window: it stays closed
        assert_eq!(pass(true, On, true, true), Pass::Nothing);
        // the client's end-of-game screen is up while the game still answers for a moment
        assert_eq!(pass(true, Ended, false, true), Pass::Over);
        assert_eq!(pass(true, Ended, false, false), Pass::Nothing);
        // both are done: the in-game view goes away, once
        assert_eq!(pass(false, Nothing, false, true), Pass::Over);
        assert_eq!(pass(false, Nothing, false, false), Pass::Nothing);
        assert_eq!(client_says("InProgress", true), On);
        assert_eq!(client_says("InProgress", false), Nothing);
        assert_eq!(client_says("EndOfGame", true), Ended);
        assert_eq!(client_says("Reconnect", true), Nothing);
    }

    #[test]
    fn loading_screen_teams_from_the_client_session() {
        let p = |id: i64, puuid: &str| json!({ "championId": id, "puuid": puuid });
        let session = json!({ "gameData": {
            "teamOne": [p(43, "a"), p(147, "b")],
            "teamTwo": [p(126, "me"), p(3, "c"), p(0, "d")],
        }});
        let t = super::loading_teams(&session, "me").unwrap();
        assert_eq!(t, json!({ "mine": 126, "allies": [3], "enemies": [43, 147] }));
        assert!(super::loading_teams(&session, "nobody").is_none());
        assert!(super::loading_teams(&json!({}), "me").is_none());
    }

    #[test]
    fn a_regular_teammate_carries_their_anti_heal_habit() {
        let h = json!({ "base": { "Lillia": 0.2, "Jinx": 0.1 },
            "partners": { "friend#na1": { "offset": 0.15, "champions": { "Lillia": 0.76 } } } });
        assert_eq!(super::anti_heal_soon(&h, "Friend#NA1", "Lillia"), Some(0.76));
        assert!((super::anti_heal_soon(&h, "Friend#NA1", "Jinx").unwrap() - 0.25).abs() < 1e-9);
        assert_eq!(super::anti_heal_soon(&h, "Stranger#NA1", "Lillia"), None);
        assert_eq!(super::anti_heal_soon(&h, "Friend#NA1", "Teemo"), None);
    }

    #[test]
    fn viego_stays_viego_while_possessing() {
        let tick = |me: &str, foe: &str| {
            vec![
                json!({"riotId": "Me#1", "rawChampionName": format!("game_character_displayname_{me}")}),
                json!({"riotId": "Foe#1", "rawChampionName": format!("game_character_displayname_{foe}")}),
            ]
        };
        let mut st = Steady::default();
        for t in 1..=60 {
            st.tick(t as f64, &tick("Viego", "Sylas"));
        }
        assert_eq!(st.skills(vec![3, 1, 1, 1], false), vec![3, 1, 1, 1]);
        for t in 61..=70 {
            st.tick(t as f64, &tick("Malphite", "Sylas"));
        }
        let now = tick("Malphite", "Sylas");
        assert_eq!(st.champ(&now[0]), "Viego");
        assert_eq!(st.champ(&now[1]), "Sylas");
        // possessing: the borrowed abilities' levels don't count; back as Viego, levels never drop (Sylas's stolen R)
        assert_eq!(st.skills(vec![0, 0, 0, 0], true), vec![3, 1, 1, 1]);
        assert_eq!(st.skills(vec![3, 2, 1, 0], false), vec![3, 2, 1, 1]);
        // a new game (clock back to the start) forgets it all
        st.tick(2.0, &tick("Ornn", "Jinx"));
        assert_eq!(st.champ(&tick("Ornn", "Jinx")[0]), "Ornn");
        assert_eq!(st.skills(vec![1, 0, 0, 0], false), vec![1, 0, 0, 0]);
    }

    #[test]
    fn two_players_with_one_riot_id_keep_their_own_champions() {
        let same = vec![
            json!({"riotId": "Special#1", "rawChampionName": "game_character_displayname_Janna"}),
            json!({"riotId": "Special#1", "rawChampionName": "game_character_displayname_Varus"}),
        ];
        let mut st = Steady::default();
        for t in 1..=10 {
            st.tick(t as f64, &same);
        }
        assert_eq!(st.champ(&same[0]), "Janna");
        assert_eq!(st.champ(&same[1]), "Varus");
    }

    #[test]
    fn scoreboard_change_is_seen_but_gold_and_time_are_not() {
        let row = |item: i64, level: u64, dead: bool, kills: u64| {
            json!({"level": level, "isDead": dead, "scores": {"kills": kills, "deaths": 1, "assists": 2},
                "items": [{"slot": 1, "itemID": 3020}, {"slot": 0, "itemID": item}], "respawnTimer": 3.2})
        };
        let base = row_sig(&row(3031, 9, false, 4));
        assert_eq!(base, row_sig(&row(3031, 9, false, 4)));
        assert_ne!(base, row_sig(&row(3072, 9, false, 4)));
        assert_ne!(base, row_sig(&row(3031, 10, false, 4)));
        assert_ne!(base, row_sig(&row(3031, 9, true, 4)));
        assert_ne!(base, row_sig(&row(3031, 9, false, 5)));
        let mut later = row(3031, 9, false, 4);
        later["respawnTimer"] = json!(0.0);
        assert_eq!(base, row_sig(&later));
    }

    use super::*;

    #[test]
    fn reads_the_lockfile() {
        assert_eq!(parse_lockfile("LeagueClient:1234:50123:abc-DEF_1:https"), Some((50123, "abc-DEF_1".into())));
        assert_eq!(parse_lockfile("garbage"), None);
    }

    #[test]
    fn basic_auth_matches_base64() {
        // base64("riot:pass") = "cmlvdDpwYXNz"
        assert_eq!(basic_auth("pass"), "Basic cmlvdDpwYXNz");
        // base64("riot:ab") = "cmlvdDphYg=="
        assert_eq!(basic_auth("ab"), "Basic cmlvdDphYg==");
    }

    #[test]
    fn sample_counts_for_my_team() {
        let players = vec![
            json!({"team": "ORDER", "level": 10, "scores": {"kills": 5}, "rawChampionName": "game_character_displayname_Lux"}),
            json!({"team": "CHAOS", "level": 8, "scores": {"kills": 2}, "rawChampionName": "game_character_displayname_Jinx"}),
        ];
        let events = vec![json!({"EventName": "TurretKilled", "TurretKilled": "Turret_T2_L_03_A"})];
        let fit = HashMap::from([("Lux".to_owned(), 0.53)]);
        let s = sample_from(600.0, "ORDER", &players, &events, &fit);
        assert_eq!((s.kills, s.levels, s.towers), (3.0, 2.0, 1.0));
        assert!((s.comp - 0.03).abs() < 1e-9);
    }

    #[test]
    fn skins_list_yours_and_the_other_named_skins() {
        let players = vec![
            json!({"championName": "Lux", "skinName": "Elementalist Lux"}),
            json!({"championName": "Lee Sin", "skinName": "Storm Dragon Lee Sin"}),
            json!({"championName": "Brand", "skinName": "default"}),
            json!({"championName": "Jinx"}),
        ];
        assert_eq!(
            skins_of(&players, &players[0]),
            json!({"mine": "Elementalist Lux", "others": ["Storm Dragon Lee Sin"]})
        );
    }

    #[test]
    fn structures_count_from_the_name_or_the_killer() {
        let players = vec![
            json!({"team": "ORDER", "riotIdGameName": "Me", "riotId": "Me#NA1", "championName": "Lux"}),
            json!({"team": "CHAOS", "riotIdGameName": "Them", "riotId": "Them#EUW", "championName": "Jinx"}),
        ];
        let ev =
            |name: &str, killer: &str| json!({"EventName": "TurretKilled", "TurretKilled": name, "KillerName": killer});
        // by the structure's name
        assert_eq!(structure_destroyer(&ev("Turret_T2_L_03_A", "Them"), &players), Some("ORDER"));
        assert_eq!(
            structure_destroyer(&json!({"EventName": "InhibKilled", "InhibKilled": "Barracks_T1_C1"}), &players),
            Some("CHAOS")
        );
        // a name without a team tag: by the killer, a champion or a minion
        assert_eq!(structure_destroyer(&ev("Turret_A_01", "Them"), &players), Some("CHAOS"));
        assert_eq!(structure_destroyer(&ev("Turret_A_01", "Me#NA1"), &players), Some("ORDER"));
        assert_eq!(structure_destroyer(&ev("Turret_A_01", "Minion_T200L0S12N0034"), &players), Some("CHAOS"));
        assert_eq!(structure_destroyer(&ev("Turret_A_01", "SRU_Unknown"), &players), None);
        assert_eq!(structure_destroyer(&json!({"EventName": "ChampionKill", "KillerName": "Me"}), &players), None);
        let s = sample_from(
            600.0,
            "ORDER",
            &players,
            &[ev("Turret_A_01", "Them"), ev("Turret_B_02", "Me")],
            &HashMap::new(),
        );
        assert_eq!(s.towers, 0.0);
        let s = sample_from(
            600.0,
            "CHAOS",
            &players,
            &[ev("Turret_A_01", "Them"), ev("Turret_T1_C_05_A", "Me")],
            &HashMap::new(),
        );
        assert_eq!(s.towers, 2.0);
    }

    #[test]
    fn reads_the_result_from_the_end_of_game_screen() {
        let won = json!({"teams": [{"isPlayerTeam": false, "isWinningTeam": false}, {"isPlayerTeam": true, "isWinningTeam": true}]});
        assert_eq!(eog_result(&won), Some("Win"));
        let lost = json!({"teams": [{"isPlayerTeam": true, "isWinningTeam": false}]});
        assert_eq!(eog_result(&lost), Some("Lose"));
        assert_eq!(eog_result(&json!({"teams": [], "localPlayer": {"stats": {"WIN": 1}}})), Some("Win"));
        assert_eq!(eog_result(&json!({})), None);
        let block = json!({"localPlayer": {"summonerId": 7, "stats": {"PLAYER_AUGMENT_1": 2140, "PLAYER_AUGMENT_2": 3129, "PLAYER_AUGMENT_3": 0}}});
        assert_eq!(eog_augments(&block), vec![2140, 3129]);
        let in_team = json!({"localPlayer": {"summonerId": 7, "stats": {}}, "teams": [{"players": [{"summonerId": 7, "stats": {"PLAYER_AUGMENT_1": "1048"}}]}]});
        assert_eq!(eog_augments(&in_team), vec![1048]);
        assert!(eog_augments(&json!({})).is_empty());
        let game = json!({"participantIdentities": [{"participantId": 3, "player": {"puuid": "a"}}, {"participantId": 7, "player": {"puuid": "me"}}]});
        assert_eq!(participant_of(&game, "me"), Some(7));
        assert_eq!(participant_of(&game, "x"), None);
    }

    #[test]
    fn full_screen_goes_to_a_monitor_without_the_game() {
        let two = [(0, 0, 1920, 1080), (1920, 0, 2560, 1440)];
        assert_eq!(other_monitor(&two, Some((960, 540)), 0), Some(1));
        // The game on the second monitor: the window takes the main one.
        assert_eq!(other_monitor(&two, Some((3000, 700)), 0), Some(0));
        // No game window found yet: League runs on the main monitor.
        assert_eq!(other_monitor(&two, None, 1), Some(0));
        // One monitor: no full screen over the game.
        assert_eq!(other_monitor(&two[..1], Some((960, 540)), 0), None);
        // A monitor to the left (negative coordinates).
        assert_eq!(other_monitor(&[(-1920, 0, 1920, 1080), (0, 0, 1920, 1080)], Some((960, 540)), 1), Some(0));
    }

    #[test]
    fn playable_is_owned_or_free() {
        let v = json!([
            {"id": 1, "ownership": {"owned": true}, "freeToPlay": false},
            {"id": 2, "ownership": {"owned": false}, "freeToPlay": true},
            {"id": 3, "ownership": {"owned": false}, "freeToPlay": false},
            {"id": -1, "ownership": {"owned": true}}
        ]);
        assert_eq!(playable_ids(&v), vec![1, 2]);
    }

    #[test]
    fn companion_page_has_the_entry_points() {
        let page = include_str!("../../ui/companion.html");
        for f in [
            "window.showPick",
            "window.showGame",
            "window.showOffer",
            "window.showOver",
            "window.showReview",
            "Predicted",
        ] {
            assert!(page.contains(f), "{f}");
        }
    }
}
