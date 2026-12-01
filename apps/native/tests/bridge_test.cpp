// The companion bridge: answers, path checks, and that nothing a page sends can break out of the reply script.
#include "bridge.h"

#include <cstdio>
#include <cstdlib>
#include <string>

static int failures = 0;
#define CHECK(c)                                                       \
  do {                                                                 \
    if (!(c)) {                                                        \
      std::fprintf(stderr, "%s:%d: CHECK(%s)\n", __FILE__, __LINE__, #c); \
      ++failures;                                                      \
    }                                                                  \
  } while (0)

int main() {
  using namespace deeparam;
  std::string opened;
  std::optional<bool> full = false;
  bool full_called = false;
  BridgeHost host;
  host.owner_pc = [] { return true; };
  host.open_site = [&](const std::string& p) { opened = p; };
  host.fullscreen = [&](std::optional<bool> on) { full = on; full_called = true; };

  CHECK(bridge_handle(R"({"id":1,"cmd":"owner_pc","args":{}})", host) == "window.__deeparamReply(1,true,true);");
  CHECK(bridge_handle(R"({"id":2,"cmd":"open_site","args":{"path":"/champions/Ahri"}})", host) ==
        "window.__deeparamReply(2,true,null);");
  CHECK(opened == "/champions/Ahri");
  opened.clear();
  CHECK(bridge_handle(R"({"id":3,"cmd":"open_site","args":{"path":"//evil.example"}})", host).find(",false,") !=
        std::string::npos);
  CHECK(opened.empty());
  CHECK(!site_path_ok("https://evil.example") && !site_path_ok("/a\\b") && site_path_ok("/tier-list"));
  CHECK(bridge_handle(R"({"id":4,"cmd":"companion_fullscreen","args":{"on":null}})", host) ==
        "window.__deeparamReply(4,true,null);");
  CHECK(full_called && !full.has_value());
  // unknown commands are rejected, with the command name escaped
  std::string r = bridge_handle(R"({"id":5,"cmd":"x\");alert(1);//","args":{}})", host);
  CHECK(r == "window.__deeparamReply(5,false,\"unsupported: x\\\");alert(1);//\");");  // the quote stays escaped
  CHECK(r.find("</script>") == std::string::npos);
  // not a call
  CHECK(bridge_handle("not json", host).empty());
  CHECK(bridge_handle(R"({"cmd":"owner_pc"})", host).empty());
  CHECK(bridge_init_script(true).find("DEEPARAM_OWNER = true") != std::string::npos);
  CHECK(bridge_init_script(false).find("DEEPARAM_OWNER") == std::string::npos);
  // sim_compare: owner only, answered later through post
  CHECK(bridge_handle(R"({"id":6,"cmd":"sim_compare","args":{"champ":"Jinx"}})", host).find("unsupported") !=
        std::string::npos);  // no simulator in this host
  std::string posted, request;
  host.post = [&](const std::string& s) { posted = s; };
  host.sim_compare = [&](const std::string& q, std::function<void(const std::string&)> done) {
    request = q;
    done(R"({"ok":true,"diff":0.04})");
  };
  CHECK(bridge_handle(R"({"id":7,"cmd":"sim_compare","args":{"champ":"Jinx"}})", host).empty());
  CHECK(request == R"({"champ":"Jinx"})");
  CHECK(posted == R"(window.__deeparamReply(7,true,{"diff":0.04,"ok":true});)");
  host.owner_pc = [] { return false; };
  CHECK(bridge_handle(R"({"id":8,"cmd":"sim_compare","args":{}})", host).find(",false,") != std::string::npos);
  if (failures) return EXIT_FAILURE;
  std::puts("bridge: ok");
  return EXIT_SUCCESS;
}
