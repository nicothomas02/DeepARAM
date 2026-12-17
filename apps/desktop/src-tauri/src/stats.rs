// My Stats in the app (Nico 2026-12-09: "combine DeepARAM Stats into the main app ... profile section"). The old
// "DeepARAM Stats" window was the retired Python app, and the My Stats helper (importer/mayhem_import.py --serve) that
// fed the dashboard stopped with it. The app now does the helper's part itself, for every player:
//
// - It keeps the player's own Mayhem games in a local archive (mayhem-archive.json in the app's data folder, the
//   importer's format: the client's match-history games plus "killMap" and "curves" from each game's timeline). On
//   the first run it takes in the archives the old helper and the old app kept on this computer, so no history is lost.
// - It adds new games when the League client is open and not in a game: on start, a minute and a half after each game,
//   every half hour, and when My Stats asks (its Import button).
// - It answers My Stats on 127.0.0.1:8787, the address the dashboard (dashboard/app.js, on the site's /account page)
//   already looks for: the archive, and the import's progress. Only deeparam.com's own pages may read it, as before.
//
// The games never leave this computer from here. The owner's build also answers My Stats' public page, connect and
// "save games to my account" cards as the helper did (they prove the account with the client's sign-in token, which the
// public build never sends: Riot's developer policies, Nico 2026-11-27).

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

use crate::sharing::Lcu;

/// The address My Stats looks for (dashboard/app.js HELPER), the same as the old helper's.
pub const PORT: u16 = 8787;
/// The pages allowed to read the archive (importer/mayhem_import.py SITE_ORIGINS).
const SITE_ORIGINS: [&str; 2] = ["https://deeparam.com", "https://www.deeparam.com"];
/// How often to look for new games while the client is open, besides right after each game.
const EVERY: Duration = Duration::from_secs(30 * 60);
/// Right after a game the import runs as soon as the client is idle (end-of-game screen, lobby or queue), and again
/// every AFTER_GAME_STEP until the game shows up in the match history (it is listed a little after it ends), at most
/// AFTER_GAME_TRIES times. Nico 2026-12-11: he re-queues straight away, so the old 90 s wait often ran into the next
/// champ select and the game waited for the one after.
const AFTER_GAME_STEP: Duration = Duration::from_secs(15);
const AFTER_GAME_TRIES: u32 = 12;
/// How far back the first import looks (the client's own list; the old archives cover what's older), then each later one.
const FIRST_DEPTH: usize = 200;
const DEPTH: usize = 60;
/// Timelines looked for per import, newest first; a game whose timeline the client no longer has is marked and skipped.
const TIMELINES_PER_RUN: usize = 100;
/// A timeline still missing after this long won't come: the client keeps them only for recent games.
const TIMELINE_GIVE_UP_MS: u64 = 21 * 24 * 3600 * 1000;
const FILE: &str = "mayhem-archive.json";

/// What My Stats reads while an import runs (same shape as the helper's /api/sync).
#[derive(Default)]
struct SyncState {
    running: bool,
    log: Vec<String>,
    result: Option<Value>,
    error: Option<String>,
    progress: Option<Value>,
}

impl SyncState {
    fn json(&self) -> Value {
        json!({ "running": self.running, "log": self.log, "result": self.result, "error": self.error, "progress": self.progress })
    }
}

pub struct Stats {
    path: PathBuf,
    state: Mutex<SyncState>,
    /// Held while the archive is read or written (not while the client is asked: My Stats can read it meanwhile).
    file: Mutex<()>,
    /// The old archives are taken in: imports wait for that, so they never start a fresh archive over them.
    ready: std::sync::atomic::AtomicBool,
}

impl Stats {
    fn log(&self, msg: &str) {
        let mut s = self.state.lock().unwrap();
        s.log.push(msg.to_string());
        let extra = s.log.len().saturating_sub(50);
        s.log.drain(..extra);
    }
}

/// Starts the archive, the importer and the local address for My Stats.
pub fn start(app: &AppHandle) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let _ = fs::create_dir_all(&dir);
    let path = dir.join(FILE);
    let stats = Arc::new(Stats { path, state: Mutex::default(), file: Mutex::new(()), ready: Default::default() });
    app.manage(stats.clone());
    serve(app.clone(), stats.clone());
    // The old archives can be large (NicoPC: 77 MB, 1,268 games): taken in off the start-up path, holding the archive
    // so My Stats waits for it rather than reading a half-made one.
    let st = stats.clone();
    thread::spawn(move || {
        let _one = st.file.lock().unwrap();
        if !st.path.exists() {
            seed(&st.path, &old_archives());
        }
        st.ready.store(true, std::sync::atomic::Ordering::SeqCst);
    });
    watch(stats);
}

// ---------- the archive ----------

/// The archives the old helper and the old app kept on this computer (importer/mayhem_import.py -o, deeparam.py
/// settings "archive"), merged into the app's own on its first run. Nothing is moved or changed.
fn old_archives() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) {
        out.push(appdata.join("DeepARAM").join("mayhem-archive.json"));
        out.push(appdata.join("Mayhem Stats").join("mayhem-backup.json"));
        out.push(appdata.join("Mayhem Stats").join("mayhem-archive.json"));
    }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from) {
        out.push(home.join("Developer").join("DeepARAM").join("mayhem-archive.json"));
        out.push(home.join("Downloads").join("mayhem-backup.json"));
    }
    out
}

/// The games list of an archive in any of the importer's shapes: a list, or {games | matches | data: [...]}.
fn games_of(v: &Value) -> Option<&Vec<Value>> {
    v.as_array().or_else(|| ["games", "matches", "data"].iter().find_map(|k| v[*k].as_array()))
}

