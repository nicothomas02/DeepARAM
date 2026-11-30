// engine_eval <engine.js> <data-dir> <expression-file> [--native]: loads engine.js, each <data-dir>/*.json as a global
// named after the file (overlay.json -> overlay, augment-picks.json -> augment_picks), evaluates the expression and
// prints its JSON. tests/parity.mjs runs the same in node and compares. --native routes DeepEngine's engine calls to
// the C++ engine (EngineHost::attach_native), as the overlay does once the versions match.
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>

#include "deeparam/engine.h"
#include "engine_host.h"

static std::string read(const std::filesystem::path& p) {
  std::ifstream f(p, std::ios::binary);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

int main(int argc, char** argv) {
  const bool native = argc == 5 && std::string(argv[4]) == "--native";
  if (argc != 4 && !native) {
    std::fprintf(stderr, "usage: engine_eval <engine.js> <data-dir> <expression-file> [--native]\n");
    return 2;
  }
  deeparam::Engine engine;
  deeparam::EngineHost host;
  if (native) host.attach_native(&engine);
  std::string err;
  if (!host.load(read(argv[1]), &err)) {
    std::fprintf(stderr, "engine.js: %s\n", err.c_str());
    return 1;
  }
  for (const auto& e : std::filesystem::directory_iterator(argv[2])) {
    if (e.path().extension() != ".json") continue;
    std::string name = e.path().stem().string();
    for (char& c : name)
      if (!std::isalnum(static_cast<unsigned char>(c))) c = '_';
    if (!host.set_global_json(name, read(e.path()), &err)) {
      std::fprintf(stderr, "%s: %s\n", e.path().string().c_str(), err.c_str());
      return 1;
    }
  }
  if (native && !host.set_native(true)) {
    std::fprintf(stderr, "native route: no DeepEngine to route\n");
    return 1;
  }
  auto out = host.eval_json(read(argv[3]), &err);
  if (native) {
    // a call that fell back to JavaScript is a failure here
    const std::string ne = host.take_native_error();
    if (!ne.empty()) {
      std::fprintf(stderr, "native call failed: %s\n", ne.c_str());
      return 1;
    }
    auto n = host.eval_json("globalThis.__deeparam_native_calls", nullptr);
    if (!n || *n == "0") {
      std::fprintf(stderr, "native route: no call reached the C++ engine\n");
      return 1;
    }
  }
  if (!out) {
    std::fprintf(stderr, "%s\n", err.c_str());
    return 1;
  }
  std::fwrite(out->data(), 1, out->size(), stdout);
  std::fputc('\n', stdout);
  return 0;
}
