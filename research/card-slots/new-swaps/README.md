# New card swaps: which of the 330 hold up (2026-12-24)

Shipped on Nico's card "Add the 79 new card item swaps that pass your rules?" ("Add all 79", 2026-12-24):
`python3 research/card-slots/new-swaps/apply_new_swaps.py` adds new-swaps.json to web/src/data/card-slot-swaps.json,
then `research/card-slots/recheck_swaps.py` re-checks every swap (and does so weekly in fill.yml). Re-run the whole
narrowing with run.sh (needs the owner archive: REPO=<checkout> ARCH=<archive dir>); on 2026-12-24's main it also finds
Jayce Manamune -> Death's Dance (4.7%, +1.7, augment-free +1.3; Manamune joined his card that day), not added (not on
Nico's card).

## Held forms (review fix, 2026-12-24)
build_archive.py first kept a finished Tear item under its held form (Seraph's Embrace 3040, Fimbulwinter 3121), so
those players dropped out of the archive buyer comparisons and screens. It now folds held forms into the bought item
(web/src/data/item-transforms.json, the site's boughtForm). Re-run on 2026-12-24's main: the same 79 survive (plus Jayce
above). Survivors' archive before/after is +1.7 ± 4.2 (178 v 718), was +1.8 ± 4.3. Kassadin's Archangel's buyers go
from 1 to 45 (Winter's Approach buyers: 0), so his swap still has no archive evidence either way. The tables in this
folder are from the first run.

## Weekly re-check after adding them, with the item-circumstances lookup fixed
recheck_swaps.py and slot_swaps_rare.py looked up research/rare-items/item-circumstances.json by Riot's class tag
(Fighter, Mage...), but circumstances.py keys it by the champion's measured style (AP / AD / Tank, champion-styles.json),
so only Tank-tagged champions ever read their own pool and everyone else read All. Fixed to read the style. On the 212
swaps (133 + 79) the re-check then keeps 203 and drops 9:
- new: Yorick Thornmail -> Unending Despair (augment-led buyers; before the fix kept because Thornmail answered marksmen)
- old, augment-driven once the style's own pool is read: Nasus Jak'Sho -> Death's Dance, Nunu Luden's Echo -> Heartsteel,
  Warwick Thornmail -> Overlord's Bloodmail, Gnar Trinity Force -> Heartsteel, Vi Infinity Edge -> Overlord's Bloodmail,
  Shaco Infinity Edge -> Essence Reaver
- old, augment-led and the card item no longer counts as an enemy answer: Illaoi Spirit Visage -> Unending Despair
- old, not from the fix (drops on main too, today's card has Luden's Echo): Seraphine Rylai's -> Blackfire Torch
- kept differently: Shyvana Liandry's -> Overlord's Bloodmail now reads augment-driven, kept because Liandry's answers tanks
So 78 of the 79 new swaps ship; 203 swaps on 129 champions.

Input: research/hidden-issues/round5/card-swap-candidates.txt + addcheck.py. That list is 330 card items on 132
champions where some legendary bought in 1%+ of games passes recheck_swaps.py's keep-gates but isn't in
card-slot-swaps.json. I reproduced it exactly on origin/main a6eee135b (AramHex 16.23+16.24).

## Counts per step

| Step | Left | Dropped | What |
|---|---|---|---|
| 0 | 330 (132 champions) | | addcheck.py's loop: best real gap per card item |
| 1 | 330 | 0 | 2% floor; 1-2% needs 3 SE + 2 pts *augment-free* (free gap / free SE ≥ 3 and free gap ≥ 2). 140 of the 330 are 1-2% items and all pass, because AramHex SEs are 0.1-0.5 pts, so 3 SE is never the binding part. addcheck had already applied the floor. |
| 2 | 86 | 244 | slot_swaps_rare.py's own gates that addcheck skipped. Applied in order: 73 replacement already on the card through an existing swap (includes the Zed and Vi headline examples); 72 replacement already takes another slot on the same champion (the 330 lists one item for up to 5 card items, e.g. Alistar Zeke's ×5; the biggest augment-free gap keeps it); 50 support-only item on a damage card; 31 not the card's damage type; 10 card item whose stacks the simulator undercounts; 7 crit item on a card without crit/on-hit; 1 role/limit clash with the card *with* its swaps |
| 3 | 78 (66 champions) | 8 | Who buys it / when, on the owner archive (1,438 games, Nico's own rows left out). 6 fail the slot gate on the champion's own buyers (8+): they buy the replacement 2+ slots after the card item, where item-buy-slot.json had fallen back to the all-champion slot. These are Akshan and Tristana Runaan's, Annie Blackfire, Malphite Winter's Approach, Master Yi Death's Dance, and Senna Moonstone (which is also augment-driven). 2 fail because an augment drives the item (14%+ of non-owner buyers, 4x, z 5) once the screen is keyed by the champion's measured style: Briar and Pantheon Overlord's Bloodmail |
| 3b | **79 (67 champions)** | | + 1 hand-over (hidden-issues round5 missed-items): Master Yi Essence Reaver for BotRK. It isn't in the 330 (addcheck kept Death's Dance as BotRK's best replacement, and that failed step 3 on slot). Run alone through every step against the card with existing swaps + the 78 (narrow.py, `EXTRA=11:3153:3508`); it **passes**: 10.1% pick, lead +1.6 ± 0.08 (bar 1.16, margin 0.44), augment-free +1.9 ± 0.09 (bar 1.18, margin 0.72), bought 1st vs BotRK 2nd (earlier allowed; own buyers of ER only 2), no augment/enemy screen hit (AD pool 368 buyers), owner 0% of buyers. Card: Yun Tal, IE, LDR, Endless Hunger, **BotRK → Essence Reaver** (5th card spot). Archive buyers −7 ± 38 (2 v 14); engine: Yi's next legendary changes in 4 of 238 states, 1 attributable, no buyer to compare. Too thin to say anything. |
| 4 | 79 | 0 (flag only) | Before/after on the archive. 2 clearly negative with no gate explaining them: Urgot Titanic → Sterak's, Zyra Shadowflame → Bloodletter's |

Of the 78, 76 change the card in dump-cards.ts (65 champions' cards). Garen PD → Voltaic and Sion Hollow Radiance →
Hullbreaker don't apply, because the item isn't in the page's pool. 42 of the 78 are 1-2% items. For 31, no non-owner
archive player bought the replacement on that champion, so the archive can't test them.

## Who or when? (step 2 of the task)
- **When (buy slot).** Late-buy check on today's leads, within champion, for legendaries in 5%+ of games: +0.07 ± 0.04
  pts per later slot (2,415 champion-items, slope.py). Timing barely moves leads. An earlier-bought replacement isn't
  helped by it; if anything the late card item is. The 12 survivors bought 2+ slots earlier than the card item did +15 ± 13
  in the archive (17 v 80 buyers). The 27 late (4th-6th) replacements did −4 ± 6 (102 v 231). Both are noise.
- **When (game length).** Comparing within the number of finished legendaries changes little: survivors +2.3 ± 4.1 raw,
  +1.8 ± 4.3 within count.
- **Situational buys.** Redoing the enemy-team screen on today's archive without the owner flags no survivor (vs magic
  damage, marksmen or tanks). The augment screen drops 3 (step 3).
- **Owner-heavy samples.** The leads are AramHex (public), so Nico's games can't drive them. Only the archive-based gates
  could be: buy slot, the augment and enemy screens, and the before/after. Those are all redone here without his rows. On 17
  survivors he is half or more of the archive's buyers of the replacement on that champion. Those archive numbers rest on
  1-5 other players.
- **Buy-slot mismatch.** item-buy-slot.json lists a champion's own slot only at 30+ buyers, otherwise all champions'. With
  the champion's own non-owner buyers at 8+, 6 candidates fail the slot gate (step 3).
- **Gate inconsistency found.** recheck_swaps.py and slot_swaps_rare.py look up item-circumstances.json by Riot tag
  (Fighter, Mage...). The file is keyed by measured style (AP/AD/Tank/All), so every non-tank champion only ever gets the
  All pool. narrow.py keys by style.

## Before/after (archive, held-out from AramHex)
Buyers test (min_pick_sweep / heldout style): players of the champion who ended with the replacement and not the card
item vs the reverse, pooled within swap and within the number of finished legendaries. All without Nico's rows.

| Set | pts ± SE | n replacement v card |
|---|---|---|
| 78 survivors | +1.8 ± 4.3 | 173 v 685 |
| survivors, 2%+ | −1.8 ± 4.7 | 148 v 574 |
| survivors, 1-2% | +22.1 ± 10.8 | 25 v 111 |
| all 330 | +3.9 ± 2.2 | 850 v 2,870 |
| today's shipped swaps (reference) | +0.5 ± 2.7 | 474 v 1,673 |

Engine harness (hand-rules before_after.ts, owner rows not scored, survivors' champions only): main vs main + the 78.
The next legendary differs in 22.4% of 19,500 states. Where it differs, buyers of the new pick vs the old pick: +2.6 ± 4.4
(203 v 593). Followers vs others: +2.8 ± 0.9 before, +3.0 ± 0.9 after. Per swap, only Urgot is clearly negative there.
By replacement (buyers test): Death's Dance (3 swaps) −33 ± 17 and Bloodletter's (3) −17 ± 11 lean negative.
Hexoptics (8 swaps) +29 ± 17.

**Bottom line:** 78 swaps pass every gate, and the archive can't tell them apart from the card items. Pooled, they're as
good as today's swaps. The 2%+ part leans slightly negative and the 1-2% part positive, both within noise. Two are
clearly negative with no gate to explain it.

## Files
- survivors.md / survivors.csv: the 79 with slot, pick, lead ± SE, augment-free lead ± SE, both before/afters, flags
- candidates.csv: all 330 with the step and reason each was dropped, plus every measure
- new-swaps.json: the 79 in card-slot-swaps.json format (apply_new_swaps.py adds them)
- examples.md: 6 plain-language before/after cards
- counts.json, late-buy-slope.json, engine-before-after.txt, engine-by-swap.json
- scripts: build_archive.py (archive → rows, no account data), narrow.py (steps 0-4), slope.py, before_after_swaps.ts
  (hand-rules before_after.ts + champion filter + owner rows skipped), ba_by_swap.py, make_table.py, run.sh (the whole run)
