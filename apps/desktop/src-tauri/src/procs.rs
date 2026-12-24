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