fn read(path: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

/// The archive's owner: its own "puuid", else whoever plays in the most games (importer archive_owner).
fn owner(archive: &Value) -> Option<String> {
    if let Some(p) = archive["puuid"].as_str().filter(|p| !p.is_empty()) {
        return Some(p.to_string());
    }
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    for g in games_of(archive).into_iter().flatten() {
        for p in g["participantIdentities"].as_array().into_iter().flatten() {
            if let Some(id) = p["player"]["puuid"].as_str() {
                *counts.entry(id).or_default() += 1;
            }
        }
    }
    counts.into_iter().max_by_key(|(_, n)| *n).map(|(p, _)| p.to_string())
}

/// Merges `found` into one archive at `path`: one copy of each game, keeping the copy that has its timeline. The
/// archive keeps the shape and account fields of the largest file. Files of another account than that one are left out.
pub(crate) fn seed(path: &Path, found: &[PathBuf]) -> usize {
    let mut files: Vec<Value> = found.iter().filter_map(|p| read(p)).filter(|v| games_of(v).is_some()).collect();
    files.sort_by_key(|v| std::cmp::Reverse(games_of(v).map_or(0, Vec::len)));
    let Some(first) = files.first() else { return 0 };
    let who = owner(first);
    let mut base = if first.is_array() { json!({}) } else { first.clone() };
    let mut games: BTreeMap<u64, Value> = BTreeMap::new();
    for f in &files {
        if who.is_some() && owner(f) != who {
            continue;
        }
        for g in games_of(f).into_iter().flatten() {
            let Some(id) = g["gameId"].as_u64() else { continue };
            let better = games.get(&id).is_none_or(|old| old.get("killMap").is_none() && g.get("killMap").is_some());
            if better {
                games.insert(id, g.clone());
            }
        }
    }
    if let Some(w) = who {
        base["puuid"] = json!(w);
    }
    for k in ["matches", "data"] {
        if let Some(o) = base.as_object_mut() {
            o.remove(k);
        }
    }
    let n = games.len();
    base["games"] = Value::Array(games.into_values().collect());
    if write(path, &mut base).is_err() {
        return 0;
    }
    n
}

/// Saves the archive newest first, through a file beside it, so a failed save never eats it.
fn write(path: &Path, archive: &mut Value) -> std::io::Result<()> {
    if let Some(Value::Array(g)) = archive.get_mut("games") {
        g.sort_by_key(|g| std::cmp::Reverse(g["gameCreation"].as_u64().unwrap_or(0)));
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec(archive)?)?;
    fs::rename(&tmp, path)
}

/// Kills as [seconds, x, y, killerId, victimId] (importer/mayhem_import.py compact_kills): My Stats' kill map and
/// death cards.
pub(crate) fn compact_kills(timeline: &Value) -> Value {
    let mut kills = Vec::new();
    for frame in timeline["frames"].as_array().into_iter().flatten() {
        for ev in frame["events"].as_array().into_iter().flatten() {
            if !ev["type"].as_str().is_some_and(|t| t.eq_ignore_ascii_case("CHAMPION_KILL")) {
                continue;
            }
            let (Some(x), Some(y)) = (ev["position"]["x"].as_i64(), ev["position"]["y"].as_i64()) else { continue };
            let secs = (ev["timestamp"].as_f64().unwrap_or(0.0) / 1000.0).round() as i64;
            kills.push(json!([secs, x, y, ev["killerId"].as_i64().unwrap_or(0), ev["victimId"].as_i64().unwrap_or(0)]));
        }
    }
    Value::Array(kills)
}

/// Each player's [total gold, xp] per frame (importer compact_curves).
pub(crate) fn compact_curves(timeline: &Value) -> Value {
    let mut curves = serde_json::Map::new();
    for frame in timeline["frames"].as_array().into_iter().flatten() {
        for (pid, pf) in frame["participantFrames"].as_object().into_iter().flatten() {
            if !pf.is_object() || pid.is_empty() || !pid.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let entry = curves.entry(pid.clone()).or_insert_with(|| Value::Array(Vec::new()));
            if let Value::Array(a) = entry {
                a.push(json!([pf["totalGold"].as_i64().unwrap_or(0), pf["xp"].as_i64().unwrap_or(0)]));
            }
        }
    }
    Value::Object(curves)
}

/// The champion this player played and whether they won, for My Stats' import animation (importer my_pick).
fn pick(game: &Value, puuid: &str) -> Option<Value> {
    let pid =
        game["participantIdentities"].as_array()?.iter().find(|p| p["player"]["puuid"].as_str() == Some(puuid))?
            ["participantId"]
            .as_u64()?;
    let p = game["participants"].as_array()?.iter().find(|p| p["participantId"].as_u64() == Some(pid))?;
    Some(json!({ "champion": p["championId"], "win": p["stats"]["win"].as_bool().unwrap_or(false) }))
}

/// Games per champion id in this player's own archive (the owner's Practice Tool sessions go most played first,
/// Nico 2026-12-11). Read again only when the archive changed.
#[cfg_attr(not(feature = "owner"), allow(dead_code))]
pub(crate) fn champion_games(app: &AppHandle) -> BTreeMap<u64, usize> {
    static SEEN: Mutex<Option<(std::time::SystemTime, BTreeMap<u64, usize>)>> = Mutex::new(None);
    let Some(st) = app.try_state::<Arc<Stats>>() else { return BTreeMap::new() };
    let _one = st.file.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(at) = fs::metadata(&st.path).and_then(|m| m.modified()) else { return BTreeMap::new() };
    let mut seen = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, counts)) = seen.as_ref().filter(|(t, _)| *t == at) {
        return counts.clone();
    }
    let counts = read(&st.path).map(|a| games_per_champion(&a)).unwrap_or_default();
    *seen = Some((at, counts.clone()));
    counts
}

