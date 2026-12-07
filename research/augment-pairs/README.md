# Strong augment pairs (2026-12-01)

Nico: find augment combos that do much better together than either alone, to surface high-ceiling builds. Real data
where samples allow; simulator projections, labeled lower confidence, where they don't. Shown in the champion pages'
More playstyles card and the Tier List's Fun builds tab as **Combo** playstyles (Projected).

## What counts as synergy

`I(a, b) = gain(a + b) - gain(a) - gain(b)`, with `gain` = `champion_upgrades.gain` (log value per second alive at the
role's weights, plus staying alive), all against the same build with no augments. Log units, so plain stacking scores
zero: two augments that each add 20% damage already multiply (+44%) without feeding each other. A pair scores only when
one augment makes the other worth more (a converter feeding a scaler, on-hit applications feeding an on-hit stacker...).

## Pipeline

1. `pairs.py` (simulator, GitHub Actions `augment-pairs.yml`): every pair of each champion's verified Mayhem augments
   (plus both augments of every confirmed-mechanics pair in `data/estimates/augment_synergy_rules.json`), on the usual
   build and its two highest-ceiling other playstyles (`web/src/data/fun-builds.json`), 400 fights each; the 40
   strongest, 10 worst and all rule pairs rechecked on 3 fresh seeds at 1,500 fights on the build where they screened
   best (fresh seeds remove the winner's curse of picking the best of thousands). `pairs.json`: mean, SE, lo = mean - 2 SE.
2. `archive_check.py` (archive of the owner's lobbies, aggregates only): does simulated synergy show up in real games?
3. `research/fun-builds/batch.py` + `ceiling.py`: each champion's 2 strongest pairs (lo >= 0.10 log, about +10% value
   beyond the two alone, no approximate augment models unless the pair is a confirmed rule, no augment reused) become
   themes: items searched around them (any items allowed), best other augments and 2 stat anvils, judged over 120
   matchups against the usual playstyle at its best, exactly like the style rows. Also the same build when only one
   of the pair shows up (the risk of building toward it).
4. `build_data.py` -> `web/src/data/fun-builds.json` rows with `style: "combo"`: calibrated synergy, the share of games
   that offer both (engine tier odds, even draw from the champion's pool), the average when only one shows up.
   Shown only when the pair drives the build (not "theme unused") and its best matchups reach the usual build.

## Results (2026-12-01, 16.23)

- 173 champions; 1,073 champion-pairs clear lo >= 0.10 on 162 champions. Most common: ADAPt + Marksmage (77
  champions), ADAPt + Eureka (67), ADAPt + Purist Caster (46), ADAPt + Big Brain (45), Marksmage + Master of Duality
  (42), Archmage + Back to Basics (32), Gift of the Drowned + Tank Engine / Celestial Body / Goliath (23-25),
  Master of Duality + Tickle Monster (16), Dual Wield + Mystic Punch (15), Circle of Death + Warlock Juicebox (14).
  Converters (ADAPt: bonus AD to AP; Gift of the Drowned: health to lethality; Circle of Death: healing to damage)
  dominate, as their text says they should.
- Confirmed-mechanics rules: clashes (rule points < 0) come out negative in the simulator 82% of the time; positive
  rules are positive only 61% of the time (median about 0): many of the 1-point tag-based rules are weak in the model.

## Real-game check (archive_check.py)

12,463 archived players, 41,897 held pairs simulated on each champion's usual build. Within champion:
real outcome ~ each augment's own real effect (pooled, ridge) + k1 x simulated single-augment gains + k2 x simulated
pair synergy. Bootstrap over games, permutation null for k2.

| Outcome | k1 (singles) | k2 (pairs) | k2 / k1 |
|---|---|---|---|
| Team damage share, damage synergy | 0.82 [0.63, 0.99] | 0.30 [-0.19, 0.75], p 0.18 | 0.37 |
| Team damage share, value synergy | 0.53 [0.36, 0.68] | 0.34 [-0.01, 0.74], p 0.06 | 0.65 |
| Win, damage synergy | 0.20 [0.01, 0.43] | 0.36 [-0.13, 0.87], p 0.11 | - |
| Win, value synergy | 0.18 [0.02, 0.36] | 0.31 [-0.07, 0.72], p 0.09 | - |

Simulated pair synergy points the right way on every measure, but each interval touches zero: the archive is too small
to confirm it, and it says real games show it weaker than single-augment gains (damage share: 0.37 of a single's
transfer). The site therefore shows synergy x 0.37 (`build_data.py` KAPPA, read from `archive_check.json`).
A first version without the simulated singles (k1) gave a slightly negative k2: augments the simulator over-rates
alone also have more simulated synergies, so k2 picked up that error. Correlational: who picks a pair, and when, isn't
controlled.

Not modeled: support augments, allies, item order and early levels; offer weights in the "both offered" odds.
