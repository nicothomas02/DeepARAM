# ARAM Mayhem simulator (`mayhem_sim`)

`mayhem_sim` runs the same kind of teamfight for any of the 173 champions and searches for the item and augment build with the highest damage per second. Each trial plays out one teamfight with random fight length, crowd control, enemy grouping and crit rolls against enemies drawn from the China-server pick rates. Each champion's kit is built automatically from game data rather than written by hand, so treat it as an approximation.

```sh
make                          # builds mayhem_sim
./mayhem_sim --champ Ahri     # best builds for Ahri
./mayhem_sim --champ Jinx --items berserkers,infinity_edge,botrk,lord_dominiks,runaans,seryldas \
             --augs deft,its_critical,mystic_punch,dual_wield
./mayhem_sim --kit Lux        # what the sim read from Lux's abilities
./mayhem_sim --all --json     # every champion (about 2 minutes on 4 cores)
make test                     # sanity checks
```

## Enemy pool data

`tools/build_enemy_pool.py` builds `data/cn_enemy_pool.json`. It reads the champion snapshot from `data/cn/fetch_cn.py` (pick rates, damage and damage-taken shares, time dead; fetches the table itself if that file is missing) and adds each champion's base stats, role, damage type and CC rating from Tencent's champion files on game.gtimg.cn. Re-run it to refresh:

```sh
python3 simulator/tools/build_enemy_pool.py
```