#[cfg_attr(not(feature = "owner"), allow(dead_code))]
fn games_per_champion(archive: &Value) -> BTreeMap<u64, usize> {
    let mut out = BTreeMap::new();
    let Some(me) = owner(archive) else { return out };
    for g in games_of(archive).into_iter().flatten() {
        if let Some(c) = pick(g, &me).and_then(|p| p["champion"].as_u64()) {
            *out.entry(c).or_default() += 1;
        }
    }
    out
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ---------- import ----------

/// Whether the client is free (not in champion select or a game): imports never run in a game.
fn idle(lcu: &Lcu) -> bool {
    let phase = lcu.get("/lol-gameflow/v1/gameflow-phase").ok().and_then(|v| v.as_str().map(str::to_string));
    matches!(
        phase.as_deref(),
        None | Some("None" | "Lobby" | "Matchmaking" | "ReadyCheck" | "EndOfGame" | "PreEndOfGame" | "WaitingForStats")
    )
}

const GAME_STARTED: &str = "A game started; your games import after it.";
fn game_running() -> bool {
    crate::procs::running("League of Legends.exe")
}

/// Starts an import unless one is running. Returns what My Stats shows.
fn start_sync(stats: &Arc<Stats>) -> Value {
    let mut s = stats.state.lock().unwrap();
    if !s.running {
        *s = SyncState { running: true, ..SyncState::default() };
        let st = stats.clone();
        thread::spawn(move || {
            let out = import(&st);
            let mut s = st.state.lock().unwrap();
            s.running = false;
            match out {
                Ok(r) => s.result = Some(r),
                Err(e) => s.error = Some(e),
            }
        });
    }
    s.json()
}

/// Adds the signed-in player's new Mayhem games (and their timelines) to the archive. Mirrors importer run_import.
fn import(stats: &Stats) -> Result<Value, String> {
    let Some(lcu) = Lcu::find() else {
        return Err("Open the Riot Client and sign in, then press Import again.".into());
    };
    if !idle(&lcu) {
        return Err("Your games import once this game is over.".into());
    }
    let me = lcu
        .get("/lol-summoner/v1/current-summoner")
        .map_err(|_| "Couldn't talk to the League client. Is it fully signed in?")?;
    let puuid = me["puuid"].as_str().unwrap_or_default().to_string();
    if puuid.is_empty() {
        return Err("Couldn't talk to the League client. Is it fully signed in?".into());
    }
    let name = format!("{}#{}", me["gameName"].as_str().unwrap_or("?"), me["tagLine"].as_str().unwrap_or("?"));
    if !stats.ready.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("Getting your games ready. Try again in a minute.".into());
    }
    // Only this import writes the archive (one runs at a time), so it's read once here and written once at the end.
    let mut archive = {
        let _one = stats.file.lock().unwrap();
        read(&stats.path).unwrap_or_else(|| json!({ "games": [] }))
    };
    if archive.is_array() {
        archive = json!({ "games": archive });
    }
    if let Some(o) = owner(&archive).filter(|o| *o != puuid) {
        let _ = o;
        return Err(format!("Your archive belongs to another account than {name}. Sign in to that account to import."));
    }
    let first = archive["importedBy"].as_str() != Some("app");
    stats.log(&format!("Signed in as {name}."));
    let known: BTreeSet<u64> = games_of(&archive).into_iter().flatten().filter_map(|g| g["gameId"].as_u64()).collect();
    let ids = crate::sharing::recent_mayhem(&lcu, if first { FIRST_DEPTH } else { DEPTH })
        .ok_or("Couldn't read your match history from the League client. Try again in a minute.")?;
    let pending: Vec<u64> = ids.into_iter().filter(|id| !known.contains(id)).collect();
    stats.log(&format!("Found {} new games.", pending.len()));
    let mut recent: Vec<Value> = Vec::new();
    let progress = |done: usize, added: usize, recent: &[Value]| {
        stats.state.lock().unwrap().progress =
            Some(json!({ "done": done, "total": pending.len(), "added": added, "recent": recent }));
    };
    progress(0, 0, &recent);
    let mut new_games = Vec::new();
    let mut failed = 0;
    for (n, id) in pending.iter().enumerate() {
        if n % 10 == 9 && game_running() {
            return Err(GAME_STARTED.into());
        }
        match lcu.get(&format!("/lol-match-history/v1/games/{id}")) {
            Ok(g) if g["gameId"].as_u64() == Some(*id) => {
                if let Some(p) = pick(&g, &puuid) {
                    recent.push(p);
                    let extra = recent.len().saturating_sub(12);
                    recent.drain(..extra);
                }
                new_games.push(g);
            }
            _ => failed += 1,
        }
        progress(n + 1, new_games.len(), &recent);
    }
    let added = new_games.len();
    let games = archive["games"].as_array_mut().ok_or("archive")?;
    games.extend(new_games);
    // Timelines, newest first: the kill map and the death cards read them.
    let now = now_ms();
    let mut todo: Vec<&mut Value> = games.iter_mut().filter(|g| g.get("killMap").is_none()).collect();
    todo.sort_by_key(|g| std::cmp::Reverse(g["gameCreation"].as_u64().unwrap_or(0)));
    let mut mapped = 0;
    for (n, g) in todo.into_iter().take(TIMELINES_PER_RUN).enumerate() {
        if n % 10 == 9 && game_running() {
            break;
        }
        let id = g["gameId"].as_u64().unwrap_or(0);
        match lcu.get(&format!("/lol-match-history/v1/game-timelines/{id}")) {
            Ok(t) if t["frames"].is_array() => {
                g["killMap"] = compact_kills(&t);
                g["curves"] = compact_curves(&t);
                mapped += 1;
            }
            _ if now.saturating_sub(g["gameCreation"].as_u64().unwrap_or(now)) > TIMELINE_GIVE_UP_MS => {
                g["killMap"] = Value::Null; // the client no longer has it; My Stats skips this game's kills
                g["curves"] = Value::Null;
                mapped += 1;
            }
            _ => {}
        }
    }
    let total = games.len();
    // Never write the large archive or send games while a game loads: the next import picks them up again.
    if game_running() {
        return Err(GAME_STARTED.into());
    }
    if added > 0 || mapped > 0 || first {
        archive["puuid"] = json!(puuid);
        archive["gameName"] = me["gameName"].clone();
        archive["tagLine"] = me["tagLine"].clone();
        archive["importedBy"] = json!("app");
        archive["updatedAt"] = json!(now / 1000);
        let _one = stats.file.lock().unwrap();
        write(&stats.path, &mut archive).map_err(|e| format!("Couldn't save your games: {e}"))?;
    }
    let mut notes = Vec::new();
    if failed > 0 {
        notes.push(format!("{failed} games couldn't be fetched. Import again to retry them."));
    }
    #[cfg(feature = "owner")]
    {
        if let Some(saved) = owner_site::save_new(stats, &lcu) {
            return Ok(
                json!({ "added": added, "total": total, "failed": failed, "account": name, "notes": notes, "saved": saved }),
            );
        }
    }
    stats.log(&format!("Done: {added} new Mayhem games added, {total} in your archive."));
    Ok(json!({ "added": added, "total": total, "failed": failed, "account": name, "notes": notes }))
}

