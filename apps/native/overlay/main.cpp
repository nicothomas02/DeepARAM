// DeepARAM overlay (stage 1 of the native rebuild, https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg).
//
// A transparent, click-through, topmost window over League's window, drawn with DirectX 11 and Dear ImGui. It never
// injects into League, hooks DirectX or reads game memory (Riot/Vanguard): game data comes only from the Live Client
// Data API on 127.0.0.1:2999, read every 2 s on a low-priority thread. The build logic is the site's own engine
// (engine.js in the engine host) until the C++ engine passes its parity gate (stage E).
//
// Stage 1 shows the next two items of the plan the companion shows. In-game rules kept: suggestions only, no input,
// nothing clickable (the window takes no mouse or keyboard at all).
#include <windows.h>
#include <d3d11.h>
#include <dwmapi.h>
#include <winhttp.h>
#include <psapi.h>
#include <shlobj.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <exception>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#include <nlohmann/json.hpp>

#include "deeparam/engine.h"
#include "engine_host.h"
#include "readers/readers.h"
#include "imgui.h"
#include "imgui_impl_dx11.h"
#include "imgui_impl_win32.h"

extern IMGUI_IMPL_API LRESULT ImGui_ImplWin32_WndProcHandler(HWND, UINT, WPARAM, LPARAM);

namespace {

// ---- HTTP (WinHTTP) ----------------------------------------------------------------------------------------------

// GET https://host:port/path. The Live Client Data API uses a self-signed certificate on 127.0.0.1 only, so
// certificate errors are ignored for that host alone.
std::string http_get(const wchar_t* host, INTERNET_PORT port, const wchar_t* path, bool local) {
  std::string body;
  HINTERNET s = WinHttpOpen(L"DeepARAM-overlay", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_NO_PROXY_NAME,
                            WINHTTP_NO_PROXY_BYPASS, 0);
  if (!s) return body;
  WinHttpSetTimeouts(s, 1000, 1000, 2000, local ? 2000 : 15000);
  if (HINTERNET c = WinHttpConnect(s, host, port, 0)) {
    if (HINTERNET r = WinHttpOpenRequest(c, L"GET", path, nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
                                         WINHTTP_FLAG_SECURE)) {
      if (local) {
        DWORD flags = SECURITY_FLAG_IGNORE_UNKNOWN_CA | SECURITY_FLAG_IGNORE_CERT_CN_INVALID |
                      SECURITY_FLAG_IGNORE_CERT_DATE_INVALID | SECURITY_FLAG_IGNORE_CERT_WRONG_USAGE;
        WinHttpSetOption(r, WINHTTP_OPTION_SECURITY_FLAGS, &flags, sizeof(flags));
      }
      if (WinHttpSendRequest(r, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
          WinHttpReceiveResponse(r, nullptr)) {
        DWORD status = 0, len = sizeof(status);
        WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX,
                            &status, &len, WINHTTP_NO_HEADER_INDEX);
        DWORD avail = 0;
        while (status == 200 && WinHttpQueryDataAvailable(r, &avail) && avail) {
          std::string chunk(avail, '\0');
          DWORD got = 0;
          if (!WinHttpReadData(r, chunk.data(), avail, &got) || !got) break;
          body.append(chunk.data(), got);
        }
      }
      WinHttpCloseHandle(r);
    }
    WinHttpCloseHandle(c);
  }
  WinHttpCloseHandle(s);
  return body;
}

std::string read_file(const std::filesystem::path& p) {
  std::ifstream f(p, std::ios::binary);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

std::filesystem::path exe_dir() {
  wchar_t buf[MAX_PATH];
  GetModuleFileNameW(nullptr, buf, MAX_PATH);
  return std::filesystem::path(buf).parent_path();
}

// ---- Shadow mode (Nico 2026-11-29: a test build next to the Tauri app, no UI, logs only) -----------------------

bool g_shadow = false;

// %LOCALAPPDATA%\DeepARAM\native-shadow\logs (never the Tauri app's folders).
std::filesystem::path log_root() {
  PWSTR p = nullptr;
  std::filesystem::path base;
  if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &p))) base = p;
  CoTaskMemFree(p);
  return base / L"DeepARAM" / L"native-shadow" / L"logs";
}

std::string iso_now() {
  SYSTEMTIME st;
  GetSystemTime(&st);
  char b[32];
  snprintf(b, sizeof(b), "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute,
           st.wSecond, st.wMilliseconds);
  return b;
}

// JSON string escaping for log lines (names and error text only).
std::string jstr(const std::string& s) {
  std::string o = "\"";
  for (unsigned char c : s) {
    if (c == '"' || c == '\\') o += '\\', o += static_cast<char>(c);
    else if (c < 0x20) { char b[8]; snprintf(b, sizeof(b), "\\u%04x", c); o += b; }
    else o += static_cast<char>(c);
  }
  return o + "\"";
}

// Append-only JSON-lines logs with caps: each file stops at 5 MB, the newest 30 game folders are kept.
class Logs {
 public:
  void line(const char* file, const std::string& json) {
    if (!g_shadow) return;
    std::lock_guard<std::mutex> lk(mu_);
    std::error_code ec;
    const auto dir = game_.empty() ? log_root() : log_root() / game_;
    std::filesystem::create_directories(dir, ec);
    const auto p = dir / file;
    if (std::filesystem::exists(p, ec) && std::filesystem::file_size(p, ec) > kCap) return;
    std::ofstream f(p, std::ios::app | std::ios::binary);
    f << "{\"at\":" << jstr(iso_now()) << "," << json << "}\n";
  }
  // One line exactly as given (the miner's own format, which has its own "at").
  void raw(const char* file, const std::string& json) {
    if (!g_shadow) return;
    std::lock_guard<std::mutex> lk(mu_);
    if (game_.empty()) return;
    std::error_code ec;
    const auto p = log_root() / game_ / file;
    if (std::filesystem::exists(p, ec) && std::filesystem::file_size(p, ec) > kCap) return;
    std::ofstream f(p, std::ios::app | std::ios::binary);
    f << json << "\n";
  }
  void new_game() {
    std::lock_guard<std::mutex> lk(mu_);
    game_ = "game-" + std::to_string(std::chrono::duration_cast<std::chrono::seconds>(
                                         std::chrono::system_clock::now().time_since_epoch()).count());
    std::error_code ec;
    std::vector<std::filesystem::path> games;
    for (const auto& e : std::filesystem::directory_iterator(log_root(), ec))
      if (e.is_directory() && e.path().filename().string().rfind("game-", 0) == 0) games.push_back(e.path());
    std::sort(games.begin(), games.end());
    while (games.size() >= kKeep) std::filesystem::remove_all(games.front(), ec), games.erase(games.begin());
  }
  void end_game() {
    std::lock_guard<std::mutex> lk(mu_);
    game_.clear();
  }
  // This game's folder (the screen readers write theirs there too).
  std::filesystem::path dir() {
    std::lock_guard<std::mutex> lk(mu_);
    return game_.empty() ? log_root() : log_root() / game_;
  }

