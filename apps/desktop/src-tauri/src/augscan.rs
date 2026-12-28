// Augment offers, read from the player's own screen.
//
// League's Live Client Data API doesn't report augments, so at the moments Mayhem offers them (the game's first
// 90 seconds, and after reaching level 7, 11 or 15) the app copies the middle of League's window, the way a
// screenshot or a stream does, and reads the card titles with Windows' built-in text recognition. It only reads
// what is already on the player's screen: nothing touches League's process or memory, nothing is drawn over the
// game, and the picture never leaves the PC (it isn't saved either). Only Borderless or Windowed mode can be
// copied; an exclusive Fullscreen game reads as black and is skipped.
//
// The offer goes to the companion window, which ranks the offered augments next to each other as it ranks the
// rest: it highlights, the player picks (Riot: apps may highlight decisions, not make them; no win rates).
use serde_json::Value;

/// One line of text the recognizer found, with its box (in screen pixels).
#[derive(Clone, Debug)]
pub struct Line {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Augment names for matching, from /data/augment-picks.json ("augments": {id: [name, rarity]}).
/// Pentakill's Empower cards (client ids 3170-3173) aren't in that list: their titles are the band words alone
/// (NicoPC captures 2026-12-11, saved as unread "partial" screens at levels 3 and 18).
const EMPOWER_CARDS: [(i64, &str); 4] = [(3170, "heavy"), (3171, "power"), (3172, "thrash"), (3173, "doom")];

pub fn names_from(picks: &Value) -> Vec<(i64, String)> {
    let mut names: Vec<(i64, String)> = picks
        .get("augments")
        .and_then(Value::as_object)
        .map(|o| {
            o.iter()
                .filter_map(|(id, v)| Some((id.parse().ok()?, norm(v.get(0)?.as_str()?))))
                .filter(|(_, n): &(i64, String)| n.len() >= 3)
                .collect()
        })
        .unwrap_or_default();
    if !names.is_empty() {
        for (id, n) in EMPOWER_CARDS {
            if !names.iter().any(|(i, _)| *i == id) {
                names.push((id, n.to_string()));
            }
        }
    }
    names
}

/// Every other Mayhem augment's name (deeparam.com/data/game-names.json), so a card with no stats yet is still read as a
/// card (NicoPC 2026-12-11, Akali 5696533409: King Me, 1337, was read but never matched, so round 3 had two cards).
/// Mayhem ids only (1000 and up), and never a name the scored list already has.
pub fn add_unscored(names: &mut Vec<(i64, String)>, all: &Value) {
    let Some(o) = all.get("augments").and_then(Value::as_object) else { return };
    let mut extra: Vec<(i64, String)> = o
        .iter()
        .filter_map(|(id, v)| Some((id.parse::<i64>().ok()?, norm(v.as_str()?))))
        .filter(|(id, n)| *id >= 1000 && n.len() >= 3 && n.chars().any(char::is_alphabetic))
        .filter(|(id, n)| !names.iter().any(|(i, m)| i == id || m == n))
        .collect();
    extra.sort();
    extra.dedup_by(|a, b| a.1 == b.1);
    names.extend(extra);
}

/// Lower case letters and digits only, so "Can't Touch This" and an OCR'd "Can’t Touch This" compare equal.
pub fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut prev = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cur = row[j + 1];
            row[j + 1] = (prev + usize::from(ca != *cb)).min(row[j] + 1).min(cur + 1);
            prev = cur;
        }
    }
    row[b.len()]
}

/// The augment a piece of text names, allowing a few misread letters on longer names (none on short ones).
pub(crate) fn best_name(text: &str, names: &[(i64, String)]) -> Option<i64> {
    if text.len() < 3 {
        return None;
    }
    names
        .iter()
        .filter(|(_, n)| n.len().abs_diff(text.len()) <= 2)
        .map(|(id, n)| (id, n, distance(text, n)))
        .filter(|(_, n, d)| *d <= n.len() * 15 / 100)
        .min_by_key(|(_, _, d)| *d)
        .map(|(id, _, _)| *id)
}

/// The augments on offer, left to right, from the lines read off the screen.
#[cfg_attr(not(test), allow(dead_code))]
pub fn match_offer(lines: &[Line], names: &[(i64, String)]) -> Vec<i64> {
    match_offer_at(lines, names).into_iter().map(|(id, _)| id).collect()
}

/// The augments on offer, left to right, each with its card's centre across (in the lines' pixels). A title can
/// wrap onto two lines ("Courage of the / Colossus"), so two lines stacked on the same card are tried together first.
pub fn match_offer_at(lines: &[Line], names: &[(i64, String)]) -> Vec<(i64, f64)> {
    let mut found: Vec<(f64, f64, f64, i64)> = Vec::new(); // centre across, top, line height, augment
    let mut used = vec![false; lines.len()];
    for (i, a) in lines.iter().enumerate() {
        for (j, b) in lines.iter().enumerate() {
            if i == j || used[i] || used[j] {
                continue;
            }
            let (ca, cb) = (a.x + a.w / 2.0, b.x + b.w / 2.0);
            let gap = b.y - (a.y + a.h);
            if (ca - cb).abs() < a.w.max(b.w) / 2.0 && gap > -a.h * 0.3 && gap < a.h * 1.2 {
                if let Some(id) = best_name(&norm(&format!("{} {}", a.text, b.text)), names) {
                    // a wrapped title counts at the middle of its two lines: League bottom-aligns titles, so a one-line
                    // neighbour's top sits level with the lower line (NicoPC 12-10, Take'em Down Down Down 454/485 vs
                    // 484) while the first line sits a line higher, past one_row's tolerance
                    found.push((ca.min(cb), (a.y + b.y) / 2.0, a.h.max(b.h), id));
                    used[i] = true;
                    used[j] = true;
                }
            }
        }
    }
    for (i, l) in lines.iter().enumerate() {
        if !used[i] {
            if let Some(id) = best_name(&norm(&l.text), names) {
                found.push((l.x + l.w / 2.0, l.y, l.h, id));
            }
        }
    }
    let found = one_row(found);
    let mut cards: Vec<(i64, f64)> = Vec::new();
    for (x, _, _, id) in found {
        if !cards.iter().any(|(c, _)| *c == id) {
            cards.push((id, x));
        }
    }
    cards.truncate(4);
    cards
}