/// Imports on start, right after each game (retrying until the game is listed) and every half hour while the client is
/// open; never in a game or champ select.
fn watch(stats: Arc<Stats>) {
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(60));
        let mut last: Option<Instant> = None;
        // Set when a game ends: the tries left to find it in the match history.
        let mut after_game: Option<u32> = None;
        let mut in_game = false;
        loop {
            // One process check per pass while League is closed; the client is asked only when it runs.
            if crate::procs::running("League of Legends.exe") {
                in_game = true;
                thread::sleep(Duration::from_secs(60));
                continue;
            }
            if in_game {
                in_game = false;
                after_game = Some(AFTER_GAME_TRIES);
            }
            let due = after_game.is_some() || last.is_none_or(|t| t.elapsed() >= EVERY);
            if due && crate::procs::running("LeagueClientUx.exe") {
                if let Some(lcu) = Lcu::find() {
                    if idle(&lcu) {
                        let added = sync_now(&stats);
                        last = Some(Instant::now());
                        after_game = match after_game {
                            // found it (or a run that found nothing new is not worth repeating outside the game window)
                            Some(left) if added == Some(0) && left > 1 => Some(left - 1),
                            _ => None,
                        };
                    }
                }
            }
            thread::sleep(if after_game.is_some() { AFTER_GAME_STEP } else { Duration::from_secs(60) });
        }
    });
}

/// Runs an import in this thread unless one is running (My Stats' Import button). The games it added, or None.
fn sync_now(stats: &Arc<Stats>) -> Option<u64> {
    {
        let mut s = stats.state.lock().unwrap();
        if s.running {
            return None;
        }
        *s = SyncState { running: true, ..SyncState::default() };
    }
    let out = import(stats);
    let mut s = stats.state.lock().unwrap();
    s.running = false;
    let added = out.as_ref().ok().and_then(|r| r["added"].as_u64());
    match out {
        Ok(r) => s.result = Some(r),
        Err(e) => s.error = Some(e),
    }
    added
}

// ---------- the local address My Stats reads ----------

struct Request {
    method: String,
    path: String,
    query: String,
    headers: BTreeMap<String, String>,
    /// Read by the owner build's cards only.
    #[cfg_attr(not(feature = "owner"), allow(dead_code))]
    body: Vec<u8>,
}

fn parse(stream: &TcpStream) -> Option<Request> {
    let mut r = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    r.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let mut headers = BTreeMap::new();
    let mut size = line.len();
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).ok()? == 0 {
            break;
        }
        size += h.len();
        if size > 16_384 {
            return None;
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    let len = headers.get("content-length").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0).min(64_000);
    let mut body = vec![0; len];
    r.read_exact(&mut body).ok()?;
    let (path, query) =
        target.split_once('?').map_or((target.clone(), String::new()), |(p, q)| (p.to_string(), q.to_string()));
    Some(Request { method, path, query, headers, body })
}

impl Request {
    fn header(&self, k: &str) -> Option<&str> {
        self.headers.get(k).map(String::as_str)
    }
    /// Refuses DNS-rebinding lookalikes: only 127.0.0.1 or localhost by name.
    fn local_host(&self) -> bool {
        let host = self.header("host").unwrap_or("");
        let name = host.rsplit_once(':').map_or(host, |(h, _)| h);
        matches!(name, "127.0.0.1" | "localhost")
    }
    fn site_origin(&self) -> Option<&'static str> {
        let o = self.header("origin")?;
        SITE_ORIGINS.iter().copied().find(|s| *s == o)
    }
}

