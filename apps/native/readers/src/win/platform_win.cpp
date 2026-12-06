// The readers' Windows layer: League's window, Windows Graphics Capture with GPU-side crop, PrintWindow and screen
// copy fallbacks, Windows.Media.Ocr, and read-only mouse/key state.
//
// Vanguard and Riot's rules: nothing here opens League's process, reads its memory, injects, hooks input or DirectX,
// or sends input. Windows Graphics Capture copies the window as Windows composed it (as OBS or Discord do); the mouse
// and Tab key are only asked about (GetAsyncKeyState). Frames stay in memory and are dropped after each read.
//
// No yellow capture border (Nico's screen must look unchanged): the session asks for borderless capture
// (GraphicsCaptureAccess, Windows 11) and turns the border off; where that isn't possible WGC is not used and
// PrintWindow reads League's window instead (it also works covered, about 58 of 60 reads in the old app's log).
#include <windows.h>
#include <d3d11.h>
#include <dwmapi.h>
#include <dxgi.h>
#include <psapi.h>

#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Foundation.Metadata.h>
#include <winrt/Windows.Globalization.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <winrt/Windows.Media.Ocr.h>
#include <winrt/Windows.Security.Authorization.AppCapabilityAccess.h>
#include <winrt/Windows.Storage.Streams.h>

#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <string>
#include <thread>

#include "readers/platform.h"

namespace wf = winrt::Windows::Foundation;
namespace wgc = winrt::Windows::Graphics::Capture;
namespace wdx = winrt::Windows::Graphics::DirectX;
namespace wd3d = winrt::Windows::Graphics::DirectX::Direct3D11;
namespace wimg = winrt::Windows::Graphics::Imaging;
namespace wocr = winrt::Windows::Media::Ocr;

namespace readers {

namespace {

constexpr const wchar_t* LEAGUE_WINDOW = L"League of Legends (TM) Client";

HWND league() { return FindWindowW(nullptr, LEAGUE_WINDOW); }

double qpc_seconds() {
  static LARGE_INTEGER f = [] {
    LARGE_INTEGER x;
    QueryPerformanceFrequency(&x);
    return x;
  }();
  LARGE_INTEGER c;
  QueryPerformanceCounter(&c);
  return static_cast<double>(c.QuadPart) / static_cast<double>(f.QuadPart);
}

// Box-average downscale of top-down BGRA (only for card areas wider than the recognizer reads well).
void shrink(std::vector<uint8_t>& px, int& w, int& h, int ow, int oh) {
  if (ow <= 0 || oh <= 0 || (ow == w && oh == h)) return;
  std::vector<uint8_t> out(static_cast<size_t>(ow) * oh * 4);
  for (int y = 0; y < oh; ++y) {
    int y0 = y * h / oh, y1 = std::max(y0 + 1, (y + 1) * h / oh);
    for (int x = 0; x < ow; ++x) {
      int x0 = x * w / ow, x1 = std::max(x0 + 1, (x + 1) * w / ow);
      uint32_t acc[4] = {0, 0, 0, 0}, n = 0;
      for (int yy = y0; yy < y1; ++yy)
        for (int xx = x0; xx < x1; ++xx) {
          const uint8_t* p = &px[(static_cast<size_t>(yy) * w + xx) * 4];
          for (int c = 0; c < 4; ++c) acc[c] += p[c];
          ++n;
        }
      for (int c = 0; c < 4; ++c) out[(static_cast<size_t>(y) * ow + x) * 4 + c] = static_cast<uint8_t>(acc[c] / n);
    }
  }
  px.swap(out);
  w = ow;
  h = oh;
}

// ---- Windows Graphics Capture of League's window ----
class WgcCapture {
 public:
  // Whether WGC can run here without a visible border. Asked once.
  bool usable() {
    if (checked_) return usable_;
    checked_ = true;
    try {
      supported_ = wgc::GraphicsCaptureSession::IsSupported();
      if (!supported_) return usable_ = false;
      using wf::Metadata::ApiInformation;
      border_api_ =
          ApiInformation::IsPropertyPresent(L"Windows.Graphics.Capture.GraphicsCaptureSession", L"IsBorderRequired");
      if (!border_api_) return usable_ = false;
      auto status = wgc::GraphicsCaptureAccess::RequestAccessAsync(wgc::GraphicsCaptureAccessKind::Borderless).get();
      access_ = static_cast<int>(status);
      usable_ = status == winrt::Windows::Security::Authorization::AppCapabilityAccess::AppCapabilityAccessStatus::Allowed;
    } catch (...) {
      usable_ = false;
    }
    return usable_;
  }
  // What usable() found, for the logs: IsSupported, IsBorderRequired present, RequestAccessAsync status
  // (AppCapabilityAccessStatus: 0 DeniedBySystem, 1 NotDeclaredByApp, 2 DeniedByUser, 3 UserPromptRequired, 4 Allowed;
  // -1 not asked).
  std::string report() const {
    return std::string("\"supported\":") + (supported_ ? "true" : "false") + ",\"border_api\":" +
           (border_api_ ? "true" : "false") + ",\"access\":" + std::to_string(access_) + ",\"usable\":" +
           (usable_ ? "true" : "false");
  }

