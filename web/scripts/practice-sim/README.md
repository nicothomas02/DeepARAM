# Practice game (owner tool)

A private claude.ai artifact where Nico plays a Mayhem champion select and a whole game by hand, with the shared build
engine's live calls as the PC app shows them: Team edge and Team/Solo per option in champion select, then four augment
screens (tier odds from `TIER_ODDS`, cards drawn from the champion's own Mayhem pool with the engine's `offerWeightsFor`,
one reroll per card) with in-game DeepScore and Take/Reroll per card, and the item path, swaps, pointers and tips as the
clock runs (levels per minute and legendary buy times from the synthetic game generator, `engine-games.test.ts`).
Owner only: it shows each augment's real win rate and games on the champion, so it never goes on the site.

Artifact: https://claude.ai/artifact/WZnocNQXi4DRLwTJMRACiF

## Rebuild with a newer engine or data (from web/)

```sh
npx vite-node --config vitest.config.ts scripts/practice-sim/dump-data.ts /tmp/pdata   # data + owner win rates
python3 scripts/practice-sim/sprites.py /tmp/pdata /tmp/pdata/sprites                  # icon sprite sheets
node scripts/practice-sim/build.mjs /tmp/pdata /tmp/practice                           # page with the engine inlined
```

Then publish `/tmp/practice/practice-game.html` to the artifact URL above with `data/*` and `sprites/*` as its files.
The engine is bundled from whatever checkout runs `build.mjs`, so a branch with an unmerged engine PR can be tried out
before it merges.

## Flags

The Flag button saves the moment to the artifact's database (collection `flags`): the `plan()` input minus the data
files (`input.game`, `input.taken`, `input.lucky`), the augment screen (`screen`, `seen`, `tiers`), what the engine
said (`out`: path, next, swaps, ranked augments, offer verdicts, reroll advice) and the game log. Read them with
ArtifactData `list` on collection `flags`, save one to a file and replay it on the current engine:

```sh
npx vite-node --config vitest.config.ts scripts/practice-sim/replay-flag.ts flag.json
```

A flag that shows a real bug becomes a case in a unit test (the `input` object goes straight into `plan()`).

## Practice game self-play (nightly bug hunt)

The page's draw and clock mechanics live in `src/lib/practice-game.ts` (bundled into the page as `window.Practice`), and
`tests/unit/engine-selfplay.test.ts` plays the same game headless: an "engine" player that follows every Take, Reroll and
Next, and a "random" one that takes, rerolls and buys off the path to reach states the engine wouldn't. Every call is
checked (reroll advice on the screen and never a double reroll, no conflicting keep, no taken augment ranked, path of at
most 6 with no duplicates, Next not owned, sell tips that make sense, finite numbers). Each failure is saved as a flag
in the format above, so `replay-flag.ts` replays it.

- Every pull request plays 24 games (seed 1) with the strict checks on, as part of the unit tests.
- `.github/workflows/selfplay.yml` plays 10,000 new games a night (seed = run number; 75% of them focus on thin data with `ENGINE_SELFPLAY_THIN=0.75`: least played champions, the augments and items with the fewest games on the champion, headliners, each still a real game) in report-only mode with review cases on (`ENGINE_SELFPLAY_REVIEW=1`: close calls, synergy beating a much stronger card, Command Line all-reroll screens, sticker flips and quiet path changes, saved as `review-*` cases for Nico), runs the
  engine-sanity rules on every moment, writes both tables to the run summary and uploads `cases/`, `summary.md`,
  `steps.json` (engine-sanity rows `{g, champ, taken, game}`, for the test-case miner) and `sanity.json`.

```sh
ENGINE_SELFPLAY_GAMES=200 ENGINE_SELFPLAY_SEED=7 ENGINE_SELFPLAY_OUT=/tmp/sp ENGINE_SELFPLAY_STEPS=/tmp/sp/steps.json \
  ENGINE_SELFPLAY_REPORT_ONLY=1 npx vitest run tests/unit/engine-selfplay.test.ts
npx vite-node --config vitest.config.ts scripts/practice-sim/replay-flag.ts /tmp/sp/cases/<case>.json
```
