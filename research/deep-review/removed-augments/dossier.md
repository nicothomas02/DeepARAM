# Removed Mayhem augments: text and client values (last patch each was in)

## Buff Buddies (1009, silver, 16.2-16.11) not modeled

You gain  Crest of Cinders  and  Crest of Insight .    Crest of Cinders : Basic attacks  Burn  and  Slow  enemy champions. While out of combat  heal a percentage of your maximum health .   Crest of Insight : Gain Ability Haste, and restore  Mana  and  Energy  each second.

DataValues: -

Calculations: -

## Demon's Dance (1023, gold, 16.2-16.11) not modeled

Gain the  Fleet Footwork  and  Grasp of the Undying  Keystone Runes.    Fleet Footwork : Attacking and moving builds Energy stacks. At 100 stacks, your next Attack heals you and grants increased  Movement Speed .  Grasp of the Undying : Every 4 stacks, your next Attack on a champion deals bonus magic damage, heals you, and permanently increases your Health.  Total Healing Done: @f2@ Max Health Gained: @f3@

DataValues: FFHealBonusADRatio=0.3, FFHealAPRatio=0.2, FFHealBase=10, FFHealMax=100, FFMSBuff=0.2, FFMSDuration=1, FFHealCritMod=0, FFMSBuffMelee=0.2, GRPercentHealthDamage=3.5, GRWindow=5, GRTriggerTime=4, GRPercentHealthHeal=0.012, GRMaxHealthPerProc=7, GRRangedPenaltyMod=0.4, GRRangedHealthPerProc=4, GRMeleeFlatHeal=3

Calculations: -

## Executioner (1032, gold, 16.2-16.11) not modeled

Deal 10% more damage to enemies below 30% Health. Reset your basic Abilities on takedown.  Damage Dealt: @f2@

DataValues: HealthThreshold=0.3, BonusDamage=0.1

Calculations: -

## Feel the Burn (1035, prismatic, 16.2-16.11) not modeled

Casts  Ignite  and  Exhaust  on all nearby enemy champions.

DataValues: DamageReductionTOOLTIPONLY=0.35, SlowAmount=0.5, ExhaustDuration=3, Range=800, GrievousAmount=0.4, SightRadius=100, DotDuration=5, InverseDuration=0.2

Calculations: {7c50d74e}, DamagePerSecond, TooltipTrueDamageCalculation

## Frost Wraith (1039, silver, 16.2-16.11) not modeled

Autocast   Root  nearby enemies for 1.25 seconds every 6.5 seconds.  Enemies Rooted: @f2@

DataValues: Cooldown=6.5, RootDuration=1.25, Radius=450

Calculations: -

## Guilty Pleasure (1042, silver, 16.2-16.11) not modeled

Immobilizing  or  Grounding  enemy champions  restores @TotalHeal@ Health .  Total Healing Done: @f2@

DataValues: HealPercentage=0.015, SpellIDCD=5

Calculations: TotalHeal

## Keystone Conjurer (1050, gold, 16.2-16.11) not modeled

Gain the  Summon Aery  and  Arcane Comet  Keystone Runes.   Summon Aery : Your Attacks and Abilities send Aery to a target, damaging enemies or Shielding allies.  Arcane Comet : Damaging a champion with an Ability hurls a damaging comet at their location.  Damage Dealt: @f1@ Shields Generated: @f2@

DataValues: RechargeTime=20, DamageBase=10, DamageMax=40, APRatio=0.2, ADRatio=0.35, RechargeTimeMin=8, PercentRefund=0.2, DotPercentRefund=0.05, AoEPercentRefund=0.1, ShieldBase=30, ShieldMax=75, ShieldRatio=0.225, DamageAPRatio=0.1, DamageADRatio=0.15, ShieldRatioAD=0.35

Calculations: -

## Lightning Strikes (1052, gold, 16.2-16.11) not modeled

Gain  20% total Attack Speed .  At 1.75  Attacks per second , gain 40  magic damage  {{ Item_Keyword_OnHit }}.    Total Attack Speed  is calculated as a multiplier of your  Bonus Attack Speed    On-hit Magic Damage Dealt: @f1@

DataValues: OnHitDamage=40, TotalASValue=0.2, SlowResistValue=1, Breakpoint1=1.75

Calculations: -

## Perseverance (1064, gold, 16.2-16.11) not modeled

Gain  1000% base Health Regen , increased to  2000% base Health Regen  below  25% Health .  Total Healing Done: @f2@