  void close() {
    try {
      if (session_) session_.Close();
      if (pool_) pool_.Close();
    } catch (...) {
    }
    session_ = nullptr;
    pool_ = nullptr;
    item_ = nullptr;
    frame_ = nullptr;
    hwnd_ = nullptr;
    staging_ = nullptr;
    last_new_ = 0;
  }

  bool open(HWND hwnd) {
    close();
    try {
      if (!device_) {
        UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
        D3D_FEATURE_LEVEL fl;
        winrt::com_ptr<ID3D11Device> d;
        winrt::com_ptr<ID3D11DeviceContext> c;
        if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, flags, nullptr, 0, D3D11_SDK_VERSION,
                                     d.put(), &fl, c.put())))
          return false;
        auto dxgi = d.as<IDXGIDevice>();
        winrt::com_ptr<::IInspectable> insp;
        winrt::check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dxgi.get(), insp.put()));
        rt_device_ = insp.as<wd3d::IDirect3DDevice>();
        device_ = d;
        ctx_ = c;
      }
      auto interop = winrt::get_activation_factory<wgc::GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
      wgc::GraphicsCaptureItem item{nullptr};
      winrt::check_hresult(interop->CreateForWindow(hwnd, winrt::guid_of<wgc::GraphicsCaptureItem>(),
                                                    winrt::put_abi(item)));
      item_ = item;
      size_ = item_.Size();
      pool_ = wgc::Direct3D11CaptureFramePool::CreateFreeThreaded(
          rt_device_, wdx::DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size_);
      session_ = pool_.CreateCaptureSession(item_);
      session_.IsBorderRequired(false);
      try {
        session_.IsCursorCaptureEnabled(false);
      } catch (...) {
      }
      // a few frames a second is all a reader needs (Windows 11 24H2+; older builds capture at the game's rate)
      try {
        if (wf::Metadata::ApiInformation::IsPropertyPresent(L"Windows.Graphics.Capture.GraphicsCaptureSession",
                                                            L"MinUpdateInterval"))
          session_.MinUpdateInterval(std::chrono::milliseconds(100));
      } catch (...) {
      }
      session_.StartCapture();
      hwnd_ = hwnd;
      opened_at_ = qpc_seconds();
      return true;
    } catch (...) {
      close();
      return false;
    }
  }

  HWND hwnd() const { return hwnd_; }

  // Copies the client-relative rectangle (x, y, w, h) of the newest frame. `age` is how old that frame is.
  bool grab(HWND hwnd, int cx, int cy, int w, int h, std::vector<uint8_t>* out, double* age, double* waited) {
    *waited = 0;
    if (!session_ || hwnd_ != hwnd) {
      // setting up a capture (the first time also a Direct3D device) is one-off setup, not a frame read's work
      // (2026-12-06: it took 140-1,008 ms on the first read of every game and tripped the 50 ms limit)
      const double t0 = qpc_seconds();
      const bool opened = open(hwnd);
      *waited += qpc_seconds() - t0;
      if (!opened) {
        why_ = "open failed";
        return false;
      }
    }
    try {
      // the newest frame: drain the pool, keep the last
      for (;;) {
        auto f = pool_.TryGetNextFrame();
        if (!f) break;
        frame_ = f;
        last_new_ = qpc_seconds();
      }
      double now = qpc_seconds();
      // a session just opened has no frame yet: wait for the first one (idle, at most 300 ms) instead of failing the
      // read (2026-11-30: every first read failed this way and fell back to PrintWindow)
      if (!frame_ && now - opened_at_ < 1.0) {
        double until = now + 0.3;
        while (!frame_ && qpc_seconds() < until) {
          Sleep(10);
          if (auto f = pool_.TryGetNextFrame()) {
            frame_ = f;
            last_new_ = qpc_seconds();
          }
        }
        *waited += qpc_seconds() - now;
        now = qpc_seconds();
      }
      if (!frame_) {
        // a session with no frame for 3 s is re-made
        why_ = "no frame yet";
        if (now - opened_at_ > 3.0) close();
        return false;
      }
      auto cs = frame_.ContentSize();
      if (cs.Width != size_.Width || cs.Height != size_.Height) {
        size_ = cs;
        pool_.Recreate(rt_device_, wdx::DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size_);
      }
      *age = now - last_new_;
      winrt::com_ptr<ID3D11Texture2D> tex;
      auto access = frame_.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
      winrt::check_hresult(access->GetInterface(winrt::guid_of<ID3D11Texture2D>(), tex.put_void()));
      D3D11_TEXTURE2D_DESC desc{};
      tex->GetDesc(&desc);
      // where the client area sits in the captured window (the frame includes borders and title bar in Windowed)
      RECT frame_rect{};
      POINT origin{0, 0};
      int ox = 0, oy = 0;
      if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &frame_rect, sizeof frame_rect)) &&
          ClientToScreen(hwnd, &origin)) {
        ox = origin.x - frame_rect.left;
        oy = origin.y - frame_rect.top;
      }
      int x0 = std::clamp(cx + ox, 0, static_cast<int>(desc.Width));
      int y0 = std::clamp(cy + oy, 0, static_cast<int>(desc.Height));
      int x1 = std::clamp(cx + ox + w, 0, std::min<int>(desc.Width, cs.Width));
      int y1 = std::clamp(cy + oy + h, 0, std::min<int>(desc.Height, cs.Height));
      if (x1 - x0 != w || y1 - y0 != h) {  // the window is smaller than the area asked for
        why_ = "area outside the frame";
        return false;
      }
      // GPU-side crop: copy only the asked part into a small CPU-readable texture
      if (!staging_ || staging_w_ != w || staging_h_ != h) {
        const double ts = qpc_seconds();
        D3D11_TEXTURE2D_DESC sd{};
        sd.Width = w;
        sd.Height = h;
        sd.MipLevels = 1;
        sd.ArraySize = 1;
        sd.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        sd.SampleDesc.Count = 1;
        sd.Usage = D3D11_USAGE_STAGING;
        sd.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        staging_ = nullptr;
        if (FAILED(device_->CreateTexture2D(&sd, nullptr, staging_.put()))) {
          why_ = "staging texture failed";
          return false;
        }
        staging_w_ = w;
        staging_h_ = h;
        *waited += qpc_seconds() - ts;  // a new read size's texture: setup too
      }
      D3D11_BOX box{static_cast<UINT>(x0), static_cast<UINT>(y0), 0, static_cast<UINT>(x1), static_cast<UINT>(y1), 1};
      ctx_->CopySubresourceRegion(staging_.get(), 0, 0, 0, 0, tex.get(), 0, &box);
      D3D11_MAPPED_SUBRESOURCE m{};
      if (FAILED(ctx_->Map(staging_.get(), 0, D3D11_MAP_READ, 0, &m))) {
        why_ = "map failed";
        return false;
      }
      out->resize(static_cast<size_t>(w) * h * 4);
      for (int y = 0; y < h; ++y)
        std::memcpy(out->data() + static_cast<size_t>(y) * w * 4, static_cast<uint8_t*>(m.pData) + y * m.RowPitch,
                    static_cast<size_t>(w) * 4);
      ctx_->Unmap(staging_.get(), 0);
      return true;
    } catch (...) {
      why_ = "capture error";
      close();
      return false;
    }
  }

  const char* why() const { return why_; }

 private:
  const char* why_ = "";
  bool checked_ = false, usable_ = false, supported_ = false, border_api_ = false;
  int access_ = -1;
  winrt::com_ptr<ID3D11Device> device_;
  winrt::com_ptr<ID3D11DeviceContext> ctx_;
  wd3d::IDirect3DDevice rt_device_{nullptr};
  wgc::GraphicsCaptureItem item_{nullptr};
  wgc::Direct3D11CaptureFramePool pool_{nullptr};
  wgc::GraphicsCaptureSession session_{nullptr};
  wgc::Direct3D11CaptureFrame frame_{nullptr};
  winrt::Windows::Graphics::SizeInt32 size_{};
  winrt::com_ptr<ID3D11Texture2D> staging_;
  int staging_w_ = 0, staging_h_ = 0;
  HWND hwnd_ = nullptr;
  double opened_at_ = 0, last_new_ = 0;
};

