# Patch-change alerts

Nico 2026-11-30: on each new live patch, re-run every champion's default build against its alternatives in the
Realistic simulator and flag any champion whose best build flipped, before the real games catch up.

- **When:** the Simulator patch data workflow (`.github/workflows/simulator-patch.yml`), right after patch day moves
  the simulator to the new patch. No new schedule: the daily website run reads `latest.md` and tells Nico.
- **What runs:** `simulator/tools/patch_alerts.py`. Per champion, the builds its page shows (the default style and the
  other styles, each as its core: three legendaries and boots), plus the default with its first three legendaries
  swapped for each of the champion's other most built cores (so one-style champions have alternatives too).
- **How it's scored:** level 16 (the archive's median level when the 4th legendary is bought), the simulator's
  default enemies and Realistic settings, each champion role's fitted weights (`web/src/data/item-purpose.json`), 3
  seeds with the same fights for every build. A best build is "clear" only when it beats the runner-up by 1% and
  twice the seed noise.
- **Why both patches in one run:** the same simulator runs every build on the previous patch's game data (saved by
  the workflow before it refreshes) and on the new one, so only the patch's own numbers can flip a result, never a
  simulator change made between patches. A flip counts only between builds both runs had.
- **Output:** `<patch>.json` (every champion's builds with their lead over the default, both patches) and
  `latest.md` (flips, and default-vs-best gaps that moved 3+ points).

Limits: estimated, the simulator, not real games. Builds with an item the simulator lacks are skipped and listed
(on 16.23: Hubris and Rite of Ruin, 24 champions; reported to the simulator thread).
