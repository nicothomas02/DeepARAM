// Automatic updates (Nico 2026-11-24: "can app update automatically?"). The app asks GitHub for the newest release
// (every 15 minutes; the owner's build every 5). If it's newer than this one, the app downloads the Windows installer
// (never while a game runs), checks it against the release's SHA-256, installs it silently and starts again. It only
// restarts between games (safe_to_relaunch): League closed, in the client's home or lobby, or on the end-of-game
// screen once its stats are read and the companion's post-game view is closed; never in queue, champion select or a
// game, never while a DeepARAM window has the focus or the owner's backup is being sent. It comes back as it was: in
// the tray, or with its window where it was without taking the focus. A newer build installed some other way while it
// runs (the file on disk changed) restarts it the same way (Nico 2026-12-13: "Can it update automatically from now
// on?"). The engine is bundled in the app (ui/engine.js), so a new engine arrives with a new build.
// The tray's "Update automatically" switch turns it off.
// Off Windows only the tests use the helpers below.
#![cfg_attr(not(windows), allow(dead_code))]

use std::time::Duration;

use serde_json::Value;
#[cfg(windows)]
use tauri::{AppHandle, Manager};

/// The newest release, as GitHub reports it.
#[cfg(windows)]
const LATEST: &str = "https://api.github.com/repos/nicothomas02/DeepARAM/releases/latest";
/// The owner's feed (Nico 2026-11-27): owner builds released from the private DeepARAM-PC repo (owner-app.yml),
/// read with his own read-only key from `owner-feed-token.txt` in the app's data folder. Public releases never
/// replace the owner's build, and owner builds never reach the public.
#[cfg(windows)]
const OWNER_LATEST: &str = "https://api.github.com/repos/nicothomas02/DeepARAM-PC/releases/latest";
/// The installer's fixed name in every release (release.yml), which the download page also uses.
pub const INSTALLER: &str = "DeepARAM-Windows-Setup.exe";
/// How often to look for an update, and how long after the app starts the first look waits.
pub const CHECK_EVERY: Duration = Duration::from_secs(15 * 60); // PC app 1.26.26: every 15 minutes
/// The owner's build looks more often (his own key, so no rate limit to share): a new engine reaches him by the next
/// break between games.
pub const OWNER_CHECK_EVERY: Duration = Duration::from_secs(5 * 60);
pub const FIRST_CHECK_AFTER: Duration = Duration::from_secs(3 * 60);
/// A version that was tried and didn't take isn't tried again for this long.
pub const RETRY_AFTER: u64 = 24 * 60 * 60;

/// "v0.3.0" or "0.3.0" as numbers. None for anything else.
pub fn version(s: &str) -> Option<(u64, u64, u64)> {
    let mut parts = s.trim().trim_start_matches('v').split('.').map(|p| p.parse::<u64>().ok());
    let v = (parts.next()??, parts.next()??, parts.next().flatten().unwrap_or(0));
    parts.next().is_none().then_some(v)
}

/// Whether the release tagged `tag` is newer than the running version.
pub fn newer(tag: &str, running: &str) -> bool {
    matches!((version(tag), version(running)), (Some(t), Some(r)) if t > r)
}

/// What the app sees when it decides whether it may restart itself now (to install an update, or to run a newer
/// build that is already installed).
#[derive(Clone, Debug)]
pub struct Moment {
    /// The League client's gameflow phase: Ok(None) with no client, Err(()) when a client runs but doesn't answer.
    pub phase: Result<Option<String>, ()>,
    /// A game is on: League's game process or window, Live Client Data answering, or the app's in-game watcher.
    pub live_game: bool,
    /// The end-of-game stats are still being read (companion.rs, a few polls of the end-of-game screen).
    pub eog_busy: bool,
    /// The companion's window is up: after a game it shows the result, what mattered and the review.
    pub companion_showing: bool,
    /// A DeepARAM window has the focus: the player is using it.
    pub focused: bool,
    /// The owner's backup is being sent (archive.rs).
    pub backup_busy: bool,
}

/// No client, nothing on: the fields' own defaults.
impl Default for Moment {
    fn default() -> Self {
        Moment {
            phase: Ok(None),
            live_game: false,
            eog_busy: false,
            companion_showing: false,
            focused: false,
            backup_busy: false,
        }
    }
}

