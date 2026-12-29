// Whether a program is running, without starting one. Looking a League client up through PowerShell costs about
// a second of processor time, so the app only does that once it knows the client is actually open.
#[cfg(windows)]
pub fn running(exe: &str) -> bool {
    let mut found = false;
    // an answer that can't be had counts as running
    !each(|name, _| {
        found = name.eq_ignore_ascii_case(exe);
        !found
    }) || found
}

/// The process ids of every program named `exe`.
#[cfg(windows)]
fn ids(exe: &str) -> Vec<u32> {
    let mut out = Vec::new();
    each(|name, id| {
        if name.eq_ignore_ascii_case(exe) {
            out.push(id);
        }
        true
    });
    out
}

/// Calls `f` with each running program's name and id until it returns false. Lists names only: no process is opened.
/// False when Windows gave no list.
#[cfg(windows)]
fn each(mut f: impl FnMut(&str, u32) -> bool) -> bool {
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
        },
    };
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut entry).is_ok();
        while ok {
            let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            if !f(&String::from_utf16_lossy(&entry.szExeFile[..len]), entry.th32ProcessID) {
                break;
            }
            ok = Process32NextW(snap, &mut entry).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    true
}

/// Elsewhere the lookup (`ps`) is cheap, so it just runs.
#[cfg(not(windows))]
pub fn running(_exe: &str) -> bool {
    true
}

/// The background screen reader (the native shadow reader, `deeparam-overlay.exe --shadow`): off since 2026-12-24.
/// It was the trial run of the on-screen overlay Nico cancelled on 2026-12-10, and read the same screens as this app a
/// second time in every game, marking fewer picks (since 2026-12-16 it missed 21 of 213, this app 1). Its one output
/// still in use, the game's stat sheets for the after-game stat check, now comes from this app (ingame.rs `sheet`).
/// To turn it back on, put an empty file named `reader-on` in its folder and restart the app; the nightly rebuild
/// (DeepARAM-PC tools/shadow-autobuild.ps1) follows the same file.
///
/// Off: a copy still running from an earlier start is ended. On: it starts with the app, so DeepARAM is one app with
/// one startup entry (Nico 2026-12-10); it keeps itself to one copy (a named mutex). No window, no tray icon.
#[cfg(windows)]
pub fn start_reader() {
    use std::os::windows::process::CommandExt;
    const EXE: &str = "deeparam-overlay.exe";
    let Some(local) = std::env::var_os("LOCALAPPDATA") else { return };
    let dir = std::path::Path::new(&local).join(r"DeepARAM\native-shadow");
    let exe = dir.join(EXE);
    if !exe.is_file() {
        return;
    }
    if !dir.join(READER_ON).exists() {
        end(EXE, &exe);
        return;
    }
    if running(EXE) {
        return;
    }
    // detached, no console window, below normal priority
    const FLAGS: u32 = 0x0000_0008 | 0x0800_0000 | 0x0000_4000;
    let _ = std::process::Command::new(&exe).arg("--shadow").creation_flags(FLAGS).spawn();
}

/// The file in the reader's folder that turns it on.
#[cfg(windows)]
const READER_ON: &str = "reader-on";

/// Ends the programs named `exe` that run from exactly `path`; one with the same name from another folder is left
/// alone. The reader writes its logs line by line, so nothing is lost.
#[cfg(windows)]
fn end(exe: &str, path: &std::path::Path) {
    use windows::{
        core::PWSTR,
        Win32::{
            Foundation::CloseHandle,
            System::Threading::{
                OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
            },
        },
    };
    let path = path.to_string_lossy();
    for id in ids(exe) {
        unsafe {
            let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, false, id) else { continue };
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let named = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
            if named && String::from_utf16_lossy(&buf[..len as usize]).eq_ignore_ascii_case(&path) {
                let _ = TerminateProcess(p, 0);
            }
            let _ = CloseHandle(p);
        }
    }
}

#[cfg(not(windows))]
pub fn start_reader() {}

/// One program at one moment: its process id, the id of the one that started it, start time, processor time so far (both in 100 ns), page reads from disk
/// so far, and name.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(windows), allow(dead_code))]
struct Load {
    id: u32,
    parent: u32,
    born: i64,
    cpu: i64,
    faults: u32,
    name: String,
}

/// The whole PC's processor use in percent, then its busiest programs: (name, percent of the whole PC, page reads from
/// disk), then this app's own share in percent, with everything it started (its windows run in Microsoft's WebView2
/// programs, which any other app can use too).
pub type Busy = (f64, Vec<(String, f64, u32)>, f64);

/// The processes of `me` and everything it started, and those started in turn. A process id can be used again, so a
/// parent only counts when it's older than the child.
#[cfg_attr(not(windows), allow(dead_code))]
fn family(all: &[Load], me: u32) -> std::collections::HashSet<u32> {
    let born: std::collections::HashMap<u32, i64> = all.iter().map(|l| (l.id, l.born)).collect();
    let mut own = std::collections::HashSet::from([me]);
    loop {
        let n = own.len();
        own.extend(
            all.iter()
                .filter(|l| own.contains(&l.parent) && born.get(&l.parent).is_some_and(|b| *b <= l.born))
                .map(|l| l.id)
                .collect::<Vec<_>>(),
        );
        if own.len() == n {
            return own;
        }
    }
}

