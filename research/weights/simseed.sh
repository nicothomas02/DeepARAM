#!/bin/bash
# mayhem_sim with archive_check's fixed seed 7 swapped for $SEED
args=(); prev=""
for a in "$@"; do if [ "$prev" = "--seed" ]; then args+=("$SEED"); else args+=("$a"); fi; prev="$a"; done
exec "$(dirname "$0")/../../simulator/mayhem_sim" "${args[@]}"