The item package per role and the average CC rate are estimates (listed in the pool file's `meta`); everything else comes from the CN data.

## CMake, unit tests, the C interface and parity

The same programs also build with CMake, which adds the `mayhem_core` library and the GoogleTest unit tests:

```sh
cmake -S simulator -B simulator/build -DCMAKE_BUILD_TYPE=Release && cmake --build simulator/build -j
ctest --test-dir simulator/build --output-on-failure      # tests/unit plus the older sanity checks
emcmake cmake -S simulator -B simulator/build-wasm && cmake --build simulator/build-wasm --target mayhem_sim
python3 simulator/tools/wasm_parity.py --native simulator/build/mayhem_sim --module simulator/build-wasm/mayhem_sim.js
```

- **C interface** (`src/mayhem_capi.h`): how the PC app and the native 3D viewer link the simulator. `mayhem_run` takes `mayhem_sim`'s arguments and returns exactly what the command line prints. Data files can be handed over in memory (`mayhem_add_file`), and traces a run writes stay in memory (`mayhem_take_file`), so nothing touches the disk.
- **Parity**: `tools/wasm_parity.py` runs every pinned snapshot case plus listing, kit, trace, PBE and error cases natively and in WebAssembly (Node, one thread like the site) and fails on any byte that differs. CI runs it on every pull request, and builds and unit-tests on Windows (MSVC) too.
- **Same bits everywhere**: every build turns off fused multiply-add contraction, math goes through `src/detmath.hpp` (log, cos, acos, atan copied from FreeBSD's msun; `powi` for whole powers), and sorts that compare one key are `std::stable_sort`. New code must keep to that; `tests/unit/detmath_test.cpp` pins the bits.

## How a champion is built

`tools/build_champion_pool.py` writes `data/champions.json` from:

- The client's champion list and per-champion game data (CommunityDragon `latest`, live 16.20) for roles, cooldown fallbacks and icons.
- CommunityDragon champion bins for base stats (`CharacterRecord`), ability values, damage formulas, cooldowns and ammo. Riot's own per-mode values (`DataValuesModeOverride`, ARAM then Kiwi = Mayhem) are applied on top, and so is the Mayhem cooldown override (`{f9c2333e}`).
- The CommunityDragon string table for ability tooltips. Damage tags (`<magicDamage>`, `<physicalDamage>`, `<trueDamage>`) say which formulas deal damage and of what type. Heals, shields and minion or monster damage are skipped.
- The official League wiki only for the server-side Mayhem modifiers the client files don't carry, read from `data/wiki/mayhem_modifiers.json` (shared with the guide). Each champion's `mayhem` block holds damage dealt and taken, `healing` and `shielding` (multipliers), `tenacity` (0-1, stacked with items' tenacity), ability haste and attack speed. Cooldown changes come from the bins above. Mode rules the guide also shows (attack speed cap, crit conversion, the long-range damage cut) are copied from `guide/mode_rules.json` into `data/mayhem_rules.json` by `tools/sync_mode_rules.py`; a test fails when they drift.
- `data/cn/champions.json` (101.qq.com) for role, damage share and damage taken.

Each champion gets a `parse_quality` of good, partial or none (currently 142 / 31 / 0). Abilities the parser gets wrong are fixed in `data/champion_overrides.json`, each with a reason. Passive damage comes from each passive's tooltip the same way; `data/passives.json` says when it lands (every Nth attack, on ability hits, after an ability, cooldowns), and passives left out of it deal no damage. Stat and stacking passives are in `data/kit_passives.json`, written in the same stats and effects keys as augments: permanent stacks use an assumed count at level 18 (Veigar 300 AP, Senna 60 souls, Thresh 70 souls, Cho'Gath, Sion and Swain Health), and in-fight stacks build up as the fight goes (Jax, Jinx, Ezreal and Irelia attack speed). Kayle attacks from 525 range from level 6. Champion crit rules are there too: Yasuo and Yone double their crit chance and crit for 10% less, and Jhin keeps a fixed attack speed, crits every fourth shot for 14% less, and turns level, crit and attack speed into AD. Abilities cost mana or energy (each spell's cost at its rank, the champion's pool and regeneration from its record, plus item mana): a champion short of it waits for it to come back, so long fights favor cheap or free kits. Enemies cast their own abilities on you: each damaging or hard-CC ability goes off on its cooldown once you're in its range, skillshots land 70% of the time, and those hits carry 65% of the enemy's damage (35% for marksmen; the rest is a steady stream while you're in its reach), so a kiting champion still gets hit by long-range spells. The stuns and knockups you suffer are the enemy's own, with their real durations, at real games' crowd control rate (the replay names each one). `enemy_abilities` in `data/mayhem_rules.json` turns this off. Abilities that heal their caster restore the first flat amount in their tooltip's healing text when cast (39 abilities); heals that only go to allies or only on kills are switched off with `"heal": null` in the overrides. Stacks that only add to one ability use `hit_adds` in the overrides (Nasus Q, 350 stacks). Toggles (`"toggle": true`: Singed Q, Karthus E, Amumu W, Anivia R) stay on whenever an enemy is in their reach, deal their numbers every second without taking a cast, and show in the replay as a ring while switched on; Anivia's storm sits on her target while it stays in range. A drain around the caster (`pet` with `around`: Swain's Demonic Ascension) ticks on every enemy within that radius, heals per enemy hit (`heal`), lasts as long as it keeps hitting (`sustain`) and ends in its slam; shields can scale with maximum Health (`max_hp`: Mordekaiser W), and `solo_mult` raises a hit that lands on a single enemy (Mordekaiser Q). `debuff` puts a resist cut or damage amplification on the targets an ability hits for a few seconds, named by the spell's own values so it follows patches: shares of Armor or Magic Resist (`armor_shred`, `mr_shred`: Kog'Maw Q, Kayle Q, Evelynn W, Karthus W), flat amounts (`armor_reduce`, `mr_reduce`: Rengar R, Corki E; a flat cut can take a resist below 0, where damage taken is 2 - 100 / (100 - resist)) and more damage taken (`damage_taken`: Vladimir R). `debuff` can also cut the targets' attack speed (`attack_speed_cut`: Malphite E) or the damage they deal (`damage_dealt_cut`). Self buffs (`buff` with a `duration`) carry attack speed, AD, stats and move speed (`as`, `ad`, `bonus_ad_pct`, `armor`, `mr`, `ms_pct`, any with stat ratios such as `armor_bonus_armor`), damage reduction (`damage_reduction`, or `phys_reduction` / `magic_reduction` by type: Garen W, Galio W), dodged attacks (`dodge_attacks`: Jax E, Nilah W), tenacity and a share of max Health (`max_hp_pct`, negative for K'Sante's All Out). The champion-by-champion kit review behind most overrides is summarized in each entry's `why`. To rebuild: `python3 tools/build_champion_pool.py` and `python3 tools/build_items.py` (downloads are cached in `~/.cache/deeparam-sim`).

**PBE patch.** Everything defaults to the live patch. `--pbe` on `build_champion_pool.py`, `build_items.py` and `build_augments.py` builds the PBE (test server) patch into `data/pbe/` instead (same hand-written effects and overrides, the Mayhem balance table stays live, augments missing on PBE are left out). `mayhem_sim --game-data data/pbe` runs on it, and the replay's "Change the simulation" panel has a Live/PBE switch that does the same in the browser. On the PBE patch each champion's augment pool is `data/pbe/augment_pools.json`: the live pool less the augments the PBE removes or disables, plus every augment new on the PBE (`tools/build_augment_pools.py` writes it; `--pbe` writes only that file). `make replay` also finds every champion's best PBE build into `viewer/replay-data/pbe/best-builds.json`, which fills the build slots when PBE is picked; the replays stay live. `sh tools/refresh_pbe.sh` runs the three builders and the pools with `--pbe` and copies the result to `viewer/replay-data/pbe/`, which the browser loads when PBE is picked, so a refresh needs no engine rebuild; the daily PBE check runs it.

## Positions and movement

Fights are played on a 2D lane: x runs along it, y across it (±550 units). You start at the origin and the enemy team 1300 units away, spread 250 apart. Every 0.05 s everyone moves:

- **Abilities have real shapes.** `build_champion_pool.py` reads each ability's targeter from the champion bin (line width and length, circle radius and cast range, cone angle, missile speed) into `geometry`. Abilities cast on yourself with a small radius count as self buffs.
- **You** walk toward your target until your next ability or attack is in range, waiting a moment for an earlier ability in your combo that is almost in range. Ranged champions back away from short-ranged enemies, but not past 1200 units behind the start. If your target is out of reach and another enemy is much closer, you switch.
- **Enemies** hold position, then walk in to 0.85x their own reach (the median range of their basic abilities, between their attack range and 800), strafe sideways, and back off at about half speed when you push them.
- **Time runs on League's 30 Hz server tick** (`tick_hz`, default 30 in `data/mayhem_rules.json`): you act only on a tick, and a cast, channel or attack wind-up that ends between ticks finishes on the next one (a 0.25 s cast takes 8 ticks), as in the game. Movement and damage taken step one tick at a time. `--set tick_hz=0` runs continuous time instead. Against the archive the tick matched real fights as well as continuous time, slightly better (share error 5.93 to 5.91 points, two seeds).
- **Skillshots** aim where the target will be, partly leading its movement (`aim_lead`). Each enemy inside the shape when it lands dodges with chance `dodge_chance` if the cast time plus flight time is longer than `reaction_time`, moving sideways out of the way. Instant and on-self abilities can't be dodged.
- **Damage taken** comes only from enemies whose reach you are inside, each in proportion to its share of its team's damage. Without allies the sim would put you in range of everyone far too often, so each champion's total damage taken is anchored to its real CN damage-taken share; positions decide when and from whom it lands. `in_range_damage_boost` scales the rate while in reach. In a team fight the enemies' first spells and attacks are split with your teammates, so their damage on you builds up from nothing to full over `focus_ramp` seconds (3) after they engage; without it squishy melee champions died walking in before landing anything. After that it comes as **focus fire**: `surge_share` (0.9) of it lands inside surges `surge_length` seconds long (1.5) that come `surge_gap` seconds apart on average (8), each one's size varying by `surge_spread`, with little in between; the average over a fight is unchanged. A steady stream let builds that heal as they hit out-heal it and live three to six times longer than the rest, which real games don't show; bursts can't be out-healed, so lives sit between about 11 and 22 seconds around the same median. A fight's one enemy also stands in for a team of five when it comes to Grievous Wounds (`team_anti_heal`): each of the four left out carries an anti-heal item as often as the enemy pool's builds do, so about four fights in ten have your healing cut. Mana comes back at the Howling Abyss aura's 0.1% of maximum mana per second on top of your own regeneration.

Settings: `start_distance`, `enemy_spread` (fight), `dodge_chance` 0.75, `reaction_time` 0.25 s, `aim_lead` 0.5, `hitbox_radius` 65, `lane_half_width` 550 (model). Simulated skillshots land about 74% of the time, and simulated damage taken averages 0.9x the real CN numbers.

## Targetability

Who can target or hit whom follows the League wiki's rules (Untargetability, Stasis, Invulnerability, Stealth), with each ability's state in `data/targetability.json`, built by `tools/build_targetability.py` from a sourced table (durations from the champion bins at the level-18 rank where the client has them, otherwise the wiki; patch 16.23). Each entry names the kit's own spell, so a kit that changes under it fails to load instead of guessing. The table also lists the stealth leads of `tools/ability_sweep.py` it doesn't model and why (Packmates, Kai'Sa's evolution, allies).

- **Untargetable** (Fizz E, Master Yi Q, Zed R, Vladimir W, Kayn R, Xayah R, Evelynn R, Camille R, Rek'Sai R, Maokai W, Naafiri W, Galio R, Shaco R): no new attack, spell or area of the enemies' can target or hit you. Within `reaction_time` of you going, an enemy that already started casting spends it and misses (a targeted missile on its way is destroyed, unless the ability keeps missiles); after that, enemies hold their abilities until you're back. Their attacks and steady damage stop. Gwen's Hallowed Mist holds only against enemies outside it (those inside, within its radius of her, still hit her; she is ASSUMED to stay in it, as its recast follows her). States marked `acts: false` (Vladimir's pool, Master Yi mid-strike, Fizz on his trident, Xayah's Featherstorm) also keep you from attacking or casting while they last.
- **Stasis** (Ekko R, Lissandra R on herself, Zhonya's Hourglass): untargetable and invulnerable, and you can't act. **Invulnerable** (Kayle R, Taric R): no damage, but enemies still spend spells on you.
- **The low-Health press**: like the realistic Zhonya's (`stasis_hp`, `stasis_react`), Kayle R and Taric R are held for the moment your Health is seen low; Lissandra R is cast normally, but self-cast when that moment comes if it's ready. Without foresight: Taric's star lands 2.5 s after the press, so a burst inside that window still kills.
- **Stealth**: invisible (Shaco Q, Kha'Zix R, Aurora W, Wukong W, Talon R, Neeko W, Akali W in her shroud, Vayne's Tumble during Final Hour) or camouflaged (Pyke W, Rengar R, Twitch Q, Viego's Mist), seen through by an enemy champion within the detection radius. Enemies can't start an attack or targeted spell on you; a skillshot or area is thrown where they last saw you and lands only if you're still inside it. Attacking or casting breaks it, at the start or end of the wind-up per ability, except for slots it keeps (Shaco's W and R, Twitch's R). Viego's Mist and Akali's shroud come back after a quiet spell (`regain`). The fight model acts as soon as something is up, so stealth mostly breaks right away; walking in unseen to pick a moment is not modeled.
- **Enemies' states**: an enemy's own Fizz E, Vladimir W or stealth works the same way on your side: you can't pick it as a target (you switch to another one), your areas skip an untargetable enemy, and an invulnerable one takes no damage. Damage over time already on it keeps ticking.
- **Revives**: Zilean's Chronoshift, Zac's Cell Division and Zaahen's revive make you untargetable while they wait (Anivia's egg is a target, so not hers).

The replay shows each state: the model fades (dashed ring) while untargetable or unseen, and a golden ring marks stasis or invulnerability.

## Items and augments

`data/item_effects.json` is hand-written: which items exist, which roles they suit, and their passives as effect keys. `tools/build_items.py` reads each item's name, cost and stats from the game's own item data on the live patch, and the passive numbers the item bin holds (`mDataValues`, with Riot's ARAM and then Mayhem overrides applied) replace the hand-written values; its `BIN_EFFECTS` table lists which effect key comes from which value. It writes `data/items.json`. Every legendary's passive was checked against the League wiki's 16.23 text and the item bin on 2026-11-28 (`tests/champ_sanity.cpp` holds the wiki numbers); passives or parts not modeled say so in the item's `note`. Effect keys:

| Key | Meaning |
|---|---|
| `attack_cdr_pct` | basic abilities' cooldowns drop by this share on each attack |
| `bolts`, `bolts_ad` | extra bolts per attack at this share of AD |
| `execute` | kills targets under this share of max HP |
| `kill_refund_r`, `kill_refund_r_lethality` | a kill refunds this share of the ultimate's total cooldown, plus per Lethality (Axiom Arc, Arcane Axiom; assists not counted) |
| `spellblade_*` | next attack after a cast deals base/bonus AD or AP; `spellblade_cd` |
| `storm_every`, `storm_magic` | magic damage every Nth attack |
| `onhit_cur_hp`, `onhit_own_hp`, `onhit_magic(_ap)` | on-hit damage |
| `kraken_*`, `phantom_every` | every-Nth-attack procs |
| `armor_shred`, `cleave_ad` | armor reduction, splash damage |
| `cleaver_shred` | Black Cleaver: armor reduction that builds up over 5 physical hits on each enemy |
| `grievous` | the item applies Grievous Wounds: an enemy carrying it cuts your healing by 40% while it can reach you |
| `tenacity` | shortens crowd control on you (not knock-ups) |
| `stasis_duration` | Zhonya's Stasis, once a fight: you are invulnerable and can't act for the duration, while enemies hold their abilities. **Realistic** (default; no foresight, Nico 2026-11-29): pressed once your Health is seen under `stasis_hp` (0.3) of its maximum, `stasis_react` (0.35 s, estimated) later on average, so a hit that kills first kills. **Simple** (`realistic=0`, the best case Nico chose for it 2026-11-29): used on the exact hit that would kill, which is avoided (counted as mitigated only up to the Health it saved), an upper bound. Real games show far less than the best case (archive holders die 5.5% more per minute; research/deep-review/zhonya, sim-vs-real/README.md) |
| `healing_received` | more healing from every source (Spirit Visage) |
| `ability_amp`, `ap_amp`, `damage_amp` | damage or AP multipliers |
| `maxhp_proc(_cd)` | max-HP damage proc with a cooldown |
| `burn_*` | damage over time after an ability hits |
| `proc_*`, `active_*` | Luden's-style procs and active items |
| `aura_flat`, `aura_bonus_hp` | Sunfire-style aura damage per second |
| `key~ranged` | replaces `key` for ranged champions (Blade of the Ruined King's 6%, Titanic's halves...) |
| `key_b1`, `key_b18` | a value that holds to level 8 and grows evenly from 9 to 18 (the bin's level-9 breakpoints: Kraken Slayer, Immortal Shieldbow) |
| `giant_slayer_max`, `giant_slayer_hp` | Lord Dominik's: more damage by the target's bonus Health, up to the max at this much |
| `energized`, `energize_*` | Energized items (6 stacks per attack plus `energize_bonus`, 1 per 24 units moved, fires at 100): `energize_magic` (bouncing to `energize_targets`; Statikk's grow at levels 6/10/14), `energize_cur_hp`, `energize_lethality`; `energize_on_ability` lets ability damage fire it (Voltaic) |
| `seethe_*`, `phantom_after` | Rageblade: attack speed per attack (4 stacks, lost after a pause); Phantom Hit only at full stacks |
| `flurry_*` | Yun Tal: attack speed on attacking, its cooldown cut by each attack and more by crits |
| `barrage_*` | Fiendhunter Bolts: attacks after your ultimate gain attack speed and crit (or deal true damage on a crit) |
| `overdrive_*` | Experimental Hexplate: attack speed after your ultimate |
| `sky_*` | Sundered Sky: a crit and heal on the first attack on each champion per cooldown |
| `juxta_*` | Terminus: armor and magic penetration per Light/Dark pair of hits |
| `vile_*` | Bloodletter's Curse: MR reduction stacks from ability and passive magic damage |
| `focus_*` | Spear of Shojin: ability damage per stack, one per damaging cast |
| `ramp_amp_*`, `ramp_omnivamp` | Riftmaker, Liandry's, Haunting Guise: damage up per second in combat, to a cap (omnivamp at the cap) |
| `hypershot_*` | Horizon Focus: ability damage from far marks the target to take more damage |
| `dist_amp_*` | Hexoptics C44: basic damage up by distance |
| `low_hp_amp*` | Shadowflame: magic and true damage crit targets below a Health share |
| `delay_taken`, `delay_duration` | Death's Dance: part of the damage taken comes in over a few seconds; a kill clears it |
| `resist_boost(_after)` | Jak'Sho: more bonus resists after a few seconds in combat |
| `magic_shield_own_hp` | Kaenic Rookern: a max-Health shield against magic damage |
| `spell_shield_cd`, `spell_shield_reset` | a spell shield; champion damage restarts its timer (Banshee's, Edge of Night) |
| `item_hp_amp`, `awe_ad_max_mana`, `awe_ap_bonus_mana`, `awe_hp_bonus_mana`, `hsp_pct_per_bonus_mana`, `crit_per_bonus_hp`, `ah_per_bonus_ad`, `as_per_hsp` | stat conversions (Warmog's, Manamune, Archangel's, Winter's Approach, Diadem, Atma's, Endless Hunger, Blossoming Dawn) |
| `stack_crit`, `stack_first_ad` | stacking buffs: crit per stack (Rite of Ruin), extra AD on the first stack (Hubris) |
| `trig_splash_*`, `trig_base_ad` | trigger amounts for the other enemies hit (Titanic, Ultra Hydra) and by base AD (Hullbreaker) |
| `active_heal`, `active_shield`, `active_shield_duration`, `active_self`, `active_max_hp_true`, `active_radius` | support actives on cooldown once the fight is on: a heal or shield for allies (you too with `active_self`), counted in `heal_shield_out` (Locket, Redemption, Mikael's); Redemption's max-Health true damage in a circle |
| `timed_every`, `timed_max`, `timed_hp`, `timed_mana`, `timed_ap`, `timed_from_minute` | stacks that grow with game time (Rod of Ages: one per 40 s from the minute it's bought, 10 at most); the fight's level gives its minute from `model.level_minutes` in mayhem_rules.json (real games' level at each minute) |
| `eternity_mana_taken`, `eternity_heal_spent`, `eternity_heal_cap` | Rod of Ages Eternity: mana back from damage taken, a heal per mana spent on a cast, to a cap |
| `crit_taken_cut`, `active_slow`, `active_slow_duration` | Randuin's Omen: less damage from enemy crits (the enemy's crit share of its damage, from its build) and its active's slow around you, used only when an enemy is in reach |
| `aura_as_slow`, `aura_as_slow_radius` | Frozen Heart: enemies near you attack slower (cuts the attack part of their damage stream) |
| `overheal_shield` | Bloodthirster: life steal over full Health fills a lasting shield up to this amount, in the fight only |
| `low_hp_slow`, `low_hp_slow_below`, `low_hp_slow_duration` | Serylda's Grudge: abilities slow enemies below a Health share |
| `ally_chain_heal`, `ally_chain_shield` | Moonstone Renewer: a heal or shield on an ally chains this share to another ally |
| `soul_rate`, `soul_conversion`, `soul_min`, `soul_max` | Echoes of Helia: pre-mitigation damage stored as Soul Charges (capped by level), spent to heal an ally on your next ally heal or shield |
| `censer_as`, `censer_onhit`, `censer_duration` | Ardent Censer: attack speed and magic on-hit for you after you heal or shield an ally |
| `immob_vuln`, `immob_vuln_duration`, `immob_ah` | Imperial Mandate: an immobilized enemy takes more damage for a while; haste for abilities that immobilize |

`item_effects.json` lists every item the Howling Abyss shop sells (consumables aside) plus the items augments hand out, in groups: `boots`, `items` (legendaries), `components`, `starters`, `rewards` and `transforms` (Muramana, Seraph's Embrace, Fimbulwinter and Diadem of Songs, the items Mana Charge items become, at the bin's full mana; the untransformed items count only their own mana). Only boots and legendaries go into the build search; the rest can be put in a build by hand. Move speed, tenacity and heal and shield power come from the item bin as the effect keys `ms`, `ms_pct`, `tenacity` and `heal_shield_power`.

Items that share a group in `item_effects.json` (`group`: Last Whisper, Blight, Hydra, Lifeline, Magical Opus) can't be in one build, as in the game: `--items` with two of them is an error and the build search skips such pairs. Move speed goes through the game's soft caps (above 415 only 80% counts, above 490 only 50%).

`data/augments.json` has every Mayhem augment in the live patch (240), with Riot's Kiwi ids. 184 of them have an effect in the simulator; the rest carry a `not_modeled` reason (they help allies, change summoner spells, give gold or items, or need takedowns or movement) and the optimizer skips them. The original 14 augments keep a hand-written mapping in `tools/build_augments.py`; every other augment's effect keys are written in `tools/augment_effects.py`, with values read from the augment spell's DataValues and calculations (`dv`, `calc`, and `lvl` for values that grow from level 1 to 18). `rmult(...)` reads a calculation's ranged multiplier (The Boom and the Bass, Take'em Down Down Down, Third Times the Harm, Juiced). `tests/simulator/test_sim_wiki_augments.py` checks the augments against the League wiki's text (`data/wiki/mayhem_augments.json`): the trigger its wording names, and the melee/ranged split. Values with no client equivalent stay hand-written with a note: Erosion assumes 15 stacks on average, Tank Engine 10 takedowns, and Witchful Thinking gives 20-80 AP by level as its tooltip shows (its unused DataValue says 70). **Extra on-hit applications.** Everything that applies on-hit effects again (Guinsoo's Phantom Hit, Double Tap, Dual Wield, Typhoon, Runaan's bolts, Statikk Shiv's bounce, Dusk and Dawn, BEES, Ethereal Weapon, abilities that apply on-hit) applies all of them, at the effectiveness it gives: item and augment on-hit damage, Hydra cleave, on-hit augment procs (`trig_onhit_aug`: Firebrand, Light 'Em Up, Tickle Monster, Third Times the Harm, Clown College, Take'em Down) and stacks (`stack_onhit_aug`: Master of Duality, Tap Dancer), Mystic Punch's cooldown cut (never below 0.5 s, its `MinCDR`), and the champion's own on-hit effects. Kraken Slayer counts the Phantom Hit only. Every-Nth counters and stacks count only on the attack's target, not on bolts or bounces to other enemies. A proc that applies on-hit says so with `trig_onhit` (the effectiveness) and `trig_onhit_times` (BEES: 4 bees at 40%). `data/onhit_effects.json` (built by `tools/build_onhit_effects.py` from the League wiki, nothing hand-picked) lists the abilities that apply on-hit (`applies`, with the effectiveness their text gives) and the champion effects that are on-hit effects (`again`: the ones the wiki's Guinsoo's Rageblade page records as applying again from Phantom Hit, minus `not_again`). The page's own variables and arithmetic are resolved first (Master Yi Q's 75%). Later strikes of a cast on the same target that apply on-hit again are in `repeats` (Master Yi Q: 3 more marks at 18.75% on a lone target), and what a cast's own applications don't set off is in `skips` (Master Yi Q: no Double Strike stacks, no cooldown cut of its own). Abilities whose effectiveness the page leaves undefined would stay in `unknown`, not applied. Abilities that make each basic attack apply on-hit again for a while are listed in `per_attack` and not modeled yet (Yunara Q's spread attacks). Champion damage over time (ability hits flagged `per_second`) counts as a Burn for Infernal Conduit (each tick, one a second assumed, cuts basic ability cooldowns; the wiki notes say item burns don't, a bug) and can crit with Vulnerability once per 5 s per ability, unless the ability can already crit. DoTs the champion data lumps into one hit (Brand's Blaze, Teemo's poison) don't count yet. The Boom and the Bass does not apply on-hit a second time (its wiki text names damage only). Archmage refunds a randomly picked other ability that is on cooldown (the ultimate included), by 30% of the cast ability's cooldown; abilities with no damage of their own that are free to cast (`cast_for_refund` in `champion_overrides.json`, e.g. Ashe's E) are then cast just for the refund. Spin To Win amplifies and hastes the abilities flagged `spinning` in `champion_overrides.json` (the League wiki's list of eligible abilities; spinning passives are left out). Jeweled Gauntlet and Jeweled Bracelet leave alone the abilities flagged `crits` (abilities that can already critically strike, from the site's wiki kit rows plus Master Yi Q and Talon Q's melee crit version), as the wiki notes say; those abilities' own crits are in their numbers (Talon Q) or not modeled. Abilities whose heal or shield can go to allies carry `ally` (the tooltip names allies; `tools/build_champion_pool.py`), and ally-only ones keep their amount as `ally_heal`/`ally_shield` (`ally_only` in `champion_overrides.json`: Soraka W, Senna Q, Yuumi R) instead of healing the caster; heal-only ally abilities are cast on cooldown. Those heals and shields set off the support items above and count in `heal_shield_out`. Abilities flagged `as_cd_per`/`as_cd_max` (Yasuo's and Yone's Q, Yone's W) take that share of bonus attack speed off their cooldown, up to the cap, instead of using ability haste (`no_haste`). Heal and shield power (`heal_shield_power`, `hsp_per_resist` for Protein Shake, Diadem of Songs' Harmony) adds up; other "increased healing and shielding" modifiers (`heal_shield_amp`: Back To Basics, Bolstered; Critical Healing's `heal_shield_crit`; Overflow) multiply on top of it, as the League wiki's Heal and shield power page says. Effects that scale with heal and shield power (Mercy's Strike, Sword of Blossoming Dawn) read the stat alone, and Jak'Sho's resist boost raises Protein Shake's part.

**Removed augments.** `data/removed/augments.json` (built by `tools/build_removed_augments.py`) adds every augment taken out of Mayhem since 16.2, each from the last patch it was in (`"removed": {"first", "last"}`), so they can be tested before Riot brings them back: `./mayhem_sim --game-data data/removed --champ Jinx --augs critical_missile`. Champions and items stay live (a `--game-data` dir falls back to `data/` for files it lacks), and no pool holds a removed augment, so the optimizer only uses one named with `--augs`.

Augment effects come in a few families, handled by the engine in `src/champ.cpp`:

| Keys | Meaning |
|---|---|
| plain stats, `*_l1`/`*_l18` | flat stats, or values that scale linearly with level |
| `trig_on` + `trig_*` | a proc on attack, ability, hit, crit, immobilize, dash, timer, kill, shield, channel, damage taken or any cast (13: once per cast, hit or not): damage (`trig_flat`, `trig_ap`, `trig_ad`, `trig_max_hp`...), heal (`trig_heal_*`), shield (`trig_shield_*`; `trig_shield_refresh` makes a new one replace the last), CC, with cooldown, every-Nth, per-target and radius options; `trig_chance_crit` scales it by your crit chance (Rite of Ruin's Salvage the Wreckage) |
| `stack_on` + `stack_*` | stacks gained on an event (the `trig_on` codes), each giving AP, AD, attack speed, move speed, Armor or MR (`stack_armor`, `stack_mr`: incoming damage is recomputed as they change, Adamant), with a cap and duration |
| `spell_bind` + `spell_*` | buffs to one ability: the best basic ability by damage per cooldown of the kind named (any, aoe, missile, cc, buff, dash) |
| conversions | `ap_to_ad` (after % AP boosts like Rabadon's: rule `ap_amp_before_conversion`, from real games' stats), `ad_to_ap`, `crit_per_ap`, `as_per_ap`, `as_to_ah`, `ms_to_as` and similar; `ad_to_as` (bonus AD becomes attack speed), `as_to_crit` + `as_crit_rate` (part of bonus attack speed becomes crit damage), `mana_to_ap` (item mana becomes AP), `hp_to_lethality` (bonus HP becomes lethality), `ap_per_bonus_hp` |
| `adaptive_amp_total` | Goliath's Adaptive Force amp: AP builds get % AP, AD builds % of TOTAL AD, base included (matches real games' stats; `adaptive_amp` boosts bonus AD only) |
| `bonus_ad_pct`, `amp_q/w/e/r`, `ah_q/w/e/r` | more bonus AD; damage, healing and shielding or ability haste for one ability slot (the PBE's Pentakill augments) |
| `trig_self_below`, `trig_ranged` | a proc that fires only while your HP is below a share; a scale for ranged champions |
| `trig_inner_radius`, `trig_inner_scale`, `trig_cd_cut_per_outer`, `trig_cd_min` | an area with an inner ring that takes less (Endless Decimation: 240 of 460 at 50%); only enemies on the outer edge heal you and shorten the cooldown |
| `trig_burn_ticks` | the proc is a Burn of this many ticks; with Infernal Conduit each tick cuts basic ability cooldowns (Firebrand, Pressure Cooker) |
| `trig_max_hp_per_ap`, `trig_max_hp_per_bonus_ad` | target max-Health damage that grows with AP or bonus AD (Slime Time) |
| `<key>__ranged` | replaces `<key>` for ranged champions (the client's ranged values: Symphony of War's Lethal Tempo and Conqueror heal) |
| `bonus_armor_pct`, `bonus_mr_pct` | more bonus Armor or Magic Resist by a share (Fortified, Mystic Guard, Steadfaster Presence) |
| `revive_*`, `invuln_*`, `start_shield_*` | revives (Hellbent), short invulnerability, a shield at the start of the fight |
| `bonus_armor_pct`, `bonus_mr_pct`, `bonus_resist_pct`, `low_resist_threshold` + `low_resist_pct` | more of all bonus Armor / Magic Resist (Fortified, Mystic Guard); Steadfaster Presence's larger share below a Health threshold scales the damage taken there |
| `mana_shield`, `mana_shield_cap`, `mana_shield_duration` | Blue Barrier: each cast shields you for a share of the mana it spent, capped per cast |
| `spell_no_haste`, `spell_amp_per_ah` | One Hit Wonder: the bound ability ignores general ability haste and deals this much more damage per point of it |
| `rise_recasts`, `rise_window`, `rise_amp`, `rise_duration` | RISE: a kill soon after your ultimate hit the target gives a recast (kept within the ultimate's own cooldown), each one stronger |
| `cast_empower_max_hp`, `cast_empower_max_hp_per_hsp` | Mercy's Strike: the attack after the bound cast deals a share of the target's max Health as magic damage, more with heal and shield power |
| `mad_scientist` + `mad_ap_amp`, `mad_ad_amp`, `mad_hp_pct`, `mad_ah`, `mad_ms_pct` | Mad Scientist: each fight rolls one of its two forms, half the time each |
| `trig_max_hp_per_ap` | a proc's share of the target's max Health that grows with AP (Upgrade Stormsurge: 10% + 2% per 100 AP) |
| `low_target_amp`, `low_target_below` | more damage to enemies below a share of their max Health (Executioner) |
| `onhit_magic_at_as`, `onhit_at_as` | on-hit magic damage while your attack speed is at a breakpoint or above (Lightning Strikes) |
| `death_aoe_radius` + `death_aoe_*`, `death_aoe_stun` | DropBear: on death, damage (amount keys) and a stun around you, scaled for a short life like Dive Bomber |
| `trig_heal_dealt` | a proc heals you for this share of the damage it dealt (Quantum Computing) |
| `trig_root` | a proc roots the enemies it hits for this long: they can't move but still act (Frost Wraith) |
| `trig_onhit`, `trig_onhit_times`, `trig_onhit_aug`, `stack_onhit_aug` | a proc applies on-hit effects at this effectiveness (this many times); a proc or stack that also fires from extra on-hit applications (see above) |
| `permanent_stack_amp`, `permanent_stack_from_level` | Stackosaurus Rex: the champion's assumed level-18 permanent stacks (kit stats that grow from 0, `stack_adds` hits such as Nasus Q) grow by this share of themselves for the levels after the pick level |

`data/augment_pools.json` lists the augments each champion can be offered, made by `tools/build_augment_pools.py` from every augment seen on that champion in the per-champion build stats (95 to 162 each). The optimizer only picks from the champion's own pool, and `--list --json` includes it. **Poro Stampede** (a quest augment) is modeled as already completed with 20 Poros fed: its Poro Charge spell fires 3 waves of Poros down the lane once per fight, each a wide, slow skillshot dealing 100-200 (by level) + 20 per Poro fed as physical damage, half to champions already hit (`poros_fed` in the augment changes the waves; the waves' length, width and spacing are estimates).

## 5v5 teamfights

`--champ Jinx --allies Lulu,Leona,Ahri,Darius` pits your team of five against five enemies (`--team`, default: the five most likely enemies not on your team). Everyone uses their most popular build unless given one (`Name:items=a+b:augs=c+d`; `--items`/`--augs` for yours). Each of the ten champions first plays its own fight against the other team, which gives, fight by fight, its damage per second against them and how much damage it takes before going down (Health, healing and shields). The two teams then trade that damage at once: each side's damage spreads over the other side's champions still standing in the shares each takes of its team's damage in real games (front-liners soak the most), and a champion who goes down stops dealing damage. Both teams' damage is scaled by one factor so the damage everyone takes per second matches its own fight; that sets how long fights last, not who wins. The result is the share of fights your team wins (a fight still going at 120 s counts half), the median fight length, each champion's damage share, time standing and survival, and who goes down when in a median-length fight. Swapping the teams gives exactly the opposite odds. `viewer/team.html` is the page for it (the site's "5v5 teamfight" tab).

## Short against long fights

Every summary reports `dps_short_fight` and `dps_long_fight`: damage per second over the first 6 and the first 20 seconds from the champion's first hit (going down early counts against both). `tools/build_fight_length.py` runs every champion's simulated best build and writes `viewer/replay-data/fight-length.json` with each champion's long-fight edge (its long/short ratio against the median champion's), shown on the site's "Short vs long fights" tab.

## Mode rules

data/mayhem_rules.json holds the mode-wide Mayhem and ARAM rules the engine applies to everyone: crit chance over 100% becomes Adaptive Force (0.75 per 1%, so AP or 0.45 bonus AD), the 5.0 attack speed cap, bonus base health (to 600 melee, 400 ranged at 18) and bonus armor and magic resist (melee), Combo Breaker (each separate immobilize grants 20% more tenacity for 3.25 s, stacking), and the ARAM long-range cut (85% to 70% of damage from enemy champions 1000 to 2000 units away, not damage over time or ultimates). The On Fire! buff is an optional fight setting (`--set on_fire=1`; "Your champion" in the panel's advanced settings). When an enemy drawn from the pool dies, a new random champion steps in (weighted by how often each is played, never one already in the fight), with its own build and kit (it deals the same share of damage as a returning enemy, the setting the fights were tuned with); `--set random_respawn=0` brings back the same champion, and enemies named with `--team` always come back as themselves. Replay traces list every enemy that fought in `fight.team` and each ability's cooldown with the build's haste as `build_cooldown`, which the viewer shows under the ability icons.

## 3D and 2D editions

`viewer/full.html` is the fight replay with the fight drawn with 3D models; the website's 1v1 tab shows it by default. `viewer/index.html` is the same page drawn in 2D with champion icons, which the website shows when a visitor picks "Performance mode". Both run the same fights, settings panel, modes, leaderboard, sounds and controls; only the arena's drawing differs. full.html is generated from index.html by `python3 tools/make_full_viewer.py` (a test checks it is current). Both editions and the model and sound files are public.

## Modes

Damage is the default measure. `--metric taken|mitigated|healing|cc` (the page's Mode picker) makes the build search rank builds by another per-fight total instead: damage you take (Health lost), damage mitigated (what the enemies threw at you that your Armor, Magic Resist, shields and damage reduction kept off your Health), Health you restore to yourself, or seconds of crowd control you put on enemies (overlapping crowd control on one enemy counts once). Every summary carries all four as `damage_taken`, `damage_mitigated`, `healing` and `cc_seconds`, averaged per fight; the replay shows the chosen one's running total for the fight. For healing, mitigation and crowd control the search also tries the items that keep you alive longest, since those totals grow with time alive.

## Survival leaderboard

The Leaderboard lists each champion's best build visitors have simulated, highest damage per second first, with the fight's damage taken, damage mitigated, healing, shielding and crowd control alongside. Every build simulated on the live patch in the replay page is entered on its own (no button): only the build (champion, items, augments) goes to `/api/sim-scores` (web/src/app/api/sim-scores/route.ts), never who sent it, and it is stored as pending in the `deeparam-sim` D1 database (table `submissions`, one row per build, at most 50 a day per visitor). The damage the browser sends is never shown. On the board every champion fights the same enemy, Ashe with her most popular build (Teemo for Ashe), with the default settings until it falls. `tools/verify_leaderboard.py --query` prints the SELECT for the pending builds and the listed ones; `tools/verify_leaderboard.py rows.json` checks each build is legal (known items, at most 6 with one pair of boots, no repeats, at most 4 augments from the champion's pool), runs it with the native `mayhem_sim` against that enemy and prints SQL (the other numbers go in the `stats` JSON column): each champion's best build of the patch is `verified` (listed), the others `checked` (kept so a repeat isn't simulated again), a new build that fails is `rejected`, a listed build that no longer works (an item or augment gone after a patch) is deleted, and checked or rejected rows from an older patch are deleted. A scheduled job runs it every few hours, so listed builds are re-checked each time. Each row links to `/simulator?tab=replays#Champion&items=…&augs=…`, which loads and simulates that build against the same enemy.

## Optimizer

Boots, five legendaries and four augments. Items are searched greedily to pick about 14 candidates, then every five-item combination is screened on a few fights, then augments are added greedily, and the finalists are re-run on 2000 fights. Every build sees the same fights (common random numbers). Only items whose roles fit the champion's class and ability scalings are searched; `--any-items` lifts that. The objective is damage per second over all the time fought: the damage of every fight divided by the seconds of every fight (`mean_dps`; `damage_per_fight` and `time_alive` are its two halves). It is not the average of each fight's own rate, which counted a fight that ended two seconds after one big combo as much as a long one and so overrated builds that burst and die. `p5`, `median` and `p95` are still the spread of the single fights' rates. Settings live in `data/mayhem_rules.json`.

`--search smart` (used by `make replay` for the published best builds) searches items and augments together. It shortlists 15 items and about 10 augments, screens every five-item set and every four-augment set, then races the best 24 item sets × 12 augment sets, every boots option and the quick search's best builds with successive halving. Each build starts with 250 fights, and the best third go on with three times as many. The last 4 are compared on 20,000 fights. Fights are shared between rounds, so each round only plays new ones. It takes about 3 to 8 times as long as the quick search (Jinx: 80 s instead of 10 s on 4 cores). Settings are in `optimizer.smart`.

## Limits

- Passives, stacking and HP-scaling kits are mostly missing, so fighters and juggernauts (Sett, Sion, Mundo, Mordekaiser, Gwen, Diana) are underrated.
- Supports are compared on damage builds, and tanks build glassy because only damage is optimized.
- Across all champions, simulated DPS ranks champions only roughly like their real CN damage share (Spearman 0.59 on 26.23, 95% interval 0.47 to 0.69, `tools/validation.py report`; 0.57 before focus fire, 0.48 before damage per second was pooled over all fights), and most of that comes from roles: within a role the order is close to random for marksmen (-0.03) and weak for assassins, fighters and mages (0.14, 0.17, 0.23; supports 0.78, tanks 0.65). Simulated DPS plus role predicts the real share at 0.62; role alone at 0.45. Damage taken ranks like the real damage-taken share at 0.80 (0.72 before focus fire). What is left is the one-on-one format: area-damage bruisers (Ambessa, Hecarim, Swain, Rumble, Lillia) are underrated and ranged auto-attackers and enchanters on damage builds (Kayle, Garen, Lulu, Karma) overrated. Tested and left out, all inside the noise or worse: fighting the whole team (`--set team_size=5`, also with the enemies' damage retuned), a closer start or a shorter fight cap, time alive, scoring by survival, melee champions losing attack time, and ranged champions pausing their attacks to kite (within-role +0.03, overall unchanged). Use the simulator to compare builds for one champion, not to rank champions.
- Mystic Punch is picked very often; its value may be too generous.
- Yunara's kit is built from game data like every other champion's. The older hand-written Yunara simulator was retired on 29 Nov 2026.

## Tuning sensitivity and validation

Two reports feed the Simulator page's Tuning and Accuracy tabs (`make analysis`, also run by `make replay`), both
in `analysis/`:

- **Tuning sensitivity** (`tools/sensitivity.py` -> `analysis/tuning-sensitivity.json`): every champion, with its
  most-played real build, has seven levers nudged by -10%, -5%, +5% and +10% (Mayhem damage dealt and damage taken
  modifiers, ability damage, base AD, base attack speed, base health, base resists), and every legendary item's stat
  line is nudged the same way on the twelve most-played champions that build it. Each step replays the same fights
  (common random numbers: the same seeds at every step), three seeds of 300 fights. Per curve it reports the
  elasticity (slope of log result on log(1 + change): +1% lever -> e% result) for damage per second, time alive,
  damage per fight and damage taken, its standard error across seeds, a curvature term and whether the curve is
  monotone, plus role medians and an "exchange rate" (how many % of each lever buy the same damage per fight as
  +1% damage dealt). About 21,000 runs, 15-20 minutes on 4 cores.
- **Validation** (`tools/validation.py report` -> `analysis/validation.json`): the accuracy check from
  `tools/accuracy.py` with 95% bootstrap intervals (2,000 resamples of champions) on every rank correlation, the
  role-adjusted model scored leave-one-out with calibration bins, calibration slope, R squared and mean absolute
  error, a role-only baseline (what the Simulator adds over knowing the role), raw bias and residual spread per role,
  and the champions furthest off.
- **History** (`tools/validation.py history` -> `analysis/validation-history.json`): earlier Simulator versions
  checked out into scratch work trees, built and scored with today's real builds and real shares, so every point
  uses one yardstick. Add a commit to it with `python3 tools/validation.py history analysis/validation-history.json <commit>`.

## Checking the Simulator against the game

- **Stat sheet** (`mayhem_sim --champ X --items a,b --augs c --set level=N --sheet`, or `--sheets FILE` for one JSON
  request per line, `-` for standard input): the champion's stats at the start of a fight, named as Live Client
  Data's `activePlayer.championStats` names them (`armorPenetrationPercent` and `magicPenetrationPercent` are the
  share of resist left, as the game reports them; `critDamage` includes the base 200%). Every stat conversion and
  multiplier shows up here, so the game's own readings check them one to one.
- **In-game stat check** (`tools/stat_check.py READINGS.jsonl`): readings as the overlay's `stats.jsonl` writes them
  (`{champ, level, items, augments, stats}`, ids or Simulator keys), or match-timeline minutes in the same shape,
  against the sheets: the median miss per stat and the items and augments the misses gather on. Aggregates only.
- **Text watch** (`tools/text_watch.py`): the client's own text for every item (description), augment (tooltip) and
  ability (passive and spell tooltips) the Simulator models, in `data/text_watch.json`. Patch day
  (`simulator-patch.yml`) compares the new client text with it and adds every changed entry to
  `data/text_watch_flags.json` as `recheck`; the patch rehearsal previews the PBE's changes. Value placeholders stay
  in augment and ability text, so number changes (which the builders move by themselves) don't flag; item
  descriptions carry their numbers. `--ack item:rageblade "note"` marks a flag checked.
- **Known League bugs** (`data/known_bugs.json`, `tools/known_bugs.py`): documented game bugs that change a
  fight's numbers are copied, because a bug shows how the game really computes something (Spirit Visage raising the
  life steal stat, Black Cleaver's per-frame Carve, Sylas' 175% passive crit, ...). Live patch only: the weekly
  accuracy run and patch day read each bug's wiki note and flag the ones that are gone (Riot may have fixed them;
  drop the reproduction and its registry row), and list new wiki bug notes not yet reviewed
  (`data/known_bugs_reviewed.json`; `--mark-reviewed` after a review). Each reproduced bug has a registry row and a
  test in `tests/simulator/test_known_bugs.py`; the C++ hooks are ablation-checked in `tests/champ_sanity.cpp`.
- **Verified interactions** (`tests/simulator/verified_interactions.json`): every interaction checked against a
  source, with the test that locks it. Sources: `game` (real games or the Practice Tool), `wiki`, `client`, and
  `sim` (a Simulator conclusion locked against regressions, not ground truth). An entry may point at a `cases_file`
  of many cases run as `test[<case id>]`. `tools/verified_coverage.py [--picks archive-players.json]` reports each
  item's and augment's best check (game, wiki, client values, modeled but unchecked, no effect) and the ones whose
  text changed since.

## Fight replays

`viewer/` animates one simulated fight per champion: you, the enemy you are hitting and the rest of their team, with every cast, attack, damage number, kill and stun drawn as it happens. Everyone stands where the simulation put them, and each ability is drawn at its real size and shape (line, circle or cone); a faint red line marks each enemy whose reach you are inside. The floor is the Howling Abyss itself (the game's minimap art, turned so the bridge is the lane), and Poro Charge waves run down it as rows of Poros. Both are served from the site's own copies of the game files (`/assets/cd/`), with `viewer/replay-data/art/` (`floor.png`, `poro.png`) as a fallback. (Champion pick quotes are no longer kept, so choosing a champion plays nothing.) Every fighter is the champion's animated 3D model (three.js), posed from the simulated timeline: each cast plays that ability's animation, attacks and crits play theirs, champions play their run while they walk, and stuns and deaths show too. Models are drawn at the champion's in-game size on the same scale as the floor and ability shapes (the model's own units times its base skin's scale, so Malphite stands taller than Teemo). Enemies fight from the first second, as you do. Clicking an ability, or pressing Q/W/E/R, makes your champion cast it. Enemies open with their recommended combo when they engage and then keep casting their Q, W and E in that order (R once), with the ability's icon above them; each stun on you is shown as an enemy's ability landing. The simulator models enemy damage as a steady rate, so enemy casts are for show and don't change the numbers. A missing animation falls back to the basic attack (Garen has no separate W, for example). Champions without a model fall back to Riot's ability preview clips.

```sh
make replay                          # traces for all champions + icons; clips stream from Riot
make replay CLIPS=--clips            # also store shrunk clips locally (about 50 MB, needs ffmpeg)
make replay MODELS=1                 # also build the 3D models (about 130 MB, needs Node; see below)
cd viewer && python3 -m http.server  # then open http://localhost:8000/#Ahri
./mayhem_sim --champ Jinx --trace jinx.json   # one champion's trace
```

Without a computer, the **Simulator replays** workflow (`.github/workflows/simulator-replays.yml`, started from the Actions tab on a work branch) runs the same steps on GitHub, minus clips, models and game sounds, and commits the result to that branch. Run it after any change to the engine or champion data that moves the numbers, or the ready-made replays drift from what the page computes live. If only its last part fails, start it again with `from_run` set to the failed run's id: it reuses that run's best builds and reports.

`make replay` and that workflow also write `viewer/replay-data/common-builds.json` (`tools/common_builds.py`): every champion's five most-played real builds with its usual augments, simulated in Realistic and Simple mode, so the apps can show them without running the simulator during a game.

**Build interactions.** `tools/build_sweep.py --sweep` takes each champion's most-played real build and adds, one at a time, each modeled augment from its Mayhem pool to an empty augment slot and each legendary item to an empty item slot. It runs five-against-five fights (about 35,000 builds, 9 minutes on 4 cores) and flags crashes, impossible numbers, builds with no damage, changes over x2.5 or under x0.4, and a champion whose change is far from what the same augment or item does for everyone else. It runs every night as the `builds` job of the Fight simulator check, and the findings issue lists the flags. `--cases FILE` checks builds as given: JSON lines with `champ`, `augments` and `items` (game ids) and an optional `headliner` name. The PC app writes these from its archived games, so those reports stay on Nico's runner.

The replay shown is the median-DPS fight out of the first 200 for the best build, so it is a typical fight rather than a lucky one. `--trace` records the same fight the simulator scores (recording never changes the random draws; `make test` checks this). In `viewer/replay-data/`, the simulator's own output is committed so the website can show it: `index.json`, `traces.json`, `best-builds.json` and the WebAssembly engine. The icon atlas, clips and built models are not, because they belong to Riot Games. Without them the viewer loads icons, ability clips, built models, fonts and three.js from the website's own copies under `/assets/` (`web/public/assets/`, kept by `web/scripts/fetch_assets.py`; see the Website thread's asset map). After changing the viewer or its data, bump `REPLAY_VERSION` and the `?v=` tags in `viewer/index.html` so browsers fetch the new files.

**Summons in traces.** Ivern's Daisy (`pet.model`), Annie's Tibbers (`summon` on an ability: it stands where the ability lands while its area lasts) and Viego's souls (taken the moment they drop) are recorded for the 3D replay without changing any numbers: `{"k": "summon", "u": uid, "x": model, "a": seconds it stays, "s": slot, "ax": x, "ay": y}`, `{"k": "unsummon", "u": uid}` and, for each of Daisy's attacks, `{"k": "sattack", "u": enemy uid, "by": uid}`. Summon uids start at 1000, and a summon's uid, x and y are in the `p` triples of `pos` events while it is out. Daisy walks beside your target at 600 units a second. The replay shows them: Tibbers enters, stands and goes with his own model and clips, a Viego soul rises where the enemy fell and drifts into Viego, and in the 2D edition (or while a model loads) each is its HUD icon in a blue ring. `tools/build_props3d.py` builds their models, icons and `summons.json` into `web/public/assets/map3d/` (`summon:<name>` in models3d.js). Daisy has only her icon so far: her skeleton and animations need another client export.

**Sounds.** With the models, each cast plays that ability's sound and each death the champion's death sound, yours at full volume and the enemies' quieter; the Sound button turns them off, and browsers only allow sound after the first click or key press. `tools/build_game_sounds.py` (run by `make replay SOUNDS=1`) takes them from a local League install: each champion's Wwise banks name their events after the spell (`Play_sfx_Ahri_AhriQ_OnCast`, `Play_vo_Ahri_Spell3DQCast`, `Play_vo_Ahri_Death3D`), so every slot gets its own sound effect mixed with its voice line. It writes `viewer/replay-data/sounds/sounds.m4a` and `sounds.json` (Riot audio, not committed). It needs `pip install cdtb zstandard xxhash`, `cdtb fetch-hashes` once, and vgmstream-cli to decode the banks; `--dry-run` prints the events chosen for each champion. A few spells whose events don't carry the spell's name are mapped by hand in `EVENT_ALIASES`. Without those files the page uses the website's pack in `/assets/sounds/` (owner-only): `tools/pack_clip_sounds.py` cuts each ability's sound (the `sound` offsets in `index.json`, picked by `tools/build_sounds.py`) from the ability preview clips into one small `sounds.m4a`, so the replay needs no video clips. That pack has no death sounds, and its sound is sometimes the wrong action.

**Map sounds.** `/assets/sounds/map.json` adds the Howling Abyss: its ambience (a loop, soft, while the fight plays), a Mayhem kill sound, Poro Charge's waves, Hellbent's revive, and the announcer: first blood, each multikill the first time you reach it, "an enemy has been slain" when nothing was said for 15 s, the ace, your death, and victory or defeat at the end. Visitors pick the voice (or none) under Announcer in the site's settings. `tools/build_map_sounds.py EXPORT_DIR` builds `ambience.m4a`, `map.m4a` and `map.json` from a client export (`tools/dump_map_assets.py`); it needs vgmstream-cli and ffmpeg. Event names come from the export's game data and the announcer's naming pattern; `--dry-run` prints the events chosen.

**Models.** `tools/build_models.mjs` keeps the animations the replay uses (idle, attack, crit, Q, W, E, R, stunned, death and the extras below), shrinks textures to 512 px WebP and compresses meshes with meshopt, about 0.4 to 1.7 MB per champion. For now it downloads the exports from modelviewer.lol; they are meant to be replaced with models exported from a local League install. `viewer/clips.js` picks the clips by name (shared by the builder and the viewer): besides the main ones it keeps one idle variation, up to two more versions of each ability and the clip that eases each ability back to idle. The viewer hides the parts the game hides (Teemo's mushroom, Ornn's poro) using the visibility data in those files, and keeps each model on its spot in the arena by ignoring root motion. **Animation.** `tools/build_anim_data.py` reads each champion's animation graph and spell tags from a local League install into `viewer/replay-data/anims.json` (clip names and tags only, committed): an ability plays its clips in the game's order (wind-up, cast, channel loop, hit), successive casts take turns where the game has several (Riven's Q: A, B, C; clicking the ability again plays the next), the idle slips into the champion's idle variations every few loops, and clips blend into each other instead of snapping. Spells tagged `PositiveEffect_MoveBlock` (the champion is carried by the spell) dash the model toward its target and back, and `PositiveEffect_Teleport` blinks it there and back with a flash at both ends; a spell that only sends a shadow (Zed W) doesn't move it. Champions or slots the graph doesn't cover use the name-based picks from `clips.js` instead (the n-th cast plays the n-th version, then its ease-back clip), and their dashes come from the ability descriptions (`dash` in `index.json`).

### Combos

Every champion casts in its recommended combat combo (`data/combos.json`, e.g. Ahri `EQRW`): when several abilities are ready, the one earliest in the combo goes first. The combos are written by hand from common guide combos, so they are approximate. `--combo RWQE` (or the page's Combo field) changes yours; `--set combo_order=0` goes back to strongest ability first.

### Changing the simulation in the page

Under the replay, **Change the simulation** edits the build (boots, five items, four augments), the enemies and the main fight settings (level, fight length, enemy damage, crowd control, dodging; the rest, including the combo, are under **Advanced settings**), then re-runs the simulator in the browser (`make wasm-mayhem`, run in a Web Worker) and replays a typical fight with the new setup. Enemies default to the China-server mix; you can instead pick five champions and change each one's HP, armor, MR and share of their team's damage, or fight training dummies, which default to the average enemy's HP, armor and magic resist (change them under Advanced settings, Training dummy). The same settings work on the command line:

```sh
./mayhem_sim --list --json                       # every setting with its default and the enemy pool
./mayhem_sim --champ Yunara --set level=13,enemy_damage_scale=1.5 \
             --team "Malphite:hp=6000:armor=300,Brand,Sivir,Nami,Trundle"
```
