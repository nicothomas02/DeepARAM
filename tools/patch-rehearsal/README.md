# Patch-day rehearsal

The site moves to a new patch once every two weeks (`.github/workflows/patch-day.yml`), so a step that broke since
the last patch day only shows up on the morning it matters (26.23: the icon step failed for want of Pillow, and the
switch was finished by hand). The test server already runs next patch's build, so the rehearsal runs every patch-day
step against it first.

- `sitecustomize.py`: with this folder on `PYTHONPATH`, every CommunityDragon `latest/` request goes to `pbe/`.
  Data Dragon (official art and names) has no test-server copy, so the page art stays on the live patch.
- `run.sh [OUT]`: runs the steps in patch-day order, then the site build, `npm test`, `pytest tests/data` and the
  simulator item refresh the breakpoints workflow uses, each timed and logged. `OUT/summary.md` is the step table.
  The patch-notes step is "not yet" until Riot posts the notes (usually the day before).
- `.github/workflows/patch-rehearsal.yml`: Mondays when a patch is due within 9 days, by hand from the Actions tab,
  and on pull requests that change the rehearsal. It pushes nothing.

What the rehearsal can't show: the patch's champion Mayhem modifiers (damage dealt and taken and the rest are set by
Riot's servers, not the client files, and didn't appear on the test server for 26.23), and the first day of stats.
