// All-champion ARAM Mayhem simulator: a generic champion model built from
// parsed game data (data/champions.json), shared items and augments, and a
// build optimizer. Same fight scenario, enemy pool and RNG as the Yunara sim.
#pragma once

#include <algorithm>
#include <array>
#include <cstdint>
#include <functional>
#include <map>
#include <string>
#include <string_view>
#include <vector>

// Native builds and the threaded browser build (mayhem_sim_mt.js, Emscripten -pthread) play fights on several threads;
// the plain browser build plays them one after another. Results are the same either way.
#if !defined(__EMSCRIPTEN__) || defined(__EMSCRIPTEN_PTHREADS__)
#define MAYHEM_THREADS 1
#else
#define MAYHEM_THREADS 0
#endif

#include "json.hpp"
#include "minions.hpp"
#include "sim.hpp"

namespace mayhem {

using yunara::EnemyProfile;
using yunara::Scenario;

// Flat numeric properties: stats and effect parameters by name.
// Keys compare without building a std::string (std::less<>), so get(bag, "key") costs no allocation.
using Bag = std::map<std::string, double, std::less<>>;
double get(const Bag& b, std::string_view key, double fallback = 0.0);

enum class DamageType { Physical, Magic, True };
enum class HitTarget { Flat, MaxHp, CurrentHp, MissingHp };
enum class Area { Single, Line, Aoe };

struct Hit {
    DamageType type = DamageType::Magic;
    HitTarget target = HitTarget::Flat;
    bool perSecond = false;
    double over = 0;      // seconds a lumped damage-over-time hit spreads its ticks over ("over 4 seconds"), 0 if not
    double weight = 1.0;  // how much of this tooltip number counts per cast
    // Share of the hit dealt as true damage instead of its type (Gwen Q's centre, Camille's
    // Q recast), plus this much per champion level, capped at all of it.
    double trueShare = 0, trueSharePerLevel = 0;
    std::string calc;
    std::string whileSlots;  // lands only while one of these slots' casts lasts (Zed's shadow shuriken: W or R)
    Bag scaling;          // const, ap, bonus_ad, bonus_hp, bonus_armor, bonus_mr, as, crit, lethality
    Bag stackAdds;        // the part of scaling that is permanent stacks assumed at level 18 (Nasus Q): Stackosaurus Rex
    std::vector<Bag> byRank;  // scaling at each rank (index rank - 1) for fights with a skill order (Library::setSkillOrder)
};

// Where an ability reaches and what it covers on the ground, in game units
// (data/champions.json "geometry", read from the game's aiming indicators).
enum class Shape { Single, Line, Circle, Cone };
enum class Move { None, Dash, Blink };
struct Geometry {
    Shape shape = Shape::Single;
    double range = 0;      // how far from the caster it can be aimed (0 with onSelf: centred on the caster)
    double radius = 0;     // circle radius
    double width = 0;      // line width
    double angle = 0;      // cone angle, degrees
    double speed = 0;      // missile speed; 0 lands at once
    bool onSelf = false;   // centred on the caster
    bool selfBuff = false; // no area of its own: its damage lands through the champion's attacks
    bool stops = false;    // a line that stops at the first champion it hits
    bool missileStops = false;  // game data: its missile ends on the first unit it hits (used with minion waves)
    Move move = Move::None;
};

// Who can target or hit a unit while an ability's state lasts (data/targetability.json, built by
// tools/build_targetability.py from the League wiki's rules and the champion bins). Untargetable: nothing new can
// target or hit it, damage over time goes on, and targeted missiles already flying at it are destroyed unless
// keepsMissiles. Stasis: untargetable and invulnerable, and it can't act. Invulnerable: no damage, but still a target.
// Invisible: attacks and targeted spells can't be started on it, skillshots and areas still hit it. Camouflage: as
// invisible, except to enemy champions within detect.
enum class VeilKind { None, Untargetable, Stasis, Invulnerable, Invisible, Camouflage };
struct Veil {
    VeilKind kind = VeilKind::None;
    double duration = 0;
    bool fromCc = false;        // lasts as long as the ability's crowd control (Poppy R's knockback)
    double delay = 0;           // seconds from its start point until it's on (Taric R's star, Rengar R's fade)
    bool castStart = false;     // counts from the start of the cast time, else from when the cast is done
    bool acts = true;           // false: no attacks or casts while it lasts
    bool onHit = false;         // on the enemies the ability hits, not the caster
    bool keepsMissiles = false; // targeted missiles already flying at it still land
    enum class Use { Cast, Low, LowSelf } use = Use::Cast;  // Low: held for the low-Health press (like Zhonya's);
                                                            // LowSelf: also self-cast for it at that press if ready
    double detect = 0;          // camouflage: seen by enemy champions this close
    bool breaksAtStart = true;  // stealth: an attack breaks it at the start of its wind-up (else at the end)
    std::string keep;           // stealth: slots whose casts don't break it
    double regain = 0;          // stealth that comes back this long after the last attack or cast...
    double window = 0;          // ...while this window from the cast lasts (or, with during, the window it needs)
    char during = 0;            // only when cast within window seconds of this slot's cast (Vayne: Tumble in Final Hour)
    bool zone = false;          // only while standing in the line the cast drew (Viego's Mist)
    double inside = 0;          // untargetable only to enemies farther than this from you (Gwen's Mist)
    bool on() const { return kind != VeilKind::None; }
    bool stealth() const { return kind == VeilKind::Invisible || kind == VeilKind::Camouflage; }
    bool untargetable() const { return kind == VeilKind::Untargetable || kind == VeilKind::Stasis; }
    bool invulnerable() const { return kind == VeilKind::Invulnerable || kind == VeilKind::Stasis; }
};

struct Ability {
    char slot = 'Q';
    std::string name;
    double cooldown = 10, castTime = 0.25, duration = 0;
    int rank = 0;                         // its rank at level 18 (5, ultimates 3; data rank)
    std::vector<double> cooldownByRank;   // cooldown at each rank (index rank - 1), when the spell's own changes with rank
    int ammo = 1;               // charges it stores (the game's mMaxAmmo); cooldown is then the recharge per charge
    double ammoGap = 0;         // seconds between two stored charges (the game's lockout cooldown)
    double lock = 0;            // seconds a channel keeps the caster busy after it fires
    double castFromAttack = 0;  // > 0: the cast time is this share of the attack wind-up
    bool attackReset = false;   // the next attack can start as soon as it's cast
    bool createsTerrain = false;  // the game's Trait_CreateTerrain: raises terrain (Terrain'd goes on it)
    bool attackBuffDuration = false;  // the game's Trait_AttackBuff_Duration: attacks empowered for a while (Pin Cushion)
    double noCritFlat = 0;            // flat damage per cast its crits don't multiply (Yasuo's Q: only the AD part crits)
    bool needsAirborne = false;       // cast only on an airborne (knocked-up) target (Yasuo's Last Breath)
    double needsHit = 0;              // > 0: hits only enemies you damaged within this many seconds (Kennen's W on Mark of the Storm)
    int ccEvery = 1;                  // its crowd control only on every this many casts (Yasuo's and Yone's third Q)
    int castEveryAttacks = 0;         // > 0: every this many basic attacks one is this ability's cast (Zeri Q woven with passive attacks)
    bool nailOnly = false;            // kept only for Pin Cushion (no other modelled effect): never cast without it
    bool terrainOnly = false;         // a wall with no other modelled effect (Anivia W): cast only for Terrain'd
    // Crowd control it puts on enemies it hits: stun, root, knockup, slow... ("" for none).
    std::string cc;
    double ccDuration = 0, ccSlow = 0;
    Bag shield;                // a shield on yourself when cast (its scaling), and how long it lasts
    double shieldDuration = 0;
    double cost = 0;           // mana or energy per cast
    Bag heal;                  // Health restored to yourself when cast (its scaling)
    Bag minionHit;             // its damage to a minion when the game sets one apart (spell calc MinionDamage: Irelia Q)
    double killStacksUnit = 0, killStacksLarge = 0;  // stacks per minion / large minion it kills (Nasus Q BasicStacks/BigStacks)
    // Heals read from the tooltip's <healing> text: a share of the damage this cast deals (Fiddlesticks W,
    // Warwick Q), a share of your missing Health (Darius Q, Gangplank W), once per cast or per champion hit up to
    // healMissingMax hits (healOnHit: the flat heal too needs a hit), and a heal over time (Dr. Mundo R).
    Bag healDealt;
    bool healOfListed = false;  // the share is of the damage before resists, not what was dealt
    double healMissing = 0;
    int healMissingMax = 0;
    bool healOnHit = false;
    Bag healOver;
    double healOverDuration = 0;
    double healDuration = 0;  // heal_duration: the flat heal is restored over these seconds (Soraka Q, Janna R; 5v5 only)
    bool healWhenHurt = false;  // a heal-only cast held until you are missing at least what it restores
    Area area = Area::Single;
    Geometry geo;
    bool aura = false;  // per-second damage on a toggle or very short cooldown: always on
    bool toggle = false; // switched on while enemies are in reach (Singed Q, Karthus E, Amumu W)
    double uptime = 0;   // an on-hit buff lasting this long each cooldown (Kog'Maw W, 8 s): its hits count for that share
    bool lockCasts = false;  // its lock holds your attacks only: other abilities can be cast meanwhile (Vladimir E's charge)
    int marks = 1;       // Mark of the Storm marks one cast puts on each enemy hit (Kennen R: 6 bolts)
    bool minionStacks = false;  // its stacks can be built on minions before the fight (stacks_from_minions; model key prefight_stacks)
    bool once = false;   // cast once a fight (Quinn R: flown in out of combat before the fight)
    bool takedownCast = false;  // its active needs a takedown first (Bel'Veth R's Void Coral): cast as the takedown happens
    // A placed toggle (Anivia R): the area stays where it was put, deals placedForming of its damage while it
    // forms (placedForm seconds) and placedFormed after; it ends when no enemy has been in it for a second, you
    // are hard crowd controlled, walk beyond placedTether, or can't pay placedDrain mana a second, and its
    // cooldown starts then.
    bool placed = false;
    double placedForm = 0, placedForming = 1, placedFormed = 1, placedTether = 1e9, placedDrain = 0;
    double trail = 0;    // > 0: an aura that also lingers this long where you walked (Singed Q's cloud)
    double linger = 0;   // > 0: an aura's damage keeps ticking this long after a target leaves it (poison)
    int onhitEvery = 0; // > 0: a passive that procs on every Nth attack instead of a cast
    int casts = 1;      // casts per cooldown, each granting after-ability passive charges (Riven Q: 3)
    // A chain: with recastGap set, the casts are separate (Riven Q: League wiki, 0.3125 s apart within 4 s of
    // the one before), each dealing its share of the hits; crowd control comes on the last; the cooldown starts
    // after the last cast or when the window runs out.
    double recastGap = 0, recastWindow = 0;
    int afterAttacks = 0; // > 0: cast only once this many attacks have hit the target since its last cast (stacks to build: Twitch E)
    std::string perStackCalc;
    // Per-stack hit count: the hit counts (stacks, capped at perStackMax when > 0) + perStackOffset times (Kalista's Rend
    // -1: spears beyond the first; Gwen's Snip Snip! +1: one snip plus one per Snippy stack, at most 4).
    int perStackOffset = -1, perStackMax = 0;
    // perStackShare > 0: the hit is worth 1 + perStackShare x stacks (capped at perStackMax) instead of a count (Darius R:
    // +20% per Hemorrhage stack). perStackFromHits > 0: the stacks are the target's own, from your attacks and ability
    // hits on it, each lasting this many seconds and refreshed by the next (Hemorrhage), not used up by the cast.
    double perStackShare = 0, perStackFromHits = 0;
    // Self stacks an ability builds when it hits (Hecarim's Rampage): up to selfStackMax, lasting selfStackDuration
    // (refreshed on hit); each cuts the base cooldown by selfStackCd seconds and adds selfStackDmg (+ selfStackDmgBonusAd
    // per bonus AD) to its damage. Fights start at 0.
    int selfStackMax = 0;
    double selfStackDuration = 0, selfStackCd = 0, selfStackDmg = 0, selfStackDmgBonusAd = 0;
    // passivePerHit: the champion's ability-triggered passive goes off once per damage instance of the cast on the main
    // target (each per-stack hit counting as many times as it lands: Gwen's Snip Snip! snips), not once a cast.
    bool passivePerHit = false;
    int perStackCashout = 0;  // per-stack ability: also cast at this many stacks without a kill (0: only when it kills)  // this hit counts once per stack beyond the first: the attacks on the target since the last cast (Kalista's Rend spears)
    double ramp = 0;    // on-hit passives: each proc on the same target adds a stack that multiplies the damage,
                        // lost after this many seconds without a hit (Bel'Veth R)
    bool noHaste = false;
    bool refundOnly = false;
    // Its cooldown comes back when the target it hits dies, minions included (Irelia Q; model key kill_reset), and
    // its dash moves at dashSpeedBonus + your move speed (spell value DashSpeedBonus). README "Minion waves".
    bool killReset = false;
    double dashSpeedBonus = 0;
    bool crits = false;       // can already critically strike (League wiki): Jeweled Gauntlet/Bracelet add nothing (wiki notes)
    bool spinning = false;    // a spinning ability (Spin To Win: more damage and haste)  // no effect of its own; cast only to feed Archmage refunds (Ashe E)
    bool appliesOnHit = false;
    double onHitEff = 1.0;     // the on-hit effectiveness it applies them at (Urgot W: 50%; data/onhit_effects.json)
    bool onHitFromData = false;  // its effectiveness comes from the game files (spell value OnHitRatio), not the wiki list
    int onHitRepeat = 0;       // later strikes on the same target that apply them again (Master Yi Q: 3 more marks)
    double onHitRepeatEff = 0; // at this effectiveness (Master Yi Q: 18.75%)
    bool onHitEachTarget = false;  // every target the cast hits gets them, not only the first (Katarina R's daggers)
    std::string onHitSkip;     // what its own applications don't set off: slots, I = innate (Master Yi Q: Double Strike, its own cooldown cut)
    bool onHitEffect = false;  // an on-hit effect of the champion's own: applies again whenever on-hit effects are
                               // applied again (League wiki's Phantom Hit record, data/onhit_effects.json `again`)
    // Steel Tempest / Mortal Steel: cooldown shortened by bonus attack speed (as_cd_per of it, up to as_cd_max).
    double asCdPer = 0, asCdMax = 0;
    // Xayah: Feathers this cast plants (Double Daggers 2, Featherstorm 5); feather_recall: Bladecaller hits once per
    // planted Feather and needs one to cast.
    int feathers = 0;
    bool featherRecall = false;
    // Its heal or shield can land on an ally (the game's text names allies): what Moonstone Renewer, Echoes of Helia
    // and Ardent Censer react to. Self-only heals and shields (Garen W, Vladimir Q) don't.
    bool ally = false;
    // A heal or shield that only goes to an ally (Soraka W, Senna Q, Yuumi R): counted for the team, not on you.
    Bag allyHeal, allyShield;
    // A buff the ability gives allies (Nami E, Lulu W, Janna E...): stats for duration seconds to `allies` allies
    // (0: the allies next to you, Rules::ally.nearby), or on-hit magic damage (onhit) on their next `attacks` attacks.
    // Counted in Result::allyGain only; allies aren't simulated.
    Bag allyBuffAd, allyBuffAp, allyBuffAs, allyBuffAh, allyBuffOnhit, allyBuffAmp;
    double allyBuffDuration = 0, allyBuffAllies = 1, allyBuffAttacks = 0;
    // Cast on a unit (the game's targeter is none or Target): its area follows that enemy, who can't sidestep it
    // (Brand E and R, Vayne E, Tristana R, Lee Sin R, Vi R...); others in the area still can.
    bool unitTargeted = false;
    bool canCrit = false;  // the ability crits like an attack (Gangplank Q): expected crit factor on its hits
    double lifestealEff = 0;  // its damage applies your life steal at this effectiveness (League wiki kit text: Samira Q and R,
                              // Warwick Q, Smolder Q at 50%; data/wiki/kit_facts.json "lifesteal")
    double critPartial = 0;  // its hits deal this much more when the attack crits (Garen Q: ~6.5%, a known League bug)
    double invuln = 0;
    double refund = 0;
    std::string resets;         // slots whose cooldown a cast refreshes (Qiyana W: Q; its ability text)
    bool resetsOnHit = false;   // only when the cast hits (Bel'Veth W)
    double critRefund = 0;      // seconds off its cooldown whenever an attack crits (Tryndamere E)
    double attackCdr = 0;       // seconds off its cooldown whenever an attack lands (Senna Q, Kai'Sa E)
    double readyDelay = 0;      // seconds before its cooldown starts, untouched by haste and refunds (TF W's card cycling)
    double missingMax = 0;      // > 0: the missing-Health bonus stops growing at this share missing (Veigar R)
    double soloMult = 1;        // damage x this when the cast hits only one enemy (Karthus Q on a lone target)
    double split = 0;           // > 0: the cast's damage (as written for a lone target) is shared by the enemies it
                                // hits, split x as much in all when it hits two or more (Ahri W's three fires)
    double missingAmp = 0;      // damage x (1 + this x the target's missing share of Health) (Jhin R)          // mana or energy restored when it hits its target (Zed's shadows hitting it too)          // seconds the caster takes no damage from the cast on (Pantheon E's shield)  // its hit on the first target applies on-hit effects (Bel'Veth Q)  // the cooldown isn't reduced by ability haste (a resource or stack build-up time)
    // Damage scaled by how far it flew: x1 up to rangeFrom, rising to rangeMax at rangeTo (Nidalee Q).
    double rangeFrom = 0, rangeTo = 0, rangeMax = 1;
    // Marks the targets hit: for markDuration seconds, markShare of the damage you deal them is
    // dealt again as physical damage by this ability (Zed R).
    double markDuration = 0, markShare = 0;
    // The mark's damage type (Zed R: physical) and whether it stores damage after resists (Yone E,
    // which pops as true damage) rather than before.
    DamageType markType = DamageType::Physical;
    bool markPost = false;
    // A debuff on the targets hit, for debuffDuration seconds: their Magic Resist and Armor are cut by
    // these shares and they take debuffAmp more damage (Karthus W, Vladimir R). debuffOwnHits: the
    // ability's own hits already count it (Hemoplague's damage is amplified by its own curse).
    // debuffAmpTrue: the damage amplification covers true damage too (Hemoplague's doesn't, a known bug).
    // debuffUpfront/debuffRamp: only that share of the shreds lands on cast and the rest comes in one
    // even step a second over debuffRamp seconds (Trundle R: 20% on cast, +5% a second to 40% at 4 s).
    // debuffArmorFlat/debuffMrFlat: a flat reduction (Rengar R, Corki E), taken off before the shares.
    double debuffDuration = 0, debuffMr = 0, debuffArmor = 0, debuffAmp = 0, debuffUpfront = 1, debuffRamp = 0, debuffArmorFlat = 0, debuffMrFlat = 0;
    // debuffAsCut: the targets attack this share slower (Malphite E); debuffWeak: they deal this share less damage.
    double debuffAsCut = 0, debuffWeak = 0;
    bool debuffOwnHits = false, debuffAmpTrue = true;
    // Sett's Grit: the ability spends the damage taken lately (each part fading by gritDecay a
    // second after gritHold seconds, at most gritCap of max Health) for a shield of that much and
    // gritRatio (+ gritPer100BonusAd per 100 bonus AD) of it as true damage on each target hit.
    double gritCap = 0, gritRatio = 0, gritPer100BonusAd = 0, gritHold = 4, gritDecay = 0.3, gritShieldDuration = 3;
    // A buff on yourself when cast, for buffDuration seconds: bonus attack speed, attack damage
    // (flat, and a share of your bonus AD), damage of your attacks (multiplier), omnivamp, healing received, and
    // bonus move speed (a share, plus buffMsAp per AP: Viego's Harrowed Path).
    bool buffLiftsAsCap = false;  // its attack speed may go past the kit's own cap (Zeri R), see updateAs
    double buffDuration = 0, buffAs = 0, buffAd = 0, buffBonusAdPct = 0, buffAttackMult = 1, buffVamp = 0, buffHealAmp = 0;
    Bag buffStats;  // every number of the buff, for the generic stats (ms, ms_pct, armor, mr, ap) and their ratios
    bool toTerrain = false;
    bool procModifierBug = false;  // its on-hit effectiveness also cuts the item effects it sets off (a League bug)
    // A knockback that stuns only into a wall (Vayne E, Poppy E, Gnar R, Bard Q): the stun, and wallHits (bonus
    // damage on impact), land only when a lane wall lies within wallReach behind the target, pushed away from
    // where the cast started (wallFree: in the direction the caster picks, so the nearest wall); wallOrSecond also
    // when the cast hits a second enemy (Bard Q). Otherwise elseCc, if any (the knockback's airborne, a slow).
    double wallReach = 0;
    bool wallFree = false, wallOrSecond = false;
    std::string elseCc;
    double elseCcDuration = 0, elseCcSlow = 0;
    std::vector<Hit> wallHits;  // sent at the nearest wall, not at an enemy (Viego's Harrowed Path): the replay shows it there
    bool missingIsolated = false;  // the missing-Health bonus only on an immobilized target or a lone hit (Hwei's Severing Bolt)
    bool placeholder = false;     // a slot kept empty until the kit fills it mid-fight (Viego's possessions, Aphelios' off-hand)
    // A summon that fights on its own for petDuration seconds: an attack every 1/petAs seconds on your
    // target, and every petSlamEvery-th attack (at most every petSlamCd seconds) a slam around it that
    // knocks up for petSlamCc seconds (Ivern's Daisy).
    double petDuration = 0, petAs = 1, petSlamCd = 0, petSlamCc = 0;
    int petSlamEvery = 0;
    // The model a replay draws for the summon (pet "model", e.g. "daisy"), and for an ability that
    // puts one down where it's aimed for its duration ("summon", e.g. Annie's "tibbers"). Trace only.
    std::string petModel, summon;
    // Azir's Sand Soldiers, for the replay only (no numbers change): "soldiers" on the on-hit ability (W) stocks
    // soldierCharges, one back every recharge (the ability's hasted cooldown), each standing soldierStay seconds
    // within soldierRange of the caster; the stab on an enemy comes from one within soldierReach of it, and one
    // farther than soldierTether from the caster crumbles. "moves_soldiers" (Q) sends them all to where it lands;
    // "soldier_wall" (R) raises wallCount of them across wallWidth, wallAhead in front of the caster, for wallStay.
    std::string soldierModel;
    double soldierStay = 0, soldierRange = 0, soldierReach = 0, soldierTether = 0;
    int soldierCharges = 0;
    bool movesSoldiers = false;
    int wallCount = 0;
    double wallWidth = 0, wallStay = 0, wallAhead = 0;
    std::vector<Hit> petHits, petSlam;
    // A drain around you rather than a summon (Swain's Demonic Ascension): with petAround its hits and
    // slams land on every enemy within that radius of you, each hit heals you for petHeal, and every
    // hit that lands keeps it going for at least petSustain more seconds.
    double petAround = 0, petSustain = 0;
    Bag petHeal;
    // Summons that come in numbers: each summon attack is petCount attacks, at most petCountMax of them (0: no cap).
    // petPerOtherCast adds that many for each other ability cast since this one's last cast (Malzahar's Zz'Rot
    // stacks); petAfterCasts N brings them only on every (N+1)th cast (Last Rites raises a grave a cast, three
    // wake the Mist Walkers); petStack makes a new cast join the summons still up (to the cap) instead of
    // replacing them; petFeedSlot/petFeedCount: this cast also brings petFeedCount of that slot's summons (the
    // Maiden comes with Mist Walkers). petHp: with health, the summons fall once the enemies' damage on them
    // (rules pet_hit_share of the damage you take each second) uses it up; without, they last their duration.
    int petCount = 1, petCountMax = 0, petPerOtherCast = 0, petAfterCasts = 0, petFeedCount = 0;
    bool petStack = false;
    char petFeedSlot = 0;
    Bag petHp;
    std::vector<Hit> hits;
    Veil veil;  // its untargetability, stasis, invulnerability or stealth (data/targetability.json)
    // Versions of this ability the kit swaps in mid-fight: Hwei's three spells per slot, Aphelios' weapons.
    std::vector<Ability> variants;
};

// A champion passive's damage and when it lands (data/passives.json via data/champions.json).
struct Passive {
    enum class Trigger { Attack, Ability, Hit, AfterAbility, Pickup } trigger = Trigger::Attack;  // Pickup: on picking up a dagger (Katarina)
    int every = 1;          // every Nth attack / ability hit / either
    double cooldown = 0;    // seconds between procs (per enemy when perTarget)
    bool perTarget = false;
    bool needsStunned = false;  // only against a stunned enemy, once per stun, no cooldown (Sejuani's Icebreaker on Frozen)
    int legs = 0;           // > 0: that many fixed arcs around you, each with its own cooldown; the arc the target stands in
                            // fires (Urgot's six legs never turn, wiki)
    int charges = 1, maxCharges = 1;  // AfterAbility: empowered attacks per cast, and how many can be stored
    bool aoe = false;       // also hits enemies near the target
    double lineLength = 0, lineWidth = 0, lineAngle = 0;  // > 0: instead hits enemies in a wave from you through the target (Kayle's Aflame)
    double belowHp = 0;     // only against targets below this share of their max Health
    double abilityCdr = 0;  // seconds off its current cooldown whenever an ability cast hits (Galio)
    double restore = 0;     // mana or energy it gives back when it procs (Ambessa)
    double basicCdr = 0;    // seconds off the current cooldowns of Q, W and E whenever it procs (Taric)
    bool needsHit = false;  // AfterAbility: only casts that hit an enemy charge it (Lux marks the enemies she hits)
    bool onHitEffect = false;  // applies again with extra on-hit applications (data/onhit_effects.json `again`, slot I)
    double onHitEff = 0;    // > 0: a strike of its own that applies on-hit effects at this effectiveness (Double Strike)
    bool crits = false;     // rolls its own critical strike like an attack (Akshan's and Lucian's second shot)
    double chargedAs = 0;   // AfterAbility: bonus attack speed while at least one charge is held (Sylas)
    double chargeDuration = 0;  // AfterAbility: > 0: unused charges expire this long after the last cast
    double aoeRadius = 350;     // aoeHits: how far from the target the other enemies are hit
    // Known League bugs (wiki, live 26.23; data/known_bugs.json): the passive's hit crits on its target at this
    // multiplier instead of the usual one (Sylas' Petricite Burst: 175% rather than 200%, items' crit damage on
    // top), and its empowered attack applies on-hit effects to the target this many extra times (Galio's
    // Colossal Smash: twice in all).
    double critMult = 0;
    int onHitExtra = 0;
    bool ownInstance = false;  // on an attack, a damage instance of its own: Black Cleaver's Carve stacks again in the
                               // same frame (Qiyana's Royal Privilege: a bug; Senna's Relic Cannon; League wiki)
    // Blitzcrank's Static Field (League wiki kit data): readySlot: only while that ability is off cooldown;
    // stackTick > 0: each proc puts a stack on the target instead of hitting, and one stack strikes it every stackTick
    // seconds (bin ZapCountdown); abilityDamage: the strike is that ability's damage (spell damage, wiki: ability amps,
    // Jeweled Gauntlet's crits, ability-damage items such as Liandry's and Malignance).
    char readySlot = 0;
    bool unseen = false;  // re-armed by becoming unseen (Kha'Zix Unseen Threat): stealth resets its cooldown
    double stackTick = 0;
    bool abilityDamage = false;
    // within > 0: an attack procs it only on a target this close (Samira's blade: attacks within 200 units, League
    // wiki); slots: the abilities whose hits proc it (empty: all); missingAmp: its damage grows by this much per 1% of
    // the target's missing Health, up to missingMax missing (Samira's blade: +1% per 1%).
    double within = 0;
    std::string slots;
    double missingAmp = 0, missingMax = 0;
    double lifestealEff = 0;  // its damage applies your life steal at this effectiveness (League wiki: Riven's Runic Blade)
    std::vector<Hit> hits;
    std::vector<Hit> aoeHits;   // > 0 hits: what the other enemies near the target take instead (Sylas' Petricite Burst)
};

struct ChampionKit {
    std::string id, name, role, parseQuality;
    int championId = 0;
    bool ranged = false;
    double hp = 600, hpG = 100, armor = 30, armorG = 4.5, mr = 32, mrG = 2;
    double hpRegen = 1.0, hpRegenG = 0;  // health regeneration per second at level 1, and its growth
    double ad = 60, adG = 3.5, as = 0.65, asG = 0.02, asRatio = 0.65;
    double damageDealt = 1, damageTaken = 1, mayhemAh = 0, mayhemAs = 0;
    double mayhemHealing = 1, mayhemShielding = 1, mayhemTenacity = 0;  // Mayhem balance: heal and shield power, tenacity
    double takedownsPm = 0;  // takedowns (kills + assists) per minute in real games (takedowns_pm)
    double markShare = 0;  // share of its players who take Mark (summoners.mark: AramHex's summoner-pair games, live patch)
    bool hasCn = false;
    double cnDamageShare = 0.2, cnTakenShare = 0.2, cnWeight = 0, cnWinRate = 0.5;
    double attackRange = 125, moveSpeed = 335;
    // A stat that grows by kills (kill_stats: Sion's Health, HPPerKill / HPPerLargeKill / HPPerChampKill), per minion,
    // large minion and champion takedown; used with Rules::stacksFromCs.
    std::string killStat;
    double killStatUnit = 0, killStatLarge = 0, killStatChampion = 0;
    // Share of an attack's time spent winding up before it fires, and how much of an
    // attack speed gain also speeds up the wind-up (1: all of it).
    double windup = 0.3, windupMod = 1.0;
    double reach = 0;  // how far its damage reaches: attack range, or its abilities' typical range
    double apRatios = 0, adRatios = 0;  // summed ability scalings, to tell AP from AD kits
    std::string combo;  // recommended cast order, e.g. "EQRW" (data/combos.json); empty = by damage
    // Cheating death once a fight (Karthus, Sion, Zilean R, Anivia's egg...): keep acting for
    // deathAct seconds before dying, or go down for reviveDelay seconds and come back with
    // reviveFrac of max Health. deathNeedsR: only while the ultimate is ready (it's used up). deathNeedsStacks: only while
    // the kit's own stacks (kit "stack_" keys) are at least that many, as built during this fight (Zaahen at 12).
    double deathAct = 0, reviveFrac = 0, reviveDelay = 0, deathChance = 1;
    int deathNeedsStacks = 0;
    bool deathNeedsR = false;
    bool reviveUntargetable = false;  // while down to revive it's also untargetable (targetability.json "revives")
    // While acting on after death (Sion's Glory in Death): fixed attack speed, on-hit damage from the
    // target's max Health, and whether abilities can still be cast.
    double deathAs = 0, deathOnhitMaxHp = 0;
    bool deathAbilities = true;
    std::vector<Ability> abilities;
    std::vector<Passive> passives;
    // Mana or energy (resource 1 or 2; 0: casts are free): pool and regeneration per second.
    int resource = 0;
    double mana = 0, manaG = 0, manaRegen = 0, manaRegenG = 0;
    // Stat and stacking passives (data/kit_passives.json), in the same keys as augments.
    Bag kitStats, kitEffects;
    // Its abilities' crowd control that stops a champion acting (slot, kind), damaging or not:
    // what you're hit by when this champion is the enemy.
    std::vector<std::pair<char, std::string>> hardCc;
};

struct Effect {
    std::string key, name, slot, rarity, confidence;
    // The item bin's one-per-inventory groups it belongs to (LastWhisper, VoidPen, CleaveItems, LifelineItems,
    // Spellblade...): two items sharing one can't be held together.
    std::vector<std::string> groups;
    std::string needsItem;  // augments that only work with an item (Upgrade Infinity Edge): its key
    std::string bind;      // augments on one of your abilities: which kind it picks (any, aoe, missile, cc, buff)
    // The ability the game's offer card names for it, by champion id (offer screenshots; model key card_slots).
    std::map<std::string, char> cardSlots;
    // Not a regular augment (data/headliners.json): a headliner's piece (pentakill, heartsteel) or a stat
    // shard (anvil). Never offered in augment slots or searched; added with --extra-augs.
    std::string headliner;
    // Augments that lift a group's limit for some of its items (Ultra Hydra: Tiamat, Profane, Ravenous and Titanic
    // Hydra together); each item keeps its own passives and actives, as the wiki notes.
    std::vector<std::string> liftsItems;
    // A Tear item's transform at full Mana Charge (Manamune -> Muramana): a fight at or past the minute its timed
    // stacks fill uses this item instead.
    std::string transformsInto;
    int id = 0;
    double cost = 0;
    std::vector<std::string> roles;
    Bag stats, effects;
    // Weapon of Destiny: what one takedown adds to this item when it is the Weapon (data/estimates/weapon_of_destiny.json).
    Bag destiny;
};

struct Rules {
    double critMult = 2.0, critOverflowAf = 0.75, asCap = 5.0;
    // 1: % Ability Power boosts (Rabadon's) apply before escAPADe turns AP into AD (rule ap_amp_before_conversion,
    // 1 in mayhem_rules.json from real games' stats; 0 converts first).
    double ampBeforeConvert = 0;
    double convertStacks = 0;  // stack AD/AP go through converters and amplifiers (rule convert_stacks)
    double energizeAbilityOnhit = 0;  // abilities that apply on-hit add 6 Energize stacks (Statikk Shiv)
    double grievous = 0.4;  // healing cut by Grievous Wounds
    double petHitShare = 0;  // share of the damage you take that lands on each of your summons with health (pet_hit_share)
    double abyssManaRegen = 0.001;  // Howling Abyss aura: share of maximum mana restored per second
    double summonerHaste = 70;  // Mayhem aura (Mayhemic Magic): summoner spell haste for every champion (Mark's cooldown)
    double resourceRegenBonus = 0.1;  // Mayhem: bonus mana and energy regeneration (Kiwi_Balance ManaRegenBonus/EnergyRegenBonus)
    // Mayhem stats every champion gets: base health growing from 20 at level 1 to these at 18, and bonus
    // armor and magic resist (melee only for now).
    double mayhemHpMelee = 600, mayhemHpRanged = 400, mayhemResistMelee = 15, mayhemResistRanged = 0;
    double mayhemHp(int level, bool ranged) const {
        const double top = ranged ? mayhemHpRanged : mayhemHpMelee;
        return top <= 0 ? 0.0 : 20.0 + (top - 20.0) * (std::clamp(level, 1, 18) - 1) / 17.0;
    }
    double mayhemResist(bool ranged) const { return ranged ? mayhemResistRanged : mayhemResistMelee; }
    // ARAM: damage from enemy champions further than longRangeStart units away is cut to longRangeNear,
    // falling to longRangeFar at twice that distance (not damage over time or ultimates).
    double longRangeStart = 1000, longRangeNear = 0.85, longRangeFar = 0.70;
    // Combo Breaker (Mayhem): each separate immobilize grants comboTenacity more tenacity (stacking) for
    // comboDuration seconds, refreshed by the next one.
    double comboTenacity = 0.2, comboDuration = 3.25;
    // Combo Breaker's break-free: held immobilized comboCleanseHeld of the last comboCleanseWindow seconds cleanses all
    // crowd control and makes the champion immune to it for comboCleanseImmune seconds (0 held: off).
    double comboCleanseHeld = 5, comboCleanseWindow = 7, comboCleanseImmune = 3;
    // When a new immobilize [from, until] would be cut by the break-free, given the immobilized spans so far (the new
    // one is added; spans are kept merged): until if never. Checked every 0.05 s. A break-free clears the spans over
    // the immunity that follows it.
    double comboCleanseAt(std::vector<std::pair<double, double>>& held, double from, double until) const {
        if (comboCleanseHeld <= 0 || until <= from) return until;
        held.push_back({from, until});
        std::sort(held.begin(), held.end());
        std::vector<std::pair<double, double>> merged;
        for (const auto& sp : held) {
            if (sp.second < from - comboCleanseWindow) continue;
            if (!merged.empty() && sp.first <= merged.back().second) merged.back().second = std::max(merged.back().second, sp.second);
            else merged.push_back(sp);
        }
        held.swap(merged);
        for (double x = from; x < until + 1e-9; x += 0.05) {
            double in = 0;
            for (const auto& [a, b] : held) in += std::max(0.0, std::min(b, x) - std::max(a, x - comboCleanseWindow));
            if (in < comboCleanseHeld - 1e-9) continue;
            const double free = x + comboCleanseImmune;
            std::vector<std::pair<double, double>> kept;
            for (const auto& [a, b] : held) {
                if (a < x) kept.push_back({a, std::min(b, x)});
                if (b > free) kept.push_back({std::max(a, free), b});
            }
            held.swap(kept);
            return x;
        }
        return until;
    }
    // On Fire! (an optional fight setting): bonus attack and move speed, less healing, more damage taken.
    double fireAs = 0.2, fireMs = 0.2, fireHeal = 0.25, fireTakenMelee = 1.25, fireTakenRanged = 1.35;
    double longRange(double dist) const {
        if (dist <= longRangeStart) return 1.0;
        return longRangeNear + (longRangeFar - longRangeNear) * std::min(1.0, (dist - longRangeStart) / longRangeStart);
    }
    double extraHitWeight = 0.5;
    double castMin = 0.0, castMax = 1.5, minCooldown = 0.75, dotDuration = 3.0, dotTick = 1.0, spellbladeWindow = 10.0;
    // ASSUMPTION (Nico 2026-12-04): an ability's on-hit through Ethereal Weapon sets off an armed Spellblade (model
    // ethereal_spellblade, 1 on); Spellblade then arms as such a cast starts. 0: only attacks do.
    double etherealSpellblade = 0;
    double abilityOnhitEmpowered = 0;  // model ability_onhit_empowered (README)
    // Positions: whether a skillshot lands comes from where everyone stands and moves.
    double dodgeChance = 0.5;   // chance an enemy sees a skillshot coming and sidesteps
    // Share of real Mayhem fights a cooldown of this many seconds (after haste) is back for at the fight's start
    // (model fight_ready_by_cooldown, research/fight-sizes/fight_gaps.py), sorted by cooldown.
    std::vector<std::pair<double, double>> readyByCooldown;
    double reactionTime = 0.25; // seconds before a dodging enemy starts moving
    double aimLead = 0.5;       // how far ahead of a moving target skillshots are aimed (0-1)
    double hitbox = 65;         // champion radius, game units
    double laneHalfWidth = 550; // the Howling Abyss lane, game units from its middle
    // Enemies only hurt you while in reach, so their damage while in reach is scaled
    // up to keep a fight's total about where real games put it.
    double inRangeBoost = 1.0;
    // Ranged champions whose abilities deal no physical damage (mages, enchanters) take only this
    // share of their attack windows: real games give them about half the attack damage the fight
    // otherwise does (archive_check.py: real physical share vs simulated attack share).
    double casterAttackRate = 1.0;
    double rangedAttackRate = 1.0;  // the same for every other ranged champion (marksmen)
    // Seconds a ranged attacker (not a caster) loses per attack to kiting (Nico 2026-12-06: move-command misclicks and
    // wrong targets add up faster at high attack speed), so its attack uptime falls as attack speed rises (0: none).
    double rangedAttackGap = 0;
    // Seconds lost before a basic ability is cast again once it is back up (Realistic mode, not the dummy): moving into
    // range, aiming, waiting for a target. A fixed gap per cast makes haste worth less the shorter the cooldown (0 = off).
    double castGap = 0;
    double focusRamp = 0;     // seconds over which the enemies' damage on you builds up to full
    double deathBlastLife = 0;  // damage dealt on death counts in full only after a life this long
    bool focusFromContact = false;  // the ramp starts when an enemy first has you in reach
    // Focus fire: the enemies' damage on you comes in surges (the team turning on you) with quieter
    // spells in between, instead of a steady stream. surgeShare of it lands inside surges that last
    // surgeLength seconds and come surgeGap seconds apart on average; each surge's size varies by
    // surgeSpread (0: all the same). The average damage is unchanged. surgeShare 0 turns it off.
    double surgeShare = 0, surgeLength = 2.5, surgeGap = 7.5, surgeSpread = 0.5;
    // Grievous Wounds from the rest of the enemy team: with fewer than five enemies in the fight, each
    // missing one carries an anti-heal item as often as the enemy pool's builds do (1: on, 0: only the
    // enemies in the fight count).
    double teamAntiHeal = 0;
    double antiHealFinished = 1;  // share of anti-heal items in end-of-game builds already finished at fight time
    double comboOrder = 1;  // 1: cast in each champion's recommended combo order; 0: by damage
    // 1: realistic fights (attack rates measured from real games, skillshots that get dodged, enemy abilities
    // that miss); 0: a simple calculation where every attack window is used and every hit lands, both ways.
    double realistic = 1;
    // Realistic Zhonya's (no foresight): the player presses it once their Health is seen under stasisHp of its
    // maximum, stasisReact seconds later on average (0.5-1.5x); a hit that kills before then kills. Simple mode
    // keeps the perfect Stasis on the exact killing hit.
    double stasisHp = 0.3, stasisReact = 0.35;
    // Realistic only. Enemy skillshots miss a fast target more often (Nico 2026-12-05: faster champions are harder to
    // track and hit): each lands enemyHitChance x (1 - enemyHitMsSlope x (your move speed - enemyHitMsRef) / enemyHitMsRef),
    // kept within 5-100%. 0 = every target as easy to hit, whatever its speed.
    double enemyHitMsRef = 400, enemyHitMsSlope = 0;
    // Realistic only. An enemy seen under fleeHp of its maximum Health breaks off and walks away from you, reactionTime
    // after it drops that low (Nico 2026-12-05: a kill inside RISE's 3 s isn't a given; low enemies run). 0 = never.
    double fleeHp = 0;
    // Enemies cast their own abilities: their damage partly arrives as those abilities' hits (on
    // their cooldowns, in their range), and their crowd control is their own (rate kept to real games).
    double enemyAbilities = 1;
    double enemyHitChance = 0.7;   // chance an enemy skillshot lands on you (targeted ones always do)
    // > 0: that chance is for a champion moving this fast; faster ones sidestep more of a skillshot's misses, slower or
    // crowd-controlled ones fewer (the room they can cover before it lands against what they must clear).
    double enemyDodgeMsRef = 0;
    double enemyAbilityHaste = 60; // enemies' ability haste on top of their Mayhem bonus
    double enemyAbilityShare = 0.65, enemyAbilityShareMarksman = 0.35;  // share of damage from abilities
    // A typical ally, to size the damage your buffs give allies (Result::allyGain): its damage per second and
    // what one more point of each stat (and of on-hit magic damage) adds to it, measured in the simulator over
    // every champion's real build weighted by how often it is played (tools/ally_reference.py), the share of
    // magic damage that gets through a typical enemy's Magic Resist, and how many allies fight next to you
    // (allies aren't simulated). All zero: no ally gain.
    // Mark (the Howling Abyss summoner spell, model key mark): a line skillshot dealing flat + per_level x level true
    // damage to the first enemy hit, on its cooldown. All zero: off.
    struct MarkSpell { double cd = 0, range = 0, width = 0, speed = 0, flat = 0, perLevel = 0; } mark;
    struct AllyRef {
        double dps = 0, perAd = 0, perAp = 0, perAs = 0, perAh = 0, perOnhit = 0, magicThrough = 0, nearby = 0;
    } ally;
    // Who each class really hits (Nico 2026-11-30, teamfight targeting): the weight an enemy of each class gets when
    // a fight's enemies are drawn from the pool, by your class, relative to the average attacker (share of a
    // class's damage at deaths landing on each victim class, 1,268 archived games, research/targeting). Empty: 1.
    std::map<std::string, std::map<std::string, double, std::less<>>, std::less<>> targetPref;
    // Howling Abyss aura: heals on allies are cut by this share of their size (self-heals aren't).
    double allyHealMult = 1;
    // 5v5 (runTeam): a support's heals and shields on allies go to its lowest-Health teammate, and each team's
    // hard crowd control silences the other team's damage for that share of the time, relative to the two teams'
    // average (Nico 2026-11-30: enchanters keep the carry alive and their CC disrupts the fight). 0: off.
    double teamCare = 0, teamCareCc = -1;
    // 5v5 experiments (runTeam): teamFightScale multiplies both teams' damage (below 1: longer fights);
    // teamStagger: each champion joins at a random time up to this many seconds in (fights that don't start 5v5).
    double teamFightScale = 1, teamStagger = 0;
    // teamFocus (0-1): how much each team's damage goes after the enemy worth the most to kill now (its damage per
    // second over its Health left) instead of spreading by who soaks damage in real games; access stays from the soak
    // shares (weight = soak^(1-focus) x value^focus).
    double teamFocus = 0;  // teamCareCc: the crowd-control part alone (-1: same as teamCare)
    // teamEngine (model key team_engine, or mayhem_sim --team5): 1 plays team fights with the true 5v5 engine
    // (runTeam5: every champion's kit acting on the real other team); 0 the older runTeam. team5Cap: seconds a 5v5
    // fight can last before it ends with both teams standing.
    // team5Spread: how spread out each team starts (game units: along the lane 0.6x, across it 1x).
    // team5FleeHp: below this share of its Health a champion runs from the fight (0: nobody runs); a team that is all
    // down or running has lost the fight.
    // team5Gap: champions keep this far from their teammates as they move (0: no spacing).
    // Defaults: the best of 14 settings on a quarter of the archive (crc32(game) % 4 == 0, 310 games; README "True 5v5").
    // team5AttackRates (model key team5_attack_rates, {champion id: rate}): in the true 5v5, these champions use this
    // share of their attack windows instead of their kit attack_rate or class rate (fitted in the 5v5 frame,
    // research/deep-review/sim-vs-real/fit_rates.py --sim-args=--team5 --split-half). The older mode never reads it.
    std::map<std::string, double, std::less<>> team5AttackRates;
    double teamEngine = 0, team5Cap = 15, team5Spread = 800, team5FleeHp = 0.25, team5Gap = 500;
    // The game minute a typical Mayhem player reaches each level (index 0 = level 1; real games, archive median),
    // for items whose stacks come with time (Rod of Ages). Empty: those stacks are full.
    std::vector<double> levelMinutes;
    // Backing off (Nico 2026-12-06: a 5v5 ends in an ace or with one side backing off, depending on the fight). At each
    // death, each team not already backing off backs off with chance 1 / (1 + exp(-x)), x = team5BackOffBase +
    // team5BackOffDown x (champions it is down: standing, not dead or running, on the other team minus its own) +
    // team5BackOffHealth x (the other team's average share of Health left minus its own, standing champions). Backing
    // off, each of its champions runs after a reaction and the fight is over for it. team5BackOff false: nobody backs off
    // (only team5FleeHp). team5ToAce (model key team5_to_ace; 1 your side, 2 the other side, 3 both): that side never
    // backs off or runs, fighting to the ace (off by default).
    bool team5BackOff = false;
    double team5BackOffBase = 0, team5BackOffDown = 0, team5BackOffHealth = 0;
    int team5ToAce = 0;
    // team5Pace (model key team5_pace, 0.1-1): in the true 5v5, damage champions take from each other and the heals and
    // shields they get are multiplied by this, so fights last 1 / team5Pace times as long with the same balance of
    // damage, healing and shields (real fights lose time to misses, dodges and repositioning; Nico 2026-12-06: fights
    // end earlier than real games). 1: off.
    double team5Pace = 1;
    // Poke phase (Nico 2026-12-06: many fights start as pokes and trades that escalate, not an instant teamfight). A 5v5
    // starts with both teams holding at team5PokeRange or more, casting only abilities that reach that far (no
    // ultimates, dashes or blinks). It turns into the all-in at a time drawn per fight (exponential, mean team5PokeMean
    // seconds), or once any champion is seen under team5PokeHp of its Health (a pick to go on), or at the first death.
    // team5PokeMean 0: no poke phase.
    double team5PokeMean = 0, team5PokeRange = 750, team5PokeHp = 0.6;
    // The same poke phase outside the 5v5 (Nico 2026-12-11: poke and siege between fights). Each time a new enemy
    // steps in with no other enemy left standing (the first at the engage, each replacement after a kill), you and it
    // hold at team5PokeRange, you cast only what reaches that far (no ultimates, dashes or blinks), it casts what
    // reaches you (no ultimate) and its attacks wait. It turns into the all-in at a time drawn per enemy (exponential,
    // mean soloPokeMean seconds), or once you or it is under team5PokeHp of its Health. Realistic mode only, never
    // against a fight dummy. Model key poke_mean; 0: off.
    double soloPokeMean = 0;
    // Outside the 5v5, a lull between fights (Nico 2026-12-14: the sim scores one fight, real lives hold several):
    // after about fight_mean seconds of combat (exponential), the next kill that leaves no enemy standing ends the
    // fight, and the next enemy steps in after this many seconds on average (exponential) on top of retarget_delay. Cooldowns, health and mana regeneration, and held stacks carry through it, as between
    // real fights (archive timelines: ~2 kill fights per life, 23 s median from one fight's last kill to the next's
    // first). Model key life_lull; 0: the next enemy steps in right away.
    double lifeLull = 0;
    // 1: line and area skillshots aim at whichever enemy's spot hits the most enemies (the focused one on a tie),
    // as players line up two or three; 0: always at the focused enemy. Model key aim_most.
    double aimMost = 0;
    // 1: an augment on one of your abilities (spell_bind) goes on the ability its offer card names for this champion,
    // where a card was seen (augments.json card_slots, read from offer screenshots: the game picks per augment, e.g.
    // Zeri's Crimson Cobalt on W but Terror on R); 0, or no card seen: the strongest ability of that kind. Model key card_slots.
    double cardSlots = 0;
    // Stacks an ability can build on minions before a trade (Nico 2026-12-11: Gwen's Snippy, Hecarim's Rampage): the
    // share of their maximum held when the fight starts, on abilities marked stacks_from_minions. Model key
    // prefight_stacks; 0: every fight starts at 0 stacks.
    double prefightStacks = 0;
    double minuteAt(int level) const {
        if (levelMinutes.empty()) return 1e9;
        return levelMinutes[static_cast<size_t>(std::clamp(level, 1, static_cast<int>(levelMinutes.size())) - 1)];
    }
    // teamPeel (0-1): the share of the damage aimed at a team's carries (marksmen and mages) that its peel champions
    // (teamPeelIds: model key team_peel_champions, Nico's list 2026-12-01) take instead while one of them is up.
    double teamPeel = 0;
    // ultUse (0.05-1): how often the ultimate is cast, as a share of what its cooldown allows; each cast's cooldown is
    // stretched to cooldown / ultUse (players hold it for the right moment). Model key ult_use, 1 = on cooldown.
    double ultUse = 1;
    // takedownPerKill (model key takedown_per_kill, {champion id: ratio}): how many times each of your kills sets off
    // your takedown effects, so they come at the real rate: real takedowns per death (kills + assists, data/estimates
    // profiles) over the simulator's kills per life for that champion. Above 1 adds assists, below 1 thins out the
    // simulator's extra kills (the fraction by chance). Kill-only effects (RISE, kit passives) keep every kill.
    // Missing champion = 1.
    std::map<int, double> takedownPerKill;
    std::vector<std::string> teamPeelIds;
    // Minion waves in the true 5v5 (README.md "Minion waves"; data/minions.json from tools/build_minions.py).
    // team5Minions (model key team5_minions): 1 puts Mayhem's lane minions in the fight, 0 leaves them out.
    // minionFillLo (minion_fill_lo): the share of each side's wave still standing when a fight starts is drawn from
    // [minionFillLo, 1] (no data yet on wave state at fight start; 0 = uniform). minionAttackGap (minion_attack_gap):
    // a champion hits a minion in reach only while its champion target is more than this far past its attack reach.
    // minionHopInReach (minion_hop_in_reach): 1 lets a kill-reset dash (Irelia Q) take a minion it kills while its
    // target is already in reach, for the heal and the refund, as long as the target stays in reach.
    MinionData minions;
    // stacksFromCs (stacks_from_cs): 1 sets kill stacks (Nasus Q, Sion's Health) from MinionData::cs at the fight's game
    // minute instead of the level-based estimate (data/kit_passives.json, champion_overrides.json stack_adds).
    double team5Minions = 0, minionFillLo = 0, minionAttackGap = 300, minionHopInReach = 0, stacksFromCs = 0;
};

struct OptimizerSettings {
    int legendarySlots = 5, augmentSlots = 4, candidates = 14;
    int screenTrials = 64, finalTrials = 2000, finalists = 12;
    // Only search items that fit the champion's class and scalings (no AD-crit Lux).
    bool fittingItemsOnly = true;
    // Smart search (mayhem_sim --search smart): items and augments searched together, then
    // successive halving: every shortlisted build gets smartStartTrials fights, the best
    // 1/smartKeep go on with smartKeep times as many, until smartFinalists are left for
    // smartFinalTrials fights each.
    bool smart = false;
    int smartItems = 15, smartAugs = 10, smartItemSets = 24, smartAugSets = 12;
    int smartStartTrials = 250, smartKeep = 3, smartFinalists = 4, smartFinalTrials = 20000;
};

struct Build {
    std::vector<std::string> items, augments;
};

// Item roles (items.json "roles") worth searching for this champion.
std::vector<std::string> fittingRoles(const ChampionKit& c);

struct Library {
    std::vector<ChampionKit> champions;
    std::map<std::string, Effect> items, augments;
    Rules rules;
    Scenario scenario;
    OptimizerSettings optimizer;
    std::map<int, double> mayhemDamageTaken;  // champion id -> Mayhem damage-taken modifier
    // champion id -> the augments players are offered on it (data/augment_pools.json);
    // champions missing here can get any augment.
    std::map<int, std::vector<std::string>> augmentPools;
    // The augments the optimizer searches for a champion: its pool, only those with an effect.
    std::vector<std::string> augmentsFor(const ChampionKit& c, bool modeledOnly = true) const;
    // --any-augments: every regular augment, not only the champion's pool (headliner pieces never).
    bool anyAugments = false;
    // --extra-augs: headliner pieces and stat shards added to every build of the champion simulated.
    std::vector<std::string> extraAugments;
    // Headliners (data/headliners.json) for the viewer: key, name, augment slots, level cap, extra rows.
    struct Headliner { std::string key, name; int augmentSlots = 4, levelCap = 18, empowerments = 0, stickers = 0; };
    std::vector<Headliner> headliners;

