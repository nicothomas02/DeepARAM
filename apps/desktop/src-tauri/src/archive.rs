// The owner's game backup (owner PC only, its `record-offers` file): new Mayhem games, their timelines and the
// owner recording's offer log go to the private repo's archive (nicothomas02/DeepARAM-PC, archive/), as the old
// Python app's nightly push did until 2026-11-27 (deeparam.py nightly_push, tools/archive_sync.py). The test-case
// miner, Quality history, weekly lists and models read that archive.
//
// Same layout as before: archive/games/<gameId>.json.gz (the client's match-history game with "killMap" and
// "curves" added, as importer/mayhem_import.py saved it) and archive/timelines/<gameId>.json.gz (the full timeline).
// The owner app's own offer log goes to archive/owner-app/offers.jsonl (its own format, so the old app's
// archive/offers.jsonl is left alone).
// The Practice Tool drills' readings (practice.rs) go to archive/owner-app/practice-readings.jsonl.
//
// Runs while League isn't in a game. Uses the GitHub CLI's sign-in on this PC (`gh auth token`) and git, both hidden,
// with the token passed per command (nothing stored). A blob-less, sparse clone: only new files are sent.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

// Shared with My Stats' archive (stats.rs), which keeps the same per-game kill map and curves.
use crate::stats::{compact_curves, compact_kills};

const REPO: &str = "https://github.com/nicothomas02/DeepARAM-PC.git";
const COMMITTER: (&str, &str) = ("nicothomas02", "24816836+nicothomas02@users.noreply.github.com");
/// How often to look for new games (a game's timeline can take a while to appear in the client).
const EVERY: Duration = Duration::from_secs(15 * 60);
/// How often to look whether a game just ended: one process-name scan, no client call while a game runs.
const TICK: Duration = Duration::from_secs(60);
/// The newest matches looked at each time (enough to cover the gap since the old app stopped, 2026-11-27).
const RECENT: usize = 100;
/// Games from this time on (ms) had their timelines saved by this app from the client, whose timelines carry only
/// kills and buildings, no item purchases (24 games 11-29 to 12-04 found by the weekly estimates on 2026-12-05). The
/// old app took them from Riot's match-history service, which has every event. Older games' files are already full.
const CLIENT_TIMELINES_SINCE: i64 = 1_795_737_600_000; // 2026-11-27 00:00 UTC
/// Tries at a full timeline for an already-saved game before leaving it as it is.
const FULL_TRIES: u64 = 3;
/// Riot's match-history service, sharded by geography (importer/mayhem_import.py SGP_HOSTS).
const SGP_HOSTS: [&str; 4] = [
    "https://usw2-red.pp.sgp.pvp.net",
    "https://euc1-red.pp.sgp.pvp.net",
    "https://apne1-red.pp.sgp.pvp.net",
    "https://apse1-red.pp.sgp.pvp.net",
];

/// Sends new games right after each game, and every 15 minutes otherwise. Before 2026-12-03 it only looked every 15
/// minutes, and only did anything when that moment found the client idle: back-to-back games and closing the client
/// after the last one left 5 of that night's 8 games unsent (the 15-minute checks all fell in champion select or a
/// game). Now a game ending is noticed within a minute, and the send waits for the first idle moment after it.
/// A backup is being sent (git at work in the archive's clone): the app doesn't restart itself for an update until it's
/// done, so no half-written commit or lock file is left behind.
static BUSY: AtomicBool = AtomicBool::new(false);

#[cfg_attr(not(windows), allow(dead_code))]
pub fn busy() -> bool {
    BUSY.load(Ordering::SeqCst)
}

pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(120));
        let mut last: Option<std::time::Instant> = None;
        let mut last_advice: Option<std::time::Instant> = None;
        // a game ended (or the app just started) and nothing has been sent since
        let mut pending = true;
        loop {
            if crate::owner_pc(app.clone()) {
                if crate::procs::running("League of Legends.exe") {
                    pending = true; // in a game: nothing else, not even a client call
                } else if pending || last.is_none_or(|t| t.elapsed() >= EVERY) {
                    last = Some(std::time::Instant::now());
                    BUSY.store(true, Ordering::SeqCst);
                    let synced = sync(&app);
                    BUSY.store(false, Ordering::SeqCst);
                    match synced {
                        Ok(ran) => pending = pending && !ran,
                        Err(e) => log(&app, &format!("archive: {e}")),
                    }
                }
                if !crate::procs::running("League of Legends.exe")
                    && last_advice.is_none_or(|t| t.elapsed() >= ADVICE_EVERY)
                {
                    last_advice = Some(std::time::Instant::now());
                    match relay_advice(&app) {
                        Ok(true) => log(&app, "advice: sent the App vs you card"),
                        Ok(false) => {}
                        Err(e) => log(&app, &format!("advice: {e}")),
                    }
                    match fetch_my_champions(&app) {
                        Ok(true) => log(&app, "my champions: saved the newest"),
                        Ok(false) => {}
                        Err(e) => log(&app, &format!("my champions: {e}")),
                    }
                }
            }
            thread::sleep(TICK);
        }
    });
}