 private:
  static constexpr std::uintmax_t kCap = 5u << 20;
  // game folders kept before the oldest is deleted: 30 lost Dec 7 games before they were reviewed, so keep about two
  // weeks of play (Nico plays ~15 a day)
  static constexpr size_t kKeep = 200;
  std::mutex mu_;
  std::string game_;
};
Logs g_logs;

// The process's own cost, for the health log: CPU % of the whole PC since the last call, and memory.
struct Health {
  ULONGLONG last_cpu = 0, last_wall = 0;
  double pct_now = -1, mb_now = 0;  // the last sample's numbers
  std::string sample() {
    FILETIME c, e, k, u, now;
    GetProcessTimes(GetCurrentProcess(), &c, &e, &k, &u);
    GetSystemTimeAsFileTime(&now);
    auto q = [](FILETIME f) { return (static_cast<ULONGLONG>(f.dwHighDateTime) << 32) | f.dwLowDateTime; };
    const ULONGLONG cpu = q(k) + q(u), wall = q(now);
    SYSTEM_INFO si;
    GetSystemInfo(&si);
    double pct = -1;
    if (last_wall && wall > last_wall)
      pct = 100.0 * static_cast<double>(cpu - last_cpu) / static_cast<double>(wall - last_wall) / si.dwNumberOfProcessors;
    last_cpu = cpu, last_wall = wall;
    PROCESS_MEMORY_COUNTERS pm{};
    GetProcessMemoryInfo(GetCurrentProcess(), &pm, sizeof(pm));
    pct_now = pct, mb_now = pm.WorkingSetSize / 1048576.0;
    char b[128];
    snprintf(b, sizeof(b), "\"cpu_pct\":%.3f,\"mem_mb\":%.1f,\"cores\":%lu", pct, pm.WorkingSetSize / 1048576.0,
             si.dwNumberOfProcessors);
    return b;
  }
};

LONG WINAPI on_crash(EXCEPTION_POINTERS* ep) {
  char b[96];
  snprintf(b, sizeof(b), "\"crash\":\"0x%08lx\"", ep && ep->ExceptionRecord ? ep->ExceptionRecord->ExceptionCode : 0ul);
  g_logs.line("app.jsonl", b);
  return EXCEPTION_CONTINUE_SEARCH;
}

// ---- What the overlay shows --------------------------------------------------------------------------------------

struct View {
  bool in_game = false;
  std::vector<std::string> next;  // the plan's next items, by name
  std::string skill;              // the ability to level now, only when the usual order changed (skillCue)
  std::string why;                // why the build switched (pivotLine), shown for a while after a switch and while dead
  std::string sell;               // past 100% crit with every slot full: the crit item to sell first (critSellCue)
};
std::mutex g_view_mu;
View g_view;
// One game's shadow summary (Nico 2026-12-01, gate 3 checked after each game without "check overlay"): what the
// overlay and its readers did, one line at game end in the game folder's shadow.jsonl and, owner build with the
// desktop app's recording on, in its offers folder too, which the app files under the game's id at the next champion
// select and uploads with the game's logs (DeepARAM-PC archive/owner-app/games/<gameId>/), where check.py compares
// it with the app's own offers.jsonl.
struct ShadowGame {
  std::mutex mu;
  nlohmann::json offers = nlohmann::json::array(), closed = nlohmann::json::array(), readers_end = nullptr;
  nlohmann::json flag_kinds = nlohmann::json::object();
  nlohmann::json quiet = nullptr;  // the readers' self-check line when it sent them to logging only ({t, quiet: why})
  // why the readers could miss a screen (Nico 2026-12-19): each quiet, resume and no_player_row line, at most 20
  nlohmann::json notes = nlohmann::json::array();
  // owner build: the game's stat sheets (as stats.jsonl), so the after-game check gets them with the game's upload
  nlohmann::json sheets = nlohmann::json::array();
  int flags = 0, ticks = 0, plans = 0;
  double first_plan_s = -1, peak_cpu = 0, peak_mb = 0;
  std::chrono::steady_clock::time_point began;
  void reset() {
    std::lock_guard<std::mutex> lk(mu);
    offers = nlohmann::json::array(), closed = nlohmann::json::array(), readers_end = nullptr;
    flag_kinds = nlohmann::json::object();
    quiet = nullptr;
    notes = nlohmann::json::array();
    sheets = nlohmann::json::array();
    flags = ticks = plans = 0;
    first_plan_s = -1, peak_cpu = peak_mb = 0;
    began = std::chrono::steady_clock::now();
  }
  void flag(const std::string& line) {
    auto f = nlohmann::json::parse(line, nullptr, false);
    std::lock_guard<std::mutex> lk(mu);
    ++flags;
    if (f.is_object()) {
      const std::string k = f.value("kind", "?") + ":" + f.value("what", "?");
      flag_kinds[k] = flag_kinds.value(k, 0) + 1;
    }
  }
};
ShadowGame g_shadow_game;
// A flag line to this game's flags.jsonl, counted for the summary.
void write_flag(const std::string& line) {
  g_logs.raw("flags.jsonl", line);
  g_shadow_game.flag(line);
}

