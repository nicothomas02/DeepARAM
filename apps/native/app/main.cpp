// DeepARAM app shell (stage 3 of the native rebuild, https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg).
//
// Two Win32 windows with WebView2, as the Tauri app has them:
//   - the main window shows deeparam.com itself, so its pages can't drift from the site (F11 / Esc: full screen);
//   - the companion window shows apps/desktop/ui/companion.html unchanged, served from a virtual host next to the
//     exe (never over the network); core/bridge.cpp stands in for Tauri's invoke.
// Closing the main window ends the app and every process it started: the app puts itself in a job object that kills
// its members when the app's handle closes, so WebView2's browser and renderer processes can't linger in the
// background during a game (Nico 2026-11-29). The overlay is a separate program and keeps running.
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <winhttp.h>
#include <wrl.h>

#include <chrono>
#include <filesystem>
#include <functional>
#include <future>
#include <iterator>
#include <map>
#include <memory>
#include <mutex>
#include <thread>
#include <optional>
#include <string>

#include "WebView2.h"
#include "WebView2EnvironmentOptions.h"
#include "bridge.h"
#include "engine_host.h"
#include "sim_review.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;

namespace {

constexpr wchar_t kSite[] = L"https://deeparam.com";
constexpr wchar_t kHost[] = L"app.deeparam.local";  // the companion's files (virtual host, local folder)

std::filesystem::path known(REFKNOWNFOLDERID id) {
  PWSTR p = nullptr;
  std::filesystem::path out;
  if (SUCCEEDED(SHGetKnownFolderPath(id, 0, nullptr, &p))) out = p;
  CoTaskMemFree(p);
  return out;
}

std::filesystem::path exe_dir() {
  wchar_t buf[MAX_PATH];
  GetModuleFileNameW(nullptr, buf, MAX_PATH);
  return std::filesystem::path(buf).parent_path();
}

std::wstring widen(const std::string& s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
  std::wstring w(n, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), w.data(), n);
  return w;
}

std::string narrow(const wchar_t* w) {
  if (!w || !*w) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  std::string s(n > 0 ? n - 1 : 0, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w, -1, s.data(), n, nullptr, nullptr);
  return s;
}

// The owner's build on the owner's PC, the same rule as the Tauri app's owner_dir: the owner build and a
// `record-offers` file in the Tauri app's data folder (%APPDATA%\com.deeparam.app).
bool owner_pc() {
#if DEEPARAM_OWNER_BUILD
  std::error_code ec;
  return std::filesystem::exists(known(FOLDERID_RoamingAppData) / L"com.deeparam.app" / L"record-offers", ec);
#else
  return false;
#endif
}

// The site's live engine (deeparam.com/engine/build-engine.js, what Nico's PC app loads), fetched once at start and
// checked in a scratch engine host. The companion's engine.js request gets it, so every engine merge and its tuning
// reach the app without a new build; the copy bundled in ui/ answers when the site's can't be had or fails the check.
// One file from deeparam.com over HTTPS ("" on any failure or a status other than 200).
std::string fetch_site(const wchar_t* path) {
  std::string body;
  HINTERNET s = WinHttpOpen(L"DeepARAM-app", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_NO_PROXY_NAME,
                            WINHTTP_NO_PROXY_BYPASS, 0);
  if (!s) return body;
  WinHttpSetTimeouts(s, 2000, 2000, 3000, 8000);
  if (HINTERNET c = WinHttpConnect(s, L"deeparam.com", INTERNET_DEFAULT_HTTPS_PORT, 0)) {
    if (HINTERNET r = WinHttpOpenRequest(c, L"GET", path, nullptr, WINHTTP_NO_REFERER,
                                         WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE)) {
      DWORD status = 0, len = sizeof(status), avail = 0;
      if (WinHttpSendRequest(r, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
          WinHttpReceiveResponse(r, nullptr) &&
          WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX,
                              &status, &len, WINHTTP_NO_HEADER_INDEX))
        while (status == 200 && WinHttpQueryDataAvailable(r, &avail) && avail) {
          std::string chunk(avail, '\0');
          DWORD got = 0;
          if (!WinHttpReadData(r, chunk.data(), avail, &got) || !got) break;
          body.append(chunk.data(), got);
        }
      WinHttpCloseHandle(r);
    }
    WinHttpCloseHandle(c);
  }
  WinHttpCloseHandle(s);
  return body;
}

