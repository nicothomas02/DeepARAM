#!/usr/bin/env bash
# For each engine rule given (default: every rule that is on and labeled assumption or kit rule), switch it off and
# run the test files that pin Nico's calls; write one JSON report per rule to $OUT.
#   bash research/rule-audit/verdict-ablation/run.sh [rule ...]
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; WEB="$HERE/../../../web"
OUT="${OUT:-/tmp/verdict-ablation}"; JOBS="${JOBS:-2}"; mkdir -p "$OUT"
FILES="tests/unit/engine-review-calls.test.ts tests/unit/build-engine.test.ts tests/unit/champion-page.test.ts tests/unit/engine-selfplay.test.ts"
rules=("$@")
if [ ${#rules[@]} -eq 0 ]; then
  mapfile -t rules < <(node -e '
    const s=require("fs").readFileSync(process.argv[1],"utf8");
    const re=/^  ([a-zA-Z0-9]+): \{ source: "(assumption|kit rule)", on: true/gm; let m; while((m=re.exec(s))) console.log(m[1]);' "$WEB/src/lib/engine/build-engine.ts")
  rules=("BASELINE" "${rules[@]}")
fi
run() {
  local r="$1"; local off="$r"; [ "$r" = BASELINE ] && off=""
  (cd "$WEB" && RULES_OFF="$off" timeout 1200 npx vitest run --config "$CFG" $FILES --reporter=json --outputFile="$OUT/$r.json" >/dev/null 2>&1)
  echo "$r done"
}
# vitest resolves its config's imports from the config's folder, so the config lives in web/ for the run only.
CFG="$WEB/vitest.ablation.config.ts"
cat > "$CFG" <<CFGEOF
// Temporary (research/rule-audit/verdict-ablation/run.sh): the unit-test config plus a setup that switches rules off.
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config";
export default mergeConfig(base, defineConfig({ test: { setupFiles: ["$HERE/setup.ts"] } }));
CFGEOF
trap 'rm -f "$CFG"' EXIT
export -f run; export HERE WEB OUT FILES CFG
printf '%s\n' "${rules[@]}" | xargs -P "$JOBS" -I{} bash -c 'run {}'