/// HEARTSTEEL's band members whose sticker can sit on an augment card (engine STICKERS).
const STICKER_MEMBERS: [(&str, &str); 6] = [
    ("aphelios", "Aphelios"),
    ("ezreal", "Ezreal"),
    ("kayn", "Kayn"),
    ("ksante", "K'Sante"),
    ("sett", "Sett"),
    ("yone", "Yone"),
];

/// HEARTSTEEL stickers on the cards on offer: a card's last line names the member and the bonus ("Sett: 30 Health per
/// Level", NicoPC 2026-12-11). Each such line goes to the card whose centre is nearest, within half the card spacing.
pub fn stickers(lines: &[Line], cards: &[(i64, f64)]) -> Vec<(i64, &'static str)> {
    let spacing = cards.windows(2).map(|p| (p[1].1 - p[0].1).abs()).fold(f64::MAX, f64::min);
    let reach = if spacing == f64::MAX { 200.0 } else { spacing / 2.0 };
    let mut out: Vec<(i64, &'static str)> = Vec::new();
    for l in lines {
        let Some((head, _)) = l.text.split_once(':') else { continue };
        let head = norm(head);
        let Some((_, member)) = STICKER_MEMBERS.iter().find(|(k, _)| head == *k) else { continue };
        let cx = l.x + l.w / 2.0;
        if let Some((id, _)) = cards
            .iter()
            .map(|(id, x)| (*id, (x - cx).abs()))
            .filter(|(_, d)| *d <= reach)
            .min_by(|a, b| a.1.total_cmp(&b.1))
        {
            if !out.iter().any(|(i, _)| *i == id) {
                out.push((id, member));
            }
        }
    }
    out
}

/// Whether cards sit evenly across the screen: the widest gap between neighbours is at most 1.15 times the narrowest.
pub fn evenly_spaced(cards: &[(i64, f64)]) -> bool {
    let gaps: Vec<f64> = cards.windows(2).map(|p| (p[1].1 - p[0].1).abs()).collect();
    let (lo, hi) = gaps.iter().fold((f64::MAX, 0.0f64), |(lo, hi), g| (lo.min(*g), hi.max(*g)));
    lo > 0.0 && hi <= lo * 1.15
}

/// Four cards are a real offer only when they're evenly spaced, as Maestro's four are (PC app 1.26.26): text
/// beside the cards can read as a fourth. Uneven fours keep the three that are evenly spaced, if one set is;
/// otherwise the read counts as no offer.
pub fn check_four(cards: Vec<(i64, f64)>) -> Vec<(i64, f64)> {
    if cards.len() != 4 || evenly_spaced(&cards) {
        return cards;
    }
    let threes: Vec<Vec<(i64, f64)>> = (0..4)
        .map(|skip| cards.iter().enumerate().filter(|(i, _)| *i != skip).map(|(_, c)| *c).collect::<Vec<_>>())
        .filter(|three| evenly_spaced(three))
        .collect();
    if threes.len() == 1 {
        threes.into_iter().next().unwrap()
    } else {
        Vec::new()
    }
}

/// Card titles sit side by side on one row (PC app 1.26.28): only the names in the biggest row are kept, so a list
/// read off another window (the companion, a browser, a chat app), stacked one name under another, is dropped.
/// Names count as one row when their tops are within a line height of each other. Left to right on return.
fn one_row(found: Vec<(f64, f64, f64, i64)>) -> Vec<(f64, f64, f64, i64)> {
    let mut best: Vec<(f64, f64, f64, i64)> = Vec::new();
    for a in &found {
        let row: Vec<_> = found.iter().filter(|b| (b.1 - a.1).abs() <= a.2.max(b.2)).copied().collect();
        if row.len() > best.len() {
            best = row;
        }
    }
    best.sort_by(|a, b| a.0.total_cmp(&b.0));
    best
}

/// The card a click across at `x` landed on: the nearest card centre, if the click is within half the gap between
/// cards of it (a click between or beside the cards, or on the reroll button's row below, is none of them).
#[cfg(test)] // clicks map to cards in the shared tracker now (crates/augtrack)
pub fn card_at(cards: &[(i64, f64)], x: f64) -> Option<i64> {
    if cards.len() < 2 {
        return None;
    }
    let gap = cards.windows(2).map(|p| (p[1].1 - p[0].1).abs()).fold(f64::MAX, f64::min);
    cards
        .iter()
        .map(|(id, cx)| (*id, (x - cx).abs()))
        .filter(|(_, d)| *d <= gap / 2.0)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(id, _)| id)
}

/// The band of the game's window that holds the cards' titles: the middle 80% across, from 33% to 52% down (titles
/// sit about 41% down). Only that band: on purple prismatic cards Windows' text recognition finds no text at all in
/// the whole card face, but reads every title in this band (NicoPC captures 2026-12-03: Mel's Fey Magic / Archmage /
/// Glass Cannon and Akali's Totentanz / Transmute: Chaos / Triggered Inferno read 0/3 before, 3/3 here; silver and
/// gold cards 3/3 both ways; bands 30-55% and 36-47% read 3/3 too). A smaller picture is also less work in game.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn card_area(left: i32, top: i32, width: i32, height: i32) -> (i32, i32, i32, i32) {
    (left + width / 10, top + height * 33 / 100, width * 8 / 10, height * 19 / 100)
}

/// The top strip of the game's window: the start-of-game announcement (top left, "Bit Rush Riven") and the
/// headliner's own HUD panel (top right, K/DA's "COLLECT ALL CARDS"; NicoPC 2026-11-28).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn hud_area(left: i32, top: i32, width: i32, height: i32) -> (i32, i32, i32, i32) {
    (left, top, width, height * 27 / 100)
}

/// Text lines in the HUD strip (hud_area), for the headliner (headliner.rs). None while League is minimized.
pub fn read_hud() -> Option<Vec<Line>> {
    #[cfg(windows)]
    return win::read_hud();
    #[cfg(not(windows))]
    None
}

/// The six HUD augment slots (hud.rs), each as the vector it is compared as. None while League is minimized.
pub fn hud_slots() -> Option<Vec<Vec<f32>>> {
    #[cfg(windows)]
    return win::hud_slots();
    #[cfg(not(windows))]
    None
}

