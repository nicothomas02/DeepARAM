// The golden harness: the C++ engine answers every recorded TypeScript call byte for byte.
// Needs DEEPARAM_GOLDEN (a folder from tools/golden.mjs: calls.jsonl, outs.jsonl) and DEEPARAM_FEEDS (the six feeds);
// skipped without them. CI builds both from the checkout (apps/native/engine/tools/parity.sh).
#include <gtest/gtest.h>

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <map>
#include <sstream>

#include "deeparam/engine.h"

namespace fs = std::filesystem;

namespace {
std::string slurp(const fs::path& p) {
  std::ifstream f(p, std::ios::binary);
  std::ostringstream ss;
  ss << f.rdbuf();
  return ss.str();
}
}  // namespace

TEST(Golden, EveryCallMatchesTypeScript) {
  const char* g = std::getenv("DEEPARAM_GOLDEN");
  const char* d = std::getenv("DEEPARAM_FEEDS");
  if (!g || !d) GTEST_SKIP() << "set DEEPARAM_GOLDEN and DEEPARAM_FEEDS";
  deeparam::Engine e;
  for (const auto& f : fs::directory_iterator(d))
    if (f.path().extension() == ".json") ASSERT_TRUE(e.load(f.path().stem().string(), slurp(f.path())));
  std::ifstream calls(fs::path(g) / "calls.jsonl"), outs(fs::path(g) / "outs.jsonl");
  std::string c, o;
  std::map<std::string, std::pair<int, int>> by_fn;  // fn -> (ok, total)
  int shown = 0;
  size_t line = 0;
  while (std::getline(calls, c) && std::getline(outs, o)) {
    ++line;
    const size_t a = c.find("\"fn\":\"") + 6;
    const std::string fn = c.substr(a, c.find('"', a) - a);
    std::string got;
    try {
      got = e.call_line(c);
    } catch (const std::exception& ex) {
      got = std::string("!error: ") + ex.what();
    }
    auto& n = by_fn[fn];
    ++n.second;
    if (got == o) ++n.first;
    else if (shown++ < 10) ADD_FAILURE() << "line " << line << " " << fn << "\n want: " << o.substr(0, 600) << "\n got:  " << got.substr(0, 600);
  }
  for (const auto& [fn, n] : by_fn) {
    std::cout << fn << ": " << n.first << "/" << n.second << "\n";
    EXPECT_EQ(n.first, n.second) << fn;
  }
}