DataValues: BaseRegen=10, AmpedRegen=20, AmpedHPThreshold=0.25

Calculations: -

## Quantum Computing (1066, prismatic, 16.2-16.11) not modeled

Every 30 seconds,  Autocast  a massive slash around you, dealing  @BaseDamageTotal@ physical damage . Enemies hit by the outer half are  Slowed  by 80% decaying over 2 seconds, and take an additional  @OuterEdgeTooltip@ max Health physical damage . You restore  80% champion damage dealt as Health .  Total Healing Done: @f2@

DataValues: AutoCastCooldown=30, BaseDamage=40, SlowDuration=2, ChargeDuration=0.75, SlowPercentage=80, OuterConeMaxHPDamage=0.1, ADRequiredFor1PercentDamage=35, ADRequiredTooltipOnly=0.00025, MonsterDamageReduction=50, OuterConeHealingRatio=80, MonsterHealingCap=0.1, BlastLength=650, ConeAngle=45, APRequiredFor1PercentDamage=60, BonusHPRequiredFor1PercentDamag=600, BADRatio=0.6, APRequiredTooltipOnly=0.00016, BonusHPRequiredTooltipOnly=1e-05

Calculations: BaseDamageTotal, OuterEdgeTooltip

## Repulsor (1069, silver, 16.2-16.11) not modeled

On dropping below 35% Health,  Knock Back  nearby enemies and  Slow  them for 90% for 1.5 seconds (25 seconds Cooldown or reset on death).

DataValues: KnockbackDistance=750, KnockbackRange=500, HealthThreshold=0.35, Cooldown=25, SlowAmount=0.9, SlowDuration=1.5

Calculations: -

## Restless Restoration (1070, gold, 16.2-16.11) not modeled

You restore  @HealCalcPer1000Units@ Health  per 1000 units distance traveled.

DataValues: HealthRatioPer1000Units=0.01

Calculations: HealCalcPer1000Units

## Slow Cooker (1075, prismatic, 16.2-16.11) not modeled

Every second, apply an infinitely stacking  Burn  to nearby enemy champions, dealing  @BleedDamageTooltip@ magic damage  per second for 3 seconds.  Damage Dealt: @f2@

DataValues: BleedDuration=3, Range=500

Calculations: {0a242b94}, BleedDamageTooltip

## The Brutalizer (1082, silver, 16.2-16.11) not modeled

Gain  20 Attack Damage , 10 Ability Haste, and  5 Lethality .

DataValues: AD=20, Lethality=5, AbilityHaste=10

Calculations: -

## Tormentor (1085, silver, 16.2-16.11) not modeled

Immobilizing  or  Grounding  enemy champions applies a  Burn , dealing  0.8% max Health magic damage  per second for 5 seconds. The  Burn  stacks infinitely.  Damage Dealt: @f2@

DataValues: PercentMaxHPDamagePer5Seconds=0.04, BleedDuration=5, SpellIDCD=5

Calculations: -

## Trueshot Prodigy (1086, prismatic, 16.2-16.11) not modeled

When you damage someone from over 700 units away, fire a  Trueshot Barrage , dealing  @Damage@ magic damage . 15s cooldown.  Total Damage Dealt to Champion: @f2@

DataValues: Cooldown=15, SnipeDistance=700, Delay=1

Calculations: Damage

## Twice Thrice (1107, gold, 16.2-16.11) not modeled

Every 3 attacks, your {{ Item_Keyword_OnHit }} effects trigger a second time.

DataValues: ProcMultiplier=1.5, ProcCadence=3

Calculations: -

## Self Destruct (1108, silver, 16.2-16.11) not modeled

Every 25 seconds, attach a bomb to yourself. After 5 seconds, it explodes, dealing 20% of the target's  max Health as true damage  and  Knocks Up  the target for 0.75 seconds.  Damage Dealt total: @f2@

DataValues: BombDelay=5, MaxHealthDamage=0.2, Radius=350, KnockupDuration=0.75, BaseCooldown=25

Calculations: -

## Holy Fire (1198, gold, 16.2-16.11) not modeled

Healing  or  Shielding  applies an infinitely stacking  Burn  to a nearby enemy, dealing up to  4% max Health magic damage  over 5 seconds (minimum 1%).  Damage scales with the relative size of the  heal  or  Shielding  to the  max Health  of the champion being aided.  Damage Dealt: @f2@