// The summary line, fields (v1): v, t (wall ms), played (this player was in the game; false for a replay or
// spectating), game_s, ticks (Live Client answers), plans (re-plans), first_plan_s (game start to the first plan, null
// if none), engine_impl (native|js at the end), native_version, served_version, offers / closed (each reader Offer and
// Closed line as logged: t, offer|closed, reroll, level, gt, pick, picked), readers (their end line: picked, rounds,
// reads, failed, errors; null if they never ended), flags, flag_kinds ({"kind:what": n}), peak_cpu_pct, peak_mem_mb
// (once-a-minute samples), began_ms (wall ms when this summary's clock started: the readers' "t" in offers / closed /
// notes is seconds after it), readers_notes (quiet, resume and no_player_row lines: why a screen could go unseen).
void write_shadow_summary(bool played, const char* impl, const std::string& native_ver, const std::string& served_ver) {
  nlohmann::json j;
  {
    std::lock_guard<std::mutex> lk(g_shadow_game.mu);
    const auto& g = g_shadow_game;
    j = {{"v", 1},
         {"t", std::chrono::duration_cast<std::chrono::milliseconds>(
                   std::chrono::system_clock::now().time_since_epoch()).count()},
         {"played", played},
         {"game_s", std::chrono::duration<double>(std::chrono::steady_clock::now() - g.began).count()},
         {"began_ms", std::chrono::duration_cast<std::chrono::milliseconds>(
                          std::chrono::system_clock::now().time_since_epoch() -
                          std::chrono::duration_cast<std::chrono::system_clock::duration>(
                              std::chrono::steady_clock::now() - g.began))
                          .count()},
         {"ticks", g.ticks},
         {"plans", g.plans},
         {"first_plan_s", g.first_plan_s < 0 ? nlohmann::json(nullptr) : nlohmann::json(g.first_plan_s)},
         {"engine_impl", impl},
         {"native_version", native_ver},
         {"served_version", served_ver},
         {"offers", g.offers},
         {"closed", g.closed},
         {"readers", g.readers_end},
         {"readers_quiet", g.quiet},
         {"readers_notes", g.notes},
         {"flags", g.flags},
         {"flag_kinds", g.flag_kinds},
         {"sheets", g.sheets},
         {"peak_cpu_pct", g.peak_cpu},
         {"peak_mem_mb", g.peak_mb}};
  }
  const std::string line = j.dump();
  g_logs.raw("shadow.jsonl", line);
#ifdef DEEPARAM_OWNER
  // the desktop app's recording folder, only when its recording is on (the folder exists): filed with the game there
  if (const wchar_t* appdata = _wgetenv(L"APPDATA")) {
    const std::filesystem::path offers = std::filesystem::path(appdata) / L"com.deeparam.app" / L"offers";
    std::error_code ec;
    if (std::filesystem::is_directory(offers, ec)) {
      std::ofstream f(offers / L"shadow.jsonl", std::ios::app | std::ios::binary);
      f << line << "\n";
      // the readers' own logs for this game, so a misread (wrong card, missed round, a quiet reader) can be traced
      // from the upload without the PC (Kalista 2026-12-06): one line per log line, {"f": file, "r": its line};
      // at most 4 MB in all, the small logs first
      std::ofstream r(offers / L"shadow-readers.jsonl", std::ios::app | std::ios::binary);
      size_t left = 4u << 20;
      for (const wchar_t* name : {L"readers.jsonl", L"hud.jsonl", L"clicks.jsonl", L"flags.jsonl", L"reads.jsonl"}) {
        std::ifstream in(g_logs.dir() / name, std::ios::binary);
        const std::string fname = std::filesystem::path(name).string();
        for (std::string l; left > 0 && std::getline(in, l);) {
          if (!l.empty() && l.back() == '\r') l.pop_back();
          if (l.empty() || l.front() != '{') continue;
          const std::string out = "{\"f\":\"" + fname + "\",\"r\":" + l + "}\n";
          if (out.size() > left) { left = 0; break; }
          r << out;
          left -= out.size();
        }
      }
    }
  }
#endif
}

std::atomic<bool> g_quit{false};
std::atomic<bool> g_changed{true};

// The site's data the companion loads (same files, same order), as engine-host globals.
const char* kData[][2] = {{"overlay", "/data/overlay.json"},
                          {"damage_types", "/data/damage-types.json"},
                          {"augment_picks", "/data/augment-picks.json"},
                          {"team_fit", "/data/team-fit.json"},
                          {"mechanism_profiles", "/data/mechanism-profiles.json"},
                          {"why_best", "/data/why-best.json"}};

// The native-vs-JS check at load: one plan call on a fixed game (Live Client Data shape, through liveGame as in game).
const char* kCheckLive = R"({"activePlayer":{"riotId":"Me#NA1","currentGold":1250,
  "championStats":{"critChance":0.25,"attackSpeed":1.3,"abilityHaste":10},
  "abilities":{"Q":{"abilityLevel":5},"W":{"abilityLevel":2},"E":{"abilityLevel":3},"R":{"abilityLevel":2}}},
  "allPlayers":[
  {"riotId":"Me#NA1","team":"ORDER","level":11,"rawChampionName":"game_character_displayname_Caitlyn",
   "scores":{"kills":5,"deaths":3,"assists":7},"items":[{"slot":0,"itemID":3006},{"slot":1,"itemID":3031}]},
  {"riotId":"A#NA1","team":"ORDER","level":10,"rawChampionName":"game_character_displayname_Leona","items":[]},
  {"riotId":"B#NA1","team":"CHAOS","level":11,"rawChampionName":"game_character_displayname_Ahri","items":[{"slot":0,"itemID":3089}]},
  {"riotId":"C#NA1","team":"CHAOS","level":12,"rawChampionName":"game_character_displayname_Garen","items":[{"slot":0,"itemID":3068}]},
  {"riotId":"D#NA1","team":"CHAOS","level":10,"rawChampionName":"game_character_displayname_Lux","items":[]},
  {"riotId":"E#NA1","team":"CHAOS","level":11,"rawChampionName":"game_character_displayname_Jinx","items":[{"slot":0,"itemID":3031}]},
  {"riotId":"F#NA1","team":"ORDER","level":9,"rawChampionName":"game_character_displayname_Nami","items":[]}]})";
const char* kCheckArgs =
    "(() => { const g = liveGame(__check_live, 600, [], null); if (!g) return null;"
    " const champ = overlay.champions.find((c) => c.id.toLowerCase() === g.champ.toLowerCase()) ?? overlay.champions[0];"
    " return [{ champ, kinds: damage_types, picks: augment_picks, fit: team_fit, game: { ...g, champ: champ.id },"
    " taken: [], why: why_best, profiles: mechanism_profiles }]; })()";

