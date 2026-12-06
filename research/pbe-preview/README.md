# PBE build preview

Nico 2026-11-28: use the PBE data to get builds ready before a patch ships. `simulator/tools/pbe_preview.py` runs
the PBE patch's numbers (the simulator's `data/pbe/`, refreshed daily by `simulator/tools/refresh_pbe.sh`) through
the simulator and checks them against the build engine's data. The **PBE build preview** workflow
(`.github/workflows/pbe-preview.yml`) re-runs it whenever the PBE data changes on main and commits
`data/pbe/build-preview.json` and [`latest.md`](latest.md).

What it does, per PBE build:

1. Lists every item, champion, augment and augment-pool change the simulator can see.
2. Re-runs the best-build search for every champion a change touches (its own numbers, an item or augment in its
   simulated best build, or a modeled augment entering or leaving its pool), on live and PBE numbers, plus its live
   best build on PBE numbers (the change alone). A new best build counts only when it beats the old one on PBE
   numbers by more than both runs' 95% noise.
3. Re-runs the champion pages' own builds on PBE numbers (Nico 2026-12-01; the PBE tab's "Next patch's builds" card).
   `web/scripts/dump-site-builds.ts` writes every build tab as the live champion page shows it (boots, core, the two
   after it); each is simulated as `research/build-verdicts/build_verdicts.py` compares builds (six items, 5-enemy fights
   at level 17, the role score over 4 seeds), on live and PBE numbers with the same seeds, so a build nothing reaches
   scores exactly 0. It runs for every champion whose own numbers, or an item in one of its tabs, changed, and for each
   changed augment the simulator models on both sides that the champion takes 200+ times on the live patch (with that
   augment). A row reaches the tab when the default build moves, or another tab moves or gains or loses on the default,
   by more than 1% and twice the seed noise.
4. Re-runs the pen and shred breakpoints the engine uses (`penSecond`, `web/src/data/pen-breakpoints.json`) for the
   rows a change touches, live and PBE in the same run, and lists the clear breakpoints that appear, move or vanish.
5. Flags what patch day would trip on: a new augment with no name, icon or simulator effect; a removed augment still
   named in engine data or code; a changed item the engine has data for; champions whose "{live}+" numbers will
   start fresh (5%+ of their live picks on removed augments, `web/src/lib/pool-change.ts`); and PBE tracker changes
   the simulator can't see.

## How far PBE numbers can be trusted

From the patch-day thread's check of 16.23 (last PBE build 8384656, data as of 2026-11-14, against what shipped):

- Augments: 11 of 11 PBE changes shipped exactly as on PBE. Items: no changes on either side.
- Champion Mayhem modifiers (damage dealt/taken, tenacity, shielding, haste, attack speed): **0 of 11** shipped
  changes were visible on PBE (Brand, Ekko, Gwen, Hecarim, Jax, Lux, Sivir, Yasuo, Yone, Zaahen, Ziggs). They are
  server-side and only appear in the Mayhem patch notes and the wiki on patch day.
- The PBE tracker's 16.23 champion changes were all Summoner's Rift kit changes, which don't move Mayhem win rates
  more than normal drift (`/mnt/project-files/research/decay/`, patch-notes-decay).

So augment- and item-driven build prep from PBE is sound; champion-strength prep from PBE is not, and the preview
says so instead of guessing. Results are estimates (simulator, PBE can still change) and only the PBE tab reads them:
nothing on live tabs or the apps does (`tests/simulator/test_pbe_preview.py` checks).

## Backtest

[backtest-16.23.md](backtest-16.23.md): every change the 16.23 PBE build carried was called exactly (best builds 2 of 2, breakpoint rows 20 of 20, damage within 0.06%); the 11 server-side Mayhem modifier changes were missed, as expected.

## Run by hand

```sh
make -C simulator mayhem_sim
python3 simulator/tools/pbe_preview.py            # touched champions only (seconds to minutes)
python3 simulator/tools/pbe_preview.py --all      # every champion's best build (about 20 minutes)
# compare any two game-data folders, e.g. a past patch's PBE build against what shipped:
python3 simulator/tools/pbe_preview.py --live-data OLD_LIVE --pbe-data OLD_PBE --out /tmp/x.json --md /tmp/x.md
```