/// The buff bar's Stat Anvil icon and its count (anvilbar.rs). None while League is minimized.
pub fn anvil_bar() -> Option<crate::anvilbar::Bar> {
    #[cfg(windows)]
    return win::anvil_bar();
    #[cfg(not(windows))]
    None
}

/// Text lines where an augment's tooltip can open (tooltip.rs). None while League is minimized.
pub fn read_tooltip() -> Option<Vec<Line>> {
    #[cfg(windows)]
    return win::read_tooltip();
    #[cfg(not(windows))]
    None
}

/// The app gives way to a running game (below-normal priority), or stops doing so.
pub fn give_way(_on: bool) {
    #[cfg(windows)]
    win::give_way(_on);
}

/// The calling thread keeps normal priority while the app gives way: the click watcher.
pub fn keep_pace() {
    #[cfg(windows)]
    win::keep_pace();
}

/// Screen copies since last asked: how many, their total and longest time in microseconds, for the owner's input log.
pub fn copies() -> (u32, u64, u64) {
    #[cfg(windows)]
    return win::copies();
    #[cfg(not(windows))]
    (0, 0, 0)
}

/// Later rounds' rarity read off the Tab scoreboard's augment cells by colour (tabtiers.rs): one small copy of each
/// side's cells. Call it while Tab is held. None while League is minimized.
pub fn tab_rounds() -> Option<[&'static str; 4]> {
    #[cfg(windows)]
    return win::tab_rounds();
    #[cfg(not(windows))]
    None
}

/// The Tab key is down (the scoreboard is up). Only that key's state is asked for.
pub fn tab_held() -> bool {
    #[cfg(windows)]
    return win::tab_held();
    #[cfg(not(windows))]
    false
}

/// Halves a BGRA picture (each pixel the average of four), for screens wider than the recognizer reads well.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn halve(px: &[u8], w: usize, h: usize) -> (Vec<u8>, usize, usize) {
    let (nw, nh) = (w / 2, h / 2);
    let mut out = vec![0u8; nw * nh * 4];
    for y in 0..nh {
        for x in 0..nw {
            for c in 0..4 {
                let at = |dx: usize, dy: usize| u32::from(px[((2 * y + dy) * w + 2 * x + dx) * 4 + c]);
                out[(y * nw + x) * 4 + c] = ((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4) as u8;
            }
        }
    }
    (out, nw, nh)
}

/// An all-dark copy: the game is in exclusive Fullscreen (or still loading), so there's nothing to read.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn is_blank(px: &[u8]) -> bool {
    px.as_chunks::<4>().0.iter().step_by(97).all(|p| p[0] < 12 && p[1] < 12 && p[2] < 12)
}

/// Where League's game window is on screen: (left, top, width, height) of its picture, if it's open.
#[cfg(windows)]
pub fn game_window() -> Option<(i32, i32, i32, i32)> {
    win::game_window()
}

#[cfg(not(windows))]
pub fn game_window() -> Option<(i32, i32, i32, i32)> {
    None
}

/// Whether League's game window is the one in front (PC app 1.26.24). Cards are read, and clicks counted, only
/// then, so another window over the game (the companion, a browser) is never read as cards or taken as a pick.
#[cfg(windows)]
pub fn league_in_front() -> bool {
    win::league_in_front()
}

#[cfg(not(windows))]
pub fn league_in_front() -> bool {
    true
}

/// Reads the text in the card area of League's window. None when there's no game window to read, or another
/// window is in front of it.
pub fn read_screen() -> Option<Vec<Line>> {
    #[cfg(debug_assertions)]
    if let Some(lines) = fake_screen() {
        return Some(lines);
    }
    #[cfg(windows)]
    return win::read_screen();
    #[cfg(not(windows))]
    None
}

/// Debug builds only, for a test game: DEEPARAM_FAKE_SCREEN names a JSON file of [text, x] pairs, read each time
/// (an empty list or a missing file means no offer on screen).
#[cfg(debug_assertions)]
fn fake_screen() -> Option<Vec<Line>> {
    let path = std::env::var("DEEPARAM_FAKE_SCREEN").ok()?;
    let rows: Vec<(String, f64)> =
        std::fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    Some(rows.into_iter().map(|(text, x)| Line { text, x, y: 200.0, w: 180.0, h: 24.0 }).collect())
}

/// The left mouse button and where the pointer is on screen: read-only input state, the way any app can ask Windows
/// for it (nothing is hooked or sent to the game). Used while an offer is up, to see which card the player clicked,
/// so the companion learns the pick without a tap (Nico 2026-11-24: no taps in game). Gives (down now, pressed since
/// the last call, x, y): the second catches a click between two samples (augtrack::Button). Only the click watcher
/// may call it, since asking takes that bit; anything else that only needs the pointer uses `pointer_at`.
///
/// That bit is shared by every program that asks, so a quick click another program asked about first was lost: the
/// reader started beside the app polls the same button (Senna 2026-12-09, round 2: the reader logged the pick on Urf's
/// Champion, the app saw no click and the round stayed unknown; 13 of 18 unknown rounds since Dec 6 had no pick click
/// logged). Windows' raw input (the same input API games and OBS read, not a hook) also counts every press, to this
/// process alone, so "pressed since" no longer depends on who asked first.
#[cfg(windows)]
pub fn mouse() -> Option<(bool, bool, i32, i32)> {
    win::mouse()
}

#[cfg(not(windows))]
pub fn mouse() -> Option<(bool, bool, i32, i32)> {
    None
}

/// Where the pointer is on screen, without asking about the button.
#[cfg(windows)]
pub fn pointer_at() -> Option<(i32, i32)> {
    win::pointer_at()
}

#[cfg(not(windows))]
pub fn pointer_at() -> Option<(i32, i32)> {
    None
}

/// The screen point is on League's window, with nothing over it there. A click there lands in League even while
/// another window is active: the click that brings League back from the companion is also the pick (Fiora
/// 2026-11-27 in the owner's old app: rounds 2-4 closed with no click seen while only the active window counted).
#[cfg(windows)]
pub fn point_on_league(x: i32, y: i32) -> bool {
    win::point_on_league(x, y)
}

