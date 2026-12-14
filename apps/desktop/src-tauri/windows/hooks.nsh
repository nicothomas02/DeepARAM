; NSIS installer hooks (tauri.windows.conf.json bundle > windows > nsis > installerHooks).

; After every install or update: tell Explorer to drop its cached icons. An update replaces the exe at the same path,
; so the taskbar (a pinned or Start-menu shortcut's cached icon) kept showing the old logo on a black square after
; the transparent one shipped (#1168), while the window, tray and Explorer showed the new one (Nico 2026-12-13).
!macro NSIS_HOOK_POSTINSTALL
  ; SHCNE_ASSOCCHANGED, SHCNF_FLUSH: Explorer reloads icons for every shortcut and file
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
  ; and rebuilds the per-user icon cache (Windows 10/11; harmless where missing)
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
!macroend