// The low-priority worker: loads the engine and data once, then follows the game every 2 s.
void worker_body() {
  SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
  // The C++ engine (apps/native/engine), declared first so it outlives the host. The host routes the engine calls to
  // it only while it is the same engine version as the site's live engine.js and answers the same (choose_impl).
  deeparam::Engine native;
  deeparam::EngineHost host;
  host.attach_native(&native);
  std::string err;
  const auto dir = exe_dir();
  const std::string bundled = read_file(dir / "engine.js");
  std::string bundled_ver;
  deeparam::engine_ok(bundled, &bundled_ver, nullptr);
  bool engine = host.load(bundled, &err) && host.load(read_file(dir / "live_game.js"), &err);
  g_logs.line("app.jsonl", "\"start\":true,\"shadow\":true,\"engine\":" + std::string(engine ? "true" : "false") +
                               (engine ? "" : ",\"err\":" + jstr(err)));
  // The site's data, retried with backoff until it loads (never gives up: Nico 2026-11-29).
  bool ready = false, refresh = false;
  int wait_s = 5;
  auto next_try = std::chrono::steady_clock::now();
  Health health;
  auto next_health = std::chrono::steady_clock::now();
  bool was_in_game = false;
  bool played = false;  // this game had this player in it (not a replay or spectating)
  auto last_seen = std::chrono::steady_clock::now();
  std::string last_next, last_key, taken = "[]";
  std::string pivot;  // the current switch's line ("AP build: escAPADe"), empty while the usual build holds
  auto pivot_until = std::chrono::steady_clock::now();
  bool dead = false;
  std::string last_sheet;  // level, items and augments of the last stat sheet logged
  const auto start = std::chrono::steady_clock::now();
  // The screen readers (apps/native/readers): augment offers, rerolls and picks, HUD icons, headliner, Tab (owner),
  // death recap and anvil text. Shadow mode only for now: they read and log, nothing is shown. They capture only
  // while a screen may be up and it can't cost a fight (dead, the start platform, a screen up), and go logging-only
  // for the rest of a game if they ever cost more than 2% CPU or a 50 ms frame read (Nico 2026-11-29).
  std::unique_ptr<readers::Readers> screen;
  std::string picks_json;
  // Which engine runs (rebuild thread 2026-11-30): native only when its ENGINE_VERSION equals the site's live
  // /engine/build-engine.js and both answer one plan call the same; JavaScript otherwise. A difference at load or a
  // native error turns native off for the rest of the session (a difference is a read_conflict flag, what
  // "engine_native_vs_js", for the test-case miner). While native runs the JavaScript copies of the feeds are dropped
  // (idle memory), so there is no per-game comparison; the engines' parity is CI's (golden calls, archive replays).
  std::string js_ver = bundled_ver;
  bool js_live = false, native_bad = false;
  std::string pending_flag;
  const std::string native_ver = deeparam::Engine::version();
  auto log_impl = [&](const std::string& extra) {
    g_logs.line("app.jsonl", "\"engine_impl\":" + jstr(host.native_on() ? "native" : "js") + ",\"native_version\":" +
                                 jstr(native_ver) + ",\"js_version\":" + jstr(js_ver) +
                                 ",\"js_live\":" + (js_live ? "true" : "false") + extra);
  };
  auto conflict = [&](const std::string& detail, const char* when, const std::string& champ, const nlohmann::json& t) {
    native_bad = true;
    host.set_native(false);
    auto d = nlohmann::json::parse(detail, nullptr, false);
    nlohmann::json f = {{"at", std::chrono::duration<double>(std::chrono::system_clock::now().time_since_epoch()).count()},
                        {"gameId", nullptr},
                        {"t", t},
                        {"kind", "read_conflict"},
                        {"what", "engine_native_vs_js"},
                        {"champ", champ},
                        {"augments", nlohmann::json::array()},
                        {"items", nlohmann::json::array()},
                        {"expected", d.is_object() ? d.value("js", "") : ""},
                        {"seen", d.is_object() ? d.value("native", "") : detail},
                        {"note", std::string("plan differs (") + when + "), from char " +
                                     (d.is_object() ? std::to_string(d.value("at", 0)) : "?") + "; JavaScript runs"},
                        {"js_version", js_ver},
                        {"native_version", native_ver}};
    log_impl(",\"engine_native_vs_js\":" + f.dump());
#ifdef DEEPARAM_OWNER
    if (was_in_game) write_flag(f.dump());
    else pending_flag = f.dump();  // flags live in a game's folder: the next game's
#endif
  };
  std::string stale_said;  // the served engine version last reported as newer than the built-in one
  auto choose_impl = [&]() {
    bool use = js_live && js_ver == native_ver && !native_bad;
    std::string detail, e3;
    if (use && host.set_global_json("__check_live", kCheckLive, &e3)) {
      host.set_native(false);
      auto same = host.native_same("plan", kCheckArgs, &detail, &e3);
      if (!same || !*same) {
        conflict(same ? detail : e3, "load", "Caitlyn", nullptr);
        return;
      }
    }
    const bool was_native = host.native_on();
    host.set_native(use);
    log_impl(detail.empty() ? "" : ",\"check\":" + detail);
    // The site's engine moved past the one built in (every engine merge does): JavaScript runs, right but heavier,
    // until the overlay is rebuilt. Said once per served version, and flagged in the owner build, so the after-game
    // check sees it.
    if (!use && !native_bad && js_live && js_ver != native_ver && stale_said != js_ver) {
      stale_said = js_ver;
      PROCESS_MEMORY_COUNTERS pm{};
      GetProcessMemoryInfo(GetCurrentProcess(), &pm, sizeof(pm));
      char mb[32];
      snprintf(mb, sizeof(mb), "%.1f", pm.WorkingSetSize / 1048576.0);
      g_logs.line("app.jsonl", "\"engine_impl_switch\":{\"from\":" + jstr(was_native ? "native" : "js") +
                                   ",\"to\":\"js\",\"native\":" + jstr(native_ver) + ",\"served\":" + jstr(js_ver) +
                                   ",\"mem_mb\":" + mb + "}");
#ifdef DEEPARAM_OWNER
      nlohmann::json f = {
          {"at", std::chrono::duration<double>(std::chrono::system_clock::now().time_since_epoch()).count()},
          {"gameId", nullptr}, {"t", nullptr}, {"kind", "new_situation"}, {"what", "engine_stale"},
          {"champ", ""}, {"augments", nlohmann::json::array()}, {"items", nlohmann::json::array()},
          {"expected", native_ver}, {"seen", js_ver},
          {"note", "the site's engine is newer than the overlay's built-in one; JavaScript runs until a rebuild"}};
      if (was_in_game) write_flag(f.dump());
      else pending_flag = f.dump();
#endif
    }
  };
  while (!g_quit) {
    const auto now = std::chrono::steady_clock::now();
    // Loads before the first game and again after each game (the overlay runs for days; the site's data updates daily
    // and its engine with every engine merge). All files or none, so a game never mixes two versions.
    if (engine && (!ready || (refresh && !was_in_game)) && now >= next_try) {
      std::vector<std::string> got;
      for (const auto& d : kData) {
        std::wstring path(d[1], d[1] + strlen(d[1]));
        got.push_back(http_get(L"deeparam.com", INTERNET_DEFAULT_HTTPS_PORT, path.c_str(), false));
        if (got.back().empty()) {
          g_logs.line("app.jsonl", "\"data\":" + jstr(d[0]) + ",\"ok\":false,\"retry_s\":" + std::to_string(wait_s));
          break;
        }
      }
      bool all = got.size() == std::size(kData) && !got.back().empty();
      for (size_t i = 0; all && i < got.size(); ++i) all = host.set_global_json(kData[i][0], got[i], &err);
      if (all) {
        g_logs.line("app.jsonl", "\"data\":\"all\",\"ok\":true");
        // The site's live engine (what Nico's PC app loads), checked in a scratch host first, so every engine merge
        // and its tuning reach the overlay without a rebuild; the bundled copy (or the last good one) stays otherwise.
        std::string live = http_get(L"deeparam.com", INTERNET_DEFAULT_HTTPS_PORT, L"/engine/build-engine.js", false);
        std::string ver, e2;
        const bool ok = deeparam::engine_ok(live, &ver, &e2) && host.load(live, &e2);
        g_logs.line("app.jsonl", "\"engine_live\":" + std::string(ok ? "true" : "false") + ",\"bundled\":" +
                                     jstr(bundled_ver) + (ok ? ",\"version\":" + jstr(ver) : ",\"err\":" + jstr(e2)));
        if (ok) js_ver = ver, js_live = true;
        choose_impl();
        // the data just loaded twice (the engines' check) and one copy went: give the freed pages back
        HeapCompact(GetProcessHeap(), 0);
        ready = true, refresh = false, wait_s = 5;
        for (size_t i = 0; i < got.size(); ++i)
          if (std::string(kData[i][0]) == "augment_picks") picks_json = got[i];
        // the screen readers start once, on the first full load (not on each between-game refresh)
        if (g_shadow && !screen && !picks_json.empty()) {
          readers::Options o;
          o.log_dir = log_root().wstring();
#ifdef DEEPARAM_OWNER
          o.owner = true;
#else
          o.owner = wcsstr(GetCommandLineW(), L"--owner") != nullptr;
#endif
          o.names_json = picks_json;
          o.shadow = true;
          // owner build: the readers' read_conflict flags go in this game's flags.jsonl, next to the overlay's own
          screen = std::make_unique<readers::Readers>(std::move(o), [](const readers::ReaderEvent& e) {
            if (e.kind == readers::ReaderEvent::Kind::Flag) write_flag(e.line);
            // the summary's rounds: what the readers saw, and their own end-of-game totals
            if (e.kind == readers::ReaderEvent::Kind::Offer || e.kind == readers::ReaderEvent::Kind::Closed ||
                e.kind == readers::ReaderEvent::Kind::Game) {
              auto j = nlohmann::json::parse(e.line, nullptr, false);
              if (j.is_object()) {
                std::lock_guard<std::mutex> lk(g_shadow_game.mu);
                if (e.kind == readers::ReaderEvent::Kind::Offer) g_shadow_game.offers.push_back(j);
                else if (e.kind == readers::ReaderEvent::Kind::Closed) g_shadow_game.closed.push_back(j);
                else if (j.value("game", "") == "end") g_shadow_game.readers_end = j;
              }
            }
            // the self-check sent the readers to logging only (a slow frame read or CPU): when and why, in the summary
            if (e.kind == readers::ReaderEvent::Kind::Health && e.line.find("\"quiet\":\"") != std::string::npos) {
              auto j = nlohmann::json::parse(e.line, nullptr, false);
              std::lock_guard<std::mutex> lk(g_shadow_game.mu);
              if (j.is_object() && g_shadow_game.quiet.is_null()) g_shadow_game.quiet = j;
            }
            if (e.kind == readers::ReaderEvent::Kind::Health &&
                (e.line.find("\"quiet\":\"") != std::string::npos || e.line.find("\"resume\"") != std::string::npos ||
                 e.line.find("\"no_player_row\"") != std::string::npos)) {
              auto j = nlohmann::json::parse(e.line, nullptr, false);
              std::lock_guard<std::mutex> lk(g_shadow_game.mu);
              if (j.is_object() && g_shadow_game.notes.size() < 20) g_shadow_game.notes.push_back(j);
            }
            // capture setup at reader start (borderless access asked outside a game): one app.jsonl line
            if (e.kind == readers::ReaderEvent::Kind::Capture && e.line.find("\"prepare\"") != std::string::npos)
              g_logs.line("app.jsonl", "\"readers_capture\":" + e.line);
          });
          screen->start();
          g_logs.line("app.jsonl", "\"readers\":\"started\"");
        }
      } else {
        next_try = now + std::chrono::seconds(wait_s);
        wait_s = std::min(wait_s * 2, 600);
      }
    }
    const auto t0 = std::chrono::steady_clock::now();
    std::string data = ready ? http_get(L"127.0.0.1", 2999, L"/liveclientdata/allgamedata", true) : "";
    const double fetch_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    View v;
    if (!data.empty()) {
      last_seen = std::chrono::steady_clock::now();
      if (was_in_game) {
        std::lock_guard<std::mutex> lk(g_shadow_game.mu);
        ++g_shadow_game.ticks;
      }
      if (!was_in_game) {
        g_logs.new_game();
        g_shadow_game.reset();
        g_logs.line("game.jsonl", "\"game\":\"start\"");
        if (screen) screen->set_game_dir(g_logs.dir().wstring());
        was_in_game = true;
        played = false;
        last_next.clear();
        last_key.clear();
        pivot.clear();
        last_sheet.clear();
        host.eval_json("(flagsReset(), globalThis.__plan = null, 0)", &err);
#ifdef DEEPARAM_OWNER
        if (!pending_flag.empty()) write_flag(pending_flag), pending_flag.clear();
#endif
      }
    } else if (was_in_game && std::chrono::steady_clock::now() - last_seen > std::chrono::seconds(30)) {
      // played false: liveGame found this player in no tick all game (a replay or spectating: activePlayer matches no
      // allPlayers row), so game checks and the test-case miner can leave it out
      g_logs.line("game.jsonl", std::string("\"game\":\"end\",\"played\":") + (played ? "true" : "false"));
      // the game is over: the readers end theirs and go idle (synchronously since #990), so the summary after has
      // their end line
      // under its own try (the readers end their game on this thread since #990), so the summary is still written
      try {
        if (screen) screen->on_live("");
      } catch (const std::exception& e) {
        g_logs.line("app.jsonl", "\"fatal\":\"readers end\",\"what\":" + jstr(e.what()));
      } catch (...) {
        g_logs.line("app.jsonl", "\"fatal\":\"readers end\",\"what\":\"unknown\"");
      }
      write_shadow_summary(played, host.native_on() ? "native" : "js", native_ver, js_ver);
      if (screen) screen->set_game_dir(L"");
      g_logs.end_game();
      was_in_game = false;
      refresh = true, next_try = std::chrono::steady_clock::now();
    }
    // Re-plan only when what the plan depends on changed, or while dead (Nico 2026-11-29: work on death timers is
    // fine); otherwise a tick is one fetch and one small call, so a quiet stretch of the game costs next to nothing.
    if (screen && !data.empty()) screen->on_live(data);
    bool replan = false;
    if (!data.empty() && host.set_global_json("live", data, &err)) {
      auto key = host.eval_json("liveKey(live)", &err);
      std::string k = key ? *key : "";
      // the augments taken so far (screen readers) change the plan too: an augment's own skill order, its items
      taken = "[";
      if (screen)
        for (auto id : screen->picked()) taken += (taken.size() > 1 ? "," : "") + std::to_string(id);
      taken += "]";
      k += taken;
      dead = k.find("\"dead\":true") != std::string::npos;
      replan = k != last_key || dead;
      last_key = k;
    }
    if (replan) {
      const double t = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
      const auto e0 = std::chrono::steady_clock::now();
      // E.plan as the companion calls it (apps/desktop/ui/companion.html renderItems), on the same game state.
      host.eval_json(
          "(globalThis.__opts = null, globalThis.__opts = (() => { const g = liveGame(live, " + std::to_string(t) +
              ", [], null); if (!g) return null;"
              " const champ = overlay.champions.find((c) => c.id.toLowerCase() === g.champ.toLowerCase());"
              " if (!champ) return null;"
              " return { champ, kinds: damage_types, picks: augment_picks, fit: team_fit, game: g,"
              " taken: " + taken + ", why: why_best, profiles: mechanism_profiles }; })()) && __opts.champ.id",
          &err);
      auto out = host.eval_json(
          "(() => { const o = globalThis.__opts; if (!o) return null; const p = DeepEngine.plan(o);"
          " globalThis.__plan = p; return { next: (p.next ?? []).slice(0, 2).map((x) => x.name ?? ''),"
          " skill: skillCue(p, o.game, o.taken), why: pivotLine(p), sell: critSellCue(o.champ, o.game, critKeepLast(o)) }; })()",
          &err);
      const double eval_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - e0).count();
      const bool ran_native = host.native_on();
      if (ran_native) {
        // a native call that failed ran in JavaScript; stop using native for the session
        const std::string ne = host.take_native_error();
        if (!ne.empty()) {
          native_bad = true;
          host.set_native(false);
          log_impl(",\"engine_native_error\":" + ne);
        }
      }
      v.in_game = true;
      if (!played) {
        // this player is in the game (a known champion or not): a replay or spectating has no activePlayer row
        auto me = host.eval_json("!!liveGame(live, 0, [], null)", &err);
        played = me && *me == "true";
      }
      {
        std::lock_guard<std::mutex> lk(g_shadow_game.mu);
        ++g_shadow_game.plans;
        if (out && *out != "null" && g_shadow_game.first_plan_s < 0)
          g_shadow_game.first_plan_s =
              std::chrono::duration<double>(std::chrono::steady_clock::now() - g_shadow_game.began).count();
      }
      if (out && *out != "null") {
        auto o = nlohmann::json::parse(*out, nullptr, false);
        if (o.is_object()) {
          for (const auto& n : o.value("next", nlohmann::json::array()))
            if (n.is_string()) v.next.push_back(n.get<std::string>());
          if (o.contains("skill") && o["skill"].is_string()) v.skill = o["skill"].get<std::string>();
          if (o.contains("sell") && o["sell"].is_string()) v.sell = o["sell"].get<std::string>();
          // a new switch shows its reason for 20 s (then again on each death), so it's seen without staying on screen
          const std::string w = o.contains("why") && o["why"].is_string() ? o["why"].get<std::string>() : "";
          if (w != pivot) {
            pivot = w;
            pivot_until = std::chrono::steady_clock::now() + std::chrono::seconds(20);
          }
        }
      }
      char ms[96];
      snprintf(ms, sizeof(ms), "\"fetch_ms\":%.1f,\"eval_ms\":%.1f", fetch_ms, eval_ms);
      const std::string next = out ? *out : "null";
      // every tick's timing; the plan only when it changes
      g_logs.line("ticks.jsonl", std::string(ms) + ",\"impl\":" + jstr(ran_native ? "native" : "js") +
                                     (out ? "" : ",\"err\":" + jstr(err)) +
                                     (next != last_next ? ",\"next\":" + next : ""));
      last_next = next;
#ifdef DEEPARAM_OWNER
      // Owner build: the game's own stat sheet each time level, items or augments change, so the simulator's stats
      // can be checked against the game's (interactions thread, 2026-11-30). One line per change, append only.
      if (auto sh = host.eval_json("statSheet(live, " + taken + ")", &err); sh && *sh != "null") {
        auto j = nlohmann::json::parse(*sh, nullptr, false);
        if (j.is_object()) {
          const std::string sig = j.value("sig", "");
          if (sig != last_sheet) {
            last_sheet = sig;
            j.erase("sig");
            g_logs.line("stats.jsonl", j.dump().substr(1, j.dump().size() - 2));
            std::lock_guard<std::mutex> lk(g_shadow_game.mu);
            if (g_shadow_game.sheets.size() < 400) g_shadow_game.sheets.push_back(j);
          }
        }
      }
      // Owner build: situations the test set hasn't seen, one JSON line each, for the test-case miner (DeepARAM-PC
      // tools/replay/mine.py overlay_flags). Same tick as the plan, append only.
      auto fl = host.eval_json("liveFlags(liveGame(live, " + std::to_string(t) +
                                   ", [], null), globalThis.__plan, damage_types.recipes, live.gameData?.gameTime ?? null, " + taken + ")"
                                   ".map((f) => ({ at: Date.now() / 1000, ...f }))",
                               &err);
      if (fl && *fl != "[]") {
        auto arr = nlohmann::json::parse(*fl, nullptr, false);
        if (arr.is_array())
          for (const auto& f : arr) write_flag(f.dump());
      }
#endif
    }
    if (g_shadow && std::chrono::steady_clock::now() >= next_health) {
      g_logs.line(was_in_game ? "health.jsonl" : "app.jsonl", health.sample() +
                                                                ",\"in_game\":" + (was_in_game ? "true" : "false"));
      if (was_in_game) {
        std::lock_guard<std::mutex> lk(g_shadow_game.mu);
        g_shadow_game.peak_cpu = std::max(g_shadow_game.peak_cpu, health.pct_now);
        g_shadow_game.peak_mb = std::max(g_shadow_game.peak_mb, health.mb_now);
      }
      next_health = std::chrono::steady_clock::now() + std::chrono::seconds(60);
    }
    if (!data.empty() && !replan) {
      std::lock_guard<std::mutex> lk(g_view_mu);
      v = g_view;  // nothing the plan reads changed: keep what's shown
      v.in_game = true;
    }
    v.why = v.in_game && !pivot.empty() && (dead || std::chrono::steady_clock::now() < pivot_until) ? pivot : "";
    {
      std::lock_guard<std::mutex> lk(g_view_mu);
      if (v.in_game != g_view.in_game || v.next != g_view.next || v.skill != g_view.skill || v.why != g_view.why || v.sell != g_view.sell) {
        g_view = v;
        g_changed = true;
      }
    }
    for (int i = 0; i < 20 && !g_quit; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(100));
  }
}