fn log(app: &AppHandle, msg: &str) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(dir.join("archive-log.txt")) {
        let _ = writeln!(f, "{} {msg}", now_secs());
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Whether a timeline has the item purchases the weekly estimates read (the client's own timelines don't).
pub(crate) fn has_purchases(timeline: &Value) -> bool {
    timeline["frames"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|f| f["events"].as_array().into_iter().flatten().any(|e| e["type"].as_str() == Some("ITEM_PURCHASED")))
}

/// The match-history host to try first for the client's region, then the others (find_sgp_host).
fn sgp_hosts(region: &str) -> Vec<&'static str> {
    let first = match region.to_ascii_uppercase().as_str() {
        "NA" | "BR" | "LAN" | "LAS" | "LA1" | "LA2" => Some(0),
        "EUW" | "EUNE" | "EUN" | "TR" | "RU" | "ME" => Some(1),
        "KR" | "JP" => Some(2),
        "OCE" | "OC1" | "PH" | "SG" | "TH" | "TW" | "VN" => Some(3),
        _ => None,
    };
    let mut hosts: Vec<&str> = first.map(|i| SGP_HOSTS[i]).into_iter().collect();
    hosts.extend(SGP_HOSTS.iter().filter(|h| Some(**h) != first.map(|i| SGP_HOSTS[i])));
    hosts
}

/// "App vs you" (Nico 2026-12-10, "measure the app against you"): the After game workflow writes the owner's advice
/// scorecard to the private repo after every game (tools/after_game/advice_scorecard.py); this sends it on to his
/// account on the site (web/src/app/api/advice), signed in with the Riot client's token like the saved games, only
/// when it changed since the last send. No Claude session involved.
const ADVICE_SRC: &str = "https://api.github.com/repos/nicothomas02/DeepARAM-PC/contents/reviews/advice-scorecard.json";
const ADVICE_URL: &str = "https://deeparam.com/api/advice";
/// How often to look for a new card (the workflow writes it a few minutes after each game's logs go up).
const ADVICE_EVERY: Duration = Duration::from_secs(10 * 60);

/// Your champions for the Personal champ-select order (Nico 2026-12-11): games, wins, edge over the field and the
/// small lift per champion, rebuilt by the After game workflow (tools/after_game/my_champions.py) and kept here in
/// the app's data folder for the companion (my_champions below).
const CHAMPS_SRC: &str = "https://api.github.com/repos/nicothomas02/DeepARAM-PC/contents/reviews/my-champions.json";
const CHAMPS_FILE: &str = "my-champions.json";

/// A JSON file from the private repo's main branch, read with the owner's GitHub sign-in.
fn private_json(src: &str, what: &str) -> Result<Value, String> {
    let Some(token) = gh_token() else { return Err("no GitHub sign-in (gh auth token)".into()) };
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().into();
    agent
        .get(src)
        .header("Authorization", &format!("Bearer {token}"))
        .header("Accept", "application/vnd.github.raw+json")
        .header("User-Agent", "DeepARAM-app")
        .call()
        .map_err(|e| format!("{what}: {e}"))?
        .body_mut()
        .read_json()
        .map_err(|e| format!("{what}: {e}"))
}

/// Saves the newest "your champions" file when it changed; Ok(true) when it did.
fn fetch_my_champions(app: &AppHandle) -> Result<bool, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let card = private_json(CHAMPS_SRC, "my champions")?;
    if !card["champions"].is_object() {
        return Err("my champions: no champions".into());
    }
    let path = base.join(CHAMPS_FILE);
    let old: Option<Value> = fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok());
    if old.is_some_and(|o| o["updated"] == card["updated"]) {
        return Ok(false);
    }
    fs::write(&path, card.to_string()).map_err(|e| e.to_string())?;
    Ok(true)
}

