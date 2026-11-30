// The engine's own data, compiled in (cmake/embed.cmake writes embedded.cpp from web/src/data and data/rules.json), so a
// build's answers can't drift from the data it was tested with.
#pragma once

#include <cstddef>
#include <vector>

namespace deeparam::eng {

struct EmbeddedFile {
  const char* name;  // file name without .json
  const char* data;
  size_t size;
};

const std::vector<EmbeddedFile>& embedded_files();

}  // namespace deeparam::eng