    // Settings a user can change (the viewer's controls, or --set key=value), by name:
    // model rules, which shape every champion's kit, and fight settings, applied on top
    // of the enemy pool in scenarioFor. settingKeys() lists them with descriptions.
    using Settings = std::map<std::string, double>;
    Settings fight;                    // fight settings in effect
    std::vector<std::string> enemyTeam;  // when set, every fight is against exactly these champions
    static const std::vector<std::pair<std::string, std::string>>& settingKeys();

    // rulesPath: data/mayhem_rules.json; the other files are found next to it.
    // Unknown setting names throw.
    // gameDir: where champions.json, items.json and augments.json are (default: next to the rules,
    // the live patch; data/pbe for the PBE patch).
    static Library load(const std::string& rulesPath, const Settings& settings = {}, const std::string& gameDir = "");
    const ChampionKit* find(const std::string& nameOrId) const;
    // Ability ranks at the scenario's level from a skill order instead of the level-18 ranks: order is a max order
    // ("WQE": one point in each at levels 1-3, the ultimate at 6/11/16, the rest into the first slot not maxed) or a
    // level-up sequence ("QWEQQRQEQEREEWW", the rest filled by the slots' order of maxing). Hits and cooldowns take
    // their values at that rank (data by_rank, cooldown_by_rank); a slot with no point yet is never cast. Heals,
    // shields and passives keep their level-18 values. Returns false for an unknown champion or order.
    bool setSkillOrder(const std::string& nameOrId, const std::string& order, int level);
    // find's answers by lowercased id, lowercased name and champion number, built by load (a fight looks up
    // every enemy's kit, so this is hot). Empty: find scans the list.
    std::map<std::string, size_t, std::less<>> findIndex;
    void buildFindIndex();
    // Sets a champion's cast order, e.g. "EQRW" (Q, W, E and R, each at most once). Throws if invalid.
    static void setCombo(ChampionKit& c, const std::string& combo);
    // The fight scenario for one champion: enemy pool without that champion and its
    // real share of team damage taken.
    Scenario scenarioFor(const ChampionKit& c) const;
    // Sets an enemy's Health, Armor and Magic Resist from its base stats at this level plus
    // its build (items and augments); enemies without a build keep the pool's estimate.
    // listed: the build was given by hand, so an empty one means no items at all.
    void equipEnemy(EnemyProfile& p, int level, bool listed = false, int maxItems = -1) const;
    // The pick-weighted average enemy's HP, armor and magic resist at this level: the training dummy's defaults.
    std::array<double, 4> averageEnemy(int level) const;  // HP, armor, MR, bonus HP
    void validate(const Build& b) const;