/// The saved "your champions" file for the companion's champ select (owner's PC only; null elsewhere or before the
/// first fetch).
#[tauri::command]
pub fn my_champions(app: AppHandle) -> Value {
    let Ok(base) = app.path().app_data_dir() else { return Value::Null };
    if !crate::owner_dir(&base) {
        return Value::Null;
    }
    fs::read_to_string(base.join(CHAMPS_FILE)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}

/// Sends the newest advice scorecard to the site; Ok(true) when one was sent.
fn relay_advice(app: &AppHandle) -> Result<bool, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let Some(lcu) = crate::sharing::Lcu::find() else { return Ok(false) };
    let card = private_json(ADVICE_SRC, "advice card")?;
    let updated = card["updated"].as_str().unwrap_or("").to_string();
    let sent_path = base.join("advice-sent.txt");
    if updated.is_empty() || fs::read_to_string(&sent_path).is_ok_and(|s| s.trim() == updated) {
        return Ok(false);
    }
    let res = crate::sharing::send_to(&lcu, ADVICE_URL, json!({ "card": card }))
        .map_err(|_| "advice card: the site didn't take it".to_string())?;
    if res["saved"].as_bool() != Some(true) {
        return Err(format!("advice card: {res}"));
    }
    fs::write(&sent_path, &updated).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Full timelines (every event) from Riot's match-history service, signed in with the client's own session, as the
/// old app's importer did (sgp_timeline). The host that answers is kept for the rest of the pass.
struct FullTimelines {
    token: Option<String>,
    hosts: Vec<&'static str>,
    agent: ureq::Agent,
}

impl FullTimelines {
    fn new(lcu: &crate::sharing::Lcu) -> Self {
        let token = lcu
            .get("/lol-rso-auth/v1/authorization/access-token")
            .ok()
            .and_then(|v| v.as_str().map(str::to_string).or_else(|| v["token"].as_str().map(str::to_string)))
            .or_else(|| lcu.get("/lol-league-session/v1/league-session-token").ok()?.as_str().map(str::to_string))
            .filter(|t| !t.is_empty());
        let region = lcu.get("/riotclient/region-locale").ok().and_then(|v| v["region"].as_str().map(str::to_string));
        let agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().into();
        FullTimelines { token, hosts: sgp_hosts(region.as_deref().unwrap_or("")), agent }
    }

    /// The timeline of game `id` on `platform` (e.g. NA1), only if it has its purchases.
    fn get(&mut self, platform: &str, id: u64) -> Option<Value> {
        let token = self.token.clone()?;
        let platform = if platform.is_empty() { "NA1" } else { platform };
        for (n, host) in self.hosts.clone().into_iter().enumerate() {
            let url = format!("{host}/match-history-query/v1/products/lol/{platform}_{id}/DETAILS");
            let Ok(mut res) = self.agent.get(&url).header("Authorization", &format!("Bearer {token}")).call() else {
                continue;
            };
            let Ok(body) = res.body_mut().read_json::<Value>() else { continue };
            if n > 0 {
                self.hosts.rotate_left(n); // this one answered: ask it first from now on
            }
            let t = body["json"].clone();
            return has_purchases(&t).then_some(t);
        }
        None
    }
}

/// Games per page asked of the match-history service (importer SGP_PAGE_SIZE).
const SGP_PAGE: usize = 200;

/// The player's last `count` Mayhem game ids from Riot's match-history service, newest first, signed in with the
/// client's own session (importer walk_ids with SGP_MAYHEM_TAGS): unlike the client's own list, it pages back through
/// the whole history. None when it can't be asked (no session, no host answers), so the caller falls back to the client.
pub(crate) fn history_ids(lcu: &crate::sharing::Lcu, count: usize) -> Option<Vec<u64>> {
    let puuid = lcu.get("/lol-summoner/v1/current-summoner").ok()?["puuid"].as_str()?.to_string();
    let sgp = FullTimelines::new(lcu);
    let token = sgp.token.clone()?;
    let tags = "tag=q_2400&tag=q_2450&tagsQueryType=OR";
    for host in sgp.hosts.iter() {
        let mut ids: Vec<u64> = Vec::new();
        let mut start = 0;
        let mut ok = true;
        while start < count {
            let n = SGP_PAGE.min(count - start);
            let url = format!(
                "{host}/match-history-query/v1/products/lol/player/{puuid}?startIndex={start}&count={n}&{tags}"
            );
            let Ok(mut res) = sgp.agent.get(&url).header("Authorization", &format!("Bearer {token}")).call() else {
                ok = false;
                break;
            };
            let Ok(body) = res.body_mut().read_json::<Value>() else {
                ok = false;
                break;
            };
            let page = match_ids(&body);
            let got = body.as_array().map_or(0, Vec::len);
            ids.extend(page);
            start += got;
            if got < n {
                break;
            }
        }
        if ok {
            ids.sort_unstable_by(|a, b| b.cmp(a));
            ids.dedup();
            return Some(ids);
        }
    }
    None
}

/// The owner's ability casts, skillshots, pings and time dead per game (My Stats' cast leaderboards, Nico
/// 2026-12-17): the client's own match history leaves them out, Riot's match-history service keeps them. Pages back
/// from the newest Mayhem game until it passes `oldest` or the history ends. Returns the rows found by game id and the
/// oldest and newest game ids the pages reached (every game between them was asked about; oldest 0 when the whole
/// history was read), or None when it can't be asked.
pub(crate) fn owner_casts(
    lcu: &crate::sharing::Lcu,
    oldest: u64,
) -> Option<(std::collections::BTreeMap<u64, Value>, u64, u64)> {
    let puuid = lcu.get("/lol-summoner/v1/current-summoner").ok()?["puuid"].as_str()?.to_string();
    let sgp = FullTimelines::new(lcu);
    let token = sgp.token.clone()?;
    let tags = "tag=q_2400&tag=q_2450&tagsQueryType=OR";
    for host in sgp.hosts.iter() {
        let mut found = std::collections::BTreeMap::new();
        let mut reached = u64::MAX;
        let mut newest = 0;
        let mut start = 0;
        let mut ok = true;
        // at most 3,000 games back (15 pages)
        while start < 3000 {
            // a short first page: after a game only the newest one or two are missing
            let count = if start == 0 { 20 } else { SGP_PAGE };
            let url = format!(
                "{host}/match-history-query/v1/products/lol/player/{puuid}/SUMMARY?startIndex={start}&count={count}&{tags}"
            );
            let Ok(mut res) = sgp.agent.get(&url).header("Authorization", &format!("Bearer {token}")).call() else {
                ok = false;
                break;
            };
            let text = res.body_mut().with_config().limit(256 * 1024 * 1024).read_to_string();
            let Ok(body) = text
                .map_err(|e| e.to_string())
                .and_then(|t| serde_json::from_str::<Value>(&t).map_err(|e| e.to_string()))
            else {
                ok = false;
                break;
            };
            let games = body["games"].as_array().cloned().unwrap_or_default();
            for g in &games {
                let info = &g["json"];
                let Some(id) = info["gameId"].as_u64() else { continue };
                reached = reached.min(id);
                newest = newest.max(id);
                if let Some(row) = cast_row(info, &puuid) {
                    found.insert(id, row);
                }
            }
            start += games.len();
            if games.len() < count || reached <= oldest {
                if games.len() < count {
                    reached = 0; // the whole history was read
                }
                break;
            }
        }
        if ok {
            return Some((found, reached, newest));
        }
    }
    None
}

/// The cast and ping counts of `puuid`'s row in one game of the match-history service (Riot's match format).
fn cast_row(info: &Value, puuid: &str) -> Option<Value> {
    let p = info["participants"].as_array()?.iter().find(|p| p["puuid"].as_str() == Some(puuid))?;
    let n = |k: &str| p[k].as_u64();
    let casts = [n("spell1Casts")?, n("spell2Casts")?, n("spell3Casts")?, n("spell4Casts")?];
    let pings: u64 = p.as_object()?.iter().filter(|(k, _)| k.ends_with("Pings")).filter_map(|(_, v)| v.as_u64()).sum();
    let ch = &p["challenges"];
    let mut row = json!({
        "spell1Casts": casts[0],
        "spell2Casts": casts[1],
        "spell3Casts": casts[2],
        "spell4Casts": casts[3],
        "summoner1Casts": n("summoner1Casts").unwrap_or(0),
        "summoner2Casts": n("summoner2Casts").unwrap_or(0),
        "totalPings": pings,
    });
    if let Some(t) = n("totalTimeSpentDead") {
        row["totalTimeSpentDead"] = json!(t);
    }
    for k in ["skillshotsHit", "skillshotsDodged"] {
        if let Some(v) = ch[k].as_f64() {
            row[k] = json!(v.round() as u64);
        }
    }
    Some(row)
}

/// Game ids from the service's list ("NA1_5616465966" -> 5616465966).
fn match_ids(body: &Value) -> Vec<u64> {
    body.as_array().into_iter().flatten().filter_map(|v| v.as_str()?.rsplit('_').next()?.parse().ok()).collect()
}

/// The recording files sent per game: small text logs only (no pictures). screens.jsonl is what the companion was
/// told, for the after-game screen review (apps/desktop/tools/ui-review.mjs) on GitHub. shadow.jsonl is the native
/// overlay's own line for the game (written at the game's end, #1018), only while that reader is on (off since
/// 2026-12-24, procs.rs). inputs.jsonl is the tracker's raw input (reads, clicks in the game window, HUD checks) and
/// the game's stat sheets, so a missed or wrong augment pick can be
/// replayed through crates/augtrack (examples/trace.rs) from the private archive (2026-12-10: 49 games had to be
/// fetched from the PC by hand). It holds OCR lines too, so it goes to the private archive only, like the rest.
const LOG_FILES: [&str; 5] = ["offers.jsonl", "shown.jsonl", "screens.jsonl", SHADOW, "inputs.jsonl"];
const SHADOW: &str = "shadow.jsonl";
/// The native overlay's readers' own logs for the game (readers, HUD, clicks, flags, reads), filed and sent with
/// shadow.jsonl so a misread can be traced from the upload (Kalista 2026-12-06).
const SHADOW_READERS: &str = "shadow-readers.jsonl";

fn gz(v: &Value) -> Vec<u8> {
    gzip(v.to_string().as_bytes())
}

fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    let _ = e.write_all(bytes);
    e.finish().unwrap_or_default()
}