/// The programs that used the most processor between two looks, `secs` apart on `cores` cores: the whole PC's load in
/// percent, then up to four programs as (name, percent of the whole PC, page reads from disk), busiest first, from 1%
/// up. A program that started in between counts from its start; programs sharing a name are added up. Last, the share
/// of the app itself, process `me`, however small.
#[cfg_attr(not(windows), allow(dead_code))]
fn busiest(before: &[Load], after: &[Load], secs: f64, cores: usize, me: u32) -> Busy {
    let old: std::collections::HashMap<(u32, i64), &Load> = before.iter().map(|l| ((l.id, l.born), l)).collect();
    let mut by_name: std::collections::HashMap<&str, (i64, u32)> = std::collections::HashMap::new();
    let (own, mut ours) = (family(after, me), 0);
    // id 0 is Windows' idle time, not a program
    for l in after.iter().filter(|l| l.id != 0) {
        let (cpu, faults) = old.get(&(l.id, l.born)).map_or((0, 0), |o| (o.cpu, o.faults));
        let used = (l.cpu - cpu).max(0);
        if own.contains(&l.id) {
            ours += used;
        }
        let sum = by_name.entry(&l.name).or_default();
        sum.0 += used;
        sum.1 = sum.1.saturating_add(l.faults.wrapping_sub(faults));
    }
    let share = |cpu: i64| (cpu as f64 / 1e5 / secs / cores.max(1) as f64 * 10.0).round() / 10.0;
    let total = share(by_name.values().map(|v| v.0).sum());
    let mut top: Vec<_> = by_name.into_iter().map(|(n, (cpu, f))| (n.to_owned(), share(cpu), f)).collect();
    top.retain(|t| t.1 >= 1.0);
    top.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    top.truncate(4);
    (total, top, share(ours))
}

/// What kept the processor busy since the last call, for the owner's in-game log (Nico 2026-12-28: "Game stuttering.
/// Could it be DeepARAM?": the log had no way to tell this app from Windows Defender or anything else). One question
/// to Windows, the one Task Manager asks: names and counters only, no program is opened. None on the first call of a
/// game, and when Windows gave no answer.
#[cfg(windows)]
pub fn busy() -> Option<Busy> {
    use std::{sync::Mutex, time::Instant};
    static LAST: Mutex<Option<(Instant, Vec<Load>)>> = Mutex::new(None);
    let now = loads()?;
    let at = Instant::now();
    let before = LAST.lock().unwrap().replace((at, now.clone()));
    let (was, old) = before?;
    let secs = at.duration_since(was).as_secs_f64();
    // a look from before the game says nothing about it
    if !(1.0..60.0).contains(&secs) {
        return None;
    }
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    Some(busiest(&old, &now, secs, cores, std::process::id()))
}

#[cfg(not(windows))]
pub fn busy() -> Option<Busy> {
    None
}

/// Every running program's counters.
#[cfg(windows)]
fn loads() -> Option<Vec<Load>> {
    use windows::Wdk::System::SystemInformation::{NtQuerySystemInformation, SystemProcessInformation};
    // u64s, so the records in it are aligned
    let mut buf = vec![0u64; 128 * 1024];
    for _ in 0..4 {
        let size = buf.len() * 8;
        let mut need = 0u32;
        let got = unsafe {
            NtQuerySystemInformation(SystemProcessInformation, buf.as_mut_ptr().cast(), size as u32, &mut need)
        };
        if got.is_ok() {
            let bytes = unsafe { std::slice::from_raw_parts(buf.as_ptr().cast::<u8>(), size) };
            return Some(records(bytes));
        }
        // too small: what it asked for and some room, as programs start in between
        if need as usize <= size {
            return None;
        }
        buf = vec![0u64; need as usize / 8 + 8 * 1024];
    }
    None
}