DataValues: Radius=650, BurnPercentMin=0.01, BurnDuration=5, Cooldown=1.5, BurnPercentMax=0.04

Calculations: BurnDamage, BurnDamageTooltip

## Orbital Laser (1208, prismatic, 16.2-16.2) not modeled

{{Kiwi_OrbitalLaser_Summary}}  Damage Dealt Total: @f2@

DataValues: DamagetoChampions=0.25, AOESize=550, CastRange=1000, TickRate=0.25, GroundDuration=3, LaserDelay=2.5, MinionMod=0.7

Calculations: DamagePerTick, TotalDamageOverTimeTooltip

## Fan The Hammer (1220, prismatic, 16.2-16.20) MODELED

When you Attack enemy champions, fire 5 missiles that each deal  @DamagePerBolt@ physical damage , increased up to 50% with distance traveled. Each cardinal direction has a 8 second Cooldown.  Each bolt can Critically Strike and applies On-Hits at 20% effectiveness.  Damage Dealt: @f2@

DataValues: Cooldown=8, AdditionalBolts=5, OnHitRatio=0.2, MaxDamageAmp=0.5, MaxDamageAmpDistance=750

Calculations: DamagePerBolt

## Slow And Steady (1250, gold, 16.2-16.11) not modeled

{{Kiwi_SlowAndSteady_Summary}}  Currently Gaining: @f1@  Attack Damage

DataValues: StaticRatio=0.625, ASMultiplier=100, BaseAD=25

Calculations: ADPerAS

## Cheating (1313, gold, 16.2-16.11) not modeled

Press Recall to return to base, buy items, and acquire augments.

DataValues: -

Calculations: -

## Wind Beneath Blade (1316, silver, 16.2-16.11) not modeled

Gain  @MSFromBasePen@ Movement Speed  from flat  %i:scaleAPen%Armor Penetration  and  %i:scaleMPen%Magic Penetration . Gain  5 Movement Speed  every 5% of your percent  %i:scaleAPen%Armor Penetration  and  %i:scaleMPen%Magic Penetration   Gain  @f2@ Movement Speed .

DataValues: FlatPenConversion=1.5, PercentPenConversion=5, MaxLevel=1

Calculations: MSFromBasePen

## Upgrade Cutlass (1317, silver, 16.2-16.2) not modeled

Reduce  Spectral Cutlass  and  Lifeline's  cooldown to 30s. When active, gain 25% damage amplification.

DataValues: DamageAmp=0.25, UpgradeCD=30

Calculations: -

## Gash (1321, prismatic, 16.2-16.11) not modeled

Gain 50%  Attack Speed . Attacks apply  {{ Item_Melee_Ranged_Split_Dynamic }} true damage  {{ Item_Keyword_OnHit }}.  Total Damage Dealt to Champions: @f1@

DataValues: MeleeOnHitARRatio=0.35, RangedOnHitARRatio=0.3, AS=0.5

Calculations: MeleeItemCalcValue, RangedItemCalcValue, ChampRange, {792cf56b}, {06387172}

## Adamant (1327, silver, 16.2-16.11) not modeled

Each time you  Immobilize  or  Ground  an enemy, gain @ResistsPerLevel@  Armor  and  Magic Resist  for 10 seconds (up to 10 stacks).

DataValues: Resists=10, SpellIDCD=5, MaxStacks=10, AugDuration=10, MaxLevel=2

Calculations: ResistsPerLevel

## ReEnergize (1330, silver, 16.2-16.11) not modeled

Your  Energized Attack  charges are fully refunded if the target is not the same as your previous.  Energized Attacks  deal an additional magic damage equal to  10% target current Health .  Charges Refunded: @f1@

DataValues: TargetCurrentHealthRatio=0.1

Calculations: -

## Snowball Upgrade (1334, gold, 16.2-16.11) not modeled

Gain 50 Ability Haste on your Snowball.  Hitting a target creates an area that  Slows  enemies by @TotalSlowAmount@ and deals  @TotalDamagePerSecond@ magic damage  per second for 2 seconds (total  @TotalDamage@ magic damage ).

DataValues: AbilityHaste=50, BaseDamagePerSecond=100, BaseDuration=2, BaseSlowAmount=0.5, APRatioPerSecond=0.6, TicksPerSecond=4, CastDelay=0.25, SlowPer100AP=0.0006, BonusADRatio=1

Calculations: TotalDamagePerSecond, TotalSlowAmount, TotalDamage, BaseDamage

## Upgrade Hubris (1338, gold, 16.2-16.11) not modeled

