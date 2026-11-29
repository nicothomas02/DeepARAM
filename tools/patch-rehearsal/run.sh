#!/usr/bin/env bash
# Patch-day rehearsal (README.md): runs every patch-day step against the test server's build and reports what breaks
# and how long each step takes. Writes nothing it pushes; meant for a throwaway checkout (the rehearsal workflow).
# Usage: bash tools/patch-rehearsal/run.sh [OUT_DIR]   (OUT_DIR default: rehearsal-out)
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-$ROOT/rehearsal-out}
mkdir -p "$OUT/logs"
cd "$ROOT"
export PYTHONPATH="$ROOT/tools/patch-rehearsal${PYTHONPATH:+:$PYTHONPATH}"
export REHEARSAL_URL_LOG="$OUT/urls.txt"
SUMMARY="$OUT/summary.md"
NEXT=$(python3 - <<'PY'
import json, datetime
s = json.load(open("data/patch-schedule.json"))
today = datetime.date.today().isoformat()
up = [p for p in s["patches"] if p["date"] >= today]
p = min(up, key=lambda p: p["date"]) if up else s["patches"][-1]
print(p["patch"], p["date"])
PY
)
read -r PATCH DATE <<<"$NEXT"
VERSION="1${PATCH#2}"          # 26.24 -> 16.24
PBE=$(curl -s -A deeparam-rehearsal https://raw.communitydragon.org/pbe/content-metadata.json | python3 -c "import json,sys;print(json.load(sys.stdin)['version'].split('+')[0])" 2>/dev/null || echo "?")
{
  echo "## Patch-day rehearsal for $PATCH ($DATE)"
  echo
  echo "Test-server build $PBE stands in for the new live patch (Data Dragon art and names stay on the live patch)."
  echo
  echo "| Step | Result | Seconds |"
  echo "|---|---|---|"
} > "$SUMMARY"
FAILED=0
step() {
  local soft=0
  if [ "$1" = "--soft" ]; then soft=1; shift; fi   # a soft step's failure is reported but doesn't fail the rehearsal
  local name=$1; shift
  local log="$OUT/logs/$(echo "$name" | tr -c "A-Za-z0-9._-" "_" | sed "s/_*$//").log"
  local t0=$(date +%s)
  ( "$@" ) > "$log" 2>&1
  local rc=$? dt=$(( $(date +%s) - t0 ))
  local res="ok"
  if [ $rc -ne 0 ]; then res="**failed** (exit $rc): $(grep -v '^\s*$' "$log" | tail -1 | cut -c1-160 | tr '|' '/')"
    if [ $soft -eq 1 ]; then res="not yet: $(grep -v '^\s*$' "$log" | tail -1 | cut -c1-160 | tr '|' '/')"
    else FAILED=$((FAILED+1))
      # the job log shows why (its ::error lines become annotations); the full log is in the artifact
      echo "::group::$name failed: last 150 lines"; tail -150 "$log"; echo "::endgroup::"
    fi
  fi
  echo "| $name | $res | $dt |" >> "$SUMMARY"
  echo "$name: $res (${dt}s)"
}
step "Is the patch out? (pretend it is patch day)" python3 web/scripts/patch_day.py --now "${DATE}T15:00:00Z"
step "fetch_assets --refresh" python3 web/scripts/fetch_assets.py --refresh
step "fetch_icons" python3 web/scripts/fetch_icons.py
step "guide build_data --languages" python3 guide/build_data.py --languages
step "guide build_history" python3 guide/build_history.py
step "champions build_data" python3 champions/build_data.py
step "champions build_i18n" python3 champions/build_i18n.py
step "fetch_descriptions" python3 web/scripts/fetch_descriptions.py
step "fetch_assets (new icons)" python3 web/scripts/fetch_assets.py
step "guide i18n_keys" python3 guide/i18n_keys.py
step --soft "Mayhem patch notes $VERSION (Riot posts them the day before)" python3 data/official/patch_notes.py "$VERSION"
step "Kitchen calculators" bash -c '(cd tools/fun/ryze-calculator && python3 build_data.py) && (cd tools/fun/ashe-calculator && python3 build_data.py) && (cd tools/fun/zilean-calculator && python3 build_data.py) && (cd tools/fun/karma-calculator && python3 build_data.py) && (cd tools/fun/graves-calculator && python3 build_data.py) && python3 tools/fun/i18n/build_keys.py && python -m pytest tests/data/test_data_lab_tools.py -q'
step "site npm ci" bash -c 'cd web && npm ci --no-audit --no-fund'
step "site build" bash -c 'cd web && npm run build'
step "site tests" bash -c 'cd web && npm test'
step "data tests" python -m pytest tests/data -q
step "breakpoints: simulator item numbers" bash -c 'python3 simulator/tools/build_items.py && make -C simulator mayhem_sim'
if [ "${REHEARSAL_BREAKPOINTS:-0}" = "1" ]; then
  step "breakpoints: pen and shred sweep" bash -c 'python3 research/item-timing/pen_breakpoints.py --fresh && python3 research/item-timing/make_pen_data.py'
fi
{
  echo
  echo "Files the steps changed (what patch day would commit):"
  echo
  echo '```'
  git status --short -- web/public/assets web/public/icons web/public/i18n web/src/data guide champions data/official tools/fun | awk '{print $2}' | sed 's#/[^/]*$##' | sort | uniq -c | sort -rn | head -25
  echo '```'
  echo
  echo "Requests: $(wc -l < "$REHEARSAL_URL_LOG" 2>/dev/null || echo 0). $FAILED step(s) failed."
} >> "$SUMMARY"
cat "$SUMMARY"
[ $FAILED -eq 0 ]
