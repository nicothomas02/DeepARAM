// engine_eval <engine.js> <data-dir> <expression-file>: loads engine.js, each <data-dir>/*.json as a global named
// after the file (overlay.json -> overlay, augment-picks.json -> augment_picks), evaluates the expression and
// prints its JSON. tests/parity.mjs runs the same in node and compares.
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <string>

#include "engine_host.h"

static std::string read(const std::filesystem::path& p) {
  std::ifstream f(p, std::ios::binary);
  std::stringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

int main(int argc, char** argv) {
  if (argc != 4) {
    std::fprintf(stderr, "usage: engine_eval <engine.js> <data-dir> <expression-file>\n");
    return 2;
  }
  deeparam::EngineHost host;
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
  auto out = host.eval_json(read(argv[3]), &err);
  if (!out) {
    std::fprintf(stderr, "%s\n", err.c_str());
    return 1;
  }
  std::fwrite(out->data(), 1, out->size(), stdout);
  std::fputc('\n', stdout);
  return 0;
}