On takedown, Hubris  restores 2.5% of your max Health plus 0.5% of your missing Health  and grants  10 plus 5 Movement Speed  for the buff duration, both scaling with your stacks.  Gain  +%i:goldCoins% 250 Gold.

DataValues: LethalityPerStack=1, MaxHealthRestored=0.025, MissingHealthStackAmount=0.005, MSBase=10, MSBonusPerStack=5, InstantGoldGain=250, MaxLevel=1

Calculations: -

## Laser Heal (1339, prismatic, 16.2-16.11) not modeled

Cast a laser for 2.5 seconds that heals allies for  @TotalHeal@ health , and deals  @TotalDamage@ magic damage  to enemies and  Slows  them for 20%.  Damage Dealt: @f1@ Total Healing Done: @f2@

DataValues: DegreesPerSec=40, BeamWidth=215, APRatio=0.5, HealAPRatio=0.7, bHealthRatio=0.5, MoveSpeedMod=0.2

Calculations: TotalDamage, TotalHeal

## Upgrade Mikael's Blessing (1340, prismatic, 16.2-16.11) not modeled

Gain Mikael's Blessing. Reduce Mikael's Blessing Cooldown to 45 seconds.  On Mikael's Blessing activate, unleashes a wave to nearby ally champions, cleansing  Disabling  and  Immobilizing  effects, restoring  @HealCalc@ Health , and granting 65% Tenacity for 3 seconds.

DataValues: TenacityDuration=3, TenacityAmount=0.65, HealFXDelay=0.1, Cooldown=45, HealAPRatio=0.5, Gold=1000

Calculations: HealCalc

## Hat on a Hat (1341, silver, 16.2-16.11) not modeled

Headwear items and hats give  15 Ability Power  and  8 Magic Resist . Cappa Juice gives  8 Ability Power  and  4 Magic Resist .  Your headwear items and hats are currently granting: @f1.1@ Ability Power @f2.1@ Magic Resist

DataValues: HatAPAdd=15, HatMRAdd=8, CapAPAdd=8, CapMRAdd=4

Calculations: -

## Snowball Roulette (1342, gold, 16.2-16.11) not modeled

Gain 100 Ability Haste on  Snowball . Hitting an enemy casts a random beneficial Summoner Spell on you and a harmful one on them. Following up recast the beneficial one on yourself.   If you don't have one, gain a  Snowball .

DataValues: AbilityHaste=100

Calculations: -

## Spiritual Purification (1345, gold, 16.2-16.20) MODELED

Takedowns create an explosion that deals damage to nearby enemies equal to 15% of their  current health  and leave a slowing area. Enemies within are  slowed  by 60% for 1.5 seconds.

DataValues: SlowAmount=0.6, SlowDuration=1.5, AoERadius=500, PercentCurrentHealthDamage=0.15

Calculations: -

## Vampirism (1346, gold, 16.2-16.11) not modeled

You cannot be healed by allies or gain  Health Regen . Gain  25%  Omnivamp.

DataValues: OmniVamp=0.25

Calculations: -

## Critical Missile (1356, gold, 16.5-16.20) MODELED

When you  Crit , fire 1 plus @AdditionalMis@ missiles that deal  @Damage@ magic damage  each.   Gain  %i:scaleCrit% 25% Crit chance .

DataValues: ADRatio=0.07, CrtiChance=0.25, AdditionalMisDivision=2, APRatio=0.1, Cooldown=4, MaxLevel=1

Calculations: Damage, AdditionalMis

## I'm a Baby Kitty Where is Mama (1372, prismatic, 16.2-16.11) not modeled

Standing next to an ally marks them as your mama.  Gain  37.5% Movement Speed  when moving towards Mama. Gain  75% Movement Speed  and  @BonusHSP@   Heal  and  Shield  Power when close to your mama.

DataValues: MamaRadius=400, FLATBonusHSP=0.5, MamaBonusPercentMS=0.75, HuntPercentMS=0.375, HuntRadius=1500

Calculations: BonusHSP

## Red Envelopes (1391, gold, 16.3-16.11) not modeled