std::string fetch_live_engine() {
  const std::string body = fetch_site(L"/engine/build-engine.js");
  std::string ver, err;
  return deeparam::engine_ok(body, &ver, &err) ? body : std::string();
}
std::shared_future<std::string> g_live_engine;

// The post-game review's simulator (owner): loaded on first use from simdata\ next to the exe, runs off the UI thread.
constexpr UINT WM_POST_SCRIPT = WM_APP + 1;  // lParam: a heap std::string, a script for the companion page
std::mutex g_sim_mu;
deeparam::SimReview g_sim;

void sim_compare(const std::string& request, std::function<void(const std::string&)> done) {
  std::thread([request, done] {
    std::string answer;
    {
      std::lock_guard<std::mutex> lk(g_sim_mu);
      std::string err;
      if (!g_sim.ready()) {
        // the site's live copies (kept equal to simulator/data by the replays workflow): the files its files.json
        // lists, all or none; else the copies built with the app (load_texts replaces everything, never mixes)
        std::map<std::string, std::string> live;
        bool all = true;
        const auto wanted = deeparam::SimReview::live_files(fetch_site(L"/embed/simulator/replay-data/live/files.json"));
        for (const auto& [n, required] : wanted) {
          const std::string path = std::string("/embed/simulator/replay-data/live/") + n + ".json";
          std::string body = fetch_site(std::wstring(path.begin(), path.end()).c_str());
          if (body.empty() || body[0] != '{') {
            if (!required) continue;
            all = false;
            break;
          }
          live[n] = std::move(body);
        }
        if (!all || !g_sim.load_texts(live, &err)) {
          g_sim = deeparam::SimReview();
          g_sim.load((exe_dir() / L"simdata").string(), &err);
        }
      }
      if (!g_sim.ready())
        answer = R"({"ok":false,"err":"simulator data missing"})";
      else
        answer = g_sim.compare(request);
    }
    done(answer);
  }).detach();
}

// One window with one WebView2.
struct Pane {
  HWND hwnd = nullptr;
  ComPtr<ICoreWebView2Controller> controller;
  ComPtr<ICoreWebView2> view;
  bool full = false;
  WINDOWPLACEMENT before{sizeof(WINDOWPLACEMENT)};
  LONG_PTR style = 0;
};
Pane g_site, g_comp;

void fit(Pane& p) {
  if (!p.controller) return;
  RECT r;
  GetClientRect(p.hwnd, &r);
  p.controller->put_Bounds(r);
}

// Full screen on the window's own monitor (borderless), and back to where it was.
void set_full(Pane& p, std::optional<bool> on) {
  const bool want = on.value_or(!p.full);
  if (want == p.full) return;
  if (want) {
    GetWindowPlacement(p.hwnd, &p.before);
    p.style = GetWindowLongPtrW(p.hwnd, GWL_STYLE);
    MONITORINFO mi{sizeof(mi)};
    GetMonitorInfoW(MonitorFromWindow(p.hwnd, MONITOR_DEFAULTTONEAREST), &mi);
    SetWindowLongPtrW(p.hwnd, GWL_STYLE, p.style & ~WS_OVERLAPPEDWINDOW);
    SetWindowPos(p.hwnd, HWND_TOP, mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right - mi.rcMonitor.left,
                 mi.rcMonitor.bottom - mi.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  } else {
    SetWindowLongPtrW(p.hwnd, GWL_STYLE, p.style);
    SetWindowPlacement(p.hwnd, &p.before);
    SetWindowPos(p.hwnd, nullptr, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  }
  p.full = want;
  if (p.view) p.view->ExecuteScript(want ? L"window.setFull && window.setFull(true)" : L"window.setFull && window.setFull(false)", nullptr);
}

void open_site(const std::string& path) {
  if (!g_site.view) return;
  g_site.view->Navigate((std::wstring(kSite) + widen(path)).c_str());
  ShowWindow(g_site.hwnd, SW_SHOWNORMAL);
  SetForegroundWindow(g_site.hwnd);
}

// F11 toggles full screen, Esc leaves it (both windows, as in the Tauri app).
void keys(Pane& p) {
  p.controller->add_AcceleratorKeyPressed(
      Callback<ICoreWebView2AcceleratorKeyPressedEventHandler>(
          [&p](ICoreWebView2Controller*, ICoreWebView2AcceleratorKeyPressedEventArgs* a) -> HRESULT {
            COREWEBVIEW2_KEY_EVENT_KIND kind;
            UINT key = 0;
            a->get_KeyEventKind(&kind);
            a->get_VirtualKey(&key);
            if (kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN) return S_OK;
            if (key == VK_F11) set_full(p, std::nullopt), a->put_Handled(TRUE);
            else if (key == VK_ESCAPE && p.full) set_full(p, false), a->put_Handled(TRUE);
            return S_OK;
          })
          .Get(),
      nullptr);
}

using Ready = void (*)(Pane&);

// Creates the pane's WebView2 with its own profile folder, then calls ready.
void create_view(Pane& p, const std::filesystem::path& profile, const wchar_t* args, Ready ready) {
  auto opts = Microsoft::WRL::Make<CoreWebView2EnvironmentOptions>();
  if (args) opts->put_AdditionalBrowserArguments(args);
  CreateCoreWebView2EnvironmentWithOptions(
      nullptr, profile.c_str(), opts.Get(),
      Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
          [&p, ready](HRESULT hr, ICoreWebView2Environment* env) -> HRESULT {
            if (FAILED(hr) || !env) return hr;
            return env->CreateCoreWebView2Controller(
                p.hwnd, Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                            [&p, ready](HRESULT hr2, ICoreWebView2Controller* c) -> HRESULT {
                              if (FAILED(hr2) || !c) return hr2;
                              p.controller = c;
                              p.controller->get_CoreWebView2(&p.view);
                              fit(p);
                              keys(p);
                              ready(p);
                              return S_OK;
                            })
                            .Get());
          })
          .Get());
}