/// Windows' list of programs (SYSTEM_PROCESS_INFORMATION records, each saying how far the next one is), 64-bit layout.
/// The name's address points into the same list; one that doesn't is left empty.
#[cfg_attr(not(windows), allow(dead_code))]
fn records(b: &[u8]) -> Vec<Load> {
    fn take<const N: usize>(b: &[u8], at: usize) -> Option<[u8; N]> {
        b.get(at..at.checked_add(N)?)?.try_into().ok()
    }
    let one = |at: usize| -> Option<(usize, Load)> {
        let next = u32::from_le_bytes(take(b, at)?) as usize;
        let long = |o: usize| Some(i64::from_le_bytes(take(b, at + o)?));
        let len = usize::from(u16::from_le_bytes(take(b, at + 56)?));
        let name = (long(64)? as usize)
            .checked_sub(b.as_ptr() as usize)
            .and_then(|s| b.get(s..s.checked_add(len)?))
            .map(|n| n.as_chunks::<2>().0.iter().map(|c| u16::from_le_bytes(*c)).collect::<Vec<_>>())
            .map_or(String::new(), |n| String::from_utf16_lossy(&n));
        let load = Load {
            id: long(80)? as u32,
            parent: long(88)? as u32,
            born: long(32)?,
            cpu: long(40)?.saturating_add(long(48)?),
            faults: u32::from_le_bytes(take(b, at + 16)?),
            name,
        };
        Some((next, load))
    };
    let (mut out, mut at) = (Vec::new(), 0);
    while let Some((next, load)) = one(at) {
        out.push(load);
        if next == 0 {
            break;
        }
        at += next;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(id: u32, born: i64, cpu_ms: i64, faults: u32, name: &str) -> Load {
        Load { id, parent: 0, born, cpu: cpu_ms * 10_000, faults, name: name.into() }
    }

    #[test]
    fn the_app_counts_what_it_started() {
        let by = |parent: u32, l: Load| Load { parent, ..l };
        let all = [
            by(20, load(10, 5, 400, 0, "deeparam.exe")),
            by(11, load(12, 7, 200, 0, "msedgewebview2.exe")),
            by(10, load(11, 6, 200, 0, "msedgewebview2.exe")),
            // another app's, one older than its "parent" (the id was used again), and the one that started this app
            by(30, load(31, 6, 9_000, 0, "msedgewebview2.exe")),
            by(10, load(40, 1, 9_000, 0, "old.exe")),
            by(1, load(20, 1, 9_000, 0, "explorer.exe")),
        ];
        assert_eq!(family(&all, 10), [10, 11, 12].into());
        assert_eq!(busiest(&[], &all, 10.0, 8, 10).2, 1.0);
        // a parent that's its own, and an app not in the list
        assert_eq!(family(&[by(5, load(5, 1, 0, 0, "x"))], 5).len(), 1);
        assert_eq!(busiest(&[], &all, 10.0, 8, 99).2, 0.0);
    }

    #[test]
    fn the_busiest_programs_come_first() {
        let before = [load(0, 0, 0, 0, ""), load(5, 1, 1000, 10, "League of Legends.exe"), load(6, 1, 0, 0, "a.exe")];
        let after = [
            load(0, 0, 70_000, 0, ""),
            load(5, 1, 11_000, 14, "League of Legends.exe"),
            // same id, another program: counted from its start
            load(6, 2, 2_000, 3, "MsMpEng.exe"),
            load(7, 3, 3_000, 0, "msedgewebview2.exe"),
            load(8, 3, 1_000, 0, "msedgewebview2.exe"),
            load(9, 3, 100, 0, "quiet.exe"),
        ];
        // 10 s on 8 cores: 80 s of processor time
        let (total, top, own) = busiest(&before, &after, 10.0, 8, 9);
        assert_eq!(own, 0.1);
        assert_eq!(total, 20.1);
        assert_eq!(
            top,
            vec![
                ("League of Legends.exe".to_string(), 12.5, 4),
                ("msedgewebview2.exe".to_string(), 5.0, 0),
                ("MsMpEng.exe".to_string(), 2.5, 3),
            ]
        );
    }

    #[test]
    fn reads_windows_list_of_programs() {
        let mut buf = vec![0u64; 64];
        let base = buf.as_ptr() as u64;
        let b = unsafe { std::slice::from_raw_parts_mut(buf.as_mut_ptr().cast::<u8>(), 512) };
        let mut put = |at: usize, v: &[u8]| b[at..at + v.len()].copy_from_slice(v);
        put(0, &256u32.to_le_bytes());
        put(256 + 16, &9u32.to_le_bytes());
        put(256 + 32, &77i64.to_le_bytes());
        put(256 + 40, &100i64.to_le_bytes());
        put(256 + 48, &50i64.to_le_bytes());
        put(256 + 56, &10u16.to_le_bytes());
        put(256 + 64, &(base + 400).to_le_bytes());
        put(256 + 80, &1234u64.to_le_bytes());
        put(256 + 88, &1000u64.to_le_bytes());
        for (k, c) in "a.exe".encode_utf16().enumerate() {
            put(400 + 2 * k, &c.to_le_bytes());
        }
        let got = records(b);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].name, "");
        assert_eq!(got[1], Load { id: 1234, parent: 1000, born: 77, cpu: 150, faults: 9, name: "a.exe".into() });
        // cut off mid-record: what fits, no panic
        assert_eq!(records(&b[..300]).len(), 1);
    }

    /// The real list on the machine that runs the tests: this test itself is in it, with a name and a start time.
    #[cfg(windows)]
    #[test]
    fn windows_answers() {
        let all = loads().expect("a list");
        let me = all.iter().find(|l| l.id == std::process::id()).expect("this program");
        assert!(me.name.to_lowercase().ends_with(".exe") && me.born > 0, "{me:?}");
    }
}