Red Envelopes  appear randomly around you every @TimeBetweenEnvelopes@ seconds. Picking them up gives you between  @EnvelopeValueMin@  and  @EnvelopeValueMax@  Gold, plus  100 Move Speed  for 3 seconds.  You have opened  @f1@   Red Envelopes  and received  @f2@  Gold from them.  Additional Stats Gained: %i:scaleAH%  Ability Haste : @f5@ %i:scaleMS%  Move Speed : @f10@ %i:scaleAD%  Attack Damage : @f3@ %i:scaleAP%  Ability Power : @f4@ %i:scaleArmor%  Armor : @f6@ %i:scaleMR%  Magic Resistance : @f7@ %i:scaleHealth%  Health : @f8@ %i:scaleAS%  Attack Speed : @f9*100@% %i:scaleAPen%  Lethality : @f11@ %i:scaleMPen%  Magic Penetration : @f12@

DataValues: BuffDuration=3, MSBuff=100, ADAP=5, AH=5, ARMR=5, HP=50, AS=0.1, MS=5, LethalityMpen=5

Calculations: TimeBetweenEnvelopes, EnvelopeValueMin, EnvelopeValueMax

## Cerberus (1397, prismatic, 16.2-16.11) not modeled

Gain the  Hail of Blades  and  Press the Attack  Keystone Runes.   Hail of Blades  - Your first 3 Attacks have massively increased  Attack Speed .   Press the Attack  - Hitting 3 Attacks against the same enemy deals a burst of damage and increases your damage until you leave combat.

DataValues: Cooldown=6, MinDamage=120, MaxDamage=360, BonusADRatio=0.4, APRatio=0.3, HitsRequired=3, TimeBetweenHits=4, AmpPotencyMaxSelf=0.15, AmpPotencyMaxOthers=0.15, AmpPotencyStartSelf=0.15, AmpPotencyStartOthers=0.15, AmpDuration=5, OutOfCombatTimer=5, BonusPercentDamage=0.15, NumHits=3, Duration=3, ASBoostMin=1.4, ASBoostMax=1.4, ASBoostRanged=0.8

Calculations: -

## Final City Transit (1400, gold, 16.3-16.11) not modeled

When you die, launch a train towards your killer, dealing  @Damage@ physical damage  to enemies it hits. The train does not stop.  Your locomotive has dealt a total of  @f2@  damage to  @f1@  enemy champions. It has "accidentally" killed  @f3@ .

DataValues: -

Calculations: Damage

## Speed Demon (1405, silver, 16.3-16.11) not modeled

Gain  200 Movement Speed  when damaging an enemy champion with an Ability, decaying over 0.75 seconds.

DataValues: SpeedPerHit=200, SpeedDuration=0.75, MaxLevel=2

Calculations: -

## Grandma's Chili Oil (1406, gold, 16.3-16.11) not modeled

Basic attacks and ability hits against enemies inflicts them with a Burn that deals  @FireStarterDamage@ magic damage  for 3 seconds. Applying a  Burn  drops a  Chili Oil  pool nearby for 5 seconds.  Chili Oil  restores  @HealPerSecond@ Health  and  Burns  enemies for  @CurrentEnemyBlazeBurnPerSecond@ magic damage  per second.     Chili Oil  effects become stronger for each  Burn  you apply.  Burn  damage equals to 150 plus 50 per Burn source, up to 10 sources.

DataValues: GroundDuration=5, BaseFireDamagePerSecond=150, FireDamagePerBurn=50, MSDuration=0.75, Cooldown=3, AoESizePerAdditionalStack=40, AOESize=175, MaxRadiusBurnCount=6, MinThrowDistance=300, MaxThrowDistance=700, SparkMaxAngle=50, SparkDistanceAway=525, PerAdditionalFireVampBonus=0.025, PerAdditionalStackMSBoost=0.04, MaxRadius=1000, AdaptiveForce=85, FireStarterCD=5, FireStarterDuration=3, MaxBurnCount=10, PerAdditionalFireHealBonus=25

Calculations: CurrentEnemyBlazeBurnPerSecond, FireStarterDamage, HealPerSecond

## Poro Blaster (1409, gold, 16.3-16.11) not modeled

You gather Poros over time. Damaging an enemy fires all Poros at them, each dealing target's  3% max Health true damage . If you have 5 Poros, they will  Knock Back  once.

DataValues: MaxHealthRatio=0.03, SpawnFrequency_Seconds=3.5, KnockbackDistance=100, KnockbackDuration=0.5

Calculations: -

## Upgrade Thornmail (1411, silver, 16.3-16.11) not modeled

After @ThornshieldCooldown@ seconds out of combat, your Thornmail or Bramble Vest generates a shell that reflects @ThornShieldDamage@ damage from Attacks.

