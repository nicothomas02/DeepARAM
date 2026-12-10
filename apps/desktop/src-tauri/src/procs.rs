// Whether a program is running, without starting one. Looking a League client up through PowerShell costs about
// a second of processor time, so the app only does that once it knows the client is actually open.
#[cfg(windows)]
pub fn running(exe: &str) -> bool {
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
        },
    };
    // Lists process names only: no process is opened.
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return true };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut found = false;
        let mut ok = Process32FirstW(snap, &mut entry).is_ok();
        while ok {
            let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(exe) {
                found = true;
                break;
            }
            ok = Process32NextW(snap, &mut entry).is_ok();
        }
        let _ = CloseHandle(snap);
        found
    }
}

/// Elsewhere the lookup (`ps`) is cheap, so it just runs.
#[cfg(not(windows))]
pub fn running(_exe: &str) -> bool {
    true
}

/// The background screen reader (the native shadow reader, `deeparam-overlay.exe --shadow`), started by the app
/// so DeepARAM is one app with one startup entry (Nico 2026-12-10: "one unified app instead of split among overlay,
/// stats, etc"). It had its own Startup-folder shortcut. Only where it's installed (the owner's PC); it keeps
/// itself to one copy (a named mutex), so starting it again while it runs does nothing. No window, no tray icon.
#[cfg(windows)]
pub fn start_reader() {
    use std::os::windows::process::CommandExt;
    let Some(local) = std::env::var_os("LOCALAPPDATA") else { return };
    let exe = std::path::Path::new(&local).join(r"DeepARAM\native-shadow\deeparam-overlay.exe");
    if !exe.is_file() || running("deeparam-overlay.exe") {
        return;
    }
    // detached, no console window, below normal priority
    const FLAGS: u32 = 0x0000_0008 | 0x0800_0000 | 0x0000_4000;
    let _ = std::process::Command::new(&exe).arg("--shadow").creation_flags(FLAGS).spawn();
}

#[cfg(not(windows))]
pub fn start_reader() {}
