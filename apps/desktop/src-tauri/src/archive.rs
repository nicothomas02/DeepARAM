// The owner's game backup (owner PC only, its `record-offers` file): new Mayhem games, their timelines and the
// owner recording's offer log go to the private repo's archive (nicothomas02/DeepARAM-PC, archive/), as the old
// Python app's nightly push did until 2026-11-27 (deeparam.py nightly_push, tools/archive_sync.py). The test-case
// miner, Quality history, weekly lists and models read that archive.
//
// Same layout as before: archive/games/<gameId>.json.gz (the client's match-history game with "killMap" and
// "curves" added, as importer/mayhem_import.py saved it) and archive/timelines/<gameId>.json.gz (the full timeline).
// The owner app's own offer log goes to archive/owner-app/offers.jsonl (its own format, so the old app's
// archive/offers.jsonl is left alone).
//
// Runs while League isn't in a game. Uses the GitHub CLI's sign-in on this PC (`gh auth token`) and git, both hidden,
// with the token passed per command (nothing stored). A blob-less, sparse clone: only new files are sent.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const REPO: &str = "https://github.com/nicothomas02/DeepARAM-PC.git";
const COMMITTER: (&str, &str) = ("nicothomas02", "24816836+nicothomas02@users.noreply.github.com");
/// How often to look for new games (a game's timeline can take a while to appear in the client).
const EVERY: Duration = Duration::from_secs(15 * 60);
/// How often to look whether a game just ended: one process-name scan, no client call while a game runs.
const TICK: Duration = Duration::from_secs(60);
/// The newest matches looked at each time (enough to cover the gap since the old app stopped, 2026-11-27).
const RECENT: usize = 100;

/// Sends new games right after each game, and every 15 minutes otherwise. Before 2026-12-03 it only looked every 15
/// minutes, and only did anything when that moment found the client idle: back-to-back games and closing the client
/// after the last one left 5 of that night's 8 games unsent (the 15-minute checks all fell in champion select or a
/// game). Now a game ending is noticed within a minute, and the send waits for the first idle moment after it.
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(120));
        let mut last: Option<std::time::Instant> = None;
        // a game ended (or the app just started) and nothing has been sent since
        let mut pending = true;
        loop {
            if crate::owner_pc(app.clone()) {
                if crate::procs::running("League of Legends.exe") {
                    pending = true; // in a game: nothing else, not even a client call
                } else if pending || last.map_or(true, |t| t.elapsed() >= EVERY) {
                    last = Some(std::time::Instant::now());
                    match sync(&app) {
                        Ok(ran) => pending = pending && !ran,
                        Err(e) => log(&app, &format!("archive: {e}")),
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

/// Kills as [seconds, x, y, killerId, victimId] (importer/mayhem_import.py compact_kills).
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

/// Each player's [total gold, xp] per frame (compact_curves).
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

/// The recording files sent per game: small text logs only (no pictures, no mouse log). screens.jsonl is what the
/// companion was told, for the after-game screen review (apps/desktop/tools/ui-review.mjs) on GitHub. shadow.jsonl
/// is the native overlay's own line for the game (written at the game's end, #1018), for its shadow-game gate.
const LOG_FILES: [&str; 4] = ["offers.jsonl", "shown.jsonl", "screens.jsonl", SHADOW];
const SHADOW: &str = "shadow.jsonl";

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
    let offers_len = fs::metadata(&offers).map(|m| m.len()).unwrap_or(0);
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
                || (has_logs(id) && !has("logs", id))
                || (has_shadow(id) && !has("shadow", id))
        })
        .collect();
    if todo.is_empty() && offers_len == sent["offers_len"].as_u64().unwrap_or(0) {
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
        for &id in &ids {
            if has("shadow", id) {
                now_shadow.push(id);
            } else if has("logs", id) && has_shadow(id) {
                if let Ok(bytes) = fs::read(logs_of(id).join(SHADOW)) {
                    let p = format!("archive/owner-app/games/{id}/{SHADOW}.gz");
                    write(&git.dir.join(&p), &gzip(&bytes))?;
                    paths.push(p);
                    now_shadow.push(id);
                }
            }
            if has("logs", id) {
                now_logs.push(id);
            } else if has_logs(id) {
                for f in LOG_FILES {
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
            if in_games && in_tls {
                now_games.push(id);
                now_tls.push(id);
                continue;
            }
            let timeline = if in_tls {
                None
            } else {
                lcu.get(&format!("/lol-match-history/v1/game-timelines/{id}"))
                    .ok()
                    .filter(|t| t["frames"].as_array().is_some_and(|f| !f.is_empty()))
            };
            if !in_games {
                let Ok(mut game) = lcu.get(&format!("/lol-match-history/v1/games/{id}")) else { continue };
                if game["gameId"].as_u64() != Some(id) {
                    continue;
                }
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
            if in_tls {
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
        let mut add = vec!["add", "--sparse", "--"];
        add.extend(paths.iter().map(String::as_str));
        if !paths.is_empty() {
            git.git(&add)?;
        }
        let staged = git.git(&["diff", "--cached", "--name-only"])?;
        if !staged.trim().is_empty() {
            git.git(&["commit", "-m", &format!("Archive: {ng} new games, {nt} timelines (owner app)")])?;
            match git.git(&["push", "origin", "HEAD:main"]) {
                Ok(_) => log(app, &format!("archive: pushed {ng} games, {nt} timelines")),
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
}