#[cfg(not(windows))]
pub fn point_on_league(_x: i32, _y: i32) -> bool {
    false
}

/// Owner test recording only: League's whole game window as a PNG (one per augment offer), so the screens can
/// be played back later to test augment readers (ours and others) without a live game.
#[cfg(windows)]
pub fn save_game_frame(path: &std::path::Path) -> bool {
    win::save_game_frame(path)
}

#[cfg(not(windows))]
pub fn save_game_frame(_path: &std::path::Path) -> bool {
    false
}

/// Saves a part of League's window, (left, top, width, height) in window pixels, as a PNG (owner recordings). False
/// while League is minimized.
pub fn save_window_part(path: &std::path::Path, area: (i32, i32, i32, i32)) -> bool {
    #[cfg(windows)]
    return win::save_window_part(path, area);
    #[cfg(not(windows))]
    {
        let _ = (path, area);
        false
    }
}

/// Screen reading works on Windows only (its built-in text recognition), or with a test game's fake screen.
pub fn available() -> bool {
    #[cfg(debug_assertions)]
    if std::env::var_os("DEEPARAM_FAKE_SCREEN").is_some() {
        return true;
    }
    cfg!(windows)
}

#[cfg(windows)]
mod win {
    use std::cell::RefCell;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
    use std::sync::mpsc::{sync_channel, SyncSender};
    use std::sync::{Mutex, Once, OnceLock};
    use std::time::Instant;