DataValues: UpgradedGrievousAmount=0.8, AdditionalArmor=25, PeriodicDamageReduction=0.25

Calculations: ThornShieldDamage, ThornshieldCooldown

## Droppybara (1414, prismatic, 16.3-16.11) not modeled

After 2 seconds, a Capybara lands on the ground, dealing  30% max Health true damage .

DataValues: DamagetoChampions=0.3, AOESize=650, CastRange=1000, TickRate=0.25, GroundDuration=3, LaserDelay=2, MinionMod=0.7, SlowAmount=0.45

Calculations: DamagePerTick, TotalDamageOverTimeTooltip

## Crack Open That Egg (1418, silver, 16.3-16.11) not modeled

When a  shield , protecting you, expires or breaks create an explosion dealing 100% of that  shield's Max Health  as  magic damage .  Damage Dealt: @f1.0@

DataValues: HealMultiplier=1, Cooldown=0, DamageMultiplier=1, MaxLevel=2

Calculations: -

## Heads Up Cupcake! (2001, prismatic, 16.3-16.11) not modeled

Periodically a  Cupcake  will fly across the bridge. Grab the  Cupcake  to gain  50 %i:goldCoins% Gold . The  Cupcake  also restores  @Calc_Heal_Flat@ + @Calc_Heal@ missing Health  for you and nearby allies, but you are  Slowed by @Calc_Slow@  for 0.5 seconds.  Every  1000 Health  your  Cupcake   heals  grants you  150 %i:goldCoins% Gold .   Total Health Gained: @f1.0@ Gold Earned: @f2.0@

DataValues: Slow_Duration=0.5, Radius=300, Gold_Healing_Interval=1000, Gold=150, Catch_Gold=50, Distance_Outlier_Threshold=4500

Calculations: Calc_Heal, Calc_Slow, Calc_Heal_Flat

## Void Rift (2002, prismatic, 16.3-16.11) not modeled

Damaging enemies with an Ability creates a Void scar for 6 seconds. If another Void scar is created nearby, both are consumed to create a rift between them, dealing  @Calc_Damage@ magic damage  to enemies inside and  Slowing by @Calc_Slow_Amount@ , decaying over 1 second. (0.75 second cooldown)   Damage Dealt: @f1.0@

DataValues: Cast_Delay=0.6, Detection_Range=1250, Lifetime=6, Slow_Duration=1, Cooldown=0.75

Calculations: Calc_Damage, Calc_Slow_Amount

## Bounce of the Poro King (2003, prismatic, 16.3-16.11) not modeled

Gain  Bounce of the Poro King !   Bounce of the Poro King : For 3 seconds, transform into the Poro King! You are now Unstoppable and Ghosted. Gain @Calc_Damage_Reduction@ damage reduction and  @Calc_MoveSpeed@ Movement Speed , but become Silenced and unable to Attack.  Additionally, bounce every 1 second, dealing  @Calc_Damage@ physical damage  and  Knock Back  nearby enemy champions on landing.   The Poro King cannot  Knock Back  the same enemy more than once per cast.  Damage Prevented: @f1.0@ Damage Dealt: @f2.0@ Enemies Bounced: @f3.0@

DataValues: Poro_Augment_Amp=1, Buff_Duration=3, MaxLevel=1, MSAmp=0.25, DRAmount=0.7

Calculations: Calc_MoveSpeed, Calc_Damage, Calc_Damage_Reduction

## Dropkick (2006, prismatic, 16.3-16.20) MODELED

Your Attacks and Abilities execute enemy champions below  @Calc_Execute_Threshold@ max Health ,  restoring @Calc_Heal@ Health  and  Knocking Back  the target.  Upon colliding with an enemy or terrain or reaching their terminus,  Knocked Back  enemies will explode dealing  @Calc_Damage@ magic damage  to nearby enemies.   These explosions can chain.  Enemies Dropkicked: @f3.0@ Total Health Gained: @f2.0@ Damage Dealt: @f1.0@

DataValues: -

Calculations: Calc_Execute_Threshold, Calc_Damage, Calc_Heal

## Devil on Your Shoulder (2007, prismatic, 16.3-16.11) not modeled