/// Whether the app may quit and start again now. Only between games (Nico 2026-12-13): League closed, the client's
/// home or lobby, or the end-of-game screen once its stats are read and the companion's post-game view has been closed
/// (2026-11-28: an update on the end-of-game screen lost the game's stats and review). Never from the queue (a match
/// found mid-restart) through champion select and the game, never with a game on (even a client that says otherwise),
/// while the player uses a DeepARAM window or while the backup is sent. A client that runs but doesn't answer counts
/// as busy.
pub fn safe_to_relaunch(m: &Moment) -> bool {
    if m.live_game || m.focused || m.backup_busy {
        return false;
    }
    match &m.phase {
        Err(()) => false,
        Ok(None) => true,
        Ok(Some(p)) => match p.as_str() {
            "None" | "Lobby" => true,
            "EndOfGame" => !m.eog_busy && !m.companion_showing,
            _ => false,
        },
    }
}

/// How the app starts again: in the tray if its window was hidden, else showing but without taking the focus.
pub fn relaunch_arg(window_showing: bool) -> &'static str {
    if window_showing {
        crate::RELAUNCH_ARG
    } else {
        crate::HIDDEN_ARG
    }
}

/// The installer's download link and its SHA-256 (hex) from a release: GitHub's own digest of the file, or else
/// the release's "<installer>.sha256" file, fetched by `fetch`. None without a checksum: nothing unchecked runs.
/// A private release's files download from their API address (`url`) with the key, not the browser link.
pub fn installer_of(
    release: &Value,
    private: bool,
    fetch: impl Fn(&str) -> Option<String>,
) -> Option<(String, String)> {
    let link = if private { "url" } else { "browser_download_url" };
    let assets = release.get("assets")?.as_array()?;
    let named = |n: &str| assets.iter().find(|a| a.get("name").and_then(Value::as_str) == Some(n));
    let exe = named(INSTALLER)?;
    let url = exe.get(link)?.as_str()?.to_owned();
    let digest = exe
        .get("digest")
        .and_then(Value::as_str)
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(str::to_owned)
        .or_else(|| {
            let sums = named(&format!("{INSTALLER}.sha256"))?.get(link)?.as_str()?.to_owned();
            fetch(&sums)?.split_whitespace().next().map(str::to_owned)
        })?
        .to_ascii_lowercase();
    (digest.len() == 64 && digest.chars().all(|c| c.is_ascii_hexdigit())).then_some((url, digest))
}

/// The script that installs the update once the app has quit, then starts the new version (in the tray, or with its
/// window back: `arg`).
pub fn script(setup: &str, app: &str, arg: &str) -> String {
    format!(
        "@echo off\r\nchcp 65001 >nul\r\nping -n 4 127.0.0.1 >nul\r\n\"{setup}\" /S\r\nstart \"\" \"{app}\" {arg}\r\n"
    )
}

/// The script that starts the app again once it has quit (a newer build is already installed).
pub fn relaunch_script(app: &str, arg: &str) -> String {
    format!("@echo off\r\nchcp 65001 >nul\r\nping -n 4 127.0.0.1 >nul\r\nstart \"\" \"{app}\" {arg}\r\n")
}

/// How long one GitHub request (its connection, then the whole answer) may take. Without a limit a connection that
/// stalls mid-answer blocks the update thread for good: no more checks and no restart between games until the app is
/// started again. The installer is ~3 MB and the replay history's files a few MB each, so 10 minutes is far beyond a
/// slow line.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(10 * 60);

/// The update thread's HTTP client, with those limits (built on every platform so the tests compile it).
pub(crate) fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_connect(Some(CONNECT_TIMEOUT))
        .timeout_global(Some(REQUEST_TIMEOUT))
        .build()
        .into()
}

/// A GitHub request; with the owner's key for the private feed. A file asks for its bytes (`raw`), not its details.
#[cfg(windows)]
pub(crate) fn get(url: &str, key: Option<&str>, raw: bool) -> Option<ureq::http::Response<ureq::Body>> {
    let accept = if raw { "application/octet-stream" } else { "application/vnd.github+json" };
    let req = agent().get(url).header("User-Agent", "DeepARAM-app").header("Accept", accept);
    match key {
        Some(k) => req.header("Authorization", &format!("Bearer {k}")).call().ok(),
        None => req.call().ok(),
    }
}

