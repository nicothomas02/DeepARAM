// What the readers need from the OS, behind one interface: Windows (src/win/platform_win.cpp) or a scripted fake for
// tests and replays (tests/fake_platform.h). Everything here is read only: nothing is sent to League.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "readers/ocr_match.h"

namespace readers {

struct GameWindow {
  // client area in screen pixels (physical: the process is per-monitor DPI aware)
  int x = 0, y = 0, w = 0, h = 0;
  bool in_front = false;
  bool minimized = false;
  uint64_t id = 0;  // changes when League's window is a new one (HWND value)
};

enum class Source { None, Wgc, PrintWindow, Screen, Fake };
const char* source_name(Source s);

struct Picture {
  std::vector<uint8_t> bgra;  // top-down BGRA
  int w = 0, h = 0;
  Source source = Source::None;
  double age = 0;  // seconds since the frame was composed (WGC); 0 when unknown
  // seconds of this call that weren't a frame read's own work: setting up a capture (device, session, a new size's
  // texture), its first frame, waiting for the capture lock. The 50 ms limit counts the rest.
  double waited = 0;
};

struct Settings {
  int width = 0, height = 0;  // game.cfg [General] Width/Height
  int window_mode = -1;       // 0 fullscreen, 1 windowed, 2 borderless
  double hud_scale = -1;      // [HUD] GlobalScale (0-1)
  std::string locale;         // en_US ...
  bool found = false;
};

class Platform {
 public:
  virtual ~Platform() = default;
  /// Seconds on a monotonic clock.
  virtual double now() = 0;
  virtual void sleep(double seconds) = 0;
  /// League's game window, if open.
  virtual bool game_window(GameWindow* out) = 0;
  /// A part of League's client area (client pixels), scaled to out_w x out_h (0 = same size). Tries the best source
  /// first and falls back by itself; never throws.
  virtual bool capture(int x, int y, int w, int h, int out_w, int out_h, Picture* out) = 0;
  /// Lets the capture start or stop its session (event-driven: on while a screen may be up).
  virtual void capture_wanted(bool on) = 0;
  /// Throws away the capture session so the next capture makes a new one (window changed, stall).
  virtual void capture_reset() = 0;
  /// Why the last capture() failed, in a few words (empty: no reason known).
  virtual std::string capture_note() { return {}; }
  /// Text lines in a picture, in the picture's pixels.
  virtual bool ocr(const Picture& pic, std::vector<Line>* out) = 0;
  /// Left button (down now, pressed since last ask) and the pointer, screen pixels.
  virtual bool mouse(bool* down, bool* since, int* x, int* y) = 0;
  virtual bool pointer(int* x, int* y) = 0;
  virtual bool point_on_league(int x, int y) = 0;
  /// Whether a key is held (Tab, for the scoreboard). Read only.
  virtual bool key_down(int vk) = 0;
  /// League's own settings (game.cfg, client locale).
  virtual Settings league_settings() = 0;
  /// Lowers the calling thread's priority (below normal).
  virtual void lower_priority() = 0;
  /// This process's CPU seconds so far (health line).
  virtual double cpu_seconds() = 0;
  /// Prepares the calling thread for OCR/capture (COM/WinRT apartment).
  virtual void thread_init() {}
  /// Called once when the readers start, outside a game: ask up front what the first capture would otherwise ask
  /// (Windows: whether a borderless Graphics Capture is allowed), so nothing slow runs in the first in-game read.
  /// Returns one JSON object describing what it found (empty: nothing to say).
  virtual std::string prepare() { return {}; }
  /// Appends one line to a file (UTF-8); creates folders. Never throws.
  virtual void append(const std::wstring& path, const std::string& line) = 0;
};

}  // namespace readers
