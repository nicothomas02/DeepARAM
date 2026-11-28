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
