#!/usr/bin/env bash
# The C++ engine's parity gate on this checkout: TS answers (golden.mjs) vs native (engine_cli) and, when given a
# WebAssembly build, vs WASM. Usage: apps/native/engine/tools/parity.sh <native build dir> [<wasm build dir>] [games]
set -euo pipefail
repo="$(cd "$(dirname "$0")/../../../.." && pwd)"
native="$1"; wasm="${2:-}"; games="${3:-2}"
work="${RUNNER_TEMP:-/tmp}/engine-parity"
mkdir -p "$work"
if [ ! -f "$work/feeds/overlay.json" ]; then
  (cd "$repo/web" && npx vite-node --config vitest.config.ts scripts/dump-feeds.ts "$work/feeds")
fi
node "$repo/apps/native/engine/tools/golden.mjs" --feeds "$work/feeds" --out "$work/golden" --games "$games"
node "$repo/apps/native/engine/tools/gen-rules.mjs"
git -C "$repo" diff --exit-code -- apps/native/engine/data/rules.json || { echo "rules.json is stale: run tools/gen-rules.mjs"; exit 1; }
"$native/engine_cli" --data "$work/feeds" --in "$work/golden/calls.jsonl" --expect "$work/golden/outs.jsonl" --time
if [ -n "$wasm" ]; then
  node "$repo/apps/native/engine/tools/wasm_replay.mjs" "$wasm/deeparam_engine.js" "$work/feeds" "$work/golden/calls.jsonl" "$work/golden/outs.jsonl"
fi