// ---- Window and DirectX 11 ---------------------------------------------------------------------------------------

ID3D11Device* g_dev = nullptr;
ID3D11DeviceContext* g_ctx = nullptr;
IDXGISwapChain* g_swap = nullptr;
ID3D11RenderTargetView* g_rtv = nullptr;

void make_rtv() {
  ID3D11Texture2D* back = nullptr;
  if (SUCCEEDED(g_swap->GetBuffer(0, IID_PPV_ARGS(&back)))) {
    g_dev->CreateRenderTargetView(back, nullptr, &g_rtv);
    back->Release();
  }
}

void drop_rtv() {
  if (g_rtv) g_rtv->Release(), g_rtv = nullptr;
}

bool make_device(HWND hwnd) {
  DXGI_SWAP_CHAIN_DESC sd{};
  sd.BufferCount = 2;
  sd.BufferDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
  sd.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
  sd.OutputWindow = hwnd;
  sd.SampleDesc.Count = 1;
  sd.Windowed = TRUE;
  sd.SwapEffect = DXGI_SWAP_EFFECT_DISCARD;
  const D3D_FEATURE_LEVEL levels[] = {D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_0};
  D3D_FEATURE_LEVEL got;
  if (FAILED(D3D11CreateDeviceAndSwapChain(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, levels, 2,
                                           D3D11_SDK_VERSION, &sd, &g_swap, &g_dev, &got, &g_ctx)))
    return false;
  make_rtv();
  return true;
}

