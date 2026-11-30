// engine_cli: replays recorded engine calls through the C++ engine (golden harness, self-play, debugging).
//
//   engine_cli --data <feeds dir | feeds.json> --in calls.jsonl [--out outs.jsonl] [--expect outs.jsonl] [--fn plan]
//              [--max-diffs 20] [--time]
//
// --data: a folder with the site feeds (overlay.json, damage-types.json, ...) or one JSON object {name: feed}.
// --in: one {"fn", "args"} call per line (tools/golden.mjs). --out writes one JSON answer per line; --expect compares
// each answer with that file's line (byte for byte) and exits 1 on any difference. --fn keeps only calls to that
// function (the expected file must then be the full one: lines are matched by position).
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "deeparam/engine.h"
#include "js.hpp"

namespace fs = std::filesystem;

static std::string slurp(const fs::path& p) {
  std::ifstream f(p, std::ios::binary);
  if (!f) throw std::runtime_error("cannot read " + p.string());
  std::ostringstream ss;
  ss << f.rdbuf();
  return ss.str();
}

int main(int argc, char** argv) {
  std::string data, in, out, expect, only;
  size_t max_diffs = 20;
  bool timing = false;
  for (int i = 1; i < argc; ++i) {
    std::string a = argv[i];
    auto next = [&]() -> std::string {
      if (i + 1 >= argc) { std::cerr << a << " needs a value\n"; std::exit(2); }
      return argv[++i];
    };
    if (a == "--data") data = next();
    else if (a == "--in") in = next();
    else if (a == "--out") out = next();
    else if (a == "--expect") expect = next();
    else if (a == "--fn") only = next();
    else if (a == "--max-diffs") max_diffs = std::stoul(next());
    else if (a == "--time") timing = true;
    else { std::cerr << "unknown option " << a << "\n"; return 2; }
  }
  if (data.empty() || in.empty()) {
    std::cerr << "usage: engine_cli --data <dir|file> --in calls.jsonl [--out outs.jsonl] [--expect outs.jsonl]\n";
    return 2;
  }
  deeparam::Engine engine;
  std::string err;
  if (fs::is_directory(data)) {
    for (const auto& e : fs::directory_iterator(data)) {
      if (e.path().extension() != ".json") continue;
      if (!engine.load(e.path().stem().string(), slurp(e.path()), &err)) { std::cerr << e.path() << ": " << err << "\n"; return 1; }
    }
  } else {
    auto all = deeparam::js::parse(slurp(data));
    for (const auto& [name, v] : all.entries())
      if (!engine.load(name, deeparam::js::stringify(v), &err)) { std::cerr << name << ": " << err << "\n"; return 1; }
  }
  std::ifstream calls(in, std::ios::binary);
  std::ifstream want;
  if (!expect.empty()) want.open(expect, std::ios::binary);
  std::ofstream outf;
  if (!out.empty()) outf.open(out, std::ios::binary);
  std::string line, wline;
  size_t n = 0, ran = 0, diffs = 0, errors = 0;
  double secs = 0;
  std::vector<std::pair<std::string, double>> by_fn;
  while (std::getline(calls, line)) {
    if (!expect.empty() && !std::getline(want, wline)) wline.clear();
    ++n;
    if (line.empty()) continue;
    if (!only.empty() && line.find("\"fn\":\"" + only + "\"") == std::string::npos) continue;
    ++ran;
    std::string got;
    auto t0 = std::chrono::steady_clock::now();
    try {
      got = engine.call_line(line);
    } catch (const std::exception& e) {
      got = std::string("!error: ") + e.what();
      ++errors;
    }
    secs += std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    if (outf) outf << got << "\n";
    if (!expect.empty() && got != wline) {
      if (++diffs <= max_diffs) {
        size_t at = 0;
        while (at < got.size() && at < wline.size() && got[at] == wline[at]) ++at;
        size_t from = at > 120 ? at - 120 : 0;
        std::cerr << "DIFF line " << n << " (" << line.substr(0, 160) << ")\n  want: ..." << wline.substr(from, 400)
                  << "\n  got:  ..." << got.substr(from, 400) << "\n";
      }
    }
  }
  if (timing) std::cerr << "time: " << secs * 1000 << " ms for " << ran << " calls (" << (ran ? secs * 1e6 / ran : 0) << " us/call)\n";
  if (!expect.empty()) {
    std::cout << (ran - diffs) << "/" << ran << " identical" << (errors ? ", " + std::to_string(errors) + " errors" : "") << "\n";
    return diffs ? 1 : 0;
  }
  return errors ? 1 : 0;
}