fn hidden(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// A program on PATH, else where its installer puts it (an app started with Windows may not have the full PATH).
fn program(name: &str, installed: &str) -> String {
    let on_path = hidden(Command::new(name).arg("--version")).output().is_ok_and(|o| o.status.success());
    if on_path || !Path::new(installed).exists() {
        name.to_string()
    } else {
        installed.to_string()
    }
}

fn gh_token() -> Option<String> {
    let gh = program("gh", r"C:\Program Files\GitHub CLI\gh.exe");
    let out = hidden(Command::new(gh).args(["auth", "token"])).output().ok()?;
    let t = String::from_utf8(out.stdout).ok()?.trim().to_string();
    (out.status.success() && !t.is_empty()).then_some(t)
}

struct Git {
    dir: PathBuf,
    header: String,
    exe: String,
}

impl Git {
    fn run(&self, cwd: &Path, args: &[&str]) -> Result<String, String> {
        let user = format!("user.name={}", COMMITTER.0);
        let mail = format!("user.email={}", COMMITTER.1);
        let out = hidden(
            Command::new(&self.exe).current_dir(cwd).args(["-c", &self.header, "-c", &user, "-c", &mail]).args(args),
        )
        .output()
        .map_err(|e| format!("git {}: {e}", args[0]))?;
        if !out.status.success() {
            let err =
                String::from_utf8_lossy(if out.stderr.is_empty() { &out.stdout } else { &out.stderr }).to_string();
            return Err(format!(
                "git {}: {}",
                args[0],
                err.trim().chars().rev().take(300).collect::<String>().chars().rev().collect::<String>()
            ));
        }
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    }
    fn git(&self, args: &[&str]) -> Result<String, String> {
        self.run(&self.dir, args)
    }
    /// A blob-less, sparse clone (only archive/meta.json checked out), brought to origin/main.
    fn fresh(&self) -> Result<(), String> {
        if !self.dir.join(".git").exists() {
            let parent = self.dir.parent().ok_or("no parent")?;
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            let d = self.dir.to_string_lossy().to_string();
            self.run(parent, &["clone", "--depth", "1", "--filter=blob:none", "--no-checkout", REPO, &d])?;
            self.git(&["sparse-checkout", "set", "--no-cone", "/archive/meta.json"])?;
        }
        self.git(&["fetch", "--depth", "1", "--filter=blob:none", "origin", "main"])?;
        self.git(&["reset", "--hard", "FETCH_HEAD"])?;
        Ok(())
    }
    /// The file names already in a folder of the repo (from the tree; no blobs needed).
    fn names(&self, folder: &str) -> Result<BTreeSet<String>, String> {
        let out = self.git(&["ls-tree", "--name-only", &format!("HEAD:{folder}")]).unwrap_or_default();
        Ok(out.lines().map(str::to_string).collect())
    }
}

/// New games and timelines to the archive. Nothing happens in a game, without the League client or the GitHub
/// sign-in, or when nothing is new.
/// Ok(false): skipped (no client, or the client is busy: champion select or a game); Ok(true): looked, and sent
/// whatever was new.
fn sync(app: &AppHandle) -> Result<bool, String> {
    let Some(lcu) = crate::sharing::Lcu::find() else { return Ok(false) };
    let phase = lcu.get("/lol-gameflow/v1/gameflow-phase").ok().and_then(|v| v.as_str().map(str::to_string));
    if !matches!(phase.as_deref(), None | Some("None" | "Lobby" | "Matchmaking" | "EndOfGame" | "PreEndOfGame")) {
        return Ok(false);
    }
    let ids = crate::sharing::recent_mayhem(&lcu, RECENT).unwrap_or_default();
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let offers = base.join("offers").join("offers.jsonl");
    // what this PC already sent: no git at all when nothing is new
    let sent_path = base.join("archive-sent.json");
    let sent: Value =
        fs::read_to_string(&sent_path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(json!({}));
    let has = |k: &str, id: u64| sent[k].as_array().is_some_and(|a| a.iter().any(|v| v.as_u64() == Some(id)));
    // a saved timeline still waiting for its full version (tl_full: checked or already full)
    let full_tries = |id: u64| sent["tl_tries"][id.to_string()].as_u64().unwrap_or(0);
    let wants_full = |id: u64| !has("tl_full", id) && full_tries(id) < FULL_TRIES;
    let offers_len = fs::metadata(&offers).map(|m| m.len()).unwrap_or(0);
    // the Practice Tool drills' readings (practice.rs), for practice_drills.py grade on the archive
    let practice = base.join("practice").join("readings.jsonl");
    let practice_len = fs::metadata(&practice).map(|m| m.len()).unwrap_or(0);
    // the app's own recording of each game (offers/<gameId>/: the cards it read, what it showed), so the checks on
    // GitHub see the live app's misses (unread rounds, picks never marked) after every game (2026-12-03)
    // the game that just ended is still in offers/ itself until the next champion select files it (phone.rs), so
    // its logs go up right after the game, not one game late
    let last_game =
        fs::read_to_string(base.join("offers").join("last-game.txt")).ok().and_then(|t| t.trim().parse::<u64>().ok());
    let logs_of = |id: u64| {
        let filed = base.join("offers").join(id.to_string());
        if last_game == Some(id) && !LOG_FILES.iter().any(|f| filed.join(f).is_file()) {
            base.join("offers")
        } else {
            filed
        }
    };
    let has_logs = |id: u64| LOG_FILES.iter().any(|f| logs_of(id).join(f).is_file());
    // the overlay writes its line ~30 s after League closes, which can be after the game's logs went up: it goes
    // up on a later pass by itself
    let has_shadow = |id: u64| logs_of(id).join(SHADOW).is_file();
    let todo: Vec<u64> = ids
        .iter()
        .copied()
        .filter(|&id| {
            !has("games", id)
                || !has("timelines", id)
                || wants_full(id)
                || (has_logs(id) && !has("logs", id))
                || (has_shadow(id) && !has("shadow", id))
        })
        .collect();
    if todo.is_empty()
        && offers_len == sent["offers_len"].as_u64().unwrap_or(0)
        && practice_len == sent["practice_len"].as_u64().unwrap_or(0)
    {
        return Ok(true);
    }
    let Some(token) = gh_token() else { return Err("no GitHub sign-in (gh auth token)".into()) };
    let header = format!(
        "http.extraHeader=Authorization: Basic {}",
        crate::sharing::base64(format!("x-access-token:{token}").as_bytes())
    );
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("archive-repo");
    let git = Git { dir, header, exe: program("git", r"C:\Program Files\Git\cmd\git.exe") };
    let mut tries = 0;
    loop {
        git.fresh()?;
        let games = git.names("archive/games")?;
        let timelines = git.names("archive/timelines")?;
        let (mut ng, mut nt) = (0, 0);
        let mut paths: Vec<String> = Vec::new();
        let mut now_games: Vec<u64> = Vec::new();
        let mut now_tls: Vec<u64> = Vec::new();
        let mut now_logs: Vec<u64> = Vec::new();
        let mut now_shadow: Vec<u64> = Vec::new();
        let mut now_full: Vec<u64> = Vec::new();
        let mut tries_now = sent["tl_tries"].clone();
        let mut repaired = 0;
        let mut full = FullTimelines::new(&lcu);
        for &id in &ids {
            if has("shadow", id) {
                now_shadow.push(id);
            } else if has("logs", id) && has_shadow(id) {
                if let Ok(bytes) = fs::read(logs_of(id).join(SHADOW)) {
                    let p = format!("archive/owner-app/games/{id}/{SHADOW}.gz");
                    write(&git.dir.join(&p), &gzip(&bytes))?;
                    paths.push(p);
                    now_shadow.push(id);
                    if let Ok(bytes) = fs::read(logs_of(id).join(SHADOW_READERS)) {
                        let p = format!("archive/owner-app/games/{id}/{SHADOW_READERS}.gz");
                        write(&git.dir.join(&p), &gzip(&bytes))?;
                        paths.push(p);
                    }
                }
            }
            if has("logs", id) {
                now_logs.push(id);
            } else if has_logs(id) {
                for f in LOG_FILES.iter().copied().chain([SHADOW_READERS]) {
                    if let Ok(bytes) = fs::read(logs_of(id).join(f)) {
                        let p = format!("archive/owner-app/games/{id}/{f}.gz");
                        write(&git.dir.join(&p), &gzip(&bytes))?;
                        paths.push(p);
                    }
                }
                now_logs.push(id);
                if has_shadow(id) && !now_shadow.contains(&id) {
                    now_shadow.push(id);
                }
            }
            let gname = format!("{id}.json.gz");
            let in_games = games.contains(&gname);
            let in_tls = timelines.contains(&gname);
            let repair = in_tls && wants_full(id);
            if in_games && in_tls && !repair {
                now_games.push(id);
                now_tls.push(id);
                continue;
            }
            let Some(mut game) =
                lcu.get(&format!("/lol-match-history/v1/games/{id}")).ok().filter(|g| g["gameId"].as_u64() == Some(id))
            else {
                if in_games && in_tls {
                    now_games.push(id);
                    now_tls.push(id);
                }
                continue;
            };
            let old = game["gameCreation"].as_i64().is_some_and(|c| c < CLIENT_TIMELINES_SINCE);
            // the full timeline first (the client's lacks item purchases), the client's only for a game with none yet
            let timeline = if repair && old {
                now_full.push(id); // saved by the old app from the match-history service: already full
                None
            } else {
                full.get(game["platformId"].as_str().unwrap_or(""), id).or_else(|| {
                    (!in_tls)
                        .then(|| lcu.get(&format!("/lol-match-history/v1/game-timelines/{id}")).ok())
                        .flatten()
                        .filter(|t| t["frames"].as_array().is_some_and(|f| !f.is_empty()))
                })
            };
            match &timeline {
                Some(t) if has_purchases(t) => now_full.push(id),
                _ if repair && !old => tries_now[id.to_string()] = json!(full_tries(id) + 1),
                _ => {}
            }
            if !in_games {
                if let Some(t) = &timeline {
                    game["killMap"] = compact_kills(t);
                    game["curves"] = compact_curves(t);
                }
                let p = format!("archive/games/{gname}");
                write(&git.dir.join(&p), &gz(&game))?;
                paths.push(p);
                ng += 1;
            }
            now_games.push(id);
            if let Some(t) = timeline.as_ref().filter(|t| in_tls && repair && has_purchases(t)) {
                // the saved one came from the client: the full one replaces it
                let p = format!("archive/timelines/{gname}");
                write(&git.dir.join(&p), &gz(t))?;
                paths.push(p);
                repaired += 1;
                now_tls.push(id);
            } else if in_tls {
                now_tls.push(id);
            } else if let Some(t) = &timeline {
                let p = format!("archive/timelines/{gname}");
                write(&git.dir.join(&p), &gz(t))?;
                paths.push(p);
                nt += 1;
                now_tls.push(id);
            }
        }
        if offers_len > 0 {
            let p = "archive/owner-app/offers.jsonl".to_string();
            let bytes = fs::read(&offers).map_err(|e| e.to_string())?;
            write(&git.dir.join(&p), &bytes)?;
            paths.push(p);
        }
        if practice_len > 0 {
            let p = "archive/owner-app/practice-readings.jsonl".to_string();
            let bytes = fs::read(&practice).map_err(|e| e.to_string())?;
            write(&git.dir.join(&p), &bytes)?;
            paths.push(p);
        }
        let mut add = vec!["add", "--sparse", "--"];
        add.extend(paths.iter().map(String::as_str));
        if !paths.is_empty() {
            git.git(&add)?;
        }
        let staged = git.git(&["diff", "--cached", "--name-only"])?;
        if !staged.trim().is_empty() {
            let fixed = if repaired > 0 { format!(", {repaired} timelines made full") } else { String::new() };
            git.git(&["commit", "-m", &format!("Archive: {ng} new games, {nt} timelines{fixed} (owner app)")])?;
            match git.git(&["push", "origin", "HEAD:main"]) {
                Ok(_) => log(app, &format!("archive: pushed {ng} games, {nt} timelines{fixed}")),
                Err(e) if tries < 2 => {
                    // someone pushed meanwhile: start again from the new main
                    tries += 1;
                    log(app, &format!("archive: push retry ({e})"));
                    continue;
                }
                Err(e) => return Err(e),
            }
        }
        let mut s = sent.clone();
        s["games"] = json!(now_games);
        s["timelines"] = json!(now_tls);
        s["logs"] = json!(now_logs);
        s["shadow"] = json!(now_shadow);
        s["offers_len"] = json!(offers_len);
        s["practice_len"] = json!(practice_len);
        let mut tl_full: Vec<u64> =
            sent["tl_full"].as_array().into_iter().flatten().filter_map(Value::as_u64).chain(now_full).collect();
        tl_full.sort_unstable();
        tl_full.dedup();
        s["tl_full"] = json!(tl_full);
        s["tl_tries"] = tries_now;
        let _ = fs::write(&sent_path, s.to_string());
        return Ok(true);
    }
}

fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    fs::write(path, bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cast_rows_keep_the_owners_casts_pings_and_skillshots() {
        let info = json!({"gameId": 7, "participants": [
            {"puuid": "x", "spell1Casts": 1, "spell2Casts": 1, "spell3Casts": 1, "spell4Casts": 1},
            {"puuid": "me", "spell1Casts": 120, "spell2Casts": 40, "spell3Casts": 55, "spell4Casts": 9,
             "summoner1Casts": 6, "summoner2Casts": 4, "allInPings": 2, "onMyWayPings": 3, "basicPings": 1,
             "totalTimeSpentDead": 95, "challenges": {"skillshotsHit": 41.0, "skillshotsDodged": 12}}
        ]});
        assert_eq!(
            cast_row(&info, "me"),
            Some(json!({"spell1Casts": 120, "spell2Casts": 40, "spell3Casts": 55, "spell4Casts": 9,
                "summoner1Casts": 6, "summoner2Casts": 4, "totalPings": 6, "totalTimeSpentDead": 95,
                "skillshotsHit": 41, "skillshotsDodged": 12}))
        );
        assert_eq!(cast_row(&info, "nobody"), None);
        // a game without cast counts gives no row
        assert_eq!(cast_row(&json!({"participants": [{"puuid": "me"}]}), "me"), None);
    }

    #[test]
    fn kills_and_curves_match_the_old_importer() {
        let t = json!({"frames": [
            {"participantFrames": {"1": {"totalGold": 500, "xp": 0}, "2": {"totalGold": 510, "xp": 10}}, "events": []},
            {"participantFrames": {"1": {"totalGold": 900, "xp": 280}, "x": 3}, "events": [
                {"type": "CHAMPION_KILL", "timestamp": 61499, "position": {"x": 100, "y": 200}, "killerId": 1, "victimId": 7},
                {"type": "ITEM_PURCHASED", "timestamp": 62000},
                {"type": "CHAMPION_KILL", "timestamp": 70000, "killerId": 2, "victimId": 8}
            ]}
        ]});
        assert_eq!(compact_kills(&t), json!([[61, 100, 200, 1, 7]]));
        assert_eq!(compact_curves(&t), json!({"1": [[500, 0], [900, 280]], "2": [[510, 10]]}));
        let g = gz(&json!({"a": 1}));
        let mut d = flate2::read::GzDecoder::new(&g[..]);
        let mut s = String::new();
        std::io::Read::read_to_string(&mut d, &mut s).unwrap();
        assert_eq!(s, r#"{"a":1}"#);
    }

    #[test]
    fn only_timelines_with_purchases_count_as_full() {
        // what the client served for the owner app's games 11-29 to 12-04: kills and buildings only
        let thin = json!({"frames": [{"events": [{"type": "CHAMPION_KILL"}, {"type": "BUILDING_KILL"}]}]});
        let whole =
            json!({"frames": [{"events": [{"type": "CHAMPION_KILL"}]}, {"events": [{"type": "ITEM_PURCHASED"}]}]});
        assert!(!has_purchases(&thin));
        assert!(has_purchases(&whole));
        assert!(!has_purchases(&json!({})));
    }

    #[test]
    fn service_ids_lose_their_platform() {
        assert_eq!(match_ids(&json!(["NA1_5695877457", "EUW1_12", "junk", 7])), vec![5695877457, 12]);
        assert!(match_ids(&json!({ "error": "x" })).is_empty());
    }

    #[test]
    fn match_history_host_follows_the_region_then_the_rest() {
        assert_eq!(sgp_hosts("NA"), SGP_HOSTS.to_vec());
        assert_eq!(sgp_hosts("euw")[0], SGP_HOSTS[1]);
        assert_eq!(sgp_hosts("EUW").len(), 4);
        assert_eq!(sgp_hosts(""), SGP_HOSTS.to_vec());
    }
}
