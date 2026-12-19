# Screen readers (overlay stage B)

What the overlay reads off League's window, and how it never gets in the way. Plan: https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg

| Part | File | Ported from | Tests |
|---|---|---|---|
| Pick tracker (offers, rerolls, picks, rounds, K/DA extra screen) | `src/tracker.cpp` | `crates/augtrack` (line for line) | `parity/`: augtrack's own 7 Rust test files compiled against the C++; `tests/tracker_faults_test.cpp`: the 300 fault cases |
| Card titles -> augments | `src/ocr_match.cpp` | `apps/desktop/src-tauri/src/augscan.rs` | `tests/ocr_match_test.cpp` (+ localized names) |
| HUD taken-augment icons | `src/hud_icons.cpp` | `hud.rs` (same `hud_thumbs.json`, embedded) | `tests/hud_icons_test.cpp` on the real captures in `hud_fixture.json` |
| Headliner | `src/headliner.cpp` | `headliner.rs` | `tests/headliner_test.cpp` |
| Threads, cadence, HUD check, Tab, recap, anvils, logs | `src/readers.cpp` | `ingame.rs` | `tests/readers_test.cpp` (4 games back to back on a scripted screen) |
| Capture, OCR, mouse (Windows) | `src/win/platform_win.cpp` | new (WGC) + `augscan.rs` (PrintWindow, screen copy, OCR) | Windows CI build; shadow games |

## Rules that keep it out of the game (Nico 2026-11-29)
- Never touches League's process: no injection, hooks, memory reads or input. Windows Graphics Capture copies the window as Windows composed it; the mouse and Tab key are only asked about (GetAsyncKeyState).
- No yellow border: WGC is used only when borderless capture is granted (Windows 11); otherwise PrintWindow.
- Captures only while a screen may be up **and** it can't cost a fight: dead, the start platform (first 90 s), a screen read up now, or the 15 s after a respawn with a round owed. Otherwise no capture session, no frame pool, no polling.
- Self-check: over 2% of the PC's CPU in a minute, or a third frame read over 50 ms within 5 minutes, and the readers go logging-only (logged as `quiet`): for the rest of the game after CPU, for 120 s after slow reads (at most 2 retries a game, logged as `resume`; Nico 2026-12-19). The end line says why rounds could go unseen: `quiet_s`, `quiet_n`, `resumed`, `row_missing_s`.
- Frames stay in memory; the logs hold ids, positions and recognized text only.

## Never gives up
Every capture or OCR failure is retried with backoff; WGC falls back to PrintWindow then a screen copy after 5 failures and is tried again every 30 s; a session with no frames for 3 s, or a new League window, is re-made; a watchdog restarts a reader stalled for 30 s. The tracker corrects itself: a reroll is never logged as a pick (low clicks mark nothing, a card flip un-marks), the HUD icon replaces a wrong mark of the same round, and the post-game list replaces everything.

## Geometry
League renders at the panel's full size whatever Windows' scaling is (XPS: 1920x1200 at 125%); only a capture app that isn't DPI aware sees 1536x960 (the old Python app's `hud.png`). The host is per-monitor-V2 aware (manifest) and the reader threads set it too. `game.cfg` is read each game (size, window mode, HUD scale); HUD icons act only at HUD scale 1.0, where they were measured.
