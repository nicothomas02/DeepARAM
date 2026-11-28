# Build path cross-check (2026-11-28, research only)

Nico asked whether every champion's build was cross-checked against AramHex and ARAMKit. Comparison only: no
third-party numbers go on the site, and ARAMKit data is never committed.

- `crosscheck.py`: every champion's opening plan from the build engine (what the apps show at the start of a game:
  core, items 4-6, boots, start, skill order) against AramHex 16.22+16.23 (cores, single items, boots), 101 (six-item
  builds, starts, skill orders) and ARAMKit 16.22 (routes, starters, boots, later items, skill orders). Each mismatch
  is `method` (ours is a real, followed option ranked lower by popularity), `data` (a source lacks it) or `check`
  (under a tenth of the top share everywhere: read by hand).
- `core_source.py`: which core data predicts better on the next patch. The card took 138 champions' cores from 101's
  16.20-16.21 buying orders (101 stopped listing orders mid-October) and the rest from cores rebuilt from six-item
  builds; AramHex's 16.22 cores (real first-three-legendary orders, 57.8M games) went unused because AramHex 16.23
  carries them over. Graded on ARAMKit 16.23's five most played cores per champion.

Plans dump: run the scratch test in the PR description (`plan()` with an empty inventory, no augment) to a JSON
file, then `python3 research/path-crosscheck/crosscheck.py --plans plans.json --ak <cache dir> --fetch-ak`.