// A plain screen copy (only right while League is in front).
bool screen_copy(int sx, int sy, int w, int h, std::vector<uint8_t>* out) {
  HDC screen = GetDC(nullptr);
  if (!screen) return false;
  HDC mem = CreateCompatibleDC(screen);
  HBITMAP bmp = CreateCompatibleBitmap(screen, w, h);
  HGDIOBJ old = SelectObject(mem, bmp);
  bool ok = BitBlt(mem, 0, 0, w, h, screen, sx, sy, SRCCOPY) != 0;
  BITMAPINFO info{};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = w;
  info.bmiHeader.biHeight = -h;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  out->assign(static_cast<size_t>(w) * h * 4, 0);
  SelectObject(mem, old);
  int rows = ok ? GetDIBits(mem, bmp, 0, h, out->data(), &info, DIB_RGB_COLORS) : 0;
  DeleteObject(bmp);
  DeleteDC(mem);
  ReleaseDC(nullptr, screen);
  return rows == h;
}

std::string narrow(const std::wstring& w) {
  if (w.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
  std::string s(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), s.data(), n, nullptr, nullptr);
  return s;
}

class WinPlatform : public Platform {
 public:
  double now() override { return qpc_seconds(); }
  void sleep(double s) override {
    std::this_thread::sleep_for(std::chrono::microseconds(static_cast<int64_t>(std::max(0.0, s) * 1e6)));
  }

