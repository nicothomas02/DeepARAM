# PBE build preview: 16.23 -> 16.24

Built 2026-11-28T19:01:29Z by `simulator/tools/pbe_preview.py`. Estimated: the PBE can still change, and server-side Mayhem modifiers only arrive with the patch notes. Nothing on live tabs or apps reads this.

## What the simulator sees change

- Champion Akshan (changed)
  - `abilities[0].hits[0].scaling.bonus_ad: 1.4 -> 1.6`
- Augment Surge Field (new, no simulator effect)
- Pool: surge_field joins 173 and leaves 0 champions' pools

## Best builds (simulator, live vs PBE numbers)

| Champion | Change alone (same build) | Best build changes | Live best | PBE best |
|---|---|---|---|---|
| Akshan | +0.35% DPS | no | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal | berserkers, collector, infinity_edge, lord_dominiks, seryldas, yuntal |

## Pen and shred breakpoints (engine penSecond)

Clear breakpoints (slot, from which enemy resist the item beats the planned one), live and PBE numbers simulated in the same run.

| Champion | Item | Clear slots live | Clear slots PBE | Engine changes |
|---|---|---|---|---|
| Akshan | Mortal Reminder | none | none | no |
| Akshan | Terminus | 1st past 210 | 1st past 220 | yes |

## Patch-day flags

- New augment Surge Field: the simulator has no effect for it (No effect in the simulator: its values couldn't be read), so simulated builds ignore it; the engine ranks it from game data only (augment prior on day 1).

## Checked, fine

- Surge Field returns: last seen 16.20 (1,693,265 picks). Pooling won't carry those old games into the new patch (the chain breaks at the missing patches), so day 1 uses the augment prior.
- Server-side Mayhem modifiers (damage dealt/taken etc.) are not in client files, so the PBE can't show them; they arrive with the patch notes on patch day (data/official/patch_notes.py) and reset those champions.
