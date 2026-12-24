# Six before/after card examples (plain language)

These are research results. No card was changed. "Before" is the card on the site today. "After" is the card with the
surviving swaps added (dump-cards.ts on origin/main a6eee135b). "Lead" means how many more win-rate points the
champion's own players get with the new item than with the card item, on AramHex patches 16.23 and 16.24, counting every
player and again counting only players whose augments didn't push them to the item. "Archive" means Nico's recorded
games with his own player left out. These are games the AramHex numbers never saw, but there are few of them.

## 1. Zilean: Shadowflame → Rod of Ages
- Before: Lich Bane, **Shadowflame**, Rabadon's Deathcap, Archangel's Staff, Void Staff
- After: Lich Bane, **Rod of Ages**, Rabadon's Deathcap, Archangel's Staff, Void Staff
- Why: 21% of Zilean players buy Rod of Ages. They win 8.3 points more than Shadowflame buyers, and 8.2 points more
  without augment-driven buyers. This is the biggest lead of all 78 survivors. Rod of Ages is usually Zilean's first
  item and Shadowflame the third. An earlier buy is allowed since #1473.
- Archive: only 3 Rod of Ages buyers against 16 Shadowflame buyers (+1 ± 29), so it can't confirm or refute.

## 2. Jhin: Lord Dominik's Regards → Axiom Arc
- Before: The Collector, Infinity Edge, **Lord Dominik's Regards**, Hexoptics C44, Edge of Night
- After: The Collector, Infinity Edge, **Axiom Arc**, Hexoptics C44, Edge of Night
- Why: 19% of Jhin players buy Axiom Arc. It leads by +1.7 points (+1.9 augment-free) and is bought a slot earlier than
  LDR. The card's DeepScore goes from 52 to 67. That isn't a gate, since cores aren't judged as a whole.
- Archive: +18 ± 18 (10 Axiom buyers v 56 LDR buyers). Engine replay: −3 ± 27 (3 v 25). Positive leaning, still noise.

## 3. Jinx: Infinity Edge → Hexoptics C44, and Lord Dominik's Regards → Bloodthirster
- Before: The Collector, Runaan's Hurricane, **Infinity Edge**, Yun Tal Wildarrows, **Lord Dominik's Regards**
- After: The Collector, Runaan's Hurricane, **Hexoptics C44**, Yun Tal Wildarrows, **Bloodthirster**
- Why: Hexoptics is bought in 8.6% of Jinx games and leads by +1.4. Bloodthirster is bought in 14.9% and leads by +1.9
  (+2.2 augment-free). Both are bought in the card item's own slot.
- Archive: Hexoptics +31 ± 20 (5 v 74), Bloodthirster +1 ± 13 (23 v 39). Hexoptics is the most common replacement in
  the list: it takes a slot on 8 marksmen (pooled archive +29 ± 17, 8 v 99 buyers).

## 4. Kayle: Nashor's Tooth → Statikk Shiv (first item)
- Before: **Nashor's Tooth**, Dusk and Dawn, Rabadon's Deathcap, Riftmaker, Shadowflame
- After: **Statikk Shiv**, Dusk and Dawn, Rabadon's Deathcap, Riftmaker, Shadowflame
- Why: Statikk Shiv is bought in 14.5% of Kayle games and leads by +1.4 (+1.8 augment-free). Both items are first buys.
- Archive: +46 ± 36 (2 v 21). Engine replay: +35 ± 34 (2 v 37). Too few buyers to say more.

## 5. Vex: Luden's Echo → Blackfire Torch, and Stormsurge → Horizon Focus
- Before: **Luden's Echo**, Shadowflame, Rabadon's Deathcap, Void Staff, **Stormsurge**
- After: **Blackfire Torch**, Shadowflame, Rabadon's Deathcap, Void Staff, **Horizon Focus**
- Why: Blackfire is bought in 25% of Vex games and leads by +1.5 (+1.3 augment-free, just over the 1 pt + 2 SE bar).
  Horizon Focus is a 1-2% item (1.1%) that clears the stricter bar (+2.3 augment-free, 4.7 SE).
- Watch: this is the same Luden's → Blackfire swap that did −43 ± 13 on Viktor in #1301 (and was noise on Ahri). On
  Vex the archive says −10 ± 25 (4 v 26) and the engine replay +21 ± 31. Nobody in the archive bought Horizon Focus on
  Vex. The card's DeepScore falls from 69 to 48 (not a gate).

## 6. Urgot: Titanic Hydra → Sterak's Gage (flagged: clearly negative, no gate explains it)
- Before: Heartsteel, **Titanic Hydra**, Overlord's Bloodmail, Unending Despair, Warmog's Armor
- After: Heartsteel, **Sterak's Gage**, Overlord's Bloodmail, Unending Despair, Warmog's Armor
- Why it passes: 6.7% pick, +1.5 lead (+1.9 augment-free). Urgot's own archive buyers get Titanic 2nd and Sterak's 3rd,
  which is within a slot. No augment drives it and no enemy team explains it.
- Archive: all 5 non-owner Sterak's Urgots lost: −50 ± 25 (5 v 10). Engine replay: −65 ± 28 (4 v 13). That is a tiny
  sample. Reported, not excluded.

## Two of the headline candidates aren't missing swaps
- Zed: Axiom Arc → Death's Dance. Death's Dance is already on Zed's card through an existing swap: it replaces
  Youmuu's, and Voltaic → Youmuu's comes back.
- Vi: The Collector → Overlord's Bloodmail. Overlord's already replaces Infinity Edge on Vi's card.
- addcheck.py tested replacements against the card *before* swaps, so 73 of the 330 are items already on the card
  through an existing swap.