void site_ready(Pane& p) { p.view->Navigate(kSite); }

void companion_ready(Pane& p) {
  ComPtr<ICoreWebView2_3> v3;
  if (SUCCEEDED(p.view.As(&v3)))
    v3->SetVirtualHostNameToFolderMapping(kHost, (exe_dir() / L"ui").c_str(),
                                          COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS);
  // engine.js from the site's live copy when it passed the check (waits up to 3 s for the start-up fetch)
  const std::wstring engine_url = std::wstring(L"https://") + kHost + L"/engine.js";
  p.view->AddWebResourceRequestedFilter(engine_url.c_str(), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
  p.view->add_WebResourceRequested(
      Callback<ICoreWebView2WebResourceRequestedEventHandler>(
          [&p](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* a) -> HRESULT {
            if (!g_live_engine.valid() ||
                g_live_engine.wait_for(std::chrono::seconds(3)) != std::future_status::ready)
              return S_OK;
            const std::string& js = g_live_engine.get();
            ComPtr<ICoreWebView2_2> v2;
            ComPtr<ICoreWebView2Environment> env;
            if (js.empty() || FAILED(p.view.As(&v2)) || FAILED(v2->get_Environment(&env))) return S_OK;
            ComPtr<IStream> body;
            body.Attach(SHCreateMemStream(reinterpret_cast<const BYTE*>(js.data()), static_cast<UINT>(js.size())));
            ComPtr<ICoreWebView2WebResourceResponse> resp;
            if (body && SUCCEEDED(env->CreateWebResourceResponse(body.Get(), 200, L"OK",
                                                                 L"Content-Type: text/javascript; charset=utf-8",
                                                                 &resp)))
              a->put_Response(resp.Get());
            return S_OK;
          })
          .Get(),
      nullptr);
  p.view->AddScriptToExecuteOnDocumentCreated(widen(deeparam::bridge_init_script(owner_pc())).c_str(), nullptr);
  p.view->add_WebMessageReceived(
      Callback<ICoreWebView2WebMessageReceivedEventHandler>(
          [&p](ICoreWebView2* sender, ICoreWebView2WebMessageReceivedEventArgs* a) -> HRESULT {
            // Only the companion page itself may call the bridge.
            LPWSTR src = nullptr, msg = nullptr;
            a->get_Source(&src);
            const bool ours = src && std::wstring(src).rfind(std::wstring(L"https://") + kHost + L"/", 0) == 0;
            CoTaskMemFree(src);
            if (!ours || FAILED(a->TryGetWebMessageAsString(&msg))) return S_OK;
            deeparam::BridgeHost host;
            host.owner_pc = owner_pc;
            host.open_site = open_site;
            host.fullscreen = [&p](std::optional<bool> on) { set_full(p, on); };
            host.sim_compare = sim_compare;
            // answers that come later run on the UI thread (WebView2 calls only from there)
            host.post = [hwnd = p.hwnd](const std::string& script) {
              auto* heap = new std::string(script);
              if (!PostMessageW(hwnd, WM_POST_SCRIPT, 0, reinterpret_cast<LPARAM>(heap))) delete heap;
            };
            const std::string reply = deeparam::bridge_handle(narrow(msg), host);
            CoTaskMemFree(msg);
            if (!reply.empty()) sender->ExecuteScript(widen(reply).c_str(), nullptr);
            return S_OK;
          })
          .Get(),
      nullptr);
  p.view->Navigate((std::wstring(L"https://") + kHost + L"/companion.html").c_str());
}

LRESULT CALLBACK wnd_proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  Pane* p = h == g_site.hwnd ? &g_site : h == g_comp.hwnd ? &g_comp : nullptr;
  switch (m) {
    case WM_SIZE:
      if (p) fit(*p);
      return 0;
    case WM_POST_SCRIPT: {
      std::unique_ptr<std::string> script(reinterpret_cast<std::string*>(l));
      if (p && p->view) p->view->ExecuteScript(widen(*script).c_str(), nullptr);
      return 0;
    }
    case WM_KEYDOWN:
      // F11/Esc also when only the frame has focus (the page's accelerator handler sees keys only with page focus)
      if (p && w == VK_F11) return set_full(*p, std::nullopt), 0;
      if (p && w == VK_ESCAPE && p->full) return set_full(*p, false), 0;
      break;
    case WM_CLOSE:
      if (h == g_site.hwnd) {
        // the main window closes the whole app (the job object takes WebView2's processes with it)
        if (g_comp.hwnd) DestroyWindow(g_comp.hwnd);
        DestroyWindow(h);
        PostQuitMessage(0);
      } else {
        ShowWindow(h, SW_HIDE);  // the companion only hides; it comes back with the next game
      }
      return 0;
  }
  return DefWindowProcW(h, m, w, l);
}

