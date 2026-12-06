# Automatic champion page review

Nico reviewed champion pages by hand on 2026-12-04 and asked for the same checks to run automatically, champion by
champion, and again whenever the data or the simulator change (thread "Review every champion's build automatically").

```
cd web && npx vite-node --config vitest.config.ts ../research/page-review/dump.ts /tmp/page-review/pages.json
cd .. && python3 research/page-review/review.py /tmp/page-review/pages.json /tmp/page-review/findings
```

`dump.ts` writes what every page shows (card tabs and their 4th-6th picks, Most popular, Recommended, build styles,
More playstyles, skill orders, the Tier List row style, the champion's item and augment rows). `review.py` flags:

| Check | What Nico caught by hand | Rule |
|---|---|---|
| style-empty | Briar tagged Crit with no crit item | a tab's label style has no item in its core |
| style-mismatch | | a tab's label and its items' own style (the tab icon) disagree; Tier List row vs card |
| style-none | | a shown path whose items have no clear style |
| off-style | Moonstone last on AP Seraphine | an item counting toward another damage style, or enchanter only |
| grows-late | Hubris last on Caitlyn | an item that grows while held (engine STACKING) 4th or later |
| thin-item | Akali Cryptbloom at 1% | a card item under 2% of games or 1,000 games (niche tabs skipped) |
| skill-thin | Qiyana skill order | shown skill order beats the most played one only within noise |

Severity 3 = visibly wrong, 2 = likely wrong, 1 = worth a look. Findings are leads, not verdicts: each one is then
checked against real data (sample size, noise) and the simulator before anything changes, and only generic causes
are fixed.

## Indicators (Nico 2026-12-05: "not sure if augment reliance and time of game strength are accurate")

`indicators.py pages.json game_lengths.csv` (+ `--realized`). game_lengths.csv is one row per player in the owner's
archived Mayhem lobbies (1,291 games, 12,910 rows), extracted on the XPS from DeepARAM-PC/archive/games.

- **Augment reliance** was the spread of each champion's MODELED augment lifts (estimates.json). Against the
  noise-corrected spread of the champion's REAL augment win rates (augments with 1,000+ games) it agreed at only
  Spearman 0.31 over 173 champions, and squeezed every champion into about 1.9-2.4 pts (real: 1.5-4.6; Hecarim 4.5,
  Tahm Kench 4.6, Samira 4.4 vs about 2 on the site). Lifts do carry into real games: in the archive a player's
  augment lift predicts their win (z about 9). Neither measure can yet show that high-reliance champions swing more
  per SD of augment luck (+0.02 +- 0.02 both), the archive is too small for that. Switched to the real spread
  (`web/src/lib/augment-reliance.ts`).
- **Time of game strength** (Tier List "Strongest" column) is simulator DPS against a dummy at levels 8/13/18. In
  real lobbies it doesn't predict who wins long games: scaling x game length -0.006 +- 0.017 (logit, per SD), and
  per champion Spearman -0.02 with long-minus-short win rate. The archive itself can't rate champions by game length
  yet (split-half r 0.12). The champion page already hid it under SIMULATOR_IN_STATS; the Tier List now follows the
  same switch.

## Pass log

- 2026-12-05 pass 1 (all 173): 111 champions flagged. Fixed here: skill orders (a less played order that also wins
  less no longer leads: Garen, Teemo, Varus on-hit), augment reliance, Tier List early/late column. Handed on:
  card slot floors and growing items (thread "Fix app augment rounds and build updates"), tab labels vs their items
  (Website & Tier List thread).

## Build tab simulator search (2026-12-05)

Nico: "test simulator to see if any niche builds like ap zeri can be optimized? Start with my most played champs".
`tab_optimize.py` (style-locked item search per non-main tab, same augments from the champion's pool, 30 teams x
skirmish + 5v5; resumes after a restart) -> `tab_report.py` (ship / projected / hold-real / hold-sim / small /
not-judged) -> `tab_sim_data.py` -> `web/src/data/style-tab-sim.json` -> `styleTabSim(alias, build)` in
lib/champion-page.ts: `{ popular, recommended, gain, verdict, projected? }`. Nico chose each tab defaulting to the
DeepBuild (ship rows only) with a Popular toggle; the Website thread draws it. First run: 206 tabs, 3 ship (AP Zeri,
AP Warwick, on-hit Kai'Sa), 31 projected, 65 held because real games lean against, 24 because they drop an item the
simulator undervalues. Findings: /mnt/project-files/reviews/page-review/style-tabs-2026-12-05.md.