/// The owner's read-only key, saved by him (never shown or logged).
#[cfg(windows)]
pub(crate) fn owner_key(app: &AppHandle) -> Option<String> {
    let dir = app.path().app_data_dir().ok()?;
    let k = std::fs::read_to_string(dir.join("owner-feed-token.txt")).ok()?;
    let k = k.trim();
    (!k.is_empty() && k.chars().all(|c| c.is_ascii_graphic())).then(|| k.to_owned())
}

#[cfg(windows)]
fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// How often a pending restart (a downloaded update, or a newer build on disk) looks for a moment between games: often
/// enough to catch a short stay in the lobby. Nothing is asked of League while nothing is pending.
#[cfg(windows)]
const INSTALL_POLL: Duration = Duration::from_secs(5);
/// A newer build on disk must stay unchanged this long before the app restarts into it (an install still writing).
#[cfg(windows)]
const SETTLE: Duration = Duration::from_secs(15);

/// A verified update on disk, waiting for a moment between games: (tag, installer).
#[cfg(windows)]
static READY: std::sync::Mutex<Option<(String, std::path::PathBuf)>> = std::sync::Mutex::new(None);

/// When this program's file on disk was last written.
#[cfg(windows)]
fn exe_stamp() -> Option<std::time::SystemTime> {
    std::fs::metadata(std::env::current_exe().ok()?).and_then(|m| m.modified()).ok()
}

/// Looks for a new version every 15 minutes (the owner's build every 5) and downloads it between games. It installs
/// and restarts on its own at the first moment between games (safe_to_relaunch): no clicks. A newer build installed
/// some other way while the app runs restarts it the same way. Windows only: the public app's installer is Windows'.
#[cfg(windows)]
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let started = exe_stamp();
        // the newer build seen on disk, and since when it's been unchanged
        let mut on_disk: Option<(std::time::SystemTime, std::time::Instant)> = None;
        std::thread::sleep(FIRST_CHECK_AFTER);
        let every = if owner_pc(&app) { OWNER_CHECK_EVERY } else { CHECK_EVERY };
        let mut last: Option<std::time::Instant> = None;
        loop {
            if last.is_none_or(|at| at.elapsed() >= every) && !live_game(&app) {
                last = Some(std::time::Instant::now());
                download(&app);
            }
            let stamp = exe_stamp();
            if stamp.is_some() && started.is_some() && stamp != started {
                let now = std::time::Instant::now();
                if on_disk.is_none_or(|(s, _)| Some(s) != stamp) {
                    on_disk = stamp.map(|s| (s, now));
                }
            }
            let installed = on_disk.is_some_and(|(_, since)| since.elapsed() >= SETTLE);
            restart_when_between_games(&app, installed);
            std::thread::sleep(INSTALL_POLL);
        }
    });
}

#[cfg(not(windows))]
pub fn watch(_app: tauri::AppHandle) {}

/// League's Live Client Data answers only while a game (or a spectated one) runs.
#[cfg(windows)]
fn live_client_up() -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], 2999));
    std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

#[cfg(windows)]
fn live_game(app: &AppHandle) -> bool {
    crate::ingame::in_game(app)
        || crate::augscan::game_window().is_some()
        || crate::procs::running("League of Legends.exe")
        || live_client_up()
}

/// What the app sees right now, for safe_to_relaunch. A game on is checked first and alone: no client call then.
#[cfg(windows)]
fn moment(app: &AppHandle) -> Moment {
    if live_game(app) {
        return Moment { live_game: true, ..Moment::default() };
    }
    Moment {
        phase: crate::companion::client_phase(),
        live_game: false,
        eog_busy: crate::companion::eog_busy(app),
        companion_showing: crate::companion::showing(app),
        focused: app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false)),
        backup_busy: crate::archive::busy(),
    }
}

/// The owner's beta (its `record-offers` file): never replaced by a public release, which lacks the owner's
/// features (Nico 2026-11-27).
#[cfg(windows)]
fn owner_pc(app: &AppHandle) -> bool {
    app.path().app_data_dir().is_ok_and(|d| crate::owner_dir(&d))
}