void drop_device() {
  drop_rtv();
  if (g_swap) g_swap->Release(), g_swap = nullptr;
  if (g_ctx) g_ctx->Release(), g_ctx = nullptr;
  if (g_dev) g_dev->Release(), g_dev = nullptr;
}

// The worker with its way out on record (2026-12-03: a new shadow build left about 4 s after start with no crash line,
// no Windows error report and no exit line): an exception that gets out is logged and the worker starts again after
// 30 s; std::terminate (per thread on Windows) and the process's own exit are logged too.
void on_terminate() {
  g_logs.line("app.jsonl", "\"fatal\":\"terminate\"");
  std::abort();
}

void worker() {
  std::set_terminate(on_terminate);
  while (!g_quit) {
    try {
      worker_body();
      return;
    } catch (const std::exception& e) {
      g_logs.line("app.jsonl", "\"fatal\":\"worker\",\"what\":" + jstr(e.what()) + ",\"restart_s\":30");
    } catch (...) {
      g_logs.line("app.jsonl", "\"fatal\":\"worker\",\"what\":\"unknown\",\"restart_s\":30");
    }
    for (int i = 0; i < 300 && !g_quit; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(100));
  }
}

LRESULT CALLBACK wnd_proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (ImGui_ImplWin32_WndProcHandler(h, m, w, l)) return 1;
  switch (m) {
    case WM_SIZE:
      if (g_swap && w != SIZE_MINIMIZED) {
        drop_rtv();
        g_swap->ResizeBuffers(0, LOWORD(l), HIWORD(l), DXGI_FORMAT_UNKNOWN, 0);
        make_rtv();
      }
      return 0;
    case WM_NCHITTEST:
      return HTTRANSPARENT;  // never takes a click
    case WM_DESTROY:
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(h, m, w, l);
}