    json::Value enemyPool;
};

enum Source : int { SrcAttack = 0, SrcQ, SrcW, SrcE, SrcR, SrcItems, SrcPassive, SrcCount };
extern const char* const kSourceNames[SrcCount];

constexpr double kShortFight = 6.0, kLongFight = 20.0;

struct Result {
    double duration = 0, totalDamage = 0, primaryDamage = 0, timeAlive = 0, damageTaken = 0, shielded = 0;
    double mitigated = 0;  // damage your Armor, Magic Resist, shields and damage reduction kept off your Health
    double healed = 0;     // Health you restored to yourself
    double healShieldOut = 0;  // heals and shields your abilities and items produce (for you or allies): in full, before overhealing or unused
                               // shield (an upper bound), except in a 5v5 (team engine), where only the Health filled and damage stopped count
    double careAllies = 0;     // the part of healShieldOut that went to teammates, not you: in a 5v5 what landed on them,
                               // otherwise every heal and shield you put on an ally in full (an upper bound, no real teammates)
    double ccDealt = 0;    // seconds of crowd control you put on enemies (overlaps on one enemy count once)
    double ccHard = 0;     // the same, weighted by strength: a stun 1, a root 0.75, a silence 0.5, a slow its amount
    // The game's crowd control score (match data timeCCingOthers): a second of a slow counts 1/6 (kCcScoreSlow), any
    // other crowd control the simulator deals 1 (League wiki "Crowd Control Score", via Dot Esports 2025-02).
    double ccScore = 0;
    double exposure = 0;  // share of the enemies' damage that could reach you, averaged over the fight
    double allyAmp = 0;   // how much more damage your allies deal because of your Armor/Magic Resist cuts, averaged over the fight
    double bonusMs = 0;   // bonus move speed (after the soft caps) over the time alive, averaged
    double allyGain = 0;  // damage your allies gain from you: your resist cuts and Vulnerable marks and your buffs (Rules::ally)
    double firstHit = -1; // when you first deal damage
    double inShort = 0, inLong = 0;  // damage dealt in the kShortFight and kLongFight seconds from then
    int kills = 0;
    int assists = 0;  // enemies your allies finished within 3 s of your hit (ally_damage); in the true 5v5, real assists
    // The true 5v5 only (README.md "True 5v5"): heals and shields you gave teammates (after Mayhem's and the Howling
    // Abyss's modifiers), and the Health you had left when the fight ended.
    double healAllies = 0, shieldAllies = 0, hpLeft = 0;
    // Minion waves (team5_minions): damage you dealt to minions, Health it gave back (life steal, omnivamp, heals on
    // hit), minions you finished, and your skillshots a minion stopped.
    double minionDamage = 0, minionHealed = 0;
    int minionKills = 0, minionBlocks = 0;
    bool died = false;
    std::array<double, SrcCount> bySource{};
    std::array<double, 3> byType{};  // physical, magic, true (DamageType order)
};

// One moment of a traced fight, for the animated replay. kind is one of:
// cc, spawn, focus, cast, attack, proc, damage, kill, self, death, end, pos, and for summons the replay
// draws (Ivern's Daisy, Annie's Tibbers, Viego's souls): summon (target = its uid, text = model, amount =
// how long it stays, x/y = where), unsummon (target = its uid), sattack (target = the enemy, by = its uid).
struct TraceEvent {
    double t = 0;
    std::string kind;
    int target = -1;          // enemy uid (spawn, focus, damage, kill)
    char slot = 0;            // Q/W/E/R for cast and proc
    std::string text;         // enemy champion id (spawn), damage type (damage), area (cast), model (summon)
    int by = -1;              // sattack: the summon's uid
    int source = -1;          // Source of a damage event
    double amount = 0;        // damage dealt; cast time for casts; wind-up for attacks; cc end time for cc
    double lock = 0;          // casts: seconds a channel keeps the caster busy after it fires
    std::string who;          // cc on you: the enemy champion whose ability it is
    double hp = 0, maxHp = 0; // enemy HP after the event, or the champion's own HP for self/death
    double shield = 0;        // self/death: your shields left
    bool flag = false;        // crit for attacks, the main target was hit for casts
    double x = 0, y = 0;      // casts: where it was aimed
    double flight = 0;        // casts: seconds the missile flies
    std::vector<double> pos;  // pos: uid, x, y for everyone standing (uid -1 is the champion)
    // Running fight totals: self/death carry damage taken and mitigated so far, heal the Health
    // restored so far, shielded the damage your shields absorbed so far, ecc the seconds of crowd control dealt so far.
    double taken = 0, mitigated = 0, shielded = 0, total = 0;
};

struct FightTrace {
    Result result;
    double engageAt = 0, maxHp = 0;
    std::vector<std::string> team;  // enemy champion ids in this fight (and the ones that step in later)
    std::vector<double> cooldowns;  // each ability's cooldown with the build's ability haste
    std::vector<TraceEvent> events;
};

// Plays one fight (same draws as runTrials for that trial) and records every event.
FightTrace traceFight(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc,
                      uint64_t trial);

// The champion's stat sheet with a build at the scenario's level, at the start of a fight (full Health, no stacks
// gained in the fight; stacks the model assumes, like Gluttonous Greaves' 10, are in). Named as Live Client Data's
// activePlayer.championStats names them, so in-game stat readings compare one to one: tools/stat_check.py.
struct StatSheet {
    int level = 18;
    double attackDamage = 0, bonusAttackDamage = 0, abilityPower = 0, attackSpeed = 0, critChance = 0, critDamage = 0;
    double maxHealth = 0, armor = 0, magicResist = 0, abilityHaste = 0, physicalLethality = 0;
    double armorPenetrationPercent = 0, magicPenetrationFlat = 0, magicPenetrationPercent = 0;
    double lifeSteal = 0, omnivamp = 0, moveSpeed = 0, resourceMax = 0;
};
StatSheet statSheet(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc);

std::vector<Result> runTrials(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc,
                              uint64_t firstTrial, int count);

struct Summary {
    int trials = 0;
    double meanDps = 0, ci95 = 0, p5 = 0, median = 0, p95 = 0;
    double singleTargetDps = 0, killsPerMinute = 0, survivalRate = 0, meanTimeAlive = 0;
    double damageTakenPerSec = 0;  // damage you take per second alive, after your resists
    double damagePerFight = 0;     // damage you deal in one fight (one life in fights that last until you die)
    // Per fight, on average: Health lost, damage mitigated, Health restored, seconds of crowd control dealt.
    double damageTaken = 0, damageMitigated = 0, healing = 0, ccSeconds = 0, shielding = 0;
    double healShieldOut = 0;  // per fight, Result::healShieldOut
    double healShieldAllies = 0;  // per fight, Result::careAllies
    double ccHardSeconds = 0;  // crowd control seconds weighted by strength (Result::ccHard)
    double ccScore = 0;        // per fight, Result::ccScore (the game's crowd control score)
    double allyAmp = 0;        // Result::allyAmp, averaged over fights
    double allyGain = 0;       // Result::allyGain, per fight
    double bonusMs = 0;        // Result::bonusMs, averaged over fights
    double minionDamage = 0, minionKills = 0, minionHealed = 0, minionBlocks = 0;  // per fight (Result::minion*)
    // Short against long fights: damage per second over the first kShortFight and the first
    // kLongFight seconds from your first hit (going down early counts against both).
    double shortDps = 0, longDps = 0;
    std::array<double, SrcCount> shareBySource{};
    std::array<double, 3> shareByType{};  // physical, magic, true: checked against real post-game damage splits
};
Summary summarize(const std::vector<Result>& results);

// What a build search ranks builds by: damage per second (the default), or per fight the damage you
// take, the damage you mitigate, the Health you restore, the damage your shields absorb, or the seconds
// of crowd control you deal.
enum class Metric { Damage, Taken, Mitigated, Healing, Cc, Shielding };
bool parseMetric(const std::string& name, Metric& out);
double metricOf(const Result& r, Metric m);
double metricOf(const Summary& s, Metric m);

struct Ranked {
    Build build;
    Summary summary;
};

// Searches item builds (boots + legendarySlots legendaries) and then augments for
// the highest mean DPS over the whole fight (dying early counts against a build), or
// the highest per-fight value of another metric.
// Uses the same fights for every build (common random numbers) so small
// differences are real differences, not noise. threads > 1 splits the work.
// With lib.optimizer.smart it runs the slower, wider smart search instead.
std::vector<Ranked> optimize(const Library& lib, const ChampionKit& champ, const Scenario& sc, int threads,
                             int top = 5, Metric metric = Metric::Damage);

// A champion's most popular full build in real games (the enemy pool's), or none.
Build popularBuild(const Library& lib, const ChampionKit& champ);

// 5v5: you and four allies against five enemies. Every champion plays its own fight against
// the other team, which says how much damage per second it deals to them and how much it can
// take; then the teams trade that damage, each side hitting the other's front line first.
using TeamPick = std::pair<const ChampionKit*, Build>;
struct TeamMember {
    const ChampionKit* kit = nullptr;
    Build build;
    Scenario scenario;  // this champion's own fight against the other team
    Summary summary;
    double share = 0;          // share of its team's damage
    double teamTimeAlive = 0;  // mean seconds standing in the 5v5 (to the end of the fight if it survives)
    double teamSurvival = 0;   // share of 5v5 fights it's still standing at the end
};
struct TeamEvent {
    double t = 0;
    int side = 0;    // 0 your team, 1 the enemy team
    size_t index = 0;  // who went down
};
struct TeamResult {
    std::vector<TeamMember> members, foes;
    double teamDps = 0, enemyDps = 0;
    double damageScale = 1;           // both teams' damage per second is scaled by this in the 5v5
    double fightLength = 0;           // median seconds until one team is down
    double winRate = 0;               // fights your team wins (a fight still going at 120 s counts half)
    std::vector<TeamEvent> timeline;  // who goes down when, in a median-length fight
    // runTeam5 with a trace: the traced fight's trial, winner (0 yours, 1 theirs, -1 both standing), length, deaths.
    uint64_t traceTrial = 0;
    int traceWinner = -1;
    double traceLength = 0;
    std::vector<TeamEvent> traceTimeline;
    std::array<double, 2> traceHpLeft{};  // each side's Health left at the end, as a share of its maximum
};
// The enemy team when none is given: the five most likely enemies that aren't on your team,
// each with its most popular build.
std::vector<TeamPick> defaultEnemyTeam(const Library& lib, const std::vector<TeamPick>& allies);
// threads: fights played at once (native builds; the browser build plays them one by one). Any number gives the same
// result, byte for byte.
TeamResult runTeam(const Library& lib, const std::vector<TeamPick>& allies, const std::vector<TeamPick>& enemies, int trials,
                   int threads = 1);
// The true 5v5 (README.md "True 5v5"): all ten champions play one fight together, each with its whole kit, items
// and augments; damage, crowd control, heals, shields, buffs, kills and assists go between them. Same result shape as
// runTeam (share: of its team's damage over all trials). trace: also records one fight (traceTrial, or -1 for the
// median-length one) per champion, each from its own view (TraceEvent::target = the other team's index).
TeamResult runTeam5(const Library& lib, const std::vector<TeamPick>& allies, const std::vector<TeamPick>& enemies, int trials,
                    std::array<std::vector<FightTrace>, 2>* trace = nullptr, uint64_t traceTrial = static_cast<uint64_t>(-1),
                    int threads = 1);
// Runs fn(0) .. fn(n - 1), split over up to `threads` threads (one by one in the browser build). fn must only write its
// own slot of any shared output, so the order the calls run in can't change a result.
void parallelFor(int n, int threads, const std::function<void(int)>& fn);
// runTrials(lib, champ, build, sc, 0, n) split over threads: the same results in the same order.
std::vector<Result> runTrialsOn(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc, int n,
                                int threads);

// The command line (champ_main.cpp): mayhem_sim's main, also run by the C interface (mayhem_capi.h).
int cliMain(int argc, char** argv);

}  // namespace mayhem