  bool game_window(GameWindow* g) override {
    HWND h = league();
    if (!h) return false;
    RECT r{};
    POINT at{0, 0};
    g->minimized = IsIconic(h) != 0;
    if (!GetClientRect(h, &r) || !ClientToScreen(h, &at)) return false;
    g->x = at.x;
    g->y = at.y;
    g->w = r.right;
    g->h = r.bottom;
    g->in_front = GetForegroundWindow() == h;
    g->id = reinterpret_cast<uint64_t>(h);
    return g->w > 0 && g->h > 0;
  }

  bool capture(int x, int y, int w, int h, int ow, int oh, Picture* out) override {
    const double t_ask = now();
    std::unique_lock<std::timed_mutex> lock(mu_, std::defer_lock);
    if (!lock.try_lock_for(std::chrono::seconds(2))) return false;  // a stuck reader holds it: let the watchdog act
    HWND hwnd = league();
    if (!hwnd || w <= 0 || h <= 0) return false;
    double t = now();
    out->age = 0;
    out->waited = t - t_ask;  // waiting for the lock (another call holds it) is idle, not this read's work
    note_.clear();
    // 1) Windows Graphics Capture (covered or alt-tabbed too), unless it failed 5 times in a row (retried every 30 s).
    // A failed WGC read is skipped, not replaced: PrintWindow made League redraw its window (161 ms and 1,079 ms
    // frame reads in the first real game, 2026-11-30), so it is never used.
    if ((wgc_fails_ < 5 || t - wgc_failed_at_ > 30.0) && wgc_.usable()) {
      double setup = 0;
      const bool got = wgc_.grab(hwnd, x, y, w, h, &out->bgra, &out->age, &setup);
      out->waited += setup;
      if (got) {
        wgc_fails_ = 0;
        out->source = Source::Wgc;
        return finish(out, w, h, ow, oh);
      }
      note_ = std::string("wgc: ") + wgc_.why();
      if (++wgc_fails_ >= 5) wgc_failed_at_ = t;
      if (wgc_fails_ < 5) return false;  // the next read tries again
    } else if (!wgc_.usable()) {
      note_ = "wgc not usable";
    }
    // 2) the screen, only with League in front
    POINT at{0, 0};
    if (GetForegroundWindow() == hwnd && ClientToScreen(hwnd, &at) && screen_copy(at.x + x, at.y + y, w, h, &out->bgra)) {
      out->source = Source::Screen;
      return finish(out, w, h, ow, oh);
    }
    if (note_.empty()) note_ = "league not in front";
    return false;
  }