// League's game window on screen (client area), if it's up.
bool league_rect(RECT* r, bool* front) {
  HWND lol = FindWindowW(nullptr, L"League of Legends (TM) Client");
  if (!lol || IsIconic(lol)) return false;
  RECT c;
  GetClientRect(lol, &c);
  POINT tl{0, 0};
  ClientToScreen(lol, &tl);
  *r = {tl.x, tl.y, tl.x + c.right, tl.y + c.bottom};
  *front = GetForegroundWindow() == lol;
  return c.right > 0 && c.bottom > 0;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR cmd, int) {
  g_shadow = cmd && wcsstr(cmd, L"--shadow") != nullptr;
  // One overlay at a time (the shadow test build has its own name, so it never blocks the real one).
  HANDLE one = CreateMutexW(nullptr, TRUE, g_shadow ? L"DeepARAM-overlay-shadow" : L"DeepARAM-overlay");
  if (GetLastError() == ERROR_ALREADY_EXISTS) return 0;
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);

  if (g_shadow) {
    // No window, no DirectX, nothing on screen: the worker runs and logs until Windows signs out or shuts down.
    SetUnhandledExceptionFilter(on_crash);
    std::atexit([] { g_logs.line("app.jsonl", "\"exit\":\"process\""); });
    // terminate and abort skip the crash filter, so each gets its own line (set on this thread too, in case the CRT
    // keeps the terminate handler per thread)
    std::set_terminate(on_terminate);
    std::signal(SIGABRT, [](int) { g_logs.line("app.jsonl", "\"fatal\":\"abort\""); });
    std::thread work(worker);
    work.join();
    g_logs.line("app.jsonl", "\"exit\":\"worker returned\"");
    ReleaseMutex(one);
    CloseHandle(one);
    return 0;
  }

  WNDCLASSEXW wc{sizeof(wc), CS_CLASSDC, wnd_proc, 0, 0, inst, nullptr, nullptr, nullptr, nullptr, L"DeepARAMOverlay",
                 nullptr};
  RegisterClassExW(&wc);
  // Topmost, click-through (layered + transparent), never activated, not in the taskbar or Alt+Tab.
  HWND hwnd = CreateWindowExW(WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                              wc.lpszClassName, L"DeepARAM", WS_POPUP, 0, 0, 1, 1, nullptr, nullptr, inst, nullptr);
  SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
  MARGINS all{-1, -1, -1, -1};
  DwmExtendFrameIntoClientArea(hwnd, &all);  // the DirectX surface's alpha shows the game through
  if (!make_device(hwnd)) {
    drop_device();
    return 1;
  }

  IMGUI_CHECKVERSION();
  ImGui::CreateContext();
  ImGui::GetIO().IniFilename = nullptr;
  ImGui::StyleColorsDark();
  ImGui_ImplWin32_Init(hwnd);
  ImGui_ImplDX11_Init(g_dev, g_ctx);

  std::thread work(worker);
  bool shown = false;
  RECT last{};
  MSG msg{};
  while (!g_quit) {
    while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
      if (msg.message == WM_QUIT) g_quit = true;
    }
    if (g_quit) break;
    RECT r;
    bool front = false;
    View v;
    {
      std::lock_guard<std::mutex> lk(g_view_mu);
      v = g_view;
    }
    const bool want = league_rect(&r, &front) && front && v.in_game;
    if (want != shown) {
      ShowWindow(hwnd, want ? SW_SHOWNOACTIVATE : SW_HIDE);
      shown = want;
      g_changed = true;
    }
    if (want && memcmp(&r, &last, sizeof(r)) != 0) {
      SetWindowPos(hwnd, HWND_TOPMOST, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOACTIVATE);
      last = r;
      g_changed = true;
    }
    // Drawn only when something changed; otherwise the overlay costs nothing per frame.
    if (shown && g_changed.exchange(false)) {
      ImGui_ImplDX11_NewFrame();
      ImGui_ImplWin32_NewFrame();
      ImGui::NewFrame();
      if (!v.next.empty() || !v.skill.empty() || !v.why.empty() || !v.sell.empty()) {
        const float w = static_cast<float>(r.right - r.left);
        ImGui::SetNextWindowPos(ImVec2(w - 16.0f, 16.0f), ImGuiCond_Always, ImVec2(1.0f, 0.0f));
        ImGui::SetNextWindowBgAlpha(0.6f);
        ImGui::Begin("next", nullptr,
                     ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoInputs |
                         ImGuiWindowFlags_NoFocusOnAppearing | ImGuiWindowFlags_NoNav);
        // the ability to level, only when the build, an augment, a split or the Archmage route changed the usual order
        // (Nico 2026-11-30); a highlight, never an input
        // why the build switched (Nico 2026-11-30: one line, the pivot is the hardest part to trust)
        if (!v.why.empty()) ImGui::TextColored(ImVec4(0.95f, 0.78f, 0.35f, 1.0f), "%s", v.why.c_str());
        if (!v.skill.empty()) ImGui::TextColored(ImVec4(0.35f, 0.7f, 1.0f, 1.0f), "Level %s", v.skill.c_str());
        if (!v.next.empty()) ImGui::TextUnformatted("Next");
        for (const auto& n : v.next) ImGui::TextUnformatted(n.c_str());
        // past 100% crit with every slot full: which crit item to sell first (Nico 2026-12-04), a label only
        if (!v.sell.empty()) ImGui::TextColored(ImVec4(0.95f, 0.45f, 0.4f, 1.0f), "Sell %s", v.sell.c_str());
        ImGui::End();
      }
      ImGui::Render();
      const float clear[4] = {0, 0, 0, 0};
      g_ctx->OMSetRenderTargets(1, &g_rtv, nullptr);
      g_ctx->ClearRenderTargetView(g_rtv, clear);
      ImGui_ImplDX11_RenderDrawData(ImGui::GetDrawData());
      g_swap->Present(1, 0);
    }
    // About 10 checks a second at most: placement and changes, never a busy loop.
    MsgWaitForMultipleObjects(0, nullptr, FALSE, 100, QS_ALLINPUT);
  }
  g_quit = true;
  work.join();
  ImGui_ImplDX11_Shutdown();
  ImGui_ImplWin32_Shutdown();
  ImGui::DestroyContext();
  drop_device();
  DestroyWindow(hwnd);
  ReleaseMutex(one);
  CloseHandle(one);
  return 0;
}
