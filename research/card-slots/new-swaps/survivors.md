# Survivors (79 swaps on 67 champions; Master Yi Essence Reaver added 2026-12-24 as a hand-over)

Lead: AramHex 16.23+16.24 real lead of the replacement minus the card item (recheck_swaps.py). Before/after, buyers: owner archive without Nico's own rows, players of the champion who ended with the replacement and not the card item vs the reverse, within number of finished legendaries (pts, SE, n replacement v n card item). Before/after, engine: before_after.ts on main vs main + these swaps, states where the engine's next legendary became the replacement: buyers of it vs buyers of the old pick, within champion x item count. Slot: item-buy-slot.json as the gate reads it; "own" = the champion's own non-owner archive buyers (8+).

| Champion | Card item | Replacement | Buy slot card→repl. | Pick % | Lead ± SE (pts) | Augment-free lead ± SE | Before/after: buyers (archive) | Before/after: engine | Flags |
|---|---|---|---|---|---|---|---|---|---|
| Akali | Hextech Gunblade | Malignance | 1→1 (own 1→?) | 1.18 | +2.4 ± 0.36 | +2.6 ± 0.42 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Ambessa | Eclipse | Axiom Arc | 2→3 (own 1→?) | 8.65 | +4.8 ± 0.13 | +5.0 ± 0.14 | -6 ± 30 (3 v 8) | — | engine path unchanged in archive states |
| Anivia | Archangel's Staff | Warmog's Armor | 2→3 (own 2→?) | 2.37 | +2.1 ± 0.25 | +2.1 ± 0.28 | — | — | engine path unchanged in archive states |
| Annie | Stormsurge | Bloodletter's Curse | 3→4 (own 2→?) | 1.6 | +5.2 ± 0.35 | +5.4 ± 0.44 | -8 ± 36 (2 v 12) | — | 1-2% band; late item (4th-6th); engine path unchanged in archive states |
| Ashe | Cryptbloom | Void Staff | 4→5 | 1.17 | +3.9 ± 0.16 | +3.8 ± 0.17 | +50 ± 58 (1 v 2) | — | 1-2% band; late item (4th-6th); engine path unchanged in archive states |
| AurelionSol | Shadowflame | Bloodletter's Curse | 4→4 (own 4→4) | 19.0 | +2.1 ± 0.06 | +2.0 ± 0.07 | -7 ± 14 (22 v 40) | — | late item (4th-6th); engine path unchanged in archive states |
| Caitlyn | Infinity Edge | Voltaic Cyclosword | 2→3 (own 2→?) | 2.94 | +1.6 ± 0.12 | +1.5 ± 0.14 | — | — | no archive buyers; engine path unchanged in archive states |
| Caitlyn | Lord Dominik's Regards | Edge of Night | 3→4 (own 3→?) | 2.53 | +2.1 ± 0.13 | +2.2 ± 0.15 | — | — | no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Corki | Death's Dance | Voltaic Cyclosword | 3→3 | 1.34 | +2.2 ± 0.27 | +4.9 ± 0.32 | +0 ± 0 (1 v 2) | — | 1-2% band; engine path unchanged in archive states |
| Corki | Lord Dominik's Regards | Axiom Arc | 4→3 (own 4→?) | 1.05 | +4.3 ± 0.25 | +4.0 ± 0.29 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Diana | Lich Bane | Winter's Approach | 2→2 | 2.85 | +3.0 ± 0.27 | +3.5 ± 0.3 | — | — | no archive buyers; engine path unchanged in archive states |
| DrMundo | Jak'Sho, The Protean | Protoplasm Harness | 4→4 | 1.16 | +10.6 ± 0.24 | +10.6 ± 0.26 | — | — | 1-2% band; no archive buyers; late item (4th-6th); owner 100% of archive buyers; engine path unchanged in archive states |
| Ekko | Stormsurge | Blackfire Torch | 3→1 (own 3→?) | 1.72 | +2.0 ± 0.19 | +2.2 ± 0.24 | +43 ± 52 (1 v 7) | — | 1-2% band; bought 2 slots earlier; engine path unchanged in archive states |
| Evelynn | Stormsurge | Cryptbloom | 3→4 (own 2→?) | 1.87 | +2.2 ± 0.49 | +3.0 ± 0.67 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Galio | Jak'Sho, The Protean | Abyssal Mask | 4→4 (own 4→?) | 1.37 | +4.8 ± 0.26 | +4.8 ± 0.28 | +40 ± 38 (2 v 5) | — | 1-2% band; late item (4th-6th); engine path unchanged in archive states |
| Gangplank | Lord Dominik's Regards | Voltaic Cyclosword | 4→3 (own 4→?) | 1.88 | +2.8 ± 0.18 | +2.8 ± 0.2 | +70 ± 50 (1 v 10) | — | 1-2% band; engine path unchanged in archive states |
| Garen | Lord Dominik's Regards | Youmuu's Ghostblade | 4→4 (own 4→?) | 1.53 | +2.2 ± 0.24 | +2.2 ± 0.26 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Garen | Phantom Dancer | Voltaic Cyclosword | 2→3 (own 2→?) | 1.24 | +2.5 ± 0.25 | +2.2 ± 0.26 | +29 ± 32 (2 v 10) | — | 1-2% band; engine path unchanged in archive states |
| Gragas | Void Staff | Blackfire Torch | 5→1 | 3.32 | +1.6 ± 0.19 | +1.7 ± 0.2 | — | — | no archive buyers; bought 4 slots earlier; owner 100% of archive buyers; engine path unchanged in archive states |
| Graves | Bloodthirster | Youmuu's Ghostblade | 4→4 (own 4→?) | 1.02 | +4.9 ± 0.24 | +4.7 ± 0.25 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Gwen | Shadowflame | Void Staff | 4→5 (own 3→?) | 8.67 | +1.7 ± 0.11 | +1.7 ± 0.12 | +80 ± 45 (2 v 4) | — | late item (4th-6th); owner 70% of archive buyers; engine path unchanged in archive states |
| Hwei | Rabadon's Deathcap | Rod of Ages | 3→1 (own 3→?) | 1.99 | +2.5 ± 0.24 | +2.5 ± 0.28 | +55 ± 51 (1 v 20) | — | 1-2% band; bought 2 slots earlier; engine path unchanged in archive states |
| Ivern | Ardent Censer | Knight's Vow | 3→4 (own 3→?) | 3.02 | +1.9 ± 0.32 | +2.5 ± 0.37 | -100 ± 71 (1 v 1) | — | late item (4th-6th); engine path unchanged in archive states |
| JarvanIV | Axiom Arc | Endless Hunger | 3→4 (own 3→?) | 15.39 | +3.4 ± 0.08 | +2.7 ± 0.09 | +91 ± 29 (3 v 11) | — | late item (4th-6th); engine path unchanged in archive states |
| Jhin | Lord Dominik's Regards | Axiom Arc | 4→3 (own 3→2) | 18.58 | +1.7 ± 0.07 | +1.9 ± 0.08 | +18 ± 18 (10 v 56) | — | engine path unchanged in archive states |
| Jinx | Infinity Edge | Hexoptics C44 | 2→3 (own 2→2) | 8.55 | +1.4 ± 0.09 | +1.4 ± 0.1 | +31 ± 20 (5 v 74) | — | engine path unchanged in archive states |
| Jinx | Lord Dominik's Regards | Bloodthirster | 4→4 (own 4→4) | 14.9 | +1.9 ± 0.08 | +2.2 ± 0.09 | +1 ± 13 (23 v 39) | — | late item (4th-6th); engine path unchanged in archive states |
| Kassadin | Archangel's Staff | Winter's Approach | 2→2 (own 2→?) | 10.88 | +1.9 ± 0.13 | +1.7 ± 0.15 | — | — | engine path unchanged in archive states |
| Kayle | Nashor's Tooth | Statikk Shiv | 1→1 (own 1→?) | 14.48 | +1.4 ± 0.08 | +1.8 ± 0.09 | +46 ± 36 (2 v 21) | — | engine path unchanged in archive states |
| Kennen | Hextech Rocketbelt | Blackfire Torch | 2→1 (own 1→?) | 1.21 | +3.4 ± 0.37 | +3.4 ± 0.38 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Khazix | The Collector | Axiom Arc | 2→3 (own 2→?) | 4.89 | +3.6 ± 0.15 | +3.4 ± 0.16 | -12 ± 31 (3 v 22) | — | engine path unchanged in archive states |
| Kindred | Lord Dominik's Regards | Endless Hunger | 4→4 (own 4→?) | 1.14 | +2.9 ± 0.36 | +2.6 ± 0.43 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Kindred | The Collector | Hexoptics C44 | 2→3 (own 2→?) | 4.36 | +5.5 ± 0.22 | +5.5 ± 0.24 | +11 ± 36 (2 v 16) | — | owner 67% of archive buyers; engine path unchanged in archive states |
| Lucian | Axiom Arc | Experimental Hexplate | 3→3 (own 4→?) | 1.15 | +2.5 ± 0.18 | +3.8 ± 0.21 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Lux | Horizon Focus | Rod of Ages | 3→1 (own 3→?) | 1.33 | +2.1 ± 0.24 | +2.2 ± 0.25 | +0 ± 50 (2 v 2) | — | 1-2% band; bought 2 slots earlier; owner 60% of archive buyers; engine path unchanged in archive states |
| MasterYi | Blade of The Ruined King | Essence Reaver | 2→1 (own 2→?) | 10.11 | +1.6 ± 0.08 | +1.9 ± 0.09 | -7 ± 38 (2 v 14) | — |  |
| Nami | Ardent Censer | Knight's Vow | 3→4 (own 2→?) | 1.97 | +2.9 ± 0.3 | +3.1 ± 0.35 | — | — | 1-2% band; no archive buyers; late item (4th-6th); owner 100% of archive buyers; engine path unchanged in archive states |
| Neeko | Void Staff | Blackfire Torch | 5→1 | 7.18 | +2.6 ± 0.21 | +2.6 ± 0.22 | +83 ± 49 (1 v 6) | — | bought 4 slots earlier; engine path unchanged in archive states |
| Nilah | Infinity Edge | Axiom Arc | 2→3 (own 2→?) | 1.65 | +4.6 ± 0.49 | +4.7 ± 0.55 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Nocturne | Axiom Arc | Death's Dance | 3→3 (own 2→?) | 11.63 | +5.1 ± 0.11 | +4.5 ± 0.12 | -33 ± 33 (2 v 12) | — | engine path unchanged in archive states |
| Pyke | Axiom Arc | Umbral Glaive | 2→ (own 2→?) | 1.66 | +2.8 ± 0.22 | +2.7 ± 0.23 | — | — | 1-2% band; no archive buyers; bought 2 slots earlier; engine path unchanged in archive states |
| Pyke | Voltaic Cyclosword | Death's Dance | 4→3 (own 4→5) | 20.52 | +1.2 ± 0.09 | +1.2 ± 0.1 | -30 ± 22 (6 v 28) | — | late item (4th-6th); engine path unchanged in archive states |
| Quinn | Blade of The Ruined King | Bloodthirster | 3→4 (own 3→4) | 15.37 | +1.4 ± 0.14 | +1.5 ± 0.15 | +3 ± 25 (5 v 9) | — | late item (4th-6th); engine path unchanged in archive states |
| Quinn | The Collector | Hexoptics C44 | 2→3 (own 1→?) | 1.17 | +4.5 ± 0.39 | +4.5 ± 0.43 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Rammus | Unending Despair | Protoplasm Harness | 3→4 (own 4→?) | 1.6 | +2.1 ± 0.41 | +2.1 ± 0.46 | +60 ± 35 (3 v 5) | — | 1-2% band; late item (4th-6th); engine path unchanged in archive states |
| Renekton | Spirit Visage | Serylda's Grudge | 3→4 (own 4→?) | 1.02 | +4.5 ± 0.34 | +4.5 ± 0.34 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Rengar | The Collector | Death's Dance | 2→3 (own 2→?) | 13.61 | +6.3 ± 0.1 | +5.7 ± 0.11 | -46 ± 52 (1 v 11) | — | engine path unchanged in archive states |
| Riven | Eclipse | Axiom Arc | 2→1 (own 2→?) | 8.69 | +5.1 ± 0.15 | +5.4 ± 0.16 | -13 ± 32 (3 v 5) | — | owner 80% of archive buyers; engine path unchanged in archive states |
| Riven | Spear of Shojin | Serylda's Grudge | 3→4 | 1.61 | +4.3 ± 0.29 | +4.4 ± 0.29 | +25 ± 29 (2 v 4) | — | 1-2% band; late item (4th-6th); owner 89% of archive buyers; engine path unchanged in archive states |
| Samira | Infinity Edge | Phantom Dancer | 2→3 (own 2→?) | 1.55 | +2.4 ± 0.3 | +2.3 ± 0.34 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Singed | Warmog's Armor | Cosmic Drive | 3→4 | 1.05 | +3.3 ± 0.27 | +2.9 ± 0.49 | -100 ± 71 (1 v 1) | — | 1-2% band; owner 50% of archive buyers; engine path unchanged in archive states |
| Sion | Hollow Radiance | Hullbreaker | 3→ (own 3→?) | 1.34 | +3.8 ± 0.3 | +5.7 ± 0.35 | — | — | 1-2% band; no archive buyers; bought 3 slots earlier; engine path unchanged in archive states |
| Sivir | Navori Flickerblade | Hexoptics C44 | 2→3 (own 2→?) | 1.02 | +2.4 ± 0.3 | +2.4 ± 0.31 | — | — | 1-2% band; no archive buyers; owner 100% of archive buyers; engine path unchanged in archive states |
| Smolder | Infinity Edge | Hexoptics C44 | 3→3 (own 3→?) | 1.64 | +2.4 ± 0.17 | +2.8 ± 0.19 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Syndra | Stormsurge | Rod of Ages | 3→1 (own 2→?) | 1.11 | +2.1 ± 0.3 | +2.4 ± 0.39 | -25 ± 44 (1 v 12) | — | 1-2% band; bought 2 slots earlier; owner 50% of archive buyers; engine path unchanged in archive states |
| Taliyah | Stormsurge | Rod of Ages | 3→1 (own 2→?) | 1.89 | +2.3 ± 0.3 | +2.3 ± 0.37 | -100 ± 71 (1 v 1) | — | 1-2% band; bought 2 slots earlier; owner 67% of archive buyers; engine path unchanged in archive states |
| Tryndamere | Blade of The Ruined King | Profane Hydra | 3→3 (own 2→?) | 2.45 | +3.7 ± 0.16 | +2.2 ± 0.18 | — | — | no archive buyers; engine path unchanged in archive states |
| Twitch | Lord Dominik's Regards | Axiom Arc | 4→3 (own 4→?) | 1.54 | +8.0 ± 0.21 | +8.7 ± 0.24 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Urgot | Titanic Hydra | Sterak's Gage | 3→4 (own 2→?) | 6.7 | +1.5 ± 0.18 | +1.9 ± 0.22 | -50 ± 25 (5 v 10) | — | late item (4th-6th); CLEARLY NEGATIVE before/after; engine path unchanged in archive states |
| Vayne | Blade of The Ruined King | Stormrazor | 1→ (own 1→?) | 3.13 | +1.5 ± 0.13 | +2.1 ± 0.15 | +39 ± 23 (4 v 71) | — | engine path unchanged in archive states |
| Vayne | Kraken Slayer | Voltaic Cyclosword | 2→3 (own 2→?) | 1.47 | +4.5 ± 0.18 | +5.1 ± 0.2 | +24 ± 34 (3 v 9) | — | 1-2% band; engine path unchanged in archive states |
| Veigar | Stormsurge | Cosmic Drive | 3→4 (own 3→?) | 1.26 | +2.2 ± 0.23 | +2.3 ± 0.27 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Velkoz | Void Staff | Rod of Ages | 5→1 (own 4→?) | 1.25 | +2.3 ± 0.27 | +2.3 ± 0.29 | — | — | 1-2% band; bought 4 slots earlier; engine path unchanged in archive states |
| Vex | Luden's Echo | Blackfire Torch | 1→1 (own 1→?) | 25.46 | +1.5 ± 0.11 | +1.3 ± 0.12 | -10 ± 25 (4 v 26) | — | engine path unchanged in archive states |
| Vex | Stormsurge | Horizon Focus | 3→3 (own 2→?) | 1.11 | +1.8 ± 0.39 | +2.3 ± 0.49 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Viego | Immortal Shieldbow | Endless Hunger | 3→4 (own 3→?) | 14.77 | +2.9 ± 0.11 | +2.1 ± 0.13 | -50 ± 52 (1 v 10) | — | late item (4th-6th); engine path unchanged in archive states |
| Vladimir | Heartsteel | Blackfire Torch | 1→1 (own 1→?) | 1.29 | +2.1 ± 0.22 | +3.7 ± 0.32 | — | — | 1-2% band; no archive buyers; engine path unchanged in archive states |
| Volibear | Rabadon's Deathcap | Riftmaker | 3→3 (own 3→3) | 21.57 | +2.6 ± 0.09 | +2.3 ± 0.1 | -5 ± 20 (10 v 11) | — | engine path unchanged in archive states |
| Xayah | Lord Dominik's Regards | Endless Hunger | 4→4 (own 4→?) | 1.64 | +3.4 ± 0.28 | +3.0 ± 0.33 | — | — | 1-2% band; no archive buyers; late item (4th-6th); owner 75% of archive buyers; engine path unchanged in archive states |
| Xayah | The Collector | Hexoptics C44 | 2→3 (own 1→?) | 1.31 | +3.0 ± 0.31 | +3.0 ± 0.34 | +56 ± 53 (1 v 9) | — | 1-2% band; owner 75% of archive buyers; engine path unchanged in archive states |
| Xerath | Void Staff | Stormsurge | 4→3 (own 4→4) | 19.7 | +2.0 ± 0.08 | +1.6 ± 0.1 | -26 ± 19 (10 v 20) | — | late item (4th-6th); engine path unchanged in archive states |
| Yorick | Thornmail | Unending Despair | 4→3 | 13.29 | +3.7 ± 0.29 | +3.7 ± 0.31 | +25 ± 45 (1 v 4) | — | engine path unchanged in archive states |
| Yunara | Runaan's Hurricane | Hexoptics C44 | 2→3 (own 2→?) | 3.35 | +1.8 ± 0.19 | +1.9 ± 0.2 | — | — | no archive buyers; owner 89% of archive buyers; engine path unchanged in archive states |
| Yunara | Yun Tal Wildarrows | Statikk Shiv | 1→1 (own 1→?) | 5.95 | +2.0 ± 0.15 | +2.1 ± 0.17 | -56 ± 39 (2 v 12) | — | owner 67% of archive buyers; engine path unchanged in archive states |
| Zac | Warmog's Armor | Abyssal Mask | 3→4 (own 4→?) | 1.74 | +3.4 ± 0.38 | +4.5 ± 0.44 | — | — | 1-2% band; no archive buyers; late item (4th-6th); engine path unchanged in archive states |
| Zeri | Lord Dominik's Regards | Hexoptics C44 | 4→3 (own 4→?) | 1.12 | +2.7 ± 0.45 | +3.1 ± 0.51 | — | — | 1-2% band; no archive buyers; owner 100% of archive buyers; engine path unchanged in archive states |
| Ziggs | Void Staff | Stormsurge | 5→3 (own 4→4) | 8.59 | +1.6 ± 0.11 | +1.5 ± 0.13 | +18 ± 20 (7 v 16) | — | late item (4th-6th); bought 2 slots earlier; engine path unchanged in archive states |
| Zilean | Shadowflame | Rod of Ages | 3→1 (own 3→?) | 20.59 | +8.3 ± 0.09 | +8.2 ± 0.1 | +1 ± 29 (3 v 16) | — | bought 2 slots earlier; engine path unchanged in archive states |
| Zyra | Shadowflame | Bloodletter's Curse | 3→4 (own 4→4) | 13.37 | +1.5 ± 0.11 | +1.3 ± 0.12 | -51 ± 21 (7 v 15) | — | late item (4th-6th); CLEARLY NEGATIVE before/after; engine path unchanged in archive states |