  std::string capture_note() override { return note_; }

  void capture_wanted(bool on) override {
    std::unique_lock<std::timed_mutex> lock(mu_, std::defer_lock);
    if (!lock.try_lock_for(std::chrono::milliseconds(200))) return;
    double t = now();
    if (on) {
      wanted_at_ = t;
    } else if (wgc_.hwnd()) {
      wgc_.close();  // event-driven: no session or frame pool while no screen can be up (Nico 2026-11-29)
    }
  }

  void capture_reset() override {
    std::unique_lock<std::timed_mutex> lock(mu_, std::defer_lock);
    if (!lock.try_lock_for(std::chrono::milliseconds(500))) return;
    wgc_.close();
  }

  bool ocr(const Picture& pic, std::vector<Line>* out) override {
    try {
      if (!engine_ready_) make_engine();
      if (!engine_) return false;
      size_t n = pic.bgra.size();
      winrt::Windows::Storage::Streams::Buffer buf(static_cast<uint32_t>(n));
      std::memcpy(buf.data(), pic.bgra.data(), n);
      buf.Length(static_cast<uint32_t>(n));
      auto bmp = wimg::SoftwareBitmap::CreateCopyFromBuffer(buf, wimg::BitmapPixelFormat::Bgra8, pic.w, pic.h);
      auto result = engine_.RecognizeAsync(bmp).get();
      for (const auto& line : result.Lines()) {
        double x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
        for (const auto& word : line.Words()) {
          auto r = word.BoundingRect();
          x0 = std::min(x0, double(r.X));
          y0 = std::min(y0, double(r.Y));
          x1 = std::max(x1, double(r.X + r.Width));
          y1 = std::max(y1, double(r.Y + r.Height));
        }
        if (x1 > x0) out->push_back(Line{narrow(std::wstring(line.Text())), x0, y0, x1 - x0, y1 - y0});
      }
      return true;
    } catch (...) {
      engine_ = nullptr;
      engine_ready_ = false;
      return false;
    }
  }

