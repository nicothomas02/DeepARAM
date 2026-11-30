#!/usr/bin/env bash
# Builds the C++ engine's WebAssembly (deeparam_engine.js + .wasm) and copies it to web/public/engine/cpp/, then
# rebuilds the served engine (web/scripts/build-engine.mjs). Run after every C++ engine change that ships; needs
# emsdk 4.0.12 (the version engine-parity CI checks against, so the committed .wasm rebuilds byte for byte).
#   apps/native/engine/tools/publish-wasm.sh [build-dir]
set -euo pipefail
repo="$(cd "$(dirname "$0")/../../../.." && pwd)"
b="${1:-$repo/build/engine-wasm}"
emcc --version | head -1 | grep -q " 4.0.12 " || { echo "publish-wasm: needs emsdk 4.0.12 (got: $(emcc --version | head -1))" >&2; exit 1; }
emcmake cmake -S "$repo/apps/native/engine" -B "$b" -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build "$b" -j 4 --target deeparam_engine_wasm
mkdir -p "$repo/web/public/engine/cpp"
cp "$b/deeparam_engine.js" "$b/deeparam_engine.wasm" "$repo/web/public/engine/cpp/"
(cd "$repo/web" && node scripts/build-engine.mjs)
echo "publish-wasm: C++ $(sed -nE 's/.*ENGINE_VERSION = "([^"]+)".*/\1/p' "$repo/apps/native/engine/src/core.cpp" | head -1) -> web/public/engine/cpp/"