fn respond(mut stream: &TcpStream, code: u16, origin: Option<&str>, extra: &[(&str, &str)], body: &[u8]) {
    let reason = match code {
        200 => "OK",
        202 => "Accepted",
        204 => "No Content",
        301 => "Moved Permanently",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Error",
    };
    let mut head = format!(
        "HTTP/1.1 {code} {reason}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: {}\r\n",
        body.len()
    );
    if let Some(o) = origin {
        head.push_str(&format!("Access-Control-Allow-Origin: {o}\r\nVary: Origin\r\n"));
    }
    for (k, v) in extra {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
}

fn send_json(stream: &TcpStream, code: u16, origin: Option<&str>, v: &Value) {
    respond(stream, code, origin, &[("Content-Type", "application/json")], v.to_string().as_bytes());
}

/// What one request gets. The rules are the helper's: only 127.0.0.1, only deeparam.com's pages may read the answers
/// (CORS), and a change (POST) needs the X-Mayhem header, which a page elsewhere can only send once allowed.
fn handle(app: &AppHandle, stats: &Arc<Stats>, stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let Some(req) = parse(&stream) else { return };
    let origin = req.site_origin();
    if !req.local_host() {
        return send_json(&stream, 403, None, &json!({ "error": "forbidden" }));
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("OPTIONS", _) => {
            // The browser asks first before the site talks to this computer (Private Network Access).
            if origin.is_none() {
                return send_json(&stream, 403, None, &json!({ "error": "forbidden" }));
            }
            respond(
                &stream,
                204,
                origin,
                &[
                    ("Access-Control-Allow-Methods", "GET, POST"),
                    ("Access-Control-Allow-Headers", "X-Mayhem, Content-Type"),
                    ("Access-Control-Allow-Private-Network", "true"),
                    ("Access-Control-Max-Age", "600"),
                ],
                b"",
            );
        }
        ("GET", "/api/sync") => send_json(&stream, 200, origin, &stats.state.lock().unwrap().json()),
        ("GET", "/data/mayhem-backup.json") => {
            let body = {
                let _one = stats.file.lock().unwrap();
                fs::read(&stats.path).ok()
            };
            match body {
                Some(b) => respond(&stream, 200, origin, &[("Content-Type", "application/json")], &b),
                None => send_json(&stream, 404, origin, &json!({ "error": "no archive yet" })),
            }
        }
        #[cfg(feature = "owner")]
        ("GET", path) if path == "/replay" || path.starts_with("/replay/") => {
            replay_page(app, &stream, origin, path, &req.query)
        }
        ("POST", path) => {
            // A POST from a page elsewhere names it; only the site's pages (or none, a local tool) may.
            if req.header("x-mayhem") != Some("1") || (req.header("origin").is_some() && origin.is_none()) {
                return send_json(&stream, 403, None, &json!({ "error": "forbidden" }));
            }
            match path {
                "/api/sync" => {
                    let _ = req.query.as_str(); // "full=1": the client's own list is all the app reads either way
                    send_json(&stream, 202, origin, &start_sync(stats))
                }
                #[cfg(feature = "owner")]
                "/api/profile" | "/api/history" => {
                    let (code, v) = owner_site::answer(app, stats, path, &req.body);
                    send_json(&stream, code, origin, &v)
                }
                _ => {
                    let _ = app;
                    send_json(&stream, 404, origin, &json!({ "error": "not found" }))
                }
            }
        }
        _ => send_json(&stream, 404, origin, &json!({ "error": "not found" })),
    }
}

/// Pages that may show the replay in a frame: the account page (its Replays tab) and the replay page itself (the
/// companion it plays a game into).
#[cfg(feature = "owner")]
const REPLAY_FRAMES: &str = "frame-ancestors 'self' https://deeparam.com https://www.deeparam.com";

/// The owner's replay (Nico 2026-12-13: "include app replays in profile as tab"): the tray's "Replay my games" page
/// under /replay/, from the app's own files, with its calls answered here (replay::http) the way the phone companion
/// answers them. The account page's owner-only Replays tab asks /replay/ping (CORS: the site's pages only), then
/// shows /replay/ in a frame; only the site's pages may frame it. Owner's PC only (the `record-offers` file); the games
/// and the older games' report (tools/replay, the private replay-history feed) never leave this computer from here.
#[cfg(feature = "owner")]
fn replay_page(app: &AppHandle, stream: &TcpStream, origin: Option<&str>, path: &str, query: &str) {
    let not_found = || send_json(stream, 404, origin, &json!({ "error": "not found" }));
    if !app.path().app_data_dir().is_ok_and(|d| crate::owner_dir(&d)) {
        return not_found();
    }
    // The address without its last slash: the page's relative links need it.
    let Some(file) = path.strip_prefix("/replay/") else {
        return respond(stream, 301, None, &[("Location", "/replay/")], b"");
    };
    if file == "ping" {
        return send_json(stream, 200, origin, &json!({ "ok": true }));
    }
    if let Some((code, mime, body)) = crate::replay::http(app, file, query) {
        return respond(stream, code, None, &[("Content-Type", mime)], &body);
    }
    let file = if file.is_empty() { "replay.html" } else { file };
    // The replay and what it loads (the companion it plays games into): never the main window's page, and nothing
    // outside the app's files.
    if file == "index.html" || file.contains("..") {
        return not_found();
    }
    let Some(asset) = app.asset_resolver().get(file.to_owned()) else { return not_found() };
    let mime = asset.mime_type().to_owned();
    respond(stream, 200, None, &[("Content-Type", &mime), ("Content-Security-Policy", REPLAY_FRAMES)], asset.bytes());
}

fn serve(app: AppHandle, stats: Arc<Stats>) {
    // Taken (an old helper still running): that one answers My Stats instead, from its own archive.
    let Ok(listener) = TcpListener::bind(("127.0.0.1", PORT)) else { return };
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (app, stats) = (app.clone(), stats.clone());
            thread::spawn(move || handle(&app, &stats, stream));
        }
    });
}

// ---------- the owner's cards (public page, connect, games saved to the account) ----------

#[cfg(feature = "owner")]
mod owner_site {
    use super::*;

    const SITE: &str = "https://deeparam.com";
    /// Games per save (importer HISTORY_BATCH; the site takes at most 100 a request).
    const BATCH: usize = 50;
    /// Bumped when HISTORY_STATS grows: every saved game is sent again once with the new fields.
    const FIELDS: u64 = 2;
    const HISTORY_STATS: [&str; 37] = [
        // the year-in-review stats (Nico 2026-12-17): multi-kills, damage by type, gold, time alive, surrenders
        "doubleKills",
        "tripleKills",
        "largestMultiKill",
        "physicalDamageDealtToChampions",
        "magicDamageDealtToChampions",
        "trueDamageDealtToChampions",
        "damageSelfMitigated",
        "timeCCingOthers",
        "goldEarned",
        "longestTimeSpentLiving",
        "largestCriticalStrike",
        "turretKills",
        "damageDealtToTurrets",
        "gameEndedInSurrender",
        "gameEndedInEarlySurrender",
        "win",
        "kills",
        "deaths",
        "assists",
        "totalDamageDealtToChampions",
        "totalDamageTaken",
        "totalHeal",
        "largestKillingSpree",
        "pentaKills",
        "quadraKills",
        "playerAugment1",
        "playerAugment2",
        "playerAugment3",
        "playerAugment4",
        "playerAugment5",
        "playerAugment6",
        "item0",
        "item1",
        "item2",
        "item3",
        "item4",
        "item5",
    ];
    const MATE_STATS: [&str; 4] = ["kills", "deaths", "assists", "totalDamageDealtToChampions"];

    fn settings_path(stats: &Stats) -> PathBuf {
        stats.path.with_file_name("history-settings.json")
    }