  bool mouse(bool* down, bool* since, int* x, int* y) override {
    POINT p;
    if (!GetCursorPos(&p)) return false;
    SHORT st = GetAsyncKeyState(VK_LBUTTON);
    *down = (st & 0x8000) != 0;
    *since = (st & 1) != 0;
    *x = p.x;
    *y = p.y;
    return true;
  }
  bool pointer(int* x, int* y) override {
    POINT p;
    if (!GetCursorPos(&p)) return false;
    *x = p.x;
    *y = p.y;
    return true;
  }
  bool point_on_league(int x, int y) override {
    HWND l = league();
    if (!l) return false;
    HWND under = WindowFromPoint(POINT{x, y});
    return under && (under == l || GetAncestor(under, GA_ROOT) == l);
  }
  bool key_down(int vk) override { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

  Settings league_settings() override {
    Settings s;
    std::vector<std::wstring> dirs = {config_dir_, L"C:\\Riot Games\\League of Legends\\Config",
                                      L"D:\\Riot Games\\League of Legends\\Config"};
    for (const auto& d : dirs) {
      if (d.empty()) continue;
      std::ifstream f(std::filesystem::path(d) / L"game.cfg");
      if (!f) continue;
      s.found = true;
      std::string line, section;
      while (std::getline(f, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (!line.empty() && line[0] == '[') {
          section = line;
          continue;
        }
        auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        std::string k = line.substr(0, eq), v = line.substr(eq + 1);
        try {
          if (section == "[General]" && k == "Width") s.width = std::stoi(v);
          if (section == "[General]" && k == "Height") s.height = std::stoi(v);
          if (section == "[General]" && k == "WindowMode") s.window_mode = std::stoi(v);
          if (section == "[HUD]" && k == "GlobalScale") s.hud_scale = std::stod(v);
        } catch (...) {
        }
      }
      std::ifstream y(std::filesystem::path(d) / L"LeagueClientSettings.yaml");
      while (y && std::getline(y, line)) {
        auto p = line.find("locale:");
        if (p == std::string::npos) continue;
        auto q1 = line.find('"', p), q2 = q1 == std::string::npos ? q1 : line.find('"', q1 + 1);
        if (q2 != std::string::npos) s.locale = line.substr(q1 + 1, q2 - q1 - 1);
        break;
      }
      locale_ = s.locale;
      break;
    }
    return s;
  }

  void lower_priority() override {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  }
  std::string prepare() override {
    std::unique_lock<std::timed_mutex> lock(mu_, std::defer_lock);
    if (!lock.try_lock_for(std::chrono::seconds(2))) return "{\"busy\":true}";
    double t0 = now();
    wgc_.usable();  // asked once and remembered; League needn't be open
    char ms[32];
    std::snprintf(ms, sizeof ms, "%.1f", (now() - t0) * 1000.0);
    return "{" + wgc_.report() + ",\"ms\":" + ms + "}";
  }

  void thread_init() override {
    try {
      winrt::init_apartment(winrt::apartment_type::multi_threaded);
    } catch (...) {
      // already initialised on this thread (possibly single-threaded): fine for capture and OCR
    }
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  }
  double cpu_seconds() override {
    FILETIME c, e, k, u;
    if (!GetProcessTimes(GetCurrentProcess(), &c, &e, &k, &u)) return 0;
    auto f = [](FILETIME t) { return (static_cast<uint64_t>(t.dwHighDateTime) << 32 | t.dwLowDateTime) / 1e7; };
    return f(k) + f(u);
  }
  void append(const std::wstring& path, const std::string& line) override {
    try {
      std::filesystem::path p(path);
      std::error_code ec;
      std::filesystem::create_directories(p.parent_path(), ec);
      FILE* f = _wfopen(path.c_str(), L"ab");
      if (!f) return;
      std::fwrite(line.data(), 1, line.size(), f);
      std::fputc('\n', f);
      std::fclose(f);
    } catch (...) {
    }
  }

  void set_config_dir(std::wstring d) { config_dir_ = std::move(d); }

 private:
  bool finish(Picture* out, int w, int h, int ow, int oh) {
    out->w = w;
    out->h = h;
    shrink(out->bgra, out->w, out->h, ow, oh);
    return true;
  }

  void make_engine() {
    engine_ready_ = true;
    engine_ = nullptr;
    // the client's language first (augment names are matched in it), then English, then the user's languages
    std::wstring tag;
    for (char c : locale_) tag += c == '_' ? L'-' : static_cast<wchar_t>(c);
    for (const std::wstring& l : {tag, std::wstring(L"en-US")}) {
      if (l.empty()) continue;
      try {
        winrt::Windows::Globalization::Language lang(l);
        if (wocr::OcrEngine::IsLanguageSupported(lang)) {
          engine_ = wocr::OcrEngine::TryCreateFromLanguage(lang);
          if (engine_) return;
        }
      } catch (...) {
      }
    }
    try {
      engine_ = wocr::OcrEngine::TryCreateFromUserProfileLanguages();
    } catch (...) {
    }
  }

  std::timed_mutex mu_;
  WgcCapture wgc_;
  int wgc_fails_ = 0;
  std::string note_;
  double wgc_failed_at_ = -1e18, wanted_at_ = -1e18;
  wocr::OcrEngine engine_{nullptr};
  bool engine_ready_ = false;
  std::string locale_;
  std::wstring config_dir_;
};

}  // namespace

std::unique_ptr<Platform> make_platform() {
  // the host should be per-monitor DPI aware (exe manifest); make sure of it for this process's threads anyway
  SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  return std::make_unique<WinPlatform>();
}

}  // namespace readers