#[cfg(windows)]
fn download(app: &AppHandle) {
    use sha2::{Digest, Sha256};

    if !crate::auto_update_on(app) {
        return;
    }
    // The owner's PC follows only the owner feed, and only with his key: no key, no update.
    let key = if owner_pc(app) {
        match owner_key(app) {
            Some(k) => Some(k),
            None => return,
        }
    } else {
        None
    };
    let key = key.as_deref();
    let private = key.is_some();
    let feed = if private { OWNER_LATEST } else { LATEST };
    let running = app.package_info().version.to_string();
    let Some(release) = get(feed, key, false).and_then(|mut r| r.body_mut().read_json::<Value>().ok()) else { return };
    let Some(tag) = release.get("tag_name").and_then(Value::as_str).map(str::to_owned) else { return };
    if !newer(&tag, &running) || crate::update_tried_recently(app, &tag, now()) {
        return;
    }
    if READY.lock().unwrap().as_ref().is_some_and(|(t, _)| *t == tag) {
        return;
    }
    let fetch = |u: &str| get(u, key, true)?.body_mut().read_to_string().ok();
    let Some((url, sha)) = installer_of(&release, private, fetch) else { return };
    let Some(bytes) =
        get(&url, key, true).and_then(|mut r| r.body_mut().with_config().limit(400 * 1024 * 1024).read_to_vec().ok())
    else {
        return;
    };
    let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if got != sha {
        return;
    }
    let dir = std::env::temp_dir().join("DeepARAM-update");
    let setup = dir.join(format!("DeepARAM-Setup-{}.exe", tag.trim_start_matches('v')));
    if std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&setup, &bytes)).is_ok() {
        *READY.lock().unwrap() = Some((tag, setup));
    }
}

