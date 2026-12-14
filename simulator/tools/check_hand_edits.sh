#!/bin/sh
# Rebuilds the Simulator's game data (live and PBE) from the game files with the builders and lists every value that
# differs from the committed files. On a normal week that list is empty: a difference means a value was typed into a
# data file by hand instead of into its builder (tools/augment_effects.py, data/item_effects.json,
# data/champion_overrides.json), so the next rebuild would drop it, or live and PBE would disagree without a game
# change (Ethereal Weapon, 2026-12-01). Right after a patch the list also holds that patch's real changes until the
# patch-day workflow commits them. Report only: the committed files are put back afterwards.
#   sh simulator/tools/check_hand_edits.sh        (from anywhere in the repo; needs Python 3 and network access)
set -e
cd "$(dirname "$0")/.."
FILES="data/champions.json data/items.json data/augments.json data/pbe/champions.json data/pbe/items.json data/pbe/augments.json
  data/rift/champions.json data/rift/items.json data/rift/augments.json"
for f in $FILES; do git diff --quiet -- "$f" || { echo "check_hand_edits: $f has uncommitted changes; commit or stash first"; exit 2; }; done
for side in "" "--pbe"; do
  python3 tools/build_champion_pool.py $side > /dev/null
  python3 tools/build_items.py $side > /dev/null
  python3 tools/build_augments.py $side > /dev/null
done
# Summoner's Rift numbers for the Practice Tool drills (no augments there)
python3 tools/build_champion_pool.py --rift > /dev/null
python3 tools/build_items.py --rift > /dev/null
status=0
for f in $FILES; do
  if ! git diff --quiet -I '"built_at"' -- "$f"; then
    status=1
    echo "### $f differs from a fresh build"
    git diff -U0 -I '"built_at"' -- "$f" | grep '^[-+] ' | cut -c1-300 | head -40
  fi
done
git checkout -- $FILES
[ $status -eq 0 ] && echo "check_hand_edits: every data file matches a fresh build"
exit $status
