// The one build engine (Nico 2026-11-23: "build ONE shared build engine ... so they can't drift"): augment ranking,
// reroll advice, the full item path, situational and augment swaps, and the re-plan when a taken augment changes the
// build. Used by the public desktop app (apps/desktop/ui/engine.js, bundled by scripts/build-engine.mjs), Nico's PC
// app (same bundle, served at /engine/build-engine.js) and the site. Pure: no DOM, no storage, no fetch. Inputs are
// the site's public data files (augment-picks.json, overlay.json, damage-types.json, team-fit.json) plus what the
// app reads from the game.
//
// Ported from the PC companion 1.22.0 (DeepARAM-PC 30735d3), then:
// - item limits (game data) and role substitutes (public builds + archive): a path never holds two items of one limit
//   group, and a swap replaces the item it clashes with or substitutes for;
// - augments already shown can't come back that game (League Wiki, ARAM: Mayhem): reroll odds and combo potential
//   leave them out; each card can be rerolled once, so cards already rerolled are never named again;
// - counters that passed the mechanism test (research/counter-items) are real swaps; other lit situational items stay
//   pointers;
// - Weapon of Destiny: the champion's best Weapon item (AramHex real games) goes first.
//
// Every rule carries where it comes from (RULES below). Nico 2026-11-23: no rule ships on an assumption without data
// or his approval. His call the same day ("apply defaults, then test", aramhex/assumptions-audit-2026-11-23.md):
// rules with no evidence are off and come back only when a test passes; design choices (reroll threshold, which slot a
// swap replaces, shop convenience tips) stay as they are until he picks.

import augmentItemsData from "../../data/augment-items.json";
import augmentShiftData from "../../data/augment-item-shift.json";
import typeSwitchData from "../../data/augment-type-switch.json";
import augmentConvertersData from "../../data/augment-converters.json";
import augmentLeanInData from "../../data/augment-lean-in.json";
import upgradeTimingData from "../../data/upgrade-timing.json";
import converterTimingData from "../../data/converter-timing.json";
import converterFlipsData from "../../data/converter-flips.json";
import simKitShortData from "../../data/sim-kit-short.json";
import augmentOpensData from "../../data/augment-opens.json";
import converterBeatsData from "../../data/converter-beats.json";
import styleAugShiftData from "../../data/style-aug-shift.json";
import headlinerAnvilsData from "../../data/headliner-anvils.json";
import augmentRoundData from "../../data/augment-round-lift.json";
import holderStyleData from "../../data/holder-style.json";
import holderItemsData from "../../data/holder-items.json";
import holderOptionsData from "../../data/holder-options.json";
import holderOpensData from "../../data/holder-opens.json";
import augmentRoundsData from "../../data/augment-rounds.json";
import gritStacksData from "../../data/grit-stacks.json";
import critOvercapData from "../../data/crit-overcap.json";
import critFourthData from "../../data/crit-fourth.json";
import kitListsData from "../../data/kit-lists.json";
import masterworkValueData from "../../data/masterwork-value.json";
import statSkillsData from "../../data/stat-skills.json";
import { FIRST_BUYS, LATE_BUYS, lateBuyOrder } from "./first-buys";
import { COMBO_CAP, COMBO_ODDS } from "./combo";
import breakpointData from "../../data/breakpoints.json";
import penBreakpointData from "../../data/pen-breakpoints.json";
import enemyFightData from "../../data/enemy-fight-stats.json";
import bootsTradeoffData from "../../data/boots-tradeoff.json";
import partRanksData from "../../data/part-ranks.json";
import elixirValuesData from "../../data/elixir-values.json";
import healProfileData from "../../data/heal-profile.json";
import healAugmentsData from "../../data/heal-augments.json";
import ccProfileData from "../../data/cc-profile.json";
import shieldProfileData from "../../data/shield-profile.json";
import dctcStrengthData from "../../data/dctc-strength.json";
import BUY_SLOT_DATA from "../../data/item-buy-slot.json";
const BUY_SLOT = (BUY_SLOT_DATA as { items: Record<string, number> }).items;
// the champion's own median slot where its own players bought the item 30+ times (only where it differs)
const BUY_SLOT_OWN = (BUY_SLOT_DATA as { champions?: Record<string, Record<string, number>> }).champions ?? {};
// the median slot among buyers on champions whose players mostly build that style (10+ buyers, only where it differs)
const BUY_SLOT_STYLE = (BUY_SLOT_DATA as { styles?: Record<string, Record<string, number>> }).styles ?? {};
import coreStrictnessData from "../../data/core-strictness.json";
import realLeadData from "../../data/item-real-lead.json";
import augmentItemPointsData from "../../data/augment-item-points.json";
import augmentItemChampData from "../../data/augment-item-champ.json";
import rolePairsData from "../../data/role-pairs.json";
import enemyAnswersData from "../../data/enemy-answers.json";

export { FIRST_BUYS, LATE_BUYS, firstBuyOrder, lateBuyOrder, cardBuyOrder } from "./first-buys";
export const ENGINE_VERSION = "1.4.180";
/** Tier-1 boots (Boots, Slightly Magical Boots): owning them doesn't fill the build's boots slot. */
const TIER1_BOOTS = new Set([1001, 2422]);
/** Mayhem's Stat Bonus anvil (750 gold, permanent stat, level 9+). */
const STAT_BONUS = 220000;
/** The Stat Bonus anvil as the game reports it (Mayhem 6032): bought, but no inventory slot. */
const STAT_BONUS_IDS = new Set([6032]);
/** Potions, wards and other consumables: never sold for a slot (they're used up). */
/** Tear items in their stacking form (Manaflow: the game's limit group, client item data): Archangel's Staff,
 *  Manamune, Winter's Approach, Whispering Circlet. Their finished forms (Seraph's, Muramana, Fimbulwinter, Diadem)
 *  leave the group, so a second, different one can follow. */
export const TEAR_ITEMS = new Set([3003, 3004, 3119, 2526]);
/** heldPartSticky: gold of held parts from which their item goes before boots that are Next. Archive (all players,
 *  1,451 games): holding 1,600+ gold of a legendary's parts with plain Boots, 94% finish the legendary first (3,447 vs
 *  209); boots first did no better (-5.4 +- 3.5 vs -1.2 +- 0.9 pts against the champion's average). Below 1,600 it's
 *  70/30 with no difference (+1.6 +- 2.3 vs +1.3 +- 1.5), so boots keep Next there. */
export const HELD_OVER_BOOTS = 1600;
/** heldOffPath, heldPartSticky: held parts push the plan aside only when they are worth more than this over what the
 * planned item uses itself (400: about one Tear). Below that nearly the same parts build both, so the plan loses little. */
export const HELD_LEAD = 400;
/** skippedRescore: the Legendary slot from which a skipped item is scored again against that slot's options. */
export const SKIPPED_RESCORE_SLOT = 4;
const CONSUMABLES = new Set([2003, 2031, 2033, 2055, 2138, 2139, 2140, 2150, 2151, 2152, 3340, 3363, 3364, 2010, 2001]);
/** ADAPt: converts bonus AD into AP, so AD items can fit an AP build. */
const ADAPT = 1205;
/** augmentSwapType: augments that convert one damage type into the other (ADAPt, escAPADe, both ids each). */
export const SWAP_TYPE_CONVERTERS = new Set([1205, 1206, 205, 206]);
// simConverterSlot: converter augments whose item is timed by the simulator's slot over the holders-build-it-earlier check
/** No Mana, No Problem: mana from items converts into ability power (Archangel's, Rod of Ages). */
const NO_MANA_NO_PROBLEM = 3059;
const SIM_SLOT_AUGMENTS = new Set([ADAPT, NO_MANA_NO_PROBLEM]);

// ---------------------------------------------------------------------------------------------------------------
// Rules and where they come from

export type RuleSource = "data" | "game data" | "kit rule" | "inherited" | "assumption";
export type Rule = { source: RuleSource; on: boolean; why: string };
export const RULES: Record<string, Rule> = {
  // Backed by data or the game's own rules: on.
  itemLimits: { source: "game data", on: true, why: "The game's own-only-one groups; never broken in 1,730 public full builds or 1,245 archived games. Immolate and Hydras only with the augment that lifts them (Icathia's Fall, Ultra Hydra: their own text; archive 84/88 and 77/86 holders own them all, 3 + 3 of 12,440 other players ever held two)." },
  enemyAnswers: { source: "data", on: true, why: "A rare item whose real-game buyers face one kind of enemy team is a real swap for its card item when this game's enemies are that team (Nico 2026-12-11: rare high-win-rate items that pay off vs one kind of enemy go in game, not on the card). Per champion: web/src/data/enemy-answers.json, from research/rare-items/circumstances.py (same-role owner-archive buyers vs each champion's own players: enemy magic damage share z 3+ and +3 pts -> Vs magic damage, enemy marksmen z 3+ -> Vs auto attacks, enemy tanks z 3+ -> Vs high health), real games clearly ahead of the card item overall (1 pt + 2 SE) and the simulator not against it vs that team (+0.5 calibrated pts or more vs five mages, marksmen or tanks; research/rare-items/cond_sim.py). 33 answers on 27 champions, e.g. Kai'Sa Banshee's Veil for Horizon Focus vs magic (simulator +2.2), Quinn Randuin's Omen for Rapid Firecannon vs marksmen (+5.8), Trundle Lord Dominik's for Spirit Visage vs tanks (+4.1). No per-champion picks (Nico: his notes are observations to test). dataVeto still stops a swap the champion's own real games clearly disfavour. The swap takes the card item's place." },
  rolePairs: { source: "data", on: true, why: "Two items one champion's players treat as either-or don't share a path (Nico 2026-12-10: 'items that are typically bought at certain slot or is mutually exclusive with another ... like stormrazor or yuntal on Zeri first, or Ahri starting blackfire or luden'; card 2026-12-10, 'Block unless clearly better'). Pairs: web/src/data/role-pairs.json (research/role-subs/flag.py: same stat kind, median buy slots within one, and built together by a champion's players under 35% as often as chance, pooled within champion over the archive's 12,490 players: 41 pairs, e.g. Mortal Reminder / Lord Dominik's 9 vs 124 expected, Moonstone / Luden's 16 vs 54) plus the role substitutes (item-substitutes.json, Blackfire / Luden's). A champion whose own players combine a pair (2+ holders, 80%+ of chance) is exempt, and so is an item a held augment quests for or upgrades (Wooglet's Witchcap's Rabadon's). With one item of a pair owned or earlier in the path, the later unbought one gives way to that slot's next option that fits (its slot row's alternatives, then the champion's later items), unless the champion's real games clearly favour it over that option (scoreBeats with dataVeto's margin: more than DATA_VETO_MARGIN points plus twice the combined standard error; the leads are over all the champion's games, not games that already hold the pair's other item, and with AramHex's sample sizes a 0.1-point gap already clears two standard errors, so the margin keeps small leads from undoing the pair rule). Replay of 56,730 archived moments on engine 1.4.99: 4.0% of paths held a pair; site cards Kayle (Guinsoo's + Shadowflame), Nunu and Rumble (Riftmaker + Stormsurge)." },
  allyAttackers: { source: "data", on: true, why: "An item that gives allies attack speed (item text: Ardent Censer, Bandlepipes) is scored for this team: its value follows how many teammates fight with attacks, by what their champion's players usually build and what they hold (attackerCount). Its usual score mixes all teams. Recorded games, buyers of these two against other legendaries bought by the same champion at the same point, controls for gold lead, minute and team: the first attacker matters most, each further one half as much, +31 +- 8 win-rate points from none to many (423 buys; other players only +31 +- 12; same term on other support items +1 +- 2 per attacker; predicting games it wasn't fitted on, 0.9 of the fitted size held). Pulled toward no effect for the small sample (to 21.5), so against the usual team: -10.5 with none, 0 with one, +5.6 with two, +8.3 with three. It goes behind the planned items that clearly lead it on this team; with one attacker that is its own score, where Staff of Flowing Water clearly leads on 10 enchanters (Karma, Lulu, Nami, Soraka, Sona, Janna, Milio, Yuumi, Renata, Ivern) and is about even on Senna and Seraphine (Nico's card 2026-12-24, 'Staff first with one attacker': Karma's and Lulu's most played cores had Ardent first). With no attacker it can also give its place to the champion's first later pick that leads it and makes no same-role pair (rolePairs); with two or more it goes ahead of the later picks it now clearly leads. Items an augment calls for or times (Weapon of Destiny) keep their place. Nico 2026-12-25 (card 'Ship, then count attackers'), after 'Remember not to make specific rules': the same test over every item that helps allies found nothing for the rest (0 +- 2 per ally who can use it). Not confirmed by the replay itself: where the plan changes, too few players bought either item (129) to tell." },
  substitutes: { source: "data", on: true, why: "Pairs rarely built together in 101's full builds, confirmed in the archive (data/item-substitutes.json)." },
  seenAugments: { source: "game data", on: true, why: "Wiki: an augment shown once is never offered again that game." },
  rerollOnce: { source: "game data", on: true, why: "Wiki: each card can be rerolled once." },
  hpCounters: { source: "data", on: true, why: "Lord Dominik's Regards and Liandry's Torment are real swaps against a high-health enemy team (\"Vs high health\": the team's health over the rest of the game, from champions, levels, held items and what those champions usually build, in the top 16% of teams: enemyStats); Blade of the Ruined King lights as an option only. Mechanism test on the archive (research/counter-items/hp_counter_test.py, 1,240 games, all ten players): the buyer's share of the team's takedowns in the 5 minutes after the purchase, minus matched buyers of something else, against teams over the cut vs under a typical team: Lord Dominik's +5.4 pts [+1.7, +9.1], Liandry's +2.7 [+0.5, +5.1], placebos (the 5 minutes before) +1.5 and +0.4, Infinity Edge as a control +0.4 [-1.9, +2.9]. Blade of the Ruined King +2.1 [-1.0, +5.1] is not clear, though players buy it when the enemy has more health (within each slot z +1.3 to +2.7, pooled +4.3). Nico 2026-12-04: Zeri 'BT usually, BotRK when enemy max health justifies it'. A champion with no %-health item filed as situational gets its own players' most bought proven one (Liandry's or Lord Dominik's, 1,000+ games), as armorVsMarksmen does: Nico's Lux game 2026-12-06 (4 tanky enemies, health 23-37% over a typical team all game) never offered Liandry's, which is in 185k Lux games; simulator against that team: Liandry's in Blackfire's slot +28% damage per fight (+7.5% against usual enemies)." },
  provenCounters: { source: "data", on: true, why: "Mechanism tests: MR items, Kaenic, Spirit Visage, Mercury's vs magic-heavy teams (the effect is clearly larger from 60-65% magic up, so 65% holds); armor vs 2+ enemies who fight with auto attacks, counted by what they will build (attackerCount: mostly attack-speed or crit legendaries at the end, from their champion's usual builds and what they hold; Nico 2026-12-11, no class generalizations; recorded games: armor wins +1.6 +- 1.5 points more per SD of this count, 6,192 buys)." },
  bootsTradeoff: { source: "assumption", on: true, why: "Mercury's Treads and Plated Steelcaps are proven counters (they cut the damage taken of their type), but that says nothing about the boots they replace. Where the simulator has the champion losing 1%+ damage per fight when they replace its own boots even against a whole team of the damage type they answer (five mages, five marksmen; research/counter-items/boots_tradeoff.py, level 11, its first two legendaries), they stay an option under the path, not a swap (Nico 2026-12-04: 'merc treads or steel caps ... on champs that poke or deal damage. Not sure if damage/omnivamp tradeoff is worth it'). 114 champions measured: every Sorcerer's Shoes champion but one loses (median -5.4% with Mercury's, -3.3% with Steelcaps: Xerath, Ziggs, Viktor...), while Gluttonous Greaves, Swiftness and Ionian champions mostly gain (fighters +4.9% with Mercury's). 1% is the gap at which the simulator orders a champion's items as real games do (upgrade_timing FLOOR). Nico approved simulator breakpoints for item choices 2026-11-29 ('If path reordering is properly analyzing breakpoints with personal damage against enemy stats in realistic scenarios, this is fine'). Estimated." },
  mercuryVsMagic: { source: "data", on: true, why: "Mercury's Treads is a Vs magic damage option for every champion whose build has boots (it passed the mechanism test, -5 +- 2 pts magic share, but no champion listed it, so the proven swap never fired; real replay 2026-11-28). Takes the boots' place; never when other boots are owned." },
  dataCounters: { source: "data", on: true, why: "Each proven counter's legendary is chosen by data, not a fixed item (Nico 2026-12-13: 'Try to remove all rules like this and replace with data', after Xayah got Kaenic Rookern vs magic though her own players do better with Mercurial Scimitar): against a lit proven threat, the legendary with that threat's stat (magic resist vs magic-heavy teams, armor vs auto attackers, %-health damage vs high health) that the champion's own real games score highest (itemScore), of the card build's damage type (neutral items for a build of neither type, or when no item of its type has data), bought in 2%+ of its games. It is that situation's swap; the stat's other legendaries stay pointers. The mechanism test passed for magic resist items in general (research/counter-items Step 3: -6 +- 2 pts magic share taken, placebo -2 +- 1) and for any armor item vs 2+ marksmen, so the stat is the proven part and the champion's data picks the item. Champions with no such item in their data keep the earlier picks (the fixed Kaenic/Spirit Visage/Mercury's list, armorVsMarksmen, hpCounters). Shields the same way (Nico 2026-12-13, 'Serpent not recommended la illusion'): with 2+ shielding enemies, a shield augment or La Ilusion, a champion whose card lists no anti-shield item gets its own players' Shield Reaver item (2%+ of games, the build's damage type) as the 'Vs shields' option; shieldReaver and headlinerItems then treat it as before." },
  armorVsMarksmen: { source: "data", on: true, why: "Vs 2+ marksmen, a champion with no armor item filed as situational gets its own players' first armor legendary from its build lists (armor passed the mechanism test vs 2+ marksmen, any armor item; real replay 2026-11-28: 610 lit moments had one in those lists, unoffered)." },
  augmentItems: { source: "data", on: true, why: "The 31 augment -> item follow patterns confirmed in the archive (data/augment-items.json; 4 added 2026-11-24 from tested outside synergy leads; Don't Blink -> Boots of Swiftness 2026-11-25, Nico asked); payoff words only for the two with a measured gain. Nico approved 2026-11-23." },
  pairOwnKind: { source: "data", on: true, why: "A pooled augment -> item pattern needs the champion's own kind (mages, mixed, physical-damage, by typeShare) to build the item at least as often as the least-built approved pair (12%, Overflow -> Actualizer), and its numbers are the kind's own: Steel Your Heart -> Overlord's Bloodmail is 21% pooled, carried by physical-damage holders (63 of 129), 4% on mages (9 of 214), so Amumu, Maokai and Sylas were shown it as a real swap (practice game self-play 2026-11-29; data/augment-items.json classes)." },
  pairFits: { source: "data", on: true, why: "An augment -> item pattern shows only on the kinds of champion it holds on (mages, physical-damage champions, mixed, by typeShare): measured over all champions, some don't carry over (Purist - Caster -> Nashor's Tooth on 0 of 26 physical-damage holders; Ethereal Weapon -> Nashor's Tooth and Lich Bane, Overflow -> Seraph's Embrace on physical-damage champions; Dual Wield -> Blade of the Ruined King on mages, 12 of 37 vs 14%, is left open: 11 of the 12 were Kai'Sa). Archive, one-sided 95% bound, 10+ holders per kind, and a verdict must still hold with the kind's top builder left out (Items review 2026-11-28; data/estimates/augment_item_classes.py). Champion deep review 2026-11-28, Nico asked for an in-depth study of every champion." },
  whyBest: { source: "data", on: true, why: "One line per item, only from tested reasons: augment trigger, most players build it, kit match (10 items with held-out R2 > 0.2), what it does (estimated). Otherwise none. Nico approved 2026-11-23." },
  luckyTilt: { source: "assumption", on: true, why: "Feeling lucky: among options whose 95% ranges overlap the leader's, rarer picks get up to +0.3 points; never past a clearly better one. Nico approved 2026-11-23." },
  nicheBuilds: { source: "data", on: true, why: "A niche build (few players build that style on the champion, but at least 2 of its items with 1,000+ games each win clearly more: above the champion's average by 1.96 standard errors, AramHex 16.22-16.23; tank left out) becomes the plan once you take an augment after which players build that style clearly more than the same champion's players without it (archive, all lobbies, z >= 4). Estimated: win rates are correlational. Nico asked 2026-11-24 (enchanter Orianna)." },
  nicheIntent: { source: "data", on: true, why: "A niche build's trigger augment switches the build alone only when it converts one damage type into the other (ADAPt, escAPADe) or most of its holders across champions switch type (typeSwitchAlone, over 50%); any other trigger needs a second signal: a second trigger of that style, or an item of that style's own list (its core or its later items) you own that the main build doesn't list (the main build is the most played style's lists and the path the app shows: an item the path told you to buy is no sign; Olaf's fighter path holds Infinity Edge through a card swap and buying it with Upgrade Collector switched him to crit, 2026-12-26) (Nico 2026-12-11, Lux with Wee Woo Wee Woo: the build waited for Ardent Censer while he already held Moonstone Renewer and the path mixed mage and enchanter items; archive: players whose first two legendaries hold one of a niche style's later items build more of that style after 59% of the time, a core item 62%, neither 10%, 7,624 players, research/style-gaps/commit_signal.py). Nico 2026-11-30 chose 'Converters or most holders flip' ('Killing time and magic missile on Akshan work effectively the same'; Fiora's gunblade: 'Why would augments besides escapade indicate gunblade'; Hecarim: 'roa and archangel make sense with escapade, but the other augments listed by themselves don't'). Simulator check (research/augment-builds/niche_sim.py, gap shift with vs without each trigger): escAPADe +24.5 on Fiora, +17.7 on Akshan, +9.6 on Hecarim; It's Killing Time +2.1 and Purist - Caster +2.9 on Fiora, Magic Missile +0.4 on Akshan." },
  measuredReplan: { source: "data", on: true, why: "Ethereal Weapon switches to the champion's own on-hit build (+25.9 pts on-hit build share). Only measured switches." },
  destinyFirst: { source: "data", on: true, why: "The champion's Weapon of Destiny item, made the first legendary; when the path lacks it, it takes the last unbought core place first (2026-11-25: 31 of 172 champions' best Weapon was missing from their path). The item is players' best from real games with the augment (Nico chose the hybrid 2026-12-03, after the simulator's own pick matched real results only about half the time); destinyEnemy may switch it per game." },
  destinySwitch: { source: "data", on: true, why: "Holding Weapon of Destiny, when the champion's holders' own best Weapon (AramHex Weapon of Destiny games: best DeepScore with 1,000+ games) is of the other damage type than the path, the plan takes the champion's own build of the Weapon's type (its best-DeepScore style tab with at least TYPE_MIN of its styled buys) before any other legendary is finished, so the Weapon isn't left out (destinyFirst keeps an off-type item out of a path). Nico 2026-12-13 card 'Switch build'. Archive: of 219 holders, the ones whose first legendary was an off-type Weapon built its type afterwards (Jax Endless Hunger then Trinity Force and Death's Dance; Kog'Maw Blade of the Ruined King then Guinsoo's; Miss Fortune Serpent's Fang then crit), and only 1 of 219 stayed on the other type; 2 of 404 Endless Hunger buyers did so in a mostly-AP build. AramHex Weapon lift (16.23): Jax Endless Hunger +4.0 pts (75k games), Kog'Maw Blade of the Ruined King +2.2 (92k), Kai'Sa +2.6 (20k), Miss Fortune Serpent's Fang +5.4 (10k)." },
  destinyBound: { source: "data", on: true, why: "Weapon of Destiny binds the first Legendary in slots 1-6, and the bound item can't be sold before you take the augment (Nico 2026-12-24: 'it will automatically choose that item or first slot which should adjust how it ranks; some items might be a lot worse'). With a Legendary finished when the card is offered, its score moves by that item's real lift as this champion's Weapon: its win rate over the champion's Weapon of Destiny average in AramHex's Weapon of Destiny games, shrunk by sample size (destinyLift, the lifts behind the Weapon DeepScores). An item the champion's table doesn't list moves nothing (no data). Recorded games: offered with a Legendary finished 2 of 15 times (Kayn's Hubris; Zeri's Yun Tal on K/DA's extra screen; lifts run from -2.9 to +10.1 points)." },
  destinyEnemy: { source: "data", on: true, why: "Weapon of Destiny's item is picked against this game's enemy team (Nico 2026-12-01: 'consider how rankings may shift depending on enemy team like resistances'): the options are the items players also make the champion's Weapon (players' best first, given the top simulated gain plus 0.5 points, so it holds against usual enemies), each scored on its simulated gain plus its change at the enemy shifts the simulator tested (enemy armor +40%/-25%, MR +40%/-25%, Health +30%, damage 0.25 more physical or magic, anti-heal on every enemy), scaled by how far this team is from usual (live armor, MR and Health over usual at their levels and item counts, their damage mix, any anti-heal item) and never past the tested shift. Only shifts that are clear for the champion's class count (2+ standard errors across its champions, 0.5+ points; generic, no champion rules). Estimated." },
  upgradeLabel: { source: "game data", on: true, why: "An 'Upgrade X' augment upgrades X: said on X's line, the order doesn't change." },
  archmageRoute: { source: "kit rule", on: true, why: "AP Ashe with Archmage: Hawkshot and R refresh each other from enough Ability Haste (AramHex's guide; refunds land on abilities on cooldown, Nico chose 2026-11-24). The build reaches that haste first with the fewest of AP Ashe's own items, then the rest by DeepScore; Hawkshot stays at the rank that needs the least haste. Nico asked for it 2026-11-24. Only when the route's items reach that haste (route.reach): Archmage alone needs about 200 haste, more than any AP Ashe build holds, so without loop augments Ashe keeps her own build (Nico 2026-12-03, decision card; the simulator also keeps crit with Archmage)." },
  critCapAhead: { source: "assumption", on: true, why: "With a crit augment taken (It's Critical, Critical Rhythm, Zealot, Jeweled Gauntlet...), critCap looks ahead: live crit plus 25% for each unbought crit item earlier in the path; a crit item that would land at 100%+ gives way to its slot's best non-crit option before it's bought. Simulator (research/breakpoints/aug_breakpoints.py, estimated): with a crit augment a later crit item loses to a non-crit damage item (Axiom Arc, Serylda's, Bloodthirster); archive holders of those augments build the winner more or the loser less in 176 flips vs 53 against (augment-item-shift.json). Nico approved 2026-11-28 (card: 'Ship it, marked estimated'). Stat Anvil crit shards (game.anvilCrit) look ahead the same way (Nico 2026-11-29: adjust the build for crit from augments and/or anvils)." },
  augmentTypeSwitch: { source: "data", on: true, why: "An augment after which players build the other damage type counts as evidence for ownedReplan, like an off-type item: archive, all lobbies, holders who build the other type vs the rate expected from their champions (z >= 4, 15+ holders): Eureka 37/39 vs 16 expected, Marksmage 29/43 vs 14, Witchful Thinking 26/32 vs 13, Wooglet's 17/17 vs 8, Phenomenal Evil, From Downtown, Skilled Sniper to AP; Scopier Weapons to AD (augment-type-switch.json). Correlational: holders may take the augment because they planned the build. Nico asked 2026-11-28 ('can be augment too'). Alone, an augment flips the build only when most holders switched (over 50%: Wooglet's, Eureka, Witchful Thinking, Marksmage, Phenomenal Evil); From Downtown (23/47), Scopier Weapons (10/27) and Skilled Sniper (26/102) count only next to an off-type item you bought (Nico 2026-11-30)." },
  meleeOnly: { source: "kit rule", on: true, why: "Draw Your Sword makes you melee for good (wiki: 'Become melee'), so an item whose headline effect only works on ranged attacks (shop summary 'Ranged attacks...': Runaan's Hurricane's bolts) loses it; not yet bought, it leaves the path like sealedUlt's items. Archive: Draw Your Sword holders build Runaan's 10 pts less (augment-item-shift.json, z under -4). Found by the augment deep review 2026-11-28 (Nico: find what an augment disables)." },
  sealedUlt: { source: "kit rule", on: true, why: "Back To Basics seals the ultimate for good (wiki: 'your ultimate ability is permanently sealed'), so an item whose passive or haste works through the ultimate (shop text names it: Axiom Arc, Malignance, Experimental Hexplate, Zeke's Convergence, Fiendhunter Bolts) loses that part; not yet bought, it leaves the path and the slot takes the champion's next listed item. For every champion: an R passive still works, but nothing casts the ultimate. Nico asked 2026-11-28 ('Axiom shouldn't be recommended after taking back to basics')." },
  jgCrit: { source: "data", on: true, why: "On a champion whose kit deals mostly magic damage (Simulator champion file), a default build with an AD crit item (Sylas: Infinity Edge + Essence Reaver, 12% of players) is a Jeweled Gauntlet build: without a crit augment taken, the plan takes the champion's best other style. Archive (all lobbies): players building 2+ AP items add an AD crit item 13% of the time with Jeweled Gauntlet vs 4.8% without; Jeweled Gauntlet holders build Infinity Edge +15.5 pts (z 14.9, augment-item-shift.json). Nico asked 2026-11-28 ('generic crit items recommended without jeweled gauntlet')." },
  critCapPath: { source: "data", on: true, why: "critCap's swap for the card core's unbought crit items, which it never reached (critCap only walks the later slots). At 100%+ live crit (not ahead: a core Infinity Edge still pays when it would only land past 100%), each gives way to the champion's best non-crit later option the same way (augment pull, then kit match, then the data's order), never one the path holds or one that clashes. Not on a path a style switch re-planned: its later options are the card style's (Shaco's switch to crit got Nashor's Tooth), so it keeps its crit item. Champions in the simulator's overcap table keep critOvercapWorth (Mayhem turns crit past 100% into adaptive force, so their crit items there still pay in the simulator). All-player replay 2026-12-24 (102 16.24 games, 5,387 completed-item buys): 23 moments where the app's next was a crit item at 100%+ crit, 21 of them overcap-table champions; Draven's core Essence Reaver after Collector, Rapid Firecannon and Infinity Edge with Jeweled Bracelet now gives way to Bloodthirster (he bought Axiom Arc); 1 of 5,387 moments changes (Nico 2026-12-22: \"Overcapped crit\"). Like critOvercapData, the replacement keeps the crit item's damage type." },
  critFourthData: { source: "data", on: true, why: "Data first over critOvercapWorth (coordinator for Nico's standing data-first rule, 2026-12-24, after his Ashe at 100% crit kept Infinity Edge): at 100%+ live crit the champion's own full builds decide whether crit past the cap still pays. Where its 4+ crit full builds are not ahead of its 3-crit ones by more than twice the error and in 3 of the last 4 patches (the full-build feed has pick rates only, so its games, and the error, are estimates; the repeat needs no count), or a side has under 300 estimated games, a crit item the simulator's overcap table keeps past 100% gives way to the best-scored later non-crit option of its damage type (critOvercapData without the clear-lead bar), as many as land past 100%; where the data backs a 4th crit item, the crit items stay (no swap from the simulator's overcap table, critCap, critCapPath or critOvercapData). Full builds 16.24 (research/crit-overcap/crit_fourth.py, web/src/data/crit-fourth.json): backed for Zeri (+3.0), Tryndamere (+2.2), Kindred (+1.6) and Shaco (+0.9); 4-crit behind for 20 champions (Corki -8.0, Draven -6.7, Caitlyn -5.8, Nilah -5.1, Master Yi -4.6, Lucian -3.4); too few games for Ashe, Jinx, Vayne, Twitch and others. Correlated, not causal." },
  critOvercapData: { source: "data", on: true, why: "Data first over critOvercapWorth (Nico 2026-12-10/12-13: the simulator never overrides clear real data): past 100% live crit, a crit item the simulator's overcap table keeps (its one tested swap gained nothing) still gives way to the champion's later non-crit option its own real games clearly favour (clearLead: 1 pt plus twice the combined error, item-real-lead.json), the best-scored one, as many as land past 100%; the last unbought crit item goes first. The table tests one swap per crit item (Zeri's Lord Dominik's only against Blade of the Ruined King). All-player replay 2026-12-24: 21 of 23 moments with a crit next at 100%+ crit were overcap-table champions (Lucian, Jhin, Corki, Aphelios, Master Yi, Smolder, Vayne), and players bought a non-crit item in 19 of the 26 moments this rule changes; in AramHex 16.24 full builds, their 3-crit builds beat their 4-crit builds (Lucian about 60% vs 56%, Corki 58% vs 51%), and their non-crit later items lead the crit one (Lucian: Voltaic +6.4, Edge of Night +6.5, Endless Hunger +6.5 vs Collector +0.7). A crit item's replacement keeps its damage type: an AP item from the champion's other style never takes an AD crit item's slot (Nico's Ashe 2026-12-24: Lich Bane replaced Infinity Edge, then stickToType put Infinity Edge back). Never an item the champion files as situational: its real lead comes from the games that called for it, and this game's counters come through provenCounters (Smolder's Maw of Malmortius took Lord Dominik's slot, then an augment swap pushed it out)." },
  critOvercapWorth: { source: "assumption", on: true, why: "Past 100% crit, every unbought crit item in the path (core included) competes for the swap: as many as would land past 100% give way, picking those whose non-crit swap gains most in the simulator; one whose swap loses stays (Nico approved 2026-11-28: \"allow overcapping if it's worth it\", \"compare all crit items before making decision\"). Simulator mean DPS of each crit build's path with It's Critical, each crit item vs each non-crit later option (research/crit-overcap/overcap_table.py); a swap must gain 2%+ and keep burst (short-fight DPS) and time alive within 1% (Nico 2026-11-29: items count for more than damage per second; range and move speed aren't valued, the simulator has no kiting): 93 of 121 crit items keep; Infinity Edge and Lord Dominik's keep, Navori stays on Xayah and Sivir, Runaan's gives way on Yunara and Zeri. Must-haves compete too (50%+ of players hold them, mostly without a crit augment). Estimated: kit math." },
  critCap: { source: "kit rule", on: true, why: "At 100% crit or more (live crit chance), a crit item not yet bought in a later slot gives way to that slot's best non-crit option (the data's order; an item a taken augment pulls in, then a kit match, go first), whose stats and passive keep full value (Mayhem turns crit over 100% into 0.75 adaptive force per 1%, wiki). Not champions whose own passive also turns extra crit into AD (Yasuo, Yone: the wiki's conversion text, data/wiki/kit_lists.py). Archive too small to test overcap (-1.7 +- 3.7 pts). Nico approved 2026-11-24 as a tiebreak, 2026-11-27 as a firm swap." },
  skillSplits: { source: "data", on: true, why: "Katarina and Kayn put 3 points in Q before maxing E (Katarina) or W (Kayn). One bar for every split (Nico 2026-11-29, rules audit): a split ships only where it beats the champion's best standard order beyond luck (z >= 2) at both level 10 and level 15 in the regular ARAM cross-check (800+ games each); only these two pass. Azir, Soraka, Dr. Mundo, Ashe, Rumble, Kha'Zix, Sona, Vayne and Smolder were dropped (within luck or about even). Shown as estimated." },
  pentakillBuild: { source: "assumption", on: true, why: "Pentakill's Empowers (HEAVY Q, POWER W, THRASH E: +20 haste and +10%) follow the ability your CURRENT build maxes first when the build switched style (e.g. AP Ashe): the champion's real-game Empower ranking (AramHex) is for its usual build. Not when the switched build maxes the same ability. 2026-11-25 check: the usual max-first ability is the champion's best Empower for 123 of 173 champions; for 38 the data clearly prefers another (z >= 3, e.g. Kai'Sa W, Malphite W, Trundle Q), and those keep the data pick on their usual build. Kit logic, estimated. Nico approved 2026-11-25 (he asked for it)." },
  splitAugments: { source: "assumption", on: false, why: "OFF (Nico chose 2026-11-28 \"Turn it off\"): for the weaker-evidence splits, an augment that favors one of the two abilities (Bread and Butter/Jam/Cheese, Pentakill HEAVY/POWER/THRASH) tipped it: that ability maxed first, or no split. Archive (other players, 1,268 games): Bread holders who switched their first max to the Bread ability won 36% (69) vs 51% for those who kept their champion's usual order (350), z -2.4; correlation, and too few on the 9 weak-split champions to test them alone. Off, the split and order stay whatever augment you take." },
  augmentSkills: { source: "assumption", on: true, why: "A few champions max another ability first once they take an augment (Gwen: E>Q>W with Ethereal Weapon). Nico approved 2026-11-24 (he asked for it); no source splits skill orders by augment, so it's estimated." },
  styleSkills: { source: "data", on: true, why: "When the build switches to another style (an augment, your items or a niche build), the skill max order switches to that build's own, from the same players' games the site's build toggle shows (15 champions differ, e.g. Miss Fortune AP E>W>Q vs crit Q>W>E). An augment's own order and the Archmage route still come first." },
  augmentStart: { source: "data", on: true, why: "The starting items follow the first augment when its first-screen pickers mostly start something else and it at least doubles that start for the champion (Upgrade Stormsurge: Hextech Alternator; Wooglet's Witchcap: Needlessly Large Rod). From the archive's other players against the same champions' players, estimated. Nico asked for it 2026-11-24." },
  richStart: { source: "data", on: true, why: "With more than the 1,400 starting gold before your first buy (the Debonair headliner pays gold for each augment pick; seen in 16 of 251 archive games since 16.21), the best start above 1,400 that you can afford, by DeepScore. Starts above 1,400 are never the default. Nico asked for it 2026-11-24." },
  goldFill: { source: "assumption", on: true, why: "Gold left after the start (Debonair, Upgrade augments) goes on the parts of the first item, biggest part that fits first; with an augment start, on the item that augment leads to (Upgrade X: X; Wooglet's Witchcap: Rabadon's Deathcap). Real Debonair players mostly keep the gold (137 of 160 in the archive), so no data says which is best. Nico approved it 2026-11-24." },
  extraAugments: { source: "data", on: true, why: "Headliners that add augment picks count them as picks left for combo potential: K/DA +0.93 (it gives a 5th augment, never a 6th (Nico); in 21 archive games that look like K/DA, 196 of 210 players had a 5th. Pentakill's empowerments are recorded as augments (3176 at the start; HEAVY, POWER or THRASH at 18), so they don't count), Superfans +0.29 (its 5th augment comes at level 21, which 29% of players reached in the 33 games above level 18). Used once the app knows the headliner; Nico asked 2026-11-24." },
  screenTiers: { source: "game data", on: true, why: "Wiki (ARAM: Mayhem): every player gets the same tier on a screen, and the first two screens are never both Silver. Archive since 16.21: after a Silver first screen the second was Gold 15 times, Prismatic 15, Silver 0. So when the first screen is Silver, a Silver partner has one screen fewer to come." },
  headlinerScreens: { source: "game data", on: true, why: "Used once the app knows the headliner (wiki + Nico 2026-11-24). Maestro: 4 cards a screen, each rerollable once, so 8 chances to see a partner instead of 6. Command Line: screens are only Silver or Gold, so a Prismatic partner only comes from a reroll; the first reroll on a screen draws one tier higher (Silver to Gold, Gold to Prismatic). Debonair: the gold on a card only breaks a tie." },
  extraRound: { source: "data", on: true, why: "K/DA's extra augment is not a round: its screen opens at the next death once the 4 Photocards are in, so it falls between the regular rounds. Owner archive (24 K/DA games since 16.21, 225 players with a 5th augment; end-of-game augments are in pick order, and a regular round's tier is shared by the lobby): picked before round 2 for 10%, between rounds 2 and 3 for 18%, between 3 and 4 for 29%, after round 4 for 43%. So once the app passes extraTaken (extra picks among those taken) or extraScreen (the screen on offer is the extra one), the picks left count the regular rounds from the regular picks only, and the expected extra pick is used up. Without them nothing changes (research/headliners/kda_insert.py, 2026-11-28)." },
  ownStyleBuild: { source: "game data", on: true, why: "A build switch (an augment like Wooglet's Witchcap or Scopier Weapons, or an owned item of another type) re-plans from the champion's OWN games only: its own build of that style if players make one, else its own legendaries of that type or style with 1,000+ games, most bought first; with fewer than three, no switch. Before this it filled the build from one pooled over every champion's builds of the style (self-play review 2026-11-29: Xin Zhao with Wooglet's went Zhonya's, Rabadon's, Shadowflame, Liandry's, Malignance; Teemo with Scopier Weapons got Death's Dance; Volibear with Navori went Infinity Edge, Collector, Lord Dominik's). Nico 2026-11-29: 'make sure no champs are pulling from others since every case is unique'; Xin Zhao 'should still go shiv dusk & dawn build', Twitch 'should at least go nashors'." },
  hackedWeakest: { source: "kit rule", on: true, why: "Command Line upgrades only the first reroll on a screen, so on a hacked screen only the weakest card says Reroll (the upgraded draw then has to beat only the two better cards) and the best says Take; the third card has no call until the upgraded reroll is used, then the screen's normal advice follows. Before this every card said Reroll (self-play review, 669 screens in 10,000 games). Nico 2026-11-29: 'Ok for Command line to reroll as long as it chooses just the weakest option to reroll. Command line only upgrades first reroll, not all'." },
  hackedTierUp: { source: "data", on: true, why: "Command Line's hacked reroll draws one tier higher, and a card's score is its win rate above the champion's average, which every tier shares (the whole lobby gets the same tier), so the next tier's scores alone can't say how much better that tier is. Transmute does: Transmute: Prismatic (a Gold card that becomes a random Prismatic) scores +1.1 pts above a random Prismatic draw on the same champion (median of 173 champions, IQR 0.8 to 1.3), and Transmute: Gold (a Silver card that becomes a random Gold) +0.5 above a random Gold draw (IQR 0.2 to 0.8). So a hacked draw is worth that much more against the screen's own cards: a random Prismatic is about 1.2 pts better than a random Gold, a random Gold about the same as a random Silver. Correlated (who takes Transmute), estimated; research/headliners/command_line_value.py, 2026-11-28. Nico: 'pretty much always worth it to reroll on weakest augment'." },
  debonairNearTie: { source: "data", on: true, why: "Debonair pays gold on some cards: the gold breaks a tie between close cards (Nico 2026-11-28: 'Should gold just be used as tiebreaker between close augments?'). Close = a near tie with the best card (nearTies: within one combined standard error of the two real-game scores), not only the same score to 0.1. Needs the champion (rerollAdvice opts.champ) and the card gold from the app." },
  stickerSynergy: { source: "game data", on: true, why: "A sticker's stats are worth more with an augment that converts or multiplies them (augment text, simulator/data/augments.json, verified rows only): Purist - Caster turns Yone's 40% attack speed into 26 haste; ADAPt turns Ezreal's AD into AP (x1.67, then +15% AP) and escAPADe his AP into AD (x0.6, then +15% AD), so both halves count; Blunt Force, Big Shot, Goliath and Hand of Baron raise bonus AD/AP; Goliath raises Sett's health 35% and Gift of the Drowned turns 5% of it into lethality (30 gold each: Serrated Dirk minus its AD); K'Sante's level adds one level step to by-level augments held (Witchful Thinking, Ominous Pact, Gift of the Drowned; values extrapolate past 18, archive 2026-11-28). Counts augments taken and the card the sticker is on. Prices stay estimates (Nico asked 2026-11-28, thread 'Test every headliner's effect on picks')." },
  heartsteelStickers: { source: "assumption", on: true, why: "HEARTSTEEL stickers add their estimated value to the augment they're on: stats the champion uses, priced at basic-item gold, 0.45 win-rate points per 1,000 gold (Deft/Recursion on builders vs non-builders). Nico approved estimates 2026-11-24." },
  transmuteDraw: { source: "assumption", on: true, why: "Transmute: Gold/Prismatic/Chaos and Pandora's Box draw at random, so their score moves with what is left to draw: the card's own DeepScore on the champion, plus how far the champion's augments still drawable at that tier (minus the ones taken or already shown) sit above or below the full list, times how much a pool's strength moves the card across champions (AramHex 16.21-16.23, 173 champions: Gold 0.34, Prismatic 0.61, Chaos 0.54 on every tier; Pandora's per draw as Prismatic). Pandora's also swaps every augment you hold for a random Prismatic: that draw minus each held augment's score, and held synergy bonuses are lost. The draw is from the champion's own augments: the game files keep per-champion augment pools with a fallback pool per tier, and in Nico's archive 66% of augments held after Pandora's Box sit in that champion's pool (normal picks 72%, a draw from all 314 augments ~21%); a pool's strength also predicts the card (r 0.69). Still estimated: whether the draw skips augments already shown, and that held augments' values add up. Nico approved 2026-11-24 (he asked for it)." },
  tierOdds: { source: "data", on: true, why: "Combo potential uses the chance each later screen comes at the partner's tier (archive since 16.21, all players, 225 games: e.g. after a Prismatic screen the next is Prismatic only 18% of the time, Gold 43%) and the chance the partner is among the 6 cards a screen can show from the champion's augments left at that tier, instead of a flat 4% per pick. Split-half backtest: predicts the next screen's tier better than tier-blind odds (log loss 1.05-1.07 vs 1.10). Nico approved 2026-11-24." },
  nearTies: { source: "data", on: true, why: "Cards on offer within one combined standard error of the best (NEAR_TIE_Z) are shown as 'either is fine'. Held-out check 2026-12-13 (AramHex 16.20-16.24, same champion, same rarity, 200+ games each, about 1.8M pairs; research/deep-review/near-tie): when the gap is under 1 standard error the higher card still wins more next patch only 52-66% of the time (next-patch gap +0.1 to +0.5 pts), close to a coin flip; between 1 and 1.96 (the old 95% band) it does 70-80% of the time (+0.6 to +1.0 pts), so those aren't ties (Nico 2026-12-13: the mark should show less often, only when the scores are closer). Earlier: engine scorecard on 9,399 archive picks since 16.21 (other players, game state at pick time controlled): a gap outside the band predicts wins (+0.043 log-odds per point, z 5.0); inside it, which side you're on doesn't (above -2.7 vs below -1.3 pts, se 1.7). Nico approved trying it 2026-11-24." },
  augmentConflicts: { source: "game data", on: true, why: "An augment that can't work with one you took goes last, with the reason (wiki augment text): Back to Basics seals your ultimate, so augments that need your ultimate cast are dead with it (Terror and Pentakill's DOOM added 2026-11-28, Nico: yes); ADAPt and EscAPADe convert opposite ways; you have two summoner spell slots, so Mark augments, Flash augments and augments that replace a spell can't all fit. Nico asked 2026-11-24; the longer list of possible anti-synergies is in research/augment-conflicts for his review." },
  slotFirst: { source: "game data", on: true, why: "Weapon of Destiny (when you take it), King Me (when you first enter the enemy gate) and Ornn's Masterwork (his own item at level 13; an ally's when he forges for them at levels 14-17) each upgrade the first eligible Legendary in slots 1-6 (wiki). The cue says which item to move to slot 1: for Weapon of Destiny the champion's best Weapon item (AramHex); for King Me and Ornn, estimated, the owned item the simulator gains most from +1,000 gold of its own stats (masterworkValue), else the earliest item of your build path you own. Weapon of Destiny is only offered on the first two regular screens and K/DA's extra screen between the 2nd and 3rd (archive: 136 of 136 picks outside random draws on the first two; Nico 2026-12-24 and his K/DA Zeri game: K/DA's extra screen too), so its cue only shows while it is on offer. Nico chose 2026-11-24." },
  statSkills: { source: "assumption", on: true, why: "Aphelios's level-ups buy stats, not ability ranks (4 AD, 9% attack speed or 4.5 lethality a point; ranks 6/6/6/3). The simulator's best order is Lethality > AS > AD: at level 13 it deals 7% more than AD first, at 18 4%, and it stays first with Blunt Force, Draw Your Sword, Dual Wield, Deft and It's Critical, and with his weapon abilities' AD ratios doubled. Real games can't check it (no archived player levels AD last), so it is projected. The tip names the stat. Nico approved 2026-12-05: he chose 'Lethality > AS > AD' on the decision card. Data: web/src/data/stat-skills.json." },
  masterworkOrder: { source: "assumption", on: true, why: "Playing Ornn, from level 13 until 18 the app lists your teammates in the order to forge their Masterwork for (he upgrades each teammate's first eligible Legendary by slot once, at his levels 14-17, within 600 units; wiki): the teammate whose slot-1 item gains most in the simulator from +1,000 gold of its own stats first (masterworkValue's table, role-weighted, each teammate's own build), then teammates without a simulator row. Each gain is relative to that teammate's own output, so a support and a carry compare by how much better each gets, not by team damage. No real-game data on upgrades exists: projected. Nico approved 2026-12-05 (his own ask: 'which teammates to upgrade masterwork items in order (first slot)')." },
  slotAlways: { source: "assumption", on: true, why: "With 2+ Legendaries and no upgrade on its way, the cue still names the owned item to keep in slot 1, so it is already there when Weapon of Destiny (while it can still be offered: no Weapon taken and under two augments, three with K/DA, whose extra screen can offer it), King Me or an ally Ornn's Masterwork comes. Hidden when that item is already first. Follows the items you actually own. Nico approved 2026-12-05 (his own ask): 'always choose a first slot item (not build order but inventory position) in case of wod 2nd round and/or king me'; 'if only 1 item is built it shouldn't recommend anything'. Estimated." },
  masterworkValue: { source: "assumption", on: true, why: "Nico approved 2026-12-05: he chose 'Simulator's biggest gain' on the decision card (off: King Me and Ornn use the earliest owned item of your build path). Ornn's Masterwork and King Me add 1,000 gold of an item's own upgradeable stats, split evenly (Ornn's bin 16.23: AD 35 gold, AP 20, health 2.66, armor 20, MR 18, ability haste 31.25, 1% attack speed 30; King Me's text says the same). For each champion's most common build the simulator adds that upgrade to each Legendary at level 13 (four items) and level 18 (six items), two seeds, scored by the role's fitted weights (damage, healing, crowd control and time alive). The slot-1 cue picks the owned item with the biggest gain only when it beats the path's earliest owned item past the simulator noise bar (simNoise); otherwise the path's item. No real-game data on upgrades exists, so this is projected (estimated). research/slot-first/masterwork_value.py." },
  hasteMath: { source: "game data", on: true, why: "Cooldowns shorten by haste / (100 + haste): a note, not advice." },
  ownedOffPath: { source: "game data", on: true, why: "A finished item you bought that isn't in the path takes the first open later slot (else the place of an unbought item it can't be owned with, else the last unbought one), so the path shows what you own and never more than six items (2026-11-27 replay: 12% of moments listed too many). An item you hold 1,600+ gold of parts for (HELD_OVER_BOOTS) keeps its slot while another is open: 94% of archived players holding that much finish it first." },
  stickToType: { source: "data", on: true, why: "Once two or more finished items you own are of one damage type and none of the other, the path's unbought items of the other type give way to the champion's own items of that type (its players' buys, at least TYPE_MIN of them; never a pooled build). Nico 2026-11-30 (flag review 24-31): \"should stick to one path\", with exceptions for ADAPt and escAPADe (they convert one type into the other) and for random items (Pandora's Box, Transmutes). Replay 2026-11-30, every 4th minute of 1,268 archived games: 319 moments in 189 games mixed types this way (AP Miss Fortune told to finish Infinity Edge, AP Graves The Collector, AP Kog'Maw Blade of the Ruined King). Past 100% live crit (no crit converter), its fill never brings back a crit item the crit rules would swap out (any crit item off the overcap table, or one the table swaps): Nico's Ashe 2026-12-24 got Infinity Edge back this way." },
  holderStyle: { source: "data", on: true, why: "A held augment switches the path to another of the champion's builds when the champion's players holding it move toward that build's items (Nico 2026-12-24: 'App isn't recommending ap Kai'Sa when ethereal is taken and not adjusting build when going ap'; 2026-12-21: 'see what data supports in each case'). From each champion x augment item list (web/src/data/holder-style.json, data/cn/augment_items.py holder_styles(): this patch's real games, items at 0.3%+ of holders), a build's win change is the average win rate of its core items among holders minus among all the champion's players, centred on the holders' average. The switch needs that change to beat the current build's by 1+ point, the target build to not lose 1+ point overall once the champion's own build win rates are added, and the target's items to be built more by holders than the current build's. Kai'Sa with Ethereal Weapon (1.87M games): AP core +1.4, on-hit -1.4, holders build Deathcap/Shadowflame 68-76% vs Kraken 5%. 88 champion x augment pairs switch (archetype cores read with Mayhem ids folded in, so Rengar's Hubris counts; Kog'Maw on-hit with Double Tap, Varus lethality, Shaco crit with EscAPADe, Maokai tank). Archive replay (43,806 states, research/augment-interactions/kaisa-ethereal-2026-12-24): 1.2% of states change; players bought the new type 227 times to 79 there (new item 82 to 63); type agreement 83.90% to 84.21%. Correlated." },
  styleWorth: { source: "data", on: true, why: "Whether what you bought switches the build (ownedReplan) is one score: each finished item or augment by which the other type is ahead of the path's counts STYLE_ITEM_POINTS, and the augments you hold count by what they do for each build among the champion's own players (holder-style.json: win points toward the new build, or against it). The build switches at HOLDER_MARGIN (1 point), so with no such data one item ahead switches it as before, and two items of the new type with none of the path's always do (stickToType). Counting items alone, Ezreal with The Boom and the Bass, BEES!!! and Still Here went all AP after one Lich Bane, though those holders win 2 to 5 points more with AD items (Nico 2026-12-24: 'I wasn't sure if ad or ap was better and wasn't confident app was handling it yet'; 'Remember not to make specific rules ... find deeper reason why rather than just patching it'). Recorded games, 4,955 typed legendary buys on the 14 champions with two builds of different types: each point the held augments favor a build is worth +1.6 +- 0.5 win points to the players who buy its type; shuffling the augments between players of the champion gives nothing (0 of 100). One item is worth about 2 points (one item ahead, switching breaks even where the augments favor the old build by 1.9). The states this holds that the count switched are few (70 typed buys, staying +11 +- 15: right direction, not proof). The builds' plain win rates add nothing (+0.6 +- 1.1), so they are left out. Correlational." },
  holderOptions: { source: "data", on: true, why: "An item few holders of an augment you took build (under 30%), but those who do win clearly more with, is an option in the Next list with the augment named; the planned path doesn't change. Per champion x augment (web/src/data/holder-options.json, data/estimates/holder_options.py): holders buy it at 2x+ its usual rate, 1,000+ holder games, and it leads the holders' five most built items by 2+ points and 3 standard errors on one patch (16.23), and is still ahead on the next (16.24): 4,692 of 5,072 combos on 172 champions were (mean lead +4.2 -> +3.8; 344 more left out where the item leads for every player of the champion but not in its own lists), while rare combos without that bar trail (about -2), so rarity alone doesn't flatter an item. Recorded games can't confirm that following it wins more (257 buys, +3.0 +- 6.0 pts after slot, minute and gold; slope +0.32 +- 0.62 win pts per predicted pt), so it's an option, not the plan. Only an item that isn't owned or already listed, isn't boots, can be owned beside your items and fits the build's clear damage type; never an item a held augment switches off (sealedUlt, meleeOnly) or a crit item the crit rules swap out past 100% crit (critBlocked); best lead first, one per augment, at most HOLDER_OPTIONS_MAX. Examples: Ashe Rod of Ages with Archmage (+14.2), Akali Rite of Ruin with Jeweled Gauntlet (+4.4), Xayah Death's Dance with Draw Your Sword (+2.5). Nico 2026-12-24: find synergies and re-rank as the game changes (research/top-champ-findings/2026-12-24)." },
  holderItems: { source: "data", on: true, why: "An item a held augment's holders adopt joins the path (Nico 2026-12-24: 'App didn't recommend jak'sho after taking protein shake'; 'Can app try to run comprehensive check on cases like this on all champs?'). Per champion x augment (web/src/data/holder-items.json, data/cn/augment_items.py holder_items(): this patch's real games): an item 30%+ of holders build, 15+ points more often than the champion's players overall, whose win rate among holders is no more than 0.5 points under their average finished item. It replaces a planned item it can't be owned with, else the last still-to-buy planned item holders don't keep (kept: built by them less than 15 points under it, or by 5%+ of them winning more), and takes the legendary slot its buyers usually buy it in (item-buy-slot.json, as swapsInPath), after the core when the augment's holders clearly buy it later (augment-item-shift early z <= -2), never before an owned item: how many holders own it by the end says nothing about when they buy it. Never an owned item, boots or another augment's item. Senna with Protein Shake (154k games): Jak'Sho 51% vs 3% (57.7% win). Audit of every champion x augment list (8,855): 948 missed such an item or kept one holders drop before, 505 after (fixed: Goliath and Tank Engine Heartsteel, Upgrade Zhonya's, most Armored Impact Jak'Sho). Items another rule places are left to it: Weapon of Destiny's, a converter's own items, a quest's. Archive replay of all three rules (holderStyle, holderItems, ownedTypeEvidence) against the app before them: 2,382 of 43,805 moments (5.4%) change Next; players who bought the new pick won more within champion: item +9.7 +- 4.0 (391 vs 239 buyers), damage type +9.9 +- 3.2 (756 vs 378); type agreement 84.05 -> 84.68. Correlated." },
  holderKeptSlot: { source: "data", on: true, why: "When every still-to-buy item in the path is one an augment's holders keep (holderItems' stays list), because an item you bought that holders don't keep took the place the holders' item would have taken, the holders' item is no longer dropped (with no such buy the path keeps the items holders keep, as holderItems does): the still-to-buy item the champion's own players finish least gives way to it if the holders build it more often (holder share) than the champion's players finish that item (its games over the champion's). Nico's Lulu with Enchanting Butterflies (2026-12-25) bought Sword of Blossoming Dawn at 8 minutes; the path lost Dawncore (54% of holders, 36.5% without) and kept Staff of Flowing Water (25% of Lulu's players); he bought Dawncore 4th anyway." },
  ownedTypeEvidence: { source: "data", on: true, why: "An item of the other damage type you own counts as evidence for ownedReplan even when the champion's lists hold it outside the core (its later picks: Rabadon's Deathcap on Kai'Sa's on-hit path), and no longer counts for the path; an owned path item that fits both types (Guinsoo's Rageblade, Nashor's Tooth) counts half. Before, owning Nashor's Tooth and Rabadon's Deathcap kept AP Kai'Sa on Kraken Slayer and Berserker's Greaves (Nico 2026-12-24: the app is \"not adjusting build when going ap\"). Archive replay (43,806 states after legendaries 1-4, research/augment-interactions/kaisa-ethereal-2026-12-24): changes 0.4% of states (Kai'Sa 32, Senna 24, Kog'Maw 22, Kayle 17); players bought the new type 79 times to 33 there and won 58% vs 46% (correlational, about 1 standard error); type agreement 83.75% to 83.90%. Counting a both-types item as 0 instead changes 204 states with buyers 91 to 50: weaker." },
  pulledEvidence: { source: "data", on: true, why: "An item of the other damage type you bought off the path counts as evidence for ownedReplan even when a taken augment called for it (augPulled: Big Shot's Yun Tal on AP Shaco, an augment's build shift toward Kraken Slayer on AP Kai'Sa); the path never listed it, so it was your pivot, not the path's advice. Nico 2026-12-21: the app \"usually keeps pushing original build rather than adjusting\"; no augment- or champion-specific rule (\"see what data supports\"). Archive replay (43,817 states after legendaries 1-4, research/build-pivots-2026-12-21): where the old path's next legendary was a damage type the player owned none of, 88% bought their own type instead and those who followed the path won 16 +- 8 pts less (correlational); the three pivot rules together change 1.0% of states, players buy the new type 4 to 1 there, win -11 +- 12 (noise)." },
  paidEvidence: { source: "data", on: true, why: "An item of the other damage type you hold 1,600+ gold of parts for (HELD_OVER_BOOTS, and 400+ more than for anything of the build's own) counts for ownedReplan like a finished one. heldOffPath already makes it Next, but only finished items switched the build, so the rest of the plan stayed on the old type until the purchase: Nasus with Lost Chapter and Fated Ashes was told Blackfire Torch, then Trinity Force and Plated Steelcaps. The item keeps its place in the new plan unless one of that plan's own uses as many of the parts. Archive 2026-12-31: 419 of 117,435 moments change (371 players, 87% of whom finished an item of the new type, 1% one of the old). Where Next changes they bought the new one 36 times, the old one 5; the item after it was only in the new plan 142 times, only in the old one 7; boots 69 to 5. This shows it follows what players build, not that it wins more." },
  styleByType: { source: "data", on: true, why: "ownedReplan switches when the finished items and augments of the other damage type outnumber the items of the path's own type, whichever build lists them. Before, the new style also had to hold one of your off-path items (styleOneHit), so an item outside its list cancelled a switch that stood without it (Nico's Kai'Sa game 2026-12-30: Wooglet's Witchcap planned AP, Blackfire Torch, which her AP list doesn't hold, sent her back to Gluttonous Greaves and Terminus; Archangel's Staff and Liandry's Torment did the same). A style that does hold one still needs only more than the listed path items. Archive, 124,197 shop moments: 313 plans change (123 players), and the next one-type Legendary those players finished was the new type 99 times, the old one 3 (without Nico's own games 97 to 3)." },
  votesFitOwned: { source: "data", on: true, why: "An augment's style vote (measuredReplan, augmentReplan, nicheBuilds) is dropped once the finished items you own of the other damage type outnumber those of the style's type: Ethereal Weapon's on-hit build kept AP Kai'Sa on Kraken Slayer and Guinsoo's after Dusk and Dawn and Rabadon's. Nico 2026-12-21: the app \"usually keeps pushing original build rather than adjusting\"; no augment- or champion-specific rule (\"see what data supports\"). Archive replay (43,817 states after legendaries 1-4, research/build-pivots-2026-12-21): where the old path's next legendary was a damage type the player owned none of, 88% bought their own type instead and those who followed the path won 16 +- 8 pts less (correlational); the three pivot rules together change 1.0% of states, players buy the new type 4 to 1 there, win -11 +- 12 (noise)." },
  staleSkippedLast: { source: "data", on: true, why: "Among the path items you've passed over (ownedReplan), one now 2+ Legendary slots later than where players usually buy it (BUY_SLOT_OWN, else BUY_SLOT) goes behind the ones still close to their usual slot (passed boots stay last, as ownedReplan puts them): a 4th-5th item that's usually a first or second buy is what players skip for good. Nico 2026-12-24: predict real buys from match history and fix what doesn't match (research/build-prediction-2026-12-24, 1,418 games, 65,852 buys by the other nine players): at 14% of Legendary buys (half of 4th-5th items) the app named an item usually bought 2+ slots earlier and players took it 9.5% of the time; a situation model's pick beat it by +6.1 +- 2.8 win pts. Replayed over all buys this ordering (with stale items behind passed boots too) changed 2,367 moments, buyers of the new pick vs the old one 450 : 194; win effect at those moments +4.4 +- 6.8 (noise). Buying an early item late isn't bad in itself (-0.2 +- 0.9), so it moves back, it isn't removed." },
  skippedRescore: { source: "data", on: true, why: "The path's first Legendary, once you skipped it (ownedReplan moves it behind the rest) and it would now be bought 4th or later, is scored again against the options players buy in that slot (laterSlots: that slot's row, else the nearest earlier row) and gives way to the best of them by its DeepScore on this champion, when that is higher; never an item you own, one the path holds or one that clashes, never a crit item the crit rules swap out past 100% crit (critBlocked) or one of the other damage type once your finished items commit to one (stickToType's commitment), and never one a held augment calls for (augPulled). The slot counts every finished Legendary you own. Only the first item: skipped later items are often bought next (Nico's Lux Shadowflame, Morgana Rabadon's: ownedDropLeast, laterPicks). Nico 2026-12-24, Zeri: Weapon of Destiny bound Blade of the Ruined King and Yun Tal Wildarrows moved to last ('not sure if ... yun tal should've been removed completely accounting for attack speed gain from bork'); Yun Tal 62 on Zeri vs Bloodthirster 67 in her 5th-slot row. Archive, all players, 1,451 games (research/hidden-issues/skipped-first): of 7,565 players whose first Legendary wasn't their champion's usual one, 78% never bought the usual one, 12% bought it 2nd, 4.5% 4th or later. Among players with 5+ Legendaries: never -1.0 +- 0.9 vs the champion's average, bought 2nd-3rd -0.1 +- 1.9, 4th or later +0.6 +- 3.1, so keeping it late isn't backed by wins either." },
  ownedReplan: { source: "data", on: true, why: "Buying off the path re-plans what's left, like a build-changing augment (Nico approved 2026-11-24, replay QA: 'Next' stuck on Malignance for 19 minutes). Owning n finished items means the path's first n should be bought: one of those you skipped (for an item later in the path or off it) moves behind the rest, so Next moves on after the first buy that skips it (replay audit: Next stuck 8+ min with 3,500+ gold in 103 moments); boots too once bought past without starting them; two off-path items of the other damage type (one gets the sellMismatch tip: doubling down after one off-type buy lowers team damage share, archive) switch the rest of the build to the class-wide style build (AramHex, all champions) holding most of what you own. Generic evidence, no item or champion rules (Nico 2026-11-28): each off-path finished item of the other type and each augment after which players build that type (augmentTypeSwitch) counts; once they outnumber the path items you own, the build switches (archive: 64% of off-type first legendaries are followed by another of that type)." },
  upgradeTiming: { source: "assumption", on: true, why: "Upgrade Sheen makes the champion's Spellblade item Next where the simulator says the upgrade moves it earlier (40 champions, e.g. Syndra Lich Bane 5 -> 1, Caitlyn Essence Reaver 6 -> 3; +4% damage per second at every slot; five-enemy fights, research/breakpoints/upgrade_timing.py). Holders lean the same way (early z about 2) but below the rush bar. Estimated. Nico approved it 2026-11-28 (decision card)." },
  simKitShort: { source: "data", on: true, why: "converterTiming trusts the simulator's gain for a converter item only where the simulator's kit reaches the champion's real share of team damage; where it stays short at every attack rate (75 champions, research/deep-review/sim-vs-real/fit-rates.json, 'too low at every rate'), its abilities deal too little and basic attacks too much, so the item must be one the champion's own players list. Nico 2026-11-29: 'Runaan isn't good on ezreal and miss fortune based on the majority of damage in their kits'; the simulator had Ezreal's damage 30% basic attacks + 34% Runaan's bolts, 11% Mystic Shot. The same holds for augmentOpens (an item a held augment opens), unless another held augment converts that item: escAPADe had opened Lich Bane on Jhin and Nashor's Tooth on Graves and Kha'Zix (about 30 archived moments; Nico 2026-11-29: they 'don't attack often enough to make nashor viable (unless purist caster)')." },
  converterTiming: { source: "assumption", on: true, why: "Nico approved simulator breakpoints for path order 2026-11-29 ('If path reordering is properly analyzing breakpoints with personal damage against enemy stats in realistic scenarios, this is fine') and asked for this check ('make sure double tap rushing runaan actually makes use of on-hits making up for lost damage while accounting for crit chance frequency'). A converter augment's item (converterItems) joins only where the simulator says the augment re-prices it on this champion (mean gain over the planned item, with minus without the augment, 2+ pts across legendary slots 1-6) and is bought from the first slot it beats the planned item (five-enemy fights scored by the role's fitted weights, so staying alive counts through damage per fight: Nico 2026-11-29 'pure dps isn't only consideration'; research/breakpoints/converter_timing.py with UT_SCORE=role). Double Tap's extra on-hit applies to basic attacks that crit, and to Runaan's and Dual Wield's bolts when they crit with their attack (Nico 2026-11-29: 'Assume double tap works on runaan since online consensus is that it does'; 'Dual wield should follow'): Runaan's gains +0.6 pts on average (2+ on 9 of 50 champions; it had been rushed first on 15 marksmen), Kraken Slayer +0.1 (4 of 50), Blade of the Ruined King +8.0 (43 of 50: its % current Health on-hit doubles on crits). Ethereal Weapon (1 s per target, Mayhem wiki): Blade of the Ruined King +6.7 (93 of 132), Nashor's Tooth +1.7 (57 of 132), Lich Bane and Dusk and Dawn -0.2 (0 of 132: Spellblade isn't on-hit). Every converter augment has rows since the rules audit (2026-11-29, simNoise bar): Jeweled Gauntlet, ADAPt, EscAPADe, Purist - Caster, No Mana No Problem, Big Shot and Juiced too; adding those seven changed no path, because the holders-build-it-earlier check (augmentItemsEarly) decides first (research/rule-audit/converter_paths.ts). Champions without a simulator row keep the rule as before. Estimated." },
  opensType: { source: "data", on: true, why: "A projected opening (simulator only, no real holders yet) of an item whose damage type the champion's build has none of (an AD item for an AP or tank build, an AP item for an AD one) counts only with a converter (ADAPt, escAPADe): Nico's rules, IE on mages only with ADAPt and Jeweled Gauntlet (2026-11-24) and Ethereal Weapon taking AP champions to Lich Bane, not on-hit (2026-11-29). 35 of the 218 wide openings broke them (BotRK on AP Ekko, Kassadin, Mordekaiser and Rumble with Ethereal Weapon; Infinity Edge on AP Malphite with Jeweled Gauntlet; Lich Bane on AD Trundle with Upgrade Sheen; Stormsurge on AD Ashe with Upgrade Stormsurge), found 2026-12-04 checking openings against the champion's own build lists." },
  opensLaterSlot: { source: "data", on: true, why: "An item a held augment opens in place of a planned 4th-6th item (augmentOpens) takes that item's slot, and the planned item becomes the slot's option, as critCap and stickToType already swap a later slot. Before, the opened item went in right after the core while the planned item kept its slot, so the path's last item fell off: Enchanting Butterflies' Dawncore for Nami's 5th item (Imperial Mandate) pushed out her 6th, Staff of Flowing Water (2026-12-07)." },
  augmentRound: { source: "data", on: true, why: "An augment card scores what it is worth at the pick on offer, not its average over all four picks (Nico 2026-12-24: augment picks may be 'too conservative in responding to game changes'). augment-round-lift.json: each card's lift at augment pick 1-4 over its lift across all picks, all champions together (data/cn/augment_timing.py, rounds with 20,000+ games; Pentakill's marker and Empowers left out; a pick the card is rarely taken at, under 15% of its usual pick's games, has its nearest usual pick's points, because Pentakill's own cards shift the count and such rows describe the headliner: the three Breads read +7 to +8 at pick 2), added to the champion's own score on regular screens (screenRound; a headliner's extra screen adds nothing). Held out (one patch's rows pick three-card screens of one rarity, the next patch's win rates score them; research/augment-reactivity-2026-12-24/timing_policy.py in project files): 16.22 -> 16.23 and 16.23 -> 16.24 both +0.03 to +0.09 pts per screen at every pick, 10-18% of screens change, the changed pick right 64-83% of the time; that is about 60% of the way to always picking the card that really won most. Biggest: With Haste -3.7 at pick 1, +2.0 at pick 4; stacking cards the other way." },
  ownedItemAugments: { source: "data", on: true, why: "An augment card counts the finished items you already own: per augment and item, the points the item's buyers win above or below usual with that augment (augment-item-points.json, the same table augmentCloseCall reads, pooled over champions), only rows clear by two standard errors, each owned item once (Nico 2026-12-24, augment picks should follow the game). Held out on the champions' 1st/2nd-slot items (16.23 points, 16.24 win rates of those items' buyers with each card; research/augment-reactivity-2026-12-24/item_policy.py in project files): +0.03 pts per screen, 9% of screens change, changed pick +0.4 pts and right 57%: small but on the right side. Owned item haste doesn't lower haste augments beyond this (research/haste-augments-2026-12-24). The champion's own row replaces the pooled one where its games move it by 1 point or more after shrinking toward the pooled value by their noise (augment-item-champ.json; Nico 2026-12-24, augment picks should follow the champion's build, e.g. Archmage on an attack-speed Ashe: her Archmage holders who end on Runaan's or Kraken win about what those items' usual buyers win, so the card's +17 lift lives in the caster build). Held out on any item with 5%+ share (research/augment-reactivity-2026-12-24/item_policy_champ.py): +0.13 pts per screen vs +0.06 for the pooled rows alone, changed pick right 73% vs the pooled pick. Several owned items count as their mean (each row is measured on buyers who mostly own the others too). A build switch after you already own an item the augment's holders avoid isn't backed by real games (lobby archive: those who switched won 41% vs 49% for those who kept their build, pivot_archive.py), so the card is scored on the build you'll keep." },
  headlinerAnvils: { source: "data", on: true, why: "In a True Damage game (the headliner's takedowns and turrets drop Stat Anvils) each augment card adds what those anvils make it worth (Nico 2026-12-22: 'True Damage provides anvils making stat conversion augments more valuable including Protein Shake'). Match data never names the headliner, but Stats!, Stats on Stats! and Stats on Stats on Stats! hand out the same anvils (2, 3 and 4: AmountOfStatAnvils, kiwi.bin), so an augment's real-game lift next to them (win-rate points over the two added up, each champion centered on its own mean pair lift, champions pooled, patches 16.23 + 16.24) per anvil, shrunk toward 0 (empirical Bayes, prior fitted on all 208 augments), times the 2.28 extra anvils a True Damage game gave in the owner app's anvil log (19 True Damage games vs 91 with other headliners), is the card's shift (web/src/data/headliner-anvils.json, research/headliners/true_damage_anvils.py; values under 0.1 points dropped). Largest: Armored Impact +1.9, Enchanting Butterflies +0.7, Protein Shake +0.6; Tank Engine -0.7. Only once the app has read the headliner; holding a Stats augment is a pair, not this rule. Correlated, estimated." },
  styleAugShift: { source: "assumption", on: false, why: "OFF 2026-12-24 (Nico: the simulator mustn't decide what data should): held out on 16.24 holders who bought each played style's items, adding the simulator's style shift picked worse cards than leaving it out (-0.01 pts per screen, changed pick right 39%; research/augment-reactivity-2026-12-24/style_policy.py), and ownedItemAugments now scores the build under way from the champion's real augment x item rows. Was: An augment card's score follows the build style you are on (Nico 2026-12-11, enchanter Lux: Back To Basics over Mad Scientist since her R isn't needed and its buff grows the W shield; Nico approved it on the card 'Yes, by planned style', Projected). Real augment rows are champion-level, so they can't split by style; the simulator measures each modeled augment on each of the champion's played styles in 5v5 fights (the style's boots and six items from the champion page, 2 seeds x 800 fights, research/augment-interactions/style_aug.py), and when your plan follows another style than the champion's default (a switched build or Feeling lucky's style) the card adds that style's shift against the default: (value on your style - value on the default) x 0.30 real points per simulated point (the team-frame slope, aug-shift 2026-12-11), squashed toward +-3 points, only where it clears twice its seed noise and 0.3 points (web/src/data/style-aug-shift.json). Checked on Lux: Back To Basics minus Mad Scientist +2.5 simulated points as a mage, +4.6 as an enchanter; the style flips the order on Karma, Morgana, Sona and Lulu." },
  converterBeats: { source: "game data", on: true, why: "Boots or a legendary that a held augment's stat conversion makes strictly better than the planned one take its place in the path (Nico 2026-12-11, Sona with Purist - Caster: Berserker's Greaves turn into 19.5 ability haste against Ionian Boots' 10; he chose the general rule, 'make sure this isn't a specific but general rule... simple stat comparisons like this'). Every augment whose simulator effects convert or add stats (ADAPt, escAPADe, Purist - Caster, Big Shot, Tickle Monster, Gift of the Drowned, No Mana No Problem, Mind to Matter, Lich Brain, Eureka, Protein Shake, Warlock Juicebox) is applied to every item's stats as the simulator applies it; an item beats another of its kind when it has at least as much of every stat and effect after the conversion and more of one, it didn't already without the augment, and the other has no named passive or active it lacks (game text: Morellonomicon's and Chempunk Chainsword's anti-heal trigger on different damage, Actualizer's active isn't simulated, so those stay out). What the simulator doesn't value is said on the card: Ionian Boots' 10 summoner spell haste and the gold difference (research/augment-interactions/converter_beats.py, data/converter-beats.json: 1 pair on 16.24). Not an owned item (selling is the sell tips' call). Simulator tier (Nico 2026-12-11: 'for simple stat comparisons like this simulator can be helpful'; card 'Ship the 5'): boots that every stat-reading augment (Protein Shake, One Hit Wonder, Big Shot, Purist - Caster, With Haste, Armored Impact, Tap Dancer) might favor were tried in place of the champion's usual boots in 5v5 fights; a swap is kept for that champion when it wins by 1+ point past twice its seed noise (4 seeds), the augment brings most of it (its share past twice its noise and above what the boots do without it), and real holders in Nico's lobbies don't build those boots clearly less (z <= -2) or win clearly less with them: Armored Impact Leona and Braum Steelcaps over Mercury's, Big Shot Jhin Berserker's over Swiftness, Purist - Caster Shyvana and Sett Berserker's over Mercury's (Tap Dancer -> Gluttonous left out: holders build it less). Projected (research/augment-interactions/boots_swaps.py). Zeroed scaling (Nico 2026-12-13, Vayne with escAPADe was sent to Nashor's Tooth, whose on-hit ability power ratio the conversion zeroes; card 'Yes, by simulator'; 'if items have scalings zeroed by augment but are still stronger than other options stat-wise, then it's ok... we don't want exceptions'): after a converter switch (escAPADe zeroes ability power, ADAPt bonus attack damage), every item in the switched path whose simulator effects read the zeroed stat was tried against every legendary the champion's own players build (bought: 1,000+ games and 0.5%+ of its games; Nico 2026-12-13: 'make sure items are actually built and not just recommended by simulator. Liandry in Vayne is waste for her kit'), with the augment held, in 5v5 fights; the best swap is kept for that champion when it wins by 1+ point past twice its seed noise (4 seeds), one item at a time, and an item stays when nothing clearly beats it (research/augment-interactions/converter_waste.py: 11 rows on 9 champions, e.g. Vayne Lord Dominik's Regards over Nashor's Tooth). No real-data check yet: too few switched holders in the archive. Projected." },
  holderTiming: { source: "data", on: true, why: "An item a held augment opens (augmentOpens) is timed by the simulator's decision slot, but where the augment's real holders clearly buy that item later than other players do (early-buy z <= -2, augment-item-shift.json, pooled over real lobbies) the simulator can't move it inside the core: it comes right after the core instead (Nico 2026-12-13, data first: the simulator never overrides clear real data). Jeweled Gauntlet's Infinity Edge was opened at the 2nd-4th item on 18 champions while its holders build it far more (z 15.2) but later (z -3.1); in the archive, holders who bought it first won 36.4% (33 games) vs 44.2% buying it later (226), -7.9 +- 9.0 pts. Also Wit's End, Iceborn Gauntlet, Guinsoo's Rageblade and Liandry's on 14 champions with their augments (32 openings in all)." },
  augmentOpens: { source: "assumption", on: true, why: "Nico approved simulator breakpoints for path order 2026-11-29 ('If path reordering is properly analyzing breakpoints with personal damage against enemy stats in realistic scenarios, this is fine') and asked that items a held augment opens aren't rejected ('Infinity edge for karthus and twisted fate likely means they have adapt and jeweled gauntlet, so other ad items shouldn't be rejected immediately. Also consider other augments like purist caster opening more options like experimental hexplate'). An item that carries the stat the augment converts (ADAPt: AD, Jeweled Gauntlet: crit, Purist - Caster: attack speed...) and that the champion's players don't build joins the path when, at a 2nd-4th item decision, the simulator has it clearly losing to the planned item without the augment (<= -2% damage per second) and clearly winning with it (>= +2%); it takes the planned item's place at the first such decision (research/breakpoints/opens_rule.py from conv_breakpoints.py --augs opens, five-enemy fights). Augment/item pairs real holders contradict (build lift z <= -2 against the simulator) are left out (16 of 69 checked; 53 agree). Each entry is then replayed in five-enemy fights scored by the role's fitted weights (damage per fight, time alive, healing, CC...; Nico 2026-11-29: 'pure dps isn't only consideration') and kept only where the flip holds there too, by the simNoise bar (mean of 4 seeds past 1% and twice its seed noise), and where no item the path buys later anyway clearly beats it there with the augment; when one does, that item goes first and the opened item is tried one decision later, up to the 5th item (Nico 2026-11-30: 'weigh opportunity cost of taking item over other options'; Tristana's Essence Reaver with Tickle Monster beat Navori by +3.9 but lost to her own Blade of the Ruined King by 31.9). Items of different kinds are compared only on the role metrics both produce (Cryptbloom's 33 healing against none had counted as a 100% gap): 26 of 422 (research/breakpoints/recheck_opens.py). An opening applies only to the build it was tested on: the compared item planned or owned, and most finished items you own on the champion's usual path (Nico 2026-11-30: a tank Rengar with Heartsteel, Unending Despair and Bloodmail got escAPADe's Nashor's Tooth). Essence Reaver stays out of mages' opens (Nico 2026-11-29: 'Drop essence reaver but reconsider with jg/vuln/ethereal'): in Nico's archive no mage holding ADAPt finished it (0 of 174 player-games, 18 with Jeweled Gauntlet, 9 with Vulnerability), so no augment pair has real holders to check it against. Critical Healing (heals and shields crit) is found its own way (Nico 2026-12-04, Karma: 'Rite of ruin on karma was for critical healing', make it a general rule): the simulator already puts Rite of Ruin ahead of enchanter items without the augment (its shield passive counts in full, their ally buffs don't) while real players don't build it there, so the flip never shows; instead the augment's own gain must clear the noise bar and the item's whole lead without it, at the app's own decisions, an item bought for its support job judged on the support weights (research/breakpoints/crit_heal_opens.py); real holders build Rite of Ruin far more (+14 pts, z 15.8). When the path already lists the opened item later, the two trade places. Any other augment (Nico 2026-12-04: 'not sure if there's enough item variety when augments might adjust what to go'): every modeled augment was tried against every legendary of the champion's damage type (research/breakpoints/conv_breakpoints.py --augs wide), and the leads replayed in five-enemy fights scored by the role's weights with Critical Healing's test plus a stronger bar, since no real holders confirm them (with >= 5 pts, 8 for an item nobody builds, and the augment's own shift >= 4); where 50+ real holders of the augment don't build the item more it is left out, and without such holders the item must not already lead by more than 1 pt without the augment, the simulator's known overrating of rare items (Corki's Trinity Force led by 4 with no augment and 'opened' with Tank It Or Leave It) (research/breakpoints/wide_opens.py; 218 entries over 38 augments). These say 'Projected' on the card. Enchanting Butterflies (Nico 2026-12-07, Yuumi: his Mikael's Blessing over the app's 6th item Shurelya's Battlesong; 'Yes, marked Projected'): each volley grows 16.5 damage per 1% heal and shield power (wiki), so the last utility item without it on the path (Shurelya's Battlesong, Echoes of Helia, Imperial Mandate) gives way to the champion's most-built heal and shield power item; Redemption stays out, real holders build it less (research/breakpoints/hsp_opens.py: Yuumi, Nami, Renata). Heavy Hitter (Nico 2026-12-07: 'make sure heavy hitter changes builds for all champs'): every champion with it in its pool was replayed in 5v5 team fights on the engine's own path (research/augment-interactions/aug_swaps.py, 11 health items in place of each path item, then 2 seeds x 1,000 fights with and without the augment); an entry ('team5') needs a health item real holders don't lean against (Heartsteel +8.5, Warmog's +13.5 pts matched; Sunfire, Jak'Sho, Hollow Radiance, Sterak's -14 to -20 left out), no clear loss to the item it replaces with the augment, the augment's own share past the noise bar, and not the build's first item (the team frame says nothing about timing): Bel'Veth Warmog's, Garen and Maokai Heartsteel, Shen Titanic Hydra (swap_opens.py). Heavy Hitter adds only 0-1.5 pts to any health item in 5v5. Estimated." },
  gritStacks: { source: "kit rule", on: false, why: "OFF since 2026-12-22: the pair points come from the champion's own games now (Nico's card 'Real results first'), and the site scales the hand rules that are left by the same stacks (lib/augment-synergy.ts). Before: Outlaw's Grit gives a stack per dash or blink for 15 s, up to 5 (wiki), so its pairs (dash and armor/MR augments) count by the stacks the kit holds: points x stacks / 5, stacks = min(5, 15 x casts / cooldown over the kit's dashes and blinks; data/estimates/grit_stacks.py from the simulator's kit parse). Maokai (Twisted Advance, 10 s) holds 1.5, so +1 pairs count +0.3. Champions whose passive dashes (Kalista, Samira...) keep the flat points. Nico approved it 2026-11-29 (decision card: 'Scale by stacks the kit holds')." },
  ownAugmentRush: { source: "data", on: true, why: "An augment rush (augmentRush) comes from the augment's holders across all champions, so it rushes only an item this champion's own players build (its build lists, or 1,000+ games bought that are also 0.5%+ of its games, OWN_ITEM_MIN and OWN_ITEM_SHARE; Nico chose the share 2026-11-29), except the item the augment upgrades or quests for (Nico 2026-11-29: 'Rushing item tied to augment that upgrades it is typically best move'). Nico 2026-11-28: never borrow data from similar champions. Thin-data self-play 2026-11-29: Double Time rushed Rabadon's Deathcap and then Archangel's Staff on Ornn, whose players build neither 1,000 times." },
  thinTie: { source: "assumption", on: true, why: "In a near-tie (nearTies), 'fewer players take it' doesn't pick a lower-scored rarer card when the tie comes only from that card's own few games: the gap must still be inside the band at the better-measured card's standard error on both. Practice game self-play 2026-11-29: 'fewer players' decided 102 of 178 tie-break Takes, mostly for thin cards. Nico approved trying it 2026-11-29 ('Try this fix and see if simulator can assist in decision'; the simulator orders augment pairs like real games only 60% of the time where real games are clear, 52% inside the band, research/deep-review/sim-vs-real/aug-agree.json, so it isn't used here)." },
  heldPartOpens: { source: "data", on: true, why: "A held stacking part (a Tear) with no unbought path item built from it opens the champion's own listed item made from it (else its players' most bought one) as a next-item option; not Tear items on a champion without mana. Nico's Qiyana game (2026-12-06): she held a Tear and nothing offered Manamune." },
  tieHeldOnly: { source: "assumption", on: true, why: "In a near-tie (nearTies), only a pair with an augment you already hold moves Take off the higher-scored card; combo potential, a team that suits it and fewer players no longer do (they are guesses about later offers, not evidence). Kalista 2026-12-06: Take went to Kill Secured (59, more combo potential) over Veil of Warding (62) and Deft (60); Nico took Deft. Nico decides (2026-12-07, decision card): 'Higher score, unless held pair'." },
  tieScoreSe: { source: "data", on: true, why: "nearTies measures the gap against each score's own standard error (picks row[6]: the shrunk lead's posterior spread times the fit's carry-over, card-score priorLeadErrors), not the raw win rate's (row[4]), which overstated it by about 7% (median ratio 0.93 across 22,697 champion x augment rows, 2026-12-13). With it, the gap in score units over the score's error matches the raw z the NEAR_TIE_Z check was measured on." },
  tieBreakTake: { source: "assumption", on: true, why: "When cards are near-tied (nearTies), the tie-break picks the card to take, and Take follows it with a Tie-break label (rerollAdvice tie). Order: a pair with augments you hold (known now), then combo potential, then a team that suits it, then fewer players. Nico approved it 2026-11-29 (decision card: 'Synergy you hold first; Take follows')." },
  augmentRush: { source: "data", on: true, why: "An augment whose holders build one item far more and earlier (real lobbies, augment-item-shift: build z >= 3, early z >= 2, +15 pts build share, of the build's damage type unless ADAPt; 21 pairs, e.g. Upgrade Stormsurge -> Stormsurge +52 pts, Wooglet's -> Zhonya's, Ultra Hydra -> a Hydra) puts it in the core and makes it Next. Nico 2026-11-24: the core should change when an augment calls for rushing an item; small augments don't churn it." },
  simNoise: { source: "data", on: true, why: "A simulator item result counts only when it beats both its own seed noise and the gap at which the simulator starts to agree with real games, not a fixed 2%. Each comparison is the mean of 4 seeds (300 trials each); it must clear twice its standard error and 1%. One 600-trial seed swings by 0.7 pts at the median and 1.5 at the 90th percentile (seed_noise.py, 812 comparisons), and 17 of the 45 items-an-augment-opens kept at one seed failed at another. Under a 1% gap the simulator orders a champion's items like real holders no better than a coin flip (48-55%); from 1-2% it agrees 59% of the time (95% low 55%), 6-10% 70% (item_margin.py, 173 champions, pairs with a clear real gap; correlated, not causal). Used by converterTiming (gain) and by the data in converter-timing.json, augment-opens.json and upgrade-timing.json. Rules audit 2026-11-29, row 1." },
  pairFdr: { source: "data", on: true, why: "The augmentRush z bars come from the data, not a hand pick: a Benjamini-Hochberg false-discovery control at 5% over all 4,700 augment -> item pulls (augment-item-shift, real lobbies), first on the build pull, then on the early pull among the pairs that passed. On the 2026-11-28 data the bars are build z 2.5 and early z 2.9 (the hand bars were 3 and 2), so 14 of 24 rushes stay. Out: Double Time -> Tear (Ornn rushing Archangel's), Heavy Hitter -> Heartsteel, Tank Engine -> Warmog's, Armored Impact -> Thornmail, Infernal Conduit -> Liandry's, Mercy's Strike -> Sword of Blossoming Dawn, whose early pull was within chance across this many tests. The item an augment upgrades skips the early test (Nico 2026-11-29: 'Rushing item tied to augment that upgrades it is typically best move'), so Upgrade Collector and Upgrade Immolate keep theirs. Rules audit 2026-11-29, row 2." },
  pathOnce: { source: "game data", on: true, why: "An item shows once in the path: a later slot that repeats an earlier item takes its next option." },
  converterItems: { source: "kit rule", on: true, why: "Converter augments change what a stat is worth (augment text, wiki): ADAPt turns bonus AD into AP, EscAPADe AP into AD, Jeweled Gauntlet lets abilities crit, Ethereal Weapon and Double Tap apply on-hit, Purist - Caster turns attack speed into haste, No Mana, No Problem turns item mana into AP... The item of the re-priced kind its holders build most (augment-item-shift, pull >= 0.05, z >= 3) that fits the champion's damage type (or a taken ADAPt/EscAPADe converts it) joins the core. Nico 2026-11-24: kit rules go on unless data contradicts; archive check (data/estimates/augment_converters.py, within champion, difference in differences): damage share +1.7 +- 0.6 pts pooled, win rate within noise, none worse." },
  sellMismatch: { source: "data", on: true, why: "One finished item of the other damage type (pure AD on an AP build or the reverse, no ADAPt/EscAPADe): sell it when its 70% sell value plus your gold buys the next path item now. Archive, within champion: one such item in the first three legendaries goes with -2.0 +- 0.3 pts of team damage share (two: -4.3, three: -5.4), win rate flat (+0.1 +- 3.1). Nico 2026-11-24 asked for sell pushback when it's worth it; the 'buys it now' line is estimated." },
  questItems: { source: "game data", on: true, why: "A quest augment whose requirement is a set of items (its own text: Ultra Hydra = Ravenous, Profane and Titanic Hydra; Icathia's Fall = Sunfire Aegis and Hollow Radiance; Wooglet's Witchcap = Rabadon's Deathcap and Zhonya's Hourglass) gets every one of them in the path once the path or your items hold one, or the augment's build pull adds one that fits the kit (kitFit), so it never lands on a kit that builds none. Archive, all players: 77 of 86 Ultra Hydra, 84 of 88 Icathia's Fall and 268 of 290 Wooglet's holders own them all. Where the missing ones go in the order is estimated. The set must fit in six beside the finished items and boots you own (ones the path doesn't list yet included) without pushing out boots, an owned item, another augment's rush or converter item, or an item another held augment upgrades; otherwise no quest item is planned (hidden-bugs review 2026-12-24: Jinx holding boots, two Hydras, Rapid Firecannon and Phantom Dancer with Upgrade Infinity Edge was shown Profane Hydra and lost Infinity Edge)." },
  augmentItemsEarly: { source: "data", on: true, why: "An item a converter or lean-in augment adds takes a core place only when the augment's holders build it earlier than other players (augment-item-shift early z >= 2, the same bar augmentRush uses), so no augment pushes a hand-listed item into the core without data. A swap an augment lights is judged by worth instead (itemWorth: the item's real lead on the champion plus what the held augments add to it): it takes a core place when it is worth at least the weakest core legendary still to buy. How many holders build an item is behavior, not proof (2026-12-25 replay). Nico 2026-11-28: don't force Manamune with ADAPt unless it improves the build at that point, like all other items, no item-specific bias (ADAPt holders finish Manamune more but never earlier: early z -1.4)." },
  converterSimFlip: { source: "assumption", on: true, why: "Nico approved 2026-12-06 (card 'Should a converter switch build style only when the simulator agrees?'): 'Only when sim says it's not worse'. ADAPt or escAPADe switches the build to another style on its own (nicheIntent, or its augment-replan vote) only where the simulator, both builds holding the augment, doesn't score the switched path clearly worse than the path without the switch (five-enemy fights at the 6th legendary decision, the role's fitted weights, seeds 7-10, the simNoise bar: mean worse by more than 1% and twice its seed noise; research/augment-interactions/converter_flips.py -> converter-flips.json). Sweep 2026-12-06 (11 switches): blocked escAPADe's AP switch on Vi (-26.1%), Qiyana (-11.8%), Akshan (-11.3%; its 6 archived holders stayed AD) and Fiora (-3.0 +- 0.9), and ADAPt's AD switch on Udyr (-6.0); kept Diana AD (+19.6), Amumu AD (+2.5), Volibear AD (-0.9 +- 0.8), Rakan AP (-0.5), Vayne AP (-0.1); Hecarim has no simulator row. The other style stays a tab on the champion page; a second signal (another trigger, an owned core item of that style) still switches. Champions or styles without a simulator row switch as before. Estimated." },
  converterRealFlip: { source: "data", on: true, why: "Nico 2026-12-07 (card 'Should Qiyana's escAPADe AP build switch even though the simulator says it's worse?'): 'Follow real games (switch)': real games override converterSimFlip where real data clearly favors the switch. A converter switch the simulator blocks goes ahead when the switched style's real win rate beats the champion's converter holders' win rate (whatever they built) with z >= 4, nicheBuilds' trigger bar (converter-flips.json 'real', research/augment-interactions/converter_real.py, AramHex). Of the 5 blocked switches: escAPADe AP on Qiyana (+7.3 pts, z 18.4) and ADAPt AD on Udyr (+3.7, z 14.6) switch again; Vi (+1.4, z 2.2), Akshan (+1.4, z 1.2) and Fiora (+0.3, z 0.3) stay blocked." },
  simConverterSlot: { source: "assumption", on: true, why: "Nico approved 2026-12-06 (card 'With ADAPt, should Manamune move up to slot 3 as the simulator says?'): 'Follow the simulator (slot 3)'. For ADAPt, a converter item the simulator says the augment re-prices on this champion past the noise bar (converterTiming row with a slot) counts as early even though holders don't finish it earlier (augmentItemsEarly), so it is bought from the simulator's slot (Manamune about slot 3). Real data leaned the other way (holders finish Manamune more but never earlier: early z -1.4); this is his call. No Mana, No Problem too (Nico 2026-12-06, card 'Time No Mana No Problem\'s Archangel\'s by the simulator, like ADAPt?': 'Follow the simulator'): Archangel's Staff moves up on 14 champions (Morgana, Nami, Seraphine, Soraka, Bard, Rakan: 1st; Neeko, Gragas: 2nd; Ahri, Syndra, Fizz, Kayle, LeBlanc: 3rd) and Rod of Ages goes first on 13 where the simulator times it 1st (Lux, Orianna, Brand); a Rod of Ages it times later keeps that slot over firstBuys. Estimated." },
  tankConverter: { source: "assumption", on: true, why: "A converter augment's damage item (converterItems: Ethereal Weapon's Lich Bane, Nashor's Tooth, Blade of the Ruined King) doesn't join a tank build (the champion's most-played style is tank, or its core has no AP or AD item) unless the champion's own builds list it; the same holds for an item a held augment opens (augmentOpens: the archive replay of 2026-12-06 found Ethereal Weapon's Blade of the Ruined King on Alistar and Zac from the pull search). Nico 2026-11-29: 'Heartsteel would make most sense for tank builds. For AP, lich bane'. Replay of the archive on 1.4.51: Ethereal Weapon put Lich Bane in Nautilus's (5 moments) and Braum's (3) paths; their players never list it. Estimated; Nico approved 2026-11-29." },
  converterLater: { source: "data", on: true, why: "A converter's item that its holders build far more (build pull past the pairFdr build bar) but not earlier (early pull under the early bar) joins the path right after the core instead of in it: only on AP champions (Nico's question was for them; Blade of the Ruined King on AD champions keeps the early test and converterTiming) and only for on-hit converters (Ethereal Weapon, Double Tap; Juiced's Manamune, No Mana, No Problem's Archangel's and Big Shot's Infinity Edge keep the early test, since Nico's call was about Lich Bane), only an item of the champion's own damage type (not one a conversion makes fit, so ADAPt's Manamune stays off mages), with kitFit and tankConverter, and only where the simulator has no converterTiming row (its slot decides there). Lean-in augments (Lich Brain -> Riftmaker) keep the early test (Nico 2026-11-28: no item enters the path unless it improves the build at that point). Ethereal Weapon -> Lich Bane: build z 15.9, early z 2.6 (bar 2.9), so AP champions such as Lux, Hwei and Zilean take it after the core. Nico 2026-11-29: 'For AP, lich bane', then chose 'After the core'." },
  buildMagic: { source: "data", on: true, why: "The damage type the engine plans around (converter and lean-in items, an augment item's type when the champion has no type shares, the full-build elixir, penetration breakpoints) is the build's own: more AP-only than AD-only legendaries in the planned list, else the champion's damage share. The champion share had put AD items on AP Miss Fortune (share 0.40, AP build 76% of games) and AP Jax (0.43), and AP items on crit Sylas (0.85) (hidden-issue sweep 2026-12-14; Nico: 'Fix all these')." },
  enemyFightStats: { source: "game data", on: true, why: "Enemy armor, magic resist and health for breakpoints and penSecond count what the enemy has in a fight, not only champion and printed item stats (hidden-issue sweep 2026-12-14; Nico: 'Fix all these', enemy augments from the app's Tab-scoreboard reads during death timers): items that raise resists in combat (Jak'Sho +30% bonus resists after 5 s, Force of Nature +70 magic resist after 8 stacks, for the share of an 18 s average fight they are up) and the enemy's augments: flat and level-scaled stats, % bonus armor or magic resist (Fortified, Mystic Guard), % max health (Goliath, Tank Engine, Glass Cannon) and adaptive resists split evenly (data/estimates/enemy_fight_stats.py from the simulator's item and augment data). The typical team it is compared with holds an average augment for each one read, so enemies read tankier when their augments make them so." },
  kitFit: { source: "data", on: true, why: "An item an augment adds (augmentRush, converterItems, leanIn, augment swaps) must fit the champion: one its own builds list (any style, later slots), or of a damage type its players build (typeShare at least TYPE_MIN; with ADAPt or EscAPADe, which convert one type into the other, either type). An item with no damage type (tank, support) only from its own builds or a confirmed pair most holders follow and the augment moves by 20+ pts (augment-items, rate 50%+: Steel Your Heart -> Heartsteel); a typed item from such a pair still needs its type (Dual Wield -> Blade of the Ruined King stays off Orianna, 0.6% AD), and never a Tear item (built from Tear of the Goddess, stacks with mana spent) on a champion without mana (even one its builds list), a crit item only for a champion whose players build crit (critShare at least TYPE_MIN) or with a crit augment (or, for a crit item that applies on-hit, Runaan's bolts, one whose players build on-hit: Nico 2026-11-29), and another mana item only when its own builds list it (Malignance: 40% of Kennen's and 34% of Rumble's builds). Nico 2026-11-28: items must fit the kit. Replay of every archived moment (2026-11-28): Rejuvenation put Unending Despair on Jinx (AD holders build it no more than other AD players: 1 of 35 vs 93 of 5,233), Ravenous Bind put Spirit Visage on Zilean and Brand (206), No Mana, No Problem and ADAPt put Tear items on Katarina, Zac and Rumble. Never a ranged-only item (shop text 'Ranged attacks...': Runaan's Hurricane) on a melee champion (Data Dragon base attack range 325 or less) unless its own builds list it (replay 2026-11-28: Double Tap -> Runaan's on Gangplank, Briar, Master Yi)." },
  leanIn: { source: "kit rule", on: true, why: "Augments whose own number grows with a stat (Lich Brain: AP from bonus health; Armored Impact, Porcupine, Courage of the Colossus, Ravenous Bind, Rejuvenation, Sap Magic) put the item their holders build most that gives that stat into the core, preferring one that also gives the champion's damage type (Lich Brain on a mage: Riftmaker). Pairs where archive players following an augment's pull did clearly worse (damage share or win below zero by 3 SE: tested only on champions that normally build the item, so it isn't forcing it on champions that can't use it: Dual Wield -> Blade of the Ruined King, Magic Missile -> Shadowflame; a loss on win rate alone needs 20+ matched holders, which cleared Critical Healing -> Moonstone) lose the augment's push, only vs 0-1 enemy frontliners where the loss isn't seen vs 2+ (BotRK is best vs high health, Nico 2026-11-24); the item stays wherever the champion's own build has it. Nico 2026-11-24 (kit rules on unless data contradicts); data/estimates/augment_lean_in.py, 645 pair tests: only All For You -> Moonstone Renewer passes 3 SE as a measured gain." },
  ccCounters: { source: "kit rule", on: true, why: "3+ enemies whose champion crowd-controls a lot light up tenacity and cleanse items (Mercury's Treads, Quicksilver Sash, Mercurial Scimitar, Silvermere Dawn) as a swap. Nico 2026-11-20: Mayhem has more CC than SR; 2026-11-24 approved enemy-aware swaps when damage mix or CC clearly calls for it. Untestable so far (match data has no CC-received stat; 3+ engage -> QSS had 5 buyers), so estimated. Who counts is measured, not Riot's class (Nico 2026-12-11: 'make sure generalizations aren't being made like champ classes'): the champion's median seconds of CC on enemy champions per minute in the owner archive (timeCCingOthers) in the top fifth of champions (2.68+, web/src/data/cc-profile.json); a champion with too few archive games counts by class (Catcher/Vanguard) until it has them. Archive team-games (research/generalizations/class_triggers.py): 3+ such enemies fire in 4.4% of games and those teams deal +5.3 s/min more CC than the rest, against 1.8% and +3.5 for the class count." },
  vowPartner: { source: "kit rule", on: true, why: "Knight's Vow heals its owner for 12% of the damage the pledged (Worthy) ally deals to champions (item text, Data Dragon 16.23), so on a frontliner or enchanter, with 2+ enemy frontliners and an ally who deals more than a fifth of a team's damage on average (101.qq.com Mayhem stats), it lights up as a swap: pledge to the ally who deals the most (Nico 2026-11-30: no champion lists; this replaced a hand list of max-health kits with a marksman fallback). Archive, within champion: each enemy frontliner adds +1.1 +- 0.3 pts of team damage share for max-health kits and +0.7 +- 0.2 for marksmen (assassins -0.8, artillery -0.7), so the heal grows with exactly that matchup. The heal itself isn't measured (estimated). Nico 2026-11-24 asked for unconventional mechanism ideas; his example (Knight's Vow on the max-health champion itself) doesn't work: the item heals its owner from the ally's damage, not the damage dealer. Frontliners and the owner are judged by what they built (Nico 2026-12-11: no class generalizations): at least half of their finished legendaries carry no damage stat (defensiveBuild); the owner also counts with 2+ heal-and-shield items on the path; before a first legendary, the class (Warden/Vanguard/Juggernaut; owner also Enchanter/Catcher) stands in. The same item split re-measured on the archive leaves the frontline-dependent augment blocks unchanged (data/estimates/augment_lean_in.py)." },
  headlinerItems: { source: "kit rule", on: true, why: "La Ilusion (a dying ally drops a candle that shields whoever picks it up) lights the champion's own 'Vs shields' item; Cafe Cuties (health relics heal 20% more missing health) lights its 'Vs healing' item. Pointers only (hover), never a swap: anti-heal and anti-shield items showed no clear effect in normal games, and these headliners leave no trace in match data to test (research/headliners). Nico's ideas 2026-11-24; estimated, used once the app knows the headliner." },
  breakpoints: { source: "kit rule", on: true, why: "Penetration and %-health items (Lord Dominik's, Mortal Reminder, Serylda's, Black Cleaver, Void Staff, Cryptbloom; Blade of the Ruined King, Liandry's) light up when this game's enemies are unusually tanky: their armor, magic resist or health over the rest of the game is in the top 16% of recorded moments against a typical team at the same point (health x1.11, armor x1.13, MR x1.15). Both teams count everything they hold (starting items, parts, boots) by its gold, and what each enemy's champion usually ends up building as far as it is still to come, because the item has to work for the rest of the game (Nico's Briar game 2026-12-27: the last item flipped four times in seven minutes). Before, a typical team counted finished items only, so 39-59% of teams read as tanky in the first 4 minutes and 18% later; now 11-21% at every minute. Under 2,000 gold in items, what enemies hold explained 32% of health, 6% of armor and 2% of MR over the rest of the game; with their champions' habits 73%, 42% and 37%. Over 187 of Nico's games the health check changed its mind 83 times instead of 155. The payoff rises with the reading as before or more: per standard deviation Lord Dominik's +1.9 +- 1.1 points of the team's takedowns (was +1.6), Liandry's +1.5 +- 0.9 (was +1.3); data/estimates/breakpoints.py. Only items the champion's data lists and the damage type fits. Augments (Thread the Needle, Firebrand) are NOT lit: Nico 2026-11-25, only once data and simulations show a clear edge over the other augments on offer (Firebrand's archive lift vs high-health teams was +1.4 +/- 0.8 pts, not significant). Plain resist/health math (simulator rule: simple calculations only), never changes rankings. Nico 2026-11-25 asked for it; estimated (enemy stat augments aren't seen)." },
  allyAugments: { source: "kit rule", on: true, why: "Augments that act through teammates (wiki text: Empowered By The Faithful and Searing Dawn trigger on allies' hits; Sonic Boom, Windspeaker's Blessing, Empyrean Promise, Spirit Bomb and Wee Woo Wee Woo fire around allies in the fight) break a near-tie when 2+ allies fit (damage dealers, or melee fighters and tanks). Tiebreak only, never past a clearly better card. Archive, within champion: holders' win with vs without such a team -16 to +26 pts, all within noise (8 augments, 10-148 holders), so nothing contradicts it and nothing confirms it (estimated). Nico 2026-11-24 approved ally-aware augments." },
  fullBuildShop: { source: "data", on: true, why: "On death from level 9, the Stat Bonus (750 gold, a permanent stat shard) and the elixirs (500 gold, 3 minutes; the types stack, one Iron at a time) are weighed per champion, not by class (Nico 2026-12-05: 'elixirs shouldn't be strictly limited by class and should consider if tradeoff of losing stat anvil is worth it'; 'anvils can still be taken with elixirs, just would be effectively down 1 permanent stat gain for temporary power. Ok with purchasing anvils and elixirs even if items aren't finished as long as it's right call'). Each one's value per fight comes from the simulator (web/src/data/elixir-values.json from research/anvils/elixir_table.py: the shared calibration's units, the champion's real build at levels 9/12/15/18; the anvil is its expected pick over shop tier odds 55/34/11%); an elixir counts for min(3, minutes left), the anvil for all of them, minutes left being the mean once a level is reached in the owner archive (1,292 games: 11.7 at 9, 5.7 at 15, 3.7 at 18). The best set the gold left after the item tips buys is named, at most two (the anvil and an elixir, or two elixirs), skipping an elixir already running. Power now against the long run (Nico 2026-12-06: 'also have to decide whether early elixir is worth getting even if not finished with full build'; 'evaluate immediate powerspike in buying elixir(s) vs long-term downside of less gold to finish build quicker and less stat anvils'): gold spent here pushes every later buy back by gold over gold per minute (775-1,050 by level), so each buy is charged, per gold, the value of all the gold you'd spend before the game likely ends: the rest of the build at the next item's value per gold (simulator, same units: research/anvils/next_item_values.py, the item after the 2/3/4 held at levels 9/12/15), then Stat Bonuses at the anvil's. Once this shop finishes the build, Stat Bonuses are the plan, so only elixirs are charged; before that the anvil is charged too, and the parts tip buys with what is left. Gold toward an item never counts for less than the same gold in Stat Bonuses, so a Stat Bonus never comes before the build is done (Nico 2026-12-24: 'App keeps recommending anvils instead of items'): the simulator read the next item at or near zero for some champions (Akali 0 at 15), which put the anvil first on 73-80 of 171, and 75,663 real shop visits show no gain from one mid-build (-0.6 +-1.1 points per 750 gold at the same total gold). Minutes left come from Nico's own games (all 1,292 archive games are his; his group plays games out: wins and losses both last a median 17.7/17.6 minutes, 19% end in a surrender); the public app has no other game-length data yet, so it uses the same table. With 2/3/4 items held at levels 9/12/15 an early elixir is right for 58/74/122 of 171 champions (Ashe, Jinx, Yunara yes; Ahri, Lux no; Jax and Garen from level 12-15). Archive check (1,292 games, 199 mid-build elixir buys, within champion and gold-per-minute third): buyers where the rule says buy won 8.1 points less than non-buyers (+-8.3), where it says save 2.0 less (+-13.0): no support yet, and a borderline hint that mid-build buyers lose more (likely buyers who are behind; correlation, not cause). Values: PR #1060's simulator (flee_hp 0.4) for both files. Champions the simulator has no values for keep the old full-build rule (Stat Bonus, else the elixir of their damage type). The simulator undervalues ally buffs, so enchanters read low (Soraka: every elixir negative, no buy). An elixir counts only where the simulator sees it move damage or survival by 3% or more (twice a 600-trial comparison's 90th-percentile swing): below that its value was noise or a role weight's sign, which named Wrath on AP Morgana (Nico 2026-12-06: 'Wrath was recommended for Morgana'); 32 champion-levels lose a pick that way. Estimated. Elixirs and the Stat Bonus are offered only at a shop that finishes the build or after it (Nico's card 2026-12-24, 'Only after full build'; all-player archive: mid-build elixirs +1.5 +- 4.6 pts before 4 items, no clear gain)." },
  pathOrder: { source: "game data", on: true, why: "The shown path follows the same order as Next for the items you haven't bought (augment pulls, rushes, timing), so the core is a starting point that moves with your augments, not a fixed list. Nico 2026-11-24: the core is only a default baseline." },
  // Design choices Nico hasn't picked yet: kept as they were.
  rerollMinGain: { source: "assumption", on: true, why: "Reroll advice needs +0.25 DeepScore points of expected gain. Nico approved 2026-11-23. Since rerollAll (2026-11-27) it applies only to rerolling the best card on offer." },
  rerollOrder: { source: "game data", on: true, why: "The best card's own reroll waits until every other card on the screen has used its reroll: rerolling the others first loses nothing (you keep the best card either way) and shows what you'd keep, so the best card's call is made on the screen you'd really have (math: rerolling others first can copy any order and do no worse). Captures 2026-11-28: in 12 of the 13 moments the app said to reroll the best card, other cards still had their reroll. Augment reroll review 2026-11-28." },
  rerollConflicts: { source: "game data", on: true, why: "A card that can't work with an augment you took (augmentConflicts: Back To Basics and ultimate augments, a third summoner spell) is never the card to keep, and a reroll that draws one is worth nothing more than what you hold. Before, its full score could make it the best card ('Take') while a working card was marked Reroll. Augment reroll review 2026-11-28." },
  offerWeights: { source: "data", on: true, why: "Estimated. Captures 2026-11-28 (232 cards read on 60 screens, 20 games): offered cards sit above the champion's average augment (+0.76 +- 0.20 pts, pick-rate percentile 0.57 +- 0.02 where an even draw gives 0.50; augments under 0.2% of the champion's picks came up 7 times vs 13 expected, over 3% 99 vs 80), so the game draws from a smaller or weighted pool than the full champion list (no Riot source gives weights; a secondhand report says ability augments are filtered per champion). Each augment's chance in a reroll draw, and as a combo partner still to come (partnerOdds), is 1 + OFFER_SLOPE x (its pick-rate percentile at that tier - 0.5). Refit 2026-12-13 on the opt-in shared offers (1,462 drawn cards, 88 games, 6 players, cards attached to the wrong game dropped): slope 0.57 (95% CI 0.40-0.74; 0.84 before, from the first 232 cards), same in every leave-one-player-out fit (0.55-0.58) and on 16.24 games alone (0.43, CI 0.08-0.77); drawn cards' pick-rate percentile 0.542 vs 0.494 for the pool; lowest pick-rate fifth came up 237 times vs 301 for an even draw, top fifth 356 vs 287. Needs the caller to pass champ. Nico chose 2026-11-28 (card: 'Turn it on, marked estimated')." },
  knownTiers: { source: "data", on: true, why: "A later round's rarity counts as known once someone in the game has picked in it: every player gets the same rarity in a round (archive 16.21+: 96% of player-rounds in 370 games match the round's rarity; the rest are Command Line's hacked rerolls, Transmute, Pandora's and extra screens), and the Tab screen shows each player's augments in the order picked, so a player who levels faster shows your later rounds (Nico 2026-12-27). Such a round counts at that rarity, not at the tier odds, in a reroll's burn charge and in a combo partner's chance to be offered (partnerOdds, partnerPicks); the round after it follows it (TIER_ODDS.next). The app passes roundTiers from the Tab augments it has read." },
  rerollBurn: { source: "assumption", on: true, why: "Every card shown and not taken is gone for the rest of the game (seenAugments), so a reroll also burns the card it draws. A reroll is charged that loss: for each augment it can draw, the chance it would be offered again on a later screen (partnerOdds: tier odds, SCREEN_DRAWS cards a screen, offer weights) times how much it would beat the best of that screen's other draws (the expected (score - best of SCREEN_DRAWS - 1 draws)+ from this pool). A card says Reroll only when the expected gain now beats that charge; when no card does, the screen says Take now, no rerolls. The last screen burns nothing, so it stays free. Not on Command Line's hacked reroll (hackedWeakest). Nico decides (2026-12-06): 'indicate when augment should be taken immediately without rerolling others if it's a best in slot to minimize risk of eliminating another good augment from pool'. Estimated." },
  roundGates: { source: "data", on: true, why: "Some augments are only offered in certain regular rounds (first screen, then levels 7, 11, 15): Phenomenal Evil, Infinite Recursion, Tooth Fairy, Steel Your Heart, Wooglet's Witchcap, Weapon of Destiny and other stackers only on the first two; the item upgrades (Infinity Edge, Zhonya's, Sheen, Collector...) never on the last; the Bread trio and Donation never on the first. A reroll on a screen draws only from the augments that round can offer (so a late pool no longer counts the strong early stackers, and an early one no longer counts the late Bread cards), a combo partner counts only the screens left that can show it, and a reroll that burns an early-only card costs nothing from screens that could never show it again. Data (web/src/data/augment-rounds.json): owner archive picks 16.12+ (players with exactly 4 augments: pick order is the round) and shared offer reads (Dec 2026, by level); a round is left out only where both see (almost) nothing (Poisson log10 P <= -4). Nico asked 2026-12-13 ('consider strong early augments that are only offered first couple rounds when rerolling, same with late'). K/DA and Superfans extra screens keep every augment (not known)." },
  weakBestNow: { source: "assumption", on: true, why: "rerollOrder holds the best card's reroll until the other cards have used theirs, so on a weak screen the best card shows Take first and Reroll only at the end. When the best card sits below this champion's average draw at its tier by the minimum gain (rerollMinGain) after its burn (rerollBurn), it says Reroll at once: judged by the score gap to the pool, not by rank. Not on the last screen. Replay of Nico's 38 games (Dec 7-10, 132 screens): the app called the weak best card's reroll at the end on 14 of 18 screens under 50 DeepScore; Nico took a weak best card before rerolling the others once. Nico approved 2026-12-10 ('gamble the best card sooner', 'value each augment's score rather than ranking'). Estimated." },
  rerollAll: { source: "game data", on: true, why: "Every card you won't take gets Reroll: each card can be rerolled once (wiki) and you keep the best card either way, so a reroll of any other card can only help this screen (expected best of the screen never drops; rerollBurn charges what the drawn card burns from later screens). The best card gets Reroll only when the average reroll at its rarity beats it by the minimum gain, else Take. Nico 2026-11-27: use all rerolls possible unless rerolling a good augment is estimated to be worse." },
  pairCritFit: { source: "data", on: true, why: "A crit item from a measured augment -> item pattern (augmentItems: Jeweled Gauntlet -> Infinity Edge) needs the crit style among the champion's own buys (critShare at least 3%, kitFit's crit bar), unless ADAPt turns its AD into AP. The patterns are pooled over all champions of a damage kind: 50% of 'mixed' Jeweled Gauntlet holders build Infinity Edge, which put it in the path of 20 champions whose players almost never buy crit (Braum, Leona, Thresh, Taric, Lulu, Shen, Poppy...); in the archive 2 of 19 Gauntlet holders on those champions built it (59% on champions with 10%+ crit buys). 2026-12-07, Nico's Jeweled Gauntlet question." },
  opensRealGate: { source: "data", on: true, why: "Real games decide an item a held augment opens (augmentOpens: the simulator's flip from a clear loss to a clear win). Nico 2026-12-11: the simulator never overrides clear real data without his OK; 2026-12-24 again: 'remember to prioritize data over simulator'. Where this patch's champion x augment list exists (web/src/data/holder-opens.json, data/cn/augment_items.py holder_opens()), its holders decide: the opening stays when they build the item 5+ points more than the champion's players without the augment and it wins no more than half a point under the item it replaces among them (both with 300+ games); it goes when they build it no more than a point over usual, or it wins a point under that item; in between, or without a list, a Projected opening (simulator only) gives way where the champion's real games clearly favour the item it was measured against (real lead past twice the combined standard error, the augmentRealGate bar). Lists name the item you buy, so a turned form is read as it (Muramana as Manamune). Of 999 openings, 510 have a list: holders back 216, contradict 213 (Corki with Juiced: Manamune 49% of holders vs 21% usual, so his Muramana opening stays). Zeri 12-24: Juiced's Projected Muramana replaced Runaan's Hurricane at the 2nd item (no Zeri x Juiced list; Runaan's +1.6 +- 0.14 vs Manamune -1.2 +- 1.06 on Zeri's real games). Nico's own calls stay, and a %-health item vs a team past its health breakpoint still opens where no list contradicts it (hpCounters: the champion's real lead averages over all teams). Until 2026-12-27 it opened there against a contradicting list too: Yasuo with Double Tap went back and forth between Blade of the Ruined King (simulator) and Rite of Ruin (his holders) five times before minute 5. Recorded games show no gain for Blade against high-health teams (-2.9 +- 2.2); 24 of 61,174 replayed moments change, too few to compare wins. Estimated where the simulator is the only evidence." },
  augmentRealGate: { source: "data", on: true, why: "Real games decide an augment's item adds, not how holders build (Nico 2026-12-10: 'For augment adds make sure data/sim back up instead of most popular'; card 2026-12-10, 'Real-games gate'). With the champion's own real lead per item (item-real-lead.json, as dataVeto; the archive's augment x item win shifts don't replicate between halves of the games, research/rule-audit/aug_win_shift.py, so the champion's lead is the real evidence until the simulator's augment shift joins it): (1) an item an augment moves to Next, by its holders' pull (augmentShift) or any rush (augmentRush, the simulator's and Upgrade augments' too), gives way when the item it moved ahead of is worth more (itemWorth: the item's real lead on the champion plus what the held augments add to it, augment-item-points.json); that sum prices the augment itself, so it needs no error bar and no exempt list. Replay of 65,852 archived buys by other players (2026-12-25): with this and four popularity rules gone (ownedDropLeast, mustCore, swapKeepsPulled, swapOwnAugment), players who bought the new pick won 4.9 +- 2.0 pts more than those who bought the old one; (2) an item a lean-in augment adds takes its core place without the holders' early bar (augmentItemsEarly) when it leads the planned next item that way; (3) kitFit's own-builds and damage-type lists give way to the real lead where the item has one (300+ games on the champion): not clearly below the champion's average item passes, clearly below fails; mana, Tear and ranged-only facts stay. Exempt: a build an augment switched to another style (Wooglet's Shen as an enchanter: the champion's real leads are mostly its usual style's games), converter style switches (converterItems, converterTiming: converterRealFlip has its own real check), an augment's confirmed pair item (Steel Your Heart -> Heartsteel), quests, Weapon of Destiny and items with no real row (Mayhem-only, augment-unlocked). Replay of 37,596 archived moments (research/rule-audit/aug_real_gate.py): players who bought the gate's pick won +11.7 +- 4.8 pts more than those who bought augmentItemsEarly's, +11.0 +- 8.8 vs augmentShift's, +10.6 +- 12 vs kitFit's." },
  dataVeto: { source: "data", on: true, why: "Real data first (Nico 2026-12-10: 'prioritize data until the simulator's gap closes more'). A counter or kit swap (not an augment's: those hang on the augment held, which the champion's overall win rates can't see) gives way when the champion's own real games clearly favour the planned item it would replace: its real win lead (AramHex, shrunk by games, plus the item's measured selection offset, because counters are bought into harder games; web/src/data/item-real-lead.json from research/calibration/real_lead.py) beats the swap's by more than DATA_VETO_MARGIN points plus twice their combined standard error. Items under 300 games on the champion have no say (the swap stands). Nico's Katarina game 2026-12-08: 'Vs high health' put Lord Dominik's (-5.0 on Katarina) in Terminus's place (+2.3)." },
  augmentSwapType: { source: "data", on: true, why: "An augment's item swap goes into the path only when its damage type fits the build being planned: an AD-only item stays out of a build whose finished items (owned and planned) are clearly AP (two or more AP-only legendaries, more than twice the AD-only ones), and the other way round; a tank build with one Blackfire Torch or Overlord's Bloodmail has no clear type, unless ADAPt or escAPADe converts one type into the other. It stays an option with no slot. The augment -> item patterns are measured on the champion's usual type, so a held augment that switched the build (holderStyle, augmentTypeSwitch) or owned items of the other type made them misfit: Ashe with Archmage and Dual Wield got Blade of the Ruined King and Kraken Slayer in place of Rabadon's and Cryptbloom, and with Upgrade Infinity Edge got Infinity Edge and Bloodthirster. Real games (AramHex 16.23 and 16.24, same holders): Archmage holders who build those items do 15 to 18 points worse than with their usual items on both patches, Eureka holders 6 to 7 points worse (research/top-champ-findings/2026-12-24/two-augments)." },
  swapsInPath: { source: "data", on: true, why: "A swap goes into the path itself, so Next and the parts to buy follow it: the item it clashes or substitutes with (or the last open one) drops out, and the swap takes the legendary slot its buyers usually buy it in (median slot in the archive's purchase timelines, all ten players: the champion's own players where they bought it 30+ times, else buyers on champions whose players mostly build the style this path follows where 10+ bought it, else all champions with 30+ buyers; Nico 2026-12-11, no all-champion generalization where the champion's own data is enough; 2026-12-13, Xayah: Kaenic Rookern's all-champion slot, 3rd, is its tank buyers', crit champions' buyers take it 6th; leave-one-out 0.939 slots off vs 0.923 with the style's, data/estimates/item_slots.py), the items between it and the dropped one shifting a place. Already past that slot, it is the next buy. A pen item penSecond placed and a converter item timed by the simulator (simConverterSlot, converterTiming) keep their slots: a swap that would land on or before them comes right after (Orianna with ADAPt keeps Manamune at the simulator's 3rd item when Hextech Gunblade's swap takes the 3rd by its buyers' slot). Nico asked for it 2026-11-28 (replace in the path, or push the rest back, whichever the reason supports)." },
  clashSwapPull: { source: "data", on: true, why: "An augment's swap that would replace a planned item of its own limit group (both Spellblade, say) is left out when your augments pull the planned item up too (EB-shrunk build pull >= 0.05) and pull the swap less than SHIFT_SWAP_MIN more: Ethereal Weapon raises both Lich Bane (+12.1 pts, z 15.9) and Dusk and Dawn (+8.7, z 10.7), so Gwen, Ekko and Teemo keep their own Dusk and Dawn. Only an item the champion's own builds list: an item a simulator opening put there (Xerath's projected Dusk and Dawn) still gives way (team frame: Lich Bane +3.0 on Xerath, +2.0 on Vladimir). Five-enemy fights agree (2026-12-07, team frame, 4 seeds x 1,000): with Ethereal, Dusk and Dawn over Lich Bane Kayle +2.7, Gwen +2.5, Teemo +1.4, Ekko +0.6 pts. Nico 2026-12-07 asked whether Dusk and Dawn beats Lich Bane with Ethereal Weapon, then chose 'Keep Dusk and Dawn on those 6' (card 'With Ethereal Weapon, keep Dusk and Dawn on on-hit champions instead of Lich Bane?', 2026-12-07 18:57Z), refining his 2026-11-29 verdict 'AP champions go Lich Bane' for champions whose own builds hold Dusk and Dawn." },
  swapCoreFallback: { source: "assumption", on: true, why: "Display rule, the same as swapLastSlot (Nico approved 2026-11-23). When the whole path is core (ownedReplan after an off-path buy), a lit swap (a proven counter, a kit swap or an augment's item) takes the last unbought item after Next, as swapLastSlot does for the last open slot. Before, it had no slot and the app, which shows only swaps with a slot, dropped it: Nico's Lux game 2026-12-06 (Blackfire bought first, so every item was core) never showed the Liandry's counter against four tanky enemies." },
  swapLastSlot: { source: "assumption", on: true, why: "A swap that clashes or substitutes with nothing replaces the last open slot. Display rule, Nico approved 2026-11-23." },
  clearLeadBar: { source: "data", on: true, why: "Next stays on the default path unless an alternative has a clear lead (Nico 2026-12-13: 'Maybe make items less reactive. Closer to default build unless noticeable advantage'). One bar, clearLead: the champion's own real games (itemScore) favour the alternative over the default item by more than CLEAR_LEAD_MARGIN (1) points plus twice their combined standard error, the same form as dataVeto. It applies where Next would leave the default path without a tested reason: a kit answer that passed no mechanism test (enemyAnswers, kitHealers, ccCounters, shieldReaver, vowPartner) replaces a planned item only with a clear lead and is an option under the path otherwise; an item that isn't built from a part you hold keeps Next only with a clear lead over the held part's item (heldPartSticky); and the app's Next list opens on the engine's Next unless the option above it has a reason this game or a clear lead. Proven counters (a mechanism test), passed breakpoints and augment swaps keep their own gates. Archive replay (119,450 moments, 13,460 player-games): moments with a kit swap 27,212 to 18,784; in the 5,640 moments where the bar changed Next, players who bought the bar's pick won 54.4% (320) vs 49.2% (1,385) for the dropped alternative, +5.2 +- 3.1 pts. Margin 1 rather than 0: of those, the dropped alternatives whose lead cleared two standard errors but not one point lost to the default's buyers too (+24.5 +- 9.6 pts, 95 vs 32 buyers); nearly all others had no lead at all (+3.3 +- 3.7). Nico's 54 archived app games: the list's top left the engine's Next 44.6% of the time before, 21.8% after, and named his actual next item 26.7% before, 37.4% after." },
  rushBeatsParts: { source: "assumption", on: true, why: "An item an augment you hold rushes (augmentRush: its real holders build it far more and earlier) keeps Next over the item a held part builds into (heldPartSticky), even when that item answers this game (a lit counter), which then comes right after it. Nico approved (card 2026-12-13, 'Augment item first'; Irelia with Steel Your Heart: Next named Blade of the Ruined King from held Vampiric Scepter and Dagger, lit vs high health, before Heartsteel). Archive (13,270 player-games): 99% of Steel Your Heart holders build Heartsteel and 91% buy it as their first legendary; holders who bought it 2nd won 40% (35) vs 54.6% (427) as 1st, confounded by when the augment came. Stranding a held part costs only on the first legendary (research/next-list-rebuild, strand_archive2.py)." },
  heldPartMost: { source: "data", on: true, why: "Of the unbought path items your held parts build into, Next names the one you hold the most gold of (the gold the shop would take off its price: each held item once, repeats included, at the highest recipe level it fits, as the Buy now box counts it), even when Next already names another item one of your parts builds into (heldPartSticky picked the first such item and stopped once Next used any held part). Nico's Ashe game 2026-12-24: holding B.F. Sword, Next said Infinity Edge; buying Cloak of Agility (also an Infinity Edge part, 1,900 of its gold held) flipped Next to Runaan's Hurricane (600 held through the Cloak). Archive timelines (all players, 25,751 finishes where held parts fed 2+ of the player's later legendaries with different gold): 96.3% finished the one they held the most gold of first. Ties keep heldPartSticky's order." },
  goldOverBoots: { source: "data", on: true, why: "Boots as Next give way to the path's next Legendary when the gold in hand finishes it (buyNow: its whole price less the parts you hold); the boots come right after (Nico 2026-12-24: 'if I back with enough gold for a legendary it should be compared to boots for best gold use; usually item order including boots is from average games where one may die more often'). Archive, all ten players, 1,451 games (research/hidden-issues/gold-in-hand): of 10,734 shop visits with gold for the next Legendary and no upgraded boots yet, 79% finished the Legendary, 19% bought both, 0.5% (50) bought only boots; win rate against the champion's average: Legendary -0.1 +- 0.5, both +1.1 +- 1.1, boots only +2.3 +- 7.1 (too few to say boots first is better). Gold for both: Legendary only +3.1 +- 1.5 vs both +1.2 +- 1.2; against the most crowd control (top quarter of enemy teams) +6.8 +- 3.0 vs +7.7 +- 2.6, slow champions +4.7 +- 2.5 vs +2.1 +- 2.1, so no case where boots first does better. The recorded games' app named boots in 118 of 745 such shop moments (Riven Gluttonous Greaves at 3,382 gold with Death's Dance at 3,300). Not boots a held augment calls for (augPulled)." },
  heldPartSticky: { source: "data", on: true, why: "Once you hold a part of an unbought item in the path, Next keeps naming that item first (Nico 2026-12-13: 'Stop changing item recommended if different component'). Of several, the one Next would reach first (else the best DeepScore on the champion). It gives way only to an item with a strong reason this game, the full-build swap's bar: a lit counter or answer for this game (situational), the passed pen breakpoint (penSecond), or an augment that calls for it, and only when the held part's item doesn't answer this game itself. Parts of boots and Tear of the Goddess (bought to stack) don't hold Next. Boots that are Next give way to it only when the held parts are worth 1,600+ gold (HELD_OVER_BOOTS; archive: 94% of players holding that much finish the item first, boots first did no better). At that much, and over 400 gold more than the item Next names uses (HELD_LEAD), the strong reasons, a clear lead and an augment's rush give way too: in 3,045 archive trips where one of them kept Next on another path item, 89% of players finished the held one and 1% the item Next named, and finishing it won about the same (+0.5 +- 3.1)." },
  heldOffPath: { source: "data", on: true, why: "An item you already hold 1,600+ gold of parts for (HELD_OVER_BOOTS) belongs in the path, like a finished item you own (ownedOffPath). Before, parts only counted once their item was on the path, so the path could drop an item you were in the middle of building, or never list it, and Next sent you to start another one (Sivir 2026-12-26: 2,175 of Infinity Edge's 3,500 gold in hand, and Next said Blade of the Ruined King). When the unbought item you hold the most gold of isn't in the path and uses over 400 gold more than any path item does (HELD_LEAD), it takes the last place still open; an item an augment, quest or converter calls for keeps its place, one that answers this game goes last, and of several equal ones the champion's most bought is taken. Archive, all players, shop trips with such an item: in 11,062 of them 94% finished it as their next legendary and under 1% the item Next named, which cost 1,900 gold more at the median; those who finished it won about as often as those who didn't (+0.1 +- 2.0). With a smaller lead the same parts build both (a Tear and a Giant's Belt: Winter's Approach or Heartsteel), 23% of the players who finished either one chose the planned item, against under 1% above that, and they didn't win less, so the plan stays. It must be on the champion's own list in 2%+ of its games: players who finished a rarer one won less (-12.0 +- 5.6 points, 234 vs 86)." },
  fullBuildSwap: { source: "data", on: true, why: "With every path item bought (Nico 2026-12-13: 'See if app can recommend item changes even after full build'), a proven counter this game lights (provenCounters: MR vs magic-heavy teams, armor vs auto attackers) still takes an owned item's place, as the best answer to that threat that fits the build (Nico 2026-12-13: 'make sure items being recommended actually synergize/make sense with current build/items'): among the legendaries with the threat's stat (MR, armor), the one the champion's own real games score highest (itemScore) of the build's own damage type, switching from the card's answer only on a clear lead (clearLead) (a damage build takes no legendary answer of neither type; a build of neither type takes neither), never in place of an item that already has that stat, no mana on a manaless champion, never a role pair of an owned item; Xayah vs 73% magic gets Mercury's Treads for her Greaves: Mercurial Scimitar's 0.8-pt lead over Kaenic Rookern isn't a clear one. It replaces the owned item it can't be held with or substitutes for, else the enemy answer's card item, else boots for boots, else the owned legendary the champion's own real games score lowest (itemScore; until 1.4.173 the last one of the path, which sold Ahri's only magic penetration and Mordekaiser's Rabadon's Deathcap for Liandry's Torment. 5,249 archived full builds, within champion and at the same gold lead: each point on the weakest item's score goes with +0.77 +- 0.69 win points and +0.32 +- 0.15 points of the team's damage; counterLast still judges the last item to buy). Never an item that grows while held, one a held augment or quest calls for, one that answers this game itself, the build's only penetration item (2,467 archived full builds holding a counter: those that also kept one did +1.9 +- 0.9 points more of the team's damage at the same weakest item, +1.5 +- 1.2 at the same stats; wins +1.4 +- 4.0), the team's only anti-heal against 2+ healers (3,339 full builds with no ally anti-heal: holding it as the lowest-scoring item +1.1 +- 5.1 wins against other items, not the -1.6 its score says; with an ally's -7.9 +- 7.8 of 1,235, so then it can go), or boots for a legendary (archive: selling boots late -2.6 +- 2.4). The champion's real games must not clearly favour the owned item (dataVeto). Next names it and the sell tip fires once its 70% sell value plus your gold buys it whole (no parts: that would drop the owned item's stats for a part). Replay of 12,917 archived full-build moments (3,252 players, research/full-build-swaps): it fires for 41% of players; the 16 who made that swap won +14 +- 12 pts vs their champion's average, other late swaps -6 +- 3 (the card's own answer instead: 15, +21 +- 12). A late swap to an item with a higher real lead alone, with no threat, is not supported: those swaps did -8.6 +- 6.2 vs -8.1 +- 4.6 for lower-lead ones (222 swaps), so the rule needs a lit proven threat even when gold is plentiful. Kit answers (anti-heal, Serpent's Fang) and augment items stay off once the build is done: their followers did -7 +- 25 and -15 +- 10." },
  answersOwned: { source: "data", on: true, why: "fullBuildSwap keeps an owned item that answers this game (a situational item whose situation holds), also when the counter can't be held with it. The list of situational items leaves out what you own, so that check never saw an owned item: the app offered Serpent's Fang against shields as the sixth item and, once bought, said to sell it for Death's Dance or Maw of Malmortius (80 of 1,634 such offers in 16,000 archived moments; 12 left with this rule). 5,751 archived finished builds: with an answer as the lowest-scored item (605, 1.8 points under the next one) players won +1.4 +- 4.3 points against an ordinary lowest item as good as that next one, so no sign that holding it costs anything; too few make the sale itself to compare (2 of 141 players)." },
  counterLast: { source: "data", on: true, why: "With one item to go, a proven counter that fullBuildSwap would sell that item for as soon as it's bought is named instead of it (Nico 2026-12-22, card: 'Name the counter directly'; his Akali game: Lich Bane, then at once 'sell Lich Bane for Zhonya's Hourglass'). 100 of 3,497 archived moments with five finished items; the resale loses 900 gold at the median, worth about 0.4 win-rate points per fight as Stat Bonuses against 1.7 for a finished item (simulator values, estimated). Nico the same day: 'sometimes early/mid game power is important': so in the shop with the gold to finish the planned item but not the counter, the planned item stays. In simulated timings of those 100 moments that is never worse than before (+0.2 points on average). Win rates can't tell (20 counter builders there, noise)." },
  shopTips: { source: "assumption", on: true, why: "Sell tip at 6 full slots (Stat Bonus takes none; not when you hold a part of the next item): a starter or stray part first, then a finished item off the path; buy-now names the priciest affordable part. Nico approved 2026-11-23." },
  partPick: { source: "data", on: true, why: "Short of the next item on death, which of its parts to buy (Nico 2026-12-05: 'Not sure if app tells what components to buy if full item can't be purchased on death ... data if possible, simulator, and utility (unique items often should be priority but not always)'; he chose the full rule). Before, the priciest affordable part: real players buy that one 80% of the time, the rest mostly a part with a passive or anti-heal first (archive timelines, 45,252 part buys: Sheen first toward Trinity Force 59%, Oblivion Orb toward Morellonomicon 85%, Executioner's Calling toward Mortal Reminder 74%), and the app said nothing in 27% of part buys, when no direct part was affordable. Now any part of the recipe you don't own (a part's own parts too, priced less what you hold of it): an anti-heal part first when 2+ enemies heal a lot and no ally applies anti-heal steadily (the counterInCore test); then the simulator's order for the champion (data/part-ranks.json, research/death-shopping/part_ranks.py: each part added to the card items before it, at the level players finish that many items, role-weighted five-enemy fights), parts within its noise keeping the order real players buy them in; else the price. Gold left after the first buys a second part. Estimated." },
  // No evidence either way: off until a test passes (Nico 2026-11-23, apply defaults).
  upgradeNext: { source: "assumption", on: false, why: "'Upgrade X' means buy X next. Off: augmentShift moves items by how much earlier holders really buy them." },
  augmentItemLead: { source: "data", on: true, why: "An augment's item is chosen by the champion's real games, not by how often holders build it (Nico 2026-12-10: 'For augment adds make sure data/sim back up instead of most popular'; 2026-12-14 Next-list rebuild). Where an augment has several measured items (augmentItems: Ethereal Weapon -> Nashor's Tooth, Lich Bane, Blade of the Ruined King, Dusk and Dawn; Dual Wield, Double Tap, Overflow, Armored Impact, Steel Your Heart) or a converter several passing items (converterItems), the most-built one (or the list's first) gives way to another that passes the same checks when it has a clear real lead over it on this champion (clearLead: CLEAR_LEAD_MARGIN plus twice the combined error, 300+ games each); the best-scored of those. No lead or too few games: as before." },
  augmentItemsOwn: { source: "data", on: true, why: "An item an augment brings in (augmentItems, augmentShift) must be one this champion's own players build (bought: 1,000+ games and 0.5%+ of its games, the ownStyleBuild bar). The augment -> item patterns are measured over all champions, so First-Aid Kit put Ardent Censer and Moonstone into Annie (130 and 210 games, 0.1%), Diana and Shyvana (none) and Windspeaker's Blessing put Moonstone and Dawncore into Mordekaiser (31 and 63). Nico 2026-11-30: 'The tag-only flips don't look right either.' Upgrade augments and the owner's picks are unaffected." },
  augmentCloseCall: { source: "data", on: true, why: "With an augment held, a close call between two items goes to the one that does better with that augment in real games (Nico 2026-12-22 on Tooth Fairy: survival items 'sounds right'; built as one general rule, no augment or item named). augment-item-points.json: per augment and item, the points the item wins above or below its usual on the same champion, the augment's own lift taken out, pooled over champions, and the champion's own row first where its games say something else (since 2026-12-24: about half of what an augment does to an item is the champion's own, and it repeats on the next patch; held-out 463 swaps scored instead of 277, +2.2 points a swap, better in 87%) (data/cn/augment_item_points.py). A planned legendary you haven't bought gives way when another item's gain over it with the held augments beats its real lead (itemScore) by more than AUGMENT_CLOSE_MARGIN points plus twice the combined standard error, the clearLead form (0.5 since 2026-12-25, 1 before; numbers below). The other item must be on the champion's own list in 2%+ of its games, fit the kit, be of the same damage type and usually be bought within one slot of the planned one. Must-have items, items an augment or quest put in the path, every item of a held quest's set (Sett with Ultra Hydra lost the Titanic Hydra his own build already had, 2026-12-24), an item you hold a part of, and a build an augment switched to another style stay, but a held part the other item is built from too doesn't count (Wukong with Ultra Hydra lost his swapped-in Endless Hunger on buying its Caulfield's Warhammer, 2026-12-25). An item that would itself switch the build once bought (nicheIntent: it is on the list of another style of the champion's own that a held augment points to) is left out: Bard with Windspeaker's Blessing was told Moonstone Renewer first on his AP path, and buying it turned the build into his enchanter one (interaction sweep 2026-12-23). Held-out (points from 16.23, the engine's own swaps scored on 16.24): +2.9 [2.5, 3.5] points, better on 91% of 232 swaps; the same on champions left out of the points; 35 augments pass, 9 unclear, 0 fail. Boots take the same test since 2026-12-25 (Nico 2026-12-24: 'yes, please build the boots change', then 'remember not to make specific rules'), on boots' own points and real leads (boots, bootsOwn; pairs bought in 2%+ of the champion's games) while you own no finished pair. Boots results mix every way a champion is built: Ashe's Ionian Boots do well with ADAPt because her caster players buy them, Malphite's Mercury's with Lich Brain because his tanks do. So Mercury's Treads and Plated Steelcaps, which only add a resist, trade on any champion; any other pair only on a champion whose players build one way (oneBuild) and only on the champion's own games with that augment. When the enemy team lights the planned pair as its answer, it stays. One bar for both: at 0.5, 1,398 item swaps scored on the next patch gain +1.73 (81% better) and 44 boots swaps +2.58 (all better); at 1, 570 item swaps +2.28 (86%); at 0, items +1.06 (74%) and 98 boots swaps +2.21 (94%). Recorded games have too few buyers to tell the bars apart (268 buys, -1.0 +- 6.5) (research/synergy-scan/README.md)." },
  augmentShift: { source: "data", on: true, why: "Every augment pulls items earlier/later and in/out of the build by how players who took it really build, vs the same champion's players without it (10-player archive lobbies, EB-shrunk so thin pairs barely move; data/augment-item-shift.json). Nico 2026-11-24: all augments change build and order." },
  augmentReplan: { source: "assumption", on: false, why: "Other augments switch the build style (style tags, the other 3-vote build changers, the class-wide fallback build). Off until measured like Draw Your Sword -> Death's Dance." },
  shieldReaver: { source: "assumption", on: true, why: "Against shields, the champion's own 'Vs shields' item (Serpent's Fang: Shield Reaver cuts shields gained by 50% melee / 35% ranged) is a real swap, not a hover pointer, even when the game is going well: when an enemy has Big Brain or Don't Change the Channel, the headliner is La Ilusion (candles shield whoever picks them up), or 2+ enemies shield: champions that shield a lot (simulator shield per fight on their usual build, top fifth; match data has no shield stat; Riot's Enchanter class only for a champion not measured yet or whose kit shield the simulator doesn't produce yet; archive: Serpent's Fang buyers lose nothing where this fires (49.3 vs 49.3) and 4.9 pts where it doesn't, the class count split them the other way; Nico 2026-12-11, no class generalizations) or owners of shield items. Nico 2026-12-05: 'even if winning it should be taken against shields. Particularly great against big brain by nearly negating augment entirely when applied, or la ilusion'. His call: the counter tests found no clear effect from anti-shield items in normal games (no measure of shield damage absorbed), so this is estimated. Only champions whose own players build a 'Vs shields' item get one. Nico decides (he asked for it)." },
  apShieldNote: { source: "assumption", on: true, why: "An AP build sees Serpent's Fang as an option, never a swap, when 4+ enemies shield (champions that shield a lot, a shield item, or a shield augment, the shieldReaver count) or the headliner is La Ilusion, and no teammate has it (Nico 2026-12-23: 'Serpents fang might still be useful on ap champs against heavy shielding that no teammates can/will build serpents'; Nico approved on the card 'Show it as a note'). The planned item stays Next. The build is judged by its items (2+ AP legendaries and more AP than AD ones on the path), not the champion's class. Projected: in 5v5 simulations on 40 AP champions, Serpent's Fang instead of the 4th legendary is worth -0.9 +- 0.3 win-rate points against typical teams, -0.4 +- 0.4 against three enemies who shield their allies and +0.3 +- 0.3 against four or five shielding enemies, for about 20% of the buyer's own damage. Real games lean the same way but are too few (3+ shielding enemies and no teammate with it: 9 of 11 AP builds with it won). La Ilusion wasn't simulated: estimated from its candles (headlinerSwap)." },
  headlinerSwap: { source: "assumption", on: true, why: "La Ilusion's anti-shield item (shieldReaver) is the first swap of the game, past dataVeto and clearLeadBar (Nico 2026-12-13: 'Serpent not recommended la illusion'; 2026-12-05: 'even if winning it should be taken against shields. Particularly great against big brain ... or la ilusion'). Those two bars read the champion's real games, and real games carry no trace of the headliner (no augment id or mutator in match data, checked 2026-12-13 on 1,355 archive games), so they can't speak for a La Ilusion game. Estimated from the headliner's own numbers (research/headliners #13): about 7,500 candle shield a minute per team at 14:00, of which Serpent's Fang cuts about 1,470 a minute (melee; 35% instead of 50% ranged) against a median 1,840 damage a minute per player. Only champions whose own players build a Shield Reaver item (2%+ of games, the build's damage type: dataCounters). Estimated; Nico decides (he asked for it)." },
  shieldAugments: { source: "assumption", on: true, why: "An enemy with Big Brain, Don't Change the Channel or Escape Plan (Nico 2026-12-07: 'Escape plan on enemy (or multiple) should also consider serpents fang'; 5v5 simulator: an enemy's Escape Plan is worth +6 to +11 pts to their team, Serpent's Fang wins back about +1, a second holder adds nothing; the archive is neutral, -2.1 vs -2.4 pts, n 50; the reason line counts the holders) lights the champion's own 'Vs shields' items (Serpent's Fang: Shield Reaver cuts shields gained by 50% melee / 35% ranged and the current shield on the first hit; wiki Module:ItemData 2026-11-28). Nico approved 2026-11-25 (he asked for it); estimated: the archive can't confirm it (Serpent's builders vs an enemy Big Brain: win -22 +/- 15 pts, n 26). Needs the app to pass enemy augments." },
  counterInCore: { source: "assumption", on: true, why: "An item an augment you took calls for, that its holders don't build earlier (augmentItemsEarly would hold it until the core is done), keeps its core place when it also answers this game: an armor item vs 2+ marksmen (the proven armor counter, research/counter-items: -7 +- 3 pts physical share taken), or an anti-heal item vs 2+ enemies who heal a lot (healerCount: a sustain item, or with kitHealers a champion whose kit heals a lot) when no ally already applies anti-heal often (allies' items from the app; unknown counts as none; an ally's Thornmail or Bramble Vest doesn't count, since it wounds only enemies who attack its holder: Nico 2026-12-04, 'if ally has anti-heal, it may still be worth getting if they can't apply it frequently/consistently'). Nico approved 2026-11-30 (flag 34, Armored Impact's Thornmail): 'Wherever makes sense. Consider its armor gain compared to other items and projected healing reduced considering enemy team and whether allies have anti-heal items already.' The anti-heal half is his call: the '2+ healers' count showed no effect in the counter tests (countTriggers), which measured damage taken, not healing. Estimated." },
  dctcStrength: { source: "data", on: true, why: "An enemy's Don't Change the Channel lights 'Vs shields' (shieldAugments) only on champions whose channel shield is strong: 1,000+ shield per fight in the simulator (usual build, five enemies) and AramHex holders not doing worse than the champion's average (Aurelion Sol 1,705 per fight, +4.3 pts on 720k games; Nunu; Rammus). Xerath, Katarina, Vladimir and Sion shield a lot in the simulator but their holders win less, so they no longer light it. Nico 2026-12-06: 'serpents fang also considers don't change the channel along with effectiveness on champ using it (asol extremely powerful with q not ending)'. In 5v5 the simulator has an enemy Aurelion Sol's channel shield worth +4 pts to his team; Serpent's Fang wins back only about +0.6 of them (Zed, Draven; within noise), so it stays a pointer, not a swap. research/augment-interactions/dctc_strength.py -> web/src/data/dctc-strength.json. Estimated." },
  kitHealers: { source: "assumption", on: true, why: "An enemy counts as a healer when they own a sustain item or their champion heals a lot by itself: median healing per minute in the owner archive (Match-v5 totalHeal, allies included) in the top fifth of champions (708+ per minute, 36 of 172: Sylas, Illaoi, Vladimir, Aatrox, Soraka...; research/antiheal/heal_profile.py -> web/src/data/heal-profile.json). With 2+ healers and no ally applying anti-heal often (an ally's Thornmail or Bramble Vest doesn't count, as counterInCore), the champion's own 'Vs healing' item becomes a real swap, and anti-heal parts go first on death (partPick). Nico decides (2026-12-06): 'Morgana build wasn't recommending anti-heal. Even though enemies technically didn't have specific healing augments, Sylas was frequently casting w with high ap to heal and illaoi was too'. The '2+ healers' count showed no effect in the counter tests (countTriggers), which measured damage taken, not healing. Estimated." },
  duoCover: { source: "data", on: true, why: "A teammate the owner plays with often counts as bringing anti-heal when their own games say they usually do on that champion (allies[].antiHealSoon, 50%+): Grievous Wounds doesn't stack, so a second source adds little, and the 'Vs healing' swap (kitHealers), the anti-heal core place (counterInCore) and the anti-heal part first on death (partPick) give way to it, as they do to an ally's anti-heal already bought. The app reads the chance from the owner's own archive on his PC (apps/desktop/tools/partner_habits.py, never published): champion base rate among everyone else, the teammate's champion-matched offset, then their own games on that champion. Held out (later half of 1,267 games, research/enemy-spikes): the two most frequent partners bring non-reactive anti-heal about 17 pts more often than others on the same champions; log loss 0.67 -> 0.49 and 0.57 -> 0.45; at 50%+ predicted, 67% actually built it (54 games). Nico 2026-12-10 approved duo-aware advice ('pick augments and items that work with your regular duo's champion and build')." },
  countTriggers: { source: "assumption", on: false, why: "'2+ enemies' counts (tanks, burst, crit, healers, enchanters), 3+ Catcher/Vanguard, physical or mixed damage lean. Tested: no effect in the counter tests; stays off." },
  firstBuys: { source: "game data", on: true, why: "Items that grow while you hold them (item text: Heartsteel, Yun Tal, Rod of Ages, Hubris) go first while you have no legendary: each minute held earlier is more value. The archive agrees (82-93% of their buyers make each one their first legendary, item_slots.json). Nico 2026-11-27: Briar's Hubris shown 4th; find the reason, not a per-item list." },
  lateBuys: { source: "game data", on: true, why: "Items with % armor or magic penetration (item text: Void Staff, Cryptbloom, Lord Dominik's, Mortal Reminder, Serylda's, Terminus), and resist shred where the archive agrees it comes late (Bloodletter's; Nico 2026-11-28), wait until two legendaries are finished, unless an augment rule timed them (only \"players who take the augment buy it earlier\" doesn't count: penSecond still times it by the enemy's resists now, Nico 2026-12-04: \"void staff and ldr were recommended early or against teams with little resistances\"): penetration multiplies damage you already deal against resist the enemy has already built. Archive: 1-10% of buyers take them 1st or 2nd, and within a slot players take them earlier when enemies have more resist (z +1.7 to +5.9) and when they have more damage (Void Staff z +3.0, Lord Dominik's +3.4). AramHex cores put them 3rd. Against an unusually tanky team, breakpoints lights them as an option. Nico 2026-11-27: Shaco's Void Staff 2nd; find the reason, not a per-item list." },
  penSecond: { source: "assumption", on: true, why: "A pen or shred item in the path takes the legendary slot the simulator clearly favours this game (Nico 2026-11-28: not only 2nd, 1st or 3rd depending on the game). Per champion and slot (1st to 6th; Nico 2026-11-28 'What about 5th and 6th?'; the planned 4th to 6th are the champion's most built other items of that damage type), the enemy resist from which it beats the core's planned item of the same damage type there (research/item-timing/pen_breakpoints.py, fixed dummy at the archive's median state per decision; a slot counts only when the item loses at that slot's typical resist, MR 36/44/54/64/73/82, armor 30/53/76/98/118/133). This game's resist at a slot = that slot's typical times how tanky the enemy is now (enemyStats: its resist over the rest of the game, over usual). Earlier than its place: the earliest slot it wins, only vs a team tankier than usual (the breakpoints cut). Later: when it loses where it is and wins at a later slot. Clear slot breakpoints (1st to 6th): Void Staff 43/36/23/19/14/4, Cryptbloom 38/39/23/6/9/2, Bloodletter's 0/2/0/3/1/1, Lord Dominik's 11/9/3/3/3/0, Mortal Reminder 10/8/7/4/4/1, Serylda's 8/5/9/5/1/0, Terminus 10/8/3/4/2/0, Black Cleaver 5/5/2/1/1/0. It never leaves the build: a pen item losing at every later slot keeps its place (the data's). An item that grows while held still goes first. Archive: within a slot players buy pen earlier vs more enemy resist (z +1.7 to +5.9), the same direction; they almost never buy it 1st or 2nd, so the slot itself is estimated. Nico approved 2026-11-27 (he chose it on the card)." },
  boughtFirst: { source: "game data", on: true, why: "The path shows what you bought first, in inventory order, then the rest in Next's order, so an item bought early shows where you bought it (Nico 2026-11-27)." },
  augmentPen: { source: "game data", on: true, why: "Flat penetration your augments add counts in penSecond (Nico 2026-12-13, Qiyana with Tooth Fairy at 160 lethality: 'ldr wasn't recommended against multiple warden mail but tooth fairy gave 160 flat lethality so that might be why'): the live lethality and flat magic penetration (the app's stat sheet) less what your items' own stat lines give is cut from the enemy resist a pen item has to beat, so a % pen item moves later when flat pen already covers the enemy's armor. Stat math (pen applies % first, then flat; using resist minus flat pen slightly understates a % item's gain, so it errs toward keeping the planned item). Real lobbies agree in direction: Tooth Fairy holders build Lord Dominik's 2% less (augment-item-shift.json, z -1.8). Needs the app to send the two stats; older apps send none and nothing changes." },
  healAugments: { source: "data", on: true, why: "An enemy's healing augments count toward kitHealers (Nico 2026-12-13: 'Ahri game didn't recommend ... oblivion orb against still here'): the champion's usual healing per minute (heal-profile.json) times each held augment's lift reaches the healer cut. Lifts from the owner archive (research/antiheal/heal_augments.py -> heal-augments.json): holders' healing per minute over their champion's median, augments with 20+ holders that raise it clearly (one-sided z, Benjamini-Hochberg q 0.05 over 284 augments, both halves of the games agree): 53 augments, Vampirism x2.2, Warlock Juicebox x2.0, Goredrink x1.5, Still Here x1.5 (178 holders), Soul Siphon x1.4... A lift measures how much more holders heal, whatever the cause, which is what anti-heal answers. Needs the app to read enemy augments (Tab)." },
  tearEarly: { source: "data", on: true, why: "While no legendary is finished, a champion whose path has a Tear item (Manamune, Archangel's Staff, Winter's Approach) 2nd or 3rd buys Tear of the Goddess first, on any shop visit with the gold, so it stacks mana before the item is built (Nico 2026-12-13: 'Make sure things like tear are recommended early to stack if things like manamune built later'). Archive (PC lobbies, 1,355 games, purchase timelines; research/tear-timing): of 1,564 players who finished a Tear item as their 2nd+ legendary, 76% bought the Tear before their 1st legendary (median minute 0.5) and won +6.5 +- 3.3 pts more than those who bought it later (within champion x item; halves +2.3 +- 5.0 and +8.5 +- 4.6, same sign; the late buyers may include mid-game replans, so it is an upper bound). By the item's slot: 2nd +3.2 +- 6.4, 3rd +8.4 +- 6.7, 4th-6th -2.2 +- 6.0, so a Tear item 4th or later gets no early Tear. Not on a champion without mana, not when a Tear or Tear item is held." },
  stackingFirst: { source: "assumption", on: false, why: "Stacking items first while no legendary is finished. Tested: +1.2 ± 1.7 pts, not shown; stays off." },
  attackSpeedNudge: { source: "assumption", on: false, why: "Attack-speed items move back from 4.5 attack speed. Off: 451 archive frames show attack speed above 5.0 (up to 11.7); Nico: the cap may be 99." },
  selfHealWeight: { source: "assumption", on: false, why: "Count self-healers more for Vs healing. Off until tested." },
  wikiModifiers: { source: "assumption", on: false, why: "Weight enemies by the wiki's Mayhem healing/shielding modifiers. Off until tested." },
  itemDamageMix: { source: "assumption", on: false, why: "Enemy damage lean pulled toward their AP/AD items. Off until tested: the lean is the champions' own." },
  resistAugmentSwaps: { source: "kit rule", on: true, why: "Fortified (+25% bonus armor), Mystic Guard (+25% bonus MR) and Steadfaster Presence (+16-32% bonus resists) multiply resist items (26.23 patch notes), so a lit armor/MR swap of that kind comes first. Nico 2026-11-24: kit rules on unless data contradicts (no archive data on these 26.23 augments yet)." },
  // Removed: % penetration when 2+ enemies stack the resist failed its test (the gain is smaller when they stack).
};

// ---------------------------------------------------------------------------------------------------------------
// Data shapes (the site's public files)

export type Named = {
  name: string;
  icon: string | null;
  deepScore?: number | null;
  /** Later-slot items: inside the 95% win-rate band of the slot's best item (a near-tie, site lib/quick-build.ts). */
  tie?: boolean;
};
export type Situational = Named & { when?: string; why?: string; augments?: number[]; replaces?: Named };
export type OverlayChamp = {
  id: string;
  name?: string;
  skills?: string[];
  /** Q, W, E, R max ranks when not 5/5/5/3 (site lib/skill-orders.ts skillRanks): Udyr's R ranks like a basic ability. */
  ranks?: number[];
  items?: Named[];
  rest?: Named[];
  full?: Named[];
  later?: Named[];
  laterSlots?: { slot: number; items: Named[] }[];
  situational?: Situational[];
  swaps?: { augment: Named; item: Named }[];
  destiny?: Named | null;
  /** The Weapon of Destiny pick's item id when it is the holders' own best (DeepScore, MIN_GAMES real games; site
   *  lib/weapon-of-destiny.ts): destinySwitch follows it to the champion's build of its damage type. */
  destinyReal?: number;
  /** destinyBound: each Weapon's real lift as this champion's Weapon over its Weapon of Destiny average, in points. */
  destinyLift?: Record<string, number>;
  /** Weapon of Destiny options the simulator weighs against the enemy team (site lib/weapon-of-destiny.ts, estimated):
   *  `magic` is the usual enemy damage share that's magic (enemyMagic's scale), each option's `gain` its simulated
   *  gain vs usual enemies (% of the role outcome) and `shift` its change at each full tested enemy shift. */
  destinySim?: { magic: number; options: { item: Named; gain: number; shift?: Partial<Record<DestinyShift, number>> }[] };
  /** AP Ashe with Archmage (site lib/archmage-route.ts): the haste route per set of loop augments taken with it. */
  archmage?: {
    augment: number;
    style: string;
    skills: string[];
    routes: { with: number[]; eRank: number; need: number | null; reach: boolean; items: Named[]; routeLen: number }[];
  };
  /** Skill max orders once an augment is taken (site lib/augment-skills.ts). */
  augmentSkills?: { augment: number; skills: string[] }[];
  /** Points into one ability before following `skills` (site lib/augment-skills.ts CHAMPION_SPLITS, Nico's pick). */
  skillSplit?: { first: string; points: number; weak?: boolean };
  /** The start once an augment is taken first (site lib/quick-build.ts augmentStarts), estimated. */
  augmentStarts?: { augment: number; start: Named[]; toward?: number }[];
  /** Starts above the starting gold, best first, with their cost (site lib/quick-build.ts richStarts). */
  richStarts?: { start: Named[]; cost: number }[];
  start?: Named[];
  /** Share of the champion's typed legendary buys that are AP and AD (site lib/champion-page.ts typeShare). */
  typeShare?: { ap: number; ad: number };
  /** The champion's own legendaries with 1,000+ games: [item id, games], most bought first (site lib/champion-page.ts bought). */
  bought?: [number, number][];
  /** Legendaries under 2% of the champion's games (quick-build rareItems): dataCounters never picks one. */
  rareItems?: number[];
  /** The champion's own single-item rows' DeepScores, by item id (quick-build itemScores): dataCounters picks only listed items. */
  itemScores?: Record<string, number>;
  /** Share of all the champion's legendary buys that are crit items (site lib/champion-page.ts critShare). */
  critShare?: number;
  /** Share of the champion's styled legendary buys per build style (site lib/champion-page.ts styleShare). */
  styleShare?: Record<string, number>;
  /** Build styles, best DeepScore first; nearBest: its win rate's 95% range overlaps the best's (Feeling lucky). */
  builds?: (Partial<OverlayChamp> & { style: string; share: number; deepScore?: number; nearBest?: boolean })[];
};
/** why-best.json (lib/why-best.ts) */
export type WhyData = {
  /** alias -> item id -> share of the champion's games ending with it (only items at 50% or more) */
  follow: Record<string, Record<string, number>>;
  /** item id -> the kit trait that explains its fit */
  kit: Record<string, "physical" | "carry" | "tank" | "melee">;
  /** alias -> which side of each trait the champion is on */
  traits: Record<string, { physical: boolean; tank: boolean; melee: boolean }>;
};
/** mechanism-profiles.json: per item, the change per metric and its z score (estimated). */
export type Profiles = { items: Record<string, Record<string, { change: number; z: number }>> };
/** augment-picks.json */
export type Picks = {
  augments: Record<string, [string, string]>;
  /** alias -> [id, ranking score, DeepScore, estimated?, standard error of the win rate in win-rate points (-1 when
   *  unknown), pick rate on the champion, standard error of the ranking score itself in win-rate points (the shrunk
   *  lead's; -1 when unknown, absent in older data)] */
  champions: Record<string, [number, number, number?, number?, number?, number?, number?][]>;
  pairs: Record<string, [number, number, number][]>;
  styles: Record<string, string[]>;
  /** alias -> builds by style: [style, share, boots, core, later, augments that switch to it (niche builds only)] */
  builds?: Record<string, [string, number, number[], number[], number[], number[]?][]>;
};
/** damage-types.json */
export type Kinds = {
  champions: Record<string, number>;
  items: Record<string, string[]>;
  boots: number[];
  recipes: Record<string, [string, number, number[]]>;
  /** The shop's sell price where it isn't 70% of the cost (Doran's items, Dark Seal, Guardian Angel: 40%). */
  sells?: Record<string, number>;
  limits?: number[][];
  /** Limit groups an augment lifts (Icathia's Fall: two Immolate items; Ultra Hydra: the Hydras): enforced unless taken. */
  liftedLimits?: { items: number[]; by: number[]; lift?: number[] }[];
  substitutes?: number[][];
  /** Champions that don't use mana (Data Dragon partype). */
  manaless?: string[];
  /** Item id -> [lethality, flat magic penetration] from its own stats (penSecond's augment pen). */
  flatPen?: Record<string, [number, number]>;
  /** Melee champions (Data Dragon base attack range). */
  melee?: string[];
  /** Each champion's average share of its team's damage to champions (vowPartner). */
  dealt?: Record<string, number>;
};
/** team-fit.json */
export type Fit = { champions: Record<string, [number, string[]]> };
export type Enemy = { champ: string; items: number[]; /** Champion level, when the app reads it (breakpoints). */ level?: number;
  /** Augments the app has seen this enemy take, when it reads them (shieldAugments). */ augments?: number[] };
export type GameState = {
  champ: string;
  /** Item ids as the game reports them, in inventory slot order (slots 1-6, then the trinket) where the app sorts them. */
  items: number[];
  /** Augments on offer right now (the cards on screen). */
  offer?: number[];
  /** Your teammates: champion and level (for Ornn's Masterwork upgrades). */
  /** items: what each ally holds, when the app reads it (Live Client Data lists every player's items); counterInCore
   *  uses it to skip anti-heal an ally already brings. */
  allies?: { champ: string; level: number; items?: number[]; /** Chance (0-1) this teammate brings anti-heal that
   *  isn't reactive this game, from their own past games with the owner (duoCover; owner app only). */ antiHealSoon?: number }[];
  enemies?: Enemy[];
  level?: number;
  /** Skill points in Q, W, E, R. */
  skills?: number[];
  gold?: number;
  /** Elixirs running now (item ids; the app tracks them): fullBuildShop doesn't offer one again. */
  elixirs?: number[];
  dead?: boolean;
  /** Seconds since the game started. */
  t?: number;
  /** [crit chance (0 to 1), attack speed, ability haste, lethality, flat magic penetration] as the live game reports
   *  them, when the app reads them (the last two since 2026-12-13; older apps send three). */
  stats?: number[];
  /** Crit chance from Stat Anvil shards (0 to 1), already part of stats[0]: critCapAhead looks ahead with it as with
   *  a crit augment (the site's crit picker on champion pages). */
  anvilCrit?: number;
  /** This game's headliner, once the app knows it ("La Ilusion", "Cafe Cuties"...). */
  headliner?: string;
};

// ---------------------------------------------------------------------------------------------------------------
// Small helpers

/** The champion's key in a data file, whatever its capitals (the game says "FiddleSticks"). */
export const keyIn = (obj: object | undefined | null, champ: string | undefined) =>
  obj && champ ? Object.keys(obj).find((k) => k.toLowerCase() === champ.toLowerCase()) : undefined;
// Icons whose file is another mode's copy of the item (the client shares one image across ids): the id the game
// reports. The Collector's icon is 667666 while the game reports 6676; Overlord's Bloodmail shows Arena's 447111
// (base 7111, not 2501), so an owned Bloodmail stayed Next (PC replay, Dr. Mundo 2026-08-09).
const ICON_ID: Record<number, number> = { 667666: 6676, 447111: 2501, 663060: 3131, 667109: 6035, 447104: 4402, 773348: 3364 };
/** The base item id of an item icon (Mayhem copies 223031 -> 3031). */
export const itemId = (icon: string | null | undefined) => {
  const n = Number((String(icon ?? "").match(/(\d+)\.png$/) ?? [])[1]);
  return ICON_ID[n] ?? n % 10000;
};
const base = (id: number) => id % 10000;
/** Items that turn into another in your inventory (Riot item.json "specialRecipe", 16.23.1: map 12 and Mayhem's 77xxxx
 *  copies): the transformed id -> the item you bought. Seraph's Embrace counts as owning Archangel's Staff, so the
 *  path doesn't get stuck asking for an item you already have (Nico 2026-11-25). */
export const TRANSFORMED_FROM: Record<number, number> = { 3040: 3003, 3042: 3004, 3121: 3119, 2530: 2526, 3160: 3154 };
/** The id an inventory item counts as for "do you own it": the base id, a transformed item as its source. */
export const ownedId = (id: number) => TRANSFORMED_FROM[base(id)] ?? base(id);
/** Tear of the Goddess: the items built from it (and their turned forms) stack with mana spent. */
export const TEAR_OF_THE_GODDESS = 3070;
const TRANSFORMED_NAMES: Record<number, string> = { 3040: "Seraph's Embrace", 3042: "Muramana", 3121: "Fimbulwinter", 2530: "Diadem of Songs", 3160: "Feral Flare" };
/** A path item shown in the form you hold (Nico 2026-11-25, Ryze replay): Archangel's Staff in the path shows as
 *  Seraph's Embrace once it turned, and a path that names Fimbulwinter shows Winter's Approach while that's what you have. */
export function heldForm(it: Named, items: number[], k: Kinds | null): Named {
  const id = itemId(it.icon);
  const held = items.map(base).find((x) => x !== id && ownedId(x) === ownedId(id));
  if (held === undefined) return it;
  const name = k?.recipes[held]?.[0] ?? TRANSFORMED_NAMES[held];
  return name ? { ...it, name, icon: it.icon ? it.icon.replace(/(\d*?)(\d{4})\.png$/, (_m, pre) => `${pre}${held}.png`) : it.icon } : it;
}
/** What you own, held as the items you bought (ownedId). has() maps its argument the same way, so a path that names
 *  either form (the site's builds list Diadem of Songs and Fimbulwinter, not their sources) finds it, and iterating
 *  never counts one inventory item twice. */
export class OwnedItems extends Set<number> {
  constructor(items: Iterable<number> = []) { super([...items].map(ownedId)); }
  has(id: number) { return super.has(ownedId(id)); }
}
const champKey = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

// ---------------------------------------------------------------------------------------------------------------
// Item limits and substitutes

export type ItemRules = { clash: (a: number, b: number) => boolean; substitute: (a: number, b: number) => boolean };
export function itemRules(k: Kinds | null | undefined, taken: number[] = []): ItemRules {
  const groups = new Map<number, number[]>();
  // a lifted group (its augment taken) still holds for its other items: each lifted item gets a group of its own that
  // every unlifted member shares, so two lifted items never clash and an unlifted one clashes with all of them
  const lifted = (k?.liftedLimits ?? []).flatMap((g) => {
    if (!g.by.some((a) => taken.includes(a))) return [g.items];
    const own = (g.lift ?? g.items).filter((i) => g.items.includes(i));
    return own.map((i) => [i, ...g.items.filter((x) => !own.includes(x))]);
  });
  (RULES.itemLimits.on ? [...(k?.limits ?? []), ...lifted] : []).forEach((g, n) => g.forEach((id) => groups.set(base(id), [...(groups.get(base(id)) ?? []), n])));
  const subs = new Set((RULES.substitutes.on ? (k?.substitutes ?? []) : []).map(([a, b]) => `${Math.min(base(a), base(b))}-${Math.max(base(a), base(b))}`));
  return {
    clash: (a, b) => base(a) !== base(b) && (groups.get(base(a)) ?? []).some((g) => (groups.get(base(b)) ?? []).includes(g)),
    substitute: (a, b) => subs.has(`${Math.min(base(a), base(b))}-${Math.max(base(a), base(b))}`),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Augments

export { COMBO_CAP, COMBO_ODDS };
/** Augment picks a headliner adds, on average per player (owner's archive since 16.21, other players included). */
export const HEADLINER_EXTRA_PICKS: Record<string, number> = { kda: 0.93, superfans: 0.29 };
/** Regular augment screens: the first and levels 7, 11 and 15. */
export const AUGMENT_SCREENS = 4;
export const LUCKY_ODDS = 0.35;
export const LUCKY_CAP = 1;
export const REROLL_GAIN = 0.25;

export type RankedAugment = {
  id: number;
  score: number;
  boost: number | null;
  potential: number;
  combo: number | null;
  mate: number | null;
  deep: number;
  /** Feeling lucky: points added for being a rarer pick among near-ties (0 when none). */
  tilt?: number;
  /** Why it can't work with an augment you took (augmentConflicts); such augments go last. */
  conflict?: string;
  /** Points from pairs with augments you hold (part of score); absent when none. */
  held?: number;
  /** styleAugShift: real points your planned build style adds to (or takes from) this augment vs the default style (Projected). */
  styled?: number;
  /** headlinerAnvils: real points a True Damage game's Stat Anvils add to this augment (estimated). */
  anvils?: number;
  /** augmentRound: real points taking this card at the pick on offer adds to (or takes from) its usual lift. */
  round?: number;
  /** ownedItemAugments: real points the finished items you own add to (or take from) this card. */
  owned?: number;
  /** destinyBound: Weapon of Destiny's points for the Legendary it would bind (part of score); absent when 0. */
  bound?: number;
  /** Transmute/Pandora's Box (transmuteDraw): points added (or taken) for what is left to draw and, for Pandora's,
   *  what you hold. Estimated. */
  draw?: number;
};

// ---------------------------------------------------------------------------------------------------------------
// Augment conflicts (wiki augment text), by name so every id of an augment counts

const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Augments that only work when you cast your ultimate (or add ultimate haste). */
/** Augments that only work through your ultimate (wiki text names it; tests/unit/augment-wiki-rules.test.ts checks the
 *  list against every augment that names the ultimate), so Back To Basics, which seals it, leaves them nothing.
 *  Terror: always rolls on the ultimate (Nico, data/cook-builds/MECHANICS.md). DOOM: Pentakill's ultimate Empower
 *  (Nico 2026-11-28: "Yes about back to basics and doom"). */
export const ULTIMATE_AUGMENTS = new Set(["arcaneaxiom", "canttouchthis", "doom", "feymagic", "finalform", "itskillingtime", "jeweledbracelet", "moshmonster", "rise", "stuckinherewithme", "terror", "ultimateawakening", "ultimaterecursion", "ultimaterevolution", "ultimateunstoppable"]);
/** Augments that need the Mark summoner spell, the Flash summoner spell, or replace a summoner spell with their own. */
export const MARK_AUGMENTS = new Set(["biggestsnowballever", "holysnowball", "pinball", "snowblast", "snowday"]);
export const FLASH_AUGMENTS = new Set(["flashy", "flash2", "flashbang"]);
export const SPELL_AUGMENTS = new Set(["bladewaltz", "brassblast", "clowncollege", "empyreanpromise", "getjinxed", "growthspurt", "poltergeist", "spinmerightround", "surgefield", "totentanz"]);
/** Augments the game only offers once you hold another (wiki: Flashbang "cannot be rolled unless you have the Flashy
 *  augment"): without it they are never drawn, so they count in no reroll pool and as no combo partner. */
export const REQUIRES: Record<number, number[]> = { 1187: [1116], 187: [116] };
/** Augments the game stops offering once you own an item (wiki note: Draw Your Sword "is not offered if the champion
 *  has built Runaan's Hurricane"). */
export const BLOCKED_BY_ITEM: Record<number, number[]> = { 1134: [3085], 134: [3085] };
/** roundGates: the regular rounds (1-4) an augment can be offered in, by name (web/src/data/augment-rounds.json); undefined = every round. */
const AUGMENT_ROUNDS: Record<string, number[]> = (augmentRoundsData as { rounds: Record<string, number[]> }).rounds;
export function roundsOf(picks: Picks, id: number): number[] | undefined {
  if (!RULES.roundGates.on) return undefined;
  return AUGMENT_ROUNDS[nameKey(picks.augments[id]?.[0] ?? "")];
}
/** The regular round of the screen on offer (1-4), or null on a headliner's extra screen (round gates unknown there). */
export function screenRound(taken: number, x: ExtraPicks = {}): number | null {
  if (RULES.extraRound.on && x.extraScreen) return null;
  return Math.min(AUGMENT_SCREENS, Math.max(1, taken - (RULES.extraRound.on ? x.extraTaken ?? 0 : 0) + 1));
}
/** True when augment `id` can't be drawn now: it needs an augment you don't hold, or an item you own rules it out. */
export const locked = (id: number, taken: number[], items: number[] = []) =>
  (!!REQUIRES[id] && !REQUIRES[id].some((r) => taken.includes(r))) || (!!BLOCKED_BY_ITEM[id] && items.some((i) => BLOCKED_BY_ITEM[id].includes(i % 10000)));

/** Why augment `id` can't work with what you took, or null (augmentConflicts). */
export function augmentConflict(picks: Picks, taken: number[], id: number): string | null {
  if (!RULES.augmentConflicts.on) return null;
  const nm = (x: number) => picks.augments[x]?.[0] ?? "";
  const me = nameKey(nm(id));
  if (!me) return null;
  const mine = taken.map((x) => ({ id: x, k: nameKey(nm(x)) })).filter((x) => x.k);
  for (const t of mine) {
    if ((me === "backtobasics" && ULTIMATE_AUGMENTS.has(t.k)) || (t.k === "backtobasics" && ULTIMATE_AUGMENTS.has(me)))
      return `Back to Basics seals your ultimate, which ${me === "backtobasics" ? nm(t.id) : nm(id)} needs`;
    if ((me === "adapt" && t.k === "escapade") || (me === "escapade" && t.k === "adapt"))
      return `${nm(t.id)} converts the other way`;
  }
  const keys = [...mine.map((t) => t.k), me];
  const slots = (keys.some((k) => MARK_AUGMENTS.has(k)) ? 1 : 0) + (keys.some((k) => FLASH_AUGMENTS.has(k)) ? 1 : 0) + keys.filter((k) => SPELL_AUGMENTS.has(k)).length;
  if (slots > 2 && (MARK_AUGMENTS.has(me) || FLASH_AUGMENTS.has(me) || SPELL_AUGMENTS.has(me)))
    return "No summoner spell slot left for it after your other spell augments";
  return null;
}

/** Feeling lucky's tilt toward rarer options: at most this many points (win-rate points). */
export const LUCKY_TILT = 0.3;

/**
 * Feeling lucky (Nico 2026-11-23: "a slight bias toward unique/off-meta builds if roughly same win rate"): an option
 * picked less than the median gets up to LUCKY_TILT points, scaled by how rare it is. "Roughly the same" is the
 * options' own uncertainty: the tilt can only reorder two options whose 95% ranges overlap (gap within
 * 1.96 x the combined standard error); an option never passes one that is clearly better. Options with no
 * uncertainty (estimates) get no tilt.
 */
export function luckyOrder<T extends { score: number }>(list: T[], se: (x: T) => number | null, pick: (x: T) => number | null): (T & { tilt: number })[] {
  const picks = list.map(pick).filter((x): x is number => x !== null && x >= 0).sort((a, b) => a - b);
  const median = picks.length ? picks[Math.floor(picks.length / 2)] : 0;
  const rows = list.map((x) => {
    const p = pick(x), e = se(x);
    const tilt = RULES.luckyTilt.on && e !== null && e >= 0 && p !== null && p >= 0 && median > 0 && p < median ? LUCKY_TILT * (1 - p / median) : 0;
    return { ...x, tilt };
  });
  const band = (a: T, b: T) => {
    const ea = se(a), eb = se(b);
    return ea === null || eb === null || ea < 0 || eb < 0 ? 0 : 1.96 * Math.sqrt(ea * ea + eb * eb);
  };
  const before = (a: T & { tilt: number }, b: T & { tilt: number }) =>
    Math.abs(a.score - b.score) > band(a, b) ? a.score > b.score : a.score + a.tilt > b.score + b.tilt;
  // insertion sort: the comparison only holds pairwise, so keep it simple and stable
  const out: (T & { tilt: number })[] = [];
  for (const r of [...rows].sort((a, b) => b.score - a.score)) {
    let i = out.length;
    while (i > 0 && before(r, out[i - 1]) && Math.abs(r.score - out[i - 1].score) <= band(r, out[i - 1])) i--;
    out.splice(i, 0, r);
  }
  return out;
}

/**
 * This champion's augments best first: real per-champion score, plus synergy with what you took, plus a share of the
 * best combo you could still complete (the chance it's offered again, partnerOdds, at most COMBO_CAP; "I'm feeling
 * lucky" uses LUCKY_ODDS per pick left instead).
 * A partner already shown this game can't come back, so it adds no potential. A headliner that adds picks (K/DA,
 * Superfans) adds its expected extra picks to the picks left (extraAugments). `tier` is the tier of the screen being
 * picked from: the picks left are counted per partner tier (partnerPicks).
 */
/** A headliner's name as a key: "K/DA" -> "kda", "Command Line" -> "commandline". */
export const headlinerKey = (h?: string | null): string => (h ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** Headliner extra screens in the count (extraRound): `extraTaken` of the picks taken came from one (K/DA's screen opens
 *  at the next death once the 4 Photocards are in, between the regular rounds), and `extraScreen` says the screen on
 *  offer is one. */
export type ExtraPicks = { extraTaken?: number; extraScreen?: boolean };
/** knownTiers: each regular round's rarity where it is already known, round 1 first ("" or absent = not known). Every
 *  player gets the same rarity in a round, so a later round's rarity shows on the Tab screen as soon as anyone who
 *  levels faster has picked in it (Nico 2026-12-27). */
export type RoundTiers = { roundTiers?: string[] };
/** The known rarity of the regular screen `k` places after the one on offer (k = 0 is the next one), or "". */
export function knownTier(regular: number, k: number, x: RoundTiers = {}): string {
  if (!RULES.knownTiers.on || !x.roundTiers) return "";
  const t = x.roundTiers[AUGMENT_SCREENS - regular + k] ?? "";
  return t === "silver" || t === "gold" || t === "prismatic" ? t : "";
}

/** Regular screens still to come after the one being made (extraRound: K/DA's extra pick isn't a round). */
export function regularLeft(taken: number, x: ExtraPicks = {}): number {
  if (!RULES.extraRound.on) return Math.max(0, AUGMENT_SCREENS - 1 - taken);
  return Math.max(0, AUGMENT_SCREENS - (taken - (x.extraTaken ?? 0)) - (x.extraScreen ? 0 : 1));
}

/** Picks still to come after the one being made: the regular screens left, plus what the headliner adds on average
 *  (minus the extra picks already made or being made). */
export function picksLeft(taken: number, headliner?: string, x: ExtraPicks = {}): number {
  const extra = RULES.extraAugments.on && headliner ? HEADLINER_EXTRA_PICKS[headlinerKey(headliner)] ?? 0 : 0;
  if (!RULES.extraRound.on) return Math.max(0, AUGMENT_SCREENS + extra - 1 - taken);
  const used = (x.extraTaken ?? 0) + (x.extraScreen ? 1 : 0);
  return regularLeft(taken, x) + Math.max(0, extra - used);
}

/** Chance of each tier on a later screen, from the archive since 16.21 (all players; every player gets the same tier on a
 *  screen). second: screen 2 given screen 1 (never Silver twice); next: the screen after the one on offer; later: any
 *  screen further on, and the extra K/DA or Superfans screens (random tier). */
export const TIER_ODDS: { second: Record<string, Record<string, number>>; next: Record<string, Record<string, number>>; later: Record<string, number> } = {
  second: {
    gold: { gold: 0.427, prismatic: 0.237, silver: 0.336 },
    prismatic: { gold: 0.493, prismatic: 0.134, silver: 0.373 },
    silver: { gold: 0.481, prismatic: 0.519, silver: 0 },
  },
  next: {
    gold: { gold: 0.478, prismatic: 0.271, silver: 0.251 },
    prismatic: { gold: 0.431, prismatic: 0.183, silver: 0.385 },
    silver: { gold: 0.433, prismatic: 0.291, silver: 0.276 },
  },
  later: { gold: 0.453, prismatic: 0.25, silver: 0.296 },
};
/** roundGates: which of the `regular` screens left (k = 0 is the next one) can show an augment offered only in `rounds`,
 *  and whether an extra (K/DA, Superfans) screen still can: while one of its rounds is at or after the latest regular
 *  round reached (extra screens fall between rounds; estimated). No `rounds`: every screen. */
export function roundGate(regular: number, rounds?: number[]): { at: (k: number) => boolean; extra: boolean } {
  if (!rounds) return { at: () => true, extra: true };
  const first = AUGMENT_SCREENS - regular + 1;
  return { at: (k) => rounds.includes(first + k), extra: rounds.some((r) => r >= first - 1) };
}
/** Cards a screen can show: 3 offered plus one reroll each. */
export const SCREEN_DRAWS = 6;

/**
 * Chance a partner of this tier is offered again before your picks run out (tierOdds): for each screen left, the chance
 * it comes at that tier times the chance the partner is among the cards it can show (SCREEN_DRAWS out of `pool`, the
 * champion's augments left at that tier). `tier` is the screen on offer. Command Line screens are only Silver or Gold;
 * Maestro shows 8 cards.
 */
export function partnerOdds(taken: number, rarity: string, pool: number, opts: { tier?: string; headliner?: string; rounds?: number[] } & ExtraPicks & RoundTiers = {}): number {
  if (!rarity || pool <= 0) return 0;
  const hl = RULES.headlinerScreens.on ? headlinerKey(opts.headliner) : "";
  const draws = hl === "maestro" ? SCREEN_DRAWS * (MAESTRO_CARDS / 3) : SCREEN_DRAWS;
  const shown = Math.min(1, draws / pool);
  const odds = (t: Record<string, number>) => {
    if (hl !== "commandline") return t[rarity] ?? 0;
    const sg = (t.silver ?? 0) + (t.gold ?? 0);
    return rarity === "prismatic" || sg <= 0 ? 0 : (t[rarity] ?? 0) / sg;
  };
  const screens: { p: number; w: number }[] = [];
  const regular = regularLeft(taken, opts);
  // the regular screen after the one on offer follows its tier (an extra screen's tier says nothing about the next round)
  const firstNext = opts.tier && !(RULES.extraRound.on && opts.extraScreen);
  const regularTaken = taken - (RULES.extraRound.on ? opts.extraTaken ?? 0 : 0);
  // roundGates: `rounds` are the regular rounds the partner can be offered in; a screen outside them can't show it
  const gate = roundGate(regular, opts.rounds);
  for (let k = 0; k < regular; k++) {
    // knownTiers: a round whose rarity is known comes at that rarity; the one after it follows it
    const known = knownTier(regular, k, opts), before = k > 0 ? knownTier(regular, k - 1, opts) : "";
    const t = k === 0 && firstNext ? (regularTaken === 0 ? TIER_ODDS.second[opts.tier!] : TIER_ODDS.next[opts.tier!]) ?? TIER_ODDS.later
      : before ? TIER_ODDS.next[before] ?? TIER_ODDS.later : TIER_ODDS.later;
    screens.push({ p: !gate.at(k) ? 0 : known ? (hl === "commandline" && rarity === "prismatic" ? 0 : known === rarity ? 1 : 0) : odds(t), w: 1 });
  }
  const extra = picksLeft(taken, opts.headliner, opts) - regular;
  if (extra > 0 && gate.extra) screens.push({ p: odds(TIER_ODDS.later), w: extra });
  // An extra screen that comes only some of the time counts that share of its chance.
  return 1 - screens.reduce((miss, s) => miss * (1 - s.w * s.p * shown), 1);
}

/** Maestro shows this many cards a screen instead of 3. */
export const MAESTRO_CARDS = 4;

/**
 * Chances still to come of seeing an augment of this tier, in regular screens (screenTiers, headlinerScreens):
 * the picks left, minus the second screen for a Silver one when the first screen (`tier`) is Silver; none for a
 * Prismatic one under Command Line; 4/3 as many under Maestro.
 */
export function partnerPicks(taken: number, rarity: string | undefined, opts: { tier?: string; headliner?: string; rounds?: number[] } & ExtraPicks & RoundTiers = {}): number {
  let n = picksLeft(taken, opts.headliner, opts);
  const hl = RULES.headlinerScreens.on ? headlinerKey(opts.headliner) : "";
  // roundGates: only the screens left that can show the partner (rounds), the extra screens only while a round of its is ahead
  let second = true;
  if (opts.rounds) {
    const regular = regularLeft(taken, opts);
    const gate = roundGate(regular, opts.rounds);
    let reg = 0;
    for (let k = 0; k < regular; k++) if (gate.at(k)) reg++;
    second = gate.at(0);
    n = reg + (gate.extra ? Math.max(0, n - regular) : 0);
  }
  if (RULES.screenTiers.on && taken === 0 && !opts.extraScreen && opts.tier === "silver" && rarity === "silver" && second && !knownTier(regularLeft(taken, opts), 0, opts)) n = Math.max(0, n - 1);
  // knownTiers: a round known to come at another rarity can't show it
  const regular = regularLeft(taken, opts), gate = roundGate(regular, opts.rounds);
  for (let k = 0; k < regular; k++) {
    const known = knownTier(regular, k, opts);
    if (known && known !== rarity && gate.at(k)) n = Math.max(0, n - 1);
  }
  if (hl === "commandline" && rarity === "prismatic") n = 0;
  if (hl === "maestro") n *= MAESTRO_CARDS / 3;
  return n;
}

/**
 * Random-draw cards (transmuteDraw, estimated). `tier` is what the draw comes from ("" = every tier: Chaos, which
 * also skips the other cards on screen, already in `seen`); `slope` is how much the card's score moves per point of
 * its pool's average across champions (AramHex 16.21-16.23); `swap` = Pandora's, which also turns every augment you
 * hold into a random Prismatic.
 */
export const TRANSMUTE: Record<number, { tier: string; slope: number; swap?: boolean }> = {
  1237: { tier: "gold", slope: 0.34 }, 237: { tier: "gold", slope: 0.34 },
  1238: { tier: "prismatic", slope: 0.61 }, 238: { tier: "prismatic", slope: 0.61 },
  1243: { tier: "", slope: 0.54 }, 243: { tier: "", slope: 0.54 },
  12317: { tier: "prismatic", slope: 0.61, swap: true }, 317: { tier: "prismatic", slope: 0.61, swap: true },
};

function transmuteDraw(
  picks: Picks,
  own: [number, number, number?, number?, number?, number?, number?][],
  pairs: [number, number, number][],
  taken: number[],
  gone: Set<number>,
  ranked: RankedAugment[],
) {
  const tierOf = (id: number) => picks.augments[id]?.[1] ?? "";
  const value = new Map(own.map(([id, score]) => [id, score * 100]));
  // Synergy an augment would add with what you hold (the same pair bonus the ranking uses).
  const bonus = (id: number) => pairs.reduce((t, [a, b, p]) => t + ((a === id && taken.includes(b)) || (b === id && taken.includes(a)) ? p : 0), 0);
  const mean = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
  for (const r of ranked) {
    const t = TRANSMUTE[r.id];
    if (!t) continue;
    const inTier = own.filter(([id]) => !TRANSMUTE[id] && (!t.tier || tierOf(id) === t.tier));
    const left = inTier.filter(([id]) => !taken.includes(id) && !gone.has(id));
    if (inTier.length < 5 || left.length < 3) continue;
    const full = mean(inTier.map(([id]) => value.get(id)!));
    const now = mean(left.map(([id]) => value.get(id)! + bonus(id)));
    let draw = t.slope * (now - full);
    if (t.swap) {
      // Each held augment becomes a random Prismatic: the draw's worth minus what it was worth, and synergy between
      // held augments is gone.
      const held = taken.filter((id) => value.has(id) && !TRANSMUTE[id]);
      draw += held.reduce((s, id) => s + t.slope * (now - value.get(id)!), 0);
      draw -= pairs.reduce((s, [a, b, p]) => s + (taken.includes(a) && taken.includes(b) ? p : 0), 0);
    }
    if (!Number.isFinite(draw) || Math.abs(draw) < 0.005) continue;
    r.draw = draw;
    r.score += draw;
    if (r.boost !== null) r.boost += draw;
  }
}

/** Pentakill Empowers by the ability they empower (wiki). */
export const EMPOWERS: Record<string, number> = { Q: 3170, W: 3171, E: 3172 };

export function rankAugments(
  picks: Picks,
  champ: string,
  taken: number[],
  opts: { lucky?: boolean; seen?: number[]; headliner?: string; tier?: string; stickers?: Record<string, number>; empower?: string | null; items?: number[];
    /** The build style your plan follows when it isn't the champion's default (plan().switched / luckyStyle): styleAugShift. */
    style?: string | null;
    /** destinyBound: Weapon of Destiny's score change for the Legendary it would bind (destinyBoundPoints). */
    destinyBound?: number } & ExtraPicks & RoundTiers = {},
): RankedAugment[] {
  const ck = keyIn(picks.champions, champ);
  const own = ck ? picks.champions[ck] : [];
  const pairs0 = (keyIn(picks.pairs, champ) && picks.pairs[keyIn(picks.pairs, champ)!]) || [];
  // gritStacks: an Outlaw's Grit pair counts by the stacks this kit holds (stacks / 5)
  const grit = RULES.gritStacks.on ? GRIT_STACKS[champKey(champ)] : undefined;
  const isGrit = (id: number) => picks.augments[id]?.[0] === "Outlaw's Grit";
  const pairs: [number, number, number][] = grit ? pairs0.map(([a, b, p]) => [a, b, isGrit(a) || isGrit(b) ? Math.round(p * (grit.stacks / 5) * 100) / 100 : p]) : pairs0;
  const gone = new Set(RULES.seenAugments.on ? (opts.seen ?? []) : []);
  // The champion's augments left at each tier: a partner is one of these (tierOdds).
  // With offerWeights a partner's share of the cards shown is its draw weight over the pool's total weight, so the
  // pool counts as (total weight / partner's weight) augments.
  const weightAt = offerWeightsFor(picks, champ);
  const left = new Map<string, number>();
  for (const [id] of own) {
    if (taken.includes(id) || gone.has(id) || locked(id, taken, opts.items)) continue;
    const r = picks.augments[id]?.[1] ?? "";
    left.set(r, (left.get(r) ?? 0) + weightAt(id));
  }
  const oddsAt = new Map<number, number>();
  const odds = (other: number) => {
    if (!oddsAt.has(other)) {
      const r = picks.augments[other]?.[1] ?? "";
      const o = { ...opts, rounds: roundsOf(picks, other) };
      const flat = partnerPicks(taken.length, r, o);
      oddsAt.set(other, opts.lucky ? Math.min(LUCKY_CAP, LUCKY_ODDS * flat)
        : RULES.tierOdds.on ? Math.min(COMBO_CAP, partnerOdds(taken.length, r, (left.get(r) ?? 0) / weightAt(other), o))
        : Math.min(COMBO_CAP, COMBO_ODDS * flat));
    }
    return oddsAt.get(other)!;
  };
  const info = new Map(own.map(([id, , , , se = -1, pick = -1]) => [id, { se, pick }]));
  // augmentRound: the regular round of the screen on offer (null on a headliner's extra screen)
  const round = screenRound(taken.length, opts);
  // each augment's own pairs, in the feed's order: [partner, points]
  const pairsOf = new Map<number, [number, number][]>();
  for (const [a, b, p] of pairs)
    for (const [id, other] of [[a, b], [b, a]]) {
      const list = pairsOf.get(id);
      if (list) list.push([other, p]);
      else pairsOf.set(id, [[other, p]]);
    }
  const ranked = own
    .filter(([id]) => !taken.includes(id))
    .map(([id, score, deep = -1, est = 1]) => {
      let bonus = 0, mate: number | null = null, best = 0, potential = 0, combo: number | null = null;
      for (const [other, p] of pairsOf.get(id) ?? []) {
        if (taken.includes(other)) {
          bonus += p;
          if (p > best) { best = p; mate = other; }
        } else if (p > 0 && !gone.has(other) && p * odds(other) > potential && !locked(other, [...taken, id], opts.items)) {
          potential = p * odds(other);
          combo = other;
        }
      }
      const styled = RULES.styleAugShift.on && opts.style ? STYLE_AUG_SHIFT[champKey(champ)]?.[opts.style]?.[String(id)] ?? 0 : 0;
      const anvils = RULES.headlinerAnvils.on && headlinerKey(opts.headliner) === "truedamage" ? TRUE_DAMAGE_ANVILS[String(id)] ?? 0 : 0;
      const atRound = roundPoints(id, round);
      const owned = ownedItemPoints(id, opts.items, champ);
      const bound = RULES.destinyBound.on && id === WEAPON_OF_DESTINY ? opts.destinyBound ?? 0 : 0;
      const baseScore = score * 100 + bonus + (RULES.heartsteelStickers.on ? opts.stickers?.[id] ?? 0 : 0) + styled + anvils + atRound + owned + bound;
      const conflict = augmentConflict(picks, taken, id);
      return { id, score: baseScore + potential, boost: est ? baseScore : null, potential, combo, mate, deep, ...(bonus ? { held: bonus } : {}), ...(styled ? { styled } : {}), ...(anvils ? { anvils } : {}), ...(atRound ? { round: atRound } : {}), ...(owned ? { owned } : {}), ...(bound ? { bound } : {}), ...(conflict ? { conflict } : {}) } as RankedAugment;
    });
  // only pairs with an augment you hold move a draw
  if (RULES.transmuteDraw.on) transmuteDraw(picks, own, pairs.filter(([a, b]) => taken.includes(a) || taken.includes(b)), taken, gone, ranked);
  // pentakillBuild: a switched build's max-first ability takes the top Empower place (plan().empower).
  if (RULES.pentakillBuild.on && opts.empower) {
    const want = EMPOWERS[opts.empower];
    const emp = ranked.filter((a) => Object.values(EMPOWERS).includes(a.id));
    const target = emp.find((a) => a.id === want);
    const top = Math.max(...emp.map((a) => a.score));
    if (target && target.score < top) { target.score = top + 0.01; target.boost = target.boost === null ? null : target.score - target.potential; }
  }
  ranked.sort((x, y) => Number(!!x.conflict) - Number(!!y.conflict) || y.score - x.score);
  if (!opts.lucky) return ranked;
  return luckyOrder(ranked, (a) => info.get(a.id)?.se ?? null, (a) => info.get(a.id)?.pick ?? null);
}

// ---------------------------------------------------------------------------------------------------------------
// HEARTSTEEL stickers (headliner, 26.21+): a band member's sticker on an offered augment adds a bonus when you pick
// it. The bonuses are the game's own text (lol.stringtable kiwi_goh_heartsteelaugmentmodifier_*, 2026-11-24). Their
// value is ESTIMATED: each stat priced at basic-item gold (16.23: Long Sword 35 per AD, Amplifying Tome 20 per AP,
// Ruby Crystal 2.67 per health, Dagger 25 per 1% attack speed; ability haste 50 by the usual Glowing Mote convention;
// life steal 53.6 per 1% from Vampiric Scepter minus its AD, used for omnivamp), counted only when the champion uses
// that stat, then turned into win-rate points at 0.45 per 1,000 gold. That rate comes from the archive-free public
// augment data: Deft (60% attack speed, 1,500 gold) scores 0.6 points higher on champions whose build has attack
// speed than on ones without, Recursion (60 haste, 3,000 gold) 1.43 points higher with haste in the build: 0.40 and
// 0.48 per 1,000 gold. Per-level bonuses use the average level from the pick to 18. Aphelios' 2 Stat Anvils are the
// Stats! augment's own effect, so they take Stats!'s score on the champion plus the average augment's value (1.0
// point, from Deft on champions that don't build attack speed). K'Sante's level is priced at 600 gold: one level of base-stat
// growth is 376-661 gold across champions (median 506, Data Dragon 16.23.1), plus an ability rank and a higher cap (estimate).

export const STICKERS: Record<string, string> = {
  Aphelios: "2 Stat Anvils",
  Ezreal: "+4 AD and +4 AP per level",
  Kayn: "+5% omnivamp",
  "K'Sante": "+1 level and +1 level cap",
  Sett: "+30 health per level",
  Yone: "+40% attack speed and +20 ability haste",
};
export const STAT_GOLD = { ad: 35, ap: 20, hp: 400 / 150, as: 25, haste: 50, vamp: 53.6, lethality: 30 };
export const POINTS_PER_1000_GOLD = 0.45;
const AVERAGE_AUGMENT_POINTS = 1.0;
const LEVEL_GOLD = 600;
const STATS_AUGMENT = 1404; // Stats!: gain 2 Stat Anvils

/**
 * Augments that change what a sticker's stats are worth (stickerSynergy), from each augment's text
 * (simulator/data/augments.json, verified rows): multipliers on bonus AD/AP/health, stat converters, and by-level
 * stats that K'Sante's extra level moves one step further (1-18 slope, which holds past 18).
 */
export const STICKER_MODS: Record<number, { name: string; ad?: number; ap?: number; hp?: number; adToAp?: number; apToAd?: number;
  asToAh?: number; hpToLethality?: number; perLevel?: { stat: "ap" | "lethality"; l1: number; l18: number } }> = {
  1205: { name: "ADAPt", adToAp: 1.66666, ap: 0.15 },
  1206: { name: "escAPADe", apToAd: 0.6, ad: 0.15 },
  2018: { name: "Purist - Caster", asToAh: 0.65 },
  1007: { name: "Blunt Force", ad: 0.2 },
  3018: { name: "Big Shot", ad: 0.25 },
  1041: { name: "Goliath", hp: 0.35, ad: 0.15, ap: 0.15 },
  1389: { name: "Hand of Baron", ad: 0.25, ap: 0.25 },
  3063: { name: "Gift of the Drowned", hpToLethality: 0.05, perLevel: { stat: "lethality", l1: 10, l18: 25 } },
  1097: { name: "Witchful Thinking", perLevel: { stat: "ap", l1: 20, l18: 80 } },
  1332: { name: "Ominous Pact", perLevel: { stat: "ap", l1: 75, l18: 150 } },
};

export type StickerValue = { member: string; gold: number; points: number; parts: { stat: string; gold: number; used: number }[]; why: string };

/**
 * The estimated value of a HEARTSTEEL sticker for this champion and build, picked at `level`. `held`: augments taken,
 * plus the card the sticker is on (stickerSynergy).
 */
export function stickerValue(member: string, champ: OverlayChamp | null | undefined, kinds: Kinds | null | undefined,
  picks: Picks | null | undefined, level = 1, held: number[] = []): StickerValue | null {
  if (!STICKERS[member] || !champ) return null;
  const magic = kinds?.champions?.[champ.id] ?? kinds?.champions?.[keyIn(kinds?.champions, champ.id) ?? ""] ?? 0.5;
  const build = [...(champ.items ?? []), ...(champ.rest ?? [])].slice(0, 6).map((it) => itemId(it.icon));
  const builds = (tag: string) => build.some((id) => (kinds?.items?.[String(id)] ?? []).includes(tag));
  const tanky = builds("armor") || builds("mr");
  const avgLevel = (Math.max(1, Math.min(18, level)) + 18) / 2;
  const parts: StickerValue["parts"] = [];
  const add = (stat: string, gold: number, used: number) => parts.push({ stat, gold: Math.round(gold), used });
  let flat: number | null = null;
  const mods = RULES.stickerSynergy.on ? [...new Set(held)].map((id) => STICKER_MODS[id]).filter(Boolean) : [];
  const has = (k: keyof (typeof STICKER_MODS)[number]) => mods.find((m) => m[k] !== undefined);
  const mult = (k: "ad" | "ap" | "hp") => 1 + mods.reduce((t, m) => t + (m[k] ?? 0), 0);
  const withs = (list: (typeof STICKER_MODS)[number][]) => (list.length ? ` with ${list.map((m) => m.name).join(" and ")}` : "");
  if (member === "Yone") {
    const purist = has("asToAh");
    if (purist) add(`ability haste${withs([purist])}`, 40 * purist.asToAh! * STAT_GOLD.haste, 1);
    else add("attack speed", 40 * STAT_GOLD.as, builds("as") ? 1 : 0);
    add("ability haste", 20 * STAT_GOLD.haste, purist || builds("haste") ? 1 : 0);
  }
  if (member === "Ezreal") {
    const ad = 4 * avgLevel, ap = 4 * avgLevel, toAp = has("adToAp"), toAd = has("apToAd");
    const amp = mods.filter((m) => m.ad || m.ap);
    if (toAp) add(`ability power${withs(amp)}`, (ap + ad * toAp.adToAp!) * mult("ap") * STAT_GOLD.ap, 1);
    else if (toAd) add(`attack damage${withs(amp)}`, (ad + ap * toAd.apToAd!) * mult("ad") * STAT_GOLD.ad, 1);
    else {
      add(`attack damage${withs(amp.filter((m) => m.ad))}`, ad * mult("ad") * STAT_GOLD.ad, 1 - magic);
      add(`ability power${withs(amp.filter((m) => m.ap))}`, ap * mult("ap") * STAT_GOLD.ap, magic);
    }
  }
  if (member === "Sett") {
    const hp = 30 * avgLevel * mult("hp"), gift = has("hpToLethality");
    add(`health${withs(mods.filter((m) => m.hp))}`, hp * STAT_GOLD.hp, tanky || mult("hp") > 1 ? 1 : 0.5);
    if (gift) add(`lethality${withs([gift])}`, hp * gift.hpToLethality! * STAT_GOLD.lethality, 1);
  }
  if (member === "Kayn") add("omnivamp", 5 * STAT_GOLD.vamp, 1);
  if (member === "K'Sante") {
    add("a level", LEVEL_GOLD, 1);
    for (const m of mods) if (m.perLevel) add(`a level of ${m.name}`, ((m.perLevel.l18 - m.perLevel.l1) / 17) * STAT_GOLD[m.perLevel.stat], 1);
  }
  if (member === "Aphelios") {
    const ck = keyIn(picks?.champions, champ.id);
    const row = ck ? picks!.champions[ck].find(([id]) => id === STATS_AUGMENT) : undefined;
    flat = Math.max(0, (row ? row[1] * 100 : 0) + AVERAGE_AUGMENT_POINTS);
  }
  const gold = parts.reduce((t, p) => t + p.gold * p.used, 0);
  const points = flat ?? (gold / 1000) * POINTS_PER_1000_GOLD;
  const used = parts.filter((p) => p.used > 0).map((p) => p.stat);
  const why = flat !== null ? `${STICKERS[member]}: worth what the Stats! augment is on this champion (estimated)`
    : used.length ? `${STICKERS[member]}: about ${Math.round(gold / 50) * 50} gold of ${used.join(" and ")} you use (estimated)`
    : `${STICKERS[member]}: stats this build doesn't use (estimated)`;
  return { member, gold: Math.round(gold), points: Math.round(points * 100) / 100, parts, why };
}

/** nearTies' cut, in combined standard errors (Nico 2026-12-13: show the near-tie mark less often). Held-out check,
 *  AramHex patch to next patch: under 1 standard error the higher card still wins more next patch only 52-66% of the
 *  time; from 1 to 1.96 (the old cut) 70-80%. Rule text nearTies. */
export const NEAR_TIE_Z = 1;
/**
 * Cards on offer that are a near-tie with the best one (nearTies): the score gap is within NEAR_TIE_Z x the combined
 * standard error of the two real-game scores. Estimates (no standard error) are never called a tie. The error is the
 * score's own (row[6], the shrunk lead's: tieScoreSe, 2026-12-13), not the raw win rate's (row[4]), which overstated
 * it; data without row[6] keeps row[4].
 */
export function nearTies(picks: Picks, champ: string, offered0: { id: number; score: number; conflict?: string }[]): number[] {
  const offered = offered0.filter((o) => !o.conflict);
  if (!RULES.nearTies.on || offered.length < 2) return [];
  const ck = keyIn(picks.champions, champ);
  const se = new Map((ck ? picks.champions[ck] : []).map(([id, , , , e = -1, , s]) => [id, RULES.tieScoreSe.on && typeof s === "number" ? s : e]));
  const best = offered.reduce((a, b) => (b.score > a.score ? b : a));
  const eb = se.get(best.id) ?? -1;
  if (eb < 0) return [];
  return offered.filter((o) => {
    const e = se.get(o.id) ?? -1;
    return o.id !== best.id && e >= 0 && best.score - o.score <= NEAR_TIE_Z * Math.sqrt(e * e + eb * eb);
  }).map((o) => o.id);
}

/**
 * Among the best card and its near-ties, the one to take if you can't decide (Nico 2026-11-24): more combo potential
 * first (it can grow), else the one fewer players take (more unusual). Null when nothing separates them.
 */
/** Augments that act through teammates (wiki text) and the allies they need (allyAugments). "carry": the ally's own
 *  hits trigger it (Empowered By The Faithful, Searing Dawn); "melee": it fires around allies in the fight (Sonic Boom,
 *  Windspeaker's Blessing, Empyrean Promise, Spirit Bomb, Wee Woo Wee Woo). */
export const ALLY_AUGMENTS: Record<number, "carry" | "melee"> = { 2004: "carry", 1072: "carry", 72: "carry", 1076: "melee", 76: "melee", 1331: "melee", 1095: "melee", 95: "melee", 2104: "melee", 1005: "melee" };
const CARRY_ARCH = new Set(["Marksman", "Burst", "Artillery", "Battlemage", "Assassin"]);
const MELEE_ARCH = new Set(["Vanguard", "Warden", "Juggernaut", "Diver", "Skirmisher", "Assassin"]);
/** Whether this team gives an ally augment what it needs: 2+ allies of that kind. */
export function allyFit(aug: number, allies: string[], fit: Fit | null): boolean {
  const need = RULES.allyAugments.on ? ALLY_AUGMENTS[aug] : undefined;
  if (!need || !fit) return false;
  const set = need === "carry" ? CARRY_ARCH : MELEE_ARCH;
  return allies.filter((c) => (fit.champions[keyIn(fit.champions, c) ?? ""]?.[1] ?? []).some((a) => set.has(a))).length >= 2;
}

export function tieBreak(picks: Picks, champ: string, ids: number[], ranked: RankedAugment[], team?: { allies: string[]; fit: Fit | null }): { id: number; why: string } | null {
  if (ids.length < 2) return null;
  const ck = keyIn(picks.champions, champ);
  const pickRate = new Map((ck ? picks.champions[ck] : []).map(([id, , , , , pr = -1]) => [id, pr]));
  const rows = ids.map((id) => ranked.find((a) => a.id === id)).filter((a): a is RankedAugment => !!a);
  if (rows.length < 2) return null;
  // tieBreakTake (Nico 2026-11-29): a pair with an augment you hold first (known now), then potential (a guess)
  if (RULES.tieBreakTake.on) {
    const held = [...rows].sort((a, b) => (b.held ?? 0) - (a.held ?? 0));
    if ((held[0].held ?? 0) - (held[1].held ?? 0) >= 0.05) return { id: held[0].id, why: "pairs with an augment you hold" };
  }
  // tieHeldOnly (Nico 2026-12-07): nothing else moves Take off the higher score
  if (RULES.tieHeldOnly.on) return null;
  const pot = [...rows].sort((a, b) => b.potential - a.potential);
  if (pot[0].potential - pot[1].potential >= 0.05) return { id: pot[0].id, why: "more combo potential" };
  // an augment that works through teammates, when this team has the teammates for it (allyAugments)
  const helps = team ? rows.filter((a) => allyFit(a.id, team.allies, team.fit)) : [];
  if (helps.length === 1) return { id: helps[0].id, why: "your team suits it" };
  const rare = rows.filter((a) => (pickRate.get(a.id) ?? -1) >= 0).sort((a, b) => pickRate.get(a.id)! - pickRate.get(b.id)!);
  if (rare.length >= 2 && pickRate.get(rare[0].id)! < pickRate.get(rare[1].id)! * 0.8) {
    // thinTie: a rarer card with a lower score is only a tie because its own few games widen the band; it wins on
    // "fewer players" only if the gap would still be a tie at the better-measured card's precision
    const se = new Map((ck ? picks.champions[ck] : []).map(([id, , , , e = -1]) => [id, e]));
    const best = rows.reduce((a, b) => (b.score > a.score ? b : a));
    const eb = se.get(best.id) ?? -1, er = se.get(rare[0].id) ?? -1;
    const thin = RULES.thinTie.on && rare[0].id !== best.id && eb >= 0 && er > eb && best.score - rare[0].score > 1.96 * Math.SQRT2 * eb;
    if (!thin) return { id: rare[0].id, why: "fewer players take it" };
  }
  return null;
}

export type RerollAdvice = {
  /** "reroll": reroll `card`; "keep": nothing worth rerolling. */
  action: "reroll" | "keep";
  card: number | null;
  best: number;
  /** Share of the pool that beats the best card on offer. */
  beats: number;
  /** Expected points gained by rerolling `card`. */
  gain: number;
  rarity: string;
  /** rerollAll: per card on offer, "reroll", "take" (the best card, worth keeping), "done" (already rerolled), or "keep"
   *  (rerollBurn: its reroll would burn more from later screens than it is likely to add now). */
  cards?: Record<number, "reroll" | "take" | "done" | "keep">;
  /** rerollBurn: a reroll would have been free on its own, but every one burns more than it adds: take the best now. */
  takeNow?: boolean; // a card left out has no call yet (hackedWeakest: waits for the upgraded reroll)
  /** Command Line: this screen's rerolls still draw one tier higher. */
  hacked?: boolean;
  /** tieBreakTake: the best card is the tie-break pick among near-tied cards (show a Tie-break label on Take). */
  tie?: { id: number; why: string; with: number[] };
};

/**
 * The cards rerolled between two reads of the same screen (both the old cards and their replacements: neither can be
 * rerolled again). Same screen = same number of cards (3, or 4 under Maestro) with at least one card kept. Two rerolls
 * can fall between reads (6 of 50 card changes in the PC app's reads, 2026-11-28), so every changed card counts.
 */
export function rerolledBetween(prev: number[], next: number[]): number[] {
  const kept = next.filter((id) => prev.includes(id));
  if (prev.length < 3 || next.length !== prev.length || !kept.length || kept.length === next.length) return [];
  return [...prev, ...next].filter((id) => !kept.includes(id));
}

/** offerWeights slope: weight 1 + OFFER_SLOPE x (pick-rate percentile at the tier - 0.5). Refit 2026-12-13 by maximum
 *  likelihood on the opt-in shared offers (1,462 draws, 88 games, 6 players): 0.57, 95% CI 0.40-0.74 (was 0.84 from
 *  the first 232 captured cards of one player). */
export const OFFER_SLOPE = 0.57;

/** Each augment's relative chance in a reroll draw for this champion (offerWeights); 1 for all when off or unknown. */
export function offerWeightsFor(picks: Picks, champ?: string): (id: number) => number {
  const ck = RULES.offerWeights.on && champ ? keyIn(picks.champions, champ) : undefined;
  if (!ck) return () => 1;
  const rows = picks.champions[ck];
  const byTier = new Map<string, number[]>();
  for (const [id, , , , , pr = -1] of rows) {
    const t = picks.augments[id]?.[1] ?? "";
    if (pr >= 0) byTier.set(t, [...(byTier.get(t) ?? []), pr]);
  }
  const w = new Map<number, number>();
  for (const [id, , , , , pr = -1] of rows) {
    const list = byTier.get(picks.augments[id]?.[1] ?? "") ?? [];
    if (pr < 0 || list.length < 2) continue;
    const pct = (list.filter((x) => x < pr).length + 0.5 * list.filter((x) => x === pr).length) / list.length;
    w.set(id, 1 + OFFER_SLOPE * (pct - 0.5));
  }
  return (id) => w.get(id) ?? 1;
}

export const NEXT_TIER: Record<string, string> = { silver: "gold", gold: "prismatic", prismatic: "prismatic" };
/** hackedTierUp: points a hacked draw of this tier is worth above its own tier's scores, against the screen's cards
 *  (Transmute: Gold / Transmute: Prismatic vs a random draw of the tier they give, AramHex 16.23, 173 champions). */
export const HACKED_TIER_UP: Record<string, number> = { gold: 0.5, prismatic: 1.1 };

/**
 * Reroll or keep. Rerolling a card swaps it for one drawn evenly from this champion's pool at the card's tier (every
 * card on a screen shares one), minus the cards on screen, the ones you took and every augment already shown this
 * game. Each card can be rerolled once, so cards in `rerolled` are never named. With the headliner known
 * (headlinerScreens): Command Line's first reroll on a screen draws one tier higher; Maestro's 4 cards need nothing
 * more; Debonair's card gold (`gold`) breaks a tie for the best card. Null when the pool is too small to judge.
 */
export function rerollAdvice(
  picks: Picks,
  ranked: RankedAugment[],
  offered: { id: number; score?: number | null; gold?: number | null }[],
  taken: number[],
  opts: { seen?: number[]; rerolled?: number[]; headliner?: string; champ?: string; items?: number[]; team?: { allies: string[]; fit: Fit | null } } & ExtraPicks & RoundTiers = {},
): RerollAdvice | null {
  if (!offered.length) return null;
  const tierOf = (id: number) => picks.augments[id]?.[1] ?? "";
  // The screen's tier: the one most cards share (a hacked reroll leaves one card a tier higher).
  const tiers = offered.map((o) => tierOf(o.id));
  const r = tiers.reduce((a, b) => (tiers.filter((t) => t === b).length > tiers.filter((t) => t === a).length ? b : a), tiers[0]);
  const hl = RULES.headlinerScreens.on ? headlinerKey(opts.headliner) : "";
  const done = new Set(RULES.rerollOnce.on ? (opts.rerolled ?? []) : []);
  // Command Line: the first reroll on a screen is hacked; using it turns the others back to normal.
  const hacked = hl === "commandline" && !offered.some((o) => (opts.rerolled ?? []).includes(o.id));
  const gone = new Set([...taken, ...offered.map((o) => o.id), ...(RULES.seenAugments.on ? (opts.seen ?? []) : [])]);
  // rerollConflicts: a card that can't work with what you took is never kept, so a draw of one adds nothing
  const dead = (id: number) => RULES.rerollConflicts.on && !!ranked.find((a) => a.id === id)?.conflict;
  // offerWeights (estimated, Nico chose 2026-11-28): an augment's chance in a draw grows with its pick-rate percentile at its tier
  const weightAt = offerWeightsFor(picks, opts.champ);
  // roundGates: a draw on this screen comes only from the augments its round can offer
  const round = screenRound(taken.length, opts);
  const inRound = (id: number) => { const rs = round === null ? undefined : roundsOf(picks, id); return !rs || rs.includes(round!); };
  const poolAt = (tier: string, up = 0) => ranked.filter((a) => tierOf(a.id) === tier && !gone.has(a.id) && !locked(a.id, taken, opts.items) && inRound(a.id))
    .map((a) => ({ id: a.id, x: dead(a.id) ? -Infinity : a.score + up, raw: a.score + up, w: weightAt(a.id) }));
  // hackedTierUp: a hacked draw (one tier higher) against this screen's cards
  const hackedAt = (tier: string) => { const t = NEXT_TIER[tier] ?? ""; return poolAt(t, RULES.hackedTierUp.on && t !== tier ? HACKED_TIER_UP[t] ?? 0 : 0); };
  const pool = poolAt(r);
  if (pool.length < 5) return null;
  const low = Math.min(...pool.map((p) => p.x).filter(Number.isFinite));
  const scoreOf = (o: { id: number; score?: number | null }) => o.score ?? ranked.find((a) => a.id === o.id)?.score ?? low;
  const raw = offered.map(scoreOf);
  // a conflicting card is never the one to keep, unless every card conflicts
  const v = offered.every((o) => dead(o.id)) ? raw : raw.map((x, j) => (dead(offered[j].id) ? -Infinity : x));
  const best = Math.max(...v);
  /** The expected best of the screen after rerolling card j: each draw is kept if it beats the rest (a conflicting
   *  draw only when every other card conflicts too). */
  const after = (draw: { x: number; raw: number; w: number }[], keep: number) =>
    draw.reduce((t, d) => t + d.w * (Number.isFinite(d.x) || Number.isFinite(keep) ? Math.max(keep, d.x) : d.raw), 0) / draw.reduce((t, d) => t + d.w, 0);
  // rerollBurn: what a reroll of a card of this tier costs later screens (rule text above); 0 on the last screen
  const burnMemo = new Map<string, number>();
  const burn = (tier: string): number => {
    if (!RULES.rerollBurn.on || hacked) return 0;
    const memo = burnMemo.get(tier);
    if (memo !== undefined) return memo;
    const draw = poolAt(tier);
    const odds = { tier: r, headliner: opts.headliner, extraTaken: opts.extraTaken, extraScreen: opts.extraScreen, roundTiers: opts.roundTiers };
    let c = 0;
    if (draw.length >= 5 && picksLeft(taken.length, opts.headliner, opts) > 0) {
      // the best of the other draws on a later screen: P(max of n draws <= y) = F(y)^n, F from this pool's weights
      const total = draw.reduce((t, d) => t + d.w, 0);
      const sorted = [...draw].sort((a, b) => (a.x === b.x ? 0 : a.x < b.x ? -1 : 1));
      const n = SCREEN_DRAWS - 1;
      const cum: number[] = [];
      let acc = 0;
      for (const d of sorted) { acc = acc + d.w; cum.push(acc / total); }
      // E[(x - M)+] = the integral of F(y)^n from the lowest draw up to x
      const edge = (x: number) => {
        let e = 0;
        for (let i = 0; i < sorted.length && sorted[i].x < x; i++) {
          if (!Number.isFinite(sorted[i].x)) continue;
          const hi = i + 1 < sorted.length ? Math.min(sorted[i + 1].x, x) : x;
          let f = 1;
          for (let k = 0; k < n; k++) f = f * cum[i];
          e = e + f * (hi - sorted[i].x);
        }
        return e;
      };
      let t = 0;
      for (const d of draw) t = t + d.w * (Number.isFinite(d.x) ? partnerOdds(taken.length, tier, draw.length / d.w, { ...odds, rounds: roundsOf(picks, d.id) }) * edge(d.x) : 0);
      c = t / total;
    }
    burnMemo.set(tier, c);
    return c;
  };
  const bestJ0 = v.indexOf(best);
  // rerollOrder: the best card waits while another card still has its reroll (not on a hacked Command Line screen,
  // where the first reroll draws a tier higher and the order decides which card gets it)
  const othersOpen = (j: number) => RULES.rerollOrder.on && !hacked && offered.some((o, k) => k !== j && !done.has(o.id));
  let pick = -1, gain = 0;
  v.forEach((_, j) => {
    if (done.has(offered[j].id)) return;
    if (j === bestJ0 && othersOpen(j)) return;
    const draw = hacked ? hackedAt(tierOf(offered[j].id)) : poolAt(tierOf(offered[j].id));
    if (draw.length < 5) return;
    const keep = Math.max(...v.filter((__, k) => k !== j), -Infinity);
    const g = after(draw, keep) - best - burn(tierOf(offered[j].id));
    if (g > gain) { gain = g; pick = j; }
  });
  const beats = pool.filter((p) => p.x > best).length / pool.length;
  const min = RULES.rerollMinGain.on ? REROLL_GAIN : 0;
  // Debonair: among cards that show the same score (to 0.1), the one with more gold; with the champion known
  // (debonairNearTie), among the cards near-tied with the best one (nearTies).
  const bestO = offered[v.indexOf(best)];
  const band = hl === "debonair" && RULES.debonairNearTie.on && opts.champ && bestO
    ? new Set(nearTies(picks, opts.champ, offered.flatMap((o) => { const a = ranked.find((x) => x.id === o.id); return a && !dead(o.id) ? [a] : []; })))
    : new Set<number>();
  const same = (x: number) => Math.round(x * 10) === Math.round(best * 10);
  const tied = offered.map((o, k) => ({ o, k })).filter((x) => same(v[x.k]) || (band.has(x.o.id) && v[x.k] > -Infinity));
  const top = hl === "debonair" && tied.length > 1 ? tied.reduce((a, b) => ((b.o.gold ?? 0) > (a.o.gold ?? 0) ? b : a)) : { o: offered[v.indexOf(best)] };
  // tieBreakTake: among cards near-tied with the best (nearTies), Take is the tie-break pick (not under Debonair, whose
  // gold already broke the tie)
  let tie: { id: number; why: string; with: number[] } | undefined;
  if (RULES.tieBreakTake.on && opts.champ && hl !== "debonair" && bestO && !dead(bestO.id)) {
    const live = offered.flatMap((o) => { const a = ranked.find((x) => x.id === o.id); return a && !dead(o.id) ? [a] : []; });
    const ties = nearTies(picks, opts.champ, live);
    const tb = ties.length ? tieBreak(picks, opts.champ, [bestO.id, ...ties], ranked, opts.team) : null;
    if (tb) tie = { ...tb, with: [bestO.id, ...ties].filter((id) => id !== tb.id) };
  }
  const bestId = tie?.id ?? top.o.id;
  // rerollAll: a reroll of a card you won't take is free (you keep the best either way); the best card only when its
  // own reroll is worth the minimum gain
  let cards: Record<number, "reroll" | "take" | "done" | "keep"> | undefined;
  // weakBestNow: while the others still have their rerolls, the best card says Reroll at once when even an average
  // draw beats it by the minimum gain after its burn (the score gap to the pool, not its rank); not on the last screen
  const weakNow = (j: number) => {
    if (!RULES.weakBestNow.on || hacked || !othersOpen(j) || picksLeft(taken.length, opts.headliner, opts) <= 0) return false;
    const draw = poolAt(tierOf(offered[j].id)).filter((d) => Number.isFinite(d.x));
    if (draw.length < 5) return false;
    const mean = draw.reduce((t, d) => t + d.w * d.x, 0) / draw.reduce((t, d) => t + d.w, 0);
    return mean - best - burn(tierOf(offered[j].id)) >= Math.max(min, Number.MIN_VALUE);
  };
  if (RULES.rerollAll.on && hacked && RULES.hackedWeakest.on) {
    // hackedWeakest (Nico 2026-11-29): only the first reroll on a Command Line screen draws a tier higher, so it goes on
    // the weakest card (the draw then only has to beat the better two: the most it can add) and the best card is kept.
    // The other card waits: once the hacked reroll is used the screen is a normal one and its own advice follows.
    const bestJ = offered.findIndex((o) => o.id === bestId);
    const weak = offered.map((o, j) => ({ j, x: v[j], raw: raw[j] })).filter((c) => c.j !== bestJ && !done.has(offered[c.j].id))
      .sort((a2, b2) => a2.x - b2.x || a2.raw - b2.raw)[0];
    // (a reroll of a card you won't take is free, as in rerollAll, so the weakest always says Reroll)
    cards = { [bestId]: "take" };
    if (weak) {
      cards[offered[weak.j].id] = "reroll";
      const draw = hackedAt(tierOf(offered[weak.j].id));
      const keep = Math.max(...v.filter((__, k) => k !== weak.j), -Infinity);
      const g = draw.length >= 5 ? after(draw, keep) - best : 0;
      pick = g > 0 ? weak.j : -1;
      gain = Math.max(0, g);
    }
  } else if (RULES.rerollAll.on) {
    cards = {};
    const bestJ = offered.findIndex((o) => o.id === bestId);
    offered.forEach((o, j) => {
      if (j === bestJ) {
        // the best card's own reroll: the expected best of the screen afterwards, against keeping it
        const draw = hacked ? hackedAt(tierOf(o.id)) : poolAt(tierOf(o.id));
        const keep = Math.max(...v.filter((__, k) => k !== j), -Infinity);
        const g = draw.length >= 5 && !othersOpen(j) ? after(draw, keep) - best - burn(tierOf(o.id)) : -Infinity;
        cards![o.id] = !done.has(o.id) && ((g > 0 && g >= min) || weakNow(j)) ? "reroll" : "take";
      }
      else if (done.has(o.id)) cards![o.id] = "done";
      else {
        // rerollBurn: free only while it can't cost a later screen more than it adds now
        const c = burn(tierOf(o.id));
        const draw = poolAt(tierOf(o.id));
        const keep = Math.max(...v.filter((__, k) => k !== j), -Infinity);
        cards![o.id] = c > 0 && draw.length >= 5 && after(draw, keep) - best - c <= 0 ? "keep" : "reroll";
      }
    });
  }
  const takeNow = !!cards && Object.values(cards).includes("keep") && !Object.values(cards).includes("reroll");
  const out = { best: bestId, beats, gain, rarity: r, ...(cards ? { cards } : {}), ...(hacked ? { hacked: true } : {}), ...(tie ? { tie } : {}), ...(takeNow ? { takeNow: true } : {}) };
  // a hacked Command Line reroll of the weakest card is free and draws a tier higher, so any gain is worth it
  const enough = hacked && RULES.rerollAll.on && RULES.hackedWeakest.on ? gain > 0 : gain >= min;
  return pick >= 0 && gain > 0 && enough ? { action: "reroll", card: offered[pick].id, ...out } : { action: "keep", card: null, ...out };
}

// ---------------------------------------------------------------------------------------------------------------
// Enemy team

/** Enemy damage, 0 (all physical) to 1 (all magic): each champion's usual mix, pulled toward their finished items. */
export function enemyMagic(k: Kinds, enemies: Enemy[]): number | null {
  const lower = new Map(Object.entries(k.champions).map(([a, m]) => [a.toLowerCase(), m]));
  const mixes = enemies.filter((e) => e.champ).map((e) => {
    let ap = 0, ad = 0;
    if (RULES.itemDamageMix.on)
      for (const id of e.items) {
        const g = k.items[String(base(id))] ?? [];
        if (g.includes("ap") && !g.includes("ad")) ap += 1;
        if (g.includes("ad") && !g.includes("ap")) ad += 1;
      }
    return (2 * (lower.get(e.champ.toLowerCase()) ?? 0.5) + ap) / (2 + ap + ad);
  });
  return mixes.length ? mixes.reduce((a, b) => a + b, 0) / mixes.length : null;
}

const TANKY = new Set(["Vanguard", "Warden", "Juggernaut"]);
const BURSTY = new Set(["Burst", "Assassin"]);
const CATCH = new Set(["Catcher", "Vanguard"]);
// Life steal / omnivamp / big self-heal items, and shield or heal-and-shield-power items (PC 1.22.0).
/** Grievous Wounds items: Bramble Vest, Thornmail, Mortal Reminder, Executioner's Calling, Morellonomicon, Oblivion Orb, Chempunk Chainsword. */
/** Items with Shield Reaver (shop text "reduces shields", lib/situations.ts "Vs shields"): Serpent's Fang. */
export const ANTI_SHIELD = new Set([6695]);
/** apShieldNote: shielding enemies from which an AP build sees Serpent's Fang as an option (simulated: even or a little
 *  better at four or five, still behind at three). */
export const AP_SHIELD_NOTE_MIN = 4;
const SERPENTS_FANG = 6695;
export const ANTI_HEAL = new Set([3076, 3075, 3033, 3123, 3165, 3916, 6609]);
/** Anti-heal that wounds only enemies who basic attack the holder (Bramble Vest, Thornmail). */
export const REACTIVE_ANTI_HEAL = new Set([3076, 3075]);
export const SUSTAIN_ITEMS = new Set([3072, 3153, 3074, 4633, 3146, 6610, 6673, 3065, 3083]);
/** kitHealers: champions whose kit heals a lot (median healing per minute at or above the profile's cut). */
const HEAL_PROFILE = healProfileData as { cut: number; champions: Record<string, number> };
/** ccCounters: champions whose kit crowd-controls a lot (median seconds of CC on enemy champions per minute at or above
 *  the profile's cut, owner archive; research/generalizations/cc_profile.py). Not Riot's class (Nico 2026-12-11). */
const CC_PROFILE = ccProfileData as { cut: number; champions: Record<string, number> };
/** Enemies whose champion CCs a lot (CC_PROFILE); a champion the archive has too few games of counts by its class
 *  (Catcher/Vanguard) until it has them. */
export function ccCount(enemies: { champ: string }[], arch: (c: string) => string[]): number {
  return enemies.filter((e) => {
    const v = CC_PROFILE.champions[keyIn(CC_PROFILE.champions, e.champ) ?? ""];
    return v === undefined ? arch(e.champ).some((a) => CATCH.has(a)) : v >= CC_PROFILE.cut;
  }).length;
}
const SHIELD_PROFILE = shieldProfileData as { cut: number; champions: Record<string, number> };
/** Enemies whose champion shields a lot (SHIELD_PROFILE: simulator shield per fight on the usual build, match data has
 *  none) or who own a shield item; a champion missing from the profile (not simulated, or a kit shield the simulator
 *  doesn't produce yet) counts by class (Enchanter). */
export function shieldCount(enemies: { champ: string; items: number[] }[], arch: (c: string) => string[], owns: (e: { champ: string; items: number[] }) => boolean): number {
  return enemies.filter((e) => {
    if (owns(e)) return true;
    const v = SHIELD_PROFILE.champions[keyIn(SHIELD_PROFILE.champions, e.champ) ?? ""];
    return v === undefined ? arch(e.champ).includes("Enchanter") : v >= SHIELD_PROFILE.cut;
  }).length;
}
const DAMAGE_KINDS = new Set(["ad", "ap", "as", "crit"]);
/** Whether these items make a defensive build (Nico 2026-12-11: judge by what was built, not Riot's class): at least half
 *  of the finished legendaries carry no damage stat (health, armor, magic resist or utility only). Null with no
 *  finished legendary yet. */
export function defensiveBuild(items: number[], k: Kinds): boolean | null {
  const legs = items.map((i) => ownedId(i)).filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(base(i)));
  if (!legs.length) return null;
  return legs.filter((i) => !(k.items[String(base(i))] ?? []).some((t) => DAMAGE_KINDS.has(t))).length * 2 >= legs.length;
}
/** How many of these players will fight with auto attacks for the rest of the game, by builds and not by class (Nico
 *  2026-12-11): each one's chance to end with mostly attack-speed or crit legendaries, from how often their champion's
 *  players do and the legendaries they hold (breakpoints.json `attackers`, data/estimates/breakpoints.py), added up.
 *  Until 2026-12-27 only the held legendaries counted, and the Marksman class before the first one: on 1,801 recorded
 *  teams the count matched the one they ended with 43% of the time before minute 5 (68% now). In 187 of Nico's games the
 *  2+ test goes on and off about as often either way (52 vs 53 times). Armor wins more against teams with more of them
 *  (+1.6 +- 1.5 points per SD, 6,192 armor buys), and the enemies' physical share of damage adds nothing to that. */
export function attackerCount(players: { champ: string; items?: number[] }[], k: Kinds | null | undefined): number {
  const { habit, any, fit } = BP.attackers;
  return Math.round(players.reduce((n, p) => {
    const legs = k ? (p.items ?? []).map((i) => ownedId(i)).filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(base(i))) : [];
    const hits = legs.filter((i) => (k!.items[String(base(i))] ?? []).some((t) => t === "as" || t === "crit")).length;
    const [usual, held, flat] = fit[Math.min(legs.length, fit.length - 1)];
    return n + 1 / (1 + Math.exp(-(usual * (habit[champKey(p.champ)] ?? any) + held * (2 * hits - legs.length) + flat)));
  }, 0));
}
/** Enemy frontliners by what they built (defensiveBuild); an enemy with no finished legendary yet counts by class
 *  (Warden/Vanguard/Juggernaut). research/generalizations: the same split re-measured on the archive left the
 *  frontline-dependent augment blocks (augment-lean-in.json) unchanged. */
export function frontCount(enemies: { champ: string; items?: number[] }[], k: Kinds | null | undefined, arch: (c: string) => string[]): number {
  return enemies.filter((e) => {
    const d = k ? defensiveBuild(e.items ?? [], k) : null;
    return d === null ? arch(e.champ).some((a) => TANKY.has(a)) : d;
  }).length;
}
/** Enemies who heal a lot: a sustain item, or (kitHealers) a champion that heals a lot by itself. */
export function healerCount(enemies: { champ: string; items: number[]; augments?: number[] }[]): number {
  // healAugments: the champion's usual healing times the lifts of the healing augments it holds (rule text)
  const lift = (e: { augments?: number[] }) => (RULES.healAugments.on ? [...new Set(e.augments ?? [])].reduce((x, a) => x * (HEAL_AUGMENTS[String(a)]?.lift ?? 1), 1) : 1);
  const kit = (e: { champ: string; augments?: number[] }) => RULES.kitHealers.on && (HEAL_PROFILE.champions[keyIn(HEAL_PROFILE.champions, e.champ) ?? ""] ?? 0) * lift(e) >= HEAL_PROFILE.cut;
  return enemies.filter((e) => e.champ && (e.items.some((i) => SUSTAIN_ITEMS.has(base(i))) || kit(e))).length;
}
/** healAugments: augment id -> how much more its holders heal than their champion's usual (heal-augments.json). */
const HEAL_AUGMENTS = (healAugmentsData as unknown as { augments: Record<string, { lift: number }> }).augments;
/** duoCover: a teammate whose own past games put their chance of bringing anti-heal at this or more counts as bringing it. */
export const DUO_COVER_LIKELY = 0.5;
/** An ally already applies anti-heal often: an anti-heal item that isn't reactive (Thornmail and Bramble Vest wound only
 *  enemies who attack their holder: Nico 2026-12-04), or (duoCover) a regular teammate who usually brings it on their
 *  champion. Unknown allies count as none. */
export function allyAntiHeal(allies: { items?: number[]; antiHealSoon?: number }[] = []): boolean {
  return allies.some((a) => (a.items ?? []).some((i) => ANTI_HEAL.has(base(i)) && !REACTIVE_ANTI_HEAL.has(base(i)))
    || (RULES.duoCover.on && (a.antiHealSoon ?? 0) >= DUO_COVER_LIKELY));
}
/** Enemy augments with a shield big enough to light Shield Reaver items (shieldAugments): Big Brain (300% AP, lasts
 *  until broken, back every 70 s), Don't Change the Channel (a shield every second of channelling) and Escape Plan (a
 *  65% max health shield at low health: in 5v5 an enemy's is worth +6 to +11 pts to their team and Serpent's Fang wins
 *  back about +1 of it, a second holder no more; research/augment-interactions/serp_ep.py, 2026-12-07). */
export const SHIELD_AUGMENTS: Record<number, string> = { 1180: "Big Brain", 180: "Big Brain", 2131: "Don't Change the Channel", 1333: "Escape Plan" };
/** Don't Change the Channel lights Shield Reaver only on champions whose channel shield is strong (dctcStrength:
 *  1,000+ shield per fight in the simulator and real games not leaning against it: Aurelion Sol, Nunu, Rammus). */
const DCTC = 2131;
const DCTC_STRONG = new Set((dctcStrengthData as { strong: string[] }).strong.map((c) => c.toLowerCase()));
export function shieldAugment(champ: string, a: number): string | undefined {
  if (a === DCTC && RULES.dctcStrength.on && !DCTC_STRONG.has((champ ?? "").toLowerCase())) return undefined;
  return SHIELD_AUGMENTS[a];
}
export const SHIELD_ITEMS = new Set([6617, 6620, 3504, 6616, 3107, 3190, 3222, 6621, 3053, 3040, 3156]);

/**
 * Counters that passed the mechanism test (2026-11-23, research/counter-items Steps 3 and 4): against their trigger
 * the buyer's share of that damage type dropped clearly more than with a matched other buy and than in the placebo.
 * These are real swaps; every other lit situational item stays a pointer.
 */
export const PROVEN: { when: string; items: number[] | "armor"; trigger: string }[] = [
  { when: "Vs magic damage", items: [2504, 3065, 3111], trigger: "magic" },
  { when: "Vs auto attacks", items: "armor", trigger: "marksmen" },
  { when: "Vs high health", items: [3036, 6653], trigger: "health" },
];
/** %-health items (the breakpoints' health entries: Blade of the Ruined King, Lord Dominik's, Liandry's): filed "Vs tanks"
 *  by their shop text, they answer a high-health team (hpCounters). */
const HP_ITEMS = new Set([3153, 3036, 6653]);

/** enemyAnswers: the champion's rare items that answer one kind of enemy team, [item, situation, card item it replaces]
 *  (enemy-answers.json, rule text). */
const ENEMY_ANSWERS = enemyAnswersData as unknown as { champions: Record<string, [number, string, number][]> };
export function enemyAnswers(champ: string | undefined): [number, string, number][] {
  return RULES.enemyAnswers.on && champ ? ENEMY_ANSWERS.champions[champKey(champ)] ?? [] : [];
}

/** Each situation's reason in this game, or "" when it doesn't hold. */
export function triggers(k: Kinds, fit: Fit | null, enemies: Enemy[], allies?: { items?: number[]; antiHealSoon?: number }[]): Record<string, string> {
  const list = enemies.filter((e) => e.champ);
  const arch = (e: Enemy) => fit?.champions?.[keyIn(fit.champions, e.champ) ?? ""]?.[1] ?? [];
  const count = (set: Set<string>) => list.filter((e) => arch(e).some((a) => set.has(a))).length;
  const tags = (e: Enemy) => e.items.flatMap((i) => k.items[String(base(i))] ?? []);
  const owns = (e: Enemy, set: Set<number>) => e.items.some((i) => set.has(base(i)));
  const tanky = list.filter((e) => arch(e).some((a) => TANKY.has(a)) || tags(e).filter((t) => t === "armor" || t === "mr").length >= 2).length;
  const crit = list.filter((e) => tags(e).filter((t) => t === "crit").length >= 2).length;
  // countTriggers' "Vs healing" counts sustain items only (the hand list went with the champion-specific lists, Nico
  // 2026-11-30); kitHealers adds champions that heal a lot, measured from the archive (heal-profile.json)
  const healers = list.filter((e) => owns(e, SUSTAIN_ITEMS)).length;
  const shielders = shieldCount(list, (c) => arch({ champ: c, items: [] } as Enemy), (e) => owns(e as Enemy, SHIELD_ITEMS));
  const marksmen = attackerCount(list, k);
  const cc = ccCount(list, (c) => arch({ champ: c, items: [] } as Enemy));
  const magic = enemyMagic(k, list);
  const pct = (p: number) => `${Math.round(p * 100)}%`;
  const n = (x: number, what: string) => `${x} ${x === 1 ? "enemy" : "enemies"} ${what}.`;
  // each shield augment with how many enemies hold it (Nico 2026-12-07: "Escape plan on enemy (or multiple)")
  const bigCount = new Map<string, number>();
  if (RULES.shieldAugments.on)
    for (const e of list)
      for (const s of new Set((e.augments ?? []).map((a) => shieldAugment(e.champ, a)).filter((x): x is string => !!x))) bigCount.set(s, (bigCount.get(s) ?? 0) + 1);
  const bigShields = [...bigCount].map(([s, c]) => (c > 1 ? `${s} (${c} enemies)` : s));
  const shieldAug = bigShields.length ? `Enemy ${bigShields.join(" and ")}: Shield Reaver cuts the shield.` : "";
  // hpCounters: the enemy team's health over the breakpoints cut (as breakpoints())
  const hpSt = RULES.hpCounters.on ? enemyStats(list) : null;
  const hpVal = hpSt ? Math.round(hpSt.got[0]) : 0, hpCut = hpSt ? Math.round(hpSt.usual[0] * BP.cut.hp) : 0;
  const hpWhy = hpSt && hpVal >= hpCut ? `Enemy health heading for about ${hpVal} (tanky from ${hpCut}).` : "";
  const proven: Record<string, string> = {
    "Vs magic damage": magic !== null && magic >= 0.65 ? `Enemy damage is about ${pct(magic)} magic.` : "",
    // Armor cut the share of physical damage taken vs 2+ marksmen (-7 ± 3 pts, placebo -2 ± 1), and as much vs 2+ enemies
    // counted by their attack-speed/crit builds (attackerCount, 2026-12-11).
    "Vs auto attacks": marksmen >= 2 ? n(marksmen, "fight with auto attacks") : "",
    "Vs heavy crowd control": RULES.ccCounters.on && cc >= 3 ? n(cc, "lock you down") : "",
    ...(shieldAug ? { "Vs shields": shieldAug } : {}),
    // shieldReaver: 2+ enemies who shield light it too (the count alone stays dormant under countTriggers)
    ...(!shieldAug && RULES.shieldReaver.on && shielders >= 2 ? { "Vs shields": n(shielders, "shield themselves or allies") } : {}),
    "Vs high health": hpWhy,
    // kitHealers: 2+ enemies who heal a lot (kit or sustain item) and no ally applying anti-heal often
    ...(RULES.kitHealers.on && healerCount(list) >= 2 && !allyAntiHeal(allies) ? { "Vs healing": n(healerCount(list), "heal a lot") } : {}),
  };
  if (!RULES.countTriggers.on) return proven;
  return {
    ...proven,
    "Vs tanks": tanky >= 2 ? n(tanky, tanky === 1 ? "is tanky" : "are tanky") : "",
    "Vs burst": count(BURSTY) >= 2 ? n(count(BURSTY), "deal burst damage") : "",
    "Vs healing": proven["Vs healing"] || (healers >= 2 ? n(healers, "heal a lot") : ""),
    "Vs physical damage": magic !== null && magic <= 0.35 ? `Enemy damage is about ${pct(1 - magic)} physical.` : "",
    "Vs mixed damage": magic !== null && magic > 0.4 && magic < 0.6 ? "Enemy damage is mixed." : "",
    "Vs crit carries": crit >= 1 ? n(crit, "build crit") : "",
    "Vs shields": shieldAug || (shielders >= 2 ? n(shielders, "shield themselves or allies") : ""),
    "Vs heavy crowd control": cc >= 3 ? n(cc, "lock you down") : "",
  };
}

export type LitItem = Situational & { why: string; aug?: boolean; proven?: boolean; kit?: boolean; answer?: boolean };
/** Knight's Vow: you heal 12% of the damage your Worthy ally deals to champions (vowPartner). */
const KNIGHTS_VOW = 3109;
const VOW_OWNERS = new Set(["Warden", "Vanguard", "Juggernaut", "Enchanter", "Catcher"]);
/** Mercury's Treads, Quicksilver Sash, Mercurial Scimitar, Silvermere Dawn. */
export const CC_ITEMS = new Set([3111, 3140, 3139, 6035]);
const MERCURY = 3111;
const STEELCAPS = 3047;
const BOOTS_COST = (bootsTradeoffData as unknown as { champions: Record<string, Record<string, unknown>> }).champions;
/** bootsTradeoff: damage per fight change (%) when these defensive boots replace the champion's own boots against a whole
 *  team of the damage type they answer (boots-tradeoff.json); null where not measured. */
export function bootsCost(champ: string, id: number): number | null {
  const v = BOOTS_COST[keyIn(BOOTS_COST, champ) ?? ""]?.[String(id)] as number[] | undefined;
  return v ? v[0] : null;
}
/** Fortified, Mystic Guard, Steadfaster Presence: what each multiplies. */
export const RESIST_AUGMENTS: Record<number, string[]> = { 3265: ["armor"], 3264: ["mr"], 3263: ["armor", "mr"] };

/**
 * The champion's situational items checked against this game: each gets the reason it applies now ("" when it
 * doesn't). Augment-driven entries light up once you take one of their augments and come first. Armor items also
 * answer "Vs auto attacks". `proven` marks the counters that passed the mechanism test.
 */
export function situational(champ: OverlayChamp | undefined, k: Kinds, fit: Fit | null, enemies: Enemy[], taken: number[], skip: Set<number>, augName: (id: number) => string = (id) => `#${id}`, styleItems?: Set<number>, allies?: { items?: number[]; antiHealSoon?: number }[], headliner?: string | null): LitItem[] {
  const own = champ?.situational ?? [];
  // Measured augment -> item patterns the champion's list doesn't already have.
  const prefix = ([...(champ?.items ?? []), ...own].find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
  // The patterns are measured over all champions: an AD item from one (Jeweled Gauntlet -> Infinity Edge) only fits a
  // build with no AD items when ADAPt turns that AD into AP (Nico 2026-11-24: "Infinity Edge on mages works if they
  // have ADAPt and Jeweled Gauntlet"; replay QA: Infinity Edge shown to Orianna with Jeweled Gauntlet alone).
  const hasAd = [...(champ?.items ?? []), ...(champ?.rest ?? []), ...(champ?.full ?? [])].some((it) => it?.icon && (k.items[String(itemId(it.icon))] ?? []).includes("ad"));
  const fitsBuild = (id: number) => hasAd || taken.includes(ADAPT) || !(k.items[String(id)] ?? []).includes("ad");
  // Where the archive measured the pattern on this kind of champion, that decides (pairFits); else the type guard.
  const fitsPair0 = (x: AugmentItem) => pairFits(x, champ?.typeShare) ?? fitsBuild(x.item);
  // augmentItemsOwn: only an item the champion's own players build (no list: as before)
  const ownBuilt = (id: number) => !RULES.augmentItemsOwn.on || !champ?.bought?.length || k.boots.includes(ownedId(id)) || (k.recipes[ownedId(id)]?.[1] ?? 0) < 2000
    || champ.bought.some(([i]) => ownedId(i) === ownedId(id)) || !!styleItems?.has(ownedId(id));
  // pairCritFit: a pattern's crit item needs the crit style among the champion's own buys (critShare at least TYPE_MIN,
  // kitFit's crit bar) unless ADAPt turns its AD into AP. The pooled pattern (Jeweled Gauntlet -> Infinity Edge, 50% of
  // "mixed" holders) put Infinity Edge in 20 low-crit paths (Braum, Leona, Thresh, Taric, Lulu, Shen, Poppy...), where
  // 2 of 19 archive holders build it (2026-12-07)
  const critShare = champ?.critShare ?? champ?.styleShare?.crit;
  const critFit = (id: number) => !RULES.pairCritFit.on || critShare == null || critShare >= TYPE_MIN || taken.includes(ADAPT)
    || !(k.items[String(id)] ?? []).includes("crit");
  const fitsPair = (x: AugmentItem) => fitsPair0(x) && critFit(x.item);
  const pairOk = (x: AugmentItem) => taken.includes(x.augment) && !!k.recipes[x.item] && !own.some((it) => itemId(it.icon) === x.item) && !skip.has(x.item) && fitsPair(x);
  const extra: Situational[] = RULES.augmentItems.on
    ? [...AUGMENT_ITEMS]
        .sort((x, y) => y.rate - x.rate)
        .filter((x, n, all) => pairOk(x) && all.findIndex((y) => y.augment === x.augment && pairOk(y)) === n)
        // augmentItemLead: the augment's most-built item gives way to one of its other items with a clear real lead (rule text)
        .map((x) => {
          const mates = AUGMENT_ITEMS.filter((y) => y.augment === x.augment && pairOk(y));
          const pick = champ ? leadPick(champ.id, x.item, mates.map((y) => y.item)) : x.item;
          return mates.find((y) => y.item === pick) ?? x;
        })
        .map((x) => ({ name: k.recipes[x.item][0], icon: `${prefix}${220000 + x.item}.png`, when: `With ${x.augmentName}`, why: augmentItemWhy(pairOfKind(x, champ?.typeShare)), augments: [x.augment] }))
    : [];
  // Every other augment you took: items its holders finish clearly more often than the same champion's players
  // without it (EB-shrunk build pull >= SHIFT_SWAP_MIN). The pulls are over all champions, so an item must also match
  // this champion's own build: no AD-only item on a champion whose build has no AD item, and the same for AP.
  if (RULES.augmentShift.on && taken.length) {
    const pure = (t: string[]) => (t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : "");
    const tags = new Set([...(champ?.items ?? []), ...(champ?.rest ?? []), ...(champ?.full ?? [])].map((it) => (it?.icon ? pure(k.items[String(itemId(it.icon))] ?? []) : "")));
    const fits = (id: number) => { const p0 = pure(k.items[String(id)] ?? []); return !p0 || tags.has(p0); };
    const known = new Set([...own, ...extra].map((it) => itemId(it.icon)));
    const cand = new Map<number, { pull: number; by: number; sure: boolean }>();
    for (const a of taken)
      for (const [i, v] of Object.entries(AUGMENT_SHIFT[String(a)] ?? {})) {
        const id = Number(i);
        if (known.has(id) || skip.has(id) || !k.recipes[id] || k.boots.includes(id) || !fits(id) || !ownBuilt(id) || !critFit(id)) continue;
        const sh = shiftOf(taken, id);
        if (sh.build >= SHIFT_SWAP_MIN && !cand.has(id)) cand.set(id, { pull: sh.build, by: a, sure: shiftSure(v, 0) });
      }
    for (const [id, c] of [...cand].sort((x, y) => y[1].pull - x[1].pull).slice(0, 2))
      extra.push({ name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png`, when: `With ${augName(c.by)}`,
        why: `With ${augName(c.by)}, ${Math.round(c.pull * 100)}% more players build it (estimated)`, augments: [c.by] });
  }
  const t = triggers(k, fit, enemies, allies);
  // Mercury's Treads passed the mechanism test vs magic-heavy teams (research/counter-items Step 3: -5 +- 2 pts magic
  // share taken), but no champion files it as situational, so the proven swap never fired (real replay 2026-11-28:
  // "Vs magic damage" lit in 6,415 moments, 2,250 with no answer). A champion whose build has boots gets it as that
  // situation's option; it takes the boots' place (Boots limit group), never once other boots are owned.
  const builds = [...(champ?.items ?? [])].some((it) => it?.icon && k.boots.includes(itemId(it.icon)));
  if (RULES.mercuryVsMagic.on && t["Vs magic damage"] && builds && k.recipes[MERCURY] && ![...own, ...extra].some((it) => itemId(it.icon) === MERCURY))
    extra.push({ name: k.recipes[MERCURY][0], icon: `${prefix}${220000 + MERCURY}.png`, when: "Vs magic damage" });
  // dataCounters (rule text): each lit proven threat's legendary answer is the champion's best real-scored item with
  // that stat, of the card build's damage type; the fixed picks below only run where the champion has none in its data
  const legendary = (id: number) => (k.recipes[id]?.[1] ?? 0) >= 2000 && !k.boots.includes(id);
  const tagsOf = (id: number) => k.items[String(id)] ?? [];
  const pureOf = (id: number) => { const x = tagsOf(id); return x.includes("ad") && !x.includes("ap") ? "ad" : x.includes("ap") && !x.includes("ad") ? "ap" : ""; };
  const dataPick: Record<string, number> = {};
  if (RULES.dataCounters.on && champ) {
    const row = REAL_LEAD.champions[REAL_LEAD.keys[champKey(champ.id)] ?? ""] ?? {};
    // bought in 2%+ of its games: on the champion's own item list (itemScores) and not under 2% (rareItems), both by base
    // id (the list carries Mayhem forms such as 123430). An item missing from the list is rarer still (Nico's Irelia
    // game 2026-12-15: Knight's Vow, never on her list, led "Vs auto attacks" on a +2.7 +- 2.0 real lead and replaced
    // Wit's End once Death's Dance was owned)
    const rare = new Set((champ.rareItems ?? []).map(base));
    const listed = new Set(Object.keys(champ.itemScores ?? {}).map((i) => base(Number(i))));
    const cardTags = [...(champ.items ?? []), ...(champ.rest ?? []), ...(champ.full ?? [])].map((it) => pureOf(itemId(it.icon)));
    const nAp = cardTags.filter((x) => x === "ap").length, nAd = cardTags.filter((x) => x === "ad").length;
    const type = champ.builds?.[0]?.style === "enchanter" ? "" : nAp > nAd ? "ap" : nAd > nAp ? "ad" : "";
    const stats: [string, (id: number) => boolean][] = [["Vs magic damage", (id) => tagsOf(id).includes("mr")], ["Vs auto attacks", (id) => tagsOf(id).includes("armor")], ["Vs high health", (id) => HP_ITEMS.has(id)], ["Vs shields", (id) => ANTI_SHIELD.has(id)]];
    // shields: 2+ shielding enemies or a shield augment (triggers), or La Ilusion's candles (headlinerItems), so a
    // champion whose card lists no anti-shield item still gets its own players' one (Nico 2026-12-13: "Serpent not
    // recommended la illusion", Xayah: Serpent's Fang in her real games, not on her card)
    const shieldsLit = !!t["Vs shields"] || (RULES.headlinerItems.on && headlinerKey(headliner) === "lailusion");
    for (const [when, fits] of stats) {
      if (when === "Vs shields" ? !shieldsLit : !t[when]) continue;
      const scored = Object.entries(row).map(([i, v]) => [Number(i), v[0]] as [number, number])
        .filter(([i]) => legendary(i) && fits(i) && listed.has(base(i)) && !rare.has(base(i)) && !!k.recipes[i])
        .sort((x, y) => y[1] - x[1] || x[0] - y[0]);
      // neutral items only when no item of the build's type has data: owning the typed answer (Death's Dance on Irelia)
      // doesn't hand the situation to tank items; with every typed answer owned, the best owned one is the pick, so no
      // other legendary of that stat swaps in (Nico's Irelia game 2026-12-15)
      const typed = scored.filter(([i]) => pureOf(i) === type);
      const pool = typed.length ? typed : scored.filter(([i]) => pureOf(i) === "");
      if (!pool.length) continue;
      const open = pool.filter(([i]) => !skip.has(i));
      if (!open.length) { dataPick[when] = pool[0][0]; continue; }
      const id = open[0][0];
      dataPick[when] = id;
      if (![...own, ...extra].some((it) => !Array.isArray(it.augments) && itemId(it.icon) === id))
        extra.push({ name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png`, when });
    }
  }
  // Armor vs 2+ marksmen passed the same test (-7 +- 3 pts physical share, placebo -2 +- 1), any armor item; a champion
  // with no armor item filed as situational gets its own players' first armor legendary (its build lists, in order),
  // so the proven swap can fire (real replay 2026-11-28: 610 of 1,793 lit moments had one in those lists, unoffered)
  const armorItem = (id: number) => (k.items[String(id)] ?? []).includes("armor") && (k.recipes[id]?.[1] ?? 0) >= 2000 && !k.boots.includes(id);
  // (an augment's entry counts as the champion's own data, Karthus's "With Upgrade Zhonya's", but not as the option
  // itself: it only lights once that augment is taken)
  const plain = (it: Situational) => !Array.isArray(it.augments);
  if (RULES.armorVsMarksmen.on && t["Vs auto attacks"] && dataPick["Vs auto attacks"] == null && ![...own, ...extra].some((it) => plain(it) && armorItem(itemId(it.icon)))) {
    const inCore = new Set((champ?.items ?? []).map((it) => itemId(it.icon)));
    const augLit = (id: number) => [...own, ...extra].some((it) => !plain(it) && itemId(it.icon) === id && it.augments!.some((a) => taken.includes(Number(a))));
    const pick = [...(champ?.rest ?? []), ...(champ?.full ?? []), ...(champ?.later ?? []), ...(champ?.laterSlots ?? []).flatMap((x) => x.items), ...own.filter((it) => !plain(it))]
      .find((it) => it?.icon && armorItem(itemId(it.icon)) && !inCore.has(itemId(it.icon)) && !skip.has(itemId(it.icon)));
    if (pick && !augLit(itemId(pick.icon))) extra.push({ name: pick.name, icon: pick.icon, when: "Vs auto attacks" });
  }
  // hpCounters, same pattern: a champion with no %-health item filed as situational gets its own players' most bought
  // proven one (Liandry's, Lord Dominik's; OverlayChamp.bought, the 1,000+ games bar), so the proven swap can fire
  // (Nico's Lux game 2026-12-06: enemy health 23-37% over a typical team all game, Liandry's in 185k Lux games,
  // never offered; simulator vs that team: Liandry's in Blackfire's slot +28% damage per fight, +7.5% vs usual enemies)
  const hpProven = PROVEN.find((p) => p.when === "Vs high health")!.items as number[];
  if (RULES.hpCounters.on && t["Vs high health"] && dataPick["Vs high health"] == null && ![...own, ...extra].some((it) => plain(it) && HP_ITEMS.has(itemId(it.icon)))) {
    const inCore = new Set((champ?.items ?? []).map((it) => itemId(it.icon)));
    // ...of the card build's damage type (Liandry's for an AP build, Lord Dominik's for AD; none for a build with no
    // damage items, such as a support's or a tank's: a sample replay gave Thresh Lord Dominik's)
    const pure = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : ""; };
    const card = [...(champ?.items ?? []), ...(champ?.rest ?? []), ...(champ?.full ?? [])].map((it) => pure(itemId(it.icon)));
    const nAp = card.filter((x) => x === "ap").length, nAd = card.filter((x) => x === "ad").length;
    // (an enchanter's card is AP by its support items, but its damage is not the point: Soraka and Nami got Liandry's)
    const type = champ?.builds?.[0]?.style === "enchanter" ? "" : nAp > nAd ? "ap" : nAd > nAp ? "ad" : "";
    const id = (champ?.bought ?? []).map(([i]) => i).find((i) => hpProven.includes(i) && k.recipes[i] && pure(i) === type && !inCore.has(i) && !skip.has(i));
    if (id) extra.push({ name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png`, when: "Vs high health" });
  }
  // enemyAnswers: the champion's own rare answer to this game's enemy team joins the options (rule text)
  const answers = enemyAnswers(champ?.id);
  for (const [id, when] of answers)
    if (t[when] && k.recipes[id] && !skip.has(id) && ![...own, ...extra].some((it) => plain(it) && itemId(it.icon) === id))
      extra.push({ name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png`, when });
  const list = [...own, ...extra].filter((it) => !skip.has(itemId(it.icon)));
  if (!list.length) return [];
  const has = new Set(taken.map(Number));
  const armor = (id: number) => (k.items[String(id)] ?? []).includes("armor");
  const out: LitItem[] = list.map((it) => {
    if (Array.isArray(it.augments))
      return { ...it, aug: true, why: it.augments.some((a) => has.has(Number(a))) ? it.why || it.when || "fits an augment you took" : "" };
    const id = itemId(it.icon);
    // hpCounters: a %-health item filed "Vs tanks" answers a high-health team
    if (RULES.hpCounters.on && it.when === "Vs tanks" && HP_ITEMS.has(id)) it = { ...it, when: "Vs high health" };
    let why = t[it.when ?? ""] || "";
    let proven = false;
    // tenacity and cleanse items answer heavy CC (ccCounters), whatever situation the item is filed under
    const cc = RULES.ccCounters.on && !!t["Vs heavy crowd control"] && (CC_ITEMS.has(id) || it.when === "Vs heavy crowd control");
    if (cc) why = t["Vs heavy crowd control"];
    // shieldReaver: the champion's own anti-shield item against shields is a real swap
    const reaver = !cc && RULES.shieldReaver.on && it.when === "Vs shields" && !!t["Vs shields"];
    // kitHealers: the champion's own anti-heal item against 2+ healers is a real swap
    const wounds = !cc && !reaver && RULES.kitHealers.on && it.when === "Vs healing" && !!t["Vs healing"];
    // enemyAnswers: the champion's rare answer to this game's enemy team is a real swap
    const answer = !cc && !reaver && !wounds ? answers.find(([i, w]) => i === id && !!t[w]) : undefined;
    if (answer) why = t[answer[1]];
    const kit = cc || reaver || wounds || !!answer;
    if (RULES.provenCounters.on) {
      for (const p of PROVEN) {
        if (!t[p.when]) continue;
        // dataCounters: with a data pick for the situation, it is the one proven legendary (boots keep their own test)
        const pick = dataPick[p.when];
        if (pick != null && legendary(id)) { if (id === pick) { why = t[p.when]; proven = true; } continue; }
        const fitsItem = p.items === "armor" ? armor(id) : p.items.includes(id);
        if (!fitsItem) continue;
        if (p.when === it.when || p.items === "armor") { why = t[p.when]; proven = true; }
      }
    }
    return { ...it, why, proven, kit, ...(answer ? { answer: true } : {}) };
  });
  // Best item first in each group (Nico 2026-11-24: "sort by best at top"); entries without a DeepScore keep their place
  // after the scored ones.
  const best = (list: LitItem[]) => [...list].sort((x, y) => (y.deepScore ?? -Infinity) - (x.deepScore ?? -Infinity));
  return [...best(out.filter((it) => it.aug && it.why)), ...best(out.filter((it) => !(it.aug && it.why)))];
}

// ---------------------------------------------------------------------------------------------------------------
// Build path

/** The least share of a champion's typed legendary buys a damage type needs before the build can switch to it: the
 *  same 3% a build style needs to count (data/estimates/build_archetypes.json min_share). */
export const TYPE_MIN = 0.03;
/** kitFit: a confirmed augment -> item pair at least this share of holders build counts as fitting any champion. */
export const KIT_PAIR_RATE = 0.5;
/** ...and at least this much above the rate without the augment. */
export const KIT_PAIR_LIFT = 0.2;
/** The damage type each build style stands for; tank stands for neither. */
/** The styleShare key a build style is measured by (enchanter builds are AP items). */
export const STYLE_SHARE: Record<string, string> = { ap: "ap", enchanter: "ap", crit: "crit", onhit: "onhit", lethality: "lethality", fighter: "fighter" };
export const STYLE_TYPE: Record<string, "ap" | "ad"> = { ap: "ap", enchanter: "ap", crit: "ad", onhit: "ad", lethality: "ad", fighter: "ad" };
export const STYLE_NAMES: Record<string, string> = { crit: "Crit", onhit: "On-hit", ap: "AP", lethality: "Lethality", fighter: "AD", tank: "Tank", enchanter: "Enchanter" };
// Items that grow with time or takedowns: first while no legendary is finished (PC 1.22.0, under audit).
export const STACKING = new Set([6697, 3084, 3070, 3004, 3003, 3119]);
export const BACK_TO_BASICS = new Set([1004, 4]);
/** Augments that switch an item kind off for good (damage-types kinds), and the rule that acts on it: Back To Basics
 *  seals the ultimate ("ult" items: sealedUlt); Draw Your Sword makes you melee ("ranged" items: meleeOnly). Items of
 *  a dead kind leave the path until owned. */
export const DISABLES: Record<number, { kind: string; rule: string }> = {
  1004: { kind: "ult", rule: "sealedUlt" }, 4: { kind: "ult", rule: "sealedUlt" },
  1134: { kind: "ranged", rule: "meleeOnly" }, 134: { kind: "ranged", rule: "meleeOnly" },
};
/** The item kinds the augments you took switch off (DISABLES), with their rules on. */
export const deadKinds = (taken: number[]): Map<string, string> =>
  new Map(taken.flatMap((a) => (DISABLES[a] && RULES[DISABLES[a].rule]?.on ? [[DISABLES[a].kind, DISABLES[a].rule] as [string, string]] : [])));
/** Quest augments whose requirement is owning these items (questItems; the augment's own text). */
export const QUEST_ITEMS: Record<number, number[]> = { 2141: [3074, 6698, 3748], 1361: [3068, 6664], 1156: [3089, 3157], 1152: [3084] };
/** What each quest converts its items into (the augment's text; Data Dragon 16.23 ids 226668, 223069, 228002). */
export const QUEST_REWARDS: Record<number, number> = { 2141: 6668, 1361: 3069, 1156: 8002 };
// Champions whose R has a passive that works once R has a point, so Back to Basics still levels R; for the rest it
// takes R's only use away (Nico 2026-11-20). From Riot's R text, not a hand list (data/wiki/kit_lists.py, 2026-11-30).
export const R_PASSIVE = new Set((kitListsData as { rPassive: string[] }).rPassive);
// Augments that change how a champion builds whatever the style tags say (PC 1.22.0, under audit): 3 votes each.
export const BUILD_CHANGERS: Record<number, string[]> = { 1029: ["onhit"], 2018: ["ap"], 2123: ["ap"], 1388: ["ap"], 1205: ["ap"], 1206: ["lethality", "fighter"], 3049: ["tank"], 1324: ["tank"], 1353: ["tank"] };
// Measured augment -> build switches (website thread, 2026-11-23): the only ones on.
/** holderStyle: per champion with 2+ build styles, each style's win rate and games, and per augment each style's win
 *  change among holders (centred over the styles) and the share of holders who build its core (data/cn/augment_items.py). */
export const HOLDER_STYLE = (holderStyleData as unknown as { champions: Record<string, { styles: Record<string, [number, number]>; augments: Record<string, Record<string, [number, number]>> }> }).champions;
/** holderStyle: the least win the held augments must add to another style over the path's, and it over the path's in all. */
export const HOLDER_MARGIN = 0.01;
/** styleWorth: win points one owned item (or an augment that calls for the type) counts for its build. */
const STYLE_ITEM_POINTS = 2;
/** holderItems: per champion and augment, items its holders adopt: [item, holder share, usual share, holder win rate, the
 *  finished items that stay when it joins] (data/cn/augment_items.py holder_items()). */
/** opensRealGate: what a champion's holders of an augment say about its simulator opening: 1 back, -1 contradict
 *  (data/cn/augment_items.py holder_opens()). */
export const HOLDER_OPENS = (holderOpensData as unknown as { augments: Record<string, Record<string, number>> }).augments;
/** holderOptions: per champion x augment, rarely built items its holders win clearly more with: [item, lead, games, lead before]. */
export const HOLDER_OPTIONS = (holderOptionsData as unknown as { champions: Record<string, Record<string, [number, number, number, number][]>> }).champions;
/** holderOptions: at most this many such options at once. */
export const HOLDER_OPTIONS_MAX = 2;
export const HOLDER_ITEMS = (holderItemsData as unknown as { champions: Record<string, Record<string, [number, number, number, number, number[]][]>> }).champions;
/** ownedTypeEvidence: what an owned item that fits both damage types (Guinsoo's, Nashor's) counts for the path. */
export const OWNED_NEUTRAL = 0.5;
export const MEASURED_SWITCHES: Record<number, string> = { 1029: "onhit" };
/** Augments after which players build the other damage type than their champion usually does (archive, z >= 4,
 *  research/type-switch/augment_type_switch.py). */
export const TYPE_SWITCH = (typeSwitchData as unknown as { augments: Record<string, { to: "ap" | "ad"; name: string; z: number; holders: number; flipped: number }> }).augments;
// An augment flips a build on its own only when most of its holders switched (Nico 2026-11-30: Scopier Weapons, 10 of
// 27, switched Diana to AD); a weaker one still counts next to an off-type item you bought.
export const typeSwitchAlone = (a: number) => { const t = TYPE_SWITCH[String(a)]; return !!t && t.flipped / t.holders > 0.5; };
// Confirmed augment -> item follow patterns (data/augment-items.json, shared with the site's lib/build-plan.ts).
export type AugmentItem = {
  augment: number; augmentName: string; item: number; itemName: string; rate: number; base: number; payoff: Record<string, number> | null; holders: number;
  /** Per kind of champion (ap / mixed / ad by typeShare): whether the pattern holds there (data/estimates/augment_item_classes.py). */
  classes?: Record<string, { holders: number; built: number; base: number; fits: boolean | null; top_builder_share?: number }>;
};
/** A with-vs-without comparison needs enough augment games: pairs with fewer holders are dropped (2026-11-23, owner-games
 *  reliance review; hides none of today's 26, the fewest is Protein Shake at 84). */
export const MIN_HOLDERS = 50;
export const AUGMENT_ITEMS: AugmentItem[] = (augmentItemsData.pairs as AugmentItem[]).filter((p) => p.holders >= MIN_HOLDERS);
/**
 * Whether a pattern holds on this kind of champion (pairFits): measured over all champions, some don't carry over
 * (Purist - Caster -> Nashor's Tooth: 0 of 26 physical-damage holders; Dual Wield -> Blade of the Ruined King does on
 * mages, 12 of 37 vs 14%). true or false where the archive measured it on that kind, null where too few holders
 * (callers then keep their own damage-type guard). Champion deep review 2026-11-28.
 */
export function pairFits(p: Pick<AugmentItem, "classes">, typeShare: { ap: number; ad: number } | undefined): boolean | null {
  if (!RULES.pairFits.on || !typeShare || typeShare.ap + typeShare.ad <= 0) return null;
  const kind = typeShare.ap >= 0.8 ? "ap" : typeShare.ap <= 0.2 ? "ad" : "mixed";
  const c = p.classes?.[kind];
  // pairOwnKind: the share that builds it among holders of this kind must reach the lowest pooled share the list was
  // approved with (Overflow -> Actualizer, 12%): Steel Your Heart -> Overlord's Bloodmail is 21% pooled, carried by
  // physical-damage holders (63 of 129), and 4% on mages (9 of 214), so Amumu, Maokai and Sylas were shown it
  if (RULES.pairOwnKind.on && c?.fits && c.holders >= 10 && c.built / c.holders < PAIR_MIN_RATE) return false;
  return c?.fits ?? null;
}
/** The lowest pooled share of holders building the item among the approved augment -> item pairs (pairOwnKind). */
export const PAIR_MIN_RATE = Math.min(...(augmentItemsData.pairs as AugmentItem[]).map((p) => p.rate));
/** The same sentence with the numbers of the champion's own kind (ap / mixed / ad) where the archive has them. */
export function pairOfKind<T extends Pick<AugmentItem, "classes" | "rate" | "base">>(p: T, typeShare: { ap: number; ad: number } | undefined): T {
  if (!RULES.pairOwnKind.on || !typeShare || typeShare.ap + typeShare.ad <= 0) return p;
  const kind = typeShare.ap >= 0.8 ? "ap" : typeShare.ap <= 0.2 ? "ad" : "mixed";
  const c = p.classes?.[kind];
  return c && c.holders >= 10 ? { ...p, rate: c.built / c.holders, base: c.base } : p;
}
const PAYOFF_WORD: Record<string, string> = { dmg: "damage", heal: "healing", mitig: "damage mitigated" };
/** "With Draw Your Sword, 19% of players build Death's Dance (2% without it)." Payoff words only where measured. */
export function augmentItemWhy(p: Pick<AugmentItem, "augmentName" | "itemName" | "rate" | "base" | "payoff">): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const gain = Object.entries(p.payoff ?? {}).map(([k, v]) => `${v > 0 ? "+" : "-"}${pct(Math.abs(v))} ${PAYOFF_WORD[k] ?? k}`).join(", ");
  return `With ${p.augmentName}, ${pct(p.rate)} of players build ${p.itemName} (${pct(p.base)} without it)${gain ? `; about ${gain} (estimated)` : ""}.`;
}
// "Upgrade X" augments and the items they upgrade, as the wiki text lists them (Upgrade Zhonya's: Seeker's Armguard and
// Zhonya's; Upgrade Immolate: Bami's Cinder, Hollow Radiance, Sunfire Aegis, not Unending Despair, whose Anguish isn't
// Immolate; Upgrade Sheen: every Spellblade item, Sheen included). Quest-only items (Wooglet's, Void Immolation) are left out.
export const UPGRADES: Record<number, number[]> = {
  1318: [3157, 2420], 1319: [3068, 6664, 6660], 1320: [6676], 1336: [3031], 1379: [4011], 1996: [3078, 3100, 6662, 3508, 2510, 3057],
  2140: [3074], 2143: [6610], 2157: [6333], 3150: [4646],
};
export const WEAPON_OF_DESTINY = 3081;
export const KING_ME = 1337;
const ORNN = "ornn";

/** The enemy shifts the Weapon of Destiny simulator test ran (research/deep-review/weapon-of-destiny/stat_sim_enemy.py)
 *  and the size of each: armor and MR as a share of usual, Health too, damage mix as physical share. */
export type DestinyShift = "armor_up" | "armor_down" | "mr_up" | "mr_down" | "hp_up" | "phys_up" | "phys_down" | "antiheal";
const DESTINY_SHIFTS: [DestinyShift, number][] = [["armor_up", 0.4], ["armor_down", 0.25], ["mr_up", 0.4], ["mr_down", 0.25], ["hp_up", 0.3], ["phys_up", 0.25], ["phys_down", 0.25], ["antiheal", 1]];

/** How far this game's enemy team is along each tested shift, 0 (usual) to 1 (the full tested shift, never past it). */
export function destinyContext(game: GameState, magicUsual: number, k: Kinds | null): Partial<Record<DestinyShift, number>> {
  const cap = (z: number) => Math.max(0, Math.min(1, z));
  const enemies = game.enemies ?? [];
  const at: Partial<Record<DestinyShift, number>> = {};
  const size = new Map(DESTINY_SHIFTS);
  const st = enemyStats(enemies, game.level ?? 18);
  if (st) {
    const q = [st.got[0] / st.usual[0], st.got[1] / st.usual[1], st.got[2] / st.usual[2]];
    at.hp_up = cap((q[0] - 1) / size.get("hp_up")!);
    at.armor_up = cap((q[1] - 1) / size.get("armor_up")!);
    at.armor_down = cap((1 - q[1]) / size.get("armor_down")!);
    at.mr_up = cap((q[2] - 1) / size.get("mr_up")!);
    at.mr_down = cap((1 - q[2]) / size.get("mr_down")!);
  }
  const magic = k ? enemyMagic(k, enemies) : null;
  if (magic !== null) {
    at.phys_up = cap((magicUsual - magic) / size.get("phys_up")!);
    at.phys_down = cap((magic - magicUsual) / size.get("phys_down")!);
  }
  if (enemies.some((e) => e.items.some((i) => ANTI_HEAL.has(base(i))))) at.antiheal = 1;
  return at;
}

/**
 * destinyFor: the champion with its Weapon of Destiny item picked for this game's enemy team (destinyEnemy). Only
 * when Weapon of Destiny is on offer or taken; otherwise, or without simulator options, the champion as it is.
 */
export function destinyFor(champ: OverlayChamp | undefined, game: GameState, taken: number[], k: Kinds | null, applied: (r: string) => void): OverlayChamp | undefined {
  const sim = champ?.destinySim;
  if (!champ || !sim?.options.length || !RULES.destinyFirst.on) return champ;
  if (!taken.includes(WEAPON_OF_DESTINY) && !(game.offer ?? []).includes(WEAPON_OF_DESTINY)) return champ;
  const at = RULES.destinyEnemy.on ? destinyContext(game, sim.magic, k) : {};
  let best = sim.options[0];
  let top = -Infinity;
  for (const o of sim.options) {
    let v = o.gain;
    for (const [s] of DESTINY_SHIFTS) v += (at[s] ?? 0) * (o.shift?.[s] ?? 0);
    if (v > top) { top = v; best = o; }
  }
  // options[0] is the usual-enemies pick (champ.destiny); a tie keeps it
  if (best === sim.options[0]) return champ;
  applied("destinyEnemy");
  return { ...champ, destiny: best.item };
}

/** masterworkValue: simulated gain from +1,000 gold of an item's own stats (Ornn's Masterwork, King Me), per champion
 *  (champKey) and base item id: [gain, se] in role-weighted points (research/slot-first/masterwork_value.py). */
export const MASTERWORK_VALUE = (masterworkValueData as unknown as { champions: Record<string, Record<string, [number, number | null]>> }).champions;

/** The owned legendary that gains most from a Masterwork-style upgrade: the path's pick unless another owned item's simulated
 *  gain beats it past simGainBar of the pair's combined noise. Without a simulator row for the path's pick, the path's pick. */
export function masterworkPick(champ: string, eligible: number[], byPath: number | null): number | null {
  const row = RULES.masterworkValue.on ? MASTERWORK_VALUE[champKey(champ)] : undefined;
  if (!row) return byPath;
  const at = byPath === null ? undefined : row[String(byPath)];
  if (byPath !== null && !at) return byPath;
  let best: number | null = null;
  let top = -Infinity;
  for (const i of eligible) {
    const v = row[String(i)];
    if (v && v[0] > top) { top = v[0]; best = i; }
  }
  if (best === null || !at) return best ?? byPath;
  if (best === byPath) return byPath;
  const b = row[String(best)];
  const sb = b[1] ?? 0;
  const sa = at[1] ?? 0;
  return b[0] - at[0] > simGainBar(Math.sqrt(sb * sb + sa * sa)) ? best : byPath;
}

/**
 * masterworkOrder: on Ornn's own app, from his level 13 until 18 (he forges for each teammate once, at levels 14-17,
 * on their first eligible Legendary by slot), the teammates in the order to forge for: the biggest simulated gain from
 * +1,000 gold of their slot-1 item's own stats first (masterworkValue's table), teammates without a simulator row after
 * them in team order. Null with fewer than two teammates holding a Legendary. Projected.
 */
export function masterworkOrder(game: GameState, k: Kinds | null): { champ: string; item: number; gain: number | null }[] | null {
  if (!RULES.masterworkOrder.on || !k || game.champ.toLowerCase() !== ORNN) return null;
  const level = game.level ?? 0;
  if (level < 13 || level >= 18) return null;
  const boots = new Set(k.boots ?? []);
  const rows: { champ: string; item: number; gain: number | null }[] = [];
  for (const a of game.allies ?? []) {
    const item = (a.items ?? []).map(ownedId).find((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !boots.has(i));
    if (item === undefined) continue;
    const v = MASTERWORK_VALUE[champKey(a.champ)]?.[String(item)];
    rows.push({ champ: a.champ, item, gain: v ? v[0] : null });
  }
  if (rows.length < 2) return null;
  const g = (r: { gain: number | null }) => r.gain ?? -Infinity;
  rows.sort((x, y) => (g(y) > g(x) ? 1 : g(y) < g(x) ? -1 : 0));
  return rows;
}

/**
 * slotFirst: Weapon of Destiny, King Me and Ornn's Masterwork upgrade the first eligible Legendary in slots 1-6. When the
 * item you'd want upgraded isn't the first one, say which to move to slot 1. `owned` is in slot order; `path` is the
 * build path, most important first; `destiny` the champion's best Weapon of Destiny item. slotAlways: with no upgrade on
 * its way, still name the item to keep in slot 1, so it is there when one comes.
 */
export function slotCue(
  game: GameState,
  taken: number[],
  path: Named[],
  destiny: number | null,
  k: Kinds | null,
  augName: (id: number) => string,
): { item: number; why: string; estimated: boolean } | null {
  if (!RULES.slotFirst.on || !k) return null;
  const boots = new Set(k.boots ?? []);
  const eligible = game.items.map(ownedId).filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !boots.has(i));
  if (eligible.length < 2) return null;
  const first = eligible[0];
  const byPath = path.map((it) => ownedId(itemId(it.icon))).find((i) => eligible.includes(i)) ?? null;
  const upgrade = masterworkPick(game.champ, eligible, byPath);
  const cue = (target: number | null, why: string, estimated: boolean) =>
    target !== null && target !== first ? { item: target, why, estimated } : null;
  if ((game.offer ?? []).includes(WEAPON_OF_DESTINY) && destiny !== null && eligible.includes(destiny))
    return cue(destiny, `Before taking ${augName(WEAPON_OF_DESTINY)}: it goes on your first Legendary (slots 1-6)`, false);
  const me = game.champ.toLowerCase() === ORNN;
  const ornn = (game.allies ?? []).find((a) => a.champ.toLowerCase() === ORNN);
  if ((me && (game.level ?? 0) >= 11 && (game.level ?? 0) < 13) || (!me && ornn && ornn.level >= 13 && ornn.level <= 17))
    return cue(upgrade, me ? "Masterwork at level 13 upgrades your first Legendary (slots 1-6)" : "Ornn's Masterwork upgrades your first Legendary (slots 1-6)", true);
  if (taken.includes(KING_ME))
    return cue(upgrade, `${augName(KING_ME)} upgrades your first Legendary when you enter the enemy gate`, true);
  if (!RULES.slotAlways.on) return null;
  // K/DA's extra screen (between the 2nd and 3rd regular ones) can offer it too (Nico 2026-12-24; his K/DA Zeri game
  // 2026-12-20 had it as her 3rd pick), so it stays possible until three augments are taken there
  const destinyScreens = headlinerKey(game.headliner) === "kda" ? 3 : 2;
  if (!taken.includes(WEAPON_OF_DESTINY) && taken.length < destinyScreens && destiny !== null && eligible.includes(destiny))
    return cue(destiny, `In case ${augName(WEAPON_OF_DESTINY)} is offered: it upgrades your first Legendary (slots 1-6)`, true);
  if (!me && ornn && ornn.level < 13) return cue(upgrade, "Ornn's Masterwork (his levels 14-17) upgrades your first Legendary (slots 1-6)", true);
  return cue(upgrade, `In case of ${augName(KING_ME)} or an ally Ornn: they upgrade your first Legendary (slots 1-6)`, true);
}
/**
 * destinyBound: what Weapon of Destiny's offer is worth more or less for the Legendary it would bind, in points: the
 * first finished Legendary in slots 1-6 (`items` in slot order), at its real lift as the champion's Weapon. 0 with no
 * Legendary finished (the Weapon is still yours to pick) or no data for the item.
 */
export function destinyBoundPoints(champ: Pick<OverlayChamp, "destinyLift"> | null | undefined, items: number[], k: Kinds | null): number {
  if (!RULES.destinyBound.on || !k || !champ?.destinyLift) return 0;
  const boots = new Set(k.boots ?? []);
  const first = items.map(ownedId).find((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !boots.has(i));
  return first === undefined ? 0 : champ.destinyLift[String(first)] ?? 0;
}
/** augment -> item -> [build, early, holders, builders, z build, z early]: build = extra share of holders who finish
 *  the item, early = extra share with it as 1st/2nd legendary, both EB-shrunk (tools/augment_item_shift.py, DeepARAM-PC). */
/** Lean-in table (data/estimates/augment_lean_in.py): per augment, the items worth building around it (kit stat its text
 *  scales with + holders build it more, or a measured damage-share gain), whether its own number scales with that stat,
 *  and pairs where following the pull did clearly worse (z >= 3), which no rule may push. */
export type LeanIn = { name: string; items: number[]; how: "measured" | "kit" | null; kit: string[]; scaling: boolean; blocked: number[]; blockedVsSquishy?: number[] };
export const LEAN_IN = (augmentLeanInData as unknown as { pairs: Record<string, LeanIn> }).pairs;
// Simulator Upgrade timing per augment and champion (champKey): the upgraded item and the slot it wins from.
const UPGRADE_TIMING = (upgradeTimingData as { augments: Record<string, Record<string, { item: number; slot: number }>> }).augments;
/** Simulator timing of a converter augment's items per champion (converterTiming): the first legendary slot the item
 *  beats the planned one with the augment (null: never), and how much the augment adds to its lead (gain, pts). */
/** Champions whose simulated kit stays under their real share of team damage at every attack rate (sim-vs-real fit_rates). */
export const SIM_KIT_SHORT = new Set(Object.keys((simKitShortData as { champions: Record<string, number> }).champions));
export const CONVERTER_TIMING = (converterTimingData as { augments: Record<string, Record<string, Record<string, { slot: number | null; without: number | null; gain: number | null; se?: number | null }>>> }).augments;
/** converterTiming's bar before simNoise: a fixed 2-point gain. */
export const CONVERTER_GAIN = 2;
/** simNoise floor: under a 1% gap the simulator orders a champion's items like real games no better than a coin flip
 *  (research/deep-review/sim-vs-real/item-margin.json). */
export const SIM_GAIN_FLOOR = 1;
/** The gain a simulator result must reach to count: the floor, or twice its seed noise if larger (simNoise). */
export const simGainBar = (se?: number | null) => (RULES.simNoise.on && se != null ? Math.max(SIM_GAIN_FLOOR, 2 * se) : CONVERTER_GAIN);
/** augmentOpens: per augment and champion (champKey), the item the augment opens (research/breakpoints/opens_rule.py). */
// converterBeats: items a held converter makes strictly better than another of their kind (data/converter-beats.json)
export type ConverterBeat = {
  augment: number; augmentName: string; replaces: number; by: number; was: string; now: string; givesUp: string[]; gold: number;
  /** Simulator tier: only these champions (champKey), with the card's own why (Projected). */
  champions?: string[]; why?: string;
  /** Which generator made the row: converter_waste (a zeroed-scaling item's sim-best replacement after a switch). */
  source?: string;
  /** converter_waste: confirmed alternates, best first, for when `by` is already planned or owned. */
  alts?: { by: number; why: string }[];
};
export const CONVERTER_BEATS: ConverterBeat[] = (converterBeatsData as { pairs: ConverterBeat[] }).pairs;
/** styleAugShift: champKey -> style -> augment id -> real points the style adds to the card vs the default style. */
export const STYLE_AUG_SHIFT: Record<string, Record<string, Record<string, number>>> =
  (styleAugShiftData as { champions: Record<string, Record<string, Record<string, number>>> }).champions;
/** headlinerAnvils: augment id -> real points a True Damage game's Stat Anvils add to the card. */
export const TRUE_DAMAGE_ANVILS: Record<string, number> = (headlinerAnvilsData as { true_damage: Record<string, number> }).true_damage;
/** augmentRound: augment id -> points at augment pick 1-4 over its lift across all picks (a pick it is rarely taken at has its nearest usual pick's). */
export const AUGMENT_ROUND: Record<string, (number | null)[]> = (augmentRoundData as { augments: Record<string, (number | null)[]> }).augments;
/** augmentRound: what taking augment `id` at regular round `round` (1-4) adds to its usual lift; 0 without a row. */
export function roundPoints(id: number, round: number | null): number {
  if (!RULES.augmentRound.on || round === null) return 0;
  return (AUGMENT_ROUND[String(id)] ?? AUGMENT_ROUND[String(id + 1000)])?.[round - 1] ?? 0;
}
/** ownedItemAugments: champion key -> augment id -> item -> the champion's own points where they differ from the pooled row. */
export const AUGMENT_ITEM_CHAMP: Record<string, Record<string, Record<string, number>>> =
  (augmentItemChampData as { champions: Record<string, Record<string, Record<string, number>>> }).champions;
/** ownedItemAugments: points the finished items you own add to augment `id` on `champ` (the champion's own row when it
 *  has one, else the pooled row when clear by 2 standard errors; each item once, the mean over items with a row). */
export function ownedItemPoints(id: number, items: number[] = [], champ = ""): number {
  if (!RULES.ownedItemAugments.on || !items.length) return 0;
  const t = AUGMENT_ITEM_POINTS[String(id)] ?? AUGMENT_ITEM_POINTS[String(id + 1000)];
  const c = AUGMENT_ITEM_CHAMP[champKey(champ)];
  const ct = c ? c[String(id)] ?? c[String(id + 1000)] : undefined;
  if (!t && !ct) return 0;
  // each item's row is measured on its own buyers, who mostly own the build's other items too, so several owned items
  // are one piece of evidence about the build: their mean, not their sum
  let sum = 0, n = 0;
  for (const i of new Set(items.map(ownedId))) {
    const own = ct?.[String(i)];
    const p = t?.[String(i)];
    if (own !== undefined) { sum += own; n++; }
    else if (p && Math.abs(p[0]) >= 2 * p[1]) { sum += p[0]; n++; }
  }
  return n ? Math.round((sum / n) * 100) / 100 : 0;
}
export const AUGMENT_OPENS: Record<string, Record<string, { slot: number; item: number; vs: number; gain: number; alts: number[]; projected?: boolean; nico?: boolean }>> = Object.fromEntries(
  Object.entries((augmentOpensData as { augments: Record<string, Record<string, { slot: number; item: number; vs: number; gain: number; alts: number[]; projected?: boolean; nico?: boolean }>> }).augments)
    // as buyable base ids: the simulator names Rite of Ruin by its Mayhem id 123430, the path by 3430 (Annie's Rite of
    // Ruin never matched, so its listed alternative went in instead), and a turned form by the item you buy (ownedId:
    // Muramana is Manamune, Seraph's Embrace Archangel's Staff, Fimbulwinter Winter's Approach); 144 openings named the
    // turned form, which has no recipe, so they never joined a path (2026-12-07, Juiced's Muramana on Akshan)
    .map(([a, v]) => [a, Object.fromEntries(Object.entries(v).map(([c, o]) => [c, { ...o, item: ownedId(o.item), vs: ownedId(o.vs), alts: o.alts.map(ownedId) }]))]));
/** Outlaw's Grit stacks each kit holds (gritStacks; data/estimates/grit_stacks.py), by champKey. */
export const GRIT_STACKS = (gritStacksData as { champions: Record<string, { stacks: number }> }).champions;
const SHIFT_ALL = (augmentShiftData as { pairs: Record<string, Record<string, number[]>> }).pairs;
const dropPairs = (drop: (a: string, i: number) => boolean): Record<string, Record<string, number[]>> =>
  Object.fromEntries(Object.entries(SHIFT_ALL).map(([a, m]) => [a, Object.fromEntries(Object.entries(m).filter(([i]) => !drop(a, Number(i))))]));
/** Augment pulls the engine follows against 2+ enemy frontliners: pairs that did clearly worse are out. */
const SHIFT_VS_FRONT = dropPairs((a, i) => RULES.leanIn.on && !!LEAN_IN[a]?.blocked.includes(i));
/** Against squishier teams also without pairs that did worse there and aren't contradicted vs 2+ frontliners
 *  (Dual Wield -> BotRK: Nico 2026-11-24, BotRK is best vs high health). */
const SHIFT_VS_SQUISHY = dropPairs((a, i) => RULES.leanIn.on && (!!LEAN_IN[a]?.blocked.includes(i) || !!LEAN_IN[a]?.blockedVsSquishy?.includes(i)));
/** The pulls in use: plan() picks the set for this game's enemy frontline before anything reads it. */
export let AUGMENT_SHIFT: Record<string, Record<string, number[]>> = SHIFT_VS_SQUISHY;
/** Enemy frontliners (Warden/Vanguard/Juggernaut) for the pull set. */
export function shiftTableFor(frontliners: number) {
  AUGMENT_SHIFT = frontliners >= 2 ? SHIFT_VS_FRONT : SHIFT_VS_SQUISHY;
}
/** Path positions an item moves per 1.0 of shrunk early pull (Wooglet's -> Rabadon's 0.52 moves it ~4 places). */
export const SHIFT_ORDER_GAIN = 8;
/** augmentRush gates before pairFdr: build-share z, early-buy z, and build-share lift (21 pairs passed on the 2026-11-24 data). */
export const RUSH_Z_BUILD = 3, RUSH_Z_EARLY = 2, RUSH_LIFT = 0.15;
/** pairFdr false-discovery rate: at most this share of the pairs that pass are expected to pass by chance. */
export const PAIR_FDR_Q = 0.05;
/** Complementary error function (Numerical Recipes erfcc, error under 1.2e-7). */
function erfc(x: number): number {
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807
    + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
/** Benjamini-Hochberg: the smallest z that passes among these one-sided z scores at false-discovery rate q (Infinity: none). */
export function bhBar(zs: number[], q = PAIR_FDR_Q): number {
  const s = zs.filter(Number.isFinite).sort((a, b) => b - a);
  let bar = Infinity;
  s.forEach((z, r) => { if (0.5 * erfc(z / Math.SQRT2) <= (q * (r + 1)) / s.length) bar = z; });
  return bar;
}
const SHIFT_ROWS = Object.values(SHIFT_ALL).flatMap((m) => Object.values(m));
/** pairFdr bars over every augment -> item pull in the data: the build z first (all pairs), then the early z among the
 *  pairs whose build pull passed. */
export const FDR_Z_BUILD = bhBar(SHIFT_ROWS.map((v) => v[4]));
export const FDR_Z_EARLY = bhBar(SHIFT_ROWS.filter((v) => v[4] >= FDR_Z_BUILD).map((v) => v[5]));
/** The z bars an augment -> item pull must reach to rush (augmentRush) or count as an early buy. The item the augment
 *  itself upgrades skips the early test (Nico 2026-11-29: "Rushing item tied to augment that upgrades it is typically best move"). */
export function rushBars(a: number, i: number): { build: number; early: number } {
  if (!RULES.pairFdr.on) return { build: RUSH_Z_BUILD, early: RUSH_Z_EARLY };
  const up = UPGRADES[a]?.includes(i) || UPGRADES[a % 1000 + 1000]?.includes(i);
  return { build: FDR_Z_BUILD, early: up ? -Infinity : FDR_Z_EARLY };
}
const rushPass = (a: number, i: number, v: number[]) => { const b = rushBars(a, i); return v[4] >= b.build && v[5] >= b.early; };
/** Shrunk build pull before an item outside your path becomes a swap (10 points more holders build it). */
export const SHIFT_SWAP_MIN = 0.1;
/** Converter augments (data/estimates/augment_converters.py): the kind of item the augment re-prices and the items of
 *  that kind its holders build most; `on` is false if archive players following it did clearly worse. */
export type Converter = { name: string; kind: string; champs: "ap" | "ad" | null; does: string; items: number[]; on: boolean };
export const CONVERTERS = (augmentConvertersData as unknown as { pairs: Record<string, Converter> }).pairs;
/** ADAPt (AD -> AP) and EscAPADe (AP -> AD), both id generations. */
export const TO_AP = new Set([1205, 205]), TO_AD = new Set([1206, 206]);
/** converterSimFlip: simulator lead of the style a converter switches to over the unswitched path, both holding it
 *  (converter-flips.json: augment -> champion -> style -> [lead %, standard error]). */
export const CONVERTER_FLIPS = (converterFlipsData as unknown as { augments: Record<string, Record<string, Record<string, number[]>>> }).augments;
/** converterRealFlip: the switched style's real lead over the converter's holders: [points, z, style games, holder games]. */
export const CONVERTER_REAL = (converterFlipsData as unknown as { real?: Record<string, Record<string, Record<string, number[]>>> }).real ?? {};
/** False where the simulator scores the converter's switch to this style clearly worse (converterSimFlip), unless real
 *  games clearly favor it (converterRealFlip). */
export function converterFlipOk(a: number, champ: string, st: string): boolean {
  if (!RULES.converterSimFlip.on || !(TO_AP.has(a) || TO_AD.has(a))) return true;
  const r = CONVERTER_FLIPS[String(TO_AP.has(a) ? 1205 : 1206)]?.[champKey(champ)]?.[st];
  if (!r || r[0] > -Math.max(1, 2 * r[1])) return true;
  // converterRealFlip: real games clearly favor the switch (the style beats the converter's holders, z >= 4)
  const real = CONVERTER_REAL[String(TO_AP.has(a) ? 1205 : 1206)]?.[champKey(champ)]?.[st];
  return RULES.converterRealFlip.on && !!real && real[0] > 0 && real[1] >= 4;
}
/** Measured enough to drop "(estimated)": z >= 4 with 50+ holders. */
const shiftSure = (v: number[] | undefined, at: 0 | 1) => !!v && Math.abs(v[4 + at]) >= 4 && v[2 + at] >= 50;
/** Sum of the taken augments' pulls on an item: [build, early, the augment pulling hardest early, sure]. */
export function shiftOf(taken: number[], id: number): { build: number; early: number; by: number | null; sure: boolean } {
  let build = 0, early = 0, by: number | null = null, top = 0, sure = false;
  if (!RULES.augmentShift.on) return { build, early, by, sure };
  for (const a of taken) {
    const v = AUGMENT_SHIFT[String(a)]?.[String(id)];
    if (!v) continue;
    build += v[0]; early += v[1];
    if (Math.abs(v[1]) > top) { top = Math.abs(v[1]); by = a; sure = shiftSure(v, 1); }
  }
  return { build, early, by, sure };
}

/** A style build for a champion with none of that style: the style's usual items over all champions. */
export function classBuild(picks: Picks, k: Kinds, style: string, magic: boolean, rules: ItemRules): [number[], number[]] | null {
  const score: Record<number, number> = {}, core: Record<number, number> = {};
  for (const builds of Object.values(picks.builds ?? {}))
    for (const [st, share, , c3, rest] of builds) {
      if (st !== style) continue;
      c3.forEach((id) => { score[id] = (score[id] ?? 0) + share; core[id] = (core[id] ?? 0) + share; });
      rest.forEach((id, i) => { score[id] = (score[id] ?? 0) + share * (1 - i * 0.15); });
    }
  const fits = (id: number) => { const t = k.items[String(base(id))] ?? []; return style === "tank" || t.includes(magic ? "ap" : "ad"); };
  const ids = Object.keys(score).map(Number).filter(fits);
  const pickFree = (cands: number[], n: number, keep: number[]) => {
    const out: number[] = [];
    for (const id of cands) if (out.length < n && ![...keep, ...out].some((o) => rules.clash(o, id))) out.push(id);
    return out;
  };
  const byCore = pickFree([...ids].sort((a, b) => (core[b] ?? 0) - (core[a] ?? 0)), 3, []);
  const rest = pickFree(ids.filter((id) => !byCore.includes(id)).sort((a, b) => score[b] - score[a]), 5, byCore);
  return byCore.length === 3 ? [byCore, rest] : null;
}

/**
 * ownStyleBuild: a switched build from the champion's OWN games only (OverlayChamp.bought: its legendaries with 1,000+
 * games), most bought first: no items from other champions' builds (Nico 2026-11-29: "make sure no champs are pulling
 * from others since every case is unique"). A damage-type switch (`type`) takes the items of that type (hybrids count:
 * Xin Zhao's AP is Dusk and Dawn, Statikk Shiv, Riftmaker...); a style switch (on-hit, tank...) takes the items of that
 * style (an item counts for a style when any build of that style lists it: a fact about the item) and, except on-hit,
 * of the champion's damage type. Null with fewer than three: no switch.
 */
export function ownBuild(bought: [number, number][] | undefined, picks: Picks, k: Kinds, rules: ItemRules, want: { type: "ap" | "ad" } | { style: string; magic: boolean }): [number[], number[]] | null {
  if (!bought?.length) return null;
  const tags = (id: number) => k.items[String(base(id))] ?? [];
  const member = "style" in want ? new Set(Object.values(picks.builds ?? {}).flatMap((b) => b.filter(([st]) => st === want.style).flatMap(([, , , c3, rest]) => [...c3, ...rest].map(base)))) : null;
  const fits = (id: number) => {
    const t = tags(id);
    if ("type" in want) return t.includes(want.type);
    if (!member!.has(base(id))) return false;
    if (want.style === "tank") return !t.includes("ap") && !t.includes("ad");
    return want.style === "onhit" || t.includes(want.magic ? "ap" : "ad");
  };
  // a type switch needs the champion's own players to build items of ONLY that type (hybrids fit the old type too) at
  // least TYPE_MIN of their buys: Teemo's AD buys are Statikk Shiv and Nashor's (AP too), pure AD about 1%, so Scopier
  // Weapons keeps him AP (Nico 2026-11-29: "otherwise still build ap for on-hit"); Twitch's pure AP is about 8%
  if ("type" in want) {
    const other = want.type === "ap" ? "ad" : "ap";
    const leg = bought.filter(([id]) => (k.recipes[base(id)]?.[1] ?? 0) >= 2000 && !k.boots.includes(base(id)));
    const all = leg.reduce((t, [, g]) => t + g, 0);
    const pure = leg.filter(([id]) => tags(id).includes(want.type) && !tags(id).includes(other)).reduce((t, [, g]) => t + g, 0);
    if (!all || pure / all < TYPE_MIN) return null;
  }
  const seen = new Set<number>();
  const ids = bought.map(([id]) => base(id)).filter((id) => {
    if (seen.has(id) || !k.recipes[id] || k.boots.includes(id) || (k.recipes[id]?.[1] ?? 0) < 2000 || !fits(id)) return false;
    seen.add(id);
    return true;
  });
  const out: number[] = [];
  for (const id of ids) if (out.length < 8 && !out.some((o) => rules.clash(o, id))) out.push(id);
  return out.length >= 3 ? [out.slice(0, 3), out.slice(3)] : null;
}

/** styleWorth: win points the held augments move from build `cur` to build `to` among the champion's own players; 0 where
 *  no data covers both. */
export function styleShift(champ: string, taken: number[], cur: string | null | undefined, to: string): number {
  const hs = HOLDER_STYLE[keyIn(HOLDER_STYLE, champ) ?? ""];
  if (!cur || !hs?.styles[cur] || !hs.styles[to]) return 0;
  return 100 * taken.map((a) => hs.augments[String(a)]).reduce((n, r) => (r?.[cur] && r[to] ? n + r[to][0] - r[cur][0] : n), 0);
}

export type BuildPick = { list: Named[]; style: string | null; core: number | null; because?: string; classWide?: boolean; niche?: boolean; holder?: boolean };

/**
 * The build to follow: the champion's usual one or, once the augments you took point to another style (on-hit, AP,
 * tank...), that style: the champion's own build of it if players make one, else the class-wide style build. Only
 * what you haven't bought is re-planned: items you own stay.
 */
export function pickBuild(base0: Named[], picks: Picks | null, k: Kinds | null, champ: string, taken: number[], owned: Set<number>, rules: ItemRules,
  forced: { style: string; because: string; magic: boolean; type?: "ap" | "ad" } | null = null, baseStyle: string | null = null, bought?: [number, number][],
  planned: Set<number> = new Set()): BuildPick {
  if (!k || !picks) return { list: base0, style: null, core: null };
  if (!forced && (!(RULES.augmentReplan.on || RULES.measuredReplan.on) || !taken.length)) return { list: base0, style: null, core: null };
  const ck = keyIn(picks.builds, champ);
  const styles = ck ? picks.builds![ck] : [];
  const votes: Record<string, number> = {}, because: Record<string, number> = {};
  // nicheIntent: a niche style's trigger switches the build alone only when it converts one damage type into the other
  // (ADAPt, escAPADe) or most of its holders switch type (typeSwitchAlone); any other trigger waits for a second signal:
  // another of that style's triggers, or an item of that style's core or later list you own that the main build doesn't have.
  // The main build is the one the app follows: the most played style's lists and the path itself (`planned`, before the
  // items you own were put in). An item the path told you to buy is no second signal: Olaf's fighter path holds Infinity
  // Edge (a card swap), so buying it with Upgrade Collector flipped him to his crit niche build (2026-12-26).
  const mainItems = new Set([...(styles[0] ? [...styles[0][3], ...styles[0][4]].map(ownedId) : []), ...planned]);
  // An item one of your augments calls for itself (its quest, its upgrade, its rush) is no second signal: you bought it
  // because the plan said so (interaction sweep 2026-12-05: Ultra Hydra rushes Profane Hydra on Irelia, and buying it
  // flipped her to the lethality niche build whose core holds it).
  // A converter's own item (ADAPt, escAPADe: Hextech Gunblade) is one too: where converterSimFlip held the switch back,
  // buying the item the plan named mustn't flip the build anyway (sweep 2026-12-06: Fiora with escAPADe went AP on Gunblade).
  const pulled = (i: number) => taken.some((a) => !!QUEST_ITEMS[a]?.includes(i) || QUEST_REWARDS[a] === i || !!UPGRADES[a]?.includes(i)
    || ((TO_AP.has(a) || TO_AD.has(a)) && !!CONVERTERS[String(a)]?.items.includes(i))
    || (() => { const v = AUGMENT_SHIFT[String(a)]?.[String(i)]; return !!v && rushPass(a, i, v) && v[0] >= RUSH_LIFT; })());
  const intent = (st: string, trig: number[]) =>
    !RULES.nicheIntent.on || taken.some((a) => trig.includes(a) && ((TO_AP.has(a) || TO_AD.has(a)) ? converterFlipOk(a, champ, st) : typeSwitchAlone(a)))
    || taken.filter((a) => trig.includes(a)).length >= 2
    || (() => { const f = styles.find(([y]) => y === st); return [...(f?.[3] ?? []), ...(f?.[4] ?? [])]; })().some((i) => !mainItems.has(ownedId(i)) && owned.has(ownedId(i)) && !pulled(ownedId(i)));
  // holderStyle: where the champion's own holders of an augment show how it moves each of the champion's build styles
  // (its core items' win rate with the augment against without, holder-built share), that decides the augment's vote: the
  // cross-champion switch (measuredReplan: Ethereal Weapon to on-hit) and its other style votes give way for the styles
  // the data covers. Another style wins the vote when the held augments add HOLDER_MARGIN or more to it over the path's
  // style, its own win rate plus that still lead by HOLDER_MARGIN, and more holders of the augment that moves it most build it.
  let holderSt = "";
  const hs = RULES.holderStyle.on ? HOLDER_STYLE[keyIn(HOLDER_STYLE, champ) ?? ""] : undefined;
  const cur = baseStyle ?? styles[0]?.[0];
  const hsRow = (a: number) => (hs && cur && hs.styles[cur] ? hs.augments[String(a)] : undefined);
  const covered = (a: number, st: string) => !!hsRow(a)?.[st] && !!hsRow(a)?.[cur!];
  if (hs && cur && hs.styles[cur]) {
    let best: { st: string; net: number; by: number } | null = null;
    for (const st of Object.keys(hs.styles)) {
      if (st === cur || !styles.some(([y]) => y === st)) continue;
      const held = taken.filter((a) => covered(a, st));
      if (!held.length) continue;
      const moved = (a: number) => hsRow(a)![st][0] - hsRow(a)![cur][0];
      const shift = held.reduce((n, a) => n + moved(a), 0);
      const net = shift + hs.styles[st][0] - hs.styles[cur][0];
      const by = held.reduce((m, a) => (moved(a) > moved(m) ? a : m), held[0]);
      if (shift >= HOLDER_MARGIN && net >= HOLDER_MARGIN && hsRow(by)![st][1] > hsRow(by)![cur][1] && (!best || net > best.net)) best = { st, net, by };
    }
    if (best) { votes[best.st] = (votes[best.st] ?? 0) + 3; because[best.st] = best.by; holderSt = best.st; }
  }
  for (const id of taken) {
    // Niche builds (nicheBuilds): the champion's own niche style that this augment unlocks.
    if (RULES.nicheBuilds.on)
      for (const [st, , , , , triggers] of styles)
        if (triggers?.includes(id) && intent(st, triggers)) { votes[st] = (votes[st] ?? 0) + 3; because[st] = id; }
    const measured = RULES.measuredReplan.on && MEASURED_SWITCHES[id] ? [MEASURED_SWITCHES[id]] : undefined;
    const strong = measured ?? (RULES.augmentReplan.on ? BUILD_CHANGERS[id] : undefined);
    for (const st of strong ?? (RULES.augmentReplan.on ? picks.styles[id] : undefined) ?? []) {
      // converterSimFlip: a converter's own vote doesn't push a style the simulator scores clearly worse with it
      if (!converterFlipOk(id, champ, st)) continue;
      // holderStyle: the champion's own holders decide between the styles their data covers
      if (covered(id, st)) continue;
      votes[st] = (votes[st] ?? 0) + (strong ? 3 : 1);
      if (strong) because[st] = id;
    }
  }
  // the items you bought re-plan only when no augment switched the build
  // Candidates by votes (at equal votes a style the champion has its own build for goes first), then the style your
  // items point to. A style that can't make a plan (no own build, no class build) doesn't block the next one.
  // votesFitOwned: a style vote gives way once the finished items you own of the other damage type outnumber its type's
  // (not while a type converter is held: ADAPt or escAPADe makes the other type's items that style's own)
  if (RULES.votesFitOwned.on && !taken.some((a) => TO_AP.has(a) || TO_AD.has(a))) {
    const tg = (i: number, t: string) => (k.items[String(i)] ?? []).includes(t);
    const fin = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(i));
    const n = (t: string) => fin.filter((i) => tg(i, t) && !tg(i, t === "ap" ? "ad" : "ap")).length;
    for (const x of Object.keys(votes)) { const t = STYLE_TYPE[x]; if (t && n(t === "ap" ? "ad" : "ap") > n(t)) delete votes[x]; }
  }
  const own = (x: string) => (styles.some(([y]) => y === x) ? 0 : 1);
  const cands: [string, number][] = Object.entries(votes).sort((x, y) => y[1] - x[1] || own(x[0]) - own(y[0]));
  if (forced && !votes[forced.style]) cands.push([forced.style, 3]);
  let st = "", byItems = false, found: (typeof styles)[number] | undefined, plan: number[][] | null = null;
  for (const [x, n] of cands) {
    st = x;
    byItems = !!forced && x === forced.style && !votes[x];
    // the path already is that style: the default card's own style (baseStyle; the card shows the best DeepScore build,
    // which isn't always the most played: AD Ashe and Ezreal's paths with AP at 92% of games), else the most played one
    if ((baseStyle ?? styles[0]?.[0]) === x) return { list: base0, style: null, core: null };
    found = styles.find(([y]) => y === x);
    plan = found ? [found[2].slice(0, 1), found[3], found[4]] : null;
    if (!plan && n >= 3 && (RULES.augmentReplan.on || byItems)) {
      const magic = byItems ? forced!.magic : (Object.entries(k.champions).find(([a]) => a.toLowerCase() === champ.toLowerCase())?.[1] ?? 0.5) > 0.5;
      // ownStyleBuild: the champion's own items of that type or style, never a build pooled over every champion
      const cb = !RULES.ownStyleBuild.on ? classBuild(picks, k, x, magic, rules)
        : ownBuild(bought, picks, k, rules, forced && x === forced.style && forced.type ? { type: forced.type } : { style: x, magic });
      const boots = base0.find((it) => k.boots.includes(itemId(it.icon)));
      if (cb) plan = [boots ? [itemId(boots.icon)] : [], cb[0], cb[1]];
    }
    if (plan) break;
  }
  if (!plan) return { list: base0, style: null, core: null };
  const prefix = (base0[0]?.icon ?? "").replace(/\d+\.png$/, "");
  // build lists mix plain ids and Mayhem ids; the art for finished items sits under the Mayhem id (22 + id)
  const mk = (id: number): Named | null => {
    // ids as the game reports them (The Collector's 667666 is 6676); an item the data doesn't know is left out
    const b = ICON_ID[id] ?? base(id);
    if (!k.recipes[b]) return null;
    const fin = id >= 220000 || (k.recipes[b]?.[1] ?? 0) >= 2000;
    return { name: k.recipes[b][0], icon: `${prefix}${ICON_ID[id] ? id : fin ? 220000 + b : b}.png` };
  };
  const fresh = [...plan[0].slice(0, 1), ...plan[1], ...plan[2]].flatMap((id) => mk(id) ?? []);
  // plain Boots and Slightly Magical Boots are tier 1: holding them still leaves the new style's boots to buy (Kai'Sa
  // switching to AP with Ethereal Weapon kept plain Boots as her sixth item and never planned Sorcerer's Shoes)
  const t1 = (i: number) => TIER1_BOOTS.has(i);
  const kept = byItems ? [...owned].filter((i) => !t1(i) && ((k.recipes[i]?.[1] ?? 0) >= 2000 || k.boots.includes(i))).flatMap((i) => base0.find((it) => ownedId(itemId(it.icon)) === i) ?? mk(i) ?? [])
    : [...base0.filter((it) => owned.has(itemId(it.icon)) && !t1(itemId(it.icon))), ...[...owned].filter((i) => !t1(i) && k.boots.includes(i) && !base0.some((it) => itemId(it.icon) === i)).flatMap((i) => mk(i) ?? [])];
  const keptIds = kept.map((it) => itemId(it.icon));
  const list: Named[] = [...kept];
  // boots you own are your boots: the new style's boots aren't added on top
  const hasBoots = keptIds.some((i) => k.boots.includes(i));
  for (const it of fresh) {
    const id = itemId(it.icon);
    if (keptIds.includes(id) || (hasBoots && k.boots.includes(id)) || list.some((x) => rules.clash(itemId(x.icon), id))) continue;
    list.push(it);
  }
  const why = byItems ? forced!.because : because[st] ? (picks.augments[because[st]]?.[0] ?? "") : "";
  const sized = list.slice(0, 6);
  const niche = !!found?.[5]?.length && found[5]!.includes(because[st]);
  return { list: sized, style: STYLE_NAMES[st] ?? st, core: Math.min(sized.length, (plan[0].length ? 1 : 0) + 3), because: why, classWide: !found && !RULES.ownStyleBuild.on, ...(niche ? { niche: true } : {}), ...(holderSt && holderSt === st && !byItems ? { holder: true } : {}) };
}

/**
 * One pick per 4th/5th/6th item slot: an owned item from the slot's list, else the site's "full" path pick, else the
 * slot's first item, never one that clashes with the core or an earlier pick. Null without slot data.
 */
export function laterPicks(champ: OverlayChamp | undefined, owned: Set<number>, rules: ItemRules): { slot: number; it: Named; alts: Named[] }[] | null {
  const slots = champ?.laterSlots;
  if (!slots?.length) return null;
  const used = (champ?.items ?? []).map((it) => itemId(it.icon));
  const ok = (id: number) => !used.includes(id) && !used.some((u) => rules.clash(u, id));
  const fullRest = (champ?.full ?? []).filter((it) => it?.icon && !used.includes(itemId(it.icon)));
  // Six items in all, boots included, as on the site's card (lib/card-score.ts fullPicks).
  const room = Math.max(0, 6 - (champ?.items ?? []).length);
  const out: { slot: number; it: Named; alts: Named[] }[] = [];
  // A slot with nothing left to give (all its options taken or in a limit group with an item already in: Back To Basics
  // drops Malignance, and Zilean's 5th-slot options Cryptbloom and Void Staff share a group) is skipped, and the next
  // slot fills the place, so the path still has six items (2026-11-28 replay: 5-item paths with Back To Basics).
  for (const s of [...slots].sort((a, b) => a.slot - b.slot)) {
    if (out.length >= room) break;
    // the full path's next pick not yet placed, with the slot's own row for it when it has one (that row carries the
    // near-tie flag). Not the full path's n-th item: an owned item that took an earlier slot in place of the full path's
    // pick would skip that pick for good (Nico's Morgana game 2026-12-06: Shadowflame bought for the 5th slot, so the
    // 6th became the full path's 6th, Cryptbloom, and Rabadon's Deathcap, its 5th, left the path; he bought it next)
    const fr = fullRest.find((x) => ok(itemId(x.icon))) ?? null;
    const pick = fr ? [(s.items ?? []).find((x) => itemId(x.icon) === itemId(fr.icon)) ?? fr] : [];
    const items = [...pick, ...(s.items ?? []).filter((x) => !pick.length || itemId(x.icon) !== itemId(pick[0].icon))];
    const free = items.filter((it) => ok(itemId(it.icon)));
    const it = free.find((x) => owned.has(itemId(x.icon))) ?? free[0];
    if (!it) continue;
    used.push(itemId(it.icon));
    out.push({ slot: s.slot, it, alts: free.filter((x) => x !== it).slice(0, 2) });
  }
  return out.length ? out : null;
}

/** partPick: the simulator's order of each card item's parts, by champion (research/death-shopping/part_ranks.py). */
/** fullBuildShop: per champion and level, [Iron, Sorcery, Wrath, Stat Anvil] value per fight (simulator), minutes left
 *  once a level is reached and gold per minute at a level (archive). */
const ELIXIR_VALUES = elixirValuesData as unknown as { minutesLeft: Record<string, number>; gpm: Record<string, number>; champions: Record<string, Record<string, number[]>> };
const ELIXIRS = [2138, 2139, 2140];
/** Mean minutes left at a level: halfway between reaching it and reaching the next (half of what's left at 18). */
export function minutesLeft(level: number): number {
  const at = (l: number) => ELIXIR_VALUES.minutesLeft[String(Math.min(18, Math.max(6, l)))] ?? 0;
  const lv = Math.min(18, Math.max(6, Math.floor(level)));
  return Math.max(1, lv >= 18 ? at(18) / 2 : (at(lv) + at(lv + 1)) / 2);
}
/** [Iron, Sorcery, Wrath, Stat Anvil, next item per 1,000 gold] value per fight at a level (between the simulated
 *  levels: linear), or null. */
export function elixirValues(champ: string, level: number): number[] | null {
  const c = ELIXIR_VALUES.champions[keyIn(ELIXIR_VALUES.champions, champ) ?? ""];
  if (!c) return null;
  const ls = Object.keys(c).map(Number).sort((a, b) => a - b);
  if (!ls.length) return null;
  const lv = Math.min(ls[ls.length - 1], Math.max(ls[0], level));
  const hi = ls.find((l) => l >= lv) ?? ls[ls.length - 1];
  const lo = [...ls].reverse().find((l) => l <= lv) ?? ls[0];
  const a = c[String(lo)], b = c[String(hi)];
  const f = hi === lo ? 0 : (lv - lo) / (hi - lo);
  return a.map((x, i) => x + (b[i] - x) * f);
}
/** The Stat Bonus and elixirs worth buying with this gold: the best set of at most two by value over the time left
 *  (an elixir for min(3, minutes left), the anvil for all of them) less `perGold` times its price (what that gold is
 *  worth toward later buys; `anvilPerGold` for the anvil), positive values only, running elixirs skipped. Ids in the order bought (the anvil first). */
export function consumablePick(vals: number[], left: number, gold: number, running: number[] = [], perGold = 0, anvilPerGold = perGold): number[] {
  const cands: [number, number, number][] = [[STAT_BONUS, 750, vals[3] * left - anvilPerGold * 750]];
  ELIXIRS.forEach((id, i) => { if (!running.includes(id)) cands.push([id, 500, vals[i] * Math.min(3, left) - perGold * 500]); });
  const good = cands.filter((c) => c[2] > 0);
  let best: number[] = [], bestV = 0;
  for (let i = 0; i < good.length; i++) {
    if (good[i][1] <= gold && good[i][2] > bestV) { best = [good[i][0]]; bestV = good[i][2]; }
    for (let j = i + 1; j < good.length; j++)
      if (good[i][1] + good[j][1] <= gold && good[i][2] + good[j][2] > bestV) { best = [good[i][0], good[j][0]]; bestV = good[i][2] + good[j][2]; }
  }
  return best;
}

const PART_RANKS = (partRanksData as unknown as { champions: Record<string, Record<string, number[]>> }).champions;

/** What your gold buys now toward the next item: the item itself, else the best part you can afford and, with the gold
 *  left, a second (partPick); before partPick, the priciest affordable part. antiHeal: anti-heal parts go first.
 *  With `held`, only what fits: six slots, and a part that uses up parts you hold takes their place. */
export function buyNow(k: Kinds, nextId: number, owned: Set<number>, gold: number, champ?: string, antiHeal?: boolean, held?: number[]): { id: number; name: string; whole: boolean; cost?: number; also?: { id: number; name: string; cost: number } } | null {
  const r = k.recipes[nextId];
  if (!r) return null;
  // The recipe as the shop sees it: each part once per time the recipe names it (Caulfield's Warhammer is two Long
  // Swords and a Hammer), each held item used once (Nico's Riven game 2026-12-15: one Long Sword held marked both as
  // owned, so the second never showed). `held` is the inventory with repeats; without it, `owned` (one of each).
  type Part = { id: number; up: Part | null; held: boolean; kids: Part[] };
  const pool = held ? held.map(ownedId) : [...owned];
  const take = (id: number) => { const j = pool.indexOf(id); if (j < 0) return false; pool.splice(j, 1); return true; };
  // a held item counts at the highest level it fits: the direct parts first, then inside the ones still missing
  const grow = (id: number, up: Part | null): Part[] => {
    const kids = (k.recipes[id]?.[2] ?? []).map((c): Part => ({ id: c, up, held: false, kids: [] }));
    for (const x of kids) x.held = take(x.id);
    for (const x of kids) if (!x.held) x.kids = grow(x.id, x);
    return kids;
  };
  const top = grow(nextId, null);
  const all: Part[] = [];
  const walk = (xs: Part[]) => { for (const x of xs) { all.push(x); walk(x.kids); } };
  walk(top);
  const cost = (id: number) => k.recipes[id]?.[1] ?? 0;
  // Six inventory slots (161 recorded games: never more than six priced items). Buying a part takes one slot and gives
  // back those of the held parts it uses up. Full with none of them held, the shop sells you nothing toward this item:
  // the app named an unbuyable part on 243 of 764 recorded shop visits (2026-12-22). The Stat Bonus takes no slot.
  const room = held ? 6 - held.filter((i) => cost(ownedId(i)) > 0 && !STAT_BONUS_IDS.has(ownedId(i))).length : Infinity;
  const frees = (xs: Part[]): number => xs.reduce((n, x) => n + (x.held ? 1 : frees(x.kids)), 0);
  if (room + frees(top) < 1) return null;
  // the shop takes every held part of the tree off the price
  const heldIn = (xs: Part[]): number => xs.reduce((sum, x) => sum + (x.held ? cost(x.id) : heldIn(x.kids)), 0);
  if (gold >= r[1] - heldIn(top)) return { id: nextId, name: r[0], whole: true, cost: r[1] - heldIn(top) };
  if (!RULES.partPick.on) {
    const parts = top.filter((x) => !x.held && (k.recipes[x.id]?.[1] ?? 1e9) <= gold && room + frees(x.kids) >= 1).sort((x, y) => cost(y.id) - cost(x.id));
    return parts.length ? { id: parts[0].id, name: k.recipes[parts[0].id][0], whole: false, cost: cost(parts[0].id) } : null;
  }
  // its price less the parts of it you already hold
  const price = (x: Part) => (k.recipes[x.id]?.[1] ?? 1e9) - heldIn(x.kids);
  const under = (x: Part, a: Part) => { for (let u = x.up; u; u = u.up) if (u === a) return true; return false; };
  const rank = PART_RANKS[keyIn(PART_RANKS, champ ?? "") ?? ""]?.[String(nextId)] ?? [];
  const at = (c: number) => (rank.includes(c) ? rank.indexOf(c) : rank.length);
  const heal = (c: number) => (antiHeal && ANTI_HEAL.has(c) ? 0 : 1);
  const open = all
    .filter((x) => !x.held && cost(x.id) > 0 && price(x) <= gold && room + frees(x.kids) >= 1)
    .sort((x, y) => heal(x.id) - heal(y.id) || at(x.id) - at(y.id) || cost(y.id) - cost(x.id));
  if (!open.length) return null;
  const first = open[0];
  const left = gold - price(first);
  const roomLeft = room + frees(first.kids) - 1;
  // a second part beside it: another place in the recipe (the same item again counts: the second Long Sword)
  const second = open.find((x) => x !== first && !under(x, first) && !under(first, x) && price(x) <= left && roomLeft + frees(x.kids) >= 1);
  const out: { id: number; name: string; whole: boolean; cost?: number; also?: { id: number; name: string; cost: number } } = { id: first.id, name: k.recipes[first.id][0], whole: false, cost: price(first) };
  if (second !== undefined) out.also = { id: second.id, name: k.recipes[second.id][0], cost: price(second) };
  return out;
}

/** On level-up: where the point goes. R at 6, 11 and 16; with Back to Basics only when R has a passive. */
export function skillUp(order: string[] | undefined, pts: number[], level: number, taken: number[], champ: string, eCap = 5, split?: { first: string; points: number }, ranks?: number[]): string {
  const spent = pts.reduce((a, b) => a + b, 0);
  if (!order?.length || !pts.length || spent >= level) return "";
  // Max ranks from Data Dragon (overlay `ranks`, set only when not 5/5/5/3). An R with as many ranks as Q is a basic
  // ability (Udyr's four stances, six ranks each): it is in the max order and has no 6/11/16 gates. An R with four ranks
  // (Nidalee, Elise, Karma) or one (Jayce) opens at level 1.
  const max = ranks?.length === 4 ? ranks : [5, 5, 5, 3];
  const rBasic = max[3] >= max[0];
  const noR = !R_PASSIVE.has(champKey(champ)) && taken.some((id) => BACK_TO_BASICS.has(id));
  if (!rBasic) {
    const opens = (max[3] >= 4 ? [1, 6, 11, 16] : max[3] === 1 ? [1] : [6, 11, 16]).slice(0, max[3]);
    const rDue = opens.filter((l) => l <= level).length;
    if (!noR && (pts[3] ?? 0) < rDue) return "R";
  }
  const idx: Record<string, number> = { Q: 0, W: 1, E: 2, R: 3 };
  const cap = (key: string) => Math.min(max[idx[key]] ?? 5, Math.ceil(level / 2), key === "E" ? eCap : Infinity);
  const lead = split && RULES.skillSplits.on ? [split.first, ...order] : order;
  const first = level <= 3 && lead.find((key) => pts[idx[key]] === 0);
  if (first) return first;
  // A split (Katarina: Q to 3, then max E): the split ability first, up to its points.
  if (split && RULES.skillSplits.on && idx[split.first] !== undefined && pts[idx[split.first]] < cap(split.first) && pts[idx[split.first]] < split.points) return split.first;
  return order.find((key) => idx[key] !== undefined && (pts[idx[key]] ?? 0) < cap(key)) || "";
}

// ---------------------------------------------------------------------------------------------------------------
// Why an item is there, and Feeling lucky's build

const METRIC_WORD: Record<string, string> = { damage: "damage to champions", healing: "healing", mitigated: "damage mitigated", cc: "crowd control", deaths: "deaths per 10 min" };

/**
 * One line on why an item is best for this champion, from tested reasons only, else null (research/why-best section 5,
 * Nico approved 2026-11-23): a confirmed augment pattern for an augment you took; most of the champion's players
 * build it; the kit explains it (10 items only, and only on the right side of the trait); what it does (archive,
 * estimated). Never a win rate.
 */
export function whyBest(id: number, champ: string, name: string, taken: number[], why: WhyData | null | undefined, profiles?: Profiles | null, typeShare?: { ap: number; ad: number }): { text: string; kind: "augment" | "follow" | "kit" | "does"; estimated?: boolean } | null {
  if (!RULES.whyBest.on) return null;
  const b = base(id);
  // pairOwnKind: a pattern the champion's own kind doesn't build isn't its reason, and the sentence carries the kind's numbers
  const aug = [...AUGMENT_ITEMS].sort((x, y) => y.rate - x.rate).find((p) => p.item === b && taken.includes(p.augment) && pairFits(p, typeShare) !== false);
  if (aug && RULES.augmentItems.on) return { text: augmentItemWhy(pairOfKind(aug, typeShare)), kind: "augment" };
  const alias = keyIn(why?.follow, champ);
  if (alias && (why!.follow[alias][String(b)] ?? 0) >= 0.5) return { text: `Built by most ${name} players.`, kind: "follow" };
  const trait = why?.kit[String(b)];
  const side = why?.traits[keyIn(why?.traits, champ) ?? ""];
  if (trait && side) {
    if (trait === "physical" && side.physical) return { text: `Fits ${name}'s physical damage.`, kind: "kit" };
    if (trait === "carry" && !side.tank) return { text: "Fits a carry, not a tank.", kind: "kit" };
    if (trait === "tank" && side.tank) return { text: "Fits a champion who takes the hits.", kind: "kit" };
    if (trait === "melee" && side.melee) return { text: "Stronger on melee champions.", kind: "kit" };
  }
  // Same cut as the site's lib/mechanisms.ts: |z| >= 3 and big enough to matter.
  const p = profiles?.items?.[String(b)];
  if (p) {
    // Only a gain is a reason it's best: more damage, healing, mitigation or cc, fewer deaths (2026-11-23).
    const gain = (k: string) => (k === "deaths" ? p[k].change < 0 : p[k].change > 0);
    const m = Object.keys(METRIC_WORD)
      .filter((k) => p[k] && gain(k) && Math.abs(p[k].z) >= 3 && Math.abs(p[k].change) >= (k === "deaths" ? 0.3 : 8))
      .sort((x, y) => Math.abs(p[y].z) - Math.abs(p[x].z))[0];
    if (m) {
      const c = p[m].change;
      const n = m === "deaths" ? Math.abs(c).toFixed(1) : `${Math.round(Math.abs(c))}%`;
      return { text: `What it does: ${c > 0 ? "+" : "-"}${n} ${METRIC_WORD[m]} (estimated).`, kind: "does", estimated: true };
    }
  }
  return null;
}

/** Feeling lucky: the least played build style whose win rate is roughly the best's (95% ranges overlap), else null. */
export function luckyBuild(champ: OverlayChamp | undefined): NonNullable<OverlayChamp["builds"]>[number] | null {
  const list = champ?.builds ?? [];
  if (!RULES.luckyTilt.on || list.length < 2) return null;
  const near = list.slice(1).filter((b) => b.nearBest && b.share < list[0].share && b.items?.length);
  return near.sort((a, b) => a.share - b.share)[0] ?? null;
}

/** Must-have items per champion (data/estimates/core_strictness.py): held at game end by 50%+ of players. The site's build
 * cards use them; the in-game plan doesn't, since how many players keep an item doesn't say it's worth more (2026-12-25). */
export const CORE_STRICTNESS = (coreStrictnessData as unknown as { champions: Record<string, { must: number[]; hold: Record<string, number> }> }).champions;
export function mustHave(champ: string): Set<number> {
  const key = keyIn(CORE_STRICTNESS, champ) ?? Object.keys(CORE_STRICTNESS).find((c) => champKey(c) === champKey(champ));
  return new Set(key ? CORE_STRICTNESS[key].must : []);
}

// ---------------------------------------------------------------------------------------------------------------
// Breakpoints (breakpoints): penetration and %-health picks are worth more against an unusually tanky enemy team

type BreakpointData = { champions: Record<string, number[]>; items: Record<string, number[]>; finished: number[]; avgChampion: number[]; typical: { gold: number[]; stats: number[][] }; habit: Record<string, number[]>; attackers: { habit: Record<string, number>; any: number; fit: number[][] }; fade: number[][]; later: { level: number[]; gold: number[] }; refAugment: number[][]; cut: Record<string, number> };
const BP = breakpointData as unknown as BreakpointData;
const BP_FINISHED = new Set(BP.finished);
export type Breakpoint = { id: number; kind: "item" | "augment"; stat: "armor" | "mr" | "hp"; passed: boolean; value: number; threshold: number; why: string; estimated: true };
/** Item -> the enemy stat it answers and the damage type it's for. */
const BP_ITEMS: [number, "armor" | "mr" | "hp", "ad" | "ap"][] = [
  [3036, "armor", "ad"], [3033, "armor", "ad"], [6694, "armor", "ad"], [3071, "armor", "ad"], [3135, "mr", "ap"], [3137, "mr", "ap"],
  [3153, "hp", "ad"], [3036, "hp", "ad"], [6653, "hp", "ap"],
];
const growStat = (base: number, per: number, lvl: number) => base + per * (lvl - 1) * (0.7025 + 0.0175 * (lvl - 1));

type FightRow = { hp?: number; armor?: number; mr?: number; hpL1?: number; hpL18?: number; armorL1?: number; armorL18?: number; mrL1?: number; mrL18?: number; armorPct?: number; mrPct?: number; hpPct?: number; adaptive?: number };
const ENEMY_FIGHT = enemyFightData as unknown as { fightSeconds: number; items: Record<string, { resistBoost?: number; mr?: number; after: number }>; augments: Record<string, FightRow> };
/** enemyFightStats: an enemy's health, armor and magic resist in a fight, beyond champion and printed item stats (rule text). */
function fightStats(e: Enemy, lvl: number, own: number[]): number[] {
  if (!RULES.enemyFightStats.on) return own.map(() => 0);
  const rows = (e.augments ?? []).map((a) => ENEMY_FIGHT.augments[String(a)]).filter((r): r is FightRow => !!r);
  const at = (l1 = 0, l18 = 0) => l1 + ((l18 - l1) * (Math.min(Math.max(lvl, 1), 18) - 1)) / 17;
  const sum = (f: (r: FightRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  const flat = [sum((r) => (r.hp ?? 0) + at(r.hpL1, r.hpL18)), sum((r) => (r.armor ?? 0) + at(r.armorL1, r.armorL18) + (r.adaptive ?? 0) / 2), sum((r) => (r.mr ?? 0) + at(r.mrL1, r.mrL18) + (r.adaptive ?? 0) / 2)];
  // items that raise resists in a fight, for the share of an average fight they're up (Jak'Sho's % bonus resists after
  // 5 s, Force of Nature's flat magic resist after 8 stacks)
  const upOf = (x: { after: number }) => Math.max(0, 1 - x.after / ENEMY_FIGHT.fightSeconds);
  const held = e.items.map((i) => ENEMY_FIGHT.items[String(base(i))]).filter((x) => !!x);
  const up = held.reduce((t, x) => t + (x.resistBoost ?? 0) * upOf(x), 0);
  const mr = flat[2] + held.reduce((t, x) => t + (x.mr ?? 0) * upOf(x), 0);
  const hpPct = rows.reduce((t, r) => t * (1 + (r.hpPct ?? 0)), 1) - 1;
  return [
    flat[0],
    flat[1] + (own[1] + flat[1]) * (sum((r) => r.armorPct ?? 0) + up),
    mr + (own[2] + mr) * (sum((r) => r.mrPct ?? 0) + up),
    hpPct,
  ];
}
/** Whether any enemy counts fight stats beyond its printed ones (enemyFightStats), for the plan's rule list. */
export function hasFightStats(enemies: Enemy[], level = 18): boolean {
  return enemies.some((e) => fightStats(e, e.level ?? level, [0, 0, 0]).some((x) => x !== 0) || (RULES.enemyFightStats.on && e.items.some((i) => !!ENEMY_FIGHT.items[String(base(i))])));
}
/** What an average enemy's items give ([health, armor, MR]) at this much item gold (breakpoints.json `typical`). */
function typicalItems(gold: number): number[] {
  const { gold: k, stats } = BP.typical, g = Math.min(k[k.length - 1], gold);
  let i = 0;
  while (i < k.length - 2 && g >= k[i + 1]) i++;
  const f = (g - k[i]) / (k[i + 1] - k[i]);
  return stats[i].map((x, j) => x + f * (stats[i + 1][j] - x));
}
/** The enemy team's average [health, armor, MR] over the rest of the game, and a typical team's: an item you pick has to
 *  work then, not at this second. Each enemy keeps what its items give over typical now, adds the part of its champion's
 *  usual end build still to come, and both teams gain the levels and items a game still brings from here (all measured on
 *  recorded games: data/estimates/breakpoints.py). Starting items, parts, boots and read augments count on both sides. */
export function enemyStats(enemies: Enemy[], level = 18): { got: number[]; usual: number[] } | null {
  const list = enemies.filter((e) => e.champ && BP.champions[champKey(e.champ)]);
  if (!list.length) return null;
  const got = [0, 0, 0], usual = [0, 0, 0], last = BP.typical.gold[BP.typical.gold.length - 1];
  for (const e of list) {
    const c = BP.champions[champKey(e.champ)], now = e.level ?? level, habit = BP.habit[champKey(e.champ)];
    const held = e.items.reduce((t, i) => t.map((x, j) => x + (BP.items[String(base(i))]?.[j] ?? 0)), [0, 0, 0, 0]);
    const own = held.slice(0, 3), gold = Math.min(last, held[3]);
    const lvl = Math.min(18, now + Math.max(0, BP.later.level[0] + BP.later.level[1] * now));
    const typ = typicalItems(gold), then = typicalItems(gold + Math.max(0, BP.later.gold[0] + BP.later.gold[1] * gold));
    const items = own.map((x, j) => then[j] + x - typ[j] + (habit?.[j] ?? 0) * (BP.fade[j][0] + (BP.fade[j][1] * gold) / last));
    const fx = fightStats(e, lvl, own);
    const read = RULES.enemyFightStats.on ? (e.augments ?? []).length : 0;
    for (let j = 0; j < 3; j++) {
      const mine = growStat(c[j], c[j + 3], lvl) + items[j] + fx[j];
      const aug = BP.refAugment[0][j] + (BP.refAugment[1][j] - BP.refAugment[0][j]) * ((lvl - 1) / 17);
      got[j] += (j === 0 ? mine * (1 + (fx[3] ?? 0)) : mine) / list.length;
      usual[j] += (growStat(BP.avgChampion[j], BP.avgChampion[j + 3], lvl) + then[j] + read * aug) / list.length;
    }
  }
  return { got, usual };
}

const PEN_DATA = penBreakpointData as unknown as { typical: { mr: number[]; armor: number[] }; champions: Record<string, Record<string, (number | null)[]>> };
const PEN_BP = PEN_DATA.champions;
/** dataVeto: the champion's real win lead per item (item-real-lead.json), [lead pts, se] by base item id. */
const REAL_LEAD = realLeadData as unknown as { keys: Record<string, string>; champions: Record<string, Record<string, [number, number]>>; boots: Record<string, Record<string, [number, number]>>; kinds: Record<string, [string, number]> };
/** Points by which the planned item's real lead must beat a counter swap's, past twice their combined error. */
export const DATA_VETO_MARGIN = 1;
/** One item score for every item decision (Nico 2026-12-10: data first; breakpoints and augments on top), in win-rate
 *  points: the champion's own real lead (item-real-lead.json) plus, later, the augment shift and the simulator's
 *  situation gain (zero until their data files exist). null when the item has under 300 games on the champion. */
export type ItemScore = { score: number; se: number };
export function itemScore(champ: string, id: number): ItemScore | null {
  const row = REAL_LEAD.champions[REAL_LEAD.keys[champKey(champ)] ?? ""];
  const r = row?.[String(ownedId(id))];
  return r ? { score: r[0], se: r[1] } : null;
}
/** augmentCloseCall: finished boots' real lead on the champion, null when under 2% of its games buy them. Kept out of itemScore:
 *  the rules that read it decide on legendaries. */
export function bootsScore(champ: string, id: number): ItemScore | null {
  const r = REAL_LEAD.boots[REAL_LEAD.keys[champKey(champ)] ?? ""]?.[String(ownedId(id))];
  return r ? { score: r[0], se: r[1] } : null;
}
/** True when `a` clearly beats `b` on itemScore: by more than `margin` (default DATA_VETO_MARGIN) plus twice their combined error. */
export function scoreBeats(champ: string, a: number, b: number, margin = DATA_VETO_MARGIN): boolean {
  const x = itemScore(champ, a), y = itemScore(champ, b);
  if (!x || !y) return false;
  return x.score - y.score > margin + 2 * Math.sqrt(x.se * x.se + y.se * y.se);
}
/** allyAttackers: items that give allies attack speed (item text; tests/unit/build-engine.test.ts checks the list against
 *  the live items). */
export const ALLY_ATTACK_SPEED = new Set([3504, 2524]);
/** allyAttackers (research/enchanter-items-2026-12-24, use3.py): win-rate points from no attacking teammate to many, and
 *  the share of them the usual buyer's team already has (about one attacker). */
export const ALLY_ATTACK_POINTS = 21.5;
export const ALLY_ATTACK_USUAL = 0.49;
/** allyAttackers: what `n` teammates who fight with attacks add to such an item's score, in win-rate points against its
 *  usual team. Each further attacker adds half as much as the one before. */
export const allyAttackShift = (n: number): number => ALLY_ATTACK_POINTS * (1 - 0.5 ** n - ALLY_ATTACK_USUAL);
/** rolePairs: items `a` and `b` fill one role for this champion (role-pairs.json + the role substitutes), unless its
 *  own players combine them (rule text). */
const ROLE_PAIRS = rolePairsData as unknown as { pairs: number[][]; exempt: Record<string, number[][]> };
const pairKey = (a: number, b: number) => `${Math.min(base(a), base(b))}-${Math.max(base(a), base(b))}`;
const ROLE_SET = new Set(ROLE_PAIRS.pairs.map(([a, b]) => pairKey(a, b)));
export function rolePair(champ: string, a: number, b: number, subs: number[][] = []): boolean {
  if (!RULES.rolePairs.on || base(a) === base(b)) return false;
  const key = pairKey(a, b);
  if (!ROLE_SET.has(key) && !subs.some(([x, y]) => pairKey(x, y) === key)) return false;
  return !(ROLE_PAIRS.exempt[champKey(champ)] ?? []).some(([x, y]) => pairKey(x, y) === key);
}
/** clearLeadBar: points by which an alternative's real lead must beat the default item's, past twice their combined
 *  error, before Next leaves the default path for it (rule text). */
export const CLEAR_LEAD_MARGIN = 1;
/** clearLeadBar's one test, shared by every place Next can leave the default path: true when the champion's own real
 *  games (itemScore) favour the alternative `alt` over the default item `base` by more than CLEAR_LEAD_MARGIN points
 *  plus twice their combined standard error. False when either item has under 300 games on the champion: no clear
 *  lead, so the default stays. */
export function clearLead(champ: string, alt: number, base: number): boolean {
  return scoreBeats(champ, alt, base, CLEAR_LEAD_MARGIN);
}
/** augmentItemLead: of an augment's (or converter's) passing items, the one the list puts first (`first`), unless another
 *  has a clear real lead over it (clearLead); then the best-scored of those (rule text). */
export function leadPick(champ: string, first: number, options: number[]): number {
  if (!RULES.augmentItemLead.on) return first;
  let best = first, top = -Infinity;
  for (const i of options) {
    if (i === first || !clearLead(champ, i, first)) continue;
    const sc = itemScore(champ, i)!.score;
    if (sc > top) { top = sc; best = i; }
  }
  return best;
}
/** dataVeto: true when the champion's own real games clearly favour `planned` over the swap `id` (rule text). */
export function dataVeto(champ: string, id: number, planned: number): boolean {
  return RULES.dataVeto.on && scoreBeats(champ, planned, id);
}

/** augmentCloseCall: [points, standard error] an item gains next to an augment (augment-item-points.json): on this
 *  champion where its own games say something else, else over all champions. */
type AugmentItemRows = Record<string, Record<string, [number, number]>>;
const { augments: AUGMENT_ITEM_POINTS, champions: AUGMENT_ITEM_OWN, boots: AUGMENT_BOOTS_POINTS, bootsOwn: AUGMENT_BOOTS_OWN } = augmentItemPointsData as unknown as { augments: AugmentItemRows; champions: Record<string, AugmentItemRows>; boots: AugmentItemRows; bootsOwn: Record<string, AugmentItemRows> };
/** Points by which an item's gain with the held augments must beat the planned item's real lead, past twice the combined error. */
export const AUGMENT_CLOSE_MARGIN = 0.5;
/** The points [value, error] held augment `aug` adds to item `id` on this champion: the champion's own row first, where its
 *  games say something else than all champions together, else the pooled one. `boots`: from the finished boots' own tables;
 *  `pooled` false leaves out all champions' rows. The one lookup augmentCloseCall and itemWorth share. */
function augmentItemPoints(champ: string, aug: number, id: number, boots?: { pooled: boolean }): [number, number] | undefined {
  const i = String(ownedId(id)), own = (boots ? AUGMENT_BOOTS_OWN : AUGMENT_ITEM_OWN)[champKey(champ)];
  const all = boots ? (boots.pooled ? AUGMENT_BOOTS_POINTS : {}) : AUGMENT_ITEM_POINTS;
  return (own?.[String(aug)] ?? own?.[String(aug + 1000)])?.[i] ?? (all[String(aug)] ?? all[String(aug + 1000)])?.[i];
}

/** augmentCloseCall: how clearly item `alt` beats the planned `base` once the held augments count: the points past the
 *  bar (above 0 = switch), and the augment behind most of it. null when the champion or the augments have no row for
 *  either item, or no augment favours `alt` (rule text). `boots`: two finished boots, on the boots' own points and real
 *  leads; `pooled` reads all champions' rows too, not only the champion's own. */
export function augmentCloseCall(champ: string, taken: number[], alt: number, base: number, boots?: { pooled: boolean }): { over: number; by: number } | null {
  const score = boots ? bootsScore : itemScore, x = score(champ, alt), y = score(champ, base);
  if (!x || !y) return null;
  let gain = 0, v = 0, by = -1, most = 0;
  for (const a of taken) {
    const p = augmentItemPoints(champ, a, alt, boots), q = augmentItemPoints(champ, a, base, boots);
    if (!p || !q) continue;
    gain += p[0] - q[0];
    v += p[1] * p[1] + q[1] * q[1];
    if (p[0] - q[0] > most) { most = p[0] - q[0]; by = a; }
  }
  if (by < 0) return null;
  // the item's own lead never helps it: a better item the build leaves out was left out for another reason
  const lead = Math.max(0, y.score - x.score);
  return { over: gain - lead - AUGMENT_CLOSE_MARGIN - 2 * Math.sqrt(v + x.se * x.se + y.se * y.se), by };
}

/** augmentCloseCall: the share of a champion's buys one kind of item (AP, AD, neither) and one build style must reach before
 *  its boots results speak for the build being played (0.8 to 0.9 pick the same swaps but one). */
export const ONE_BUILD_SHARE = 0.85;
const RESIST = new Set(["armor", "mr"]);
/** augmentCloseCall: both pairs only add a resist, so they fit every build alike (Mercury's Treads and Plated Steelcaps). */
export function resistBoots(tags: Record<string, string[]>, ...ids: number[]): boolean {
  return ids.every((i) => { const t = tags[String(i)] ?? []; return t.length > 0 && t.every((x) => RESIST.has(x)); });
}
/** augmentCloseCall: the champion's players build one way, so its boots results aren't another build's (rule text): one kind of
 *  item, one style, and no second build with more than the rest of the games (Karma's enchanter items are AP too). A
 *  tank's items carry no style, so for a tank the kind says it. */
export function oneBuild(champ: string, styleShare: Record<string, number> | undefined, builds: { share: number }[] = []): boolean {
  if ((builds.map((b) => b.share).sort((a, b) => b - a)[1] ?? 0) > 1 - ONE_BUILD_SHARE) return false;
  const [kind, share] = REAL_LEAD.kinds[REAL_LEAD.keys[champKey(champ)] ?? ""] ?? ["", 0];
  return share >= ONE_BUILD_SHARE && (kind === "none" || Math.max(0, ...Object.values(styleShare ?? {})) >= ONE_BUILD_SHARE);
}

/** augmentCloseCall: items that would switch the build once bought (pickBuild's nicheIntent second signal): on the core or
 *  later list (or the boots) of a niche style of the champion's own that a held augment points to, and not on its main build's. `follow`
 *  is the style the path already has. */
export function nicheSignals(picks: Picks | null, champ: string, taken: number[], follow: string | null, planned: Set<number> = new Set()): Set<number> {
  const out = new Set<number>();
  if (!RULES.nicheBuilds.on || !RULES.nicheIntent.on || !picks) return out;
  const ck = keyIn(picks.builds, champ);
  const styles = ck ? picks.builds![ck] : [];
  if (!styles[0]) return out;
  // the path the app follows counts as the main build too (pickBuild's mainItems)
  const main = new Set([...[...styles[0][2], ...styles[0][3], ...styles[0][4]].map(ownedId), ...planned]);
  for (const [st, , boots, core, later, triggers] of styles) {
    if (st === (follow ?? styles[0][0]) || !taken.some((a) => triggers?.includes(a))) continue;
    for (const i of [...boots, ...core, ...later].map(ownedId)) if (!main.has(i)) out.add(i);
  }
  return out;
}

/** What an item is worth to this champion with the augments you hold: its real lead (item-real-lead.json) plus the points
 *  each held augment adds to it (augmentItemPoints). null when the champion has no row for it. One number for every
 *  "which of these two" question about an augment's item, in place of how many holders build it. */
export function itemWorth(champ: string, taken: number[], id: number): number | null {
  const own = itemScore(champ, ownedId(id));
  if (!own) return null;
  let sum = own.score;
  for (const a of taken) sum += augmentItemPoints(champ, a, id)?.[0] ?? 0;
  return sum;
}

/** augmentRealGate: true when the champion's real games clearly favour item `a` over `b` (scoreBeats, no extra margin). */
export function realClearlyBetter(champ: string, a: number, b: number): boolean {
  return RULES.augmentRealGate.on && scoreBeats(champ, a, b, 0);
}

/** Which enemy resist each penetration or shred item answers (pen-breakpoints.json). */
const PEN_STAT: Record<number, 1 | 2> = { 3135: 2, 3137: 2, 8010: 2, 3036: 1, 3033: 1, 6694: 1, 3302: 1, 3071: 1 };
/** Every item id the breakpoint rules name (tests/unit/breakpoint-items-live.test.ts: only items you can buy on the live
 * patch; Nico 2026-11-30, Demonic Embrace had stayed in BP_ITEMS after it left the game). */
export const BREAKPOINT_ITEM_IDS: number[] = [...new Set([...BP_ITEMS.map(([id]) => id), ...Object.keys(PEN_STAT).map(Number)])];
const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
/**
 * penSecond (now any slot, Nico 2026-11-28: "it could also be 1st or 3rd depending on situation"): the legendary slot
 * a pen or shred item in `ids` should take this game (1st to 6th), if the simulator clearly says so (estimated). `at(id)` is the
 * slot it holds now (1-based, counting finished items). Per slot, the data holds the enemy resist from which the
 * item beats the core's planned item there; a slot counts only when it's a clear breakpoint (loses at that slot's
 * typical resist, wins above it). The enemy's resist at a later slot is projected from how tanky they are now (live
 * resist over usual at this level) times that slot's typical resist. Earlier: the earliest open slot it wins, only
 * vs a team tankier than usual. Later: when it loses where it is and wins at a later slot, up to `last` (the path's last
 * legendary slot).
 */
export function penSecond(game: { champ: string; enemies?: Enemy[]; level?: number }, ids: number[], finished = 0, at: (id: number) => number = () => 3, from = finished + 1, last = 6, pen: [number, number] = [0, 0]): { id: number; slot: number; why: string } | null {
  const bp = PEN_BP[champKey(game.champ)];
  const st = bp ? enemyStats(game.enemies ?? [], game.level ?? 18) : null;
  if (!bp || !st) return null;
  for (const id of ids) {
    const w = bp[String(id)], j = PEN_STAT[id];
    if (!w || !j) continue;
    const typ = j === 2 ? PEN_DATA.typical.mr : PEN_DATA.typical.armor;
    // augmentPen: flat pen your augments add (Tooth Fairy) cuts the resist the item has to beat (rule text)
    const flat = RULES.augmentPen.on ? (j === 2 ? pen[1] : pen[0]) : 0;
    const got = Math.max(0, st.got[j] - flat), q = got / st.usual[j], cut = j === 2 ? BP.cut.mr : BP.cut.armor;
    const name = (j === 2 ? "magic resist" : "armor") + (flat >= 1 ? ` after your augments' ${Math.round(flat)} ${j === 2 ? "magic penetration" : "lethality"}` : "");
    const proj = (s: number) => typ[s - 1] * q;
    const clear = (s: number) => w[s - 1] != null && w[s - 1]! > typ[s - 1];
    const wins = (s: number) => w[s - 1] != null && proj(s) >= w[s - 1]!;
    const d = Math.max(at(id), from);
    for (let s = from; s < d; s++)
      if (clear(s) && q >= cut && wins(s))
        return { id, slot: s, why: `Enemy ${name} heading for about ${Math.round(got)}: it beats your planned item as your ${ORD[s - 1]} item from about ${w[s - 1]} (simulator, estimated).` };
    if (d <= 6 && clear(d) && !wins(d))
      // a later slot only up to the path's last legendary (Bard 2026-11-28: "wins as your 6th" on a five-legendary path)
      for (let s = d + 1; s <= Math.min(6, last); s++)
        if (wins(s)) return { id, slot: s, why: `Enemy ${name} heading for only about ${Math.round(got)}: your planned item does more as your ${ORD[d - 1]}; this wins as your ${ORD[s - 1]} (simulator, estimated).` };
  }
  return null;
}
/** Put `it` in `list` so that `n` items passing `leg` come before it. */
function placeAfter<T>(list: T[], it: T, n: number, leg: (x: T) => boolean): T[] {
  const rest = list.filter((x) => x !== it);
  let at = 0, seen = 0;
  while (at < rest.length && seen < n) { if (leg(rest[at])) seen++; at++; }
  return [...rest.slice(0, at), it, ...rest.slice(at)];
}

/** Breakpoint picks for this champion in this game: passed when the enemy stat clears the tanky-game cut. */
export function breakpoints(enemies: Enemy[], level: number, magic: boolean, known: Set<number>, _pool: Set<number> = new Set()): Breakpoint[] {
  if (!RULES.breakpoints.on) return [];
  const st = enemyStats(enemies, level);
  if (!st) return [];
  const idx = { hp: 0, armor: 1, mr: 2 } as const;
  const words = { hp: "health", armor: "armor", mr: "magic resist" } as const;
  const check = (stat: "armor" | "mr" | "hp") => {
    const value = Math.round(st.got[idx[stat]]), threshold = Math.round(st.usual[idx[stat]] * BP.cut[stat]);
    return { value, threshold, passed: value >= threshold, why: `Enemy ${words[stat]} heading for about ${value} (tanky from ${threshold}, usual ${Math.round(st.usual[idx[stat]])})` };
  };
  const out: Breakpoint[] = [];
  for (const [id, stat, type] of BP_ITEMS) {
    if ((type === "ap") !== magic || !known.has(id)) continue;
    const c = check(stat);
    const prev = out.find((b) => b.id === id);
    if (prev) { if (!prev.passed && c.passed) Object.assign(prev, { stat, ...c }); continue; }
    out.push({ id, kind: "item", stat, ...c, estimated: true });
  }
  // Augment breakpoints (Thread the Needle, Firebrand) stay off until data and simulations show a clear edge (Nico 2026-11-25).
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The plan

export type Swap = { item: Named; replaces: Named | null; at: number; why: string; kind: "augment" | "proven" | "kit"; /** One-word in-game label ("Vs AP", "Augment"). */ label: string };

/** One-word in-game label for a lit item's situation (Nico 2026-11-27: icons and one-word labels, reasons on hover). */
export function situationLabel(when?: string): string {
  if (!when) return "";
  if (/^With /.test(when)) return "Augment";
  const short: Record<string, string> = { "Vs magic damage": "Vs AP", "Vs auto attacks": "Vs autos", "Vs heavy crowd control": "Vs CC", "Vs healing": "Vs heals", "Vs physical damage": "Vs AD", "Vs crit carries": "Vs crit", "Vs high health": "Vs tanks" };
  return short[when] ?? when;
}
export type Tip = { rank: number; kind: string; text: string; item?: number; item2?: number; label?: string };
/** statSkills: kits whose Q/W/E level-ups buy stats (Aphelios), by champKey: the simulator's order and what each key buys. */
export const STAT_SKILLS = (statSkillsData as { champions: Record<string, { order: string[]; labels: Record<string, string>; projected?: boolean }> }).champions;
export type Plan = {
  /** pentakillBuild: the ability whose Pentakill Empower to take when the build switched style, else null. */
  empower: string | null;
  /** The whole path in buying order: core, then the 4th/5th/6th picks. */
  path: Named[];
  coreLen: number;
  /** Up to two items to buy next, first one first. */
  next: Named[];
  /** One line per path item: why it's there. */
  why: string[];
  /** Path items this game calls for, with the reason. */
  lit: { item: Named; why: string }[];
  /** Real swaps: augment-driven or proven counters. Each replaces the item it clashes or substitutes with, else the
   *  last open slot. */
  swaps: Swap[];
  /** Lit situational items that aren't proven: shown as a pointer only. */
  pointers: { item: Named; why: string; replaces: Named | null; label: string; /** Shown even though its damage type isn't the build's (apShieldNote). */ offType?: boolean }[];
  /** Your augments switched the build. */
  switched: { style: string; because: string; classWide: boolean; instead: Named | null } | null;
  /** Items moved up for an augment you took. */
  timing: { item: Named; because: string }[];
  tips: Tip[];
  /** The rules this plan used, with their sources (RULES). */
  rules: string[];
  /** One tested reason per path item, or null (whyBest). */
  reasons: ({ text: string; kind: string; estimated?: boolean } | null)[];
  /** Feeling lucky picked a less played build style that wins about as often. */
  luckyStyle: string | null;
  /** The max order for the build this plan follows (augment, Archmage route or switched style), and its split. */
  skills?: string[];
  skillSplit?: OverlayChamp["skillSplit"];
  /** slotFirst: move this owned item to slot 1 before an effect upgrades your first Legendary. */
  slotCue: { item: Named; why: string; estimated: boolean } | null;
  /** masterworkOrder (Ornn only): teammates in the order to forge their Masterwork for, with their slot-1 item. */
  masterworkOrder: { champ: string; item: Named; gain: number | null }[] | null;
  /** Items and augments whose value grows with enemy armor, magic resist or health, checked against this game. */
  breakpoints: Breakpoint[];
  /** Path items an augment you took put there (converter, lean-in or augmentOpens), with that augment; projected:
   *  simulator only, no real holders (Nico 2026-12-04: "Rare items are too small in app"; the app rings them). */
  opened: { id: number; by: number; projected: boolean }[];
  /** Up to two ranked options for the next item to buy, best first (the app shows them small beside it). */
  nextAlts: Named[];
};

export type PlanInput = {
  champ: OverlayChamp | undefined;
  kinds: Kinds | null;
  picks: Picks | null;
  fit: Fit | null;
  game: GameState;
  taken: number[];
  /** Feeling lucky: lean toward rarer near-tie options. */
  lucky?: boolean;
  /** why-best.json and mechanism-profiles.json, for the "why it's best" lines. */
  why?: WhyData | null;
  profiles?: Profiles | null;
};

/** The starting items to show: the first augment's own start when it has one (augmentStart); else, with more gold
 *  than the 1,400 everyone starts with (the Debonair headliner pays gold per augment pick), the best start above
 *  1,400 you can afford (richStart); else the champion's. With gold left over and the item recipes (damage-types.json),
 *  the rest goes on the parts of the item that start leads to (goldFill). */
export function startFor(
  champ: Pick<OverlayChamp, "start" | "augmentStarts" | "richStarts" | "items"> | undefined,
  taken: number[],
  gold?: number,
  kinds?: Pick<Kinds, "recipes" | "boots"> | null,
): { start: Named[]; augment: number | null; rich: boolean; filled: boolean } {
  const hit = RULES.augmentStart.on && taken.length ? champ?.augmentStarts?.find((a) => a.augment === taken[0]) : undefined;
  const rich = !hit && RULES.richStart.on && gold !== undefined && gold > START_GOLD ? champ?.richStarts?.find((r) => r.cost <= gold) : undefined;
  const start = hit?.start ?? rich?.start ?? champ?.start ?? [];
  const out = { start, augment: hit?.augment ?? null, rich: !!rich, filled: false };
  if (!RULES.goldFill.on || gold === undefined || gold <= START_GOLD || !kinds?.recipes) return out;
  const core = (champ?.items ?? []).map((it) => itemId(it.icon)).filter((i) => i && !kinds.boots?.includes(i));
  const targets = [...(hit?.toward ? [hit.toward] : []), ...core].filter((x, n, a) => a.indexOf(x) === n);
  const ids = fillStart(start.map((it) => itemId(it.icon)), targets, gold, kinds.recipes);
  if (!ids) return out;
  const prefix = ([...start, ...(champ?.items ?? [])].find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
  const known = new Map(start.map((it) => [itemId(it.icon), it]));
  return { ...out, filled: true, start: ids.map((i) => known.get(i) ?? { name: kinds.recipes[i]?.[0] ?? `#${i}`, icon: prefix ? `${prefix}${i}.png` : null }) };
}

type Part = { id: number; own: number; kids: Part[]; have?: boolean };
/** What selling an item pays back: the shop's price where the feed lists one (Doran's items, Dark Seal, Guardian Angel
 *  and Seeker's Armguard pay 40%, Rite of Ruin 50%), else 70% of its cost. Before, every sale counted 70%, so a sell
 *  tip could promise gold a Doran's or Guardian Angel sale doesn't pay. */
export function sellValue(k: Kinds | null | undefined, id: number): number {
  const v = k?.sells?.[String(id)];
  return typeof v === "number" ? v : Math.round((k?.recipes[String(id)]?.[1] ?? 0) * 0.7);
}

/** Spends the gold left after a start on the targets' parts (recipes: id -> [name, total cost, parts]): the biggest
 *  part that fits first, owned parts counted; on to the next target once nothing more fits. null when nothing is
 *  bought. */
export function fillStart(start: number[], targets: number[], gold: number, recipes: Kinds["recipes"]): number[] | null {
  const cost = (i: number) => recipes[i]?.[1];
  if (start.some((i) => cost(i) === undefined)) return null;
  let have = [...start];
  let left = gold - have.reduce((sum, i) => sum + (cost(i) ?? 0), 0);
  let bought = false;
  const tree = (i: number, depth = 0): Part | null => {
    const r = recipes[i];
    if (!r) return null;
    const kids = depth < 4 ? r[2].flatMap((k) => tree(k, depth + 1) ?? []) : [];
    // A part missing from the recipes can't be priced: never buy around it.
    if (kids.length !== r[2].length) return { id: i, own: Infinity, kids: [] };
    return { id: i, own: r[1] - kids.reduce((sum, k) => sum + (cost(k.id) ?? 0), 0), kids };
  };
  const mark = (n: Part, owned: number[]) => {
    const k = owned.indexOf(n.id);
    n.have = k >= 0;
    if (n.have) owned.splice(k, 1);
    else for (const c of n.kids) mark(c, owned);
  };
  const price = (n: Part): number => (n.have ? 0 : n.own + n.kids.reduce((sum, c) => sum + price(c), 0));
  const open = (n: Part): Part[] => (n.have ? [] : [n, ...n.kids.flatMap(open)]);
  const inside = (n: Part): number[] => n.kids.flatMap((c) => (c.have ? [c.id] : inside(c)));
  for (const target of targets) {
    for (let step = 0; step < 8 && left > 0; step++) {
      const t = tree(target);
      if (!t) break;
      mark(t, [...have]);
      const pick = open(t).map((n) => ({ n, p: price(n) })).filter((x) => x.p > 0 && x.p <= left).sort((x, y) => y.p - x.p)[0];
      if (!pick) break;
      // Owned parts of what we buy go into it.
      const used = inside(pick.n);
      have = have.filter((i) => {
        const k = used.indexOf(i);
        if (k < 0) return true;
        used.splice(k, 1);
        return false;
      });
      have.push(pick.n.id);
      left -= pick.p;
      bought = true;
      if (pick.n === t) break;
    }
    if (left <= 0) break;
  }
  return bought ? have : null;
}

/** Every player's gold at 0:00 (the owner's archive, all patches). */
export const START_GOLD = 1400;

const ord = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

/** Augments that favor one basic ability: Bread and Butter / Jam / Cheese (+100 haste on Q / W / E, short and long
 *  ids) and Pentakill HEAVY / POWER / THRASH (+20 haste and +10% on Q / W / E). Game data (wiki augment list). */
export const SLOT_AUGMENTS: Record<number, "Q" | "W" | "E"> = { 103: "Q", 1103: "Q", 150: "W", 1150: "W", 151: "E", 1151: "E", 3170: "Q", 3171: "W", 3172: "E" };

/**
 * A weaker-evidence split tipped by your augments (splitAugments): an augment on the split's 3-point ability maxes it
 * first; one on the maxed ability maxes that from the start. Both or neither: the split stays.
 */
export function splitFor(order: string[] | undefined, split: OverlayChamp["skillSplit"], taken: number[]): { order: string[] | undefined; split: OverlayChamp["skillSplit"]; tipped: boolean } {
  if (!split?.weak || !RULES.splitAugments.on || !order?.length) return { order, split, tipped: false };
  const fav = new Set(taken.map((id) => SLOT_AUGMENTS[id]).filter(Boolean));
  const onFirst = fav.has(split.first as "Q"), onMax = fav.has(order[0] as "Q");
  if (onFirst === onMax) return { order, split, tipped: false };
  return { order: onFirst ? [split.first, ...order.filter((x) => x !== split.first)] : order, split: undefined, tipped: true };
}

/** Champions whose own passive turns crit over 100% into AD (Yasuo, Yone: 0.5 bonus AD per 1%), from the wiki's
 *  conversion text, not a hand list (data/wiki/kit_lists.py critToAd). */
export const CRIT_CONVERTERS = new Set((kitListsData as { critToAd: string[] }).critToAd);
/** Augments that give crit chance (simulator/data/augments.json stats.crit, 25% or more): critCapAhead looks ahead with one. */
/** Crit item at overcap vs its best non-crit swap, simulator (research/crit-overcap): champKey -> item -> [swap, gain %]. */
// A champion's full builds with 4+ crit items vs exactly 3 (research/crit-overcap/crit_fourth.py): [gap in points, error,
// games, games (estimated), patches with 4+ crit ahead, patches checked]
export const CRIT_FOURTH = (critFourthData as unknown as { champions: Record<string, [number, number, number, number, number, number]> }).champions;
// Its own data backs a 4th crit item (critFourthData): 4+ crit builds ahead of 3-crit builds by more than twice the error,
// and ahead in 3+ of the last saved patches (the feed has no game counts, so the error rests on estimated games)
export const CRIT_FOURTH_REPEAT = 3;
export const critFourthBacked = (champ: string) => { const r = CRIT_FOURTH[champKey(champ)]; return !!r && r[0] - 2 * r[1] > 0 && (r[4] ?? 0) >= CRIT_FOURTH_REPEAT; };
export const CRIT_OVERCAP = (critOvercapData as unknown as { champions: Record<string, Record<string, [number, number]>> }).champions;
export const CRIT_AUGMENTS = new Set([1047, 1048, 1118, 1328, 2010, 3123, 1077, 1080, 1415, 1092, 2009]);

/** The champion's lists without the items `gated` says lose their value (sealedUlt): a gated core item gives its place
 *  to the first ungated item of the later lists not already in the core; later lists, and each build style, drop them. */
export function withoutGated<T extends Partial<OverlayChamp>>(champ: T, gated: (it: Named) => boolean, rules: ItemRules): T {
  const id = (it: Named) => itemId(it.icon);
  const pool = [...(champ.full ?? []), ...(champ.laterSlots ?? []).flatMap((s) => s.items), ...(champ.rest ?? []), ...(champ.later ?? [])]
    .filter((x) => x?.icon && !gated(x));
  const keep = (champ.items ?? []).filter((x) => !gated(x));
  const core: Named[] = [];
  for (const it of champ.items ?? []) {
    if (!gated(it)) { core.push(it); continue; }
    const sub = pool.find((x) => ![...core, ...keep].some((c) => id(c) === id(x) || rules.clash(id(c), id(x))));
    if (sub) core.push(sub);
  }
  const drop = (l?: Named[]) => l?.filter((x) => !gated(x) && !core.some((c) => id(c) === id(x)));
  return {
    ...champ, items: core, rest: drop(champ.rest), full: drop(champ.full), later: drop(champ.later),
    laterSlots: champ.laterSlots?.map((s) => ({ ...s, items: drop(s.items) ?? [] })),
    builds: champ.builds?.map((b) => withoutGated(b, gated, rules)),
  };
}

export function plan({ champ: champIn, kinds: k, picks, fit, game, taken, lucky, why: whyData, profiles }: PlanInput): Plan {
  // Two different Tear items can both be in the path (Nico 2026-11-27, his Ryze games: Archangel's turns into Seraph's,
  // then a new Tear stacks for Winter's Approach): the game blocks only buying one while another is still stacking, so
  // that one isn't Next until then (below). The same Tear item twice never (one id, one owned form).
  let penWhy = "";
  const rules0 = itemRules(k, taken);
  // An item never clashes with its own parts: you build Bramble Vest into Thornmail (one limit group), so owning the
  // part doesn't block the item (real replay 2026-11-28: Malphite with Armored Impact lost Thornmail once he held
  // Bramble Vest, 67 moments).
  const partsMemo = new Map<number, Set<number>>();
  const partsOf = (id: number): Set<number> => {
    const b0 = ownedId(id);
    let got = partsMemo.get(b0);
    if (got) return got;
    got = new Set<number>();
    partsMemo.set(b0, got);
    const walk = (x: number) => { for (const c of k?.recipes[String(x)]?.[2] ?? []) if (!got!.has(ownedId(c))) { got!.add(ownedId(c)); walk(ownedId(c)); } };
    walk(b0);
    return got;
  };
  const rules: ItemRules = { ...rules0, clash: (a, b) => !(TEAR_ITEMS.has(ownedId(a)) && TEAR_ITEMS.has(ownedId(b)) && ownedId(a) !== ownedId(b))
    && !partsOf(a).has(ownedId(b)) && !partsOf(b).has(ownedId(a)) && rules0.clash(a, b) };
  const stacking = game.items.map(base).find((x) => TEAR_ITEMS.has(x));
  const used = new Set<string>();
  const applied = (r: string) => used.add(r);
  // Weapon of Destiny's item for this game's enemy team (destinyEnemy), before anything reads champ.destiny
  const champ0 = destinyFor(champIn, game, taken, k, applied);
  shiftTableFor(frontCount(game.enemies ?? [], k, (c) => fit?.champions?.[keyIn(fit.champions, c) ?? ""]?.[1] ?? []));
  const alt = lucky && !game.items.some((i) => (k?.recipes[ownedId(i)]?.[1] ?? 0) >= 2000) ? luckyBuild(champ0) : null;
  if (alt) applied("luckyTilt");
  const champ1: OverlayChamp | undefined = alt && champ0 ? { ...champ0, ...alt, id: champ0.id, builds: champ0.builds, destiny: champ0.destiny } : champ0;
  // AP Ashe with Archmage: the haste route for the loop augments you took (the route with the most of them), only when
  // its items reach the haste the loop needs. Archmage alone needs about 200 at R3 and no AP Ashe build holds that
  // (about 135 at most), so Ashe keeps her own build until loop augments make it reachable (Nico 2026-12-03).
  // Note: the route's reach is computed over the cheapest haste items, not over items already bought.
  const arch = RULES.archmageRoute.on && champ0?.archmage && taken.includes(champ0.archmage.augment) ? champ0.archmage : null;
  const route = arch
    ? [...arch.routes].filter((r) => r.reach && r.with.every((a) => taken.includes(a))).sort((x, y) => y.with.length - x.with.length)[0] ?? null
    : null;
  if (route) applied("archmageRoute");
  const champ2: OverlayChamp | undefined =
    route && champ1 && arch
      ? { ...champ1, items: route.items.slice(0, 1 + route.routeLen), rest: route.items.slice(1 + route.routeLen), laterSlots: undefined, skills: arch.skills }
      : champ1;
  // A skill order that changes with an augment you took (Gwen with Ethereal Weapon).
  const augSkill = RULES.augmentSkills.on ? champ0?.augmentSkills?.find((a) => taken.includes(a.augment)) : undefined;
  if (augSkill) applied("augmentSkills");
  const champ3: OverlayChamp | undefined = augSkill && champ2 ? { ...champ2, skills: augSkill.skills } : champ2;
  const owned: Set<number> = new OwnedItems(game.items);
  const tagsOf = (it: Named) => (it?.icon && k?.items[String(itemId(it.icon))]) || [];
  // A magic kit's crit build waits for a crit augment (jgCrit): Sylas's Infinity Edge build is a Jeweled Gauntlet build.
  const adCrit = (it: Named) => tagsOf(it).includes("crit") && !tagsOf(it).includes("ap");
  const magicKit = whyData?.traits?.[keyIn(whyData.traits, game.champ) ?? ""]?.physical === false;
  let champ4 = champ3;
  if (RULES.jgCrit.on && k && champ3 && magicKit && !taken.some((a) => CRIT_AUGMENTS.has(a)) && (champ3.items ?? []).some(adCrit)
    && !(champ3.items ?? []).some((it) => adCrit(it) && owned.has(itemId(it.icon)))) {
    const other = (champ3.builds ?? []).filter((b) => b.items?.length && !b.items.some(adCrit)).sort((a, b) => (b.deepScore ?? 0) - (a.deepScore ?? 0))[0];
    if (other) { champ4 = { ...champ3, ...other, id: champ3.id, builds: champ3.builds, destiny: champ3.destiny, skills: other.skills ?? champ3.skills }; applied("jgCrit"); }
  }
  // destinySwitch: holding Weapon of Destiny, the holders' own best Weapon of the other damage type than the path takes
  // the champion's build of the Weapon's type (its best style tab of that type), until a legendary besides it is finished
  if (RULES.destinySwitch.on && k && champ4?.destiny && champ4.destinyReal !== undefined && taken.includes(WEAPON_OF_DESTINY) && !taken.includes(ADAPT)
    && ownedId(itemId(champ4.destiny.icon)) === champ4.destinyReal) {
    const did = champ4.destinyReal;
    const pureOf = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
    const typeOf = (list: Named[]) => {
      const n = { ap: 0, ad: 0 } as Record<string, number>;
      for (const it of list) { const t = pureOf(ownedId(itemId(it.icon))); if (t) n[t]++; }
      return n.ap > n.ad ? "ap" : n.ad > n.ap ? "ad" : "";
    };
    const want = pureOf(did);
    const finOther = [...owned].some((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(i) && ownedId(i) !== did);
    const cur = typeOf([...(champ4.items ?? []), ...(champ4.rest ?? [])]);
    if (want && cur && cur !== want && !finOther) {
      const other = (champ4.builds ?? [])
        .filter((b) => b.items?.length && b.share >= TYPE_MIN && typeOf([...(b.items ?? []), ...(b.rest ?? [])]) === want)
        .sort((a, b) => (b.deepScore ?? 0) - (a.deepScore ?? 0))[0];
      if (other) { champ4 = { ...champ4, ...other, id: champ4.id, builds: champ4.builds, destiny: champ4.destiny, destinyReal: champ4.destinyReal, skills: other.skills ?? champ4.skills }; applied("destinySwitch"); }
    }
  }
  // Back To Basics seals the ultimate (sealedUlt), Draw Your Sword makes you melee (meleeOnly): items of the kind they
  // switch off (DISABLES) leave the path until owned.
  const dead = k ? deadKinds(taken) : new Map<string, string>();
  const sealed = dead.size > 0;
  const deadKind = (tags: string[]) => tags.some((t) => dead.has(t));
  const appliedDead = () => { for (const r of new Set(dead.values())) applied(r); };
  const ultGated = (it: Named) => sealed && !!it?.icon && !owned.has(itemId(it.icon)) && deadKind(tagsOf(it));
  const lists4 = champ4 ? [...(champ4.items ?? []), ...(champ4.rest ?? []), ...(champ4.full ?? []), ...(champ4.laterSlots ?? []).flatMap((x) => x.items)] : [];
  const champ: OverlayChamp | undefined = sealed && champ4 && lists4.some(ultGated) ? withoutGated(champ4, ultGated, rules) : champ4;
  if (champ !== champ4) appliedDead();
  const bootIds = new Set(k?.boots ?? []);
  let slotRows = laterPicks(champ, owned, rules);
  if (slotRows && RULES.itemLimits.on) applied("itemLimits");
  // Off the path (ownedReplan): off-path items of the other damage type than the path, plus augments that point to that
  // type, outnumbering the path items you own, switch what's left to the style build that holds the most of what you own.
  // An item a taken augment itself calls for (its quest, a converter or lean-in item, a confirmed pair, or a build pull
  // its holders show): once you own it, it counts for the build rather than against it (sweep 2026-11-28: Cho'Gath was
  // told to rush Lich Bane for Ethereal Weapon, then to sell it; Ashe's Wooglet's AP switch undid itself after the
  // Zhonya's it rushed).
  // an item a held augment opens on this champion (augmentOpens); opensType: a projected one of a damage type the
  // champion's build has none of only with a converter
  const pureType = (t: string[]) => (t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : "");
  const buildTypes = new Set([...(champ0?.items ?? []), ...(champ0?.rest ?? []), ...(champ0?.full ?? [])].map((it) => (it?.icon ? pureType(k?.items?.[String(itemId(it.icon))] ?? []) : "")));
  let tankyMemo: boolean | undefined;
  const tanky = () => (tankyMemo ??= (() => { const st = enemyStats(game.enemies ?? []); return !!st && Math.round(st.got[0]) >= Math.round(st.usual[0] * BP.cut.hp); })());
  const openOf = (a: number) => {
    const o = RULES.augmentOpens.on ? AUGMENT_OPENS[String(a)]?.[champKey(game.champ)] : undefined;
    if (!o) return o;
    // not restrictive (Nico 2026-12-04): a %-health item still opens when this game's enemy team passes its health
    // breakpoint (hpCounters' cut), the case the simulator's opening is about
    const hpCase = () => RULES.hpCounters.on && HP_ITEMS.has(o.item) && tanky();
    // a damage-type converter (ADAPt: AD to AP, escAPADe: AP to AD) makes the other type fit
    if (RULES.opensType.on && o.projected && !TO_AP.has(a) && !TO_AD.has(a)) {
      const p = pureType(k?.items?.[String(o.item)] ?? []);
      if (p && !buildTypes.has(p) && !hpCase()) { applied("opensType"); return undefined; }
    }
    // opensRealGate: the champion's holders of the augment decide where their list does; else a simulator-only opening
    // gives way where the champion's real games clearly favour the item it was measured against (rule text). Nico's own
    // calls stay. A tanky enemy team lifts only the second test (hpCase): holders who say no are real games too
    if (RULES.opensRealGate.on && !o.nico) {
      const said = HOLDER_OPENS[String(a)]?.[champKey(game.champ)];
      if (said === -1 || (said !== 1 && o.projected && !hpCase() && scoreBeats(game.champ, o.vs, o.item, 0))) { applied("opensRealGate"); return undefined; }
    }
    return o;
  };
  const opens = (i: number) => taken.some((a) => { const o = openOf(a); return !!o && [o.item, ...o.alts].includes(ownedId(i)); });
  const augPulled = (i: number) => {
    const id = ownedId(i);
    if (taken.some((a) => { const o = openOf(a); return !!o && [o.item, ...o.alts].includes(id); })) return true;
    if (RULES.destinyFirst.on && taken.includes(WEAPON_OF_DESTINY) && champ0?.destiny && itemId(champ0.destiny.icon) === id) return true;
    if (taken.some((a) => QUEST_ITEMS[a]?.includes(id) || QUEST_REWARDS[a] === id || (RULES.converterItems.on && !!CONVERTERS[String(a)]?.on && CONVERTERS[String(a)].items.includes(id))
      || (RULES.leanIn.on && !!LEAN_IN[String(a)]?.scaling && LEAN_IN[String(a)].items.includes(id))
      || (RULES.augmentItems.on && AUGMENT_ITEMS.some((x) => x.augment === a && ownedId(x.item) === id)))) return true;
    return RULES.augmentShift.on && taken.length > 0 && shiftOf(taken, id).build >= SHIFT_SWAP_MIN;
  };
  // parts in hand: not boots parts, nor Tear of the Goddess (bought to stack)
  const isPart = (i: number) => !bootIds.has(i) && i !== TEAR_OF_THE_GODDESS && (k?.recipes[i]?.[1] ?? 0) > 0 && (k?.recipes[i]?.[1] ?? 0) < 2000;
  // the inventory with repeats (two Long Swords are two parts to the shop)
  const heldAll = game.items.map(ownedId).filter((i) => isPart(i) || i === TEAR_OF_THE_GODDESS), heldParts = heldAll.filter(isPart);
  // the gold the shop would take off an item's price: each held item once (repeats too), at the highest recipe level it fits
  // (as buyNow), so a part inside a held intermediate isn't counted again (a held Zeal's Cloak of Agility toward Phantom
  // Dancer) and two held Long Swords both count toward Ravenous Hydra. A Tear counts once the whole comes to
  // HELD_OVER_BOOTS: on its own it's bought to stack, not to finish its item next
  const goldOf = (id: number, parts: number[]) => {
    const pool = [...parts];
    const take = (c: number) => { const j = pool.indexOf(c); if (j < 0) return false; pool.splice(j, 1); return true; };
    const grow = (i: number): number => {
      const kids = (k?.recipes[i]?.[2] ?? []).map(ownedId);
      const got = kids.map(take);
      return kids.reduce((sum, c, j) => sum + (got[j] ? k?.recipes[c]?.[1] ?? 0 : 0), 0) + kids.reduce((sum, c, j) => sum + (got[j] ? 0 : grow(c)), 0);
    };
    return grow(ownedId(id));
  };
  const heldGoldOf = (id: number) => { const all = goldOf(id, heldAll); return all >= HELD_OVER_BOOTS ? all : goldOf(id, heldParts); };
  // the unbought Legendary on the champion's own list with the most held gold (HELD_OVER_BOOTS at least, and clearly more
  // than `most`; on a tie the one in `first`, then the more bought one)
  const heldPick = (most: number, ok: (i: number) => boolean, first: (i: number) => boolean = () => false) => {
    const rare = new Set((champ0?.rareItems ?? []).map(ownedId));
    const buys = new Map<number, number>();
    for (const [b, n] of champ0?.bought ?? []) buys.set(ownedId(b), (buys.get(ownedId(b)) ?? 0) + n);
    let pick = 0, gold = 0;
    for (const i of new Set(Object.keys(champ0?.itemScores ?? {}).map((x) => ownedId(Number(x))))) {
      if (owned.has(i) || rare.has(i) || bootIds.has(i) || (k?.recipes[i]?.[1] ?? 0) < 2000 || !ok(i)) continue;
      const g = heldGoldOf(i);
      if (g < HELD_OVER_BOOTS || g <= most + HELD_LEAD || g < gold) continue;
      if (g === gold && (first(i) !== first(pick) ? first(pick) : (buys.get(i) ?? 0) <= (buys.get(pick) ?? 0))) continue;
      if ([...owned].some((o) => rules.clash(o, i)) || (sealed && deadKind(k?.items[String(i)] ?? []))) continue;
      pick = i; gold = g;
    }
    return pick;
  };
  const critRaw = (game.stats ?? [])[0] ?? 0;
  const critNow = critRaw > 2 ? critRaw / 100 : critRaw;
  let paidItem = 0;
  let forced: { style: string; because: string; magic: boolean; type?: "ap" | "ad"; ahead: number } | null = null;
  // augmentRush: an item ownedReplan would count as evidence for the other damage type once bought (of the other type than
  // the path's lists read: off them, or on them outside the core), so a rush never makes buying Next switch the build
  let pivotItem: ((i: number) => boolean) | null = null;
  if (RULES.ownedReplan.on && k && picks) {
    const listed = new Set([...(champ?.items ?? []), ...(champ?.rest ?? []), ...(slotRows ?? []).flatMap((r) => [r.it, ...r.alts])].map((it) => ownedId(itemId(it.icon))));
    const fin = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
    const off = fin.filter((i) => !listed.has(i));
    const tag = (i: number, t: string) => (k.items[String(i)] ?? []).includes(t);
    const magicOf = (ids: number[]) => ids.filter((i) => tag(i, "ap") && !tag(i, "ad")).length > ids.filter((i) => tag(i, "ad") && !tag(i, "ap")).length;
    const pathIds = [...listed].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
    // Evidence of the other damage type outnumbers the path items you own (Nico 2026-11-28: "instead of recommending to
    // sell, go with build"; "doesn't have to be first item, can be augment too"; no item- or champion-specific rules):
    // each finished item of that type you own off the path counts, and so does each augment you took after which
    // players build that type (augment-type-switch.json, archive z >= 4: Eureka, Marksmage, Witchful Thinking...).
    // Archive, all lobbies: a first legendary of the other type is followed by a second of that type 64% of the time
    // (516 of 803), winning 49.8% vs 47.7% for those who go back (correlational). A stray buy after path items still
    // gets the sell tip (sellMismatch).
    const pathMagic = magicOf(pathIds);
    // a path of neither type (tank, most supports) has nothing to switch away from
    const typed = (t: string) => pathIds.filter((i) => tag(i, t) && !tag(i, t === "ap" ? "ad" : "ap")).length;
    const pathTyped = typed("ap") !== typed("ad");
    const pure = (i: number) => (tag(i, "ap") && !tag(i, "ad") ? "ap" : tag(i, "ad") && !tag(i, "ap") ? "ad" : "");
    const want = pathMagic ? "ad" : "ap";
    // an item a taken augment called for was once no evidence against the path (augPulled); pulledEvidence counts it: the
    // path's lists don't hold it (it is in `off`), so buying it was your pivot. It also fits a style the evidence switches to.
    // (not while a type converter is held: ADAPt or escAPADe makes the other type's items the plan's own)
    const converting = taken.some((a) => TO_AP.has(a) || TO_AD.has(a));
    // what the plan adds whatever its type stays no evidence: a held quest's items and reward, the Weapon of Destiny pick
    const questPulled = (i: number) => { const id = ownedId(i); return taken.some((a) => !!QUEST_ITEMS[a]?.includes(id) || QUEST_REWARDS[a] === id)
      || (RULES.destinyFirst.on && taken.includes(WEAPON_OF_DESTINY) && !!champ0?.destiny && itemId(champ0.destiny.icon) === id); };
    // ownedTypeEvidence: an item of the other type the champion's lists hold outside the core (its later picks: Nashor's
    // Tooth or Rabadon's Deathcap on Kai'Sa's on-hit path) is evidence too when you own it, and no longer counts for the path
    const coreIds = new Set((champ?.items ?? []).map((it) => ownedId(itemId(it.icon))));
    const listedTyped = RULES.ownedTypeEvidence.on ? fin.filter((i) => listed.has(i) && !coreIds.has(i) && pure(i) === want && !questPulled(i)) : [];
    // paidEvidence (rule text): an item of the other type you hold most of the parts for counts like a finished one, when
    // you hold clearly more for it than for anything of the path's own (the bars of heldOffPath, which makes it Next)
    let paid = 0;
    if (RULES.paidEvidence.on && pathTyped && !converting && heldParts.length) {
      const i = heldPick(Math.max(0, ...pathIds.filter((x) => !owned.has(x) && pure(x) !== want).map(heldGoldOf)), () => true, (x) => listed.has(x));
      // (nor a crit item past 100% live crit: the crit passes would swap it out, critCap)
      if (i && pure(i) === want && !coreIds.has(i) && !questPulled(i) && !(critNow >= 0.995 && tag(i, "crit") && !CRIT_CONVERTERS.has(champKey(game.champ)))) paid = i;
    }
    const offTyped = [...off.filter((i) => pure(i) === want && (RULES.pulledEvidence.on && !converting ? !questPulled(i) : !augPulled(i))), ...listedTyped, ...(paid ? [paid] : [])];
    const switches = RULES.augmentTypeSwitch.on ? taken.filter((a) => TYPE_SWITCH[String(a)]?.to === want && (typeSwitchAlone(a) || offTyped.length > 0)) : [];
    // (ownedTypeEvidence: what counts for the path is a listed item of its own type; one that fits both types counts OWNED_NEUTRAL)
    const inPath = RULES.ownedTypeEvidence.on ? fin.filter((i) => listed.has(i) && !listedTyped.includes(i)).reduce((n, i) => n + (pure(i) ? 1 : OWNED_NEUTRAL), 0)
      : fin.filter((i) => listed.has(i)).length;
    // Only to a damage type the champion's own players build (typeShare, AramHex item buys, at least TYPE_MIN as for a
    // build style) or to one of the champion's own build styles; replay sweep 2026-11-28: Infinity Edge on Ahri switched her to a crit marksman build, Rabadon's on
    // Camille to AP, Witchful Thinking on Braum to a mage build). AP Zeri passes (4.9% of her buys).
    const ownShare = champ0?.typeShare?.[want];
    const typeOk = ownShare === undefined || ownShare >= TYPE_MIN;
    if (pathTyped) pivotItem = (i: number) => {
      const id = ownedId(i);
      if (pure(id) !== want) return false;
      // listed outside the core: evidence once owned (ownedTypeEvidence), as above
      if (listed.has(id)) return RULES.ownedTypeEvidence.on && !coreIds.has(id) && !questPulled(i);
      return RULES.pulledEvidence.on && !converting ? !questPulled(i) : !augPulled(i);
    };
    if (pathTyped && offTyped.length + switches.length > inPath) {
      const magic = want === "ap";
      const ck = keyIn(picks.builds, game.champ);
      const ownStyles = new Set((ck ? picks.builds![ck] : []).map((x) => x[0]));
      // a style that holds one of your off-path items fits (an augment's own item needn't be in it: it fits any style of
      // its type, `hit`). styleByType: any style of the type does once the type alone decides, counted the same way on both
      // sides: an item of the path's own type is for the path off its lists too (Akali with Cryptbloom and a stray
      // Serpent's Fang stays AP)
      const offPlain = offTyped.filter((i) => !augPulled(i));
      const ownOff = off.filter((i) => pure(i) && pure(i) !== want && !questPulled(i)).length;
      const byType = RULES.styleByType.on && offTyped.length + switches.length > inPath + ownOff;
      let best: { st: string; hit: number; pref: number } | null = null;
      // ownStyleBuild: the champion's own styles of that type, plus one build of its own items of the type
      const typeSt = want === "ap" ? "ap" : "fighter";
      const ownOnly = RULES.ownStyleBuild.on;
      const allSt = [...new Set(Object.values(picks.builds ?? {}).flatMap((b) => b.map((x) => x[0])))];
      for (const st of ownOnly ? [...allSt.filter((x) => ownStyles.has(x)), ...(ownStyles.has(typeSt) ? [] : [typeSt])] : allSt) {
        // only styles of the evidence's damage type (replay audit 2026-11-28: Witchful Thinking switched Twitch to "AD")
        if ((STYLE_TYPE[st] ?? "") !== want) continue;
        // a style of the champion's own (Senna's enchanter build) counts even when the type's share is small
        if (!typeOk && !ownStyles.has(st)) continue;
        // and the style itself (crit, lethality...) at least TYPE_MIN of their styled buys (replay 2026-11-28: one
        // Infinity Edge switched Karthus to crit at 0.3% crit buys; Scopier Weapons gave Twisted Fate lethality at 0.2%)
        // (the build of the champion's own items of the type: its styles of that type together)
        const typeShares = [...new Set(Object.keys(STYLE_TYPE).filter((x) => STYLE_TYPE[x] === want).map((x) => STYLE_SHARE[x] ?? x))].map((x) => champ0?.styleShare?.[x]);
        // (one of the type's styles at TYPE_MIN or more, not their sum: Karthus's AD styles 2.6% + 0.3% + 0.3% let one
        // stray Infinity Edge switch him to an AD build, test-case miner 2026-11-29)
        const stShare = ownOnly && st === typeSt && !ownStyles.has(st) ? (typeShares.some((x) => x !== undefined) ? Math.max(...typeShares.map((x) => x ?? 0)) : undefined)
          : champ0?.styleShare?.[STYLE_SHARE[st] ?? ""];
        if (stShare !== undefined && stShare < TYPE_MIN && !ownStyles.has(st)) continue;
        // ownStyleBuild: a style of the champion's own is its own build; any other is the champion's own items of the type
        const mine = ownStyles.has(st) ? (picks.builds![ck!] ?? []).find(([y]) => y === st) : undefined;
        const cb = !RULES.ownStyleBuild.on ? classBuild(picks, k, st, magic, rules)
          : mine ? [mine[3], mine[4]] as [number[], number[]] : ownBuild(champ0?.bought, picks, k, rules, { type: want });
        if (!cb) continue;
        const ids = new Set([...cb[0], ...cb[1]].map(base));
        const hit = [...fin, ...(paid ? [paid] : [])].filter((i) => ids.has(i) || (pure(i) === want && augPulled(i))).length;
        const pref = (ownStyles.has(st) ? 2 : 0) + (magic && st === "ap" ? 1 : 0);
        if ((byType || (offPlain.filter((i) => ids.has(i)).length >= Math.min(1, offPlain.length) && hit + switches.length > inPath))
          && (!best || hit > best.hit || (hit === best.hit && pref > best.pref))) best = { st, hit, pref };
      }
      const why = [...offTyped.slice(0, 2).map((i) => k.recipes[i][0]), ...switches.slice(0, 1).map((a) => picks.augments[a]?.[0] ?? TYPE_SWITCH[String(a)].name)];
      if (best) {
        // two finished items of the new type and none of the path's: stickToType has you on it whatever the augments say
        const bought = fin.map(pure).filter(Boolean), committed = bought.length >= 2 && bought.every((t) => t === want);
        forced = { style: best.st, magic, because: why.join(" + "), ...(ownOnly && !ownStyles.has(best.st) ? { type: want } : {}), ahead: committed ? Infinity : offTyped.length + switches.length - inPath };
        if (switches.length) applied("augmentTypeSwitch");
        if (paid) { paidItem = paid; applied("paidEvidence"); }
        if (ownOnly) applied("ownStyleBuild");
      }
    }
  }
  // the path as planned, before the items you own take slots in it: what the app told you to buy (pickBuild's main build)
  const planned = new Set([...(champ?.items ?? []), ...(slotRows ? slotRows.map((r) => r.it) : (champ?.rest ?? []))].map((it) => ownedId(itemId(it.icon))));
  // Finished items you own that the path doesn't list take the first later slots you haven't filled.
  if (slotRows && k && RULES.ownedOffPath.on) {
    // as owned ids: a path that names Diadem of Songs lists the Whispering Circlet you hold (Karma got it twice)
    const listed = new Set([...(champ?.items ?? []), ...slotRows.map((r) => r.it)].map((it) => ownedId(itemId(it.icon))));
    const prefix = ((champ?.items ?? []).find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const extra = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !(k.boots ?? []).includes(i) && !listed.has(i));
    const partsGold = (id: number) => { const ps = partsOf(id); return [...owned].filter((h) => ps.has(h) && h !== TEAR_OF_THE_GODDESS).reduce((sum, h) => sum + (k.recipes[h]?.[1] ?? 0), 0); };
    for (const i of extra) {
      // an item you hold most of the parts for (HELD_OVER_BOOTS) gives way last: Shaco with 2,600 of Liandry's 3,000 gold
      // in parts and Imperial Mandate off the path lost Liandry's Torment, not the item beside it
      const open = slotRows.filter((r) => !owned.has(itemId(r.it.icon)));
      const row = open.find((r) => partsGold(itemId(r.it.icon)) < HELD_OVER_BOOTS) ?? open[0];
      if (!row) break;
      row.alts = [row.it, ...row.alts].slice(0, 2);
      row.it = { name: k.recipes[i][0], icon: `${prefix}${220000 + i}.png` };
      applied("ownedOffPath");
    }
    // a later pick that can't be owned with something you have gives way to its first alternative that can
    for (const r of slotRows)
      if (!owned.has(itemId(r.it.icon)) && [...owned].some((o) => rules.clash(o, itemId(r.it.icon)))) {
        const alt = r.alts.find((x) => ![...owned].some((o) => rules.clash(o, itemId(x.icon))));
        if (alt) r.it = alt;
      }
    slotRows = slotRows.filter((r) => owned.has(itemId(r.it.icon)) || ![...owned].some((o) => rules.clash(o, itemId(r.it.icon))));
  }
  // Crit cap (critCap): at 100%+ live crit, a crit item in a later slot gives way to a near-tied option with better
  // synergy (augment pull, then kit match, then a non-crit item whose stats and passive keep full value).
  // Ahead (critCapAhead): with a crit augment taken, the crit the path's unbought crit items will add (25% each, the
  // 16.23 legendaries) counts too, so a crit item that would land past 100% gives way before it's bought. Crit from
  // Stat Anvil shards (game.anvilCrit) is bonus crit the same way.
  const ahead = RULES.critCapAhead.on && (taken.some((a) => CRIT_AUGMENTS.has(a)) || (game.anvilCrit ?? 0) > 0);
  // A champion in the simulator's overcap table (critOvercapWorth) is handled over the whole path below, where every
  // unbought crit item competes for the swap, not only the one that lands past 100%.
  // critFourthData (rule text): at 100%+ live crit the champion's own full builds decide; where they don't back a 4th
  // crit item, critOvercapData swaps a crit item the overcap table keeps without needing a clear lead; where they do, the
  // crit items stay (no critCap, critCapPath or critOvercapData swap)
  const fourthOk = RULES.critFourthData.on && critNow >= 0.995 ? critFourthBacked(game.champ) : undefined;
  const overcapTable = RULES.critOvercapWorth.on ? CRIT_OVERCAP[champKey(game.champ)] : undefined;
  if (slotRows && k && RULES.critCap.on && !overcapTable && fourthOk !== true && (critNow >= 0.995 || ahead) && !CRIT_CONVERTERS.has(champKey(game.champ))) {
    const isCrit = (it: Named) => (k.items[String(itemId(it.icon))] ?? []).includes("crit");
    const coreCrit = (champ?.items ?? []).filter((it) => isCrit(it) && !owned.has(itemId(it.icon))).length;
    const synergy = (it: Named) => {
      const w = RULES.whyBest.on ? whyBest(itemId(it.icon), game.champ, it.name, taken, whyData, profiles, champ?.typeShare)?.kind : undefined;
      return (w === "augment" ? 4 : w === "kit" ? 2 : 0) + (isCrit(it) ? 0 : 1);
    };
    const usedIds = new Set([...(champ?.items ?? []), ...slotRows.map((r) => r.it)].map((it) => itemId(it.icon)));
    // Nico 2026-11-27 (card): a firm swap, not a tiebreak. A crit item not yet bought gives way to that slot's best
    // non-crit option from the champion's slot list (its order = the data's ranking; augment pull, then kit match,
    // break the order). Estimated: the archive is too small to test overcap (-1.7 +- 3.7 pts).
    const pathIds = () => [...(champ?.items ?? []), ...slotRows!.map((r) => r.it)].map((it) => itemId(it.icon));
    for (const [n, r] of slotRows.entries()) {
      if (owned.has(itemId(r.it.icon)) || !isCrit(r.it)) continue;
      const before = coreCrit + slotRows.slice(0, n).filter((x) => isCrit(x.it) && !owned.has(itemId(x.it.icon))).length;
      const live = critNow >= 0.995;
      if (!live && !(ahead && critNow + 0.25 * before >= 0.995)) continue;
      // that slot's options first, then the other later slots' and the later list (Jinx with It's Critical: every
      // slot-4 option is crit or already on the path, so Lord Dominik's stayed at 150% crit)
      const ls = champ?.laterSlots ?? [];
      const list = [...r.alts, ...(ls.find((s) => s.slot === r.slot)?.items ?? []), ...ls.filter((s) => s.slot !== r.slot).flatMap((s) => s.items), ...(champ?.later ?? [])];
      const held = pathIds().filter((i) => i !== itemId(r.it.icon));
      const ranked = list
        .filter((x, n) => !isCrit(x) && list.findIndex((y) => itemId(y.icon) === itemId(x.icon)) === n && !usedIds.has(itemId(x.icon))
          && ![...owned, ...held].some((o) => rules.clash(o, itemId(x.icon))))
        .map((x, n) => ({ x, n }))
        .sort((a, b) => synergy(b.x) - synergy(a.x) || a.n - b.n);
      const better = ranked[0]?.x;
      if (!better) continue;
      usedIds.delete(itemId(r.it.icon));
      usedIds.add(itemId(better.icon));
      r.alts = [r.it, ...r.alts.filter((x) => x !== better)].slice(0, 2);
      r.it = better;
      applied(live ? "critCap" : "critCapAhead");
    }
  }
  // Each item once (pathOnce): a later slot that repeats an earlier item takes its first option not yet in the path.
  if (slotRows && RULES.pathOnce.on) {
    const seen = new Set((champ?.items ?? []).map((it) => itemId(it.icon)));
    slotRows = slotRows.flatMap((r) => {
      const pick = [r.it, ...r.alts].find((x) => !seen.has(itemId(x.icon)) && ![...seen].some((s) => rules.clash(s, itemId(x.icon))));
      if (!pick) return [];
      if (pick !== r.it) { applied("pathOnce"); r = { ...r, it: pick, alts: [r.it, ...r.alts.filter((x) => x !== pick)].slice(0, 2) }; }
      seen.add(itemId(pick.icon));
      return [r];
    });
  }
  const baseList = [...(champ?.items ?? []), ...(slotRows ? slotRows.map((r) => r.it) : (champ?.rest ?? []))].filter((it, i, a) => a.findIndex((x) => itemId(x.icon) === itemId(it.icon)) === i);
  // the style of the build the path comes from: the champion's build tab whose core leads the same way
  const baseStyle = (champ?.builds ?? []).find((b) => b.items?.[0] && champ?.items?.[0] && itemId(b.items[0].icon) === itemId(champ.items[0].icon))?.style ?? null;
  if (RULES.styleWorth.on && forced && STYLE_ITEM_POINTS * forced.ahead + styleShift(game.champ, taken, baseStyle, forced.style) < 100 * HOLDER_MARGIN) {
    forced = null;
    used.delete("ownStyleBuild");
    applied("styleWorth");
  }
  const picked = pickBuild(baseList, picks, k, game.champ, taken, owned, rules, forced, baseStyle, champ0?.bought, planned);
  // the style key of the build the path follows (swapsInPath's style slot): the switched style, else the path's own
  const followStyle = picked.style ? (Object.keys(STYLE_NAMES).find((st) => STYLE_NAMES[st] === picked.style) ?? picked.style) : baseStyle;
  if (picked.style) { slotRows = null; applied(picked.niche ? "nicheBuilds" : picked.holder ? "holderStyle" : forced && picked.because === forced.because ? "ownedReplan" : RULES.augmentReplan.on ? "augmentReplan" : "measuredReplan"); }
  const build = [...picked.list];
  // buildMagic: the damage type of the build being planned (more AP-only than AD-only legendaries in the list), else the
  // champion's damage share (rule text above)
  const champMagic = !!k && (Object.entries(k.champions).find(([a]) => champKey(a) === champKey(game.champ))?.[1] ?? 0.5) > 0.5;
  const buildMagic = (list: Named[] = build) => {
    if (!k || !RULES.buildMagic.on) return champMagic;
    const tg = (i: number, t: string) => (k.items[String(i)] ?? []).includes(t);
    const ids = [...new Set(list.map((it) => ownedId(itemId(it.icon))))].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
    const ap = ids.filter((i) => tg(i, "ap") && !tg(i, "ad")).length, ad = ids.filter((i) => tg(i, "ad") && !tg(i, "ap")).length;
    if (ap === ad) return champMagic;
    if ((ap > ad) !== champMagic) applied("buildMagic");
    return ap > ad;
  };
  // a style re-plan's list can bring an ultimate item back (sealedUlt): it takes the next listed item instead
  if (sealed) for (let j = build.length - 1; j >= 0; j--) {
    if (!ultGated(build[j])) continue;
    const pool = [...(champ?.full ?? []), ...(champ?.laterSlots ?? []).flatMap((x) => x.items), ...(champ?.rest ?? []), ...(champ?.later ?? [])];
    const sub = pool.find((x) => x?.icon && !ultGated(x) && !build.some((b) => itemId(b.icon) === itemId(x.icon) || rules.clash(itemId(b.icon), itemId(x.icon))));
    if (sub) build.splice(j, 1, sub); else build.splice(j, 1);
    appliedDead();
  }
  // Overcap when it pays (critOvercapWorth; Nico 2026-11-28: "allow overcapping if it's worth it", "compare all crit
  // items before making decision"): count the unbought crit items that would land past 100% (live crit, plus 25% for
  // each unbought crit item ahead of them with a crit augment), then swap that many of the path's unbought crit items,
  // core included, picking the ones whose simulator swap gains most (research/crit-overcap: Sivir's Navori +12.7%;
  // Infinity Edge and Lord Dominik's mostly lose when swapped, so they stay). No gain anywhere: overcap stays.
  // A crit item's replacement keeps its damage type (or has none): the later lists mix the champion's styles, so Ashe's AD
  // path at 100% crit got Lich Bane, which stickToType then turned back into Infinity Edge (Nico's Ashe 2026-12-24).
  const critPure = (i: number) => { const t = k?.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
  const critTypeOff = (alt: number, critItem: number) => !!critPure(alt) && !!critPure(critItem) && critPure(alt) !== critPure(critItem);
  // Past 100% live crit, an item the crit passes would swap out (any crit item off the overcap table, a crit item the
  // table swaps on it) never comes back in through a later pass (stickToType's fill put Infinity Edge back for Ashe).
  const critFull = critNow >= 0.995 && fourthOk !== true && RULES.critCap.on && !CRIT_CONVERTERS.has(champKey(game.champ));
  const critBlocked = (i: number) => critFull && (k?.items[String(i)] ?? []).includes("crit") && !(overcapTable && fourthOk !== false && (overcapTable[String(i)]?.[1] ?? 1) <= 0);
  if (overcapTable && k && RULES.critCap.on && (critNow >= 0.995 || ahead) && !CRIT_CONVERTERS.has(champKey(game.champ))) {
    const isCrit = (it: Named) => (k.items[String(itemId(it.icon))] ?? []).includes("crit");
    const open = [...build.keys()].filter((j) => !owned.has(itemId(build[j].icon)) && isCrit(build[j]));
    const over = open.filter((_, n) => critNow + (critNow >= 0.995 ? 0 : 0.25) * n >= 0.995).length;
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const swaps = open
      .map((j) => ({ j, v: overcapTable[String(itemId(build[j].icon))] }))
      .filter((x) => x.v && x.v[1] > 0)
      .sort((a, b) => b.v![1] - a.v![1]);
    let done = 0;
    // critFourthData: where the champion's own full builds back a 4th crit item, the simulator's swaps wait too
    for (const { j, v } of fourthOk === true ? [] : swaps) {
      if (done >= over) break;
      const id = v![0];
      const ids = build.map((it) => itemId(it.icon));
      if (ids.includes(id) || owned.has(id) || !k.recipes[id] || [...owned, ...ids.filter((_, x) => x !== j)].some((o) => rules.clash(o, id))) continue;
      const was = build[j], it: Named = { name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png` };
      build[j] = it;
      // a later slot's pick (the path reads later slots from slotRows) swaps the same way, keeping the crit item as its option
      const row = slotRows?.find((r) => r.it === was || itemId(r.it.icon) === itemId(was.icon));
      if (row) { row.alts = [was, ...row.alts.filter((x) => itemId(x.icon) !== id)].slice(0, 2); row.it = it; }
      done++;
      applied(critNow >= 0.995 ? "critCap" : "critCapAhead");
    }
    // critOvercapData (rule text): where the simulator keeps a crit item past 100% live crit, the champion's own real games
    // still swap it for a later non-crit option they clearly favour (clearLead), the best-scored one
    if (RULES.critOvercapData.on && critNow >= 0.995 && fourthOk !== true) {
      const list = [...(champ?.laterSlots ?? []).flatMap((s) => s.items), ...(champ?.later ?? [])];
      for (const j of [...open].reverse()) {
        if (done >= over) break;
        const was = build[j];
        if (!isCrit(was)) continue;
        const ids = build.map((it) => itemId(it.icon));
        const others = ids.filter((_, x) => x !== j);
        let best: Named | undefined, top = -Infinity;
        for (const x of list) {
          const xid = itemId(x?.icon ?? "");
          if (!x?.icon || isCrit(x) || ids.includes(xid) || owned.has(xid) || [...owned, ...others].some((o) => rules.clash(o, xid))) continue;
          // the crit item's own damage type or none: the later list holds every style's items (Ashe's Lich Bane on her AD path)
          if (critTypeOff(xid, itemId(was.icon))) continue;
          // never an item the champion files as situational: its real lead comes from the games that called for it, and
          // this game's counters come through provenCounters (Smolder's Maw of Malmortius took Lord Dominik's slot, then an
          // augment swap pushed it out, and his Kaenic Rookern counter vs 78% magic damage showed nowhere)
          if ((champ?.situational ?? []).some((s) => itemId(s.icon) === xid)) continue;
          if (fourthOk !== false && !clearLead(game.champ, xid, itemId(was.icon))) continue;
          const sc = itemScore(game.champ, xid)?.score;
          if (sc != null && sc > top) { top = sc; best = x; }
        }
        if (!best) continue;
        build[j] = best;
        const row = slotRows?.find((r) => r.it === was || itemId(r.it.icon) === itemId(was.icon));
        if (row) { row.alts = [was, ...row.alts.filter((x) => itemId(x.icon) !== itemId(best!.icon))].slice(0, 2); row.it = best; }
        done++;
        applied("critOvercapData");
        if (fourthOk === false) applied("critFourthData");
      }
    }
    if (over > done) applied("critOvercapWorth");
  }
  // critCapPath (rule text above): the same swap for the card core's crit items, which critCap never reached; live
  // crit only (ahead, a core Infinity Edge still pays: Draven bought his at 75% with Jeweled Bracelet), and not on a
  // re-planned style's path, whose later options are the card style's (Shaco's crit switch got Nashor's Tooth)
  if (!overcapTable && fourthOk !== true && !picked.style && k && RULES.critCap.on && RULES.critCapPath.on && critNow >= 0.995 && !CRIT_CONVERTERS.has(champKey(game.champ))) {
    const isCrit = (it: Named) => (k.items[String(itemId(it.icon))] ?? []).includes("crit");
    const synergy = (it: Named) => {
      const w = RULES.whyBest.on ? whyBest(itemId(it.icon), game.champ, it.name, taken, whyData, profiles, champ?.typeShare)?.kind : undefined;
      return (w === "augment" ? 4 : w === "kit" ? 2 : 0) + (isCrit(it) ? 0 : 1);
    };
    const ls = champ?.laterSlots ?? [];
    const list = [...ls.flatMap((s) => s.items), ...(champ?.later ?? [])];
    for (let j = 0; j < build.length; j++) {
      const it = build[j];
      if (!it?.icon || owned.has(itemId(it.icon)) || !isCrit(it)) continue;
      const ids = build.map((x) => itemId(x.icon));
      const others = ids.filter((_, x) => x !== j);
      const better = list
        .filter((x, n) => x?.icon && !isCrit(x) && list.findIndex((y) => itemId(y.icon) === itemId(x.icon)) === n && !ids.includes(itemId(x.icon))
          && !owned.has(itemId(x.icon)) && ![...owned, ...others].some((o) => rules.clash(o, itemId(x.icon))) && !critTypeOff(itemId(x.icon), itemId(it.icon)))
        .map((x, n) => ({ x, n }))
        .sort((a, b) => synergy(b.x) - synergy(a.x) || a.n - b.n)[0]?.x;
      if (!better) continue;
      build[j] = better;
      // a later slot's pick swaps the same way, keeping the crit item as its option
      const row = slotRows?.find((r) => r.it === it || itemId(r.it.icon) === itemId(it.icon));
      if (row) { row.alts = [it, ...row.alts.filter((x) => itemId(x.icon) !== itemId(better.icon))].slice(0, 2); row.it = better; }
      applied("critCapPath");
    }
  }
  // stickToType (Nico 2026-11-30, flag review 24-31: "should stick to one path"): once two or more finished items you own
  // are of one damage type and none of the other, the path's unbought items of the other type give way to the
  // champion's own items of the owned type (ownBuild: its players' buys of that type, at least TYPE_MIN of them, never
  // a pooled build). Replay 2026-11-30, every 4th minute of 1,268 archived games: AP Miss Fortune (Liandry's, Luden's)
  // was told to finish Lord Dominik's, Bloodthirster and Infinity Edge, AP Graves Collector and Infinity Edge, AP
  // Kog'Maw Blade of the Ruined King (319 moments in 189 games). Exceptions (Nico): ADAPt and escAPADe convert one type
  // into the other, and items from Pandora's Box or a Transmute are random, not a choice.
  const typeWhy = new Map<Named, string>();
  if (RULES.stickToType.on && k && picks && !picked.style && !taken.some((a) => TO_AP.has(a) || TO_AD.has(a) || TRANSMUTE[a])) {
    const tg = (i: number) => k.items[String(i)] ?? [];
    const pureOf = (i: number) => (tg(i).includes("ap") && !tg(i).includes("ad") ? "ap" : tg(i).includes("ad") && !tg(i).includes("ap") ? "ad" : "");
    const legend = (i: number) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !k.boots.includes(i);
    const types = [...owned].filter(legend).map(pureOf).filter(Boolean);
    const commit = types.length >= 2 && types.every((x) => x === types[0]) ? (types[0] as "ap" | "ad") : null;
    const wrong = commit ? [...build.keys()].filter((j) => { const id = ownedId(itemId(build[j].icon)); return !owned.has(id) && legend(id) && !!pureOf(id) && pureOf(id) !== commit; }) : [];
    const ob = wrong.length ? ownBuild(champ0?.bought, picks, k, rules, { type: commit! }) : null;
    if (ob) {
      // only items of the champion's own build styles that hold what you own, the ones holding most of it first (on-hit
      // Udyr's Blade of the Ruined King and Trinity Force lead to his on-hit list, not his most bought AD items; ownBuild
      // above only checks that its players build the type at all); a crit item only when you own crit (else no crit
      // source). Nothing fits: the item stays.
      const ck = keyIn(picks.builds, game.champ);
      const lists = (ck ? picks.builds![ck] : []).map((x) => [...x[3], ...x[4]].map(base))
        .map((l) => ({ l, hit: l.filter((i) => owned.has(i)).length })).filter((x) => x.hit > 0).sort((x, y) => y.hit - x.hit).flatMap((x) => x.l);
      const critOwned = [...owned].some((i) => tg(i).includes("crit"));
      const cands = lists.filter((c) => legend(c) && pureOf(c) === commit && (critOwned || !tg(c).includes("crit")) && !critBlocked(c));
      const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
      const name = commit === "ap" ? "AP" : "AD";
      for (const j of wrong) {
        const ids = build.map((it) => ownedId(itemId(it.icon)));
        const id = cands.find((c) => !ids.includes(c) && !owned.has(c) && ![...owned, ...ids].some((o) => rules.clash(o, c)));
        if (!id) continue;
        const was = build[j], it: Named = { name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png` };
        const row = slotRows?.find((r) => r.it === was || itemId(r.it.icon) === itemId(was.icon));
        if (row) { row.alts = [was, ...row.alts.filter((x) => itemId(x.icon) !== id)].slice(0, 2); row.it = it; }
        build[j] = it;
        typeWhy.set(it, `Your finished items are ${name}: the rest stays ${name} (its own players' ${name} items).`);
        applied("stickToType");
      }
    }
  }
  const coreLen = picked.core ?? (champ?.items ?? []).length;
  // Rush (augmentRush): an augment whose holders build one item far more AND earlier (augment-item-shift.json, real
  // lobbies: build z >= 3, early z >= 2, +15 pts build share, e.g. Upgrade Stormsurge -> Stormsurge +52 pts, Wooglet's
  // -> Zhonya's) puts that item in the core and makes it Next. Smaller pulls only nudge the order (augmentShift).
  const rushed: { item: Named; by: number; sim?: boolean }[] = [];
  const augName0 = (id: number) => picks?.augments[id]?.[0] ?? `#${id}`;
  const converted: { item: Named; by: number; does: string; at?: number; late?: boolean; projected?: boolean; was?: Named }[] = [];
  // Weapon of Destiny's item when destinyFirst added it to the path (kept in the path like a rush, below)
  let destined: Named | null = null;
  const worth = (it: Named) => itemWorth(game.champ, taken, itemId(it.icon));
  // Kit fit (kitFit): what an augment adds must suit the champion (rule text above).
  const ownIds = new Set([champ0, ...(champ0?.builds ?? [])].flatMap((b) => [...(b?.items ?? []), ...(b?.rest ?? []), ...(b?.full ?? []),
    ...(b?.later ?? []), ...(b?.laterSlots ?? []).flatMap((x) => x.items)]).map((it) => ownedId(itemId(it.icon))));
  const noMana = !!k?.manaless?.some((a) => champKey(a) === champKey(game.champ));
  const melee = !!k?.melee?.some((a) => champKey(a) === champKey(game.champ));
  // Tear items stack and turn with mana spent, so a champion without mana never fills them. Other mana items only when
  // the champion's own builds list them: Malignance is built by 40% of Kennen's and 34% of Rumble's players, Blackfire
  // Torch by 10% of Rumble's (AramHex 16.22 + 16.23), but nothing shows that No Mana, No Problem's conversion works
  // without a mana bar, so Rod of Ages stays out for Katarina or Zac.
  const needsMana = (i: number) => (k?.recipes[ownedId(i)]?.[2] ?? []).includes(TEAR_OF_THE_GODDESS);
  const kitFit = (i: number, realOk = true) => {
    if (!RULES.kitFit.on || !k) return true;
    const t = k.items[String(i)] ?? [];
    if (noMana && needsMana(i)) return false;
    if (ownIds.has(ownedId(i))) return true;
    if (noMana && t.includes("mana")) return false;
    // an item whose headline works only on ranged attacks (Runaan's bolts) is wasted on a melee champion (replay
    // 2026-11-28: Double Tap put Runaan's in Gangplank's, Briar's and Master Yi's core)
    if (melee && t.includes("ranged")) return false;
    // augmentRealGate (3): where the champion's real games have a row for the item, they decide (rule text)
    // (not with a converter held: ADAPt, EscAPADe change what the item does, which the champion's own leads can't see;
    // nor for an augment's confirmed pair item, Steel Your Heart -> Heartsteel 99% of holders: the augment is the reason
    // it's bought, and the champion's overall games, mostly without the augment, can't see it)
    const pairBacked = AUGMENT_ITEMS.some((x) => x.rate >= KIT_PAIR_RATE && x.rate - x.base >= KIT_PAIR_LIFT && taken.includes(x.augment) && ownedId(x.item) === ownedId(i));
    if (RULES.augmentRealGate.on && realOk && !pairBacked && !picked.style && !taken.some((a) => TO_AP.has(a) || TO_AD.has(a) || CONVERTERS[String(a)])) { const r = itemScore(game.champ, i); if (r) return r.score + 2 * r.se >= 0; }
    // a crit item needs the crit style among the champion's own buys (critShare: crit items over all its legendary
    // buys, else styleShare) or a crit augment: a tank's AD share (Bloodmail, Bandlepipes) let Critical Missile rush
    // Infinity Edge on Braum, Rammus and Taric (out-of-pool sweep 2026-11-28; styleShare's styled-only denominator is a
    // handful of picks for tanks, K'Sante crit 67%)
    const cs = champ0?.critShare ?? champ0?.styleShare?.crit;
    // (a crit item that also applies on-hit, Runaan's bolts, fits an on-hit champion: onhit share at least TYPE_MIN)
    const onhitFit = t.includes("onhit") && (champ0?.styleShare?.onhit ?? 0) >= TYPE_MIN;
    if (t.includes("crit") && cs !== undefined && cs < TYPE_MIN && !onhitFit && !taken.some((a) => CRIT_AUGMENTS.has(a))) return false;
    const p = t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : "";
    // an item with no damage type from a confirmed pair most holders follow (data/augment-items.json, rate 50%+: Steel
    // Your Heart -> Heartsteel 99%, Armored Impact -> Thornmail 64%) is archive-backed for any champion. A typed item
    // still needs its type below: Dual Wield -> Blade of the Ruined King (54% of holders) put an AD item in Orianna's
    // and Ahri's path, whose players build AD in under 1% of their legendaries (item deep review 2026-11-28).
    if (!p) return AUGMENT_ITEMS.some((x) => x.rate >= KIT_PAIR_RATE && x.rate - x.base >= KIT_PAIR_LIFT && taken.includes(x.augment) && ownedId(x.item) === ownedId(i));
    // ADAPt and EscAPADe turn one type into the other, so either type then works
    if (taken.some((a) => TO_AP.has(a) || TO_AD.has(a))) return true;
    const e = p;
    const share = champ0?.typeShare?.[e];
    if (share !== undefined) return share >= TYPE_MIN;
    const magic = buildMagic();
    return e === (magic ? "ap" : "ad");
  };
  // converterTiming row for this champion: false = the augment doesn't re-price the item here (or it never beats the
  // planned item), else the first slot it does; undefined = no simulator row
  const convRow = (a: number, i: number) => RULES.converterTiming.on ? CONVERTER_TIMING[String(a)]?.[champKey(game.champ)]?.[String(i)] : undefined;
  const convPays = (a: number, i: number): number | false | undefined => {
    const r = convRow(a, i);
    if (!r) return undefined;
    // simKitShort: where the simulator's abilities fall short of real play, its gain for an item comes from too many
    // basic attacks, so it counts only for an item the champion's own players list (Ezreal, Miss Fortune: Runaan's)
    if (RULES.simKitShort.on && SIM_KIT_SHORT.has(champKey(game.champ)) && !ownIds.has(ownedId(i))) { applied("simKitShort"); return false; }
    return r.slot !== null && (r.gain === null || r.gain >= simGainBar(r.se)) ? r.slot : false;
  };
  // ownAugmentRush: a rush from the augment's holders across all champions only to an item this champion's players
  // build (its build lists, or 1,000+ games and 0.5%+ of its games bought), except the item the augment itself upgrades or quests for
  const boughtIds = new Set((champ0?.bought ?? []).map(([i]) => ownedId(i)));
  const ownRush = (a: number, i: number) => !RULES.ownAugmentRush.on || ownIds.has(ownedId(i)) || boughtIds.has(ownedId(i))
    || !!UPGRADES[a]?.includes(i) || !!QUEST_ITEMS[a]?.includes(i) || QUEST_REWARDS[a] === i;
  if (RULES.augmentRush.on && k) {
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    for (const a of taken) {
      let top = Object.entries(AUGMENT_SHIFT[String(a)] ?? {})
        .filter(([i, v]) => rushPass(a, Number(i), v) && v[0] >= RUSH_LIFT && !!k.recipes[i] && kitFit(Number(i)) && ownRush(a, Number(i)))
        .sort((x, y) => y[1][4] - x[1][4])[0];
      // upgradeTiming: no data rush, but the simulator times the upgraded item earlier on this champion
      const timed = RULES.upgradeTiming.on && !top ? UPGRADE_TIMING[String(a)]?.[champKey(game.champ)] : undefined;
      if (timed && k.recipes[String(timed.item)] && kitFit(timed.item)) { top = [String(timed.item), []]; applied("upgradeTiming"); }
      if (!top) continue;
      const id = Number(top[0]);
      if (owned.has(id) || [...owned].some((o) => o !== id && rules.clash(o, id))) continue;
      if (sealed && deadKind(k.items[top[0]] ?? [])) continue;
      // only an item of the build's damage type (no Wooglet's -> Zhonya's on an AD build) unless ADAPt converts it
      const t = k.items[top[0]] ?? [];
      const pathAp = build.filter((x) => (k.items[String(itemId(x.icon))] ?? []).includes("ap") && !(k.items[String(itemId(x.icon))] ?? []).includes("ad")).length;
      const pathAd = build.filter((x) => (k.items[String(itemId(x.icon))] ?? []).includes("ad") && !(k.items[String(itemId(x.icon))] ?? []).includes("ap")).length;
      const wrongType = (t.includes("ap") && !t.includes("ad") && pathAd > pathAp) || (t.includes("ad") && !t.includes("ap") && pathAp > pathAd);
      // nor one that would switch the build once bought (ownedReplan reads the path's lists, alternatives too: Shyvana's
      // path with Overlord's Bloodmail, Riftmaker, Shadowflame and Death's Dance tied, so Upgrade Ravenous Hydra rushed
      // Ravenous Hydra, and buying it switched her to AD)
      const pivots = !picked.style && !!pivotItem?.(id);
      if ((wrongType || pivots) && !taken.includes(ADAPT)) continue;
      const at = build.findIndex((it) => itemId(it.icon) === id);
      const it: Named = at >= 0 ? build[at] : { name: k.recipes[top[0]][0], icon: `${prefix}${220000 + id}.png` };
      if (at >= 0) build.splice(at, 1);
      // it takes the last core place you haven't bought (or the one it can't be built with); boots keep theirs
      const clash = build.findIndex((x) => rules.clash(itemId(x.icon), id) && !owned.has(itemId(x.icon)));
      if (clash >= 0) build.splice(clash, 1);
      else if (at < 0 && build.length >= 6) {
        const drop = [...build.keys()].reverse().find((j) => !owned.has(itemId(build[j].icon)) && !bootIds.has(itemId(build[j].icon)));
        if (drop !== undefined) build.splice(drop, 1);
      }
      const pos = [...build.keys()].slice(0, coreLen).reverse().find((j) => !owned.has(itemId(build[j].icon)) && !bootIds.has(itemId(build[j].icon))) ?? coreLen - 1;
      build.splice(Math.min(Math.max(pos, 0), build.length), 0, it);
      rushed.push({ item: it, by: a, sim: !!timed && Number(top[0]) === timed.item });
      applied("augmentRush");
    }
    // the path then follows this re-planned list, not the per-slot picks (they'd list the rushed item twice)
    if (rushed.length) slotRows = null;
  }
  // Converters (converterItems): an augment that re-prices a stat (ADAPt, Jeweled Gauntlet, Ethereal Weapon...) puts the
  // item of that kind its holders build most into the core, if it fits the champion's damage type or a taken ADAPt or
  // EscAPADe converts it. Not when the build already switched style for it (Ethereal Weapon's on-hit build).
  if ((RULES.converterItems.on || RULES.leanIn.on) && k && !picked.style) {
    const magic = buildMagic();
    const pure = (id: number) => { const t = k.items[String(id)] ?? []; return t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : ""; };
    const toAp = taken.some((a) => TO_AP.has(a)), toAd = taken.some((a) => TO_AD.has(a));
    const fitsType = (id: number) => { const p0 = pure(id); return !p0 || (p0 === "ap" ? magic || toAd : !magic || toAp); };
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const lean = (a: number): Converter | undefined => {
      const l = RULES.leanIn.on ? LEAN_IN[String(a)] : undefined;
      if (!l?.scaling || !l.items.length) return undefined;
      // an item that gives the augment's stat and the champion's damage type first (Lich Brain on a mage: Riftmaker)
      const own = magic ? "ap" : "ad";
      const items = [...l.items.filter((i) => pure(i) === own), ...l.items.filter((i) => pure(i) !== own)];
      const words: Record<string, string> = { Health: "health", Armor: "armor", SpellBlock: "magic resist", AbilityHaste: "ability haste", AttackSpeed: "attack speed", CriticalStrike: "crit", Mana: "mana", ArmorPenetration: "lethality" };
      return { name: l.name, kind: l.kit.join(", "), champs: null, does: `Scales with ${l.kit.map((t) => words[t]).filter(Boolean).join(" and ") || "it"}`, items, on: true };
    };
    // tankConverter: a tank build takes no converter damage item its own builds don't list (rule text above)
    const mainStyle = [...(champ0?.builds ?? [])].sort((x, y) => y.share - x.share)[0]?.style;
    const tankBuild = RULES.tankConverter.on && (mainStyle === "tank" || !build.slice(0, coreLen).some((it) => pure(itemId(it.icon))));
    const tankSkip = (i: number) => tankBuild && !!pure(i) && !ownIds.has(ownedId(i));
    // augmentRealGate (2): the planned next legendary, before any augment add
    const baseNext = build.map((it) => itemId(it.icon)).find((i) => !owned.has(i) && !owned.has(ownedId(i)) && !bootIds.has(i) && (k.recipes[String(i)]?.[1] ?? 0) >= 2000);
    for (const a of taken) {
      const cv = (RULES.converterItems.on ? CONVERTERS[String(a)] : undefined) ?? lean(a);
      if (!cv?.on || (cv.champs === "ap" && !magic) || (cv.champs === "ad" && magic)) continue;
      const ids = build.map((it) => itemId(it.icon));
      // already building one of its items: nothing to add
      if (cv.items.some((i) => ids.includes(i) || owned.has(i))) continue;
      // augmentItemsEarly: holders must build it earlier, the rush's early bar
      // simConverterSlot: for the augments Nico chose to time by the simulator, its slot (past the noise bar) counts as early
      const early = (i: number) => {
        if (!RULES.augmentItemsEarly.on) return true;
        const v = (AUGMENT_SHIFT[String(a)] ?? AUGMENT_SHIFT[String(a + 1000)] ?? {})[String(i)];
        if (!!v && rushPass(a, i, v)) return true;
        if (RULES.simConverterSlot.on && SIM_SLOT_AUGMENTS.has(a) && typeof convPays(a, i) === "number") { applied("simConverterSlot"); return true; }
        // augmentRealGate (2): a lean-in augment's item that clearly leads the planned next item in real games (rule text)
        if (!CONVERTERS[String(a)] && baseNext !== undefined && !picked.style && realClearlyBetter(game.champ, i, baseNext)) { applied("augmentRealGate"); return true; }
        return false;
      };
      // converterTiming: only an item the simulator says the augment re-prices on this champion (no row: as before)
      const pays = (i: number) => convPays(a, i) !== false;
      if (cv.items.some((i) => k.recipes[i] && fitsType(i) && kitFit(i) && tankSkip(i))) applied("tankConverter");
      const passing = cv.items.filter((i) => k.recipes[i] && fitsType(i) && kitFit(i) && !tankSkip(i) && early(i) && pays(i) && !(sealed && deadKind(k.items[String(i)] ?? [])) && ![...owned, ...ids].some((o) => rules.clash(o, i)));
      // augmentItemLead: the list's first passing item gives way to another passing one with a clear real lead (rule text)
      const id = passing.length ? leadPick(game.champ, passing[0], passing) : undefined;
      if (id !== undefined && id !== passing[0]) applied("augmentItemLead");
      if (cv.items.some((i) => k.recipes[i] && fitsType(i) && kitFit(i) && early(i) && !pays(i))) applied("converterTiming");
      if (id === undefined) {
        if (cv.items.some((i) => k.recipes[i] && fitsType(i) && kitFit(i) && !early(i))) applied("augmentItemsEarly");
        // converterLater: built far more by holders, just not earlier: right after the core (rule text above)
        const pull = (i: number) => { const v = (AUGMENT_SHIFT[String(a)] ?? AUGMENT_SHIFT[String(a + 1000)] ?? {})[String(i)]; return !!v && v[4] >= rushBars(a, i).build; };
        // only an on-hit converter's AP item on an AP champion (Nico's call was Lich Bane for AP), of the champion's own damage type (not one a conversion makes fit: ADAPt's
        // Manamune stays out), and only where the simulator has no row (its slot decides timing there)
        const own = (i: number) => pure(i) === (magic ? "ap" : "ad");
        const late = RULES.converterLater.on && RULES.augmentItemsEarly.on && CONVERTERS[String(a)] === cv && cv.kind === "OnHit" && magic
          ? cv.items.find((i) => k.recipes[i] && own(i) && kitFit(i) && !tankSkip(i) && !early(i) && pull(i) && convRow(a, i) === undefined && !(sealed && deadKind(k.items[String(i)] ?? [])) && ![...owned, ...ids].some((o) => rules.clash(o, i)))
          : undefined;
        if (late !== undefined) {
          const it: Named = { name: k.recipes[late][0], icon: `${prefix}${220000 + late}.png` };
          build.splice(Math.min(coreLen, build.length), 0, it);
          // it waits for the first legendary slot after the core
          const slot = build.slice(0, coreLen).filter((x) => !bootIds.has(itemId(x.icon))).length + 1;
          converted.push({ item: it, by: a, does: cv.does, at: slot, late: true });
          applied("converterLater");
        }
        continue;
      }
      const it: Named = { name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png` };
      // it takes the last core place you haven't bought and no other augment claimed; that item moves just past the core
      const claimed = new Set([...rushed, ...converted].map((r) => r.item));
      const j = [...build.keys()].slice(0, coreLen).reverse().find((x) => !owned.has(itemId(build[x].icon)) && !bootIds.has(itemId(build[x].icon)) && !claimed.has(build[x]));
      // converterTiming: an item the simulator times past every core legendary joins right after the core instead of
      // taking a core place (a core of three legendaries put ADAPt's Manamune 3rd on Fizz, slot 4 by the simulator)
      const simAt = convPays(a, id);
      const coreLegs = build.slice(0, coreLen).filter((x) => !bootIds.has(itemId(x.icon))).length;
      if (typeof simAt === "number" && simAt > coreLegs) { build.splice(Math.min(coreLen, build.length), 0, it); applied("converterTiming"); }
      else if (j === undefined) build.push(it);
      else { const [moved] = build.splice(j, 1, it); build.splice(Math.min(coreLen, build.length), 0, moved); }
      converted.push({ item: it, by: a, does: cv.does });
      applied(CONVERTERS[String(a)] ? "converterItems" : "leanIn");
    }
    // a projected opening (wide_opens.py: simulator only, no real holders yet) says so on the card
    const opensDoes = (a: number, o: { projected?: boolean }) => `${o.projected ? "Projected: " : ""}${CONVERTERS[String(a)]?.does ?? "Makes this item worth buying"}`;
    // augmentOpens: an item a held augment opens takes the planned item's place where the simulator says the augment
    // turns a clear loss into a clear win (Karthus with ADAPt: Essence Reaver over Liandry's as the 2nd item)
    // holderTiming: the augment's real holders clearly buy this item later than other players (rule text): it waits for
    // the first slot after the core instead of the simulator's slot inside it
    const openAt = (a: number, i: number, slot: number): [number, boolean] => {
      const v = (AUGMENT_SHIFT[String(a)] ?? AUGMENT_SHIFT[String(a + 1000)] ?? {})[String(ownedId(i))];
      const after = build.slice(0, coreLen).filter((x) => !bootIds.has(itemId(x.icon))).length + 1;
      if (!RULES.holderTiming.on || !v || v[5] > -RUSH_Z_EARLY || slot >= after) return [slot, false];
      applied("holderTiming");
      return [after, true];
    };
    for (const a of taken) {
      const o = openOf(a);
      if (!o) continue;
      const ids = build.map((it) => itemId(it.icon));
      // already planned, but after the item it beats at this decision (augmentShift puts Critical Healing's Rite of Ruin
      // after the core): the two trade places below, so nothing drops out of the path (Nico 2026-12-04, Karma: "Rite of
      // ruin on karma was for critical healing")
      const vsAt = ids.findIndex((i) => ownedId(i) === ownedId(o.vs)), lateAt = ids.indexOf(o.item);
      const swap = vsAt >= 0 && lateAt > vsAt && !owned.has(o.item) && !owned.has(ids[vsAt]) && !owned.has(ownedId(ids[vsAt]));
      if (!swap && [o.item, ...o.alts].some((i) => ids.includes(i) || owned.has(i))) continue;
      // the simulator's flip is against the item it was compared with (o.vs) on the champion's usual path: a build that
      // neither plans nor owns that item is a different build, where the flip says nothing (Nico 2026-11-30 flag 38: a
      // tank Rengar with Heartsteel, Unending Despair and Bloodmail got escAPADe's Nashor's Tooth, found vs The Collector)
      if (!ids.some((i) => ownedId(i) === ownedId(o.vs)) && !owned.has(o.vs) && !owned.has(ownedId(o.vs))) continue;
      // ...and on the items bought before it: when most finished items you own are off that path, it's a different build
      // (the tank Rengar's path still listed The Collector until his owned items re-planned it)
      const usual = new Set([...(champ?.items ?? []), ...(champ?.rest ?? [])].map((x) => ownedId(itemId(x.icon))));
      const legs = [...owned].filter((i) => BP_FINISHED.has(i) && !bootIds.has(i));
      const off = legs.filter((i) => !usual.has(i));
      if (off.length > legs.length - off.length) continue;
      if (swap) {
        const claimed = new Set([...rushed, ...converted].map((r) => r.item));
        if (claimed.has(build[vsAt])) continue;
        [build[vsAt], build[lateAt]] = [build[lateAt], build[vsAt]];
        const [at, late] = openAt(a, o.item, o.slot);
        converted.push({ item: build[vsAt], by: a, does: opensDoes(a, o), at, ...(late ? { late } : {}), projected: !!o.projected });
        applied("augmentOpens");
        continue;
      }
      // simKitShort: where the simulator's kit falls short of real play its gain comes from too many basic attacks, so
      // the item must be one the champion's own builds list, or one another held augment converts (Purist - Caster's
      // Nashor's Tooth). Nico 2026-11-29: escAPADe's Lich Bane on Jhin, Nashor's on Graves and Kha'Zix, "don't attack
      // often enough to make nashor viable (unless purist caster)"
      const short = (i: number) => RULES.simKitShort.on && SIM_KIT_SHORT.has(champKey(game.champ)) && !ownIds.has(ownedId(i))
        && !taken.some((b) => b !== a && !!CONVERTERS[String(b)]?.on && CONVERTERS[String(b)].items.includes(ownedId(i)));
      if ([o.item, ...o.alts].some(short)) applied("simKitShort");
      // tankConverter: a tank build stays tank here too, unless its own builds list the item (replay of the archive,
      // 2026-12-06: the pull search's Ethereal Weapon -> Blade of the Ruined King had reached Alistar's and Zac's paths)
      if ([o.item, ...o.alts].some((i) => k.recipes[i] && tankSkip(i))) applied("tankConverter");
      const id = [o.item, ...o.alts].find((i) => k.recipes[i] && !short(i) && !tankSkip(i) && !(sealed && deadKind(k.items[String(i)] ?? [])) && ![...owned, ...ids].some((x) => rules.clash(x, i)));
      if (id === undefined) continue;
      const it: Named = { name: k.recipes[id][0], icon: `${prefix}${220000 + id}.png` };
      const claimed = new Set([...rushed, ...converted].map((r) => r.item));
      // the item the simulator compared it with, when still to buy; else the last core place, as for a converter item
      const vs = build.findIndex((x) => itemId(x.icon) === o.vs && !owned.has(o.vs) && !claimed.has(x));
      const j = vs >= 0 ? vs : [...build.keys()].slice(0, coreLen).reverse().find((x) => !owned.has(itemId(build[x].icon)) && !bootIds.has(itemId(build[x].icon)) && !claimed.has(build[x]));
      // the planned item it replaces in place: the next item's first alternative (nextAlts)
      const was = vs >= 0 ? build[vs] : undefined;
      if (j === undefined) build.splice(Math.min(coreLen, build.length), 0, it);
      else if (vs >= 0) {
        // a later slot's pick (the path reads later slots from slotRows) is replaced the same way, keeping the planned
        // item as its option (opensLaterSlot: Butterflies' Dawncore for Nami's 5th item, Imperial Mandate, had gone in
        // after the core while Imperial Mandate kept its slot and the 6th, Staff of Flowing Water, fell off the path)
        const row = RULES.opensLaterSlot.on ? slotRows?.find((r) => r.it === was || itemId(r.it.icon) === itemId(was!.icon)) : undefined;
        if (row) { row.alts = [was!, ...row.alts.filter((x) => itemId(x.icon) !== id)].slice(0, 2); row.it = it; applied("opensLaterSlot"); }
        build[j] = it;
      }
      else { const [moved] = build.splice(j, 1, it); build.splice(Math.min(coreLen, build.length), 0, moved); }
      const [at, late] = openAt(a, id, o.slot);
      converted.push({ item: it, by: a, does: opensDoes(a, o), at, ...(late ? { late } : {}), projected: !!o.projected, was });
      applied("augmentOpens");
    }
  }
  // Weapon of Destiny's best item (AramHex real games) that the path doesn't have joins it before any legendary is
  // finished, taking the last core place you haven't bought (the same swap as converter items): 31 of 172 champions'
  // best Weapon (e.g. Darius Endless Hunger, 89k of 227k Weapon games, 56% win) was missing from their path, so the
  // destinyFirst move below found nothing (2026-11-25 check against AramHex hero_augment_items).
  if (RULES.destinyFirst.on && k && champ?.destiny && taken.includes(WEAPON_OF_DESTINY)) {
    const did = itemId(champ.destiny.icon);
    const fin0 = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i)).length;
    const ids = build.map((it) => itemId(it.icon));
    // only an item of the path's damage type, as for a rush (sweep 2026-11-28: Endless Hunger first on AP Trundle and
    // Miss Fortune paths, then the build flipped to AD once it was bought), unless ADAPt converts it
    const pureOf = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
    const nAp = build.filter((x) => pureOf(itemId(x.icon)) === "ap").length, nAd = build.filter((x) => pureOf(itemId(x.icon)) === "ad").length;
    const wrongType = did !== null && ((pureOf(did) === "ap" && nAd > nAp) || (pureOf(did) === "ad" && nAp > nAd)) && !taken.includes(ADAPT);
    if (!fin0 && did !== null && !wrongType && k.recipes[did] && !ids.includes(did) && ![...owned, ...ids].some((o) => rules.clash(o, did))) {
      const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
      const it: Named = { name: k.recipes[did][0], icon: `${prefix}${220000 + did}.png` };
      const claimed = new Set([...rushed, ...converted].map((r) => r.item));
      const j = [...build.keys()].slice(0, coreLen).reverse().find((x) => !owned.has(itemId(build[x].icon)) && !bootIds.has(itemId(build[x].icon)) && !claimed.has(build[x]));
      if (j === undefined) build.splice(Math.min(coreLen, build.length), 0, it);
      else { const [moved] = build.splice(j, 1, it); build.splice(Math.min(coreLen, build.length), 0, moved); }
      destined = it;
    }
  }
  // Quests (questItems): every item a taken quest augment needs joins the path once the path or your items hold one of
  // them (Galio's Wooglet's path rushed Zhonya's but had no Rabadon's; Darius's Ultra Hydra path held two of three).
  // Each takes the last unbought place no other rule claimed (never boots or another quest item), right
  // after the quest item before it.
  const questAt = new Map<Named, string>();
  const questLive = new Set<number>();
  if (RULES.questItems.on && k) for (const a of taken) {
    const req = QUEST_ITEMS[a];
    if (!req) continue;
    const idOf = (it: Named) => ownedId(itemId(it.icon));
    const has0 = (i: number) => owned.has(i) || build.slice(0, 6).some((it) => idOf(it) === i);
    // in play once the path or your items hold one, or the augment's own pull puts one there for this kit
    if (!req.some((i) => has0(i) || (augPulled(i) && kitFit(i)))) continue;
    // and only on a path of their damage type, as for a rush (synthetic games 2026-11-28: three Hydras on AP Twisted
    // Fate and Udyr), unless ADAPt or EscAPADe converts it or other rules already put most of the set there
    const pureQ = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
    const qAp = build.slice(0, 6).filter((x) => pureQ(idOf(x)) === "ap").length, qAd = build.slice(0, 6).filter((x) => pureQ(idOf(x)) === "ad").length;
    if (!taken.some((x) => TO_AP.has(x) || TO_AD.has(x)) && req.filter(has0).length * 2 < req.length && req.some((i) => (pureQ(i) === "ap" && qAd > qAp) || (pureQ(i) === "ad" && qAp > qAd))) continue;
    const missing = req.filter((i) => !has0(i));
    if (missing.some((i) => !k.recipes[i] || (sealed && (k.items[String(i)] ?? []).includes("ult")) || [...owned].some((o) => rules.clash(o, i)))) continue;
    const claimed = new Set([...rushed, ...converted].map((r) => r.item));
    // the quest outranks core items (its holders own them all, whatever they gave up), never boots, an owned
    // item, another augment's rush or converter item, or the item another held augment upgrades (Jinx: Ultra Hydra's
    // third Hydra had pushed out Upgrade Infinity Edge's Infinity Edge)
    const upgraded = (id: number) => taken.some((b) => b !== a && (!!UPGRADES[b]?.includes(id) || !!UPGRADES[b % 1000 + 1000]?.includes(id)));
    const free = (j: number) => { const id = idOf(build[j]); return !owned.has(id) && !bootIds.has(id) && !req.includes(id) && !claimed.has(build[j]) && !upgraded(id); };
    // all of them or none: a quest left one item short pays nothing. Finished items and boots you own that the path
    // doesn't list yet take their slots later (ownedOffPath), so the set has to fit beside them (Jinx holding boots and
    // Phantom Dancer off the path: Ultra Hydra's third Hydra fit the path's six, then her items pushed out the
    // Infinity Edge that Upgrade Infinity Edge rushes)
    const head = build.slice(0, 6).filter((it) => !missing.includes(idOf(it)));
    const off = [...owned].filter((o) => (bootIds.has(o) || (k.recipes[o]?.[1] ?? 0) >= 2000) && !head.some((it) => idOf(it) === o) && !missing.includes(o)).length;
    const room = Math.max(6 - off, 0);
    if (head.length + missing.length > room && head.filter((it) => free(build.indexOf(it))).length < head.length + missing.length - room) continue;
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    for (const i of missing) {
      const at0 = build.findIndex((it) => idOf(it) === i);
      if (at0 >= 0) build.splice(at0, 1);
      if (build.slice(0, room).length >= room) {
        const back = [...build.keys()].slice(0, room).reverse();
        const drop = back.find((j) => j >= coreLen && free(j)) ?? back.find(free);
        if (drop === undefined) break;
        build.splice(drop, 1);
      }
      const last = Math.max(...build.map((it, j) => (req.includes(idOf(it)) ? j : -1)));
      const it: Named = { name: k.recipes[i][0], icon: `${prefix}${220000 + i}.png` };
      build.splice(Math.min(last + 1, build.length), 0, it);
      questAt.set(it, `${augName0(a)} quest needs it`);
      applied("questItems");
    }
    req.forEach((i) => questLive.add(i));
    if (questAt.size) slotRows = null;
  }
  // converterBeats: an item a held augment's conversion makes strictly better than a planned one of its kind takes that
  // one's place (rule text). Not an item you own, and never next to something it can't be owned with.
  const beatsWhy = new Map<Named, string>();
  if (RULES.converterBeats.on && k) for (const p of CONVERTER_BEATS) {
    if (!taken.includes(p.augment) || !k.recipes[p.by] || owned.has(p.replaces)) continue;
    if (p.champions && !p.champions.includes(champKey(game.champ))) continue;
    const j = build.findIndex((it) => ownedId(itemId(it.icon)) === p.replaces);
    if (j < 0) continue;
    // the item that beats it is already planned or owned: its confirmed alternates take the place, in order; with none
    // free, it stays (Vayne with escAPADe who bought Lord Dominik's Regards had Nashor's Tooth back as her 6th item)
    const inBuild = (id: number) => build.some((it, n) => n !== j && ownedId(itemId(it.icon)) === id);
    const clashes = (id: number) => [...owned].some((o) => o !== p.replaces && !TIER1_BOOTS.has(o) && rules.clash(o, id));
    const pick = !inBuild(p.by) ? { by: p.by, why: p.why } : (p.alts ?? []).find((a) => k.recipes[a.by] && !inBuild(a.by) && !clashes(a.by));
    if (!pick || clashes(pick.by)) continue;
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const it: Named = { name: k.recipes[pick.by][0], icon: `${prefix}${220000 + pick.by}.png` };
    build[j] = it;
    const cost = [p.givesUp.length ? `gives up ${p.givesUp.join(" and ")}` : "", p.gold > 0 ? `costs ${p.gold} gold more` : ""].filter(Boolean).join(", ");
    if (pick.why) beatsWhy.set(it, pick.why);
    else beatsWhy.set(it, `${p.augmentName}: ${p.now} instead of ${k.recipes[p.replaces][0]}'s ${p.was}${cost ? ` (${cost})` : ""}.`);
    applied("converterBeats");
  }
  // augmentCloseCall: a planned item or pair of boots gives way to one that does clearly better with the augments you hold
  // (rule text)
  let bootsWas: { it: Named; was: Named } | null = null;
  if (RULES.augmentCloseCall.on && k && taken.length && !picked.style) {
    const idOf = (it: Named) => ownedId(itemId(it.icon));
    // AD, AP, both or neither: a hybrid (Nashor's Tooth) and a tank item (Heartsteel) are both "not pure", but not alike
    const damage = (i: number) => { const t = k.items[String(i)] ?? []; return `${t.includes("ad")}${t.includes("ap")}`; };
    const crit = (i: number) => (k.items[String(i)] ?? []).includes("crit");
    const slotOf = (i: number) => BUY_SLOT_OWN[champKey(game.champ)]?.[String(i)] ?? BUY_SLOT[String(i)];
    const rare = new Set((champ0?.rareItems ?? []).map(ownedId));
    const list = Object.keys(champ0?.itemScores ?? {}).map((i) => ownedId(Number(i))).filter((i, n, all) => all.indexOf(i) === n && !rare.has(i));
    const partsOf = (i: number): number[] => (k.recipes[String(i)]?.[2] ?? []).flatMap((p) => [p, ...partsOf(p)]);
    const claimed = new Set([...[...rushed, ...converted].map((r) => r.item), ...(destined ? [destined] : []), ...questAt.keys(), ...beatsWhy.keys()]);
    const prefix = (build.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const signals = nicheSignals(picks, game.champ, taken, baseStyle, planned);
    // a held quest's set comes whole or not at all (questItems): never one of its items out or in here
    const questSet = new Set(RULES.questItems.on ? taken.flatMap((a) => QUEST_ITEMS[a] ?? []) : []);
    const finished = [...bootIds].filter((i) => !TIER1_BOOTS.has(i)), haveBoots = finished.some((i) => owned.has(i));
    const oneWay = oneBuild(game.champ, champ0?.styleShare, champ0?.builds);
    // what may take planned item `p`'s place, before the call: same damage type, usually bought within one slot of it, and
    // built from every part of `p` you hold (else buying a part of the swapped-in item undid the swap). Boots trade with boots, while you own none and where their results speak for this build (oneBuild)
    const rivals = (p: number, ids: number[]): number[] => {
      if (finished.includes(p)) return haveBoots ? [] : finished.filter((id) => id !== p && k.recipes[String(id)] && (oneWay || resistBoots(k.items, id, p)));
      if (bootIds.has(p) || (k.recipes[String(p)]?.[1] ?? 0) < 2000) return [];
      const held = partsOf(p).filter((x) => owned.has(x) && (k.recipes[String(x)]?.[1] ?? 0) >= 1000);
      const was = slotOf(p);
      return list.filter((id) => {
        if (ids.includes(id) || owned.has(id) || bootIds.has(id) || questSet.has(id) || (k.recipes[String(id)]?.[1] ?? 0) < 2000 || damage(id) !== damage(p)) return false;
        const at = slotOf(id);
        return at !== undefined && was !== undefined && Math.abs(at - was) <= 1 && held.every((x) => partsOf(id).includes(x));
      });
    };
    for (let round = 0; round < 7; round++) {
      const ids = build.slice(0, 6).map(idOf);
      const crits = ids.filter(crit).length;
      let best: { j: number; id: number; over: number; by: number } | null = null;
      for (const [j, p] of ids.entries()) {
        if (owned.has(p) || questSet.has(p) || claimed.has(build[j])) continue;
        const pair = finished.includes(p);
        for (const id of rivals(p, ids)) {
          if (signals.has(id)) continue;
          const call = augmentCloseCall(game.champ, taken, id, p, pair ? { pooled: resistBoots(k.items, id, p) } : undefined);
          if (!call || call.over <= 0 || (best && call.over <= best.over)) continue;
          if (!pair) {
            if (crit(id) && !crit(p) && crits >= 4) continue;
            if (!kitFit(id) || (sealed && deadKind(k.items[String(id)] ?? []))) continue;
            if ([...owned, ...ids.filter((x) => x !== p)].some((x) => rules.clash(x, id) || rolePair(game.champ, x, id))) continue;
          }
          best = { j, id, over: call.over, by: call.by };
        }
      }
      if (!best) break;
      const was = build[best.j];
      const it: Named = { name: k.recipes[String(best.id)][0], icon: `${prefix}${220000 + best.id}.png` };
      const pair = bootIds.has(best.id);
      if (pair) bootsWas = { it, was };
      const row = pair ? undefined : slotRows?.find((r) => r.it === was || idOf(r.it) === idOf(was));
      if (row) { row.alts = [was, ...row.alts.filter((x) => idOf(x) !== best!.id)].slice(0, 2); row.it = it; }
      build[best.j] = it;
      claimed.add(it);
      beatsWhy.set(it, `${augName0(best.by)}: ${pair ? "these do" : "this does"} better with it than ${was.name}.`);
      applied("augmentCloseCall");
    }
  }
  // holderItems: an item this champion's holders of a held augment adopt (holder-items.json: 30%+ of them, 15+ points
  // over the champion's players without it, at most half a point under their average finished item's win rate) that the
  // path lacks takes the place of a planned item it can't be owned with, else of the last still-to-buy item holders don't
  // keep (kept: built by them less than 15 points under it, or by 5%+ of them winning more), at the slot its buyers usually
  // buy it in. After every other augment rule (it adds only what they left out); never an owned item, boots
  // or an item another rule placed.
  // how many of the champion's own games finish each item (holderKeptSlot)
  const ownGames = new Map((champ0?.bought ?? []).map(([b, n]) => [ownedId(b), n]));
  const hItems = RULES.holderItems.on && k ? HOLDER_ITEMS[keyIn(HOLDER_ITEMS, game.champ) ?? ""] : undefined;
  // What another rule places is left to it: Weapon of Destiny's item (destinyFirst), a converter's own items
  // (converterItems, simulator-timed) and a quest's (questItems: all of them or none).
  const ownRule = (a: number) => a === WEAPON_OF_DESTINY;
  // kept apart from converted: an adopted item is built, not rushed (converted items go to the front of Next)
  const adopted: typeof converted = [];
  const ownItem = (a: number, i: number) => (RULES.converterItems.on && !!CONVERTERS[String(a)]?.on && CONVERTERS[String(a)].items.includes(i)) || !!QUEST_ITEMS[a]?.includes(i);
  const converting = taken.some((a) => TO_AP.has(a) || TO_AD.has(a));
  const kitBasic = (i: number) => { const t = k?.items[String(i)] ?? []; return !RULES.kitFit.on || ownIds.has(ownedId(i)) || (!(noMana && (needsMana(i) || t.includes("mana"))) && !(melee && t.includes("ranged"))); };
  if (hItems && k) for (const a of taken) {
    if (ownRule(a)) continue;
    for (const [id, share, usual, , stays] of hItems[String(a)] ?? []) {
      const ids = build.slice(0, 6).map((it) => ownedId(itemId(it.icon)));
      // only an item that fits the kit (kitFit's mana and ranged checks: its holders' games are the rest of the evidence)
      // and the path's damage type (as for a rush), unless a converter is held
      const pt = pureType(k.items[String(id)] ?? []), n = (t: string) => ids.filter((b) => pureType(k.items[String(b)] ?? []) === t).length;
      if (ownItem(a, id) || !kitBasic(id) || (!converting && pt && n(pt === "ap" ? "ad" : "ap") > n(pt))) continue;
      // nor a crit item the crit passes swap out past 100% live crit (critBlocked)
      if (ids.includes(id) || owned.has(id) || !k.recipes[id] || [...owned].some((o) => rules.clash(o, id)) || (sealed && deadKind(k.items[String(id)] ?? [])) || critBlocked(id)) continue;
      const claimed = new Set([...[...rushed, ...converted, ...adopted].map((x) => x.item), ...(destined ? [destined] : []), ...questAt.keys(), ...beatsWhy.keys()]);
      const open = (x: number) => !owned.has(ids[x]) && !bootIds.has(ids[x]) && !claimed.has(build[x]);
      // a planned item it can't be owned with that holders don't keep, else the last still-to-buy one they don't keep
      let j = ids.findIndex((b, x) => open(x) && rules.clash(b, id) && !stays.includes(b));
      if (j < 0) j = [...ids.keys()].reverse().find((x) => open(x) && !stays.includes(ids[x])) ?? -1;
      // every still-to-buy item is one holders keep, because an item you bought took the place it would have taken: the
      // one the champion's players finish least gives way if the holders build this item more often than they finish
      // that one (holderKeptSlot). Lulu with Enchanting Butterflies, Sword of Blossoming Dawn bought (Nico 2026-12-25):
      // Dawncore (54% of holders) over Staff of Flowing Water (25% of Lulu's players), not dropped from the path.
      if (j < 0 && RULES.holderKeptSlot.on && ids.length >= 6 && ids.some((b) => owned.has(b) && !bootIds.has(b) && !stays.includes(b))) {
        const games = usual > 0 ? (ownGames.get(id) ?? 0) / usual : 0;
        const rate = (x: number) => (ownGames.has(ids[x]) && games > 0 ? ownGames.get(ids[x])! / games : Infinity);
        const least = [...ids.keys()].filter(open).sort((x, y) => rate(x) - rate(y) || y - x)[0];
        if (least !== undefined && rate(least) < share) { j = least; applied("holderKeptSlot"); }
      }
      if (j < 0 || ids.some((b, x) => x !== j && rules.clash(b, id))) continue;
      const it: Named = { name: k.recipes[id][0], icon: `${(build.find((x) => x.icon)?.icon ?? "").replace(/\d+\.png$/, "")}${220000 + id}.png` };
      const was = build[j];
      const row = slotRows?.find((x) => itemId(x.it.icon) === itemId(was.icon));
      if (row) { row.alts = [was, ...row.alts.filter((x) => itemId(x.icon) !== id)].slice(0, 2); row.it = it; }
      build.splice(j, 1);
      // it takes the legendary slot its buyers usually buy it in (item-buy-slot.json, as swapsInPath; else the place it
      // takes), after the core when the augment's holders clearly buy it later (augment-item-shift early z, holderTiming's
      // bar), and never before an item you own: how many holders own it by the end says nothing about when they buy it
      const slot = BUY_SLOT_OWN[champKey(game.champ)]?.[String(id)] ?? (followStyle ? BUY_SLOT_STYLE[followStyle]?.[String(id)] : undefined) ?? (BUY_SLOT as Record<string, number>)[String(id)];
      let at = j;
      if (slot) { const legs = [...build.keys()].filter((x) => !bootIds.has(ownedId(itemId(build[x].icon)))); at = legs[slot - 1] ?? build.length; }
      const late = (AUGMENT_SHIFT[String(a)] ?? AUGMENT_SHIFT[String(a + 1000)] ?? {})[String(id)];
      if (late && late[5] <= -RUSH_Z_EARLY) at = Math.max(at, coreLen);
      at = Math.max(at, ...build.map((x, i) => (owned.has(ownedId(itemId(x.icon))) ? i + 1 : 0)));
      build.splice(Math.min(at, build.length), 0, it);
      adopted.push({ item: it, by: a, does: `${Math.round(share * 100)}% of players with ${augName0(a)} build it on this champion (${Math.round(usual * 100)}% without)`, was });
      applied("holderItems");
    }
  }
  // An unbought build item that can't be owned with something you have leaves (later picks already give way, the
  // core didn't): Locke's core kept Zhonya's after Wooglet's quest turned his Zhonya's into Wooglet's Witchcap, which
  // shares its Stasis limit (2026-11-28). Boots are the boots rules' call.
  if (k) for (let j = build.length - 1; j >= 0; j--) {
    const id = ownedId(itemId(build[j].icon));
    if (owned.has(id) || bootIds.has(id)) continue;
    if ([...owned].some((o) => o !== id && !bootIds.has(o) && rules.clash(o, id))) { build.splice(j, 1); applied("itemLimits"); }
  }
  // Plain Boots and Slightly Magical Boots are tier 1: owning them still leaves the build's boots to buy (replay QA
  // 2026-11-24: "Build done" with plain Boots while the build's Sorcerer's Shoes were still owed).
  const hasBoots = [...owned].some((i) => bootIds.has(i) && !TIER1_BOOTS.has(i));
  const isOwned = (it: Named) => owned.has(itemId(it.icon)) || (hasBoots && bootIds.has(itemId(it.icon)));
  let next = build.filter((it) => !isOwned(it));
  const finished = [...owned].filter((i) => (k?.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i)).length;
  // A path item you've passed over twice (two finished items bought that come after it in the path, or aren't in it)
  // moves behind the rest (ownedReplan): Next moves on instead of waiting on an item you keep skipping.
  if (RULES.ownedReplan.on) {
    const buildIds = build.map((it) => itemId(it.icon));
    const fin = [...owned].filter((i) => (k?.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
    // You own n finished items, so the path's first n (boots aside) should be bought: any of those you don't own was
    // skipped for something else (later in the path or off it) and moves behind the rest. Boots are skipped once you've
    // bought past their place without starting them (plain Boots owned means you're building them).
    // a first-buy item bought before the path's first item doesn't pass it over (firstBuys: Hubris then The Collector)
    // ... nor does the Weapon of Destiny item with the augment held: destinyFirst made it the path's first legendary,
    // so buying it follows the path (Nico 2026-12-11, Akshan: Blade of the Ruined King as the Weapon pushed Yun Tal last
    // and Infinity Edge up with no crit yet)
    const destinyId = RULES.destinyFirst.on && taken.includes(WEAPON_OF_DESTINY) && champ?.destiny ? itemId(champ.destiny.icon) : null;
    const n = fin.filter((i) => !(RULES.firstBuys.on && FIRST_BUYS.has(i)) && i !== destinyId).length;
    const nonBoot = build.filter((it) => !bootIds.has(itemId(it.icon)));
    const bootsAt = build.findIndex((it) => bootIds.has(itemId(it.icon)));
    const beforeBoots = bootsAt < 0 ? 0 : build.slice(0, bootsAt).filter((it) => !bootIds.has(itemId(it.icon))).length;
    const started = [...owned].some((i) => TIER1_BOOTS.has(i));
    // Started boots count as passed once you've bought two legendaries past their place without upgrading them (keeping
    // basic boots isn't worse: archive +3.7 +- 2.5 pts vs upgraded, BOOTS test 2026-11-24).
    const passed = (it: Named) => bootIds.has(itemId(it.icon)) ? (started ? n > beforeBoots + 1 : n > beforeBoots) : nonBoot.indexOf(it) < n;
    const skipped = next.filter(passed);
    // passed boots always go behind passed legendaries, even when everything left was passed (replay QA: Janna's Ionian
    // Boots stayed Next 5:00-15:00 at 3,000+ gold)
    let order0 = [...skipped.filter((it) => !bootIds.has(itemId(it.icon))), ...skipped.filter((it) => bootIds.has(itemId(it.icon)))];
    // staleSkippedLast (rule text): a passed item now 2+ slots past its usual one goes behind the other passed items
    if (RULES.staleSkippedLast.on) {
      const usual = (it: Named) => { const i = String(ownedId(itemId(it.icon))); return BUY_SLOT_OWN[champKey(game.champ)]?.[i] ?? BUY_SLOT[i] ?? 9; };
      // the next buy's slot counts every finished Legendary you own (a first buy or the Weapon of Destiny item fills one)
      const stale = order0.filter((it) => !bootIds.has(itemId(it.icon)) && finished + 1 - usual(it) >= 2);
      // passed boots stay behind every passed legendary (the rule above): stale ones go last among the legendaries
      const moved = [...order0.filter((it) => !stale.includes(it) && !bootIds.has(itemId(it.icon))), ...stale, ...order0.filter((it) => bootIds.has(itemId(it.icon)))];
      if (moved.some((it, i) => it !== order0[i])) { order0 = moved; applied("staleSkippedLast"); }
    }
    if (skipped.length && skipped.length < next.length) { next = [...next.filter((it) => !skipped.includes(it)), ...order0]; applied("ownedReplan"); }
    else if (skipped.length && order0.some((it, i) => it !== next[i])) { next = order0; applied("ownedReplan"); }
    // skippedRescore (rule text): the path's first Legendary, skipped, that would land 4th or later is scored again against that slot's options
    if (RULES.skippedRescore.on && k && champ) {
      const ds = (it: Named) => itemScore(game.champ, ownedId(itemId(it.icon)))?.score ?? -Infinity;
      for (const it of skipped) {
        // the path's first Legendary only (what the archive measured), never one a held augment calls for
        if (bootIds.has(itemId(it.icon)) || nonBoot.indexOf(it) !== 0 || augPulled(itemId(it.icon))) continue;
        // its slot counts every finished Legendary you own (a first buy or the Weapon of Destiny item still fills a slot)
        const slot = finished + next.filter((x) => !bootIds.has(itemId(x.icon))).indexOf(it) + 1;
        if (slot < SKIPPED_RESCORE_SLOT) continue;
        const row = (champ.laterSlots ?? []).filter((r) => r.slot <= slot).sort((x, y) => y.slot - x.slot)[0]?.items ?? [];
        const inBuild = build.map((x) => ownedId(itemId(x.icon)));
        const self = ownedId(itemId(it.icon));
        // never a crit item the crit rules swap out past 100% crit (critBlocked), and never one of the other damage type
        // once your finished items commit to one (stickToType's commitment: Ashe with Blade of the Ruined King and Kraken
        // Slayer doesn't get Nashor's Tooth from a mixed row)
        const tg = (i: number) => k.items[String(i)] ?? [];
        const pureOf = (i: number) => (tg(i).includes("ap") && !tg(i).includes("ad") ? "ap" : tg(i).includes("ad") && !tg(i).includes("ap") ? "ad" : "");
        const ownTypes = RULES.stickToType.on && picks && !picked.style && !taken.some((a) => TO_AP.has(a) || TO_AD.has(a) || TRANSMUTE[a])
          ? [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i)).map(pureOf).filter(Boolean) : [];
        const commit = ownTypes.length >= 2 && ownTypes.every((x) => x === ownTypes[0]) ? ownTypes[0] : "";
        const fits = (o: Named) => {
          const id = ownedId(itemId(o.icon));
          return !owned.has(id) && !inBuild.includes(id) && !bootIds.has(id) && (k.recipes[id]?.[1] ?? 0) >= 2000
            && !critBlocked(id) && !(commit && pureOf(id) && pureOf(id) !== commit)
            && ![...owned, ...inBuild].some((x) => x !== id && x !== self && rules.clash(x, id));
        };
        const best = row.filter(fits).sort((x, y) => ds(y) - ds(x))[0];
        if (best && ds(best) > ds(it)) {
          build[build.indexOf(it)] = best;
          next[next.indexOf(it)] = best;
          applied("skippedRescore");
        }
      }
    }
  }
  const timing: { item: Named; because: string }[] = [];
  // Timing from augmentShift alone ("players who take it buy this earlier"): a soft pull that a pen item's own timing
  // (lateBuys, penSecond: the enemy's resists now) overrides (Nico 2026-12-04: "void staff and ldr were recommended early
  // or against teams with little resistances"; Aurora's Wooglet's pulled Void Staff 2nd vs 40 magic resist)
  const softTimed = new Set<Named>();
  const hardTimed = (it: Named) => timing.some((t) => t.item === it && !softTimed.has(it));
  const augName = (id: number) => picks?.augments[id]?.[0] ?? `#${id}`;
  const front = (idx: number, because: string) => {
    if (idx <= 0) { if (idx === 0) timing.push({ item: next[0], because }); return; }
    timing.push({ item: next[idx], because });
    next = [next[idx], ...next.filter((_, i) => i !== idx)];
  };
  // augmentRealGate (1): Next before any augment-aware timing
  const nextBase0: Named | undefined = next[0];
  // Augment-aware timing: Weapon of Destiny makes the first legendary its weapon, so the champion's best Weapon item
  // (AramHex real games) goes first. "Upgrade X" moving X up is off until tested (RULES.upgradeNext).
  if (RULES.destinyFirst.on && taken.includes(WEAPON_OF_DESTINY) && !finished && champ?.destiny) {
    const idx = next.findIndex((it) => itemId(it.icon) === itemId(champ.destiny!.icon));
    if (idx >= 0) { front(idx, `${augName(WEAPON_OF_DESTINY)}: your first legendary becomes the Weapon`); applied("destinyFirst"); }
  }
  // converterTiming: an item the simulator times later waits for its slot (placed after augmentShift below)
  const convSlot = new Map<Named, number>(), convWhy = new Map<Named, string>();
  for (const c of [...converted].reverse()) {
    const idx = next.findIndex((it) => itemId(it.icon) === itemId(c.item.icon));
    const at = c.at ?? convPays(c.by, itemId(c.item.icon));
    if (idx >= 0 && typeof at === "number" && at > finished + 1) {
      convSlot.set(next[idx], at);
      convWhy.set(next[idx], c.late
        ? `${augName(c.by)}: ${c.does.replace(/\.$/, "").toLowerCase()}; its players build it more, not earlier, so it comes after the core.`
        : `${augName(c.by)}: ${c.does.replace(/\.$/, "").toLowerCase()}; it pays from the ${ord(at)} item (simulator, estimated).`);
      continue;
    }
    if (idx >= 0 && !timing.some((t) => t.item === next[idx])) front(idx, `${augName(c.by)}: ${c.does.replace(/\.$/, "").toLowerCase()}${typeof at === "number" ? " (simulator, estimated)" : ""}`);
  }
  for (const r of [...rushed].reverse()) {
    const idx = next.findIndex((it) => itemId(it.icon) === itemId(r.item.icon));
    if (idx >= 0 && !timing.some((t) => t.item === next[idx]))
      front(idx, r.sim ? `${augName(r.by)}: worth buying next here (simulator, estimated)` : `${augName(r.by)}: players who take it rush this`);
  }
  const upgraded = new Map<number, string>();
  for (const a of taken) for (const id of UPGRADES[a] ?? []) if (RULES.upgradeLabel.on) upgraded.set(id, augName(a));
  if (RULES.upgradeNext.on)
    for (const a of taken) {
      const family = UPGRADES[a];
      if (!family) continue;
      const idx = next.findIndex((it) => family.includes(itemId(it.icon)));
      if (idx >= 0 && !timing.some((t) => t.item === next[idx])) { front(idx, `${augName(a)} upgrades it`); applied("upgradeNext"); }
    }
  // Every taken augment pulls items earlier or later by how much more often its holders buy them early (shrunk), on
  // top of the base order; items another rule put first stay first.
  if (RULES.augmentShift.on && taken.length) {
    const fixed = next.filter((it) => timing.some((t) => t.item === it));
    const rest0 = next.filter((it) => !fixed.includes(it));
    const pos = new Map(rest0.map((it, i) => [it, i - SHIFT_ORDER_GAIN * shiftOf(taken, itemId(it.icon)).early]));
    const sorted = [...rest0].sort((x, y) => pos.get(x)! - pos.get(y)! || rest0.indexOf(x) - rest0.indexOf(y));
    sorted.forEach((it, i) => {
      if (i < rest0.indexOf(it)) {
        const sh = shiftOf(taken, itemId(it.icon));
        if (sh.by !== null) { timing.push({ item: it, because: `${augName(sh.by)}: players who take it buy this earlier${sh.sure ? "" : " (estimated)"}` }); softTimed.add(it); }
      }
    });
    if (sorted.some((it, i) => it !== rest0[i])) applied("augmentShift");
    next = [...fixed, ...sorted];
  }
  // augmentRealGate (1): an item the holders' pull (augmentShift) or a rush (augmentRush) moved to Next gives way to the
  // item it moved ahead of when that one is worth more with the augments you hold (itemWorth, rule text)
  if (RULES.augmentRealGate.on && next.length > 1 && nextBase0 && next[0] !== nextBase0) {
    const moved = next[0];
    const byPull = softTimed.has(moved) || rushed.some((r) => itemId(r.item.icon) === itemId(moved.icon));
    const mine = worth(moved), theirs = worth(nextBase0);
    const idx = next.indexOf(nextBase0);
    if (byPull && idx > 0 && !picked.style && mine !== null && theirs !== null && theirs > mine) {
      next = [nextBase0, ...next.filter((_, i) => i !== idx)];
      const t = timing.findIndex((x) => x.item === moved);
      if (t >= 0) timing.splice(t, 1);
      applied("augmentRealGate");
    }
  }
  for (const [it, at] of convSlot) {
    const moved = placeAfter(next, it, at - 1 - finished, (x) => !bootIds.has(itemId(x.icon)));
    if (moved.some((x, i) => x !== next[i])) { next = moved; applied("converterTiming"); }
  }
  const stack = RULES.stackingFirst.on && !finished && !timing.length ? next.findIndex((it) => STACKING.has(itemId(it.icon))) : -1;
  if (stack > 0) { next = [next[stack], ...next.filter((_, i) => i !== stack)]; applied("stackingFirst"); }
  const [, aspd = 0, haste = 0] = game.stats ?? [];
  const has = (it: Named, kind: string) => (k?.items[String(itemId(it.icon))] ?? []).includes(kind);
  const nearCap = RULES.attackSpeedNudge.on && aspd >= 4.5;
  if (nearCap) { next = [...next.filter((it) => !has(it, "as")), ...next.filter((it) => has(it, "as"))]; applied("attackSpeedNudge"); }
  // Penetration (lateBuys): % pen items (Void Staff, Serylda's...: they multiply damage you already have; 90%+ of buyers take them 3rd or
  // later, archive and AramHex cores) wait until you've finished two legendaries, unless an augment rule timed them
  // (Nico 2026-11-27, Shaco's Void Staff 2nd). The site card uses the same order (first-buys.ts).
  // Pen or shred slot (penSecond): the slot the simulator clearly favours this game, earlier vs a tanky team or later vs a squishy one (estimated, Nico 2026-11-27/28).
  // only a pen item the path shows (core + later slots), not one past the six items Next's full order holds
  // (archive replay 2026-11-28: Heimerdinger's Void Staff was moved in Next but never reached the path)
  const pathIds0 = new Set([...build.slice(0, coreLen), ...(slotRows ? slotRows.map((r) => r.it) : build.slice(coreLen, 6))].map((it) => ownedId(itemId(it.icon))));
  const beforePen = [...next];
  if (RULES.lateBuys.on && finished < 2 && next.some((it) => LATE_BUYS.has(ownedId(itemId(it.icon))))) {
    const moved = lateBuyOrder(next, (it) => ownedId(itemId(it.icon)), (it) => bootIds.has(itemId(it.icon)), 2 - finished, hardTimed);
    if (moved.some((it, i) => it !== next[i])) { next = moved; applied("lateBuys"); }
  }
  // the slot each item holds now: finished legendaries, then its place among the open ones
  const isLeg = (it: Named) => !bootIds.has(itemId(it.icon));
  const slotNow = (id: number) => { const k = next.findIndex((it) => ownedId(itemId(it.icon)) === id); return finished + 1 + next.slice(0, Math.max(0, k)).filter(isLeg).length; };
  // an item that grows while held goes first (firstBuys, stackingFirst): then the earliest pen slot is the 2nd
  const lead = !finished && next.some((it) => FIRST_BUYS.has(ownedId(itemId(it.icon))) || STACKING.has(itemId(it.icon)));
  // augmentPen: the live flat pen (game.stats[3], [4]) less what your items give is your augments' (and stickers')
  const augPen = ((): [number, number] => {
    const st = game.stats ?? [];
    if (!RULES.augmentPen.on || st.length < 5 || !k?.flatPen) return [0, 0];
    let l = st[3] ?? 0, m = st[4] ?? 0;
    for (const i of game.items) { const p = k.flatPen[String(ownedId(i))]; if (p) { l -= p[0]; m -= p[1]; } }
    return [Math.max(0, l), Math.max(0, m)];
  })();
  // (counted only with a pen item still to buy: the rule shapes nothing else)
  if ((augPen[0] >= 1 || augPen[1] >= 1) && next.some((it) => PEN_STAT[ownedId(itemId(it.icon))] && pathIds0.has(ownedId(itemId(it.icon))))) applied("augmentPen");
  const penNow = RULES.penSecond.on && finished < 6 && !timing.some((t) => !softTimed.has(t.item)) ? penSecond(game, next.map((it) => ownedId(itemId(it.icon))).filter((i) => pathIds0.has(i)), finished, slotNow, finished + 1 + (lead ? 1 : 0), finished + next.filter((it) => isLeg(it) && pathIds0.has(ownedId(itemId(it.icon)))).length, augPen) : null;
  if (penNow) {
    const pen = next.find((it) => ownedId(itemId(it.icon)) === penNow.id)!;
    const moved = placeAfter(next, pen, penNow.slot - 1 - finished, isLeg);
    if (moved.some((it, i) => it !== next[i])) { next = moved; applied("penSecond"); penWhy = penNow.why; }
  }
  // a soft-timed item the pen rules moved later loses its "players buy this earlier" tip
  for (let i = timing.length - 1; i >= 0; i--)
    if (softTimed.has(timing[i].item) && next.indexOf(timing[i].item) > beforePen.indexOf(timing[i].item)) timing.splice(i, 1);
  const order = new Map(next.map((it, i) => [itemId(it.icon), i]));
  next = next.slice(0, 2);

  // Path: the core, then the 4th/5th/6th picks (or the rest of the build).
  let coreItems = build.slice(0, coreLen);
  let rest = (slotRows ? slotRows.map((r) => r.it) : build.slice(coreLen, 6)).filter((it, i, a) => !coreItems.some((c) => itemId(c.icon) === itemId(it.icon)) && a.findIndex((x) => itemId(x.icon) === itemId(it.icon)) === i);
  // Core items an augment pushed out of the core (augmentRush, converterItems) stay in the path right after the core
  // rather than vanishing; the path keeps six items, dropping unbought ones from the end, never one you own.
  const inPath0 = new Set([...coreItems, ...rest].map((it) => itemId(it.icon)));
  // ...and so do items an augment added right after the core, Weapon of Destiny's item among
  // them (destinyFirst: with no core place open it went after the core, and a path that reads its later
  // slots from slotRows lost it, so Zeri's Endless Hunger, Morgana's and Nidalee's Stormsurge were never Next), and an item
  // that beat a core item (augmentCloseCall, converterBeats) once holderItems' item pushed it out: Aatrox's path had five
  const pushed = [...(champ?.items ?? []), ...[...rushed, ...converted, ...adopted].map((r) => r.item), ...(destined ? [destined] : []), ...beatsWhy.keys()]
    .filter((it, i, a) => !inPath0.has(itemId(it.icon)) && !isOwned(it) && build.some((b) => itemId(b.icon) === itemId(it.icon)) && a.findIndex((x) => itemId(x.icon) === itemId(it.icon)) === i);
  const path = [...coreItems, ...pushed, ...rest];
  while (path.length > 6) {
    const j = [...path.keys()].reverse().find((x) => x >= coreItems.length && !isOwned(path[x]));
    if (j === undefined) break;
    path.splice(j, 1);
  }
  rest = path.slice(coreItems.length);
  // The path's unbought places follow Next's order (pathOrder): owned items keep their places, the rest are re-sorted
  // among the open places, so an augment's pull or rush shows in the path, not only in Next.
  if (RULES.pathOrder.on) {
    // boots keep their place: their Next timing moves with what you buy, which would make the path flicker
    const fixed = (it: Named) => isOwned(it) || bootIds.has(itemId(it.icon));
    const open0 = path.map((it, i) => (fixed(it) ? -1 : i)).filter((i) => i >= 0);
    const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
    const sorted = open0.map((i) => path[i]).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y));
    if (sorted.some((it, n) => it !== path[open0[n]])) {
      open0.forEach((i, n) => { path[i] = sorted[n]; });
      applied("pathOrder");
    }
    coreItems = path.slice(0, coreItems.length);
    rest = path.slice(coreItems.length);
    // Next is the path's first unbought items, so it never names an item the path doesn't show
    const fromPath = path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y));
    // (empty when you own the whole path: an item the path can't fit isn't Next; full-build advice takes over)
    next = fromPath.slice(0, 2);
  }
  // Every finished item you own stays in the path (ownedOffPath): one the path doesn't list takes the place of an
  // unbought item it can't be owned with, else the last unbought one, so the path never asks for more than six items
  // (2026-11-27 replay of 1,670 archived players: 12% of moments listed unbought items past a full inventory, e.g.
  // Draven with Edge of Night bought off the path was told Hubris and Infinity Edge with one slot left).
  // the path item each owned off-path item took the place of, so a sell tip can give it back
  const displaced = new Map<number, Named>();
  if (RULES.ownedOffPath.on && k) {
    const inPathNow = new Set(path.map((it) => ownedId(itemId(it.icon))));
    const prefix = (path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const missing = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i) && !inPathNow.has(i));
    for (const i of missing) {
      const it: Named = { name: k.recipes[i][0], icon: `${prefix}${220000 + i}.png` };
      // boots give way last: with six finished items there's no slot for them (never buying boots: archive +0.6 +- 1.7 pts)
      const open1 = [...path.keys()].filter((j) => !isOwned(path[j]) && !bootIds.has(itemId(path[j].icon)));
      const bootsOpen = [...path.keys()].filter((j) => !isOwned(path[j]) && bootIds.has(itemId(path[j].icon)));
      const j = open1.find((x) => rules.clash(itemId(path[x].icon), i)) ?? (path.length < 6 ? undefined : open1.at(-1) ?? bootsOpen.at(-1));
      if (j === undefined && path.length >= 6) break;
      if (j === undefined) path.push(it);
      else { displaced.set(i, path[j]); path[j] = it; }
      applied("ownedOffPath");
    }
    // Finished boots you own are the path's boots (replay audit 2026-11-28: in 19,471 of 31,581 real moments with
    // finished boots the path showed another pair, e.g. Kalista owning Berserker's shown Gluttonous Greaves)
    const myBoots = [...owned].find((i) => bootIds.has(i) && !TIER1_BOOTS.has(i));
    if (myBoots !== undefined && !path.some((it) => ownedId(itemId(it.icon)) === myBoots)) {
      const it: Named = { name: k.recipes[myBoots]?.[0] ?? "Boots", icon: `${prefix}${220000 + myBoots}.png` };
      const j = path.findIndex((x) => bootIds.has(itemId(x.icon)));
      if (j >= 0) path[j] = it;
      else if (path.length < 6) path.push(it);
      if (j >= 0 || path.includes(it)) { applied("ownedOffPath"); if (!missing.length) { coreItems = path.slice(0, coreItems.length); rest = path.slice(coreItems.length); } }
    }
    if (missing.length) {
      coreItems = path.slice(0, coreItems.length);
      rest = path.slice(coreItems.length);
      const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
      next = path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y)).slice(0, 2);
    }
  }
  // Same-role pairs (rolePairs, rule text): the later unbought item of a pair gives way to its slot's next option
  if (RULES.rolePairs.on && k) {
    const subs = RULES.substitutes.on ? (k.substitutes ?? []) : [];
    const pairs = (a: Named, b: Named) => rolePair(game.champ, ownedId(itemId(a.icon)), ownedId(itemId(b.icon)), subs);
    const legendOk = (x: Named) => !!x?.icon && (k.recipes[itemId(x.icon)]?.[1] ?? 0) >= 2000 && !bootIds.has(itemId(x.icon));
    let changed = false;
    for (let j = 0; j < path.length; j++) {
      const it = path[j];
      if (isOwned(it) || !legendOk(it)) continue;
      // an item a held augment quests for or upgrades stays (the augment is why it's there)
      const id0 = ownedId(itemId(it.icon));
      if (taken.some((a) => !!QUEST_ITEMS[a]?.includes(id0) || QUEST_REWARDS[a] === id0 || !!UPGRADES[a]?.includes(id0))) continue;
      if (!path.some((x, n) => n !== j && (n < j || isOwned(x)) && pairs(x, it))) continue;
      const row = (slotRows ?? []).find((r) => itemId(r.it.icon) === itemId(it.icon));
      const cands = [...(row?.alts ?? []), ...(slotRows ?? []).flatMap((r) => [r.it, ...r.alts]), ...(champ?.rest ?? []), ...(champ?.full ?? []), ...(champ?.later ?? [])];
      const fill = cands.find((x) => legendOk(x) && !isOwned(x) && !path.some((p) => ownedId(itemId(p.icon)) === ownedId(itemId(x.icon)))
        && !path.some((p, n) => n !== j && (rules.clash(itemId(p.icon), itemId(x.icon)) || pairs(p, x))));
      if (!fill || scoreBeats(game.champ, ownedId(itemId(it.icon)), ownedId(itemId(fill.icon)))) continue;
      path[j] = fill;
      changed = true;
      applied("rolePairs");
    }
    if (changed) {
      coreItems = path.slice(0, coreItems.length);
      rest = path.slice(coreItems.length);
      const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
      next = path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y)).slice(0, 2);
    }
  }
  // Attack speed for allies (allyAttackers, rule text): the item's score on this team decides its place
  if (RULES.allyAttackers.on && k && game.allies?.length) {
    const shift = allyAttackShift(attackerCount(game.allies, k));
    const idOf = (it: Named) => ownedId(itemId(it.icon));
    // how clearly `a` leads `b` on this team: over 0 = past the margin and twice the combined error (scoreBeats)
    const beats = (a: number, b: number) => scoreBeats(game.champ, a, b, DATA_VETO_MARGIN - (ALLY_ATTACK_SPEED.has(a) ? shift : 0) + (ALLY_ATTACK_SPEED.has(b) ? shift : 0));
    // an item a held augment timed keeps its slot (Weapon of Destiny binds the first legendary; a converter waits for its slot)
    const timed = (it: Named) => timing.some((t) => t.item === it);
    const open = (it: Named) => !isOwned(it) && !bootIds.has(itemId(it.icon)) && !timed(it) && !convSlot.has(it);
    const subs = RULES.substitutes.on ? (k.substitutes ?? []) : [];
    const pairs = (a: Named, b: Named) => rolePair(game.champ, idOf(a), idOf(b), subs);
    let changed = false;
    // more attackers than usual, fewer, or (neither) the usual team, where the item's own score decides
    const more = shift > DATA_VETO_MARGIN, fewer = shift < -DATA_VETO_MARGIN;
    for (const aura of path.filter((it) => open(it) && ALLY_ATTACK_SPEED.has(idOf(it)))) {
      const slots = [...path.keys()].filter((j) => open(path[j]));
      const from = slots.indexOf(path.indexOf(aura));
      let to = from;
      // behind every planned item that clearly leads it on this team (Karma's Dawncore, about even with Ardent, stands
      // between it and Staff); with more attackers, ahead of the later picks it leads
      if (!more) slots.forEach((j, n) => { if (n > from && beats(idOf(path[j]), idOf(aura))) to = n; });
      else while (to > 0 && slots[to - 1] >= coreItems.length && beats(idOf(aura), idOf(path[slots[to - 1]]))) to--;
      if (to !== from) {
        const items = slots.map((j) => path[j]), orders = items.map((it) => order.get(itemId(it.icon)));
        items.splice(to, 0, ...items.splice(from, 1));
        slots.forEach((j, n) => {
          path[j] = items[n];
          if (orders[n] !== undefined) order.set(itemId(items[n].icon), orders[n]!); else order.delete(itemId(items[n].icon));
        });
        changed = true;
      }
      // still last with fewer attackers: the champion's first later pick that leads it takes its place
      if (fewer && to === slots.length - 1) {
        const j = slots[to], held = new Set(path.map(idOf));
        const rareIds = new Set((champ?.rareItems ?? []).map(ownedId));
        const it0 = [...(champ?.full ?? []), ...(champ?.laterSlots ?? []).flatMap((r) => r.items)]
          .find((it) => it.icon && !held.has(idOf(it)) && !owned.has(idOf(it)) && !bootIds.has(itemId(it.icon)) && !rareIds.has(idOf(it)) && beats(idOf(it), idOf(aura))
            && !path.some((p, n) => n !== j && (rules.clash(itemId(p.icon), itemId(it.icon)) || pairs(p, it))));
        if (it0) {
          const at0 = order.get(itemId(aura.icon));
          path[j] = it0;
          if (at0 !== undefined) order.set(itemId(it0.icon), at0);
          changed = true;
        }
      }
    }
    if (changed) {
      coreItems = path.slice(0, coreItems.length);
      rest = path.slice(coreItems.length);
      const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
      const others = path.filter((it) => !isOwned(it) && !(next.includes(it) && timed(it))).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y));
      next = next.flatMap((it) => (timed(it) ? [it] : others.splice(0, 1))).concat(others).slice(0, 2);
      applied("allyAttackers");
    }
  }
  // First buys (firstBuys): an item players buy as their first legendary 80%+ of the time is Next while you have no
  // legendary yet (archive buy order, data/estimates/item_slots.json: Heartsteel 93%, Yun Tal 84%, Rod of Ages 83%,
  // Hubris 82%, Luden's 81%), not after the core when a card's later slot holds it (Nico 2026-11-27, Briar's Hubris).
  // The path shows it first too, as the site card does (first-buys.ts); the core keeps its items. A converter item the
  // simulator times later (converterTiming) keeps its slot: No Mana, No Problem's Rod of Ages pays from Kai'Sa's 5th item.
  if (RULES.firstBuys.on && !finished && !timing.length && next[0] && !FIRST_BUYS.has(ownedId(itemId(next[0].icon)))) {
    const fb = path.find((it) => !isOwned(it) && FIRST_BUYS.has(ownedId(itemId(it.icon))) && !convSlot.has(it));
    if (fb) {
      next = [fb, ...next.filter((it) => it !== fb)].slice(0, 2);
      const core0 = new Set(coreItems);
      path.splice(0, path.length, fb, ...path.filter((it) => it !== fb));
      // a pen item penSecond placed keeps its slot (2nd: right after the first buy)
      const pen = penWhy ? path.find((it) => ownedId(itemId(it.icon)) === penNow?.id) : undefined;
      if (pen && penNow) {
        path.splice(0, path.length, ...placeAfter(path, pen, Math.max(1, penNow.slot - 1), (it) => !bootIds.has(itemId(it.icon))));
        if (penNow.slot <= 2) next = [fb, pen];
      }
      coreItems = path.slice(0, Math.max(coreItems.length, ...path.map((it, i) => (core0.has(it) ? i + 1 : 0))));
      rest = path.slice(coreItems.length);
      applied("firstBuys");
    }
  }
  // a second Tear item isn't Next while the one you hold is still stacking (the game won't sell it until that one turns)
  if (stacking !== undefined && next.some((it) => TEAR_ITEMS.has(ownedId(itemId(it.icon))))) {
    const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
    const open2 = path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y));
    next = open2.filter((it) => !TEAR_ITEMS.has(ownedId(itemId(it.icon)))).slice(0, 2);
    applied("itemLimits");
  }
  // What you bought comes first, in inventory order (boughtFirst), then what's left in Next's order: an item the path
  // had later but you bought early shows where you bought it (Nico 2026-11-27, Briar's Hubris).
  if (RULES.boughtFirst.on && path.some((it, i) => isOwned(it) && path.slice(0, i).some((x) => !isOwned(x)))) {
    const slot = (it: Named) => { const j = game.items.findIndex((x) => ownedId(x) === ownedId(itemId(it.icon)) || (bootIds.has(ownedId(x)) && bootIds.has(itemId(it.icon)))); return j < 0 ? 99 : j; };
    const have = path.filter(isOwned).sort((x, y) => slot(x) - slot(y));
    const core0 = new Set(coreItems);
    path.splice(0, path.length, ...have, ...path.filter((it) => !isOwned(it)));
    // the core keeps its items (they may sit further back now)
    coreItems = path.slice(0, Math.max(coreItems.length, ...path.map((it, i) => (core0.has(it) ? i + 1 : 0))));
    rest = path.slice(coreItems.length);
    applied("boughtFirst");
  }
  const first = coreItems.filter((it) => !bootIds.has(itemId(it.icon))).length + 1;
  const slotName = (i: number) => ord(slotRows?.[i]?.slot ?? first + i);

  // Situational: lit items in the path explain themselves; the rest become swaps (augment-driven or proven) or
  // pointers.
  const inPath = new Set(path.map((it) => itemId(it.icon)));
  // the champion's own builds, niche ones too (enchanter Annie): their items count as its own for augmentItemsOwn
  const ownStyles = picks?.builds ? picks.builds[keyIn(picks.builds, game.champ) ?? ""] ?? [] : [];
  const styleItems = new Set(ownStyles.flatMap(([, , b, c, l]) => [...b, ...c, ...l]).map(ownedId));
  const all = (k ? situational(champ, k, fit, game.enemies ?? [], taken, owned, augName, styleItems, game.allies, game.headliner) : []).filter((x) => !ultGated(x));
  // augmentCloseCall: new boots give way to the enemy team: when what they build lights the boots it replaced (Mercury's Treads against
  // magic damage), those simply stay planned. As a swap they would take one of the two places from another answer.
  if (bootsWas && path.includes(bootsWas.it) && all.some((x) => x.why && (x.proven || x.kit) && !x.aug && itemId(x.icon) === itemId(bootsWas!.was.icon))) {
    inPath.delete(itemId(bootsWas.it.icon));
    inPath.add(itemId(bootsWas.was.icon));
    beatsWhy.delete(bootsWas.it);
    // they keep the turn in the buy order that the replacement had
    const turn = order.get(itemId(bootsWas.it.icon));
    if (turn !== undefined) order.set(itemId(bootsWas.was.icon), turn);
    Object.assign(bootsWas.it, { name: bootsWas.was.name, icon: bootsWas.was.icon });
  }
  // Headliners that feed one situation (headlinerItems): candle shields (La Ilusion) and stronger health relics (Cafe
  // Cuties) light the champion's own anti-shield / anti-heal pick as a pointer, never a swap.
  const hlWhy: Record<string, [string, string]> = { lailusion: ["Vs shields", "La Ilusion: candles shield the enemy team."], cafecuties: ["Vs healing", "Cafe Cuties: health relics heal more."] };
  const hl = RULES.headlinerItems.on ? hlWhy[headlinerKey(game.headliner)] : undefined;
  const hlSwap = new Set<number | null>();
  if (hl) for (const it of all) if (it.when === hl[0] && !it.why) {
    it.why = hl[1];
    applied("headlinerItems");
    // shieldReaver: La Ilusion's candles make the anti-shield item a real swap
    if (hl[0] === "Vs shields" && RULES.shieldReaver.on) {
      it.kit = true;
      // headlinerSwap: first among the swaps, past dataVeto and clearLeadBar (rule text)
      if (RULES.headlinerSwap.on) hlSwap.add(itemId(it.icon));
    }
  }
  // Knight's Vow (vowPartner): a frontliner or enchanter heals off an ally who shreds the enemy's frontline
  if (RULES.vowPartner.on && k?.recipes[KNIGHTS_VOW] && !inPath.has(KNIGHTS_VOW) && !owned.has(KNIGHTS_VOW)) {
    const arch = (c: string) => fit?.champions?.[keyIn(fit.champions, c) ?? ""]?.[1] ?? [];
    const front = frontCount(game.enemies ?? [], k, arch);
    // the owner by their own build: a defensive path, or a heal-and-shield one (2+ SHIELD_ITEMS); class only before
    // the path has a legendary (Nico 2026-12-11)
    const pathIds = path.map((it) => itemId(it.icon)).filter((i): i is number => i !== null);
    const mine = defensiveBuild(pathIds, k);
    const owner = mine === null ? arch(game.champ).some((a) => VOW_OWNERS.has(a)) : mine || pathIds.filter((i) => SHIELD_ITEMS.has(base(i))).length >= 2;
    const allies = owner && front >= 2 ? game.allies ?? [] : [];
    // the ally who deals the most of a team's damage on average (real games), if more than an even fifth: the heal is
    // 12% of their damage. Replaced a hand list of max-health kits and a marksman fallback (Nico 2026-11-30).
    const dealt = (c: string) => k.dealt?.[keyIn(k.dealt, c) ?? ""] ?? 0;
    const ally = allies.filter((a) => dealt(a.champ) > 0.2).reduce<(typeof allies)[number] | undefined>((best, a) => (!best || dealt(a.champ) > dealt(best.champ) ? a : best), undefined);
    const prefix = (path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
    const why = `Pledge to ${ally?.champ}: you heal 12% of their damage, and they hit ${front} frontliners hard.`;
    // the champion's own Knight's Vow entry, if it has one, takes the pledge reason unless another rule already lit it
    const own = all.find((x) => itemId(x.icon) === KNIGHTS_VOW);
    if (ally && own && !own.why) Object.assign(own, { why, kit: true });
    else if (ally && !own) all.unshift({ name: k.recipes[KNIGHTS_VOW][0], icon: `${prefix}${220000 + KNIGHTS_VOW}.png`, when: "Pledge", kit: true, why });
  }
  const reason = (it: Named) => all.find((x) => itemId(x.icon) === itemId(it.icon) && x.why);
  const isPen = (it: Named) => !!penWhy && ownedId(itemId(it.icon)) === penNow?.id;
  const lit = path.map((it) => ({ item: it, why: isPen(it) ? penWhy : reason(it)?.why ?? "" })).filter((x) => x.why);
  const open = rest.filter((it) => !isOwned(it) && it !== next[0]);
  const target = (id: number, taken0: Set<Named>, aug = false): Named | null => {
    const unbought = path.filter((p) => !isOwned(p) && !taken0.has(p));
    const clash = unbought.find((p) => rules.clash(itemId(p.icon), id)) ?? path.find((p) => rules.clash(itemId(p.icon), id));
    if (clash) return clash;
    // enemyAnswers: a rare answer takes the place of the card item it was measured against
    const ans = aug ? undefined : enemyAnswers(game.champ).find(([i]) => i === id);
    const card = ans ? unbought.find((p) => itemId(p.icon) === ans[2]) : undefined;
    if (card) { applied("enemyAnswers"); return card; }
    // boots for the plain Boots you hold (tier 1, a part of every boots, so no clash): they're what the swap upgrades,
    // not the last open legendary (archive check 2026-12-01: Mercury's Treads took Rylai's place next to held Boots
    // in 52 moments, so the path held two boots)
    if (bootIds.has(id)) { const t1 = path.find((p) => TIER1_BOOTS.has(itemId(p.icon)) && !taken0.has(p)); if (t1) return t1; }
    const sub = unbought.find((p) => rules.substitute(itemId(p.icon), id));
    if (sub) { applied("substitutes"); return sub; }
    // the open item your augments pull out of the build the most (holders finish it less often), if any
    const out = RULES.augmentShift.on
      ? open.filter((p) => !taken0.has(p)).map((p) => [p, shiftOf(taken, itemId(p.icon)).build] as const).filter(([, b]) => b <= -0.05).sort((x, y) => x[1] - y[1])[0]
      : undefined;
    if (out) return out[0];
    if (!RULES.swapLastSlot.on) return null;
    // swapCoreFallback: once the whole path is core (ownedReplan after an off-path buy), no slot is "open" and a lit
    // swap had no place, so the app (which shows only swaps with a slot) dropped it: Nico's Lux game 2026-12-06 bought
    // Blackfire first, and the Liandry's counter vs 4 tanky enemies never showed. Then the last unbought path item
    // after Next gives way, as the last open slot would.
    const slots = open.length || !RULES.swapCoreFallback.on ? open : path.filter((p) => !isOwned(p) && p !== next[0]);
    if (!open.length && slots.length) applied("swapCoreFallback");
    const free = [...slots].reverse().filter((p) => !taken0.has(p));
    return free[0] ?? null;
  };
  const swaps: Swap[] = [];
  const pointers: Plan["pointers"] = [];
  // a quest's items (questItems) are never what a swap replaces (Ambessa's Ultra Hydra Ravenous gave way to Titanic)
  const claimed = new Set<Named>(path.filter((it) => questLive.has(ownedId(itemId(it.icon)))));
  // ...nor an item the holders of an augment you took adopt (holderItems' data): Armored Impact's Randuin's Omen swap
  // took Sejuani's Thornmail, which 71% of her holders build
  if (hItems) for (const it of path) if (!isOwned(it) && taken.some((a) => (hItems[String(a)] ?? []).some(([i]) => i === ownedId(itemId(it.icon))))) claimed.add(it);
  // a resist-multiplying augment you took puts lit swaps of that resist first (resistAugmentSwaps)
  const resists = RULES.resistAugmentSwaps.on ? taken.flatMap((a) => RESIST_AUGMENTS[a] ?? []) : [];
  const boosted = (x: LitItem) => resists.some((r) => (k?.items[String(itemId(x.icon))] ?? []).includes(r));
  const candidates = all.filter((x) => x.why && !inPath.has(itemId(x.icon)));
  if (resists.length && candidates.some(boosted)) applied("resistAugmentSwaps");
  let bootsHeld = 0;
  // augmentSwapType (rule text): the build's damage type from its finished items, owned and planned. Checked before a
  // swap takes a slot or claims its target, so a rejected one frees both for the counters after it (Codex review: two
  // AD augment items on an AP path left Spirit Visage vs a magic-heavy team as an option only).
  const swapPure = (i: number) => { const t = k?.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
  const legIds = [...new Set([...path.map((p) => ownedId(itemId(p.icon))), ...owned])].filter((i) => (k?.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
  const nAp = legIds.filter((i) => swapPure(i) === "ap").length, nAd = legIds.filter((i) => swapPure(i) === "ad").length;
  // a clear type only: two or more of one type and more than twice the other (a tank build with one Blackfire Torch or
  // Overlord's Bloodmail has none)
  const pathType = nAp >= 2 && nAp > 2 * nAd ? "ap" : nAd >= 2 && nAd > 2 * nAp ? "ad" : "";
  const converts = taken.some((a) => SWAP_TYPE_CONVERTERS.has(a));
  const typeOff = (id: number) => RULES.augmentSwapType.on && !!k && !converts && !!pathType && !!swapPure(ownedId(id)) && swapPure(ownedId(id)) !== pathType;
  let offType = 0;
  // augmentSwapType: off-type options hold no slot, so they reserve no limit group either
  const offIds = new Set<number>();
  const hlForced = (x: LitItem) => hlSwap.has(itemId(x.icon));
  if (candidates.some(hlForced)) applied("headlinerSwap");
  for (const it of [...candidates.filter((x) => x.why && boosted(x)), ...candidates.filter((x) => !boosted(x) && hlForced(x)), ...candidates.filter((x) => !boosted(x) && !hlForced(x))]) {
    const id = itemId(it.icon);
    // never alongside an item you own that it can't be owned with
    const ownedClash = [...owned].find((o) => rules.clash(o, id));
    // (Nico 2026-11-24, Gwen: Lich Bane offered next to an owned Dusk and Dawn read as "buy both"): not shown; selling
    // an owned item is the sell tips' call
    if (ownedClash !== undefined && !path.some((p) => itemId(p.icon) === ownedClash && !isOwned(p))) {
      continue;
    }
    // never two swaps of one limit group (Amumu with ADAPt: Dusk and Dawn and Lich Bane, both Spellblade)
    if (swaps.some((x) => !offIds.has(itemId(x.item.icon)) && rules.clash(itemId(x.item.icon), id))) continue;
    // Mercury's Treads never takes the place of boots an augment called for (Don't Blink -> Boots of Swiftness)
    if (id === MERCURY && path.some((p) => bootIds.has(itemId(p.icon)) && augPulled(itemId(p.icon)))) continue;
    // a quest's items come as a set (questItems) or not at all: one or two Hydras for an Ultra Hydra the path can't
    // finish pay nothing (synthetic games 2026-11-28: AP Shyvana got Ravenous and Profane as swaps)
    if (it.aug && RULES.questItems.on && taken.some((a) => QUEST_ITEMS[a]?.includes(ownedId(id))) && !questLive.has(ownedId(id))) continue;
    // an augment's swap must fit the kit too (kitFit: Manamune with ADAPt on Katarina, who has no mana)
    if (it.aug && !it.proven && !it.kit && !kitFit(id)) { applied("kitFit"); continue; }
    // clashSwapPull: an augment's swap doesn't push out a planned item of its own limit group that your augments pull
    // up too, unless they pull the swap clearly more (Ethereal Weapon: Lich Bane for Gwen's Dusk and Dawn)
    if (it.aug && !it.proven && !it.kit && RULES.clashSwapPull.on && RULES.augmentShift.on) {
      const c = path.find((p) => !isOwned(p) && rules.clash(itemId(p.icon), id) && ownIds.has(ownedId(itemId(p.icon))));
      const pc = c ? shiftOf(taken, itemId(c.icon)).build : 0;
      if (c && pc >= 0.05 && shiftOf(taken, id).build - pc < SHIFT_SWAP_MIN) { applied("clashSwapPull"); continue; }
    }
    // pairCritFit: a crit item an augment's pattern or pull names needs the champion's own crit buys (rule text)
    if (it.aug && !it.proven && !it.kit && RULES.pairCritFit.on && (k?.items[String(id)] ?? []).includes("crit") && !taken.includes(ADAPT)) {
      const cs = champ0?.critShare ?? champ0?.styleShare?.crit;
      if (cs != null && cs < TYPE_MIN) { applied("pairCritFit"); continue; }
    }
    // ...and never brings back the planned item an augment's opening replaced (opensLaterSlot): the opening already says
    // the opened item beats it with that augment (archive replay 2026-12-07: Seraphine's opened Malignance in her 5th
    // slot was swapped straight back to the Rabadon's Deathcap it had replaced)
    if (it.aug && !it.proven && !it.kit && RULES.opensLaterSlot.on && converted.some((c) => c.was && itemId(c.was.icon) === id)) continue;
    // ...and past 100% live crit never brings back a crit item the crit passes would swap out (critBlocked; a crit augment's
    // Lord Dominik's came back on Smolder, taking the swap place his Kaenic Rookern vs a magic-heavy team needed)
    if (it.aug && !it.proven && !it.kit && critBlocked(id)) continue;
    // defensive boots that cost this champion damage even against their best case stay an option (bootsTradeoff)
    const bootsLoss = RULES.bootsTradeoff.on && !it.aug && (id === MERCURY || id === STEELCAPS) && (bootsCost(game.champ, id) ?? 0) <= -1;
    // the boots keep their swap slot: a freed slot would let a second defensive item replace a damage legendary,
    // which costs more damage than the boots did (archive 12-04: Kaenic for Shadowflame on Brand)
    if (bootsLoss) { applied("bootsTradeoff"); bootsHeld = 1; }
    // an augment's item of the other damage type stays an option with no slot, taking neither a swap slot nor a target
    if (!bootsLoss && it.aug && typeOff(id) && swaps.length - offType + bootsHeld < 2) {
      swaps.push({ item: it, replaces: null, at: -1, why: it.why, kind: "augment", label: situationLabel(it.when) });
      offType++;
      offIds.add(id);
      applied("augmentSwapType");
      continue;
    }
    if (!bootsLoss && (it.aug || it.proven || it.kit) && swaps.length - offType + bootsHeld < 2) {
      const r = target(id, claimed, !!it.aug && !it.proven && !it.kit);
      // dataVeto: a counter or kit swap gives way where the champion's own real games clearly favour what it replaces
      // (headlinerSwap: real games carry no headliner, so their scores don't speak for this game's)
      if (!it.aug && r && !hlForced(it) && dataVeto(game.champ, id, itemId(r.icon))) { applied("dataVeto"); continue; }
      // clearLeadBar: a kit answer that passed no mechanism test replaces a planned item only with a clear real lead
      // over it; else it stays an option under the path
      if (RULES.clearLeadBar.on && !it.aug && !it.proven && r && !hlForced(it) && !clearLead(game.champ, id, itemId(r.icon))) {
        applied("clearLeadBar");
        if (pointers.length < 1 && !swaps.some((x) => x.label === situationLabel(it.when))) pointers.push({ item: it, why: it.why, replaces: r, label: situationLabel(it.when) });
        continue;
      }
      if (r) claimed.add(r);
      swaps.push({ item: it, replaces: r, at: r ? rest.indexOf(r) : -1, why: it.why, kind: it.aug ? "augment" : it.proven ? "proven" : "kit", label: situationLabel(it.when) });
      if (it.proven) applied("provenCounters");
      if (it.kit && !it.proven) applied(id === KNIGHTS_VOW ? "vowPartner" : (it as LitItem).answer ? "enemyAnswers" : it.when === "Vs shields" ? "shieldReaver" : it.when === "Vs healing" && !CC_ITEMS.has(id) ? "kitHealers" : "ccCounters");
    } else if (pointers.length < 1 && !swaps.some((x) => x.label === situationLabel(it.when))) {
      // an option: a lit item without a tested swap. Not when a swap already answers the same situation (Nico
      // 2026-11-27: items under the path must say why they're there, or go).
      pointers.push({ item: it, why: it.why, replaces: target(id, claimed), label: situationLabel(it.when) });
    }
  }

  // apShieldNote: Serpent's Fang as an option on an AP build against very heavy shields nobody else cuts (rule text).
  // Next to any other option, since it answers its own case; the planned item stays Next.
  if (RULES.apShieldNote.on && k?.recipes[SERPENTS_FANG] && !owned.has(SERPENTS_FANG) && !(game.allies ?? []).some((a) => (a.items ?? []).some((i) => ANTI_SHIELD.has(base(i))))
    && ![...path, ...swaps.map((x) => x.item), ...pointers.map((x) => x.item)].some((it) => ANTI_SHIELD.has(ownedId(itemId(it.icon))))) {
    const typed = path.map((it) => k.items[String(ownedId(itemId(it.icon)))] ?? []);
    const nAp = typed.filter((t) => t.includes("ap") && !t.includes("ad")).length, nAd = typed.filter((t) => t.includes("ad") && !t.includes("ap")).length;
    const arch = (c: string) => fit?.champions?.[keyIn(fit.champions, c) ?? ""]?.[1] ?? [];
    const shielders = (game.enemies ?? []).filter((e) => e.champ && (shieldCount([e], arch, (x) => (x.items ?? []).some((i) => SHIELD_ITEMS.has(base(i)))) > 0 || (e.augments ?? []).some((a) => !!shieldAugment(e.champ, a)))).length;
    const candles = headlinerKey(game.headliner) === "lailusion";
    if (nAp >= 2 && nAp > nAd && (candles || shielders >= AP_SHIELD_NOTE_MIN) && ![...owned].some((o) => rules.clash(o, SERPENTS_FANG))) {
      const r = target(SERPENTS_FANG, claimed);
      if (r && !isOwned(r)) {
        const prefix = (path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
        const why = `${candles ? "La Ilusion: candles shield the enemy team" : `${shielders} enemies shield themselves or allies`}, and no teammate has Serpent's Fang (projected).`;
        pointers.push({ item: { name: k.recipes[SERPENTS_FANG][0], icon: `${prefix}${220000 + SERPENTS_FANG}.png` }, why, replaces: r, label: situationLabel("Vs shields"), offType: true });
        applied("apShieldNote");
      }
    }
  }

  // holderOptions (rule text): an augment's rarely built item its holders win clearly more with, as an option
  if (RULES.holderOptions.on && k && taken.length) {
    const hOpt = HOLDER_OPTIONS[keyIn(HOLDER_OPTIONS, game.champ) ?? ""];
    if (hOpt) {
      const pure = (i: number) => { const t = k.items[String(i)] ?? []; return t.includes("ap") && !t.includes("ad") ? "ap" : t.includes("ad") && !t.includes("ap") ? "ad" : ""; };
      const legs = [...new Set([...path.map((p) => ownedId(itemId(p.icon))), ...owned])].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i));
      const nAp = legs.filter((i) => pure(i) === "ap").length, nAd = legs.filter((i) => pure(i) === "ad").length;
      const type = nAp >= 2 && nAp > 2 * nAd ? "ap" : nAd >= 2 && nAd > 2 * nAp ? "ad" : "";
      const shown = new Set([...path, ...swaps.map((x) => x.item), ...pointers.map((x) => x.item)].map((it) => ownedId(itemId(it.icon))));
      const prefix = (path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
      let added = 0;
      for (const a of taken) {
        if (added >= HOLDER_OPTIONS_MAX) break;
        const row = (hOpt[String(a)] ?? []).find(([i]) => !!k.recipes[i] && !owned.has(i) && !shown.has(i) && !bootIds.has(i)
          && (!type || !pure(i) || pure(i) === type) && ![...owned].some((o) => rules.clash(o, i))
          // never an item a held augment switches off (sealedUlt, meleeOnly) or one the crit rules swap out past 100% crit
          && !(sealed && deadKind(k.items[String(i)] ?? [])) && !critBlocked(i));
        if (!row) continue;
        const i = row[0];
        shown.add(i);
        pointers.push({ item: { name: k.recipes[i][0], icon: `${prefix}${220000 + i}.png` }, why: `With ${augName(a)}: few holders build it, and those who do win clearly more than with their usual items.`, replaces: null, label: "Augment" });
        added++;
        applied("holderOptions");
      }
    }
  }
  // the rule only counts when the moved pen item is in the path the player sees
  if (penWhy && !path.some((it) => ownedId(itemId(it.icon)) === penNow?.id)) { used.delete("penSecond"); penWhy = ""; }
  // Swaps go into the path itself (swapsInPath, Nico 2026-11-28), so Next and the parts to buy follow them: the item
  // it clashes or substitutes with drops out (or the last open one), and the swap takes the legendary slot its buyers
  // usually buy it in (median, data/estimates/item_slots.json), the items between shifting one place: a direct
  // replacement when that is the dropped item's slot, else the rest of the build moves back or forward. Past that
  // slot already, it's the next buy. Items without enough buyers take the dropped item's place.
  const swapAt = new Map<Named, string>();
  // heldOffPath's reason line, by path item
  const heldWhy = new Map<Named, string>();
  // counterInCore: what an augment's item answers in this game, "" when nothing (rule text above)
  const counterNow = (id: number): string => {
    if (!RULES.counterInCore.on || !k) return "";
    const foes = (game.enemies ?? []).filter((e) => e.champ);
    const marksmen = attackerCount(foes, k);
    if ((k.items[String(id)] ?? []).includes("armor") && marksmen >= 2) return `${marksmen} enemies fight with auto attacks, so its armor counts now.`;
    const healers = healerCount(foes);
    // an ally's Thornmail or Bramble Vest wounds only enemies who attack its holder (item text), so it doesn't cover
    // the team (Nico 2026-12-04: anti-heal is still worth it when the ally can't apply theirs often)
    const allyCut = allyAntiHeal(game.allies);
    if (ANTI_HEAL.has(id) && healers >= 2 && !allyCut) return `${healers} enemies heal a lot and no ally applies anti-heal often yet.`;
    return "";
  };
  if (RULES.swapsInPath.on) {
    const core0 = new Set(coreItems);
    for (const s of swaps) {
      const id = itemId(s.item.icon);
      if (!s.replaces || isOwned(s.replaces) || path.some((p) => itemId(p.icon) === id)) continue;
      const r = path.indexOf(s.replaces);
      if (r < 0) continue;
      const item: Named = { name: s.item.name, icon: s.item.icon };
      path.splice(r, 1);
      // a swap that takes out the pen item penSecond placed ends that rule: sellMismatch's refill can bring the item
      // back later, but not as penSecond's placement (archive 2026-12-10: 4 Twisted Fate moments reported penSecond
      // with no "Enemy ... about" line, Void Staff swapped out for Rabadon's, then back in Rapid Firecannon's place)
      if (penWhy && ownedId(itemId(s.replaces.icon)) === penNow?.id) { used.delete("penSecond"); penWhy = ""; }
      const slot = BUY_SLOT_OWN[champKey(game.champ)]?.[String(ownedId(id))] ?? (followStyle ? BUY_SLOT_STYLE[followStyle]?.[String(ownedId(id))] : undefined)
        ?? (BUY_SLOT as Record<string, number>)[String(ownedId(id))];
      let at = r;
      if (slot) {
        const legs = [...path.keys()].filter((j) => !bootIds.has(itemId(path[j].icon)));
        at = legs[slot - 1] ?? path.length;
      }
      at = Math.max(at, ...path.map((p, j) => (isOwned(p) ? j + 1 : 0)));
      // augmentItemsEarly: an augment's swap takes a core place only when it's worth at least the weakest core legendary still
      // to buy with the augments you hold (itemWorth); otherwise it waits until the core is done
      // counterInCore: an augment's item that also answers this game takes a core place (rule text above)
      const answers = s.kind === "augment" ? counterNow(ownedId(id)) : "";
      if (s.kind === "augment" && RULES.augmentItemsEarly.on && at < core0.size && !answers) {
        const mine = worth(item);
        const weakest = Math.min(...path.filter((p) => core0.has(p) && !isOwned(p) && !bootIds.has(itemId(p.icon))).map((p) => worth(p) ?? Infinity));
        const early = mine !== null && mine >= weakest;
        if (!early) { at = Math.min(core0.size, path.length); applied("augmentItemsEarly"); }
      }
      if (answers) {
        // past the core: it takes the core's last place you haven't bought, that item moving just past it
        const last = [...path.keys()].slice(0, Math.min(core0.size, path.length)).reverse().find((j) => !isOwned(path[j]) && !bootIds.has(itemId(path[j].icon)));
        if (at >= core0.size && last !== undefined && last >= Math.max(0, ...path.map((p, j) => (isOwned(p) ? j + 1 : 0)))) at = last;
        if (at < core0.size) applied("counterInCore");
      }
      // a pen item penSecond placed keeps its slot (the simulator's own test at that decision): a swap lands after it
      const penAt = penWhy ? path.findIndex((p) => ownedId(itemId(p.icon)) === penNow?.id) : -1;
      if (penAt >= 0 && at <= penAt) at = penAt + 1;
      // a converter item timed by the simulator (simConverterSlot, converterTiming) keeps its slot the same way: a swap
      // whose buy slot is that one or earlier lands after it, so the swap's archive slot doesn't push it a slot later
      // (Orianna with ADAPt: Hextech Gunblade's swap at the 3rd legendary had moved Manamune from the simulator's 3rd to 4th)
      // (boots swapped for boots take no legendary slot: they keep the replaced boots' turn, so they're left alone)
      for (const c of bootIds.has(id) ? [] : converted) {
        if (c.late) continue;
        const simAt = convPays(c.by, itemId(c.item.icon));
        if (typeof simAt !== "number") continue;
        const ci = path.findIndex((p) => itemId(p.icon) === itemId(c.item.icon));
        if (ci < 0 || isOwned(path[ci])) continue;
        const legSlot = path.slice(0, ci + 1).filter((p) => !bootIds.has(itemId(p.icon))).length;
        if (legSlot <= simAt && at <= ci) at = ci + 1;
      }
      path.splice(at, 0, item);
      swapAt.set(item, `${s.why}${answers ? ` ${answers}` : ""} Instead of ${s.replaces.name}.`);
      s.at = at;
      applied("swapsInPath");
    }
    if (swapAt.size) {
      for (const s of swaps) if (s.replaces) s.at = path.findIndex((p) => itemId(p.icon) === itemId(s.item.icon));
      // the core keeps its items (they may sit further back now)
      coreItems = path.slice(0, Math.max(Math.min(path.length, coreItems.length), ...path.map((it, i) => (core0.has(it) ? i + 1 : 0))));
      rest = path.slice(coreItems.length);
      // Next: the path's first unbought items, a swap in its path place among them
      // boots swapped for boots take the replaced boots' turn in the buy order (boots have no legendary buy slot, their
      // timing is the boots rules'): Mercury's Treads for the boots a player
      // bought past (ownedReplan moves skipped boots behind) waits like they did, instead of becoming Next ahead of the
      // legendary they were buying (real replay 2026-11-28, Engine 1.4.35: Mercury's was Next over Rabadon's or
      // Infinity Edge in ~600 moments; players bought Mercury's within 5 min in 2% of them)
      const took = new Map(swaps.filter((x) => x.replaces && bootIds.has(itemId(x.item.icon)) && bootIds.has(itemId(x.replaces.icon)))
        .map((x) => [itemId(x.item.icon), order.get(itemId(x.replaces!.icon))]));
      const at = (it: Named) => { if (!swapAt.has(it)) return order.get(itemId(it.icon)) ?? Infinity;
        const own = took.get(itemId(it.icon));
        if (own !== undefined) return own;
        const after = path.slice(path.indexOf(it) + 1).find((p) => !isOwned(p) && !swapAt.has(p) && !bootIds.has(itemId(p.icon)));
        return after ? (order.get(itemId(after.icon)) ?? Infinity) - 0.5 : Infinity; };
      next = path.filter((it) => !isOwned(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y)).slice(0, 2);
      lit.splice(0, lit.length, ...path.map((it) => ({ item: it, why: swapAt.get(it) ?? (isPen(it) ? penWhy : reason(it)?.why ?? "") })).filter((x) => x.why));
    }
  }

  // heldOffPath (rule text): the item you hold most of the parts for takes a place in the path
  if (RULES.heldOffPath.on && k && heldParts.length && path.length) {
    const onPath = new Set(path.map((it) => ownedId(itemId(it.icon))));
    const most = Math.max(0, ...path.filter((it) => !isOwned(it) && !bootIds.has(itemId(it.icon))).map((it) => heldGoldOf(itemId(it.icon))));
    // (paidEvidence: the item whose parts switched the build stays in it, unless one of the new build's own uses as many of them)
    const pick = paidItem && !onPath.has(paidItem) && !critBlocked(paidItem) && heldGoldOf(paidItem) > most ? paidItem : heldPick(most, (i) => !onPath.has(i) && !critBlocked(i));
    const gold = heldGoldOf(pick);
    if (pick) {
      const open = [...path.keys()].filter((j) => !isOwned(path[j]) && !bootIds.has(itemId(path[j].icon)));
      // (the item that switched the build outranks what the new build merely plans, unless a held augment calls for it all)
      const claims = (p: Named) => claimed.has(p) || augPulled(itemId(p.icon)) || isPen(p);
      const soft = pick === paidItem && open.every((j) => claims(path[j]));
      const fixed = (p: Named) => !soft && claims(p);
      const free = open.filter((j) => (soft ? !augPulled(itemId(path[j].icon)) : !fixed(path[j])));
      const j = open.find((x) => rules.clash(itemId(path[x].icon), pick)) ?? (path.length < 6 ? path.length : free.filter((x) => !reason(path[x]) && !swapAt.has(path[x])).at(-1) ?? free.at(-1));
      if (j !== undefined && !(j < path.length && fixed(path[j]))) {
        const prefix = (path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "");
        const it: Named = { name: k.recipes[pick][0], icon: `${prefix}${220000 + pick}.png` };
        const out = path[j];
        path[j] = it;
        for (let x = swaps.length - 1; x >= 0; x--) if (out && itemId(swaps[x].item.icon) === itemId(out.icon)) swaps.splice(x, 1);
        coreItems = path.slice(0, coreItems.length);
        rest = path.slice(coreItems.length);
        next = [...next.filter((x) => x !== out), it].slice(0, 2);
        heldWhy.set(it, `You hold ${gold} of its ${k.recipes[pick][1]} gold in parts, so finishing it costs less than starting another item.`);
        lit.splice(0, lit.length, ...lit.filter((x) => x.item !== out));
        applied("heldOffPath");
      }
    }
  }

  // fullBuildSwap (rule text): every path item is bought, so a lit proven counter takes an owned item's place
  let fullSwap: { item: Named; sold: Named; refund: number } | null = null;
  // counterLast (rule text): with one item to go, the same question as if you had it, so a counter that would take its
  // place right away is named instead of it
  const toGo = path.filter((p) => !isOwned(p));
  const last = RULES.counterLast.on && toGo.length === 1 && next[0] === toGo[0] ? toGo[0] : null;
  if (RULES.fullBuildSwap.on && k && path.length && (last || (!next.length && !toGo.length))) {
    const have = last ? new OwnedItems([...owned, itemId(last.icon)]) : owned;
    const price = (i: number) => k.recipes[ownedId(i)]?.[1] ?? 0;
    const ownedPath = path.filter((p) => have.has(itemId(p.icon)) && price(itemId(p.icon)) > 0);
    const legs = ownedPath.filter((p) => !bootIds.has(itemId(p.icon)) && price(itemId(p.icon)) >= 2000);
    // what you keep: items that grow while held, items a held augment or quest calls for, and an
    // item that answers this game itself (else two counters could trade places every death), and the build's only
    // penetration item: it lifts everything else you deal, which its own score doesn't show
    const pens = legs.filter((p) => PEN_STAT[ownedId(itemId(p.icon))]);
    // ... and the team's only anti-heal while enemies heal a lot (counterNow): its score is low because it's bought into
    // harder games
    const cuts = legs.filter((p) => ANTI_HEAL.has(ownedId(itemId(p.icon))));
    // answersOwned (rule text): the situation list leaves out what you own, so ask it as if you didn't have the item yet
    const answers = new Map<number, boolean>();
    const answering = (p: Named) => {
      if (!RULES.answersOwned.on) return false;
      const id = itemId(p.icon);
      let a = answers.get(id);
      if (a === undefined) {
        const without = new OwnedItems([...have].filter((i) => ownedId(i) !== ownedId(id)));
        a = situational(champ, k, fit, game.enemies ?? [], taken, without, augName, styleItems, game.allies, game.headliner)
          .some((x) => ownedId(itemId(x.icon)) === ownedId(id) && !x.aug && (!!x.why || x.when === hl?.[0]));
        answers.set(id, a);
        if (a) applied("answersOwned");
      }
      return a;
    };
    const kept = (p: Named) => {
      const i = ownedId(itemId(p.icon));
      return STACKING.has(i) || FIRST_BUYS.has(i) || augPulled(i) || questLive.has(i) || claimed.has(p) || !!reason(p) || answering(p) || (pens.length === 1 && pens[0] === p) || (cuts.length === 1 && cuts[0] === p && !!counterNow(i));
    };
    // The build loses the item the champion's own real games score lowest (the later one on a tie; an item too rare to
    // score only when none has a score), not whichever the path lists last: that sold Ahri's Void Staff, and Mordekaiser's
    // Rabadon's Deathcap, for Liandry's Torment
    const weakest = (l: Named[]) => {
      const worth = (p: Named) => itemScore(game.champ, itemId(p.icon))?.score ?? Infinity;
      return l.reduceRight<Named | undefined>((low, p) => (!low || worth(p) < worth(low) ? p : low), undefined);
    };
    // The best answer to the same threat that fits the build (Nico 2026-12-13: "make sure items being recommended actually
    // synergize/make sense with current build/items"): among the legendaries with the threat's stat (MR vs magic, armor
    // vs auto attackers) the champion's own real games score highest (itemScore), of the build's own damage type (a
    // damage build keeps its damage: neutral items stay only as the card's own answer; a build of neither type takes
    // neither, so no Knight's Vow on Lux or Zeke's on Hecarim), no mana on a manaless champion, never a role pair of an owned item. Xayah vs 73% magic: Maw of Malmortius or
    // Mercurial Scimitar (both level with Bloodthirster on her) instead of Kaenic Rookern (-0.7 below it). It switches from
    // the card's answer only on a clear lead (clearLead): Scimitar's 0.8-pt lead over Kaenic isn't one, so Xayah gets
    // Mercury's Treads for her Greaves.
    const tg = (i: number) => k.items[String(i)] ?? [];
    const pureOf = (i: number) => (tg(i).includes("ap") && !tg(i).includes("ad") ? "ap" : tg(i).includes("ad") && !tg(i).includes("ap") ? "ad" : "");
    const nType = (t: string) => legs.filter((p) => pureOf(ownedId(itemId(p.icon))) === t).length;
    const btype = nType("ap") > nType("ad") ? "ap" : nType("ad") > nType("ap") ? "ad" : "";
    const realRow = REAL_LEAD.champions[REAL_LEAD.keys[champKey(game.champ)] ?? ""] ?? {};
    const subs = RULES.substitutes.on ? (k.substitutes ?? []) : [];
    // (dataCounters: the situation names the stat, so a data-picked MR item such as Mercurial Scimitar counts as MR)
    const statOf = (id: number, when?: string) => (when === "Vs magic damage" && tg(id).includes("mr") ? "mr" : when === "Vs auto attacks" && tg(id).includes("armor") ? "armor"
      : PROVEN[0].items !== "armor" && PROVEN[0].items.includes(id) ? "mr" : tg(id).includes("armor") ? "armor" : "");
    const bestAnswer = (it: LitItem, stat: string): LitItem => {
      const id = itemId(it.icon);
      if (!stat || bootIds.has(id)) return it;
      let best = -1, top = itemScore(game.champ, id)?.score ?? -Infinity;
      for (const key of Object.keys(realRow)) {
        const x = Number(key);
        if (x === id || have.has(x) || (k.recipes[x]?.[1] ?? 0) < 2000 || bootIds.has(x) || !tg(x).includes(stat)) continue;
        if (pureOf(x) !== btype) continue;
        if (noMana && tg(x).includes("mana")) continue;
        if ([...have].some((o) => rolePair(game.champ, o, x, subs))) continue;
        if (realRow[key][0] > top && clearLead(game.champ, x, id)) { top = realRow[key][0]; best = x; }
      }
      if (best < 0) return it;
      const rev = Object.keys(ICON_ID).find((n) => ICON_ID[Number(n)] === best);
      const pre = (it.icon ?? "").replace(/\d+\.png$/, "");
      return { name: k.recipes[best][0], icon: `${pre}${rev ?? 220000 + best}.png`, when: it.when, why: it.why, proven: true };
    };
    for (const it0 of [...candidates.filter(boosted), ...candidates.filter((x) => !boosted(x))]) {
      if (!it0.proven || it0.aug) continue;
      const stat = statOf(itemId(it0.icon), it0.when);
      const it = bestAnswer(it0, stat);
      const id = itemId(it.icon);
      if (have.has(id) || have.has(ownedId(id))) continue;
      // a damage build keeps its damage: a legendary answer of neither type (Knight's Vow for Sylas's Zhonya's) waits
      if (btype && !bootIds.has(id) && pureOf(id) !== btype) continue;
      // defensive boots that cost this champion damage even against their best case (bootsTradeoff)
      if (RULES.bootsTradeoff.on && (id === MERCURY || id === STEELCAPS) && (bootsCost(game.champ, id) ?? 0) <= -1) continue;
      const clashO = ownedPath.find((p) => rules.clash(itemId(p.icon), id) && !TIER1_BOOTS.has(itemId(p.icon)));
      const ans = enemyAnswers(game.champ).find(([i]) => i === id);
      const tgt = clashO
        ?? ownedPath.find((p) => rules.substitute(itemId(p.icon), id))
        ?? (ans ? ownedPath.find((p) => itemId(p.icon) === ans[2]) : undefined)
        ?? (bootIds.has(id) ? ownedPath.find((p) => bootIds.has(itemId(p.icon))) : (last ? legs.filter((p) => !kept(p)).at(-1) : weakest(legs.filter((p) => !kept(p)))));
      if (!tgt) continue;
      const t0 = itemId(tgt.icon);
      // boots only for boots (selling boots late for a legendary: -2.6 +- 2.4 pts, archive 2026-11-27)
      if (bootIds.has(t0) !== bootIds.has(id) || ((tgt !== clashO || answering(tgt)) && kept(tgt))) continue;
      // never trade an item that already answers the threat (MR for MR: Maw for Scimitar)
      if (stat && tg(ownedId(t0)).includes(stat)) continue;
      if ([...have].some((o) => o !== t0 && rules.clash(o, id) && !(bootIds.has(o) && bootIds.has(id)))) continue;
      // data first: the champion's real games mustn't clearly favour the item you'd sell
      if (dataVeto(game.champ, id, ownedId(t0))) { applied("dataVeto"); continue; }
      if (last) {
        if (tgt !== last) break; // it would sell another item: that waits for the full build
        // in the shop with the gold for the planned item but not for the counter: a finished item now is worth more
        // than what its sale loses later
        const whole = (i: number) => !!buyNow(k, ownedId(i), owned, game.gold ?? 0, game.champ, false, game.items ?? [])?.whole;
        if (game.dead && whole(t0) && !whole(id)) break;
      }
      const item: Named = { name: it.name, icon: it.icon };
      const at = path.indexOf(tgt);
      path.splice(at, 1, item);
      coreItems = coreItems.map((x) => (x === tgt ? item : x));
      rest = rest.map((x) => (x === tgt ? item : x));
      next = [item];
      if (!last) fullSwap = { item, sold: tgt, refund: sellValue(k, ownedId(t0)) };
      swapAt.set(item, last ? `${it.why} It takes ${tgt.name}'s place.` : `${it.why} Sell ${tgt.name} for it.`);
      const old = swaps.find((x) => itemId(x.item.icon) === id);
      if (old) Object.assign(old, { replaces: tgt, at });
      else swaps.push({ item: it, replaces: tgt, at, why: it.why, kind: "proven", label: situationLabel(it.when) });
      lit.splice(0, lit.length, ...path.map((x) => ({ item: x, why: swapAt.get(x) ?? (isPen(x) ? penWhy : reason(x)?.why ?? "") })).filter((x) => x.why));
      applied("provenCounters");
      applied(last ? "counterLast" : "fullBuildSwap");
      break;
    }
  }

  // heldPartSticky (rule text): a part you hold keeps Next on the unbought path item it builds into
  if (RULES.heldPartSticky.on && k && !fullSwap && next.length) {
    const held = [...owned].filter(isPart);
    const uses = (it: Named) => { const ps = partsOf(itemId(it.icon)); return held.some((h) => ps.has(h)); };
    const n0 = next[0];
    // Boots as Next give way only to parts worth HELD_OVER_BOOTS gold or more (Nico's Shaco game 2026-12-24: Haunting
    // Guise and Fated Ashes, 2,600 of Liandry's 3,000 gold, and Next said Sorcerer's Shoes)
    const bootsNext = bootIds.has(itemId(n0.icon));
    const heldGold = (it: Named) => heldGoldOf(itemId(it.icon));
    const most = RULES.heldPartMost.on;
    const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
    const ds = (it: Named) => itemScore(game.champ, ownedId(itemId(it.icon)))?.score ?? -Infinity;
    // heldPartMost (rule text): the item you hold the most gold of first
    const cands = held.length ? path.filter((it) => !isOwned(it) && !bootIds.has(itemId(it.icon)) && uses(it))
      .sort((x, y) => (most ? heldGold(y) - heldGold(x) : 0) || at(x) - at(y) || ds(y) - ds(x) || path.indexOf(x) - path.indexOf(y)) : [];
    const moreHeld = most && uses(n0) && !!cands[0] && cands[0] !== n0 && heldGold(cands[0]) > heldGold(n0);
    if (held.length && (!uses(n0) || moreHeld)) {
      const cand0 = cands[0];
      const cand = cand0 && (!bootsNext || heldGold(cand0) >= HELD_OVER_BOOTS) ? cand0 : undefined;
      // most of its price is paid (HELD_OVER_BOOTS): it's finished before anything else (rule text)
      const paid = !!cand && heldGold(cand) >= HELD_OVER_BOOTS && heldGold(cand) > heldGold(n0) + HELD_LEAD;
      const strong = (it: Named) => !paid && (!!reason(it) || isPen(it) || augPulled(ownedId(itemId(it.icon))));
      // ...or to one the champion's real games clearly favour over it (clearLeadBar)
      const lead = !!cand && !paid && RULES.clearLeadBar.on && clearLead(game.champ, ownedId(itemId(n0.icon)), ownedId(itemId(cand.icon)));
      // ...and to an item an augment you hold rushes (augmentRush, real holders' data) over a held part's item that only
      // answers the game (rushBeatsParts)
      const rushFirst = RULES.rushBeatsParts.on && !!cand && !paid && rushed.some((r) => !r.sim && itemId(r.item.icon) === itemId(n0.icon))
        && !rushed.some((r) => itemId(r.item.icon) === itemId(cand.icon));
      if (cand && rushFirst && !(strong(n0) && !reason(cand)) && !lead) {
        // the held part's item comes right after it
        next = [n0, cand, ...next.filter((x) => itemId(x.icon) !== itemId(n0.icon) && itemId(x.icon) !== itemId(cand.icon))].slice(0, 2);
        applied("rushBeatsParts");
      }
      if (lead && !(strong(n0) && !reason(cand))) applied("clearLeadBar");
      if (cand && !(strong(n0) && !reason(cand)) && !lead && !rushFirst) {
        next = [cand, ...next.filter((x) => itemId(x.icon) !== itemId(cand.icon))].slice(0, 2);
        applied(moreHeld ? "heldPartMost" : "heldPartSticky");
      }
    }
  }

  // goldOverBoots (rule text): boots as Next give way to the path's next Legendary when the gold in hand finishes it
  if (RULES.goldOverBoots.on && k && !fullSwap && next.length && bootIds.has(itemId(next[0].icon)) && !augPulled(itemId(next[0].icon))) {
    const n0 = next[0];
    const at = (it: Named) => order.get(itemId(it.icon)) ?? Infinity;
    const cand = [...next.slice(1), ...path.filter((it) => !next.includes(it)).sort((x, y) => at(x) - at(y) || path.indexOf(x) - path.indexOf(y))]
      .find((it) => !isOwned(it) && !bootIds.has(itemId(it.icon)) && (k.recipes[ownedId(itemId(it.icon))]?.[1] ?? 0) >= 2000);
    if (cand && buyNow(k, ownedId(itemId(cand.icon)), owned, game.gold ?? 0, game.champ, false, game.items ?? [])?.whole) {
      next = [cand, n0];
      applied("goldOverBoots");
    }
  }

  // Why each path item is there (again after a sell tip changes the path, so each line stays on its item).
  const whyOf = (it: Named, i: number) => {
    if (swapAt.has(it)) return swapAt.get(it)!;
    if (isOwned(it)) return "You have it.";
    if (isPen(it)) return penWhy;
    if (heldWhy.has(it)) return heldWhy.get(it)!;
    const r = reason(it);
    const tm = timing.find((t) => t.item === it);
    const b = beatsWhy.has(it) ? beatsWhy.get(it)! : convWhy.has(it) ? convWhy.get(it)! : typeWhy.has(it) ? typeWhy.get(it)! : route && !picked.style
      ? i < coreLen
        ? route.need !== null
          ? `${augName(arch!.augment)}: ${route.reach ? "reaches" : "heads for"} ${route.need} Ability Haste, so Hawkshot and R refresh each other (keep Hawkshot at rank ${route.eRank}).`
          : `${augName(arch!.augment)}: Ability Haste for Hawkshot and R.`
        : "Rest of the AP build, best DeepScore first."
      : picked.style
      ? `Switched to ${picked.style}${picked.because ? ` for ${picked.because}` : ""}${picked.classWide ? ": usual item for that style" : ""}.`
      : i < coreLen
        ? "Core: the most played build here with the best DeepScore."
        : slotRows
          ? `${slotName(i - coreLen)} item: players usually buy it ${slotName(i - coreLen)}.`
          : "Usually finishes this build.";
    const up = upgraded.get(itemId(it.icon));
    if (up) applied("upgradeLabel");
    const q = [...questAt].find(([x]) => itemId(x.icon) === itemId(it.icon))?.[1];
    return [tm ? `Earlier: ${tm.because}.` : "", q ? `${q}.` : "", b, up ? `${up} upgrades it.` : "", r ? `${r.when}: ${r.why}` : ""].filter(Boolean).join(" ");
  };
  let why = path.map(whyOf);

  // Tips, most useful first.
  const tips: Tip[] = [];
  // A split applies to the champion's own order only, not to an augment's or Archmage's.
  // styleSkills: a switched build (augment replan, owned items, niche) levels like that build's own players do (the
  // per-build max order the site shows when its build toggle switches); an augment's or Archmage's order still wins.
  const styleOrder = RULES.styleSkills.on && picked.style && !augSkill && !route ? champ0?.builds?.find((b) => (STYLE_NAMES[b.style] ?? b.style) === picked.style)?.skills : undefined;
  if (styleOrder?.length && styleOrder.join() !== (champ?.skills ?? []).join()) applied("styleSkills");
  const sp = splitFor(styleOrder?.length ? styleOrder : champ?.skills, !augSkill && !route && !styleOrder?.length ? champ0?.skillSplit : undefined, taken);
  if (sp.tipped) applied("splitAugments");
  // statSkills: a kit whose level-ups buy stats (Aphelios) buys them in the simulator's order, and the tip names the stat.
  const stat = RULES.statSkills.on ? STAT_SKILLS[champKey(game.champ)] : undefined;
  const point = skillUp(stat ? stat.order : sp.order, game.skills ?? [], game.level ?? 0, taken, game.champ, route?.eRank ?? 5, stat ? undefined : sp.split, champ0?.ranks);
  if (stat && point) applied("statSkills");
  if (point) tips.push(stat?.labels[point] ? { rank: 1, kind: "skill", text: point, label: stat.labels[point] } : { rank: 1, kind: "skill", text: point });
  const shop = game.dead ? "You're dead: a good time to shop." : (game.t ?? 999) < 60 ? "In base: a good time to shop." : "";
  if (shop) tips.push({ rank: 0, kind: "shop", text: shop });
  let buyAnti = false;
  // the next item's buy tip, and what Tear and that tip take off your gold (held parts and a sale counted once)
  let itemTip: Tip | undefined, tearPaid = 0, itemPaid = 0;
  const buyTipOf = (buy: NonNullable<ReturnType<typeof buyNow>>): Tip => ({
    rank: 2, kind: "buy", item: buy.id,
    ...(buy.also ? { item2: buy.also.id } : {}),
    text: buy.whole ? `Your gold buys ${buy.name} now.`
      : buy.also ? `Buy ${buy.name} and ${buy.also.name} now (${(buy.cost ?? 0) + buy.also.cost} gold) toward it.`
      : `Buy ${buy.name} now (${buy.cost} gold) toward it.`,
  });
  // fullBuildSwap: sell, then buy the swap whole in one visit, once the sell value plus your gold covers it
  const swapCost = fullSwap && k ? k.recipes[ownedId(itemId(fullSwap.item.icon))]?.[1] ?? Infinity : Infinity;
  const swapNow = !!fullSwap && (game.gold ?? 0) + fullSwap.refund >= swapCost;
  if (fullSwap && k && shop && RULES.shopTips.on && swapNow) {
    tips.push({ rank: 2, kind: "sell", item: ownedId(itemId(fullSwap.sold.icon)), text: `Full build: sell ${fullSwap.sold.name} for ${fullSwap.item.name}.` });
    tips.push({ rank: 2, kind: "buy", item: itemId(fullSwap.item.icon), text: `Your gold buys ${fullSwap.item.name} now.` });
  }
  // Inventory full: what to sell so the next item fits, once your gold plus the sale (70%) buys it whole. Worked out
  // before the buy tip, which then names that item (sell and buy in one visit).
  let fullSell: { id: number; refund: number } | null = null;
  if (RULES.shopTips.on && k && next.length && !fullSwap) {
    // the Stat Bonus anvil takes no inventory slot (archive: 2,135 moments with six items and a Stat Bonus)
    const slots = game.items.filter((i) => (k.recipes[ownedId(i)]?.[1] ?? 0) > 0 && !bootIds.has(ownedId(i)) && !STAT_BONUS_IDS.has(ownedId(i))).length + ([...owned].some((i) => bootIds.has(i)) ? 1 : 0);
    // upgrading boots you started takes no new slot: never sell for them (Neeko / Kai'Sa: sell a legendary for Sorcerer's Shoes)
    const n0 = itemId(next[0].icon);
    const bootUpgrade = bootIds.has(n0) && [...owned].some((i) => bootIds.has(i));
    // nor when you hold one of its parts: buying it uses that part's slot
    const parts = (id: number, acc = new Set<number>()): Set<number> => { for (const c of k.recipes[id]?.[2] ?? []) if (!acc.has(c)) { acc.add(c); parts(c, acc); } return acc; };
    const holdsPart = [...owned].some((i) => parts(n0).has(i));
    if (slots >= 6 && !bootUpgrade && !holdsPart) {
      const inBuild = new Set([...build, ...path].map((it) => ownedId(itemId(it.icon))));
      // parts of path items you still have to buy are kept, and of situational items this game calls for (Executioner's
      // Calling bought for anti-heal against healers)
      const keep = new Set([...path.filter((it) => !isOwned(it)), ...all.filter((x) => x.why)].flatMap((it) => [itemId(it.icon), ...parts(itemId(it.icon))]));
      // sell what loses least first: a starter or a stray part (a third of its price lost) before a finished item off
      // the path (archive, full inventories: starters and parts are 1,458 of the 3,457 sells; 2026-11-27 replay: 1,529
      // full-inventory moments had one and gold for the next item, and no tip because only 2,000+ gold items counted)
      // your only anti-heal goes last while an enemy heals a lot and no ally applies it (Nico 2026-12-24, Morgana sold
      // Oblivion Orb with Janna healing 38.7k: "Full antiheal items don't provide more antiheal strength compared to
      // component"); a starter goes first instead (Guardian's Orb loses 285 gold, Oblivion Orb 240). Archive: 49
      // players sold their only anti-heal part, too few to measure either way.
      const healerNear = healerCount((game.enemies ?? []).filter((e) => e.champ)) >= 1 && !allyAntiHeal(game.allies);
      const lastAnti = (i: number) => (healerNear && ANTI_HEAL.has(i) && ![...owned].some((o) => o !== i && ANTI_HEAL.has(o)) ? 1 : 0);
      const junk = [...owned]
        .filter((i) => (k.recipes[i]?.[1] ?? 0) > 0 && !inBuild.has(i) && !keep.has(i) && !bootIds.has(i) && !STAT_BONUS_IDS.has(i) && !CONSUMABLES.has(i))
        .sort((a, b) => ((k.recipes[a]?.[1] ?? 0) >= 2000 ? 1 : 0) - ((k.recipes[b]?.[1] ?? 0) >= 2000 ? 1 : 0) || lastAnti(a) - lastAnti(b) || (k.recipes[a]?.[1] ?? 0) - (k.recipes[b]?.[1] ?? 0));
      // never a finished item for boots (keeping boots isn't proven better than a legendary: never bought +0.6 +- 1.7 pts)
      const sell = junk.find((i) => !bootIds.has(n0) || (k.recipes[i]?.[1] ?? 0) < 2000);
      const cost = k.recipes[n0]?.[1] ?? Infinity;
      const refund = sell === undefined ? 0 : sellValue(k, sell);
      if (sell !== undefined && (game.gold ?? 0) + refund >= cost) fullSell = { id: sell, refund };
    }
  }
  // the inventory once that is sold
  const heldNow = [...(game.items ?? [])];
  if (fullSell) heldNow.splice(heldNow.findIndex((i) => ownedId(i) === fullSell!.id), 1);
  if (RULES.shopTips.on && shop && k && next.length && !fullSwap) {
    // partPick: anti-heal parts first on the counterInCore test (2+ enemies heal a lot, no ally applies it steadily)
    buyAnti = healerCount((game.enemies ?? []).filter((e) => e.champ)) >= 2 && !allyAntiHeal(game.allies);
    // tearEarly (rule text): Tear of the Goddess first while no legendary is finished and a Tear item is 2nd or 3rd
    let gold = game.gold ?? 0;
    const tearCost = k.recipes[TEAR_OF_THE_GODDESS]?.[1] ?? Infinity;
    const tearHeld = [...owned].some((i) => i === TEAR_OF_THE_GODDESS || TEAR_ITEMS.has(i));
    const legs = path.filter((it) => (k.recipes[ownedId(itemId(it.icon))]?.[1] ?? 0) >= 2000 && !bootIds.has(ownedId(itemId(it.icon))));
    const tearAt = legs.findIndex((it) => TEAR_ITEMS.has(ownedId(itemId(it.icon))));
    if (RULES.tearEarly.on && !finished && !noMana && !tearHeld && (tearAt === 1 || tearAt === 2) && !TEAR_ITEMS.has(ownedId(itemId(next[0].icon))) && gold >= tearCost
      && heldNow.filter((i) => (k.recipes[ownedId(i)]?.[1] ?? 0) > 0 && !STAT_BONUS_IDS.has(ownedId(i))).length < 6) {
      tips.push({ rank: 2, kind: "buy", item: TEAR_OF_THE_GODDESS, text: `Buy Tear of the Goddess now (${tearCost} gold): it stacks for ${legs[tearAt].name} later.` });
      gold -= tearCost;
      tearPaid = tearCost;
      heldNow.push(TEAR_OF_THE_GODDESS);
      applied("tearEarly");
    }
    const buy = buyNow(k, itemId(next[0].icon), owned, gold + (fullSell?.refund ?? 0), game.champ, buyAnti, heldNow);
    if (buy) {
      if (!buy.whole && RULES.partPick.on) applied("partPick");
      itemPaid = (buy.cost ?? 0) + (buy.also?.cost ?? 0) - (fullSell?.refund ?? 0);
      tips.push((itemTip = buyTipOf(buy)));
    }
  }
  if (nearCap) tips.push({ rank: 3, kind: "cap", text: "Attack speed is near Mayhem's 5.0 cap: attack-speed items moved back." });
  else if (RULES.hasteMath.on && haste >= 100 && next[0] && has(next[0], "haste"))
    tips.push({ rank: 3, kind: "haste", text: `You have ${Math.round(haste)} ability haste: cooldowns are ${Math.round((haste / (100 + haste)) * 100)}% shorter.` });
  if (stack > 0) tips.push({ rank: 4, kind: "stacking", item: itemId(next[0].icon), text: `${next[0].name} stacks over time, so it goes first.` });
  for (const t of [timing.find((x) => next[0] && x.item === next[0]) ?? timing[0]].filter(Boolean)) tips.push({ rank: 4, kind: "timing", item: itemId(t.item.icon), text: `${t.item.name} next: ${t.because}.` });
  if (fullSell && k) tips.push({ rank: 3, kind: "sell", item: fullSell.id, text: `${(k.recipes[fullSell.id]?.[1] ?? 0) >= 2000 ? "Full build" : "Inventory full"}: sell ${k.recipes[fullSell.id][0]} for ${next[0].name}.` });
  // Stat Bonus and elixirs on death (fullBuildShop): the simulator's values per champion, weighed over the time left
  const vals = RULES.fullBuildShop.on && k && shop ? elixirValues(game.champ, game.level ?? 0) : null;
  // both need level 9 (item data)
  if (vals && k && (game.level ?? 0) < 9) {
    // nothing to buy yet
  } else if (vals && k) {
    const level = game.level ?? 0;
    const n0 = next[0] ? itemId(next[0].icon) : 0;
    const r0 = n0 ? k.recipes[n0] : undefined;
    // the next item's direct parts you hold, each held item once (one Needlessly Large Rod isn't both of Rabadon's)
    const pool = (game.items ?? []).map(ownedId);
    const have0 = r0 ? r0[2].filter((c) => { const j = pool.indexOf(c); if (j < 0) return false; pool.splice(j, 1); return true; }).reduce((sum, c) => sum + (k.recipes[c]?.[1] ?? 0), 0) : 0;
    const partCost = (id?: number) => (id === undefined ? 0 : k.recipes[id]?.[1] ?? 0);
    // gold the item tips spend now
    const spent = swapNow ? (r0?.[1] ?? 0) - have0 - (fullSwap?.refund ?? 0) : itemPaid;
    const left = minutesLeft(level);
    const gpm = ELIXIR_VALUES.gpm[String(Math.min(18, Math.max(6, level)))] ?? 800;
    const gold = (game.gold ?? 0) - tearPaid;
    // Power now against the long run (Nico 2026-12-06: "also have to decide whether early elixir is worth getting even
    // if not finished with full build"; "evaluate immediate powerspike in buying elixir(s) vs long-term downside of
    // less gold to finish build quicker and less stat anvils"). Gold spent here pushes every later buy back by
    // gold / gpm minutes: the rest of the build (the next item's value per gold, simulator vals[4] per 1,000) and then
    // the Stat Bonuses after it (vals[3] per 750), for all the gold you'd spend before the game likely ends.
    const toBuild = Math.max(0, path.filter((it) => !isOwned(it)).reduce((sum, it) => sum + partCost(itemId(it.icon)), 0) - have0 - (fullSwap?.refund ?? 0));
    const spend = gold + gpm * left;
    // Gold toward an item never counts for less than the same gold in Stat Bonuses. The simulator puts the next item at or
    // near zero for some champions (Akali 0 at 15), so the Stat Bonus came before the items on 73 to 80 of 171 (Nico
    // 2026-12-24: "App keeps recommending anvils instead of items"). Real games: no gain from a Stat Bonus mid-build
    // (-0.6 +- 1.1 points per 750 gold at the same total gold). So a Stat Bonus waits until the build is done.
    const anvilRate = Math.max(0, vals[3]) / 750;
    const perGold = (Math.max((vals[4] ?? 0) / 1000, anvilRate) * Math.min(toBuild, spend) + anvilRate * Math.max(0, spend - toBuild)) / gpm;
    // this shop finishes the build: Stat Bonuses are the plan from here, so only the elixirs are charged
    const done = toBuild <= gold;
    // Elixirs wait for the build too (Nico's card 2026-12-24, "Only after full build": he never buys them mid-build, and
    // Qiyana's game showed Elixir of Iron at almost every shop from 6 min). Mid-build elixirs on the all-player archive:
    // +1.5 +- 4.6 pts before 4 items (tried-ideas 2026-12-22), no clear gain.
    const pick = done ? consumablePick(vals, left, gold - spent, game.elixirs ?? [], perGold, 0) : [];
    const why = done ? (n0 ? "That finishes your build" : "Build done") : "Worth more now than its gold toward your build";
    const mid = !done;
    const paid = pick.reduce((sum, id) => sum + (id === STAT_BONUS ? 750 : 500), 0);
    if (mid && itemTip && paid > gold - spent) {
      // the item no longer fits the gold, so nothing is sold for it either
      if (fullSell) tips.splice(tips.findIndex((t) => t.kind === "sell"), 1);
      // a Tear bought first (tearEarly) has its slot already
      const b = buyNow(k, n0, owned, gold - paid, game.champ, buyAnti, [...(game.items ?? []), ...(tearPaid ? [TEAR_OF_THE_GODDESS] : [])]);
      tips.splice(tips.indexOf(itemTip), 1, ...(b ? [buyTipOf(b)] : []));
    }
    for (const id of pick)
      tips.push(id === STAT_BONUS
        ? { rank: 2, kind: "anvil", item: STAT_BONUS, text: `${why}: buy a Stat Bonus (permanent stat).` }
        : { rank: 2, kind: "elixir", item: id, text: `${why}: buy ${k.recipes[id]?.[0] ?? "an elixir"} (3 minutes).` });
    if (pick.length) applied("fullBuildShop");
  } else if (RULES.fullBuildShop.on && k && shop && !next.length) {
    // no simulator values for this champion: the old rule (Stat Bonus, else the elixir of its damage type)
    const fullSlots = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i)).length >= 5;
    const gold = game.gold ?? 0;
    if (fullSlots && gold >= 750 && (game.level ?? 0) >= 9) {
      tips.push({ rank: 2, kind: "anvil", item: STAT_BONUS, text: "Build done: buy a Stat Bonus (permanent stat)." });
      applied("fullBuildShop");
    } else if (fullSlots && gold >= 500) {
      const magic = buildMagic();
      const tank = build.filter((it) => { const t = k.items[String(itemId(it.icon))] ?? []; return (t.includes("armor") || t.includes("mr")) && !t.includes("ad") && !t.includes("ap"); }).length >= 3;
      const elixir = tank ? 2138 : magic ? 2139 : 2140;
      tips.push({ rank: 2, kind: "elixir", item: elixir, text: `Build done: buy ${k.recipes[elixir]?.[0] ?? "an elixir"} (3 minutes).` });
      applied("fullBuildShop");
    }
  }
  // Sell pushback (sellMismatch): exactly one finished item of the other damage type than the champion's own build,
  // and selling it (70%) plus your gold buys the next path item now.
  // The path drop doesn't wait on other sell tips either: an inventory-full tip (which needs the gold for the next
  // item) had skipped it, so 2,000 more gold put the off-type item back (archive check 2026-12-01, 15 moments).
  const sellTipBefore = tips.some((t) => t.kind === "sell");
  // One sale at a time: fullBuildSwap already names what to sell for Next (Tahm Kench with a full build was told to sell
  // Spirit Visage and Titanic Hydra for the same Bandlepipes, archive check 2026-12-27).
  if (RULES.sellMismatch.on && k && next[0] && !picked.style && !fullSwap) {
    const pure = (id: number) => { const t = k.items[String(id)] ?? []; return t.includes("ad") && !t.includes("ap") ? "ad" : t.includes("ap") && !t.includes("ad") ? "ap" : ""; };
    // the champion's type only when every build style's core agrees (Volibear's Riftmaker builds make him neither)
    const cores = [champ0?.items ?? [], ...(champ0?.builds ?? []).map((b) => b.items ?? [])];
    const own0 = cores.flat().map((it) => pure(itemId(it.icon))).filter(Boolean);
    // measured typeShare first: under 3% of the champion's players build the other type (TYPE_MIN). Core tags alone
    // read Galio (AP 99.4%) as AD from Spear of Shojin's build, so Riftmaker got a sell tip (replay 2026-11-28)
    const ts = champ0?.typeShare;
    const type = ts && ts.ap !== undefined && ts.ad !== undefined ? (ts.ad < TYPE_MIN ? "ap" : ts.ap < TYPE_MIN ? "ad" : "")
      : own0.length && own0.every((t) => t === own0[0]) ? own0[0] : "";
    // and never an item the champion's own data lists anywhere (Statikk Shiv on Teemo)
    const lists = [champ0, ...(champ0?.builds ?? [])].flatMap((b) => [...(b?.items ?? []), ...(b?.rest ?? []), ...(b?.full ?? []), ...(b?.later ?? []), ...(b?.laterSlots ?? []).flatMap((x) => x.items)]);
    // as owned (base) ids: the lists carry Mayhem ids (223094), owned items base ones (replay audit 2026-11-28: 444
    // moments sold an item the path keeps, e.g. Twisted Fate's Rapid Firecannon)
    const known = new Set(lists.map((it) => ownedId(itemId(it.icon))));
    // ADAPt and EscAPADe make either type work (kitFit reads them the same way): ADAPt turns an AD champion's own AD
    // into AP, so an AP item scales too (replay 2026-11-29: Rengar with ADAPt told to sell his only legendary, Lich Bane)
    const converts = taken.some((a) => TO_AP.has(a) || TO_AD.has(a));
    // nor one an augment you took called for (augPulled), when it fits the kit, nor a piece of a quest the path is
    // finishing (questLive), whatever its type: selling it ends the quest
    // a crit item stays when a crit augment makes it work on this kit (replay: Kai'Sa with Jeweled Gauntlet told to sell IE)
    const critAug = taken.some((a) => CRIT_AUGMENTS.has(a));
    // nor a support item of the champion's own enchanter style, as enchanter builds use it across champions (replay
    // 2026-11-29, engine 1.4.51: Senna, 99% AD buys but an enchanter build of her own, told to sell Moonstone Renewer
    // in 10 moments, with Echoes of Helia and Ardent Censer beside it)
    const sk = keyIn(picks?.builds, game.champ);
    const mineSt = new Set((sk ? picks!.builds![sk] : []).map((x) => x[0]));
    const styleItems = new Set(Object.values(picks?.builds ?? {}).flatMap((b) => b.filter(([st]) => st === "enchanter" && mineSt.has(st)).flatMap(([, , , c3, rest]) => [...c3, ...rest].map(base))));
    const off = [...owned].filter((i) => (k.recipes[i]?.[1] ?? 0) >= 2000 && !bootIds.has(i) && type && pure(i) && pure(i) !== type && !known.has(i) && !styleItems.has(base(i)) && !(augPulled(i) && kitFit(i)) && !questLive.has(i) && !opens(i)
      && !(critAug && (k.items[String(i)] ?? []).includes("crit"))
      // nor a quest's reward: the quest items are gone, the reward is what they became
      && !taken.some((a) => QUEST_REWARDS[a] === i));
    const cost = k.recipes[itemId(next[0].icon)]?.[1] ?? Infinity;
    // The path leaves the item out whatever your gold; only the tip waits until selling it buys the next item now
    // (synthetic games 2026-11-28: with the drop tied to gold, Mel's path showed Blade of the Ruined King one minute and
    // Shadowflame the next as her gold moved, with nothing bought)
    // never for boots (real replay 2026-11-28: "Sell Bandlepipes for Boots of Swiftness" with a slot free; the full
    // inventory tip has the same rule): boots don't replace the item's damage
    if (type && !converts && off.length === 1 && pure(itemId(next[0].icon)) !== pure(off[0]) && !bootIds.has(itemId(next[0].icon))) {
      applied("sellMismatch");
      if (!sellTipBefore && (game.gold ?? 0) + sellValue(k, off[0]) >= cost) {
        tips.push({ rank: 2, kind: "sell", item: off[0], text: `Sell ${k.recipes[off[0]][0]} for ${next[0].name}: it doesn't fit this build.` });
        applied("sellMismatch");
      }
      // the path no longer keeps what the tip sells (replay audit 2026-11-28: ownedOffPath placed it in a later slot in
      // 346 moments, so the card showed the item the tip said to sell); the item it displaced comes back
      // wherever it sits (real replay 2026-11-28: Rabadon's kept in the path when the path held it for another reason
      // than ownedOffPath, while the tip said to sell it)
      const j = path.findIndex((it) => ownedId(itemId(it.icon)) === off[0]);
      // the slot free() skips: the sold item's own, until it leaves the path (then every item left counts, archive
      // 2026-12-10: after the splice index j held Cryptbloom, so Morgana's fill added Bloodletter's Curse beside it)
      let skip = j;
      if (j >= 0) {
        const row = (slotRows ?? []).find((r) => ownedId(itemId(r.it.icon)) === off[0]);
        // first the item it took the place of (self-play 2026-11-29: Azir's Rabadon's never came back, so the path
        // showed five items), else that slot's next option
        const was = displaced.get(off[0]);
        const free = (x: Named) => !path.some((it) => itemId(it.icon) === itemId(x.icon)) && !path.some((it, n) => n !== skip && rules.clash(itemId(it.icon), itemId(x.icon)));
        const back = (was && free(was) ? was : undefined) ?? row?.alts.find((x) => !path.some((it) => itemId(it.icon) === itemId(x.icon)) && ownedId(itemId(x.icon)) !== off[0] && !path.some((it, n) => n !== j && rules.clash(itemId(it.icon), itemId(x.icon))));
        if (back) path[j] = back;
        else {
          path.splice(j, 1);
          skip = -1;
          // nothing held its place: the champion's next listed item of the build's type fills the last slot (self-play
          // 2026-11-29: Azir's path showed five items after "Sell Wit's End")
          const later = [...(slotRows ?? []).flatMap((r) => [r.it, ...r.alts]), ...(champ?.rest ?? []), ...(champ?.full ?? [])];
          const fill = later.find((x) => free(x) && !isOwned(x) && !bootIds.has(itemId(x.icon)) && ownedId(itemId(x.icon)) !== off[0] && pure(itemId(x.icon)) !== pure(off[0]));
          if (fill && path.length < 6) path.push(fill);
        }
        // the lines follow the items (self-play 2026-11-29: Azir's Rylai's read "You have it." and the next item got
        // Rylai's reason)
        why = path.map(whyOf);
      }
    }
  }
  tips.sort((x, y) => x.rank - y.rank);

  const reasons = path.map((it) => {
    const r = whyBest(itemId(it.icon), game.champ, champ?.name ?? game.champ, taken, whyData, profiles, champ?.typeShare);
    if (r) applied("whyBest");
    return r;
  });
  const baseNext = baseList.find((it) => !isOwned(it)) ?? null;
  const bp = (() => {
    if (!k) return [];
    const magic = buildMagic(path);
    const known = new Set([...(champ0?.items ?? []), ...(champ0?.rest ?? []), ...(champ0?.full ?? []), ...(champ0?.situational ?? []),
      ...(champ0?.laterSlots ?? []).flatMap((r) => r.items), ...path].map((it) => itemId(it.icon)));
    const ck = picks ? keyIn(picks.champions, game.champ) : undefined;
    const pool = new Set((ck && picks ? picks.champions[ck] : []).map((r) => r[0]));
    const list = breakpoints(game.enemies ?? [], game.level ?? 18, magic, known, pool);
    if (list.some((b) => b.passed)) applied("breakpoints");
    if (list.length && hasFightStats(game.enemies ?? [], game.level ?? 18)) applied("enemyFightStats");
    return list;
  })();
  // again after the swaps and sell tips: one of them can take the moved pen item out of the path (counterInCore's
  // Thornmail "Instead of Void Staff"), and then the rule didn't shape what the player sees (archive check 2026-12-01)
  if (used.has("penSecond") && !path.some((it) => ownedId(itemId(it.icon)) === penNow?.id)) used.delete("penSecond");
  return {
    path: path.map((it) => heldForm(it, game.items, k)),
    // sellMismatch can take an item out of the core
    coreLen: Math.min(coreItems.length, path.length),
    next,
    why,
    lit,
    swaps,
    pointers,
    switched: picked.style
      ? { style: picked.style, because: picked.because ?? "", classWide: !!picked.classWide, instead: baseNext && next[0] && itemId(baseNext.icon) !== itemId(next[0].icon) ? baseNext : null }
      : route && arch
        ? { style: `${arch.style} (haste for the loop)`, because: augName(arch.augment), classWide: false, instead: null }
        : null,
    timing,
    tips,
    rules: [...used],
    reasons,
    luckyStyle: alt?.style ?? null,
    empower: RULES.pentakillBuild.on && styleOrder?.length && styleOrder[0] !== (champ0?.skills ?? [])[0] && EMPOWERS[styleOrder[0]] ? styleOrder[0] : null,
    skills: sp.order,
    skillSplit: sp.split,
    breakpoints: bp,
    opened: (() => {
      const ids = new Set(path.map((it) => itemId(it.icon)));
      const out: { id: number; by: number; projected: boolean }[] = [];
      for (const c of [...converted, ...adopted]) {
        const id = itemId(c.item.icon);
        if (ids.has(id) && !out.some((o) => o.id === id)) out.push({ id, by: c.by, projected: !!c.projected });
      }
      return out;
    })(),
    // Up to two ranked options for the next item (Nico 2026-12-04: "show multiple item options for next item ranked by
    // recommendation"): the planned item an augment's opening replaced, then its slot's own alternatives (laterPicks,
    // the site's order), never one you own, one on the path or one that clashes with them.
    nextAlts: (() => {
      const n0 = next[0];
      if (!n0) return [];
      const id = itemId(n0.icon);
      const ids = path.map((it) => itemId(it.icon));
      const held = [...owned, ...ids.filter((i) => i !== id)];
      const c = converted.find((x) => itemId(x.item.icon) === id) ?? adopted.find((x) => itemId(x.item.icon) === id);
      const row = (slotRows ?? []).find((r) => itemId(r.it.icon) === id);
      // A held stacking part (a Tear) opens the items built from it when no unbought path item uses it (Nico's Qiyana
      // game 2026-12-06: she held a Tear and nothing offered Manamune): the champion's own list item made from it, else
      // its players' most bought one. Not Tear items on a champion without mana.
      const opens: Named[] = [];
      const unbought = path.filter((it) => !owned.has(itemId(it.icon))).map((it) => itemId(it.icon));
      for (const p0 of RULES.heldPartOpens.on ? owned : []) {
        if (!STACKING.has(p0) || !k?.recipes[String(p0)] || unbought.some((i) => partsOf(i).has(p0))) continue;
        const from = (i: number) => partsOf(i).has(p0) && !(noMana && partsOf(i).has(TEAR_OF_THE_GODDESS));
        const lists = [champ, ...(champ?.builds ?? [])].flatMap((b) => [...(b?.later ?? []),
          ...(b?.laterSlots ?? []).flatMap((x) => x.items), ...(b?.full ?? []), ...(b?.rest ?? [])]);
        const hit = lists.find((it) => from(itemId(it.icon)));
        const top = hit ? undefined : (champ?.bought ?? []).map(([i]) => ownedId(i)).find((i) => from(i) && !!k.recipes[String(i)]);
        if (hit) opens.push(hit);
        else if (top !== undefined) opens.push({ name: k.recipes[String(top)][0], icon: `${(path.find((it) => it.icon)?.icon ?? "").replace(/\d+\.png$/, "")}${220000 + top}.png` });
      }
      const out: Named[] = [];
      for (const x of [...opens, ...(c?.was ? [c.was] : []), ...(row?.alts ?? [])]) {
        const xi = itemId(x.icon);
        if (out.length >= 2 || xi === id || out.some((o) => itemId(o.icon) === xi) || owned.has(xi) || ids.includes(xi)) continue;
        if (held.some((o) => rules.clash(o, xi))) continue;
        out.push(x);
      }
      return out;
    })(),
    slotCue: (() => {
      const c = slotCue(game, taken, path, champ?.destiny ? itemId(champ.destiny.icon) : null, k, augName);
      if (!c) return null;
      applied("slotFirst");
      const it = path.find((x) => itemId(x.icon) === c.item) ?? { name: k?.recipes[c.item]?.[0] ?? `#${c.item}`, icon: `${c.item}.png` };
      return { item: it, why: c.why, estimated: c.estimated };
    })(),
    masterworkOrder: (() => {
      const o = masterworkOrder(game, k);
      if (!o) return null;
      applied("masterworkOrder");
      return o.map((r) => ({ champ: r.champ, item: { name: k?.recipes[r.item]?.[0] ?? `#${r.item}`, icon: `${r.item}.png` }, gain: r.gain }));
    })(),
  };
}