/// Restarts the app at the first moment between games: through the downloaded update's installer, or straight into
/// the newer build already on disk (`installed`). It comes back as it was: in the tray, or with its main window where
/// it was (window-state plugin), without taking the focus.
#[cfg(windows)]
fn restart_when_between_games(app: &AppHandle, installed: bool) {
    let ready = READY.lock().unwrap().clone().filter(|(_, setup)| setup.exists());
    if ready.is_none() && !installed {
        return;
    }
    if ready.is_some() && !installed && !crate::auto_update_on(app) {
        return;
    }
    if !safe_to_relaunch(&moment(app)) {
        return;
    }
    let Ok(exe) = std::env::current_exe() else { return };
    let showing = app.get_webview_window("main").is_some_and(|w| w.is_visible().unwrap_or(false));
    let arg = relaunch_arg(showing);
    let exe = exe.to_string_lossy();
    let body = match ready.as_ref().filter(|_| !installed) {
        Some((tag, setup)) => {
            crate::note_update_tried(app, tag, now());
            script(&setup.to_string_lossy(), &exe, arg)
        }
        None => relaunch_script(&exe, arg),
    };
    *READY.lock().unwrap() = None;
    let dir = std::env::temp_dir().join("DeepARAM-update");
    let cmd = dir.join("update.cmd");
    if std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&cmd, body)).is_err() {
        return;
    }
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let started =
        std::process::Command::new("cmd").arg("/C").arg(&cmd).creation_flags(CREATE_NO_WINDOW).spawn().is_ok();
    if started {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compares_versions() {
        assert!(newer("v0.3.0", "0.2.1"));
        assert!(newer("v0.10.0", "0.9.9"));
        assert!(!newer("v0.2.1", "0.2.1"));
        assert!(!newer("v0.2.0", "0.2.1"));
        assert!(!newer("nightly", "0.2.1"));
        assert_eq!(version("v1.2"), Some((1, 2, 0)));
        assert_eq!(version("1.2.3.4"), None);
    }

    fn at(phase: Option<&str>) -> Moment {
        Moment { phase: Ok(phase.map(str::to_owned)), ..Moment::default() }
    }

    #[test]
    fn restarts_only_between_games() {
        assert!(safe_to_relaunch(&at(None)), "League closed");
        assert!(safe_to_relaunch(&at(Some("None"))), "client home");
        assert!(safe_to_relaunch(&at(Some("Lobby"))));
        assert!(safe_to_relaunch(&at(Some("EndOfGame"))), "end-of-game screen, stats read, companion closed");
        for busy in [
            "Matchmaking",
            "ReadyCheck",
            "ChampSelect",
            "GameStart",
            "InProgress",
            "Reconnect",
            "PreEndOfGame",
            "WaitingForStats",
            "TerminatedInError",
            "Something new",
        ] {
            assert!(!safe_to_relaunch(&at(Some(busy))), "{busy}");
        }
        assert!(!safe_to_relaunch(&Moment { phase: Err(()), ..Moment::default() }), "client not answering");
    }

    #[test]
    fn a_game_on_always_wins() {
        // the game runs even when the client reports the lobby or nothing (closed client, a spectated game)
        for phase in [None, Some("None"), Some("Lobby"), Some("EndOfGame")] {
            assert!(!safe_to_relaunch(&Moment { live_game: true, ..at(phase) }), "{phase:?}");
        }
    }

    #[test]
    fn end_of_game_waits_for_its_stats_and_the_post_game_view() {
        assert!(!safe_to_relaunch(&Moment { eog_busy: true, ..at(Some("EndOfGame")) }));
        assert!(!safe_to_relaunch(&Moment { companion_showing: true, ..at(Some("EndOfGame")) }));
        // once the player has moved on to the lobby, the companion left up on the second screen doesn't hold it
        assert!(safe_to_relaunch(&Moment { companion_showing: true, ..at(Some("Lobby")) }));
    }

    #[test]
    fn never_while_the_player_uses_the_app_or_the_backup_runs() {
        assert!(!safe_to_relaunch(&Moment { focused: true, ..at(None) }));
        assert!(!safe_to_relaunch(&Moment { backup_busy: true, ..at(Some("Lobby")) }));
    }

    #[test]
    fn comes_back_as_it_was() {
        assert_eq!(relaunch_arg(false), crate::HIDDEN_ARG);
        assert_eq!(relaunch_arg(true), crate::RELAUNCH_ARG);
        let s = relaunch_script(r"C:\Users\A B\DeepARAM.exe", crate::RELAUNCH_ARG);
        assert!(s.contains("ping -n 4 127.0.0.1 >nul\r\n"), "waits for this copy to quit (single instance)");
        assert!(s.ends_with("start \"\" \"C:\\Users\\A B\\DeepARAM.exe\" --relaunched\r\n"));
        assert!(!s.contains("/S"));
    }

    #[test]
    fn needs_a_checksum() {
        let sha = "AB".repeat(32);
        let with_digest = json!({"assets": [{"name": INSTALLER, "browser_download_url": "https://x/s.exe", "digest": format!("sha256:{sha}")}]});
        assert_eq!(installer_of(&with_digest, false, |_| None), Some(("https://x/s.exe".into(), sha.to_lowercase())));
        let with_file = json!({"assets": [
            {"name": INSTALLER, "browser_download_url": "https://x/s.exe"},
            {"name": format!("{INSTALLER}.sha256"), "browser_download_url": "https://x/s.sha256"}]});
        let sum = "cd".repeat(32);
        assert_eq!(
            installer_of(&with_file, false, |u| (u == "https://x/s.sha256").then(|| format!("{sum}  {INSTALLER}\n"))),
            Some(("https://x/s.exe".into(), sum.clone()))
        );
        let without = json!({"assets": [{"name": INSTALLER, "browser_download_url": "https://x/s.exe"}]});
        assert_eq!(installer_of(&without, false, |_| None), None);
        // The owner's private feed downloads by the API address.
        let private = json!({"assets": [{"name": INSTALLER, "url": "https://api/x/1", "browser_download_url": "https://x/s.exe", "digest": format!("sha256:{sha}")}]});
        assert_eq!(installer_of(&private, true, |_| None), Some(("https://api/x/1".into(), sha.to_lowercase())));
        assert_eq!(installer_of(&with_file, false, |_| Some("not-a-sum".into())), None);
    }

    #[test]
    fn requests_never_wait_forever() {
        let agent = agent();
        let t = agent.config().timeouts();
        assert_eq!(t.connect, Some(CONNECT_TIMEOUT));
        assert_eq!(t.global, Some(REQUEST_TIMEOUT));
    }

    #[test]
    fn script_installs_then_restarts_in_the_tray() {
        let s = script(r"C:\Temp\DeepARAM-update\DeepARAM-Setup-0.3.0.exe", r"C:\Users\A B\DeepARAM.exe", "--hidden");
        assert!(s.contains("\"C:\\Temp\\DeepARAM-update\\DeepARAM-Setup-0.3.0.exe\" /S\r\n"));
        assert!(s.ends_with("start \"\" \"C:\\Users\\A B\\DeepARAM.exe\" --hidden\r\n"));
    }
}
