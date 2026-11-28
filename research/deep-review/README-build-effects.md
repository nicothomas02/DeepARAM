# Unmodeled, item and gold augments: build effects (2026-11-28)

Thread "Model unmodeled augments' build effects" (split from the augment deep review; family list
/mnt/project-files/research/deep-review/augments/build-model-split.md).

- augment_build_effects.py → augment-build-effects.{md,json}: each augment's wiki text read for what it rewards, and every
  item its real holders build clearly more or less (augment-item-shift.json, |z| >= 3), marked fits (item carries what
  the text rewards, or the text names it) or none (correlation only). 60 of 88 positive pulls fit.
- upgrade-holders/holders_test.py: among real holders, building / first-buying the upgraded item vs not, same champion.
- Simulator effects added: Fortified, Mystic Guard, Steadfaster Presence (bonus resist %), Ultimate Recursion (50 ultimate
  haste: no effect inside one simulated fight, its value is across fights), Upgrade Stormsurge scales with AP.
- Upgrade timing: research/breakpoints/upgrade_timing.txt.