You've forged a pact with the Little Devil himself. He  drains @Calc_Drain_Per_Second_Non_Combat@ of your current Health per second, increased to @Calc_Drain_Per_Second@ if there are nearby enemies .  In return, he amplifies your Attacks and Abilities to deal an additional  @Calc_Damage_Amp@ true damage , which cause a  Life Remnant  to appear nearby for 5 seconds.  Absorbing a  Life Remnant   heals you for @Calc_Remnant_Healing@  and grants you  @Calc_Move_Speed@ Movement Speed  for 1 second.   Health Drained: @f1.0@ Damage Dealt: @f2.0@ Remnants Acquired: @f4.0@ Health Restored: @f5.0@ Periodic damage has a 1.5 second cooldown

DataValues: Amp_Duration=8, Amp=2, Remnant_Duration=5, Move_Speed_Duration=1, Detection_Radius=1000, Remnant_Spawn_Cooldown=0.75, DotDamageCooldown=1.5, BaseDamageAmp=0.2, BaseDamageReduction=0.2, MaxLevel=3, MSAmp=0.15

Calculations: Calc_Drain_Per_Second, Calc_Drain_Per_Second_Non_Combat, Calc_Damage_Amp, Calc_Damage_Reduction, Calc_Remnant_Healing, Calc_Move_Speed

## Weighted Popoffs (2008, silver, 16.3-16.11) not modeled

Striking enemy champions with Abilities grants you stacks of  Popoff  (max: 6) for 6 seconds.  Each stack of  Popoff  lowers your non-Ultimate Ability Cooldowns to @Calc_Cooldown_Acceleration@, increased to @Calc_Cooldown_Acceleration_Maximum@ at 6 stacks.   Cooldown Time Accelerated: @f1.1@

DataValues: Stacks_Max=6, Stack_Duration=6, MaxLevel=2, ReductionAmount=0.025, Cooldown=5

Calculations: Calc_Cooldown_Acceleration, Calc_Heal_Min, Calc_Heal_Max, Calc_Cooldown_Acceleration_Maximum

## Crit 'n Cast (2024, silver, 16.3-16.20) MODELED

Gain @f1@ Ability Haste (40%%i:scaleCrit%).

DataValues: CritToHasteConversion=0.4, MaxLevel=2

Calculations: {b75add86}

## DropBear (2031, prismatic, 16.12-16.20) not modeled

On Death, summon Tibbers, dealing  @AOEDamage@ Magic Damage  to all enemies around you,  Stunning  them for  0.5  seconds. Tibbers then chases your Killer.   Tibbers also has all of your Augments.

DataValues: FlatPenConversion=2, PercentPenConversion=5, StunDuration=0.5, MSModifier=-350

Calculations: {19ad35ce}, AoEDamage, TibbersHealth, {3e5305d0}, AADamage, AttackSpeed, MoveSpeed

## Shark Tempest (2034, gold, 16.12-16.22) not modeled

Sharks  circle your Snowball,  slowing  and dealing  @BaseDamageTotal@ magic damage  to enemies they pass through. If your Snowball hits a Champion, the Sharks attach to them and create a  Shark Tempest , which deals  @AttachedDamagePerSecond@ magic damage  per second and  Slows nearby enemies by 40% for 3 seconds .

DataValues: Range=300, AttachedAOESize=425, SlowDuration=1.5, AttachedSlowDuration=3, SlowStrengthTT=0.4, SlowStrength=-0.4, AttachDuration=3

Calculations: BaseDamageTotal, AttachedDamagePerSecond

## Hide on Bush (2042, gold, 16.12-16.20) not modeled

Entering  Brush  grants  Brush Power  for 2 seconds. While  Brush Power  is active, you deal 20% more damage.  Damage done:  @f1@    Staying in Brush refreshes Brush Power.

DataValues: DamageAmplification=0.2, BuffDuration=2

Calculations: -

## Poro Stampede (2046, prismatic, 16.12-16.20) not modeled

Poro Snax appear around you every  @TimeBetweenSnax@  seconds. Feeding  Poros  gives you stacks of  Poro Love . At  5  stacks, unlock the  Poro Charge  Summoner Spell. Feeding more  Poros  increases how many waves you launch.   Poro Charge : Launch waves of  Poros  that deal  @Damage@ physical damage  to enemy champions.   You currently launch  @f1@  waves of  Poros .    Poros can only hit a single enemy, and only the first wave knocks enemies up.    "Oho! Look how charming they are!" — Poro Herder

DataValues: WaveRequirement1=5, WaveRequirement2=12, WaveRequirement3=20, WaveRequirement4=30, WaveRequirement5=44, WaveRequirement6=63, WaveRequirement7=90, WaveRequirement8=129, WaveRequirement9=187, WaveRequirement10=275, SlowStrength=0.85, SlowDuration=2, MinionDamagePercent=0.15, DamageReductionIfAlreadyHit=0.5

