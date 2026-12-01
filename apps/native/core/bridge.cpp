#include "bridge.h"

#include <nlohmann/json.hpp>

namespace deeparam {
using nlohmann::json;

std::string bridge_init_script(bool owner) {
  std::string s = R"JS((() => {
  let n = 0;
  const waiting = new Map();
  window.__deeparamReply = (id, ok, value) => {
    const p = waiting.get(id);
    if (!p) return;
    waiting.delete(id);
    (ok ? p[0] : p[1])(value);
  };
  window.__TAURI_INTERNALS__ = {
    invoke: (cmd, args) => new Promise((resolve, reject) => {
      const id = ++n;
      waiting.set(id, [resolve, reject]);
      window.chrome.webview.postMessage(JSON.stringify({ id, cmd, args: args || {} }));
    }),
  };
})();
)JS";
  if (owner) s += "window.DEEPARAM_OWNER = true;\n";
  return s;
}

bool site_path_ok(const std::string& path) {
  return !path.empty() && path[0] == '/' && path.rfind("//", 0) != 0 && path.find('\\') == std::string::npos &&
         path.size() < 200;
}

static std::string reply(const json& id, bool ok, const json& value) {
  // dump() escapes everything outside ASCII and every quote, so the value can't break out of the call
  return "window.__deeparamReply(" + id.dump() + "," + (ok ? "true" : "false") + "," +
         value.dump(-1, ' ', true) + ");";
}

std::string bridge_reply(long long id, bool ok, const std::string& value_json) {
  json v = json::parse(value_json, nullptr, false);
  if (v.is_discarded()) v = value_json;
  return reply(json(id), ok, v);
}

std::string bridge_handle(const std::string& message, const BridgeHost& host) {
  json m = json::parse(message, nullptr, false);
  if (!m.is_object() || !m.contains("id") || !m["id"].is_number_integer() || !m.contains("cmd") ||
      !m["cmd"].is_string())
    return "";
  const json id = m["id"];
  const std::string cmd = m["cmd"];
  const json args = m.contains("args") && m["args"].is_object() ? m["args"] : json::object();
  try {
    if (cmd == "owner_pc") return reply(id, true, host.owner_pc && host.owner_pc());
    if (cmd == "open_site") {
      std::string path = args.value("path", std::string());
      if (!site_path_ok(path)) return reply(id, false, "bad path");
      if (host.open_site) host.open_site(path);
      return reply(id, true, nullptr);
    }
    if (cmd == "companion_fullscreen") {
      std::optional<bool> on;
      if (args.contains("on") && args["on"].is_boolean()) on = args["on"].get<bool>();
      if (host.fullscreen) host.fullscreen(on);
      return reply(id, true, nullptr);
    }
    if (cmd == "shown_log") {
      if (host.shown_log && args.contains("line") && host.owner_pc && host.owner_pc())
        host.shown_log(args["line"].dump());
      return reply(id, true, nullptr);
    }
    if (cmd == "sim_compare") {
      // owner only, like the other owner-PC features; answered when the simulator finishes
      if (!(host.owner_pc && host.owner_pc()) || !host.sim_compare || !host.post)
        return reply(id, false, "unsupported: sim_compare");
      const long long n = id.get<long long>();
      auto post = host.post;
      host.sim_compare(args.dump(), [n, post](const std::string& answer) { post(bridge_reply(n, true, answer)); });
      return "";
    }
  } catch (const std::exception& e) {
    return reply(id, false, e.what());
  }
  // Not built yet in the native app (sharing, trends, prefs): the page treats a rejection as "not available".
  return reply(id, false, "unsupported: " + cmd);
}

}  // namespace deeparam
