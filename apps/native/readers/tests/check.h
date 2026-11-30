// Minimal test helpers (the native app's tests use plain executables run by ctest).
#pragma once
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>

inline int g_failed = 0;
#define CHECK(cond)                                                       \
  do {                                                                    \
    if (!(cond)) {                                                        \
      std::fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, #cond); \
      ++g_failed;                                                         \
    }                                                                     \
  } while (0)
#define CHECK_EQ(a, b) CHECK((a) == (b))
inline int done(const char* name) {
  if (g_failed) std::fprintf(stderr, "%s: %d check(s) failed\n", name, g_failed);
  else std::printf("%s: ok\n", name);
  return g_failed ? 1 : 0;
}
inline std::string slurp(const char* path) {
  std::ifstream f(path, std::ios::binary);
  std::stringstream s;
  s << f.rdbuf();
  return s.str();
}