HWND make_window(HINSTANCE inst, const wchar_t* title, int w, int h) {
  return CreateWindowExW(0, L"DeepARAMApp", title, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, w, h, nullptr,
                         nullptr, inst, nullptr);
}

// Every process this app starts (WebView2's included) joins this job, and all of them end when the app does,
// even if it crashes: the job's last handle closes with the process.
HANDLE kill_on_close_job() {
  HANDLE job = CreateJobObjectW(nullptr, nullptr);
  if (!job) return nullptr;
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};
  info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  SetInformationJobObject(job, JobObjectExtendedLimitInformation, &info, sizeof(info));
  AssignProcessToJobObject(job, GetCurrentProcess());
  return job;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR, int show) {
  HANDLE one = CreateMutexW(nullptr, TRUE, L"DeepARAM-native-app");
  if (GetLastError() == ERROR_ALREADY_EXISTS) return 0;
  HANDLE job = kill_on_close_job();
  if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 1;
  g_live_engine = std::async(std::launch::async, fetch_live_engine).share();

  WNDCLASSEXW wc{sizeof(wc)};
  wc.lpfnWndProc = wnd_proc;
  wc.hInstance = inst;
  wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
  wc.hIcon = LoadIconW(inst, MAKEINTRESOURCEW(1));  // the logo from deeparam-icon.rc (title bar, taskbar, Alt+Tab)
  wc.hbrBackground = CreateSolidBrush(RGB(9, 11, 15));  // the site's background while it loads
  wc.lpszClassName = L"DeepARAMApp";
  RegisterClassExW(&wc);

  // XPS: 1536x960 CSS px at 125%; the window opens near that size and the site fits it.
  g_site.hwnd = make_window(inst, L"DeepARAM", 1440, 900);
  g_comp.hwnd = make_window(inst, L"DeepARAM companion", 1100, 800);
  const auto base = known(FOLDERID_LocalAppData) / L"DeepARAM" / L"native";
  // the owner PC asks for the fast graphics card (XPS: GTX 1650 Ti) for the 3D Simulator, as the Tauri app does
  const wchar_t* args = owner_pc() ? L"--force_high_performance_gpu" : nullptr;
  create_view(g_site, base / L"site", args, site_ready);
  create_view(g_comp, base / L"companion", nullptr, companion_ready);
  ShowWindow(g_site.hwnd, show);
  ShowWindow(g_comp.hwnd, SW_SHOWNOACTIVATE);

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  g_comp = Pane{};
  g_site = Pane{};
  CoUninitialize();
  ReleaseMutex(one);
  CloseHandle(one);
  if (job) CloseHandle(job);  // ends anything still in the job
  return 0;
}
