# Fun builds: judged by their ceiling (2026-11-30)

Research only. Nothing here feeds the engine or the site yet; a preview goes to Nico first.

Nico: "Can compare to top 5% for fun builds (maybe make different section). There's often scenarios where a perfect
combination can make off-meta build outperform a typical one when considering anvils to make up stats, synergies, etc"
and "put more playstyles in champ pages even if they're significantly low play rate/win rate. For example, AP Yunara".

`ceiling.py CHAMP [--styles ap,onhit,crit,...] [--themes aug+aug,...] [--builds label=items:augs;...]`
writes `out/CHAMP.json` and prints one line per build. Estimated (simulator, Realistic mode, level 18, full builds).

## Method

1. **Usual build**: most-played core + boots + next most-built items (data/cn/builds), everyday augments.
2. **Perfect combination, like for like**: every build, the usual one included, gets its best augments from the
   champion's Mayhem pool (greedy) and 2 Gold Stat Anvil shards (greedy; the count is an assumption, `FB_ANVILS`).
   Only augments whose model is `verified` fill it: in the first run the approximate Heavy Is The Crown (4 Burden
   stacks always on) and Triggered Inferno won every champion's fill while real players take them in 0.2-2.6% of games.
3. **Candidates**: per playstyle (every legendary but one must carry the style, as champion-page.ts buildStyles), per
   augment theme (with at most 2 of the champion's common items, >= 5% of its games), or given explicitly.
4. **Situations**: 60 enemy teams drawn like the simulator's enemy pool, each as a skirmish (team_size 1) and a
   teamfight (team_size 5), 200 fights each, the same fights for every build.
5. **Reference, like for like on items too**: the champion's own playstyle (the style build sharing 3+ legendaries
   with the usual build, else the style most usual legendaries carry) with its items searched the same way, when that
   beats the usual items; else the usual build at its best. The first all-champion run (2026-11-30) compared every
   searched style with the fixed usual items, and 517 of 1,038 styles came out "ahead" (tech) mostly because their
   items were tuned and the usual ones weren't. Enchanters keep the usual build (their style isn't searched).
6. **Ceiling** = 95th percentile over those 120 matchups of the build's gain over the reference, with a
   bootstrap interval; noise floor = the same for the reference against itself at another seed.
   Top 5% of matchups, not of single fights: a single fight swings with crit luck and fight length (burst builds win).
7. **Measure**: damage per second over all time fought (the simulator's objective) for every role. Damage per fight
   doubles with a revive in fights that last until you die; the fitted role score (item-purpose.json) has negative
   weights and ranked an Amumu build first for dealing less and mitigating less. Tanks, supports and fighters must keep
   their job (time alive, damage mitigated; heal and shield out): each point past -15% costs 2 points in the search.

Verdicts: `tech` (ahead on average in 80%+ of matchups: a Tier List Tech question that needs real games), `high-ceiling`
(behind on average, the ceiling's lower bound clears the noise floor), `close` (its best reaches the usual best within
noise), `behind`. `theme unused`: the theme augments add less than the noise floor. On the site (build_data.py),
champions whose usual build matches no searched style (enchanters; usual builds that mix playstyles, 21 champions in the
2026-11-30 run) get `unrated`: their styles are shown with no numbers.

## First results (prototype, against the usual items)

| Champion | Build | Average | Best 5% | Verdict |
|---|---|---|---|---|
| Yunara | AP (Runaan's, Nashor's, Dusk and Dawn, Guinsoo's, Rabadon's) | -15.6% | +0.6% | close |
| Yunara | On-hit (BotRK, LDR, Guinsoo's, Terminus, Statikk) | -5.7% | +4.9% | high ceiling |
| Akshan | AP (every version, incl. Marksmage + Phenomenal Evil Nashor's) | -22 to -41% | -15 to -36% | behind |
| Akshan | Lethality (Serylda's, Profane, Axiom Arc, Umbral) | +18.5% | +31.2% | tech: needs real games |
| Amumu | AP tank (DD, Abyssal, Riftmaker, Liandry's, Bloodletter's) | +27.0% | +37.2% | tech: needs real games |
| Amumu | Heavy Hitter | +14.1% | +38.6% | tech, but Heavy Hitter itself doesn't drive it |
| Sylas | Burst AP (Rabadon's, Void, Shadowflame, Luden's, Stormsurge) | +45.2% | +64.4% | tech: needs real games |
| Sylas | Crit | -8.9% | +10.4% | close (noise floor 16%) |

The everyday-augment usual build sits 44-56% below its own perfect draw: augments dominate items in the simulator.

Not modeled: support augments (Group Hug, Enchanting Butterflies), allies, item order and early levels.