    use windows::{
        core::w,
        Globalization::Language,
        Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Storage::Streams::DataWriter,
        Win32::{
            Foundation::{POINT, RECT},
            Graphics::Gdi::{
                BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
                GetDIBits, ReleaseDC, SelectObject, SetBrushOrgEx, SetStretchBltMode, StretchBlt, BITMAPINFO,
                BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HALFTONE, HDC, SRCCOPY,
            },
            Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS, PW_CLIENTONLY},
            System::Threading::{
                GetCurrentProcess, GetCurrentThread, SetPriorityClass, SetThreadPriority, BELOW_NORMAL_PRIORITY_CLASS,
                NORMAL_PRIORITY_CLASS, THREAD_MODE_BACKGROUND_BEGIN, THREAD_PRIORITY_HIGHEST,
            },
            System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED},
            UI::{
                Input::{
                    GetRawInputData,
                    KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_TAB},
                    RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RIDEV_INPUTSINK,
                    RID_INPUT, RIM_TYPEMOUSE,
                },
                WindowsAndMessaging::{
                    CreateWindowExW, DispatchMessageW, FindWindowW, GetAncestor, GetClientRect, GetCursorPos,
                    GetForegroundWindow, GetMessageW, IsIconic, WindowFromPoint, GA_ROOT, HWND_MESSAGE, MSG,
                    RI_MOUSE_LEFT_BUTTON_DOWN, WINDOW_EX_STYLE, WINDOW_STYLE, WM_INPUT,
                },
            },
        },
    };

    use super::{card_area, halve, hud_area, is_blank, Line};

    /// The recognizer reads pictures up to about 2,600 pixels across; wider screens are halved first.
    const MAX_WIDTH: usize = 2000;

    thread_local! {
        static ENGINE: RefCell<Option<OcrEngine>> = const { RefCell::new(None) };
    }

    pub fn game_window() -> Option<(i32, i32, i32, i32)> {
        unsafe {
            let hwnd = FindWindowW(None, w!("League of Legends (TM) Client")).ok()?;
            if IsIconic(hwnd).as_bool() {
                return None;
            }
            let mut r = RECT::default();
            GetClientRect(hwnd, &mut r).ok()?;
            let mut at = POINT::default();
            if !ClientToScreen(hwnd, &mut at).as_bool() {
                return None;
            }
            (r.right > 0 && r.bottom > 0).then_some((at.x, at.y, r.right, r.bottom))
        }
    }

    pub fn league_in_front() -> bool {
        unsafe { FindWindowW(None, w!("League of Legends (TM) Client")).is_ok_and(|h| GetForegroundWindow() == h) }
    }

    pub fn mouse() -> Option<(bool, bool, i32, i32)> {
        RAW_START.call_once(|| {
            std::thread::spawn(raw_clicks);
        });
        unsafe {
            let mut at = POINT::default();
            GetCursorPos(&mut at).ok()?;
            // The high bit: the button is down right now. The low bit: it was pressed since the last call.
            let st = GetAsyncKeyState(i32::from(VK_LBUTTON.0)) as u16;
            // a press raw input saw since the last call, and where the pointer was then (it may have moved on)
            let raw = RAW_DOWNS.swap(0, Ordering::Relaxed) > 0;
            if raw {
                let p = RAW_AT.load(Ordering::Relaxed);
                at = POINT { x: (p >> 32) as i32, y: p as i32 };
            }
            Some((st & 0x8000 != 0, st & 1 != 0 || raw, at.x, at.y))
        }
    }

    static RAW_START: Once = Once::new();
    /// Left-button presses raw input delivered since the click watcher last asked
    static RAW_DOWNS: AtomicU32 = AtomicU32::new(0);
    /// The pointer at the newest of those presses: x in the high 32 bits, y in the low
    static RAW_AT: AtomicU64 = AtomicU64::new(0);

    /// Receives the mouse's raw input on a hidden message-only window, in the background too (RIDEV_INPUTSINK), and
    /// counts left-button presses. Reads only: nothing is hooked, blocked or sent. If any step fails the watcher keeps
    /// working on GetAsyncKeyState alone, as before.
    fn raw_clicks() {
        keep_pace();
        unsafe {
            let Ok(hwnd) = CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!("DeepARAM clicks"),
                WINDOW_STYLE::default(),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                None,
                None,
            ) else {
                return;
            };
            let mouse = RAWINPUTDEVICE { usUsagePage: 0x01, usUsage: 0x02, dwFlags: RIDEV_INPUTSINK, hwndTarget: hwnd };
            if RegisterRawInputDevices(&[mouse], size_of::<RAWINPUTDEVICE>() as u32).is_err() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == WM_INPUT {
                    let mut input = RAWINPUT::default();
                    let mut size = size_of::<RAWINPUT>() as u32;
                    let got = GetRawInputData(
                        HRAWINPUT(msg.lParam.0 as _),
                        RID_INPUT,
                        Some((&raw mut input).cast()),
                        &mut size,
                        size_of::<RAWINPUTHEADER>() as u32,
                    );
                    if got != u32::MAX
                        && input.header.dwType == RIM_TYPEMOUSE.0
                        && u32::from(input.data.mouse.Anonymous.Anonymous.usButtonFlags) & RI_MOUSE_LEFT_BUTTON_DOWN
                            != 0
                    {
                        let mut at = POINT::default();
                        if GetCursorPos(&mut at).is_ok() {
                            RAW_AT.store((u64::from(at.x as u32) << 32) | u64::from(at.y as u32), Ordering::Relaxed);
                        }
                        RAW_DOWNS.fetch_add(1, Ordering::Relaxed);
                    }
                }
                DispatchMessageW(&msg);
            }
        }
    }

    pub fn tab_held() -> bool {
        unsafe { GetAsyncKeyState(i32::from(VK_TAB.0)) as u16 & 0x8000 != 0 }
    }

    pub fn pointer_at() -> Option<(i32, i32)> {
        unsafe {
            let mut at = POINT::default();
            GetCursorPos(&mut at).ok()?;
            Some((at.x, at.y))
        }
    }

    pub fn point_on_league(x: i32, y: i32) -> bool {
        unsafe {
            let Ok(league) = FindWindowW(None, w!("League of Legends (TM) Client")) else {
                return false;
            };
            let under = WindowFromPoint(POINT { x, y });
            !under.is_invalid() && (under == league || GetAncestor(under, GA_ROOT) == league)
        }
    }

    /// Copies a part of the screen as top-down BGRA pixels, as a screenshot does, scaled to `w` x `h` during the
    /// copy (Windows' own smooth scaling, so no pass over the pixels afterwards).
    /// PrintWindow's flag to have the window draw its DirectX content too (PW_RENDERFULLCONTENT, Windows 8.1+).
    const PW_RENDERFULLCONTENT: u32 = 2;

    /// League's whole client area drawn by League itself (PrintWindow), into a memory picture, for reads while League
    /// is covered or in the background (Nico 12-10: he picks, alt-tabs to the companion, and the cards weren't read
    /// yet). It's League's own pixels whatever is in front, as the native readers' PrintWindow fallback (about 58 of
    /// 60 reads covered in the old app's log). Returns the DC and bitmap with the client's screen origin.
    unsafe fn print_league(screen: HDC) -> Option<(HDC, windows::Win32::Graphics::Gdi::HBITMAP, i32, i32)> {
        let hwnd = FindWindowW(None, w!("League of Legends (TM) Client")).ok()?;
        if IsIconic(hwnd).as_bool() {
            return None;
        }
        let mut r = RECT::default();
        GetClientRect(hwnd, &mut r).ok()?;
        let mut at = POINT::default();
        if !ClientToScreen(hwnd, &mut at).as_bool() || r.right <= 0 || r.bottom <= 0 {
            return None;
        }
        let dc = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, r.right, r.bottom);
        let old = SelectObject(dc, bmp.into());
        let ok = PrintWindow(hwnd, dc, PRINT_WINDOW_FLAGS(PW_CLIENTONLY.0 | PW_RENDERFULLCONTENT)).as_bool();
        SelectObject(dc, old);
        if !ok {
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(dc);
            return None;
        }
        Some((dc, bmp, at.x, at.y))
    }

    fn copy(x: i32, y: i32, sw: i32, sh: i32, w: i32, h: i32) -> Option<Vec<u8>> {
        unsafe {
            let screen = GetDC(None);
            if screen.is_invalid() {
                return None;
            }
            // League in front: the screen is League, a plain copy is cheapest. Covered or behind: League draws itself.
            let printed = if league_in_front() { None } else { print_league(screen) };
            if !league_in_front() && printed.is_none() {
                ReleaseDC(None, screen);
                return None;
            }
            let (src, sx, sy) = match printed {
                Some((dc, bmp, ox, oy)) => {
                    SelectObject(dc, bmp.into());
                    (dc, x - ox, y - oy)
                }
                None => (screen, x, y),
            };
            let mem = CreateCompatibleDC(Some(screen));
            let bmp = CreateCompatibleBitmap(screen, w, h);
            let old = SelectObject(mem, bmp.into());
            let copied = if (sw, sh) == (w, h) {
                BitBlt(mem, 0, 0, w, h, Some(src), sx, sy, SRCCOPY).is_ok()
            } else {
                SetStretchBltMode(mem, HALFTONE);
                let _ = SetBrushOrgEx(mem, 0, 0, None);
                StretchBlt(mem, 0, 0, w, h, Some(src), sx, sy, sw, sh, SRCCOPY).as_bool()
            };
            if let Some((dc, pbmp, _, _)) = printed {
                let _ = DeleteDC(dc);
                let _ = DeleteObject(pbmp.into());
            }
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // top-down rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut px = vec![0u8; (w * h * 4) as usize];
            SelectObject(mem, old);
            let rows = if copied {
                GetDIBits(mem, bmp, 0, h as u32, Some(px.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS)
            } else {
                0
            };
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem);
            ReleaseDC(None, screen);
            (rows == h).then_some(px)
        }
    }

    pub fn save_game_frame(path: &std::path::Path) -> bool {
        let Some((x, y, w, h)) = game_window() else { return false };
        save_area(path, (x, y, w, h))
    }

    pub fn tab_rounds() -> Option<[&'static str; 4]> {
        let (gx, gy, gw, gh) = game_window()?;
        if gw < 640 {
            return None;
        }
        let mut px = Vec::new();
        for (l, t, w, h) in crate::tooltip::tab_strips(gw, gh) {
            px.push((capture(gx + l, gy + t, w, h, w, h)?, w as usize, h as usize));
        }
        let strips: Vec<crate::tabtiers::Strip> =
            px.iter().map(|(p, w, h)| crate::tabtiers::Strip { px: p, w: *w, h: *h }).collect();
        Some(crate::tabtiers::rounds(&strips, gh))
    }

    pub fn save_window_part(path: &std::path::Path, (l, t, w, h): (i32, i32, i32, i32)) -> bool {
        let Some((x, y, _, _)) = game_window() else { return false };
        save_area(path, (x + l, y + t, w, h))
    }

    fn save_area(path: &std::path::Path, (x, y, w, h): (i32, i32, i32, i32)) -> bool {
        let Some(px) = capture(x, y, w, h, w, h) else { return false };
        saver().try_send(Picture { path: path.to_owned(), px, w: w as u32, h: h as u32 }).is_ok()
    }

    /// 90 and up keeps full colour detail (no chroma subsampling), so coloured card text stays readable.
    const JPEG_QUALITY: u8 = 92;

    /// A copied picture on its way to disk.
    struct Picture {
        path: std::path::PathBuf,
        px: Vec<u8>,
        w: u32,
        h: u32,
    }

    /// One picture to its file: JPEG for a .jpg name, else PNG.
    fn write_picture(p: &Picture) {
        if p.path.extension().is_some_and(|e| e == "jpg") {
            let (Ok(w), Ok(h)) = (u16::try_from(p.w), u16::try_from(p.h)) else { return };
            if let Ok(enc) = jpeg_encoder::Encoder::new_file(&p.path, JPEG_QUALITY) {
                let _ = enc.encode(&p.px, w, h, jpeg_encoder::ColorType::Bgra);
            }
            return;
        }
        let rgb: Vec<u8> = p.px.as_chunks::<4>().0.iter().flat_map(|c| [c[2], c[1], c[0]]).collect();
        let Ok(file) = std::fs::File::create(&p.path) else { return };
        let mut enc = png::Encoder::new(std::io::BufWriter::new(file), p.w, p.h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.set_compression(png::Compression::Fast);
        let _ = enc.write_header().and_then(|mut wr| wr.write_image_data(&rgb));
    }

    #[cfg(test)]
    mod picture_tests {
        use super::*;

        #[test]
        fn a_picture_is_saved_as_its_name_says() {
            let dir = std::env::temp_dir().join(format!("deeparam-pictures-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            for (name, magic) in [("1-partial.jpg", &[0xFF, 0xD8, 0xFF][..]), ("1-tab-left.png", &b"\x89PNG"[..])] {
                let path = dir.join(name);
                write_picture(&Picture { path: path.clone(), px: vec![128; 30 * 20 * 4], w: 30, h: 20 });
                assert!(std::fs::read(&path).unwrap().starts_with(magic), "{name}");
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    /// The thread that writes the owner's recordings, at Windows' background priority (processor, disk and memory), so
    /// packing a full-screen picture never competes with the game or holds up the reader that asked for it. At most four
    /// wait; one more is dropped, and its log line says no picture. A .jpg name is saved as JPEG (full screens: about a
    /// quarter of the PNG's size, at a quality that keeps card text sharp), anything else as PNG (the small icon crops,
    /// which are matched pixel by pixel).
    fn saver() -> &'static SyncSender<Picture> {
        static SAVER: OnceLock<SyncSender<Picture>> = OnceLock::new();
        SAVER.get_or_init(|| {
            let (tx, rx) = sync_channel::<Picture>(4);
            std::thread::spawn(move || {
                unsafe {
                    let _ = SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN);
                }
                for p in rx {
                    write_picture(&p);
                }
            });
            tx
        })
    }

    /// While a game runs the whole app gives way to it (below-normal priority: the text recognition runs on Windows' own
    /// threads, so a thread's priority wouldn't cover it). The click watcher keeps normal priority (keep_pace).
    pub fn give_way(on: bool) {
        unsafe {
            let class = if on { BELOW_NORMAL_PRIORITY_CLASS } else { NORMAL_PRIORITY_CLASS };
            let _ = SetPriorityClass(GetCurrentProcess(), class);
        }
    }

    /// For a thread that samples the mouse: two steps up, which is normal while the app is below normal, so no click
    /// is missed when the processor is busy.
    pub fn keep_pace() {
        unsafe {
            let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        }
    }

    /// Screen copies since last asked: how many, their total and longest time in microseconds.
    static COPIES: Mutex<(u32, u64, u64)> = Mutex::new((0, 0, 0));

    pub fn copies() -> (u32, u64, u64) {
        std::mem::take(&mut *COPIES.lock().unwrap_or_else(|e| e.into_inner()))
    }

    fn capture(x: i32, y: i32, sw: i32, sh: i32, w: i32, h: i32) -> Option<Vec<u8>> {
        let from = Instant::now();
        let px = copy(x, y, sw, sh, w, h);
        let us = from.elapsed().as_micros() as u64;
        let mut c = COPIES.lock().unwrap_or_else(|e| e.into_inner());
        *c = (c.0 + 1, c.1 + us, c.2.max(us));
        px
    }

    fn engine() -> Option<OcrEngine> {
        ENGINE.with(|e| {
            if e.borrow().is_none() {
                unsafe {
                    let _ = RoInitialize(RO_INIT_MULTITHREADED);
                }
                // The site's augment names are English, so English text recognition first.
                let made = Language::CreateLanguage(&"en-US".into())
                    .and_then(|l| OcrEngine::TryCreateFromLanguage(&l))
                    .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
                    .ok();
                *e.borrow_mut() = made;
            }
            e.borrow().clone()
        })
    }

    pub fn read_screen() -> Option<Vec<Line>> {
        let (gx, gy, gw, gh) = game_window()?;
        read_area(card_area(gx, gy, gw, gh))
    }

    pub fn read_hud() -> Option<Vec<Line>> {
        let (gx, gy, gw, gh) = game_window()?;
        read_area(hud_area(gx, gy, gw, gh))
    }

    pub fn read_tooltip() -> Option<Vec<Line>> {
        let (gx, gy, gw, gh) = game_window()?;
        let (l, t, w, h) = crate::tooltip::area(gw, gh);
        read_area((gx + l, gy + t, w, h))
    }

    pub fn hud_slots() -> Option<Vec<Vec<f32>>> {
        let (gx, gy, gw, gh) = game_window()?;
        if gw < 640 {
            return None;
        }
        // One copy around all six slots, cut up afterwards. It was a copy per slot, and each copy waits for the graphics
        // card (with League covered, each one made League draw itself again), every 6 s for 90 s after a round.
        let (bl, bt, bw, bh) = crate::hud::slots_box(gw, gh);
        // an all-dark copy (exclusive Fullscreen) just reads as empty slots
        let px = capture(gx + bl, gy + bt, bw, bh, bw, bh)?;
        let thumb = |k| {
            let (l, t, s) = crate::hud::slot_square(gw, gh, k);
            let slot = crate::hud::cut(&px, bw as usize, (l - bl) as usize, (t - bt) as usize, s as usize);
            crate::hud::thumb(&slot, s as usize)
        };
        Some((0..6).map(thumb).collect())
    }

    pub fn anvil_bar() -> Option<crate::anvilbar::Bar> {
        use crate::anvilbar;
        let (gx, gy, gw, gh) = game_window()?;
        if gw < 640 {
            return None;
        }
        let (l, t, w, h) = anvilbar::strip_area(gw, gh);
        let b = anvilbar::cell(gw);
        let (pw, ph) = ((f64::from(w) / b).round() as i32, (f64::from(h) / b).round() as i32);
        let px = capture(gx + l, gy + t, w, h, pw, ph)?;
        let Some((_, i, j)) = anvilbar::find(&px, pw as usize, ph as usize) else {
            return Some(anvilbar::Bar::default());
        };
        let (left, top) = (l + (i as f64 * b).round() as i32, t + (j as f64 * b).round() as i32);
        let (dx, dy, dw, dh) = anvilbar::digit_box(gw, left, top);
        // four times enlarged: the recognizer skips characters under about 40 pixels tall
        let (sw, sh) = (dw * 4, dh * 4);
        let text = capture(gx + dx, gy + dy, dw, dh, sw, sh)
            .and_then(|px| {
                let (ink, iw, ih) = anvilbar::ink(&px, sw as usize, sh as usize);
                ocr_text(&ink, iw, ih)
            })
            .unwrap_or_default();
        Some(anvilbar::Bar { seen: true, count: anvilbar::count_from(&text), text })
    }

    /// All the text the recognizer finds in a BGRA picture.
    fn ocr_text(px: &[u8], w: usize, h: usize) -> Option<String> {
        let engine = engine()?;
        let writer = DataWriter::new().ok()?;
        writer.WriteBytes(px).ok()?;
        let buffer = writer.DetachBuffer().ok()?;
        let bitmap =
            SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Bgra8, w as i32, h as i32).ok()?;
        let result = engine.RecognizeAsync(&bitmap).ok()?.join().ok()?;
        Some(result.Text().ok()?.to_string())
    }

    fn read_area((x, y, w, h): (i32, i32, i32, i32)) -> Option<Vec<Line>> {
        if w < 64 || h < 64 {
            return None;
        }
        // Wide screens are halved as they're copied (cheap); halving after the copy is the fallback.
        let (mut pw, mut ph) = (w, h);
        while pw as usize > MAX_WIDTH {
            (pw, ph) = (pw / 2, ph / 2);
        }
        let (mut px, mut pw, mut ph) = match capture(x, y, w, h, pw, ph) {
            Some(px) => (px, pw as usize, ph as usize),
            None => (capture(x, y, w, h, w, h)?, w as usize, h as usize),
        };
        if is_blank(&px) {
            return Some(Vec::new());
        }
        while pw > MAX_WIDTH {
            (px, pw, ph) = halve(&px, pw, ph);
        }
        // The lines come back in the copied picture's pixels; screen pixels are what a click is measured in.
        let scale = w as f64 / pw as f64;
        let engine = engine()?;
        let writer = DataWriter::new().ok()?;
        writer.WriteBytes(&px).ok()?;
        let buffer = writer.DetachBuffer().ok()?;
        let bitmap =
            SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Bgra8, pw as i32, ph as i32).ok()?;
        let result = engine.RecognizeAsync(&bitmap).ok()?.join().ok()?;
        let mut lines = Vec::new();
        for line in result.Lines().ok()? {
            let text = line.Text().map(|t| t.to_string()).unwrap_or_default();
            let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
            for word in line.Words().ok()? {
                let r = word.BoundingRect().ok()?;
                x0 = x0.min(r.X as f64);
                y0 = y0.min(r.Y as f64);
                x1 = x1.max((r.X + r.Width) as f64);
                y1 = y1.max((r.Y + r.Height) as f64);
            }
            if x1 > x0 {
                lines.push(Line {
                    text,
                    x: x as f64 + x0 * scale,
                    y: y as f64 + y0 * scale,
                    w: (x1 - x0) * scale,
                    h: (y1 - y0) * scale,
                });
            }
        }
        Some(lines)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn names() -> Vec<(i64, String)> {
        names_from(&json!({"augments": {
            "1011": ["Can't Touch This", "prismatic"],
            "1018": ["Courage of the Colossus", "prismatic"],
            "1022": ["Deft", "silver"],
            "1007": ["Blunt Force", "silver"],
            "1100": ["Ethereal Weapon", "gold"],
            "1101": ["Mystic Punch", "gold"],
        }}))
    }

    #[test]
    fn pentakill_empower_cards_read_as_their_ids() {
        // NicoPC 2026-12-11: Empower screens at levels 3 and 18 were saved unread ("partial")
        let lines = [line("HEAVY", 600.0, 450.0), line("POWER", 900.0, 450.0), line("THRASH", 1200.0, 450.0)];
        assert_eq!(match_offer(&lines, &names()), vec![3170, 3171, 3172]);
    }

    #[test]
    fn a_heartsteel_sticker_line_goes_to_its_card() {
        // NicoPC 2026-12-11 (game 5695235303): "Sett: 30 Health per Level" under Mystic Punch, the third card
        let cards = [(1011, 590.0), (1022, 990.0), (1101, 1390.0)];
        let lines =
            [line("Sett: 30 Health per Level", 1300.0, 700.0), line("QUEST: Possess Sunfire Aegis", 500.0, 680.0)];
        assert_eq!(stickers(&lines, &cards), vec![(1101, "Sett")]);
        assert!(stickers(&[line("Settle: nothing", 1300.0, 700.0)], &cards).is_empty());
    }

    #[test]
    fn augments_with_no_stats_still_read_as_cards() {
        // NicoPC 2026-12-11 (Akali 5696533409): King Me was on screen, read right, and left out of the offer
        let mut n = names();
        let all = serde_json::json!({"augments": {"1337": "King Me", "37": "King Me", "9": "Buff Buddies", "1100": "Ethereal Weapon", "1424": "???"}});
        add_unscored(&mut n, &all);
        assert!(n.contains(&(1337, "kingme".into())));
        assert!(!n.iter().any(|(i, _)| *i == 9 || *i == 37 || *i == 1424));
        assert_eq!(n.iter().filter(|(_, m)| m == "etherealweapon").count(), 1);
        let lines =
            [line("King Me", 550.0, 484.0), line("Ethereal Weapon", 960.0, 484.0), line("Mystic Punch", 1370.0, 484.0)];
        assert_eq!(match_offer(&lines, &n), vec![1337, 1100, 1101]);
    }

    fn line(text: &str, x: f64, y: f64) -> Line {
        Line { text: text.into(), x, y, w: 180.0, h: 24.0 }
    }

    #[test]
    fn a_list_from_another_window_is_dropped() {
        // Three real cards on one row, plus a list of names stacked down the side (the companion, Chrome, Discord).
        let lines = vec![
            line("Can't Touch This", 100.0, 200.0),
            line("Ethereal Weapon", 500.0, 205.0),
            line("Mystic Punch", 900.0, 198.0),
            line("Deft", 1300.0, 400.0),
            line("Blunt Force", 1300.0, 440.0),
        ];
        assert_eq!(match_offer(&lines, &names()), vec![1011, 1100, 1101]);
        // A list alone never makes an offer of more than one name.
        let list =
            vec![line("Deft", 1300.0, 400.0), line("Blunt Force", 1300.0, 440.0), line("Mystic Punch", 1300.0, 480.0)];
        assert!(match_offer(&list, &names()).len() <= 1);
    }

    #[test]
    fn four_cards_must_be_evenly_spaced() {
        let even = vec![(1, 100.0), (2, 400.0), (3, 700.0), (4, 1000.0)];
        assert_eq!(check_four(even.clone()), even);
        // A stray fourth beside three even cards: the three stay.
        assert_eq!(
            check_four(vec![(9, 0.0), (1, 400.0), (2, 700.0), (3, 1000.0)]),
            vec![(1, 400.0), (2, 700.0), (3, 1000.0)]
        );
        // No even set: no offer.
        assert!(check_four(vec![(1, 100.0), (2, 150.0), (3, 700.0), (4, 1000.0)]).is_empty());
        // Three cards are never touched.
        assert_eq!(check_four(vec![(1, 100.0), (2, 150.0), (3, 900.0)]).len(), 3);
    }

    #[test]
    fn reads_three_cards_left_to_right() {
        let lines = vec![
            line("Mystic Punch", 900.0, 200.0),
            line("Your abilities heal you", 880.0, 300.0),
            line("Can’t Touch This", 100.0, 200.0),
            line("Ethereal Weapom", 500.0, 200.0), // one letter misread
        ];
        assert_eq!(match_offer(&lines, &names()), vec![1011, 1100, 1101]);
    }

    #[test]
    fn joins_a_title_wrapped_onto_two_lines() {
        let lines =
            vec![line("Courage of the", 100.0, 200.0), line("Colossus", 100.0, 226.0), line("Deft", 500.0, 200.0)];
        assert_eq!(match_offer(&lines, &names()), vec![1018, 1022]);
    }

    #[test]
    fn a_wrapped_title_stays_in_the_row_of_bottom_aligned_neighbours() {
        // in game: "Take'em Down Down" at 454 + "Down" at 485 beside one-line titles at 484 (NicoPC 12-10)
        let lines = vec![
            line("Courage of the", 100.0, 454.0),
            line("Colossus", 100.0, 485.0),
            line("Deft", 500.0, 484.0),
            line("Mystic Punch", 900.0, 484.0),
        ];
        assert_eq!(match_offer(&lines, &names()), vec![1018, 1022, 1101]);
    }

    #[test]
    fn short_names_must_match_exactly() {
        assert_eq!(match_offer(&[line("Left", 100.0, 200.0)], &names()), Vec::<i64>::new());
        assert_eq!(match_offer(&[line("DEFT", 100.0, 200.0)], &names()), vec![1022]);
    }

    #[test]
    fn descriptions_do_not_match() {
        let lines = vec![line("Gain 20% attack speed and on-hit damage", 100.0, 200.0), line("Blunt", 400.0, 200.0)];
        assert!(match_offer(&lines, &names()).is_empty());
    }

    #[test]
    fn keeps_each_cards_centre() {
        let lines = vec![line("Deft", 500.0, 200.0), line("Mystic Punch", 900.0, 200.0)];
        assert_eq!(match_offer_at(&lines, &names()), vec![(1022, 590.0), (1101, 990.0)]);
    }

    #[test]
    fn a_click_lands_on_the_nearest_card() {
        let cards = [(1, 400.0), (2, 800.0), (3, 1200.0)];
        assert_eq!(card_at(&cards, 790.0), Some(2));
        assert_eq!(card_at(&cards, 1390.0), Some(3));
        assert_eq!(card_at(&cards, 1420.0), None); // past the last card
        assert_eq!(card_at(&cards, 150.0), None);
        assert_eq!(card_at(&[(1, 400.0)], 400.0), None); // one card read isn't an offer
    }

    #[test]
    fn card_area_is_the_title_band() {
        assert_eq!(card_area(0, 0, 1920, 1080), (192, 356, 1536, 205));
        assert_eq!(card_area(0, 0, 1920, 1200), (192, 396, 1536, 228));
        assert_eq!(card_area(-2560, 0, 2560, 1440), (-2304, 475, 2048, 273));
    }

    #[test]
    fn halving_averages_pixels() {
        let px = [0, 0, 0, 255, 40, 40, 40, 255, 80, 80, 80, 255, 120, 120, 120, 255];
        let (out, w, h) = halve(&px, 2, 2);
        assert_eq!((w, h), (1, 1));
        assert_eq!(out, vec![60, 60, 60, 255]);
    }

    #[test]
    fn black_pictures_are_blank() {
        assert!(is_blank(&[0u8; 4000]));
        let mut px = vec![0u8; 4000];
        px[0] = 200;
        assert!(!is_blank(&px));
    }
}