Calculations: Damage, TimeBetweenSnax

## Dimension Shift (2063, prismatic, 16.12-16.20) not modeled

Gain the Summoner Spell  When the Darkness Comes .   When the Darkness Comes : Launch a brilliant light at a position. When it lands, every living unit within the area will be sent to a different Realm for  8  seconds.  While you are in this Realm, you gain: %i:scaleHealth%  @HealthIncrease@ Health  %i:scaleAP%  @APIncrease@ Ability Power  %i:scaleAD%  @ADIncrease@ Attack Damage  %i:scaleSize%  @SelfScaleIncrease@ Size    All units can move and act freely in that Realm but cannot target objectives such as Turrets or Inhibitors.    "Follow your Light..." — A Lost Soul

DataValues: DimensionDuration=8, AOESize=500

Calculations: APIncrease, ADIncrease, HealthIncrease, SelfScaleIncrease

## Our Healing (2082, gold, 16.12-16.20) not modeled

{{Kiwi_Augment_Equilibrium_Summary}}

DataValues: AllyHealingRatio=0.15, EnemyHealingRatio=0.3

Calculations: -

## Yowch, My Coins! (2089, gold, 16.12-16.20) not modeled

On takedown, enemy champions drop @Calc_Max_Coins_To_Drop@ coins nearby, which you and your allies can collect. Each is worth  15 gold .   Out of @f5@ total Coins dropped from @f6@ voluntary donors, your team has gained @f3@ Gold, with @f4@ Gold picked by yourself.

DataValues: GoldPerCoin=15, AmountOfCoins=1, CoinDuration=10, CoinMovementDistance=500

Calculations: Calc_Max_Coins_To_Drop

## High Roller (2095, prismatic, 16.12-16.20) not modeled

Nearby enemies have a chance to drop Stat Anvils on death.

DataValues: SpawnRadius_Inner=200, SpawnRadius_Outer=300, AnvilLife=5000, SilverThreshold=65, GoldThreshold=90, AnvilTrackerRate=0.5, AnvilTrackerRate_SummonUnit=0.25

Calculations: -

## Support Main (2108, silver, 16.13-16.21) not modeled

QUEST:   Heal  allied champions for @QuestRequirement@ health.   REWARD:  Any healing you provide now also Heals Over Time for 25% of the initial heal over 3 seconds.  Healing Done: @QuestProgress@ / @QuestRequirement@

DataValues: HealPercent=25, HealDuration=3

Calculations: -

## Ult Bot (2118, prismatic, 16.12-16.20) MODELED

Your  Ability Haste  only applies to your  Ultimate , but is 50% more effective. Gain  100 Ability Haste .

DataValues: Haste=100, BasicHaste=0.5

Calculations: -

## Combusting Interest (2128, gold, 16.12-16.20) not modeled

Burn and damage-over-time on champions generate  @GoldPerProc@ + 0.75% of damage dealt as Gold .  Gold Generated:  @f1@

DataValues: PercentGoldFromDamage=0.0075

Calculations: GoldPerProc

## Surge Field (2134, prismatic, 16.12-16.22) MODELED

On ultimate cast, spawn a  Zone  around you. While in it, gain  50 Ability Haste ,  40% Movement Speed , and fire missiles that deal  20% of damage dealt  to enemies.  The  Zone  follows you the first time you leave it and expires after a short duration the second time you do so.  Missile Damage: @f1@

DataValues: Buff_Duration=6, Radius=300, MissileDamagePercent=0.2, ZoneMovementSpeed=0.4, ZoneAbilityHaste=50, MaxLevel=1

Calculations: -

## Pat On The Back (2137, gold, 16.13-16.22) not modeled

Allies encourage you when you walk past them, granting you  @Calc_Shield@ Shield  and  @Calc_MS@ Movement Speed  for 3 seconds. This effect can stack.   Each ally has a @Calc_Per_Target_Cooldown@ cooldown before they can pat you on the back again.  Encouragements Received: @f1.0@

DataValues: Trigger_Radius=200, Buff_Duration=3

Calculations: Calc_Per_Target_Cooldown, Calc_Shield, Calc_MS

## Double Strike (2148, silver, 16.12-16.21) not modeled

{{SpellName}} applies {{ Item_Keyword_OnHit }} effects an additional time.

DataValues: -

Calculations: -
