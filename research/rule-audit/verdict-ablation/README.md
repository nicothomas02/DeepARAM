# Which pinned tests hold each hand rule in place

Nico 2026-12-07: hand verdicts and rules should become observations, with data and the calibrated simulator deciding.
Before a rule can be replaced, we need to know which tests pin it. `run.sh` switches each engine rule labeled
assumption or kit rule off (one at a time, `RULES_OFF`) and runs the four test files that hold Nico's calls
(engine-review-calls, build-engine, champion-page, engine-selfplay: 212 tests). `report.py` lists the tests that fail
only with that rule off.

    OUT=/tmp/verdict-ablation JOBS=2 bash research/rule-audit/verdict-ablation/run.sh   # ~45 min on 4 cores
    python3 research/rule-audit/verdict-ablation/report.py /tmp/verdict-ablation > report.json

Result on engine 1.4.96 (report-2026-12-07.json): 40 of 46 rules are pinned by at least one test (swapLastSlot 7,
converterItems 5, augmentOpens and shieldAugments 4); 6 by none (hackedWeakest, masterworkValue, meleeOnly,
rerollMinGain, thinTie; upgradeTiming's own test timed out in the baseline run, so unknown). augmentSkills has no
production data (AUGMENT_SKILLS is empty) but its test keeps it alive.

`verdict_cases.py` seeds a casebook of Nico's verdicts from /mnt/project-files/test-cases/nico-review.md (85 cases:
17 wrong, 19 fine, 31 open, 18 unanswered; kinds from keywords, checked by hand before grading).

`../popularity_gap.ts` dumps the apps' default card path and the site's Recommended path per champion for
`research/build-path/card_fair.py` (2026-12-07: 26 champions differ; fair test -0.5 +- 0.4 pts, a tie).