    /// Posts to the site with the client's sign-in token and server, which prove whose request it is (importer site_post).
    fn site_post(lcu: &Lcu, path: &str, mut body: Value) -> Result<Value, String> {
        let region = lcu.get("/riotclient/region-locale").unwrap_or(Value::Null);
        let platform = crate::sharing::platform_for(region["region"].as_str().unwrap_or(""))
            .ok_or("This isn't available for your region yet.")?;
        let token = lcu
            .get("/lol-rso-auth/v1/authorization/access-token")
            .ok()
            .and_then(|t| t["token"].as_str().map(String::from))
            .or_else(|| {
                lcu.get("/lol-league-session/v1/league-session-token").ok().and_then(|t| t.as_str().map(String::from))
            })
            .ok_or("Couldn't reach the League client. Open it, sign in, and try again.")?;
        body["token"] = json!(token);
        body["platform"] = json!(platform);
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(60)))
            .build()
            .into();
        let mut res = agent
            .post(format!("{SITE}{path}"))
            .send_json(&body)
            .map_err(|_| "Couldn't reach the site. Check your connection and try again.")?;
        let ok = res.status().is_success();
        let reply: Value = res.body_mut().read_json().unwrap_or(json!({}));
        if ok {
            Ok(reply)
        } else {
            Err(reply["error"].as_str().unwrap_or("Something went wrong. Try again.").to_string())
        }
    }

    /// The game as the owner's account keeps it (importer private_game): the player marked "me", teammates' Riot IDs
    /// and a few stats, the other team's champions only.
    fn private_game(game: &Value, me: &str) -> Option<Value> {
        let ids: BTreeMap<u64, &Value> = game["participantIdentities"]
            .as_array()?
            .iter()
            .filter_map(|p| Some((p["participantId"].as_u64()?, &p["player"])))
            .collect();
        let parts = game["participants"].as_array()?;
        let mine = parts.iter().find(|p| {
            p["participantId"].as_u64().and_then(|i| ids.get(&i)).is_some_and(|pl| pl["puuid"].as_str() == Some(me))
        })?;
        let pick =
            |s: &Value, keys: &[&str]| Value::Object(keys.iter().map(|k| (k.to_string(), s[*k].clone())).collect());
        let rows: Vec<Value> = parts
            .iter()
            .map(|p| {
                let mut row = json!({ "participantId": p["participantId"], "teamId": p["teamId"], "championId": p["championId"] });
                let pl = p["participantId"].as_u64().and_then(|i| ids.get(&i)).copied().unwrap_or(&Value::Null);
                if std::ptr::eq(p, mine) {
                    let mut stats = pick(&p["stats"], &HISTORY_STATS);
                    stats["item6"] = p["stats"]["item6"].clone();
                    row["puuid"] = json!("me");
                    row["championName"] = p["championName"].clone();
                    row["riotIdGameName"] = pl["gameName"].clone();
                    row["riotIdTagline"] = pl["tagLine"].clone();
                    row["stats"] = stats;
                    row["spells"] = json!([p["spell1Id"], p["spell2Id"]]);
                } else if p["teamId"] == mine["teamId"] && pl["gameName"].is_string() {
                    row["riotIdGameName"] = pl["gameName"].clone();
                    row["riotIdTagline"] = pl["tagLine"].clone();
                    row["stats"] = pick(&p["stats"], &MATE_STATS);
                }
                row
            })
            .collect();
        let mut out = json!({ "participants": rows });
        for k in ["gameId", "gameCreation", "gameDuration", "queueId", "gameVersion"] {
            out[k] = game[k].clone();
        }
        if game["killMap"].is_array() {
            out["killMap"] = game["killMap"].clone();
        }
        Some(out)
    }

    /// A game's champion select log from the companion (screens.jsonl): offers/<gameId>/, or offers/ itself for the
    /// game that just ended (it's filed at the next champion select, archive.rs). Only the files that exist.
    fn choice_logs(base: &Path, id: u64) -> Vec<PathBuf> {
        let offers = base.join("offers");
        let mut out = vec![offers.join(id.to_string()).join("screens.jsonl")];
        let last = fs::read_to_string(offers.join("last-game.txt")).ok().and_then(|t| t.trim().parse::<u64>().ok());
        if last == Some(id) {
            out.push(offers.join("screens.jsonl"));
        }
        out.retain(|p| p.is_file());
        out
    }

    /// The champions the player could have played in a game's last champion select: every champion they held (rolls,
    /// rerolls, bench swaps) and every bench champion they saw. None when the log's last champion select doesn't end on
    /// the champion played (another game's log, or a select that wasn't read to the end).
    pub(super) fn choice_of(log: &str, played: u64) -> Option<Vec<u64>> {
        let mut had: BTreeSet<u64> = BTreeSet::new();
        let mut last = None;
        for line in log.lines() {
            let Ok(r) = serde_json::from_str::<Value>(line) else { continue };
            let Some(arg) = r["js"]
                .as_str()
                .and_then(|js| js.strip_prefix("window.showPick("))
                .and_then(|a| a.trim_end().trim_end_matches(';').strip_suffix(')'))
            else {
                continue;
            };
            let Ok(d) = serde_json::from_str::<Value>(arg) else { continue };
            let ids = |k: &str| d[k].as_array().map(|a| a.iter().filter_map(Value::as_u64).collect::<Vec<_>>()).unwrap_or_default();
            let (mine, bench) = (d["mine"].as_u64(), ids("bench"));
            if mine.is_none() && bench.is_empty() && ids("allies").is_empty() {
                // a new champion select (a dodge, or the next game): start over
                had.clear();
                last = None;
                continue;
            }
            if let Some(m) = mine {
                had.insert(m);
                last = Some(m);
            }
            had.extend(bench);
        }
        (last == Some(played)).then(|| had.into_iter().collect())
    }

    /// Saving on or off and the games already sent; the first time, the old helper's (it saved every game to 11-27, so
    /// those aren't sent again).
    fn settings(stats: &Stats) -> Value {
        read(&settings_path(stats))
            .or_else(|| {
                let old = PathBuf::from(std::env::var_os("APPDATA")?).join("Mayhem Stats").join("history.json");
                let v = read(&old)?;
                let saved: Vec<String> = v["saved"]
                    .as_array()?
                    .iter()
                    .map(|x| x.as_str().map_or_else(|| x.to_string(), String::from))
                    .collect();
                Some(json!({ "enabled": v["enabled"].as_bool() == Some(true), "saved": saved }))
            })
            .unwrap_or(json!({ "enabled": false, "saved": [] }))
    }

    /// Sends games not on the account yet, when saving is on. The number the account holds, or None when it's off.
    pub(super) fn save_new(stats: &Stats, lcu: &Lcu) -> Option<Value> {
        let mut st = settings(stats);
        if st["enabled"].as_bool() != Some(true) {
            return None;
        }
        let archive = read(&stats.path)?;
        let me = owner(&archive)?;
        let mut done: BTreeSet<String> =
            st["saved"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
        // games sent once their champion select log was there (the Picked column, Nico 2026-12-15): a game saved
        // before its log was filed, or before this existed, is sent again once with it
        let mut chose: BTreeSet<String> =
            st["choice"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
        let base = stats.path.parent().map(Path::to_path_buf).unwrap_or_default();
        let logged = |g: &Value| !choice_logs(&base, g["gameId"].as_u64().unwrap_or(0)).is_empty();
        // saved with fewer stats than this build sends: all of them once more
        let refresh = st["fields"].as_u64().unwrap_or(1) < FIELDS;
        let ids: Vec<u64> = games_of(&archive)?.iter().filter_map(|g| g["gameId"].as_u64()).collect();
        let casts = game_casts(&base, lcu, &ids);
        // games sent before their casts were known are sent again once with them
        let mut cast_sent: BTreeSet<String> =
            st["casts"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
        let has_casts = |id: &str| casts["rows"][id].is_object();
        let todo: Vec<&Value> = games_of(&archive)?
            .iter()
            .filter(|g| {
                let id = g["gameId"].to_string();
                refresh
                    || !done.contains(&id)
                    || (!chose.contains(&id) && logged(g))
                    || (has_casts(&id) && !cast_sent.contains(&id))
            })
            .collect();
        let mut total = None;
        for batch in todo.chunks(BATCH) {
            let clean: Vec<Value> = batch
                .iter()
                .filter_map(|g| {
                    let mut c = private_game(g, &me)?;
                    let played = c["participants"]
                        .as_array()?
                        .iter()
                        .find(|p| p["puuid"] == "me")
                        .and_then(|p| p["championId"].as_u64())?;
                    let had = choice_logs(&base, g["gameId"].as_u64().unwrap_or(0))
                        .iter()
                        .find_map(|p| choice_of(&fs::read_to_string(p).ok()?, played));
                    if let Some(had) = had {
                        c["choice"] = json!(had);
                    }
                    if let Some(extra) = casts["rows"][g["gameId"].to_string()].as_object() {
                        if let Some(p) = c["participants"].as_array_mut()?.iter_mut().find(|p| p["puuid"] == "me") {
                            for (k, v) in extra {
                                p["stats"][k] = v.clone();
                            }
                        }
                    }
                    Some(c)
                })
                .collect();
            match site_post(lcu, "/api/history", json!({ "action": "save", "games": clean })) {
                Ok(r) => total = Some(r["saved"].clone()),
                Err(e) => {
                    stats.log(&format!("Saving to your account will retry next import: {e}"));
                    return total;
                }
            }
            done.extend(batch.iter().map(|g| g["gameId"].to_string()));
            chose.extend(batch.iter().filter(|g| logged(g)).map(|g| g["gameId"].to_string()));
            cast_sent.extend(batch.iter().map(|g| g["gameId"].to_string()).filter(|id| has_casts(id)));
            st["saved"] = json!(done);
            st["choice"] = json!(chose);
            st["casts"] = json!(cast_sent);
            let _ = fs::write(settings_path(stats), st.to_string());
        }
        st["fields"] = json!(FIELDS);
        let _ = fs::write(settings_path(stats), st.to_string());
        total.or_else(|| site_post(lcu, "/api/history", json!({ "action": "status" })).ok().map(|r| r["saved"].clone()))
    }

    /// The owner's ability casts, skillshots and pings per game (game-casts.json: "rows" by game id, "checked" = the
    /// ids already asked about, found or not), asking the match-history service only about games not asked about yet.
    /// A game newer than the service's newest is asked about again next time (it can lag a game's end).
    fn game_casts(base: &Path, lcu: &Lcu, ids: &[u64]) -> Value {
        let path = base.join("game-casts.json");
        let mut cache: Value =
            fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}));
        let checked: BTreeSet<u64> =
            cache["checked"].as_array().into_iter().flatten().filter_map(Value::as_u64).collect();
        let need: Vec<u64> = ids.iter().copied().filter(|id| !checked.contains(id)).collect();
        let Some(&oldest) = need.iter().min() else { return cache };
        let Some((found, reached, newest)) = crate::archive::owner_casts(lcu, oldest) else { return cache };
        if !cache["rows"].is_object() {
            cache["rows"] = json!({});
        }
        for (id, row) in found {
            cache["rows"][id.to_string()] = row;
        }
        let mut checked = checked;
        checked.extend(need.into_iter().filter(|id| *id >= reached && *id <= newest));
        cache["checked"] = json!(checked);
        let _ = fs::write(&path, cache.to_string());
        cache
    }

    /// My Stats' public page / connect card (/api/profile) and "save games to my account" card (/api/history).
    pub(super) fn answer(app: &AppHandle, stats: &Stats, path: &str, body: &[u8]) -> (u16, Value) {
        let req: Value = serde_json::from_slice(body).unwrap_or(json!({}));
        let Some(lcu) = Lcu::find() else {
            return (502, json!({ "error": "Couldn't reach the League client. Open it, sign in, and try again." }));
        };
        let out = if path == "/api/profile" {
            let action = req["action"].as_str().unwrap_or("");
            let pair = req["pair"].as_str().unwrap_or("");
            match action {
                "publish" | "remove" | "status" => {
                    site_post(&lcu, path, json!({ "action": action, "data": req["data"] }))
                }
                "pair" => site_post(&lcu, path, json!({ "action": "pair", "pair": Value::Null })),
                "pair-status"
                    if pair.len() == 32 && pair.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') =>
                {
                    site_post(&lcu, path, json!({ "action": action, "pair": pair }))
                }
                _ => return (400, json!({ "error": "bad request" })),
            }
            .map(|mut r| {
                if let Some(p) = r["path"].as_str().map(|p| format!("{SITE}{p}")) {
                    r["url"] = json!(p);
                }
                if action == "pair" {
                    if let Some(c) =
                        r["connect"].as_str().filter(|c| c.starts_with("/account?connect=")).map(String::from)
                    {
                        // The confirm step is on the account page: open it in the app's own window.
                        r["url"] = json!(format!("{SITE}{c}"));
                        if let Some(w) = app.get_webview_window("main") {
                            if let Ok(u) = format!("{SITE}{c}").parse() {
                                let _ = w.navigate(u);
                            }
                        }
                    }
                }
                r
            })
        } else if let Some(on) = req["enabled"].as_bool() {
            if on {
                let mut st = settings(stats);
                st["enabled"] = json!(true);
                let _ = fs::write(settings_path(stats), st.to_string());
                Ok(json!({ "enabled": true, "available": true, "saved": save_new(stats, &lcu) }))
            } else {
                site_post(&lcu, path, json!({ "action": "remove" })).map(|r| {
                    let _ = fs::write(settings_path(stats), json!({ "enabled": false, "saved": [] }).to_string());
                    json!({ "enabled": false, "available": true, "saved": r["saved"].as_u64().unwrap_or(0) })
                })
            }
        } else {
            site_post(&lcu, path, json!({ "action": "status" })).map(|r| {
                json!({ "enabled": settings(stats)["enabled"].as_bool() == Some(true), "available": r["available"].as_bool() == Some(true), "saved": r["saved"] })
            })
        };
        match out {
            Ok(v) => (200, v),
            Err(e) => (502, json!({ "error": e })),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(id: u64, puuid: &str, kill_map: bool) -> Value {
        let mut g = json!({
            "gameId": id, "gameCreation": id * 1000, "queueId": 2400,
            "participantIdentities": [{ "participantId": 1, "player": { "puuid": puuid } }],
            "participants": [{ "participantId": 1, "championId": 103, "stats": { "win": true } }],
        });
        if kill_map {
            g["killMap"] = json!([[61, 1, 2, 1, 6]]);
        }
        g
    }

    #[cfg(feature = "owner")]
    #[test]
    fn choice_reads_the_last_champion_select_only() {
        let pick = |allies: &str, mine: &str, bench: &str| {
            json!({ "js": format!("window.showPick({{\"allies\":[{allies}],\"bench\":[{bench}],\"mine\":{mine},\"rerolls\":0}})"), "kind": "full" })
                .to_string()
        };
        let log = [
            pick("1", "2", "3"), // a dodged select
            pick("", "null", ""),
            pick("", "null", "34,99"),
            pick("103,9,96,16", "61", "34,99,147"),
            pick("103,9,96,16", "22", "34,99,147,61"), // rerolled: 61 to the bench
            "{\"js\":\"window.showGame({})\"}".to_string(),
        ]
        .join("\n");
        assert_eq!(owner_site::choice_of(&log, 22), Some(vec![22, 34, 61, 99, 147]));
        // another champion played: not this game's select
        assert_eq!(owner_site::choice_of(&log, 2), None);
    }

    #[test]
    fn seed_merges_old_archives_once_per_game_and_keeps_timelines() {
        let dir = std::env::temp_dir().join(format!("deeparam-stats-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let a = dir.join("a.json");
        let b = dir.join("b.json");
        let c = dir.join("c.json");
        // the bigger file sets the account; the same game in both keeps the copy with its kill map
        fs::write(
            &a,
            json!({ "puuid": "me", "games": [game(1, "me", false), game(2, "me", false), game(3, "me", false)] })
                .to_string(),
        )
        .unwrap();
        fs::write(&b, json!([game(2, "me", true), game(4, "me", false)]).to_string()).unwrap();
        // another account's archive stays out
        fs::write(&c, json!({ "puuid": "other", "games": [game(9, "other", false)] }).to_string()).unwrap();
        let out = dir.join(FILE);
        let n = seed(&out, &[a, b, c, dir.join("missing.json")]);
        assert_eq!(n, 4);
        let v = read(&out).unwrap();
        let games = games_of(&v).unwrap();
        assert_eq!(v["puuid"], "me");
        assert_eq!(games.iter().map(|g| g["gameId"].as_u64().unwrap()).collect::<Vec<_>>(), vec![4, 3, 2, 1]);
        assert!(games.iter().find(|g| g["gameId"] == 2).unwrap()["killMap"].is_array());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn owner_is_the_named_account_else_the_most_seen() {
        assert_eq!(owner(&json!({ "puuid": "x", "games": [] })).as_deref(), Some("x"));
        assert_eq!(
            owner(&json!([game(1, "a", false), game(2, "b", false), game(3, "b", false)])).as_deref(),
            Some("b")
        );
    }

    #[test]
    fn games_per_champion_counts_the_owners_picks() {
        let a = json!([game(1, "me", false), game(2, "me", false), game(3, "other", false)]);
        assert_eq!(games_per_champion(&json!({ "puuid": "me", "games": a })), BTreeMap::from([(103, 2)]));
    }

    #[test]
    fn pick_reads_the_players_champion_and_result() {
        assert_eq!(pick(&game(1, "me", false), "me"), Some(json!({ "champion": 103, "win": true })));
        assert_eq!(pick(&game(1, "me", false), "else"), None);
    }

    fn request(raw: &str) -> Request {
        let l = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let mut c = TcpStream::connect(l.local_addr().unwrap()).unwrap();
        c.write_all(raw.as_bytes()).unwrap();
        let (s, _) = l.accept().unwrap();
        parse(&s).unwrap()
    }

    #[test]
    fn only_local_names_and_the_sites_own_pages() {
        let r = request("GET /api/sync HTTP/1.1\r\nHost: 127.0.0.1:8787\r\nOrigin: https://deeparam.com\r\n\r\n");
        assert!(r.local_host());
        assert_eq!(r.site_origin(), Some("https://deeparam.com"));
        let r = request("GET /data/mayhem-backup.json?x=1 HTTP/1.1\r\nHost: evil.example:8787\r\nOrigin: https://evil.example\r\n\r\n");
        assert!(!r.local_host());
        assert_eq!(r.site_origin(), None);
        assert_eq!(r.path, "/data/mayhem-backup.json");
        let r = request(
            "POST /api/sync?full=1 HTTP/1.1\r\nHost: localhost:8787\r\nX-Mayhem: 1\r\nContent-Length: 2\r\n\r\n{}",
        );
        assert!(r.local_host());
        assert_eq!((r.method.as_str(), r.query.as_str(), r.body.as_slice()), ("POST", "full=1", b"{}".as_slice()));
    }
}
