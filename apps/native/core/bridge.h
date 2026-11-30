// The companion page's bridge (apps/desktop/ui/companion.html runs unchanged): the page calls
// window.__TAURI_INTERNALS__.invoke(cmd, args) as it does in the Tauri app; here that posts {id, cmd, args} to the
// host (WebView2 postMessage), and the host answers by running window.__deeparamReply(id, ok, value).
// Portable (no Windows code), so it is tested on Linux too.
#pragma once
#include <functional>
#include <optional>
#include <string>

namespace deeparam {

struct BridgeHost {
  std::function<bool()> owner_pc;                       // owner build on the owner's PC
  std::function<void(const std::string&)> open_site;    // a site path, already checked by site_path_ok
  std::function<void(std::optional<bool>)> fullscreen;  // companion full screen: on, off, or toggle
  std::function<void(const std::string&)> shown_log;    // one JSON line of what the companion showed (owner)
  // The post-game review's simulator comparison (owner): runs `request` off the UI thread and calls `done` with the
  // answer (JSON) when it finishes. Answers that come later reach the page through `post` (a script to run).
  std::function<void(const std::string& request, std::function<void(const std::string&)> done)> sim_compare;
  std::function<void(const std::string& script)> post;
};

// The answer script for call `id`, for answers that come after bridge_handle returned (sim_compare).
std::string bridge_reply(long long id, bool ok, const std::string& value_json);

// The script every companion page starts with: the invoke stand-in, and the owner switch the page reads.
std::string bridge_init_script(bool owner);

// Same rule as the Tauri app's site_path_ok (main.rs): a path on the site, nothing else.
bool site_path_ok(const std::string& path);

// One message from the page; returns the script that answers it ("" when the message isn't a call).
std::string bridge_handle(const std::string& message, const BridgeHost& host);

}  // namespace deeparam
