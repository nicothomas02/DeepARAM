#include "champ.hpp"
#include "simio.hpp"

#include <algorithm>
#include <cmath>
#include <cctype>
#include <cstdlib>
#include <deque>
#include <exception>
#include <fstream>
#include <memory>
#include <optional>
#include <numeric>
#include <set>
#include <sstream>
#include <stdexcept>
#include <utility>
#include <mutex>
#include <type_traits>
#if MAYHEM_THREADS
#include <thread>
#endif

#include "rng.hpp"

namespace mayhem {

const char* const kSourceNames[SrcCount] = {"Basic attacks", "Q", "W", "E", "R", "Items and augments", "Passive"};

double get(const Bag& b, std::string_view key, double fallback) {
    auto it = b.find(key);
    return it == b.end() ? fallback : it->second;
}

namespace {
// Fast reads of a fight's summed effects (Fight::fx): each call site's key gets a small number the first time it runs
// (thread-safe), and each fight keeps the looked-up values in a flat array by that number, so a read in the fight's
// hot loop is an array index instead of a string search in the map. The value is the map's, so results don't change.
int fxKeyId(const char* key) {
    static std::mutex mu;
    static std::map<std::string, int, std::less<>> ids;
    std::lock_guard<std::mutex> lock(mu);
    return ids.emplace(key, static_cast<int>(ids.size())).first->second;
}
}  // namespace
// FX("key") / FXOR("key", fallback) inside Fight: get(fx_, "key"[, fallback]) through the fight's cache (fxRead).
#define FX_ID(key) ([] { static const int fxId = fxKeyId(key); return fxId; }())
#define FX(key) fxRead(FX_ID(key), key, 0.0)
#define FXOR(key, fallback) fxRead(FX_ID(key), key, fallback)

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

namespace {

std::string readFile(const std::string& path) {
    std::string data;
    if (!simio::readFile(path, data)) throw std::runtime_error("cannot open " + path);
    return data;
}

std::string dirOf(const std::string& path) {
    const auto slash = path.find_last_of("/\\");
    return slash == std::string::npos ? std::string(".") : path.substr(0, slash);
}

std::string lower(std::string s) {
    for (auto& ch : s) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    std::string out;
    for (char ch : s)
        if (std::isalnum(static_cast<unsigned char>(ch))) out += ch;
    return out;
}

Bag bagOf(const json::Value& v) {
    Bag b;
    for (const auto& [k, x] : v.obj)
        if (x.isNumber()) b[k] = x.asNumber();
    return b;
}

double ruleValue(const json::Value& rules, const char* key, double fallback) {
    const json::Value& r = rules[key];
    if (r.isObject()) return r["value"].asNumber(fallback);
    return r.asNumber(fallback);
}

std::map<std::string, Effect> loadEffects(const json::Value& obj, const char* defaultSlot) {
    std::map<std::string, Effect> out;
    for (const auto& [key, v] : obj.obj) {
        if (!v.isObject()) continue;
        Effect e;
        e.key = key;
        e.name = v["name"].asString(key);
        e.id = static_cast<int>(v["id"].asNumber(0));
        e.slot = v["slot"].asString(defaultSlot);
        e.rarity = v["rarity"].asString();
        e.cost = v["cost"].asNumber(0);
        e.confidence = v["confidence"].asString("approx");
        for (const auto& r : v["roles"].arr) e.roles.push_back(r.asString());
        e.stats = bagOf(v["stats"]);
        e.effects = bagOf(v["effects"]);
        e.destiny = bagOf(v["destiny"]);
        e.needsItem = v["requires_item"].asString();
        for (const auto& g : v["groups"].arr) e.groups.push_back(g.asString());
        e.bind = v["spell_bind"].asString();
        for (const auto& [cid, s] : v["card_slots"].obj)
            if (const std::string sl = s.asString(); !sl.empty()) e.cardSlots[cid] = sl[0];
        e.headliner = v["headliner"].asString();
        for (const auto& it : v["lifts_limit"].arr) e.liftsItems.push_back(it.asString());
        e.transformsInto = v["transforms_into"].asString();
        out[key] = e;
    }
    return out;
}

Area areaOf(const std::string& s) {
    if (s == "aoe") return Area::Aoe;
    if (s == "line") return Area::Line;
    return Area::Single;
}

Geometry geometryOf(const json::Value& g, Area area, double attackRange) {
    Geometry geo;
    const std::string shape = g["shape"].asString();
    geo.shape = shape == "line" ? Shape::Line : shape == "circle" ? Shape::Circle : shape == "cone" ? Shape::Cone
                : shape == "single"                                                     ? Shape::Single
                : area == Area::Line ? Shape::Line : area == Area::Aoe ? Shape::Circle : Shape::Single;
    geo.range = g["range"].asNumber(0);
    geo.radius = g["radius"].asNumber(geo.shape == Shape::Circle ? 250 : 0);
    geo.width = g["width"].asNumber(geo.shape == Shape::Line ? 80 : 0);
    geo.angle = g["angle"].asNumber(geo.shape == Shape::Cone ? 45 : 0);
    geo.speed = g["speed"].asNumber(0);
    geo.onSelf = g["on_self"].asBool(false);
    geo.selfBuff = g["self_buff"].asBool(false);
    geo.stops = g["stops"].asBool(false);
    geo.missileStops = g["missile_stops"].asBool(false);
    const std::string move = g["move"].asString();
    geo.move = move == "dash" ? Move::Dash : move == "blink" ? Move::Blink : Move::None;
    if (geo.range <= 0 && !geo.onSelf) geo.range = std::max(600.0, attackRange + 100);
    if (geo.selfBuff) geo.range = attackRange;
    return geo;
}

// veilSlots: the slots data/targetability.json gives a veil (Pyke W's Camouflage), kept even when they do nothing else.
ChampionKit loadChampion(const json::Value& c, const Rules& rules, const std::string& veilSlots = "") {
    ChampionKit k;
    k.id = c["id"].asString();
    k.name = c["name"].asString(k.id);
    k.championId = static_cast<int>(c["champion_id"].asNumber(0));
    k.role = c["role"].asString("fighter");
    k.ranged = c["ranged"].asBool(false);
    k.parseQuality = c["parse_quality"].asString();
    const json::Value& s = c["stats"];
    k.hp = s["hp"].asNumber(k.hp);
    k.hpG = s["hp_per_level"].asNumber(k.hpG);
    k.hpRegen = s["hp_regen"].asNumber(k.hpRegen);
    k.hpRegenG = s["hp_regen_per_level"].asNumber(k.hpRegenG);
    k.armor = s["armor"].asNumber(k.armor);
    k.armorG = s["armor_per_level"].asNumber(k.armorG);
    k.mr = s["mr"].asNumber(k.mr);
    k.mrG = s["mr_per_level"].asNumber(k.mrG);
    k.ad = s["ad"].asNumber(k.ad);
    k.adG = s["ad_per_level"].asNumber(k.adG);
    k.as = s["attack_speed"].asNumber(k.as);
    k.asG = s["attack_speed_per_level"].asNumber(k.asG);
    k.asRatio = s["attack_speed_ratio"].asNumber(k.as);
    k.attackRange = s["attack_range"].asNumber(k.ranged ? 550 : 125);
    k.moveSpeed = s["move_speed"].asNumber(k.moveSpeed);
    k.windup = std::clamp(s["attack_windup"].asNumber(0.3), 0.05, 0.6);
    k.windupMod = s["attack_windup_mod"].asNumber(1.0);
    const json::Value& m = c["mayhem"];
    k.damageDealt = m["damage_dealt"].asNumber(1.0);
    k.damageTaken = m["damage_taken"].asNumber(1.0);
    k.mayhemAh = m["ability_haste"].asNumber(0.0);
    k.mayhemAs = m["attack_speed"].asNumber(0.0);
    k.mayhemHealing = m["healing"].asNumber(1.0);
    k.mayhemShielding = m["shielding"].asNumber(1.0);
    k.mayhemTenacity = std::clamp(m["tenacity"].asNumber(0.0), 0.0, 1.0);
    k.markShare = std::clamp(c["summoners"]["mark"].asNumber(0.0), 0.0, 1.0);
    k.takedownsPm = std::max(0.0, c["takedowns_pm"].asNumber(0.0));
    const json::Value& res = c["resource"];
    const std::string kind = res["kind"].asString("none");
    k.resource = kind == "mana" ? 1 : kind == "energy" ? 2 : 0;
    k.mana = res["pool"].asNumber(0);
    k.manaG = res["pool_per_level"].asNumber(0);
    k.manaRegen = res["regen"].asNumber(0);
    k.manaRegenG = res["regen_per_level"].asNumber(0);
    k.kitStats = bagOf(c["kit"]["stats"]);
    k.kitEffects = bagOf(c["kit"]["effects"]);
    k.killStat = c["kill_stats"]["stat"].asString("");
    k.killStatUnit = c["kill_stats"]["unit"].asNumber(0);
    k.killStatLarge = c["kill_stats"]["large"].asNumber(0);
    k.killStatChampion = c["kill_stats"]["champion"].asNumber(0);
    const json::Value& d = c["death"];
    k.deathAct = d["act"].asNumber(0.0);
    k.reviveFrac = d["revive_frac"].asNumber(0.0);
    k.reviveDelay = d["revive_delay"].asNumber(0.0);
    k.deathChance = d["chance"].asNumber(1.0);
    k.deathNeedsR = d["needs_r"].asBool(false);
    k.deathNeedsStacks = static_cast<int>(d["needs_stacks"].asNumber(0));
    k.deathAs = d["as"].asNumber(0.0);
    k.deathOnhitMaxHp = d["onhit_max_hp"].asNumber(0.0);
    k.deathAbilities = d["abilities"].asBool(true);
    const json::Value& cn = c["cn"];
    if (cn.isObject()) {
        k.hasCn = true;
        k.cnDamageShare = cn["damage_share"].asNumber(0.2);
        k.cnTakenShare = cn["damage_taken_share"].asNumber(0.2);
        k.cnWeight = cn["weight"].asNumber(0.0);
        k.cnWinRate = cn["win_rate"].asNumber(0.5);
    }
    auto hitOf = [](const json::Value& h) {
        Hit hit;
        const std::string type = h["type"].asString("magic");
        hit.type = type == "physical" ? DamageType::Physical : type == "true" ? DamageType::True : DamageType::Magic;
        const std::string target = h["target"].asString("flat");
        hit.target = target == "target_max_hp"       ? HitTarget::MaxHp
                     : target == "target_current_hp" ? HitTarget::CurrentHp
                     : target == "target_missing_hp" ? HitTarget::MissingHp
                                                     : HitTarget::Flat;
        hit.perSecond = h["per_second"].asBool(false);
        hit.over = h["over"].asNumber(0);
        hit.calc = h["calc"].asString();
        hit.scaling = bagOf(h["scaling"]);
        if (h["by_rank"].isArray())
            for (const auto& r : h["by_rank"].arr) hit.byRank.push_back(bagOf(r));
        if (h["stack_adds"].isObject()) hit.stackAdds = bagOf(h["stack_adds"]);
        hit.whileSlots = h["while"].asString("");
        if (h["true_share"].isObject()) {
            hit.trueShare = h["true_share"]["base"].asNumber(0);
            hit.trueSharePerLevel = h["true_share"]["per_level"].asNumber(0);
        } else {
            hit.trueShare = h["true_share"].asNumber(0);
        }
        return hit;
    };
    for (const auto& p : c["passives"].arr) {
        Passive ps;
        const std::string t = p["trigger"].asString("attack");
        ps.trigger = t == "ability" ? Passive::Trigger::Ability : t == "hit" ? Passive::Trigger::Hit
                     : t == "after_ability" ? Passive::Trigger::AfterAbility : t == "pickup" ? Passive::Trigger::Pickup
                     : Passive::Trigger::Attack;
        ps.every = std::max(1, static_cast<int>(p["every"].asNumber(1)));
        ps.cooldown = std::max(0.0, p["cooldown"].asNumber(0));
        ps.perTarget = p["per_target"].asBool(false);
        ps.needsStunned = p["needs_stunned"].asBool(false);
        ps.legs = std::max(0, static_cast<int>(p["legs"].asNumber(0)));
        ps.charges = std::max(1, static_cast<int>(p["charges"].asNumber(1)));
        ps.maxCharges = std::max(1, static_cast<int>(p["max_charges"].asNumber(1)));
        ps.aoe = p["aoe"].asBool(false);
        if (p["line"].isObject()) {
            ps.lineLength = p["line"]["length"].asNumber(0);
            ps.lineWidth = p["line"]["width"].asNumber(0);
            ps.lineAngle = p["line"]["angle"].asNumber(0);
        }
        ps.belowHp = p["below_hp"].asNumber(0);
        ps.abilityCdr = std::max(0.0, p["ability_cdr"].asNumber(0));
        ps.restore = p["restore"].asNumber(0);
        ps.basicCdr = std::max(0.0, p["basic_cdr"].asNumber(0));
        ps.needsHit = p["needs_hit"].asBool(false);
        ps.onHitEff = std::max(0.0, p["onhit"].asNumber(0));
        ps.crits = p["crits"].asBool(false);
        ps.chargedAs = std::max(0.0, p["charged_as"].asNumber(0));
        ps.chargeDuration = std::max(0.0, p["charge_duration"].asNumber(0));
        ps.aoeRadius = p["aoe_radius"].asNumber(350);
        ps.critMult = std::max(0.0, p["crit_mult"].asNumber(0));
        ps.onHitExtra = std::max(0, static_cast<int>(p["onhit_extra"].asNumber(0)));
        ps.ownInstance = p["own_instance"].asBool(false);
        if (const std::string rs = p["ready_slot"].asString(); !rs.empty()) ps.readySlot = rs[0];
        ps.stackTick = std::max(0.0, p["stack_tick"].asNumber(0));
        ps.abilityDamage = p["ability_damage"].asBool(false);
        ps.onHitEffect = p["onhit_effect"].asBool(false);
        ps.unseen = p["unseen"].asBool(false);
        ps.within = std::max(0.0, p["within"].asNumber(0));
        ps.slots = p["slots"].asString("");
        ps.missingAmp = std::max(0.0, p["missing_amp"].asNumber(0));
        ps.missingMax = std::max(0.0, p["missing_max"].asNumber(0));
        ps.lifestealEff = std::max(0.0, p["lifesteal_eff"].asNumber(0));
        for (const auto& h : p["hits"].arr) ps.hits.push_back(hitOf(h));
        for (const auto& h : p["aoe_hits"].arr) ps.aoeHits.push_back(hitOf(h));
        if (!ps.hits.empty()) k.passives.push_back(ps);
    }
    // One ability from its JSON; keep says whether it does anything the fight models. A variant
    // (one of several versions of a slot) leaves the champion's crowd control and ratios alone.
    auto abilityOf = [&](const json::Value& a, bool variant, bool& keep) {
        Ability ab;
        const std::string slot = a["slot"].asString("Q");
        ab.slot = slot.empty() ? 'Q' : slot[0];
        ab.name = a["name"].asString();
        ab.cooldown = a["cooldown"].asNumber(10);
        ab.rank = static_cast<int>(a["rank"].asNumber(0));
        if (a["cooldown_by_rank"].isArray())
            for (const auto& r : a["cooldown_by_rank"].arr) ab.cooldownByRank.push_back(r.asNumber(ab.cooldown));
        ab.ammo = std::max(1, (int)a["ammo"].asNumber(1));
        ab.ammoGap = std::max(0.0, a["ammo_gap"].asNumber(0));
        ab.castTime = std::clamp(a["cast_time"].asNumber(0.25), rules.castMin, rules.castMax);
        ab.lock = std::max(0.0, a["lock"].asNumber(0));
        ab.castFromAttack = a["cast_from_attack"].asNumber(0);
        ab.attackReset = a["attack_reset"].asBool(false);
        ab.attackBuffDuration = a["attack_buff_duration"].asBool(false);
        ab.createsTerrain = a["creates_terrain"].asBool(false);
        ab.castEveryAttacks = static_cast<int>(a["cast_every_attacks"].asNumber(0));
        ab.ccEvery = std::max(1, static_cast<int>(a["cc_every"].asNumber(1)));
        ab.needsAirborne = a["needs_airborne"].asBool(false);
        ab.needsHit = std::max(0.0, a["needs_hit"].asNumber(0));
        ab.noCritFlat = std::max(0.0, a["no_crit_flat"].asNumber(0));
        const json::Value& cc = a["cc"];
        if (cc.isObject()) {
            ab.cc = cc["type"].asString();
            ab.ccDuration = cc["duration"].asNumber(1.0);
            ab.ccSlow = cc["amount"].asNumber(0.3);
            if (!variant && ab.cc != "slow" && ab.cc != "silence" && ab.cc != "root") k.hardCc.push_back({ab.slot, ab.cc});
        }
        if (a["heal"].isObject()) ab.heal = bagOf(a["heal"]["scaling"]);
        if (a["minion_hit"].isObject()) ab.minionHit = bagOf(a["minion_hit"]["scaling"]);
        ab.killStacksUnit = a["kill_stacks"]["unit"].asNumber(0);
        ab.killStacksLarge = a["kill_stacks"]["large"].asNumber(0);
        if (a["heal_dealt"].isObject()) ab.healDealt = bagOf(a["heal_dealt"]);
        ab.healOfListed = a["heal_of_listed"].asBool(false);
        if (a["heal_missing"].isObject()) {
            ab.healMissing = a["heal_missing"]["share"].asNumber(0);
            ab.healMissingMax = static_cast<int>(a["heal_missing"]["max_hits"].asNumber(0));
            ab.healOnHit = ab.healMissingMax > 0;
        }
        if (a["heal_over"].isObject()) {
            ab.healOver = bagOf(a["heal_over"]["scaling"]);
            ab.healOverDuration = std::max(0.1, a["heal_over"]["duration"].asNumber(1));
        }
        ab.healDuration = std::clamp(a["heal_duration"].asNumber(0.0), 0.0, 30.0);
        ab.cost = a["cost"].asNumber(0);
        if (a["shield"].isObject()) {
            ab.shield = bagOf(a["shield"]["scaling"]);
            ab.shieldDuration = a["shield"]["duration"].asNumber(2.5);
        }
        ab.duration = a["duration"].asNumber(0);
        ab.area = areaOf(a["area"].asString());
        ab.geo = geometryOf(a["geometry"], ab.area, k.attackRange);
        // A dash that empowers the next basic attack (next_attack, League wiki: Vayne's Tumble, Ekko's Phase Dive): its
        // damage lands on the attack's target, so it is cast when the target stands within the dash plus the attack's
        // reach (next_attack_range: the attack's bonus range, Phase Dive +300), and hits that target alone.
        if (a["next_attack"].asBool(false)) {
            ab.geo.range += k.attackRange + std::max(0.0, a["next_attack_range"].asNumber(0));
            ab.geo.shape = Shape::Single;
            ab.area = Area::Single;
        }
        ab.onhitEvery = static_cast<int>(a["onhit_every"].asNumber(0));
        ab.casts = std::max(1, static_cast<int>(a["casts"].asNumber(1)));
        ab.recastGap = std::max(0.0, a["recast_gap"].asNumber(0));
        ab.recastWindow = std::max(ab.recastGap, a["recast_window"].asNumber(4));
        ab.afterAttacks = static_cast<int>(a["after_attacks"].asNumber(0));
        ab.perStackCalc = a["per_stack_calc"].asString("");
        ab.perStackCashout = static_cast<int>(a["per_stack_cashout"].asNumber(0));
        ab.perStackOffset = static_cast<int>(a["per_stack_offset"].asNumber(-1));
        ab.perStackMax = static_cast<int>(a["per_stack_max"].asNumber(0));
        ab.perStackShare = a["per_stack_share"].asNumber(0);
        ab.perStackFromHits = a["per_stack_from_hits"].asNumber(0);
        const json::Value& ss = a["self_stacks"];
        ab.selfStackMax = static_cast<int>(ss["max"].asNumber(0));
        ab.selfStackDuration = ss["duration"].asNumber(0);
        ab.selfStackCd = ss["cooldown_cut"].asNumber(0);
        ab.selfStackDmg = ss["damage"].asNumber(0);
        ab.selfStackDmgBonusAd = ss["damage_bonus_ad"].asNumber(0);
        ab.passivePerHit = a["passive_per_hit"].asBool(false);
        ab.toggle = a["toggle"].asBool(false);
        ab.once = a["once"].asBool(false);
        ab.minionStacks = a["stacks_from_minions"].asBool(false);
        ab.marks = std::max(1, static_cast<int>(a["marks"].asNumber(1)));
        ab.uptime = std::max(0.0, a["uptime"].asNumber(0));
        ab.lockCasts = a["lock_casts"].asBool(false);
        ab.takedownCast = a["takedown_cast"].asBool(false);
        if (a["placed"].isObject()) {
            const json::Value& pl = a["placed"];
            ab.placed = true;
            ab.placedForm = pl["form"].asNumber(0);
            ab.placedForming = pl["forming_mult"].asNumber(1);
            ab.placedFormed = pl["formed_mult"].asNumber(1);
            ab.placedTether = pl["tether"].asNumber(1e9);
            ab.placedDrain = pl["drain"].asNumber(0);
        }
        ab.trail = std::max(0.0, a["trail"].asNumber(0));
        ab.linger = std::max(0.0, a["linger"].asNumber(0));
        ab.ramp = a["ramp"].asNumber(0);
        ab.noHaste = a["no_haste"].asBool(false);
        ab.refundOnly = a["cast_for_refund"].asBool(false);
        ab.killReset = a["kill_reset"].asBool(false);
        ab.dashSpeedBonus = a["dash_speed_bonus"].asNumber(0);
        ab.spinning = a["spinning"].asBool(false);
        ab.crits = a["crits"].asBool(false);
        ab.appliesOnHit = a["applies_onhit"].asBool(false);
        // The game files' own on-hit effectiveness (spell value OnHitRatio: Akshan's E and R at 30% since 26.24), and
        // later strikes of the cast that apply on-hit again (Comeuppance's bullets); these win over the wiki list.
        if (const double eff = a["onhit_eff"].asNumber(0); eff > 0) {
            ab.appliesOnHit = true;
            ab.onHitEff = eff;
            ab.onHitFromData = true;
            ab.onHitRepeat = std::max(0, static_cast<int>(a["onhit_repeat"].asNumber(0)));
            ab.onHitRepeatEff = ab.onHitRepeat > 0 ? eff : 0.0;
        }
        ab.canCrit = a["can_crit"].asBool(false);
        ab.unitTargeted = a["targeting"].isString() && (a["targeting"].asString().empty() || a["targeting"].asString() == "Target");
        ab.critPartial = std::max(0.0, a["crit_partial"].asNumber(0));
        ab.lifestealEff = std::max(0.0, a["lifesteal_eff"].asNumber(0));
        ab.asCdPer = std::max(0.0, a["as_cd_per"].asNumber(0));
        ab.asCdMax = std::clamp(a["as_cd_max"].asNumber(0), 0.0, 1.0);
        ab.feathers = std::max(0, static_cast<int>(a["feathers"].asNumber(0)));
        ab.featherRecall = a["feather_recall"].asBool(false);
        ab.ally = a["ally"].asBool(false);
        if (a["ally_heal"].isObject()) ab.allyHeal = bagOf(a["ally_heal"]["scaling"]);
        if (a["ally_shield"].isObject()) ab.allyShield = bagOf(a["ally_shield"]["scaling"]);
        if (const auto& b = a["ally_buff"]; b.isObject()) {
            if (b["ad"].isObject()) ab.allyBuffAd = bagOf(b["ad"]);
            if (b["ap"].isObject()) ab.allyBuffAp = bagOf(b["ap"]);
            if (b["as"].isObject()) ab.allyBuffAs = bagOf(b["as"]);
            if (b["ah"].isObject()) ab.allyBuffAh = bagOf(b["ah"]);
            if (b["onhit"].isObject()) ab.allyBuffOnhit = bagOf(b["onhit"]);
            if (b["amp"].isObject()) ab.allyBuffAmp = bagOf(b["amp"]);
            ab.allyBuffDuration = std::max(0.0, b["duration"].asNumber(0));
            ab.allyBuffAllies = std::clamp(b["allies"].asNumber(1), 0.0, 4.0);
            ab.allyBuffAttacks = std::max(0.0, b["attacks"].asNumber(0));
        }
        ab.invuln = a["invuln"].asNumber(0);
        ab.refund = a["refund"].asNumber(0);
        ab.resets = a["resets"].asString("");
        ab.resetsOnHit = a["resets_on_hit"].asBool(false);
        ab.soloMult = a["solo_mult"].asNumber(1);
        ab.split = std::max(0.0, a["split"].asNumber(0));
        ab.missingAmp = a["missing_amp"].asNumber(0);
        ab.missingMax = a["missing_max"].asNumber(0);
        ab.missingIsolated = a["missing_isolated"].asBool(false);
        ab.placeholder = a["placeholder"].asBool(false);
        ab.summon = a["summon"].asString("");
        if (const json::Value& sd = a["soldiers"]; sd.isObject()) {
            ab.soldierModel = sd["model"].asString("");
            ab.soldierStay = sd["stay"].asNumber(10);
            ab.soldierCharges = static_cast<int>(sd["charges"].asNumber(2));
            ab.soldierRange = sd["range"].asNumber(525);
            ab.soldierReach = sd["reach"].asNumber(375);
            ab.soldierTether = sd["tether"].asNumber(660);
        }
        ab.movesSoldiers = a["moves_soldiers"].asBool(false);
        if (const json::Value& w = a["soldier_wall"]; w.isObject()) {
            ab.wallCount = static_cast<int>(w["count"].asNumber(0));
            ab.wallWidth = w["width"].asNumber(0);
            ab.wallStay = w["stay"].asNumber(5);
            ab.wallAhead = w["ahead"].asNumber(400);
        }
        if (const json::Value& pet = a["pet"]; pet.isObject()) {
            ab.petDuration = pet["duration"].asNumber(0);
            ab.petModel = pet["model"].asString("");
            ab.petAs = std::max(0.1, pet["attack_speed"].asNumber(1));
            ab.petSlamEvery = static_cast<int>(pet["slam_every"].asNumber(0));
            ab.petSlamCd = pet["slam_cooldown"].asNumber(0);
            ab.petSlamCc = pet["slam_cc"].asNumber(0);
            ab.petAround = std::max(0.0, pet["around"].asNumber(0));
            ab.petSustain = std::max(0.0, pet["sustain"].asNumber(0));
            if (pet["heal"].isObject()) ab.petHeal = bagOf(pet["heal"]);
            for (const auto& h : pet["hits"].arr) ab.petHits.push_back(hitOf(h));
            for (const auto& h : pet["slam"].arr) ab.petSlam.push_back(hitOf(h));
            ab.petCount = std::max(1, static_cast<int>(pet["count"].asNumber(1)));
            ab.petCountMax = std::max(0, static_cast<int>(pet["count_max"].asNumber(0)));
            ab.petPerOtherCast = std::max(0, static_cast<int>(pet["per_other_cast"].asNumber(0)));
            ab.petAfterCasts = std::max(0, static_cast<int>(pet["after_casts"].asNumber(0)));
            ab.petStack = pet["stack"].asBool(false);
            if (pet["hp"].isObject()) ab.petHp = bagOf(pet["hp"]);
            if (const json::Value& f = pet["feeds"]; f.isObject() && !f["slot"].asString("").empty()) {
                ab.petFeedSlot = f["slot"].asString("")[0];
                ab.petFeedCount = std::max(0, static_cast<int>(f["count"].asNumber(0)));
            }
        }
        ab.critRefund = std::max(0.0, a["crit_refund"].asNumber(0));
        ab.attackCdr = std::max(0.0, a["attack_cdr"].asNumber(0));
        ab.readyDelay = std::max(0.0, a["ready_delay"].asNumber(0));
        if (a["range_scale"].isObject()) {
            ab.rangeFrom = a["range_scale"]["from"].asNumber(0);
            ab.rangeTo = a["range_scale"]["to"].asNumber(0);
            ab.rangeMax = a["range_scale"]["max"].asNumber(1);
        }
        if (a["mark"].isObject()) {
            ab.markDuration = a["mark"]["duration"].asNumber(0);
            ab.markShare = a["mark"]["share"].asNumber(0);
            const std::string mt = a["mark"]["type"].asString("physical");
            ab.markType = mt == "true" ? DamageType::True : mt == "magic" ? DamageType::Magic : DamageType::Physical;
            ab.markPost = a["mark"]["post_mitigation"].asBool(false);
        }
        if (const json::Value& d = a["debuff"]; d.isObject()) {
            ab.debuffDuration = std::max(0.0, d["duration"].asNumber(0));
            ab.debuffMr = std::clamp(d["mr_shred"].asNumber(0), 0.0, 1.0);
            ab.debuffArmor = std::clamp(d["armor_shred"].asNumber(0), 0.0, 1.0);
            ab.debuffArmorFlat = std::max(0.0, d["armor_reduce"].asNumber(0));
            ab.debuffMrFlat = std::max(0.0, d["mr_reduce"].asNumber(0));
            ab.debuffAmp = std::max(0.0, d["damage_taken"].asNumber(0));
            ab.debuffOwnHits = d["own_hits"].asBool(false);
            ab.debuffAmpTrue = d["amp_true"].asBool(true);
            ab.debuffUpfront = std::clamp(d["upfront"].asNumber(1), 0.0, 1.0);
            ab.debuffRamp = std::max(0.0, d["ramp"].asNumber(0));
            ab.debuffAsCut = std::clamp(d["attack_speed_cut"].asNumber(0), 0.0, 1.0);
            ab.debuffWeak = std::clamp(d["damage_dealt_cut"].asNumber(0), 0.0, 1.0);
        }
        if (a["grit"].isObject()) {
            const json::Value& g = a["grit"];
            ab.gritCap = g["cap"].asNumber(0);
            ab.gritRatio = g["ratio"].asNumber(0);
            ab.gritPer100BonusAd = g["per_100_bonus_ad"].asNumber(0);
            ab.gritHold = g["hold"].asNumber(4);
            ab.gritDecay = g["decay"].asNumber(0.3);
            ab.gritShieldDuration = g["shield_duration"].asNumber(3);
        }
        if (a["buff"].isObject()) {
            const json::Value& b = a["buff"];
            ab.buffDuration = b["duration"].asNumber(0);
            ab.buffAs = b["as"].asNumber(0);
            ab.buffLiftsAsCap = b["lifts_as_cap"].asBool(false);
            ab.buffAd = b["ad"].asNumber(0);
            ab.buffBonusAdPct = b["bonus_ad_pct"].asNumber(0);
            ab.buffAttackMult = b["attack_mult"].asNumber(1);
            ab.buffVamp = b["omnivamp"].asNumber(0);
            ab.buffHealAmp = b["heal_amp"].asNumber(0);
            for (const auto& [k, v] : b.obj)
                if (v.isNumber()) ab.buffStats[k] = v.asNumber();
        }
        ab.toTerrain = a["to_terrain"].asBool(false);
        ab.procModifierBug = a["on_attack_modifier_bug"].asBool(false);

        // Which tooltip numbers count: the first main number fully, repeats of the
        // same formula fully (e.g. Ahri Q out and back), other numbers at
        // extraHitWeight. Alternatives (empowered/maximum versions) only when an
        // ability has nothing else.
        std::vector<Hit> main, alts;
        for (const auto& h : a["hits"].arr) {
            Hit hit = hitOf(h);
            (h["alt"].asBool(false) ? alts : main).push_back(hit);
        }
        const json::Value& ws = a["wall_stun"];
        if (ws.isObject()) {
            ab.wallReach = ws["reach"].asNumber(0);
            ab.wallFree = ws["aim"].asString() == "free";
            ab.wallOrSecond = ws["or_second_hit"].asBool(false);
            if (ws["else"].isObject()) {
                ab.elseCc = ws["else"]["type"].asString();
                ab.elseCcDuration = ws["else"]["duration"].asNumber(0.25);
                ab.elseCcSlow = ws["else"]["amount"].asNumber(0.3);
            }
            // The wall's bonus damage: the last number of that name (Poppy E lists the same tackle twice).
            for (const auto& nm : ws["hits"].arr) {
                const std::string name = nm.asString();
                for (auto* list : {&main, &alts}) {
                    auto it = std::find_if(list->rbegin(), list->rend(), [&](const Hit& h) { return h.calc == name; });
                    if (it == list->rend()) continue;
                    Hit wh = *it;
                    wh.weight = ws["weight"].asNumber(1.0);  // Gnar R: wall damage replaces the main hit
                    ab.wallHits.push_back(wh);
                    list->erase(std::next(it).base());
                    break;
                }
            }
        }
        if (main.empty() && !alts.empty()) main.push_back(alts.front());
        std::set<std::string> seen;
        bool first = true;
        for (auto& hit : main) {
            if (first || seen.count(hit.calc)) hit.weight = 1.0;
            else hit.weight = hit.target == HitTarget::Flat ? rules.extraHitWeight : 1.0;
            // A percent-health part usually belongs to the main hit, so it counts fully.
            first = false;
            seen.insert(hit.calc);
            ab.hits.push_back(hit);
        }
        // A toggle's numbers are per second, whatever its tooltip's wording.
        if (ab.toggle)
            for (auto& hit : ab.hits) hit.perSecond = true;
        bool allPerSecond = !ab.hits.empty();
        for (const auto& hit : ab.hits) allPerSecond &= hit.perSecond;
        ab.aura = ab.toggle || (allPerSecond && ab.cooldown < 1.0 && ab.onhitEvery == 0);
        if (!ab.aura && ab.onhitEvery == 0) ab.cooldown = std::max(ab.cooldown, rules.minCooldown);
        if (!variant)
            for (const auto& hit : ab.hits) {
                k.apRatios += get(hit.scaling, "ap") * hit.weight;
                k.adRatios += get(hit.scaling, "bonus_ad") * hit.weight;
            }
        // A heal-only ability kept when marked, so casting it charges after-ability passives (Taric Q).
        const bool healCast = ab.hits.empty() && !ab.heal.empty() && a["cast_for_heal"].asBool(false);
        // A self-heal read from its missing-Health or over-time text (Gangplank W, Dr. Mundo R) is kept and cast
        // once you are missing at least what it would restore, so it isn't wasted.
        ab.healWhenHurt = ab.hits.empty() && !ab.ally && (ab.healMissing > 0 || ab.healOverDuration > 0);
        // An ultimate with no modeled effect is still cast (on yourself), so augments that act on
        // casting R work; a dash with no damage still carries you (and sets off dash augments).
        const bool bareUlt = ab.hits.empty() && ab.slot == 'R';
        const bool bareDash = ab.hits.empty() && ab.geo.move != Move::None;
        // A slot that only turns you untargetable or unseen (Pyke W, Vladimir W without damage) is cast on yourself.
        const bool bareVeil = !variant && ab.hits.empty() && veilSlots.find(ab.slot) != std::string::npos;
        // A heal or shield for allies with no damage (Soraka W, Milio W, Kayle W) is cast on cooldown: a Mayhem team
        // always has someone to heal, and supports' items react to it (Moonstone, Helia, Ardent).
        const bool allyCast = ab.hits.empty() && ab.ally && (!ab.heal.empty() || !ab.allyHeal.empty() || !ab.allyShield.empty());
        // Shield-only abilities (Lux W, Janna E) are cast on yourself.
        if (ab.hits.empty() && (!ab.shield.empty() || ab.buffDuration > 0 || healCast || ab.healWhenHurt || bareUlt || allyCast || bareVeil) && ab.geo.move == Move::None) {
            ab.geo.selfBuff = true;
            ab.geo.range = k.attackRange;
        }
        // Crowd control with no damage is cast when it holds the target in place (Veigar E, Lulu W),
        // and a slow only when marked (Singed W's slowing glue keeps a kiting target in his poison).
        const bool hardCc = !ab.cc.empty() && ab.cc != "slow" && ab.cc != "silence";
        const bool ccOnly = ab.hits.empty() && !ab.cc.empty() && (hardCc || a["cast_for_cc"].asBool(false));
        // An ability with no modelled effect that is cheap to cast (Ashe E): kept only so Archmage can
        // turn its long cooldown into refunds; never cast without Archmage.
        ab.refundOnly = ab.refundOnly && ab.hits.empty();
        if (ab.refundOnly && ab.geo.move == Move::None) {
            ab.geo.selfBuff = true;
            ab.geo.range = k.attackRange;
        }
        keep = !ab.hits.empty() || !ab.shield.empty() || ccOnly || ab.debuffDuration > 0 || healCast || ab.healWhenHurt || allyCast || ab.buffDuration > 0 || bareUlt || bareDash ||
               ab.placeholder || ab.petDuration > 0 || ab.refundOnly || bareVeil;
        // An attack-buff ability with no modelled effect of its own (Tristana Q, Kog'Maw W): kept only for Pin
        // Cushion's Nails, and never cast without it.
        if (!keep && !variant && ab.attackBuffDuration && ab.geo.move == Move::None) {
            ab.nailOnly = keep = true;
            ab.geo.selfBuff = true;
            ab.geo.range = k.attackRange;
        }
        // A wall with no other modelled effect (Anivia W): kept only for Terrain'd, never cast without it.
        if (!keep && !variant && ab.createsTerrain) ab.terrainOnly = keep = true;
        return ab;
    };
    for (const auto& a : c["abilities"].arr) {
        bool keep = false, kept = false;
        Ability ab = abilityOf(a, false, keep);
        for (const auto& v : a["variants"].arr) ab.variants.push_back(abilityOf(v, true, kept));
        if (keep) k.abilities.push_back(std::move(ab));
    }
    // How far its damage reaches, as an enemy: the middle of its basic abilities' reach
    // (capped at 800), or its attack range. Ultimates and dashes don't count: a dash
    // brings it close, and long-range ultimates aren't what it fights with.
    std::vector<double> reaches;
    for (const auto& a : k.abilities) {
        if (a.hits.empty() || a.onhitEvery > 0 || a.slot == 'R' || a.geo.move != Move::None) continue;
        const Geometry& g = a.geo;
        double r = g.shape == Shape::Circle ? (g.onSelf ? g.radius : g.range + 0.5 * g.radius) : g.range;
        reaches.push_back(std::clamp(r, k.attackRange, 800.0));
    }
    std::sort(reaches.begin(), reaches.end());
    k.reach = reaches.empty() ? k.attackRange : std::max(k.attackRange, reaches[reaches.size() / 2]);
    return k;
}


// Minion waves (README.md "Minion waves"): data/minions.json (tools/build_minions.py) and the model keys that use it.
void loadMinions(Rules& r, const std::string& dir, const json::Value& m) {
    r.team5Minions = std::clamp(m["team5_minions"].asNumber(r.team5Minions), 0.0, 1.0);
    r.minionFillLo = std::clamp(m["minion_fill_lo"].asNumber(r.minionFillLo), 0.0, 1.0);
    r.minionAttackGap = std::clamp(m["minion_attack_gap"].asNumber(r.minionAttackGap), 0.0, 5000.0);
    r.minionHopInReach = std::clamp(m["minion_hop_in_reach"].asNumber(r.minionHopInReach), 0.0, 1.0);
    r.stacksFromCs = std::clamp(m["stacks_from_cs"].asNumber(r.stacksFromCs), 0.0, 1.0);
    if (const std::string cs = dir + "/minion_cs.json"; simio::exists(cs)) {
        const json::Value d = json::parse(readFile(cs));
        r.minions.csAll = d["all"]["cs_pm"].asNumber(0);
        for (const auto& [id, c] : d["champions"].obj) r.minions.cs[id] = c["cs_pm"].asNumber(r.minions.csAll);
    }
    const std::string path = dir + "/minions.json";
    if (!simio::exists(path)) return;
    const json::Value d = json::parse(readFile(path));
    MinionData& o = r.minions;
    o.firstWave = d["first_wave"].asNumber(o.firstWave);
    o.waveInterval = std::max(1.0, d["wave_interval"].asNumber(o.waveInterval));
    o.spawnGap = d["spawn_gap"].asNumber(o.spawnGap);
    o.upgradeInterval = d["upgrade_interval"].asNumber(o.upgradeInterval);
    o.upgradesBeforeLate = static_cast<int>(d["upgrades_before_late"].asNumber(o.upgradesBeforeLate));
    const json::Value& ms = d["ms_increase"];
    o.msFrom = ms["from"].asNumber(o.msFrom);
    o.msEvery = ms["every"].asNumber(o.msEvery);
    o.msAmount = ms["amount"].asNumber(o.msAmount);
    o.msTimes = static_cast<int>(ms["times"].asNumber(o.msTimes));
    const json::Value& w = d["wiki"];
    o.toChampions = w["damage_to_champions"].asNumber(o.toChampions);
    o.acquire = w["acquire_range"].asNumber(o.acquire);
    o.callForHelp = w["call_for_help_range"].asNumber(o.callForHelp);
    o.siegeAuraAs = w["siege_aura_as"].asNumber(0);
    o.siegeAuraMs = w["siege_aura_ms"].asNumber(0);
    auto growth = [](const json::Value& g) {
        MinionGrowth x;
        x.early = g["early"].asNumber(0);
        x.late = g["late"].asNumber(x.early);
        x.lateGrowth = g["late_growth"].asNumber(0);
        x.cap = g["cap"].asNumber(1e9);
        return x;
    };
    o.kinds.clear();
    for (const auto& name : d["spawn_order"].arr) {
        const json::Value& t = d["types"][name.asString()];
        MinionKind k;
        k.name = name.asString();
        k.hp = t["hp"].asNumber(0);
        k.damage = t["damage"].asNumber(0);
        k.armor = t["armor"].asNumber(0);
        k.mr = t["mr"].asNumber(0);
        k.moveSpeed = t["move_speed"].asNumber(325);
        k.range = t["range"].asNumber(110);
        k.attackTime = t["attack_time"].asNumber(1);
        k.windup = t["windup"].asNumber(0.3);
        k.missileSpeed = t["missile_speed"].asNumber(0);
        k.radius = t["radius"].asNumber(48);
        k.gold = t["gold"].asNumber(0);
        k.exp = t["exp"].asNumber(0);
        for (const auto& wv : t["waves"].arr) {
            MinionKind::Wave x;
            x.from = wv["from"].asNumber(0);
            for (const auto& c : wv["counts"].arr) x.counts.push_back(static_cast<int>(c.asNumber(0)));
            k.waves.push_back(x);
        }
        const json::Value& u = t["upgrades"];
        k.hpUp = growth(u["hp"]);
        k.damageUp = growth(u["damage"]);
        k.armorUp = growth(u["armor"]);
        k.mrUp = growth(u["mr"]);
        o.kinds.push_back(k);
    }
    o.loaded = !o.kinds.empty();
}
}  // namespace

const std::vector<std::pair<std::string, std::string>>& Library::settingKeys() {
    static const std::vector<std::pair<std::string, std::string>> keys = {
        // fight
        {"level", "your champion's level (1-18; 21 with the Superfans headliner)"},
        {"enemy_level", "the enemies' level (1-18; 21 with Superfans); their Health, resists and damage come from it plus their build"},
        {"fight_mean", "average fight length, seconds"},
        {"fight_sd", "spread of fight length, seconds"},
        {"fight_min", "shortest fight, seconds"},
        {"fight_max", "longest fight, seconds"},
        {"until_death", "1: each fight runs until your champion dies; 0: fights last the drawn length"},
        {"on_fire", "1: your champion is On Fire! (faster attacks and movement, less healing, more damage taken)"},
        {"random_respawn", "1: each enemy that dies is replaced by a new random champion; 0: the same champion comes back"},
        {"fight_cap", "longest a fight can run when it lasts until you die, seconds"},
        {"tick_hz", "0: continuous time; 30: League's server ticks (actions start on a tick, and one that ends between ticks finishes on the next)"},
        {"team_size", "how many enemies are in the fight (1-5)"},
        {"engage_min", "earliest time enemies start hitting you, seconds"},
        {"engage_max", "latest time enemies start hitting you, seconds"},
        {"enemy_damage_scale", "multiplies the damage enemies deal to you"},
        {"cc_scale", "multiplies how often you get crowd controlled"},
        {"cc_min", "shortest crowd control, seconds"},
        {"cc_max", "longest crowd control, seconds"},
        {"start_distance", "how far away the enemy team starts, game units"},
        {"enemy_spread", "how spread out the enemy team stands, game units"},
        {"r_ready_chance", "chance your ultimate is up when the fight starts"},
        {"ready_from_cooldown", "1: item actives and item and augment cooldowns are up at a fight's start as often as in real games (by cooldown length); 0: always"},
        {"lifeline_ready_from_cooldown", "1: lifelines (Sterak's, Maw, Shieldbow...) are up at a fight's start as often as their cooldown (after item haste) is back in real games; 0: every fight"},
        {"r_ready_from_cooldown", "1: your ultimate is up at a fight's start as often as in real games (by its cooldown, at most r_ready_chance); 0: r_ready_chance of the time"},
        {"mark", "Mark (summoner spell): taken by this share of the champion's players who take it in real games, thrown on its cooldown for true damage"},
        {"ally_damage", "allies' damage on the enemies in your fight (share of the reference allies', ally_reference); an enemy they finish within 3 s of your hit is your takedown (assist)"},
        {"retarget_delay", "seconds to reach the next target after a kill"},
        {"bonus_ad", "extra bonus Attack Damage on your champion (to measure what a stat is worth)"},
        {"bonus_ap", "extra Ability Power on your champion (to measure what a stat is worth)"},
        {"bonus_as", "extra bonus attack speed on your champion, 0.1 = 10% (to measure what a stat is worth)"},
        {"bonus_ah", "extra ability haste on your champion (to measure what a stat is worth)"},
        {"bonus_onhit", "extra magic damage on your champion's attacks (to measure what on-hit is worth)"},
        {"start_mana", "share of max mana the champion starts a fight with (1: full; earlier fights leave less)"},
        {"enemy_items", "the enemies' boots plus this many of their other items, in build order (-1: their whole build), for earlier game stages"},
        {"fixed_target", "1: fight dummies with the HP and resists below instead of real champions"},
        {"target_hp", "dummy HP (default: the average enemy's)"},
        {"target_armor", "dummy armor"},
        {"target_mr", "dummy magic resist"},
        {"dummy_hp", "below 1, the dummy's Health stays at this share of its max (0.5 = half) for effects that scale with missing Health; at 1 it starts full and refills when emptied"},
        // model rules
        {"dodge_chance", "chance an enemy sees a skillshot coming and sidesteps"},
        {"reaction_time", "seconds before a dodging enemy starts moving"},
        {"aim_lead", "how far ahead of a moving enemy skillshots are aimed (0-1)"},
        {"combo_order", "1: cast abilities in each champion's recommended combo order; 0: strongest first"},
        {"stasis_hp", "realistic Zhonya's: pressed once your Health is seen under this share of its maximum"},
        {"stasis_react", "realistic Zhonya's: seconds from seeing your Health that low to the press (on average)"},
        {"team5_minions", "1: the true 5v5 fight has Mayhem's lane minion waves in it (they block skillshots, give life steal and kills); 0: no minions"},
        {"minion_fill_lo", "5v5 minion waves: the share of each wave still standing when the fight starts is drawn between this and 1"},
        {"minion_attack_gap", "5v5 minion waves: a champion hits a minion in reach only while its champion target is this far past its attack reach"},
        {"stacks_from_cs", "1: kill stacks (Nasus Q, Sion's Health) at the fight's game minute from the minions each champion kills a minute in real games; 0: the level-based estimate"},
        {"minion_hop_in_reach", "5v5 minion waves: 1 lets a dash refunded on a kill (Irelia's Q) take a minion it kills while its target is already in reach"},
        {"life_lull", "outside the 5v5: after about fight_mean seconds of combat, the kill that leaves no enemy standing ends the fight and the next enemy steps in after this many seconds on average (cooldowns, regeneration and stacks carry through, as between real fights); 0: right away"},
        {"poke_mean", "outside the 5v5: each enemy that steps in alone opens with a poke phase of this many seconds on average (both hold at poke range, no ultimates); 0: off"},
        {"card_slots", "1: augments on one of your abilities go on the ability their offer card names for the champion, where a card was seen; 0: on the strongest fitting ability"},
        {"prefight_stacks", "share of their maximum held at the fight's start by ability stacks that can be built on minions before a trade (stacks_from_minions: Gwen's Snippy, Hecarim's Rampage); 0: start at 0"},
        {"cast_gap", "seconds lost before a basic ability is cast again once it is back up (Realistic mode): moving into range, aiming, waiting for a target; 0: recast the moment it is ready"},
        {"aim_most", "1: line and area skillshots aim at whichever enemy's spot hits the most enemies (the focused one on a tie), as players line up two; 0: always at the focused enemy"},
        {"realistic", "1: realistic fights (attack rates from real games, dodged skillshots, enemy abilities that miss); 0: simple calculation, every attack window used and every hit lands"},
    };
    return keys;
}

static bool isModelKey(const std::string& k) {
    return k == "dodge_chance" || k == "reaction_time" || k == "aim_lead" || k == "combo_order" || k == "realistic" ||
           k == "stasis_hp" || k == "stasis_react" || k == "team5_minions" || k == "minion_fill_lo" || k == "minion_attack_gap" ||
           k == "minion_hop_in_reach" || k == "stacks_from_cs" || k == "poke_mean" || k == "life_lull" ||
           k == "aim_most" || k == "prefight_stacks" || k == "cast_gap" || k == "card_slots";
}

Library Library::load(const std::string& rulesPath, const Settings& settings, const std::string& gameDir) {
    Library lib;
    for (const auto& [k, v] : settings) {
        bool known = false;
        for (const auto& kv : settingKeys()) known |= kv.first == k;
        if (!known) throw std::runtime_error("unknown setting '" + k + "'");
        if (!isModelKey(k)) lib.fight[k] = v;
    }
    const std::string dir = dirOf(rulesPath);
    const std::string game = gameDir.empty() ? dir : gameDir;
    // A game-data dir may hold only some files (data/removed: augments only); the rest come from the live data.
    // A dir without even augments.json is a wrong path: no fallback, so it fails loudly.
    const bool partial = game != dir && simio::exists(game + "/augments.json");
    auto gameFile = [&](const std::string& name) {
        return partial && !simio::exists(game + "/" + name) ? dir + "/" + name : game + "/" + name;
    };
    const json::Value root = json::parse(readFile(rulesPath));
    const json::Value& r = root["rules"];
    lib.rules.critMult = ruleValue(r, "base_crit_multiplier", 2.0);
    lib.rules.grievous = ruleValue(r, "grievous_wounds", 0.4);
    lib.rules.petHitShare = ruleValue(r, "pet_hit_share", 0.0);
    lib.rules.abyssManaRegen = ruleValue(r, "howling_abyss_mana_regen", 0.001);
    lib.rules.summonerHaste = ruleValue(r, "summoner_spell_haste", 70);
    lib.rules.resourceRegenBonus = ruleValue(r, "mayhem_resource_regen_bonus", 0.1);
    lib.rules.critOverflowAf = ruleValue(r, "crit_overflow_adaptive_per_percent", 0.75);
    lib.rules.asCap = ruleValue(r, "attack_speed_cap", 5.0);
    lib.rules.ampBeforeConvert = ruleValue(r, "ap_amp_before_conversion", 0.0);
    lib.rules.convertStacks = ruleValue(r, "convert_stacks", 0.0);
    lib.rules.energizeAbilityOnhit = ruleValue(r, "energize_ability_onhit", 0.0);
    lib.rules.mayhemHpMelee = ruleValue(r, "mayhem_health_melee", 600);
    lib.rules.mayhemHpRanged = ruleValue(r, "mayhem_health_ranged", 400);
    lib.rules.mayhemResistMelee = ruleValue(r, "mayhem_resists_melee", 15);
    lib.rules.mayhemResistRanged = ruleValue(r, "mayhem_resists_ranged", 0);
    lib.rules.longRangeStart = ruleValue(r, "long_range_start", 1000);
    lib.rules.longRangeNear = ruleValue(r, "long_range_damage_near", 0.85);
    lib.rules.longRangeFar = ruleValue(r, "long_range_damage_far", 0.70);
    lib.rules.comboTenacity = ruleValue(r, "combo_breaker_tenacity", 0.2);
    lib.rules.comboDuration = ruleValue(r, "combo_breaker_duration", 3.25);
    lib.rules.comboCleanseHeld = ruleValue(r, "combo_breaker_cleanse_held", 5);
    lib.rules.comboCleanseWindow = ruleValue(r, "combo_breaker_cleanse_window", 7);
    lib.rules.comboCleanseImmune = ruleValue(r, "combo_breaker_cleanse_immune", 3);
    lib.rules.fireAs = ruleValue(r, "on_fire_attack_speed", 0.2);
    lib.rules.fireMs = ruleValue(r, "on_fire_move_speed", 0.2);
    lib.rules.fireHeal = ruleValue(r, "on_fire_healing_cut", 0.25);
    lib.rules.fireTakenMelee = ruleValue(r, "on_fire_damage_taken_melee", 1.25);
    lib.rules.fireTakenRanged = ruleValue(r, "on_fire_damage_taken_ranged", 1.35);
    const json::Value& m = root["model"];
    lib.rules.extraHitWeight = m["extra_hit_weight"].asNumber(lib.rules.extraHitWeight);
    lib.rules.dodgeChance = m["dodge_chance"].asNumber(lib.rules.dodgeChance);
    lib.rules.reactionTime = m["reaction_time"].asNumber(lib.rules.reactionTime);
    lib.rules.aimLead = m["aim_lead"].asNumber(lib.rules.aimLead);
    lib.rules.hitbox = m["hitbox_radius"].asNumber(lib.rules.hitbox);
    lib.rules.laneHalfWidth = m["lane_half_width"].asNumber(lib.rules.laneHalfWidth);
    lib.rules.inRangeBoost = m["in_range_damage_boost"].asNumber(lib.rules.inRangeBoost);
    lib.rules.casterAttackRate = std::clamp(m["caster_attack_rate"].asNumber(lib.rules.casterAttackRate), 0.05, 1.0);
    lib.rules.rangedAttackRate = std::clamp(m["ranged_attack_rate"].asNumber(lib.rules.rangedAttackRate), 0.05, 1.0);
    lib.rules.rangedAttackGap = std::clamp(m["ranged_attack_gap"].asNumber(0.0), 0.0, 2.0);
    lib.rules.castGap = std::clamp(m["cast_gap"].asNumber(0.0), 0.0, 5.0);
    lib.rules.focusRamp = m["focus_ramp"].asNumber(lib.rules.focusRamp);
    lib.rules.deathBlastLife = m["death_blast_life"].asNumber(lib.rules.deathBlastLife);
    lib.rules.focusFromContact = m["focus_from_contact"].asNumber(0) > 0;
    lib.rules.surgeShare = std::clamp(m["surge_share"].asNumber(lib.rules.surgeShare), 0.0, 0.99);
    lib.rules.surgeLength = std::max(0.1, m["surge_length"].asNumber(lib.rules.surgeLength));
    lib.rules.surgeGap = std::max(0.1, m["surge_gap"].asNumber(lib.rules.surgeGap));
    lib.rules.surgeSpread = std::clamp(m["surge_spread"].asNumber(lib.rules.surgeSpread), 0.0, 1.0);
    lib.rules.teamAntiHeal = m["team_anti_heal"].asNumber(lib.rules.teamAntiHeal);
    lib.rules.antiHealFinished = std::clamp(m["anti_heal_finished"].asNumber(lib.rules.antiHealFinished), 0.0, 1.0);
    lib.rules.castMin = m["cast_time_min"].asNumber(lib.rules.castMin);
    lib.rules.allyHealMult = std::clamp(m["ally_heal_mult"].asNumber(lib.rules.allyHealMult), 0.0, 1.0);
    lib.rules.teamCare = std::clamp(m["team_care"].asNumber(lib.rules.teamCare), 0.0, 1.0);
    lib.rules.teamCareCc = std::clamp(m["team_care_cc"].asNumber(lib.rules.teamCare), 0.0, 1.0);
    lib.rules.teamFightScale = std::clamp(m["team_fight_scale"].asNumber(1.0), 0.05, 5.0);
    lib.rules.teamStagger = std::clamp(m["team_stagger"].asNumber(0.0), 0.0, 30.0);
    lib.rules.teamFocus = std::clamp(m["team_focus"].asNumber(0.0), 0.0, 1.0);
    lib.rules.teamEngine = std::clamp(m["team_engine"].asNumber(0.0), 0.0, 1.0);
    lib.rules.team5Cap = std::clamp(m["team5_cap"].asNumber(lib.rules.team5Cap), 5.0, 300.0);
    lib.rules.team5Spread = std::clamp(m["team5_spread"].asNumber(lib.rules.team5Spread), 0.0, 2000.0);
    lib.rules.team5FleeHp = std::clamp(m["team5_flee_hp"].asNumber(lib.rules.team5FleeHp), 0.0, 0.9);
    lib.rules.team5Gap = std::clamp(m["team5_gap"].asNumber(lib.rules.team5Gap), 0.0, 2000.0);
    if (m.has("team5_back_off")) {
        const auto& b = m["team5_back_off"];
        lib.rules.team5BackOff = true;
        lib.rules.team5BackOffBase = std::clamp(b["base"].asNumber(0.0), -20.0, 20.0);
        lib.rules.team5BackOffDown = std::clamp(b["down"].asNumber(0.0), -20.0, 20.0);
        lib.rules.team5BackOffHealth = std::clamp(b["health"].asNumber(0.0), -20.0, 20.0);
    }
    lib.rules.team5PokeMean = std::clamp(m["team5_poke_mean"].asNumber(lib.rules.team5PokeMean), 0.0, 60.0);
    lib.rules.team5PokeRange = std::clamp(m["team5_poke_range"].asNumber(lib.rules.team5PokeRange), 300.0, 2500.0);
    lib.rules.team5PokeHp = std::clamp(m["team5_poke_hp"].asNumber(lib.rules.team5PokeHp), 0.0, 1.0);
    lib.rules.soloPokeMean = std::clamp(m["poke_mean"].asNumber(lib.rules.soloPokeMean), 0.0, 60.0);
    lib.rules.lifeLull = std::clamp(m["life_lull"].asNumber(lib.rules.lifeLull), 0.0, 120.0);
    lib.rules.aimMost = m["aim_most"].asNumber(lib.rules.aimMost) > 0 ? 1.0 : 0.0;
    lib.rules.cardSlots = m["card_slots"].asNumber(lib.rules.cardSlots) > 0 ? 1.0 : 0.0;
    lib.rules.prefightStacks = std::clamp(m["prefight_stacks"].asNumber(lib.rules.prefightStacks), 0.0, 1.0);
    lib.rules.team5Pace = std::clamp(m["team5_pace"].asNumber(lib.rules.team5Pace), 0.1, 1.0);
    lib.rules.team5ToAce = static_cast<int>(std::clamp(m["team5_to_ace"].asNumber(0.0), 0.0, 3.0));
    if (const auto& r5 = m["team5_attack_rates"]; r5.isObject())
        for (const auto& [id, v] : r5.obj)
            if (v.isNumber()) lib.rules.team5AttackRates[id] = std::clamp(v.asNumber(1), 0.05, 1.0);
    for (const auto& v : m["level_minutes"].arr) lib.rules.levelMinutes.push_back(v.asNumber(0));
    loadMinions(lib.rules, dir, m);  // README.md "Minion waves"
    lib.rules.teamPeel = std::clamp(m["team_peel"].asNumber(0.0), 0.0, 1.0);
    lib.rules.ultUse = std::clamp(m["ult_use"].asNumber(1.0), 0.05, 1.0);
    if (const auto& tk = m["takedown_per_kill"]; tk.isObject())
        for (const auto& [id, v] : tk.obj)
            if (v.isNumber()) lib.rules.takedownPerKill[std::atoi(id.c_str())] = std::clamp(v.asNumber(1), 0.0, 20.0);
    if (const auto& pc = m["team_peel_champions"]; pc.isArray())
        for (const auto& v : pc.arr) lib.rules.teamPeelIds.push_back(v.asString());
    if (const auto& tp = m["target_preference"]; tp.isObject())
        for (const auto& [att, row] : tp.obj)
            if (row.isObject())
                for (const auto& [vic, w] : row.obj)
                    if (w.isNumber()) lib.rules.targetPref[att][vic] = std::max(0.0, w.asNumber(1));
    if (const auto& a = m["mark"]; a.isObject()) {
        auto& r = lib.rules.mark;
        r.cd = a["cd"].asNumber(0); r.range = a["range"].asNumber(0); r.width = a["width"].asNumber(0);
        r.speed = a["speed"].asNumber(0); r.flat = a["flat"].asNumber(0); r.perLevel = a["per_level"].asNumber(0);
    }
    if (const auto& a = m["ally_reference"]; a.isObject()) {
        auto& r = lib.rules.ally;
        r.dps = a["dps"].asNumber(0); r.perAd = a["per_ad"].asNumber(0); r.perAp = a["per_ap"].asNumber(0);
        r.perAs = a["per_as"].asNumber(0); r.perAh = a["per_ah"].asNumber(0);
        r.perOnhit = a["per_onhit"].asNumber(0); r.magicThrough = a["magic_through"].asNumber(0);
        r.nearby = std::clamp(a["nearby"].asNumber(0), 0.0, 4.0);
    }
    lib.rules.castMax = m["cast_time_max"].asNumber(lib.rules.castMax);
    lib.rules.minCooldown = m["min_cooldown"].asNumber(lib.rules.minCooldown);
    lib.rules.dotDuration = m["default_dot_duration"].asNumber(lib.rules.dotDuration);
    lib.rules.dotTick = m["dot_tick"].asNumber(lib.rules.dotTick);
    lib.rules.spellbladeWindow = m["spellblade_window"].asNumber(lib.rules.spellbladeWindow);
    lib.rules.etherealSpellblade = m["ethereal_spellblade"].asNumber(lib.rules.etherealSpellblade);
    lib.rules.abilityOnhitEmpowered = m["ability_onhit_empowered"].asNumber(lib.rules.abilityOnhitEmpowered);
    lib.rules.enemyAbilities = m["enemy_abilities"].asNumber(lib.rules.enemyAbilities);
    lib.rules.enemyHitChance = m["enemy_hit_chance"].asNumber(lib.rules.enemyHitChance);
    lib.rules.enemyDodgeMsRef = m["enemy_dodge_ms_ref"].asNumber(lib.rules.enemyDodgeMsRef);
    lib.rules.enemyHitMsRef = m["enemy_hit_ms_ref"].asNumber(lib.rules.enemyHitMsRef);
    lib.rules.enemyHitMsSlope = m["enemy_hit_ms_slope"].asNumber(lib.rules.enemyHitMsSlope);
    lib.rules.fleeHp = m["flee_hp"].asNumber(lib.rules.fleeHp);
    lib.rules.enemyAbilityHaste = m["enemy_ability_haste"].asNumber(lib.rules.enemyAbilityHaste);
    lib.rules.enemyAbilityShare = m["enemy_ability_share"].asNumber(lib.rules.enemyAbilityShare);
    lib.rules.enemyAbilityShareMarksman = m["enemy_ability_share_marksman"].asNumber(lib.rules.enemyAbilityShareMarksman);
    for (const auto& [k, v] : m["fight_ready_by_cooldown"].obj)
        lib.rules.readyByCooldown.push_back({std::strtod(k.c_str(), nullptr), std::clamp(v.asNumber(1), 0.0, 1.0)});
    std::stable_sort(lib.rules.readyByCooldown.begin(), lib.rules.readyByCooldown.end());
    auto setRule = [&](const char* key, double& field) {
        auto it = settings.find(key);
        if (it != settings.end()) field = std::clamp(it->second, 0.0, 1.0);
    };
    setRule("dodge_chance", lib.rules.dodgeChance);
    setRule("reaction_time", lib.rules.reactionTime);
    setRule("aim_lead", lib.rules.aimLead);
    setRule("combo_order", lib.rules.comboOrder);
    lib.rules.stasisHp = m["stasis_hp"].asNumber(lib.rules.stasisHp);
    lib.rules.stasisReact = m["stasis_react"].asNumber(lib.rules.stasisReact);
    setRule("stasis_hp", lib.rules.stasisHp);
    setRule("stasis_react", lib.rules.stasisReact);
    lib.rules.realistic = m["realistic"].asNumber(lib.rules.realistic);
    setRule("realistic", lib.rules.realistic);
    setRule("team5_minions", lib.rules.team5Minions);
    setRule("minion_fill_lo", lib.rules.minionFillLo);
    setRule("minion_hop_in_reach", lib.rules.minionHopInReach);
    setRule("stacks_from_cs", lib.rules.stacksFromCs);
    if (auto it = settings.find("minion_attack_gap"); it != settings.end()) lib.rules.minionAttackGap = std::clamp(it->second, 0.0, 5000.0);
    if (auto it = settings.find("poke_mean"); it != settings.end()) lib.rules.soloPokeMean = std::clamp(it->second, 0.0, 60.0);
    if (auto it = settings.find("life_lull"); it != settings.end()) lib.rules.lifeLull = std::clamp(it->second, 0.0, 120.0);
    if (auto it = settings.find("aim_most"); it != settings.end()) lib.rules.aimMost = it->second > 0 ? 1.0 : 0.0;
    if (auto it = settings.find("card_slots"); it != settings.end()) lib.rules.cardSlots = it->second > 0 ? 1.0 : 0.0;
    if (auto it = settings.find("prefight_stacks"); it != settings.end()) lib.rules.prefightStacks = std::clamp(it->second, 0.0, 1.0);
    if (auto it = settings.find("cast_gap"); it != settings.end()) lib.rules.castGap = std::clamp(it->second, 0.0, 5.0);
    if (lib.rules.realistic < 0.5) {  // simple calculation: nothing dodged, nothing missed, every attack window used
        lib.rules.dodgeChance = 0;
        lib.rules.enemyHitChance = 1;
        lib.rules.enemyHitMsSlope = 0;
        lib.rules.fleeHp = 0;
        lib.rules.team5Minions = 0;  // no minion waves in the plain calculation
        lib.rules.casterAttackRate = lib.rules.rangedAttackRate = 1;
    }
    const json::Value& o = root["optimizer"];
    OptimizerSettings& os = lib.optimizer;
    os.legendarySlots = static_cast<int>(o["legendary_slots"].asNumber(os.legendarySlots));
    os.augmentSlots = static_cast<int>(o["augment_slots"].asNumber(os.augmentSlots));
    os.candidates = static_cast<int>(o["candidate_items"].asNumber(os.candidates));
    os.screenTrials = static_cast<int>(o["screen_trials"].asNumber(os.screenTrials));
    os.finalTrials = static_cast<int>(o["final_trials"].asNumber(os.finalTrials));
    os.finalists = static_cast<int>(o["finalists"].asNumber(os.finalists));
    os.fittingItemsOnly = o["fitting_items_only"].asBool(os.fittingItemsOnly);
    const json::Value& sm = o["smart"];
    os.smartItems = static_cast<int>(sm["candidate_items"].asNumber(os.smartItems));
    os.smartAugs = static_cast<int>(sm["candidate_augments"].asNumber(os.smartAugs));
    os.smartItemSets = static_cast<int>(sm["item_sets"].asNumber(os.smartItemSets));
    os.smartAugSets = static_cast<int>(sm["augment_sets"].asNumber(os.smartAugSets));
    os.smartStartTrials = static_cast<int>(sm["start_trials"].asNumber(os.smartStartTrials));
    os.smartKeep = std::max(2, static_cast<int>(sm["keep_one_in"].asNumber(os.smartKeep)));
    os.smartFinalists = std::max(1, static_cast<int>(sm["finalists"].asNumber(os.smartFinalists)));
    os.smartFinalTrials = static_cast<int>(sm["final_trials"].asNumber(os.smartFinalTrials));

    lib.scenario = Scenario::fromJson(root["scenario"]);
    const json::Value champs = json::parse(readFile(gameFile("champions.json")));
    const json::Value veils = simio::exists(dir + "/targetability.json") ? json::parse(readFile(dir + "/targetability.json")) : json::Value();
    for (const auto& c : champs["champions"].arr) {
        std::string veilSlots;
        for (const auto& [slot, v] : veils["abilities"][c["id"].asString()].obj) veilSlots += slot;
        lib.champions.push_back(loadChampion(c, lib.rules, veilSlots));
        lib.mayhemDamageTaken[lib.champions.back().championId] = lib.champions.back().damageTaken;
    }
    // On-hit effects from the League wiki (data/onhit_effects.json, tools/build_onhit_effects.py): abilities whose
    // text says they apply on-hit effects (at the effectiveness it gives), and the champion effects that are on-hit
    // effects (they apply again with Guinsoo's Phantom Hit, Double Tap, bolts and other extra on-hit applications).
    if (simio::exists(dir + "/onhit_effects.json")) {
        const json::Value oh = json::parse(readFile(dir + "/onhit_effects.json"));
        for (auto& c : lib.champions) {
            for (auto& a : c.abilities) {
                const std::string slot(1, a.slot);
                const double eff = oh["applies"][c.id][slot].asNumber(-1);
                if (eff > 0 && a.onhitEvery == 0 && !a.onHitFromData) {
                    a.appliesOnHit = true;
                    a.onHitEff = eff;
                    const json::Value& rep = oh["repeats"][c.id][slot];
                    if (rep.arr.size() == 2) { a.onHitRepeat = static_cast<int>(rep.arr[0].asNumber(0)); a.onHitRepeatEff = rep.arr[1].asNumber(0); }
                    for (const auto& k : oh["skips"][c.id][slot].arr) a.onHitSkip += k.asString();
                    for (const auto& k : oh["each_target"][c.id].arr) a.onHitEachTarget |= k.asString() == slot;
                }
                for (const auto& s : oh["again"][c.id].arr)
                    if (s.asString() == slot) a.onHitEffect = true;
            }
            for (const auto& s : oh["again"][c.id].arr)
                if (s.asString() == "I")
                    for (auto& p : c.passives) p.onHitEffect = true;
        }
    }
    // Untargetability, stasis, invulnerability and stealth (data/targetability.json, tools/build_targetability.py):
    // each entry names the kit's slot and spell, so a kit that changed under it fails to load instead of guessing.
    if (veils.isObject()) {
        const json::Value& tg = veils;
        for (auto& c : lib.champions) {
            const json::Value& byChamp = tg["abilities"][c.id];
            if (!byChamp.isObject()) continue;
            for (const auto& [slot, v] : byChamp.obj) {
                auto it = std::find_if(c.abilities.begin(), c.abilities.end(), [&](const Ability& a) { return std::string(1, a.slot) == slot; });
                if (it == c.abilities.end() || it->name != v["spell"].asString())
                    throw std::runtime_error("targetability.json: " + c.id + " " + slot + " is " + v["spell"].asString() +
                                             ", the kit has " + (it == c.abilities.end() ? std::string("no such slot") : it->name));
                Veil& w = it->veil;
                const std::string state = v["state"].asString();
                w.kind = state == "untargetable" ? VeilKind::Untargetable : state == "stasis" ? VeilKind::Stasis
                       : state == "invulnerable" ? VeilKind::Invulnerable : state == "invisible" ? VeilKind::Invisible
                       : state == "camouflage"   ? VeilKind::Camouflage : VeilKind::None;
                if (w.kind == VeilKind::None) throw std::runtime_error("targetability.json: " + c.id + " " + slot + ": unknown state " + state);
                w.fromCc = v["duration"].asString() == "cc";
                w.duration = w.fromCc ? it->ccDuration : v["duration"].asNumber(0);
                w.delay = v["delay"].asNumber(0);
                w.castStart = v["starts"].asString() == "cast_start";
                w.acts = v["acts"].asBool(true);
                w.onHit = v["on"].asString() == "hit";
                w.keepsMissiles = v["keeps_missiles"].asBool(false);
                const std::string use = v["use"].asString();
                w.use = use == "low" ? Veil::Use::Low : use == "low_self" ? Veil::Use::LowSelf : Veil::Use::Cast;
                w.detect = v["detect"].asNumber(0);
                w.breaksAtStart = v["breaks_at"].asString() != "end";
                w.keep = v["keep"].asString();
                w.regain = v["regain"].asNumber(0);
                w.window = v["window"].asNumber(0);
                w.during = v["during"].asString().empty() ? 0 : v["during"].asString()[0];
                w.zone = v["zone"].asString() == "line";
                w.inside = v["inside"].asNumber(0);
            }
            c.reviveUntargetable = tg["revives"][c.id].isObject();
        }
    }
    // Recommended combos: the order each champion casts abilities in when several are ready.
    if (simio::exists(dir + "/combos.json")) {
        const json::Value combos = json::parse(readFile(dir + "/combos.json"));
        for (auto& c : lib.champions) {
            const std::string combo = combos[c.id].asString();
            if (!combo.empty()) Library::setCombo(c, combo);
        }
    }
    lib.items = loadEffects(json::parse(readFile(gameFile("items.json")))["items"], "legendary");
    lib.augments = loadEffects(json::parse(readFile(gameFile("augments.json")))["augments"], "augment");
    const std::string pool = root["scenario"]["enemy_pool"].asString();
    if (!pool.empty()) lib.enemyPool = json::parse(readFile(dir + "/" + pool));
    // Headliner pieces and stat shards (data/headliners.json): extra "augments" tagged with their headliner.
    if (simio::exists(dir + "/headliners.json")) {
        const json::Value hl = json::parse(readFile(dir + "/headliners.json"));
        for (auto& [key, e] : loadEffects(hl["augments"], "augment"))
            if (!lib.augments.count(key)) lib.augments[key] = e;
        for (const auto& [key, tag] : hl["tag"].obj)
            if (auto it = lib.augments.find(key); it != lib.augments.end()) it->second.headliner = tag.asString();
        for (const auto& [key, h] : hl["headliners"].obj) {
            Library::Headliner x;
            x.key = key;
            x.name = h["name"].asString(key);
            x.augmentSlots = static_cast<int>(h["augment_slots"].asNumber(4));
            x.levelCap = static_cast<int>(h["level_cap"].asNumber(18));
            x.empowerments = static_cast<int>(h["empowerments"].asNumber(0));
            x.stickers = static_cast<int>(h["stickers"].asNumber(0));
            lib.headliners.push_back(x);
        }
    }
    lib.buildFindIndex();
    // A game-data dir (the PBE patch) carries its own pools; otherwise use the live ones.
    std::string poolPath = game + "/augment_pools.json";
    if (!simio::exists(poolPath)) poolPath = dir + "/augment_pools.json";
    if (simio::exists(poolPath)) {
        const json::Value pools = json::parse(readFile(poolPath));
        for (const auto& [id, list] : pools["pools"].obj) {
            auto& out = lib.augmentPools[std::stoi(id)];
            for (const auto& a : list.arr)
                if (lib.augments.count(a.asString())) out.push_back(a.asString());
        }
    }
    return lib;
}

std::vector<std::string> Library::augmentsFor(const ChampionKit& c, bool modeledOnly) const {
    std::vector<std::string> out;
    auto it = augmentPools.find(c.championId);
    for (const auto& [key, a] : augments) {
        if (modeledOnly && a.stats.empty() && a.effects.empty()) continue;
        if (!a.headliner.empty()) continue;  // headliner pieces and stat shards have their own rows
        if (!anyAugments && it != augmentPools.end() && !it->second.empty() &&
            std::find(it->second.begin(), it->second.end(), key) == it->second.end())
            continue;
        out.push_back(key);
    }
    return out;
}

void Library::setCombo(ChampionKit& c, const std::string& combo) {
    std::string out;
    for (char ch : combo) {
        const char up = static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
        if (up == ' ' || up == '>' || up == '-' || up == ',') continue;
        if (std::string("QWER").find(up) == std::string::npos || out.find(up) != std::string::npos)
            throw std::runtime_error("combo '" + combo + "' for " + c.name + ": use each of Q, W, E, R at most once");
        out += up;
    }
    c.combo = out;
}

void Library::buildFindIndex() {
    findIndex.clear();
    // The first champion with a key wins, as in the scan below.
    for (size_t i = 0; i < champions.size(); ++i) {
        const ChampionKit& c = champions[i];
        findIndex.emplace(lower(c.id), i);
        findIndex.emplace(lower(c.name), i);
        findIndex.emplace(std::to_string(c.championId), i);
    }
}

const ChampionKit* Library::find(const std::string& nameOrId) const {
    if (!findIndex.empty()) {
        // A key matches a champion's id or name (lowercased) or its number (exactly, digits have no case).
        const auto it = findIndex.find(lower(nameOrId));
        return it == findIndex.end() || it->second >= champions.size() ? nullptr : &champions[it->second];
    }
    const std::string want = lower(nameOrId);
    for (const auto& c : champions)
        if (lower(c.id) == want || lower(c.name) == want || std::to_string(c.championId) == nameOrId) return &c;
    return nullptr;
}

bool Library::setSkillOrder(const std::string& nameOrId, const std::string& order, int level) {
    const ChampionKit* found = find(nameOrId);
    if (!found || order.empty()) return false;
    ChampionKit& kit = champions[static_cast<size_t>(found - champions.data())];
    std::map<char, int> cap;
    for (const auto& a : kit.abilities) cap[a.slot] = std::max(cap[a.slot], a.rank > 0 ? a.rank : 1);
    for (char ch : order)
        if (!cap.count(static_cast<char>(std::toupper(static_cast<unsigned char>(ch))))) return false;
    // The slots in the order they are maxed: a max order as given; for a level-up sequence, the order its basic
    // abilities reach their top rank (the ones it never maxes last, in order of first point).
    std::string maxOrder, seq;
    for (char ch : order) seq += static_cast<char>(std::toupper(static_cast<unsigned char>(ch)));
    if (seq.size() <= 3) {
        maxOrder = seq;
    } else {
        std::map<char, int> n;
        for (char ch : seq)
            if (ch != 'R' && ++n[ch] == cap[ch]) maxOrder += ch;
        for (char ch : seq)
            if (ch != 'R' && maxOrder.find(ch) == std::string::npos) maxOrder += ch;
        for (char ch : std::string("QWE"))
            if (cap.count(ch) && maxOrder.find(ch) == std::string::npos) maxOrder += ch;
    }
    std::map<char, int> rank;
    const int L = std::clamp(level, 1, 18);
    for (int lv = 1; lv <= L; ++lv) {
        char pick = 0;
        if (seq.size() > 3 && lv <= static_cast<int>(seq.size())) {
            pick = seq[static_cast<size_t>(lv - 1)];
        } else if (seq.size() <= 3 && lv <= 3 && lv <= static_cast<int>(maxOrder.size())) {
            pick = maxOrder[static_cast<size_t>(lv - 1)];
        } else if ((lv == 6 || lv == 11 || lv == 16) && cap.count('R') && rank['R'] < cap['R']) {
            pick = 'R';
        } else {
            for (char ch : maxOrder)
                if (rank[ch] < cap[ch]) { pick = ch; break; }
        }
        if (pick && rank[pick] < cap[pick]) ++rank[pick];
    }
    for (auto& a : kit.abilities) {
        const int top = a.rank > 0 ? a.rank : 1;
        const int r = std::min(rank[a.slot], top);
        if (r >= top) continue;
        if (r <= 0) {  // no point in it yet: never cast
            a.placeholder = true;
            a.hits.clear();
            a.onhitEvery = 0;
            continue;
        }
        for (auto& h : a.hits)
            if (static_cast<int>(h.byRank.size()) >= r) h.scaling = h.byRank[static_cast<size_t>(r - 1)];
        if (static_cast<int>(a.cooldownByRank.size()) >= r)
            a.cooldown = std::max(a.cooldownByRank[static_cast<size_t>(r - 1)], a.aura || a.onhitEvery ? 0.0 : rules.minCooldown);
    }
    return true;
}

double meanExposure(const Library& lib, const ChampionKit& c, const Scenario& sc);

// How far per-level stats have grown by this level (the game's level curve).
static double statGrowth(int level) {
    const double n = level - 1;
    return n * (0.7025 + 0.0175 * n);
}

// How hard a champion hits at a level with some items and augments: attacks for its physical
// damage (attack damage, crit, attack speed), abilities for its magic damage (base damage that
// grows with level, plus AP). Only ratios of it are used.
static double offense(const ChampionKit& k, int level, const std::vector<const Effect*>& gear, double physShare) {
    const double g = statGrowth(level);
    double ad = 0, ap = 0, as = 0, crit = 0, critDamage = 0, adaptive = 0, apAmp = 0, amp = 0;
    auto stat = [](const Bag& b, const char* key) { auto f = b.find(key); return f == b.end() ? 0.0 : f->second; };
    for (const Effect* e : gear) {
        ad += stat(e->stats, "ad"); ap += stat(e->stats, "ap"); as += stat(e->stats, "as");
        crit += stat(e->stats, "crit"); critDamage += stat(e->stats, "crit_damage");
        adaptive += stat(e->effects, "adaptive_amp") + stat(e->effects, "adaptive_amp_total"); apAmp += stat(e->effects, "ap_amp");
        amp += stat(e->effects, "damage_amp");
    }
    if (ap >= ad) ap *= 1.0 + adaptive; else ad *= 1.0 + adaptive;
    ap *= 1.0 + apAmp;
    crit = std::min(1.0, crit);
    // Mayhem crits deal 200% (base_crit_multiplier).
    const double phys = (k.ad + k.adG * g + ad) * (1.0 + crit * (1.0 + critDamage)) * (1.0 + 0.35 * (k.asG * g + as));
    const double magic = 40.0 + 8.0 * (level - 1) + 0.7 * ap;
    return (physShare * phys / (k.ad + k.adG * 12) + (1.0 - physShare) * magic / 170.0) * (1.0 + amp);
}

void Library::equipEnemy(EnemyProfile& p, int level, bool listed, int maxItems) const {
    const ChampionKit* k = find(std::to_string(p.championId));
    if (!k) return;
    // An earlier point of the game (enemy_items): only the boots and the first maxItems other items of its build.
    if (maxItems >= 0) {
        int kept = 0;
        p.items.erase(std::remove_if(p.items.begin(), p.items.end(), [&](const std::string& n) {
                          const auto it = items.find(n);
                          if (it != items.end() && it->second.slot == "boots") return false;
                          return kept++ >= maxItems;
                      }),
                      p.items.end());
    }
    std::vector<const Effect*> gear;
    for (int pass = 0; pass < 2; ++pass) {
        auto& names = pass ? p.augments : p.items;
        const auto& table = pass ? augments : items;
        // A build typed for this enemy must be valid. Pool builds come from live-patch games, so on
        // another patch (PBE) they can name an item or augment that patch removed: it's left out.
        if (!listed)
            names.erase(std::remove_if(names.begin(), names.end(), [&](const std::string& n) { return !table.count(n); }),
                        names.end());
        for (const auto& name : names) {
            auto fx = table.find(name);
            if (fx == table.end())
                throw std::runtime_error("unknown " + std::string(pass ? "augment" : "item") + " '" + name + "' for enemy " + p.name);
            gear.push_back(&fx->second);
        }
    }
    // Real games' damage is a whole game's average: taken as level 15 with the first four
    // items and three augments. The fight's level and full build scale it from there (at most 3x).
    std::vector<const Effect*> early;
    for (size_t i = 0; i < gear.size(); ++i)
        if (i < std::min<size_t>(4, p.items.size()) || (i >= p.items.size() && i < p.items.size() + 3)) early.push_back(gear[i]);
    p.power = std::min(3.0, offense(*k, level, gear, p.physShare) / offense(*k, 15, early, p.physShare));
    p.attackSpeed = std::min(2.5, k->as + k->asRatio * k->asG * statGrowth(level));
    p.attackRange = k->attackRange;
    const double g = statGrowth(level);
    p.baseHp = k->hp + k->hpG * g + rules.mayhemHp(level, k->ranged);
    if (!listed && gear.empty()) return;
    const double extra = rules.mayhemResist(k->ranged);  // Mayhem stats every champion gets
    double hp = k->hp + k->hpG * g + rules.mayhemHp(level, k->ranged), armor = k->armor + k->armorG * g + extra,
           mr = k->mr + k->mrG * g + extra, hpPct = 0;
    p.lethality = p.armorPen = p.magicPen = p.magicPenPct = 0;
    auto stat = [](const Bag& b, const char* key) { auto f = b.find(key); return f == b.end() ? 0.0 : f->second; };
    for (const Effect* e : gear) {
        hp += stat(e->stats, "hp");
        armor += stat(e->stats, "armor");
        mr += stat(e->stats, "mr");
        hpPct += stat(e->effects, "hp_pct");
        p.lethality += stat(e->stats, "lethality");
        p.armorPen = 1.0 - (1.0 - p.armorPen) * (1.0 - stat(e->stats, "armor_pen"));
        p.magicPen += stat(e->stats, "magic_pen");
        p.magicPenPct = 1.0 - (1.0 - p.magicPenPct) * (1.0 - stat(e->stats, "magic_pen_pct"));
    }
    double bonusAs = k->asG * g;
    for (const Effect* e : gear) bonusAs += stat(e->stats, "as");
    p.attackSpeed = std::min(2.5, (k->as + k->asRatio * bonusAs) * (1.0 + k->mayhemAs));
    p.hp = hp * (1.0 + hpPct);
    p.armor = armor;
    p.mr = mr;
    // Its basic attacks' share of its damage: the part its abilities don't deal (enemy_ability_share), at most its
    // physical share (attacks are physical); and how much of that lands as critical strikes at its build's crit
    // chance and crit damage (Mayhem base 200%).
    const double abilityShare = rules.enemyAbilities > 0 ? (k->role == "marksman" ? rules.enemyAbilityShareMarksman : rules.enemyAbilityShare) : 0.0;
    p.attackShare = std::clamp(std::min(p.physShare, 1.0 - abilityShare), 0.0, 1.0);
    double crit = 0, critDamage = 0;
    for (const Effect* e : gear) { crit += stat(e->stats, "crit"); critDamage += stat(e->stats, "crit_damage"); }
    crit = std::clamp(crit, 0.0, 1.0);
    const double critMult = rules.critMult + critDamage;
    p.critShare = crit > 0 ? p.attackShare * crit * critMult / ((1.0 - crit) + crit * critMult) : 0.0;
}

std::array<double, 4> Library::averageEnemy(int level) const {
    Scenario pool = scenario;
    if (enemyPool.isObject()) pool.applyEnemyPool(enemyPool);
    double w = 0, hp = 0, armor = 0, mr = 0, bonus = 0;
    for (auto& e : pool.enemies) {
        equipEnemy(e, level);
        w += e.weight; hp += e.weight * e.hp; armor += e.weight * e.armor; mr += e.weight * e.mr;
        bonus += e.weight * std::max(0.0, e.hp - e.baseHp);
    }
    if (w <= 0) return {scenario.targetHp, scenario.targetArmor, scenario.targetMr, scenario.targetBonusHp};
    return {std::round(hp / w / 10) * 10, std::round(armor / w), std::round(mr / w), std::round(bonus / w / 10) * 10};
}

Scenario Library::scenarioFor(const ChampionKit& c) const {
    Scenario sc = scenario;
    if (enemyPool.isObject()) {
        sc.applyEnemyPool(enemyPool, c.championId);
        for (auto& e : sc.enemies) {
            auto it = mayhemDamageTaken.find(e.championId);
            if (it != mayhemDamageTaken.end()) e.damageTaken = it->second;
            if (const ChampionKit* k = find(std::to_string(e.championId))) {
                e.moveSpeed = k->moveSpeed;
                e.reach = k->reach;
                e.role = k->role;
            }
        }
    }
    sc.damageTakenFactor = c.damageTaken;
    // How often an enemy's build carries Grievous Wounds, for the teammates a small fight leaves out.
    sc.antiHealShare = 0;
    if (enemyTeam.empty() && !sc.enemies.empty()) {
        double carriers = 0, all = 0;
        for (const auto& e : sc.enemies) {
            bool has = false;
            for (const auto& it : e.items)
                if (const auto f = items.find(it); f != items.end() && get(f->second.effects, "grievous") > 0) has = true;
            all += e.weight;
            if (has) carriers += e.weight;
        }
        if (all > 0) sc.antiHealShare = carriers / all;
    }
    if (scenario.teamSizeRule > 0) sc.teamSize = scenario.teamSizeRule;
    if (auto it = fight.find("team_size"); it != fight.end()) sc.teamSize = static_cast<int>(it->second);
    sc.teamSize = std::clamp(sc.teamSize, 1, 5);

    auto set = [&](const char* key, auto& field) {
        auto it = fight.find(key);
        if (it != fight.end()) field = static_cast<std::decay_t<decltype(field)>>(it->second);
    };
    set("enemy_level", sc.enemyLevel);
    sc.enemyLevel = std::clamp(sc.enemyLevel, 1, 21);  // 21: Superfans
    set("enemy_items", sc.enemyItems);
    set("start_mana", sc.startMana);
    auto equip = [&](EnemyProfile& p, bool listed = false) { equipEnemy(p, sc.enemyLevel, listed, sc.enemyItems); };
    for (auto& e : sc.enemies) equip(e);

    if (!enemyTeam.empty() && enemyPool.isObject()) {
        std::vector<EnemyProfile> picked;
        for (const auto& entry : enemyTeam) {
            // "Malphite" or "Malphite:hp=5000:armor=250:items=warmogs+thornmail" to change that enemy.
            std::vector<std::string> parts;
            std::stringstream ss(entry);
            for (std::string part; std::getline(ss, part, ':');) parts.push_back(part);
            const std::string want = parts.empty() ? entry : parts[0];
            bool found = false;
            for (const auto& e : sc.enemies)
                if (lower(e.id) == lower(want) || lower(e.name) == lower(want)) {
                    picked.push_back(e);
                    found = true;
                    break;
                }
            if (!found) throw std::runtime_error("'" + want + "' is not in the enemy pool (or is the champion itself)");
            EnemyProfile& p = picked.back();
            p.weight = 1.0;
            // A listed build replaces the enemy's own; listed stats then replace what it gives.
            bool rebuilt = false;
            for (size_t i = 1; i < parts.size(); ++i) {
                const auto eq = parts[i].find('=');
                if (eq == std::string::npos) throw std::runtime_error("enemy stat '" + parts[i] + "' needs key=value");
                const std::string key = parts[i].substr(0, eq);
                if (key != "items" && key != "augs") continue;
                auto& list = key == "items" ? p.items : p.augments;
                list.clear();
                std::stringstream ls(parts[i].substr(eq + 1));
                for (std::string name; std::getline(ls, name, '+');)
                    if (!name.empty()) list.push_back(name);
                rebuilt = true;
            }
            if (rebuilt) equip(p, true);
            for (size_t i = 1; i < parts.size(); ++i) {
                const auto eq = parts[i].find('=');
                const std::string key = parts[i].substr(0, eq);
                if (key == "items" || key == "augs") continue;
                const double v = std::stod(parts[i].substr(eq + 1));
                if (key == "hp") p.hp = std::max(1.0, v);
                else if (key == "armor") p.armor = std::max(0.0, v);
                else if (key == "mr") p.mr = std::max(0.0, v);
                else if (key == "damage_share") p.damageShare = std::max(0.0, v);
                else if (key == "phys_share") p.physShare = std::clamp(v, 0.0, 1.0);
                else if (key == "cc") p.cc = std::max(0.0, v);
                else if (key == "damage_taken") p.damageTaken = std::max(0.0, v);
                else throw std::runtime_error("unknown enemy stat '" + key +
                                              "' (use hp, armor, mr, damage_share, phys_share, cc, damage_taken, items, augs)");
            }
        }
        sc.enemies = picked;
        sc.teamSize = static_cast<int>(picked.size());
    }
    set("level", sc.level);
    sc.level = std::clamp(sc.level, 1, 21);  // 21: the Superfans headliner's level cap
    set("fight_mean", sc.fightMean);
    set("fight_sd", sc.fightSd);
    set("fight_min", sc.fightMin);
    set("fight_max", sc.fightMax);
    if (auto it = fight.find("until_death"); it != fight.end()) sc.untilDeath = it->second > 0;
    if (auto it = fight.find("on_fire"); it != fight.end()) sc.onFire = it->second > 0;
    if (auto it = fight.find("random_respawn"); it != fight.end()) sc.randomRespawn = it->second > 0;
    set("fight_cap", sc.fightCap);
    set("tick_hz", sc.tickHz);
    if (sc.tickHz > 0) sc.tickHz = std::clamp(sc.tickHz, 10.0, 240.0);
    sc.fightCap = std::clamp(sc.fightCap, 5.0, 600.0);
    sc.fightMax = std::max(sc.fightMax, sc.fightMin + 0.5);
    set("engage_min", sc.engageMin);
    set("engage_max", sc.engageMax);
    sc.engageMax = std::max(sc.engageMax, sc.engageMin);
    set("cc_min", sc.ccMin);
    set("cc_max", sc.ccMax);
    sc.ccMax = std::max(sc.ccMax, sc.ccMin);
    set("start_distance", sc.startDistance);
    set("enemy_spread", sc.enemySpread);
    set("r_ready_chance", sc.rReadyChance);
    set("ready_from_cooldown", sc.readyFromCooldown);
    set("r_ready_from_cooldown", sc.rReadyFromCooldown);
    set("lifeline_ready_from_cooldown", sc.lifelineReadyFromCooldown);
    set("ally_damage", sc.allyDamage);
    set("mark", sc.mark);
    set("retarget_delay", sc.retargetDelay);
    set("bonus_ad", sc.bonusAd);
    set("bonus_ap", sc.bonusAp);
    set("bonus_as", sc.bonusAs);
    set("bonus_ah", sc.bonusAh);
    set("bonus_onhit", sc.bonusOnhit);
    if (auto it = fight.find("enemy_damage_scale"); it != fight.end()) sc.damageTakenFactor *= std::max(0.0, it->second);
    if (auto it = fight.find("cc_scale"); it != fight.end()) {
        const double k = std::max(0.0, it->second);
        sc.ccRatePerPoint *= k; sc.ccRateMin *= k; sc.ccRateMax *= k;
    }
    if (auto it = fight.find("fixed_target"); it != fight.end() && it->second > 0) {
        sc.fixedTarget = true;
        sc.antiHealShare = 0;
        sc.enemies.clear();
        sc.teamDrivenDamage = false;
        // Unless set, the dummy has the average enemy's HP and resists at the enemies' level.
        const auto avg = averageEnemy(sc.enemyLevel);
        sc.targetHp = avg[0]; sc.targetArmor = avg[1]; sc.targetMr = avg[2];
        set("target_hp", sc.targetHp);
        // Its bonus Health: what a set HP has above the average enemy's Health without items, unless set.
        sc.targetBonusHp = std::max(0.0, sc.targetHp - (avg[0] - avg[3]));
        set("target_bonus_hp", sc.targetBonusHp);
        set("target_armor", sc.targetArmor);
        set("target_mr", sc.targetMr);
        set("dummy_hp", sc.dummyHp);
        sc.dummyHp = std::clamp(sc.dummyHp, 0.01, 1.0);
        // Like the game's practice dummy: it never attacks or crowd controls you, so each fight lasts
        // a set time (the usual fight length, fight_mean) instead of running until you fall.
        sc.untilDeath = false;
        sc.damageTakenFactor = 0;
        sc.ccRatePerPoint = sc.ccRateMin = sc.ccRateMax = 0;
        if (fight.find("fight_sd") == fight.end()) sc.fightSd = 0;
    }
    // Enemies only hurt you while you're within their reach, but the simulation has no
    // teammates for them to hit instead, so how much damage you take overall still
    // follows real games (this champion's share of its team's damage taken). Where you
    // stand decides when it lands and from whom: the damage while in reach is scaled by
    // how much of the enemies' damage reaches this champion in a typical fight.
    // In fights that last until you die, the enemies simply hit you whenever you're in their
    // reach, so their damage isn't rescaled to a typical fight's total.
    const double share = c.hasCn ? c.cnTakenShare / 0.2 : 1.0;
    const double exposure = sc.untilDeath ? 1.0 / sc.deathDamageScale : meanExposure(*this, c, sc);
    sc.damageTakenFactor *= share / std::max(0.15, exposure);
    return sc;
}

static bool sharesGroup(const Effect& a, const Effect& b) {
    for (const auto& g : a.groups)
        if (std::find(b.groups.begin(), b.groups.end(), g) != b.groups.end()) return true;
    return false;
}

void Library::validate(const Build& b) const {
    for (const auto& i : b.items)
        if (!items.count(i)) throw std::runtime_error("unknown item '" + i + "'");
    for (size_t i = 0; i < b.items.size(); ++i)
        for (size_t j = i + 1; j < b.items.size(); ++j)
            if (sharesGroup(items.at(b.items[i]), items.at(b.items[j])) &&
                !std::any_of(b.augments.begin(), b.augments.end(), [&](const std::string& a) {
                    const auto it = augments.find(a);
                    if (it == augments.end()) return false;
                    const auto& l = it->second.liftsItems;
                    return std::find(l.begin(), l.end(), b.items[i]) != l.end() &&
                           std::find(l.begin(), l.end(), b.items[j]) != l.end();
                }))
                throw std::runtime_error(items.at(b.items[i]).name + " and " + items.at(b.items[j]).name +
                                         " can't be bought together");
    for (const auto& a : b.augments)
        if (!augments.count(a)) throw std::runtime_error("unknown augment '" + a + "'");
    for (const auto& a : extraAugments)
        if (!augments.count(a)) throw std::runtime_error("unknown augment '" + a + "'");
}

// ---------------------------------------------------------------------------
// One teamfight
// ---------------------------------------------------------------------------

namespace {

using mcrng::Rng;

struct Vec {
    double x = 0, y = 0;
};
inline Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y}; }
inline Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y}; }
inline Vec operator*(Vec a, double k) { return {a.x * k, a.y * k}; }
inline double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y; }
inline double cross(Vec a, Vec b) { return a.x * b.y - a.y * b.x; }
inline double len(Vec a) { return std::sqrt(dot(a, a)); }
inline Vec unit(Vec a, Vec fallback = {1, 0}) {
    const double l = len(a);
    return l > 1e-9 ? a * (1.0 / l) : fallback;
}

struct Enemy {
    double hp = 0, maxHp = 0;
    double physMult = 1, magicMult = 1, trueMult = 1;
    bool alive = true;
    double respawnAt = 0, burnUntil = -1, conduitAt = -1, conduitUntil = -1, heartsteelAt = 0;
    int storm = 0; double stormAt = -1e9, stormStunAt = -1e9;  // Mark of the Storm marks on it, last mark, last stun from it
    int conduitN = 0, conduitCast = -1;  // Infernal Conduit: Burn stacks and the cast that last applied one
    double killStore = 0;  // It's Killing Time: damage stored on this enemy, detonated as true when the mark ends
    double frozenUsed = -2;  // Sejuani's Icebreaker: the stun (by its end time) whose Frozen mark was consumed
    std::map<char, double> missileBySlot;  // Magic Missile per ability (missile_per_cast 2): next volley each slot can fire
    int missileCast = -1;  // Magic Missile per cast (missile_per_cast): the last cast that fired at this enemy
    double missileAt = 0;  // Magic Missile with a cooldown per enemy (missile_per_target): next volley it can take
    int uid = -1;
    // where it stands and how it moves
    const EnemyProfile* profile = nullptr;
    Vec pos, vel, home;
    double moveSpeed = 340, reach = 550, damageWeight = 0.2;
    double shrinkUntil = -1;  // Shrink Ray: its damage to you is reduced until then
    double strafe = 0, strafeUntil = 0, dodgeUntil = -1;
    Vec dodgeVel;
    // Your crowd control on it: can't act (stun, knockup...), can't move (root), slowed.
    double ccUntil = -1, rootUntil = -1, slowUntil = -1, slow = 0, silenceUntil = -1;
    double airborneUntil = -1;  // knocked up by you until (allies' knock-ups aren't tracked)
    int combo = 0; double comboUntil = -1;  // Combo Breaker stacks
    std::vector<std::pair<double, double>> held;  // its immobilized spans (Combo Breaker's break-free)
    double ccImmuneUntil = -1;                     // broke free: immune to crowd control until then
    bool antiHeal = false;  // its build applies Grievous Wounds (Morellonomicon, Thornmail...)
    double armor = 0, amp = 1;  // its own Armor and damage-taken factor, for armor shred that builds up
    double mr = 0;              // its own Magic Resist, for a Magic Resist debuff
    // Your ability's debuff on it (Karthus W, Vladimir R): until debuffUntil, its Magic Resist and Armor
    // are cut by these shares and it takes debuffAmp more damage.
    double debuffUntil = -1, debuffMr = 0, debuffArmor = 0, debuffAmp = 0, debuffArmorFlat = 0, debuffMrFlat = 0;
    double debuffStart = 0, debuffUpfront = 1, debuffRamp = 0;  // shreds that build up (Trundle R)
    double debuffAsCut = 0, debuffWeak = 0;  // while the debuff lasts: it attacks slower, deals less damage
    bool debuffAmpTrue = true;
    int cleaver = 0;            // Black Cleaver stacks on it (up to 5)
    int nails = 0;              // Pin Cushion's Nail stacks on it
    double carveAt = -1;        // when the last Carve stack went on (one per damage frame, wiki)
    double fleeAt = -1;    // when it starts running from you, low on Health (Rules::fleeHp)
    double tagAt = -1;     // when tag_true (Elixir of Sorcery) can next proc on it
    double myHitAt = -1;   // when you last damaged it (an ally finishing it within 3 s makes it your takedown)
    double bonusHp = 0;          // its bonus Health (Lord Dominik's Giant Slayer)
    double vulnUntil = -1, vulnAmp = 0;  // Imperial Mandate's mark: it takes vulnAmp more damage from you
    int vile = 0, juxta = 0;     // Bloodletter's Curse stacks; Terminus hits (alternating Light, Dark)
    double vileAt[8] = {-1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9};  // last Vile Decay stack per damage source
    double vileDotFrom = -1, vileDotUntil = -1;  // damage over time still adding Vile Decay stacks, one per tick
    double vileUntil = -1, juxtaUntil = -1, hypershotUntil = -1, skyAt = 0, eclipseHitAt = -1;
    double fogUntil = -1, fogMr = 0;  // Malignance's Hatefog: its Magic Resist cut by fogMr until then
    int eclipseCast = -1;        // the cast instance of its last Ever Rising Moon stack (one stack per cast)
    double markUntil = -1, markShare = 0;  // your mark on it (Zed R): a share of your damage is dealt again
    Source markSrc = SrcR;
    DamageType markType = DamageType::Physical;
    bool markPost = false;
    std::vector<double> castReady;  // its own abilities: when each is next up
    double attackClock = 0;         // its attacks on you, for thorns (Thornmail)
    // Who can target or hit it (Veil): its own abilities or yours (Poppy R's knockback). Until untargetUntil
    // nothing of yours can target or hit it; until invulnUntil your damage does nothing; until stealthUntil you
    // can't pick it as a target (unless you're within camo of it); until idleUntil it neither attacks nor casts.
    double untargetFrom = -1, untargetUntil = -1, invulnUntil = -1, stealthFrom = -1, stealthUntil = -1, camo = 0, idleUntil = -1;
};

// One of an enemy's abilities as it's used on you.
struct EnemyCast {
    char slot = 0;
    std::string cc;            // hard crowd control it puts on you ("" for none)
    double ccDuration = 0, ccChance = 0;
    int ccEvery = 1;           // crowd control on every this many casts only
    double range = 0, land = 1, cooldown = 10;
    double burst = 0;          // its hit, as seconds of the enemy's damage per second
    // How it finds you: targeted (cast on you: can't be started while you're unseen), around the caster (lands
    // wherever you are in reach), or aimed at a spot (a skillshot or area of this radius: while you're unseen it's
    // thrown where you were last seen and lands only if you're still inside it).
    bool targeted = false, aroundSelf = false;
    double area = 0;
    double speed = 0, castTime = 0;  // its missile speed (0: lands at once) and cast time: how long you have to sidestep
    const Veil* veil = nullptr;  // its own untargetability or stealth (Fizz E, Vladimir W...), put on itself when cast
};
struct EnemyKit {
    double abilityShare = 0;   // share of the enemy's damage its abilities deal (the rest is a steady stream)
    std::vector<EnemyCast> casts;
};

// An item or augment effect with its own cooldown or counter.
struct Proc {
    const Bag* fx = nullptr;
    double readyAt = 0;
    int counter = 0;
    bool item = false;  // an item's (Item Haste shortens its cooldown)
};

constexpr double kDanceTail = 4.0;  // seconds the replay keeps going after the fight-ending death
// The game's crowd control score counts a second of a slow as 1/6 of a stun's (Result::ccScore).
constexpr double kCcScoreSlow = 1.0 / 6.0;

class TeamFight;

class Fight {
    friend class TeamFight;

public:
    Fight(const Library& lib, const ChampionKit& ch, const Build& build, const Scenario& sc, uint64_t trial,
          FightTrace* trace = nullptr)
        : lib_(lib), base_(ch), own_(swapsAbilities(ch) ? std::make_unique<ChampionKit>(ch) : nullptr), ch_(own_ ? *own_ : ch),
          sc_(sc), rules_(lib.rules), rng_(sc.seed, trial), trace_(trace) {
        setupScenario();  // draw the fight first so every build sees the same fights
        setupBuild(build);
        fxFrozen_ = true;
        setupDefences();
    }

    // One fight: begin(), then step() until it returns false (each step is one decision: a cast, an attack or a
    // wait), then finish(). The 5v5 engine (TeamFight) steps ten of these together.
    void begin();
    bool step();
    Result finish();
    Result run() {
        begin();
        // Every step moves the clock forward; a step that doesn't (a bug) must not spin forever.
        for (double last = t_; step(); last = t_)
            if (t_ < last - 1e-9) break;
        return finish();
    }

    StatSheet sheet() const {
        StatSheet o;
        o.level = sc_.level;
        o.attackDamage = ad_;
        o.bonusAttackDamage = bonusAd_;
        o.abilityPower = ap_;
        o.attackSpeed = attackSpeed_;
        o.critChance = crit_;
        o.critDamage = (rules_.critMult + critDamage_) * 100.0;
        o.maxHealth = maxHp_;
        o.armor = armor_;
        o.magicResist = mr_;
        o.abilityHaste = ah_;
        o.physicalLethality = lethality_;
        o.armorPenetrationPercent = 1.0 - armorPen_;  // as Live Client Data reports it: the share of resist left
        o.magicPenetrationFlat = magicPen_;
        o.magicPenetrationPercent = 1.0 - magicPenPct_;
        o.lifeSteal = lifesteal_ * vampStat();
        o.omnivamp = omnivamp_ * vampStat();
        o.moveSpeed = moveSpeed_;
        o.resourceMax = maxMana_;
        return o;
    }

private:
    const Library& lib_;
    const ChampionKit& base_;           // the champion as loaded
    std::unique_ptr<ChampionKit> own_;  // this fight's copy, for kits that swap abilities mid-fight
    const ChampionKit& ch_;             // the kit in play: own_ when there is one
    const Scenario& sc_;
    const Rules& rules_;
    Rng rng_;
    Result res_;
    FightTrace* trace_ = nullptr;  // recording never draws random numbers, so traced fights match untraced ones
    int nextUid_ = 0;
    double lastSelfAt_ = -1;

    void record(TraceEvent e) {
        if (trace_) trace_->events.push_back(std::move(e));
    }
    void recordSelf(double t, const char* kind = "self") {
        if (!trace_ || (t - lastSelfAt_ < 0.1 && kind[0] == 's')) return;
        lastSelfAt_ = t;
        TraceEvent e;
        e.t = t; e.kind = kind; e.hp = myHp_; e.maxHp = maxHp_; e.shield = shieldLeft(t);
        e.taken = res_.damageTaken; e.mitigated = res_.mitigated; e.shielded = res_.shielded;
        record(e);
    }
    void recordFocus() {
        if (!trace_ || !hasPrimary()) return;
        TraceEvent e;
        e.t = t_; e.kind = "focus"; e.target = P().uid;
        record(e);
    }

    // build
    Bag fx_;  // summed effects (fixed once setupBuild is done; read them with FX("key"))
    // FX's cache: fxVal_[id] is fx_'s value for key id once fxHave_[id] is 1 (2: not in fx_). Only used once fx_ is
    // fixed (fxFrozen_), so reads during setupBuild, which still adds to fx_, go to the map.
    mutable std::vector<double> fxVal_;
    mutable std::vector<unsigned char> fxHave_;
    bool fxFrozen_ = false;
    double fxRead(int id, const char* key, double fallback) const {
        if (!fxFrozen_) return get(fx_, key, fallback);
        const size_t i = static_cast<size_t>(id);
        if (i >= fxHave_.size()) {
            fxHave_.resize(i + 32, 0);
            fxVal_.resize(i + 32, 0.0);
        }
        if (!fxHave_[i]) {
            const auto it = fx_.find(std::string_view(key));
            fxHave_[i] = it == fx_.end() ? 2 : 1;
            fxVal_[i] = it == fx_.end() ? 0.0 : it->second;
        }
        return fxHave_[i] == 1 ? fxVal_[i] : fallback;
    }
    Bag itemFx_;  // the items' effects alone (Vulnerability crits item effects, not augments)
    double excessAd_ = 0;  // bonus AD from attack speed over a kit's own cap (updateAs)
    double capLiftAs_ = 0;  // bonus attack speed from buffs allowed past that cap (lifts_as_cap), inside tempAs_
    double ad_ = 0, bonusAd_ = 0, baseAd_ = 0, ap_ = 0, bonusAs_ = 0, crit_ = 0, critDamage_ = 0;
    double maxHp_ = 0, bonusHp_ = 0, armor_ = 0, bonusArmor_ = 0, mr_ = 0, bonusMr_ = 0, ah_ = 0, bonusMana_ = 0;
    double lethality_ = 0, armorPen_ = 0, magicPen_ = 0, magicPenPct_ = 0, lifesteal_ = 0, omnivamp_ = 0;
    double damageAmp_ = 1, abilityAmp_ = 1;
    double attackSpeed_ = 0;
    const Bag* spellblade_ = nullptr;
    std::vector<Proc> abilityProcs_, attackProcs_, actives_;
    Proc missile_, kraken_, storm_, eclipse_;
    bool inCastHits_ = false;  // an ability cast's own hits are landing (not its later damage over time)
    bool missileVolley_ = false;  // this cast set off Magic Missile, so each enemy it hits takes the missiles
    const Bag* poro_ = nullptr;  // Poro Stampede: the Poro Charge summoner spell
    // Augment mechanics (effect keys in README.md). Each item and augment's effects at the fight's
    // level ("x_l1"/"x_l18" pairs become "x"); a deque so pointers into it stay valid.
    std::deque<Bag> bags_;
    // Damage, heals, shields and crowd control set off by an event (trig_on, see TrigOn).
    // armedAt: when an ability cast armed it (trig_cast_window); firedAt: when it last went off (an on-hit
    // empowered attack's bolts share it, trig_onhit_empower). charges: when each stored charge runs out
    // (trig_charges_max: casts store charges, each firing spends one).
    struct Trig { const Bag* fx = nullptr; double readyAt = 0, taken = 0, armedAt = -1, firedAt = -1; int counter = 0, healCast = -1; std::map<int, double> perTarget; std::map<std::pair<int, int>, double> perCast; std::map<int, std::pair<int, double>> burn; std::vector<double> charges; bool item = false; };
    bool boltEmpower_ = false;
    int attackCastN_ = 0;  // basic attacks so far, for an ability cast every few attacks (castEveryAttacks)  // applying an on-hit empowered attack's effect to that attack's bolts: no gates
    std::vector<Trig> trigs_;
    // Item Haste (Apex Inventor) shortens every item cooldown, passives as well as actives (wiki: Haste#Item haste and its
    // item cooldown table: Spellblade, hydras, Eclipse, Unending Despair, Heartsteel, Luden's, spell shields...).
    double itemCd(double cd) const { return cd * 100.0 / (100.0 + get(fx_, "item_haste")); }
    std::map<const Bag*, std::array<double, 2>> msBursts_;  // per effect {ends at, move speed}: short move speed from spent charges
    // Stacking buffs ("stack_" and "stack2_" keys): stats per stack, all lost when the stacks expire.
    struct Stack { const Bag* fx = nullptr; std::string p; int n = 0; double expire = -1, readyAt = 0, ap = 0, ad = 0, as = 0, ms = 0, crit = 0, armor = 0, mr = 0;
                   std::map<char, double> slotReady; };  // stack_per_spell: each ability's own lockout
    std::vector<Stack> stacks_;
    // Augments on one of your abilities (spell_bind): which ability it picked.
    struct Bound { const Bag* fx = nullptr; size_t idx = static_cast<size_t>(-1); std::string kind; char cardSlot = 0; };
    std::vector<Bound> bound_;
    double attackRange_ = 125;
    bool ranged_ = false, noUlt_ = false, ultOnlyHaste_ = false, hasDash_ = false, hasImmobilize_ = false;
    bool inMark_ = false, rWindowTrue_ = false, windowPending_ = false;
    double buffVamp_ = 0, buffHealAmp_ = 0, attackMult_ = 1;
    int attackShots_ = 0;  // projectiles past the first in each attack while an attack buff fires several (buff "shots")
    bool swordMelee_ = false;  // Draw Your Sword made a ranged kit melee
    double hotPerSec_ = 0, hotUntil_ = -1;  // a heal over time running (Dr. Mundo R)
    double lowHealPerSec_ = 0, lowHealUntil_ = -1;  // Dawnbringer's Resolve's heal over low_heal_over seconds
    // 5v5: heals over time on you (Soraka Q, Janna R, Milio W): Health a second, until when, and the teammate slot
    // credited with the Health each tick fills (its heal_shield_out).
    struct Hot { double perSec, until; int giver; };
    std::vector<Hot> hots_;
    // Pin Cushion: the ability whose window lets attacks plant Nails, until when the window is open, and the
    // move speed its last detonation gave (until nailMsUntil_).
    int nailSlot_ = -1; double nailUntil_ = -1, nailNext_ = 0, nailMs_ = 0, nailMsUntil_ = -1;
    double hpRegen_ = 0, regenNext_ = 0.5;  // health regeneration per second, and the next 0.5 s regen tick
    // Gray health (Dr. Mundo's Heart Zapper): damage taken while it charges is stored and restored at its end.
    double grayFrom_ = -1, grayUntil_ = -1, gray_ = 0;
    void storeGray(double now, double lost) {
        if (lost <= 0 || grayUntil_ < 0 || now > grayUntil_ + 1e-9) return;
        gray_ += lost * (now - grayFrom_ < FX("w_gray_early") ? FX("w_gray_store_early") : FX("w_gray_store"));
    }
    double lastHurt_ = -1e9;  // when champion damage last reached you (Warmog's Heart waits for a quiet spell)
    bool careing_ = false;  // heal() is your own ability or item heal (careHeal): 5v5 heal_shield_out counts what it fills
    int shieldGiver_ = -2;  // addShield(): 5v5 slot credited with what the shield stops (careShield, teamGive)
    // Infernal Conduit's cooldown cuts still to come: {time of the next Burn tick, ticks left}. Each tick of a Burn cuts
    // the basic ability cooldowns running at that moment, so a long Burn keeps shortening the ones cast after it.
    std::vector<std::array<double, 2>> conduitCuts_;
    // Damage over time still ticking on an enemy, for the procs that apply on-hit on ability damage (Ethereal
    // Weapon): {next tick, ticks left, enemy uid}.
    std::vector<std::array<double, 3>> dotProcs_;
    Vec castFrom_{};  // where the current cast started
    bool carveSeparate_ = false;  // the damage being dealt is its own instance for Black Cleaver (Passive::ownInstance)
    double itemProcScale_ = 1.0;  // item effects an ability's damage sets off, scaled (Death Lotus bug)
    // Self-buffs from abilities (Ability::buff*) still running: when each ends.
    std::vector<std::pair<double, const Ability*>> buffs_;
    std::map<std::pair<int, const Ability*>, std::pair<int, double>> ramps_;  // on-hit ramp stacks per target
    double tempAs_ = 0, msToAs_ = 0, asCap_ = 5, execute_ = 0, itemAmp_ = 1, itemCrit_ = 0, vulnCd_ = 0, trueExtra_ = 0;
    double lowResistAt_ = 0, lowResistMult_ = 1;
    bool stasisUsed_ = false;
    double stasisReadyAt_ = 0;  // ready_from_cooldown: Zhonya's back this far into the fight (used in an earlier one)
    double stasisUntil_ = -1;  // Zhonya's: untargetable until then
    double stasisAt_ = -1;     // realistic Zhonya's: when the player's press lands (Health seen low, then reacting)
    Rng playerRng_{1, 6};      // the player's own reactions, apart from the fight's other draws
    // Who can target or hit you (Ability::veil, README.md "Targetability"). Untargetable (stasis too) from
    // untargetFrom_ to untargetUntil_ (untargetKeeps_: targeted missiles already flying at you still land); unseen
    // (invisible, or camouflaged with no enemy within camo_) from stealthFrom_ to stealthUntil_, seen last at lastSeen_.
    double untargetFrom_ = -1, untargetUntil_ = -1, stealthFrom_ = -1, stealthUntil_ = -1, camo_ = 0;
    bool untargetKeeps_ = false;
    Vec lastSeen_;
    std::optional<Veil> stealthVeil_;     // the stealth running (which casts keep it, when attacks break it): a copy,
                                          // since Viego's possession swaps the abilities it came from
    double untargetInside_ = 0;           // untargetable only to enemies farther than this (Gwen's Mist)
    double regainAt_ = -1, regainUntil_ = -1;  // stealth that comes back after a quiet spell, while its window lasts
    bool zoneOn_ = false;                 // the stealth holds only in the line the cast drew (Viego's Mist)
    Vec zoneA_, zoneB_, castAim_;  // the zone's line; where the last cast was aimed (castFrom_: where it started)
    double zoneHalf_ = 0;
    double veilLockUntil_ = -1;           // a state you can't act in (Vladimir's pool, Master Yi mid-strike)
    std::vector<std::pair<double, Veil>> laterVeils_;  // delayed states (Taric's star): when, which state
    std::array<double, 4> castAt_{{-1e9, -1e9, -1e9, -1e9}};  // when Q, W, E and R were last cast
    size_t pressCast_ = static_cast<size_t>(-1);  // an ability pressed for low Health whose hit is still to land
    double msDiffAmp_ = 0, hsp_ = 1, hspStat_ = 0, healAmp_ = 1, cdr_ = 0, incomingMult_ = 1, shrink_ = 0, rWindowAmp_ = 0, openAmp_ = 0, openFor_ = 0, zoneAmp_ = 0, zoneFor_ = 0;
    double takedownCastReady_ = 0;  // Ability::takedownCast
    int pyroStacks_ = 0;            // Pyromania stacks (cast_cc_every)
    double doomReady_ = 0;          // Doom (cast_cc_cd): when the next cast's fear is up
    double rInvulnReady_ = 0, rBuffReady_ = 0, rRefreshReady_ = 0, rAwakenReady_ = 0, rWindowReady_ = 0, rCcReady_ = 0;
    double rUnstopReady_ = 0, rReductionReady_ = 0, rVampUntil_ = -1, takedownVampUntil_ = -1, rBasicAhUntil_ = -1, rWindowUntil_ = -1;
    double reductionUntil_ = -1, firstHitAt_ = -1, lowHealReady_ = 0, nextInvuln_ = 1e18, reviveFrac_ = 0;
    Effect kitFx_;  // the champion's own stat and stacking passives
    Effect destinyFx_;  // Weapon of Destiny's takedown stats on the Weapon
    double stackEst_ = -1;  // stacks_from_cs: the ability's kill stacks by this fight's minute (Nasus Q); -1 off
    double stackAmp_ = 0;  // Stackosaurus Rex: extra stacks as a share of the level-18 count (those gained after the pick)
    std::map<const EnemyProfile*, EnemyKit> enemyKits_;
    double ccRate_ = 0;
    Rng abilityRng_{1, 3};
    // Mana or energy: what's left at manaT_ (it refills at manaRegen_ per second since).
    double maxMana_ = 0, mana_ = 0, manaT_ = 0, manaRegen_ = 0, costMult_ = 1;
    double manaAt(double t) const { return std::min(maxMana_, mana_ + manaRegen_ * std::max(0.0, t - manaT_)); }
    double costOf(const Ability& a) const { return ch_.resource ? a.cost * (ch_.resource == 1 ? costMult_ : 1.0) : 0.0; }
    bool affordable(const Ability& a, double t) const { return costOf(a) <= manaAt(t) + 1e-9; }
    void spend(double cost, double t) { mana_ = manaAt(t) - cost; manaT_ = t; }
    void restore(double amount) {  // mana or energy given back (Ambessa's passive, Zed's shadows)
        if (!ch_.resource || amount <= 0) return;
        mana_ = std::min(maxMana_, manaAt(t_) + amount);
        manaT_ = t_;
    }
    bool attached_ = false;
    bool converting_ = false, snipeHit_ = false, augReviveUsed_ = false, augRevive_ = false;
    double poroReady_ = 0;
    bool hasMark_ = false;  // this fight's champion took Mark (mark x its players' Mark share)
    double markReady_ = 0;
    bool hasMissile_ = false, hasKraken_ = false, hasStorm_ = false, hasEclipse_ = false;
    // Shields on you: what's left of each and when it ends. Lifeline items (Sterak's Gage, Maw)
    // shield you once a fight when you drop low; they share one trigger, the strongest wins.
    struct ShieldUp { double amount, until; const void* src = nullptr; int giver = -2; };  // giver: 5v5 slot whose heal_shield_out it counts for (-2: none)
    std::vector<ShieldUp> shields_;
    std::vector<const Bag*> lifelines_;
    bool lifelineUsed_ = false, flowUsed_ = false;
    double lifelineReadyAt_ = 0;  // lifeline_ready_from_cooldown: when the lifeline is back in this fight
    double magicShare_ = 0.5;
    // Item passives (README.md, item effect keys; values from the item bin and the League wiki).
    std::vector<const Bag*> rampBags_;     // damage that ramps up over the first seconds in combat (Riftmaker, Liandry's)
    std::vector<const Bag*> energized_;    // Energized items (Stormrazor, Statikk Shiv, Rapid Firecannon, Voltaic Cyclosword)
    double energize_ = 0, energizeLethUntil_ = -1, energizeLeth_ = 0;
    int focusN_ = 0, focusCast_ = -1, castId_ = 0;  // Spear of Shojin's Focused Will stacks; cast instances
    double focusUntil_ = -1, focusAt_ = -1;
    // Xayah's Clean Cuts: stacks from casts that turn attacks into planted Feathers; feathers_ holds when each expires.
    std::vector<double> feathers_;
    int cleanCuts_ = 0;
    double cleanCutsUntil_ = -1;
    char curSlot_ = 0;                              // the ability being cast ('R': Malignance's Hatefog)
    size_t curIdx_ = static_cast<size_t>(-1);       // its index (trig_bound: only the ability an augment is on)
    double soul_ = 0;                               // Echoes of Helia's Soul Charges
    double censerUntil_ = -1;                       // Ardent Censer's Sanctify on you
    int seethe_ = 0, phantomN_ = 0;                 // Guinsoo's Rageblade's Seething Strike and Phantom stacks
    double lastAttackAt_ = -1e9;
    double flurryReady_ = 0, flurryUntil_ = -1;     // Yun Tal Wildarrows' Flurry
    double overdriveReady_ = 0, overdriveUntil_ = -1;  // Experimental Hexplate's Overdrive
    int barrageLeft_ = 0;                           // Fiendhunter Bolts' Opening Barrage
    double barrageReady_ = 0, barrageUntil_ = -1, barrageAs_ = 0;
    std::deque<std::pair<double, double>> delayed_;  // Death's Dance: damage stored (when, how much), taken over delay_duration
    bool resistBoosted_ = false, spellShieldUsed_ = false, steadfast_ = false;
    double retributionAd_ = 0;  // Overlord's Bloodmail's Retribution: the AD it adds right now
    double qssReadyAt_ = 0;     // Quicksilver (Quicksilver Sash, Mercurial Scimitar): when it can cleanse again
    bool openerUsed_ = false;   // the fight's first attack went (Dead Man's Plate Shipwrecker, Umbral Glaive Nightstalker)
    double itemHp_ = 0;                             // bonus Health from items alone (Warmog's Vitality)
    bool itemsRanged_ = false;                      // which of an item's melee/ranged values apply ("key~ranged")

    // fight
    double t_ = 0, duration_ = 0, nextAttack_ = 0, primaryRespawnAt_ = 0, spellbladeReady_ = 0;
    bool spellbladeArmed_ = false;
    double spellbladeArmedAt_ = 0;
    int attacks_ = 0;
    std::vector<double> readyAt_;
    std::vector<int> ccCasts_;          // casts so far of each ability whose crowd control comes every few casts
    std::vector<int> chainCast_;        // casts made so far in each chained ability's chain (Riven Q)
    std::vector<int> charges_;          // stored charges of each ammo ability (Bard W, Teemo R)
    std::vector<double> rechargeAt_;    // when the next charge comes back (1e18: all charges stored)
    std::vector<double> chainUntil_;    // when that chain's window for the next cast runs out
    static bool isChain(const Ability& a) { return a.casts > 1 && a.recastGap > 0; }
    // Attacks on one target in a row (afterAttacks), and the count each ability last cast at.
    int stackUid_ = -1, stackCount_ = 0;
    // Stacks your attacks and ability hits leave on the main target (Ability::perStackFromHits), and how long they last.
    int hitStackUid_ = -1, hitStackN_ = 0;
    double hitStackUntil_ = -1, hitStackFor_ = 0;
    std::vector<int> preStacks_;  // stacks built on minions before the fight, counted toward each ability's first cast
    std::vector<int> selfN_;          // each ability's own self stacks (Ability::selfStackMax)
    std::vector<double> selfUntil_;   // and when they run out
    void hitStack(const Enemy* e) {
        if (hitStackFor_ <= 0 || !e) return;
        if (e->uid != hitStackUid_ || t_ >= hitStackUntil_) { hitStackUid_ = e->uid; hitStackN_ = 0; }
        ++hitStackN_;
        hitStackUntil_ = t_ + hitStackFor_;
    }
    int selfStacks(size_t i) const {
        return i < selfN_.size() && t_ < selfUntil_[i] ? selfN_[i] : 0;
    }
    std::optional<DamageType> repeatType_;  // set while a spellblade's repeat on-hit applies (deal uses this type)
    std::vector<std::pair<int, int>> castStack_;
    std::vector<size_t> order_;
    std::vector<std::pair<double, double>> cc_;
    int myCombo_ = 0; double myComboUntil_ = -1;  // Combo Breaker on you
    std::vector<std::pair<double, double>> myHeld_;  // your immobilized spans (Combo Breaker's break-free)
    double myCcImmuneUntil_ = -1;                   // you broke free: immune to crowd control until then
    std::vector<const EnemyProfile*> team_;
    double totalWeight_ = 0;
    // Everyone on the field. enemies_[primary_] is the current target (-1: none alive).
    std::vector<Enemy> enemies_;
    int primary_ = -1;
    Enemy& P() { return enemies_[static_cast<size_t>(primary_)]; }
    const Enemy& P() const { return enemies_[static_cast<size_t>(primary_)]; }
    bool hasPrimary() const { return primary_ >= 0 && enemies_[static_cast<size_t>(primary_)].alive; }
    Vec me_;
    // Shadow Runner: flat move speed for a while after a dash, leap or blink ability, and after your stealth ends.
    double dashMs_ = 0, dashMsFor_ = 0, dashMsUntil_ = -1;
    bool dashMsOn() const {
        return posClock_ < dashMsUntil_ ||
               (stealthFrom_ >= 0 && posClock_ >= stealthUntil_ && posClock_ < stealthUntil_ + dashMsFor_);
    }
    // Move speed after the game's soft caps: past 415 only 80% of the rest counts, past 490 only 50%.
    double effMs() const {
        double ms = moveSpeed_ + (dashMs_ > 0 && dashMsOn() ? dashMs_ : 0.0);
        if (posClock_ < slowUntil_) ms *= 1.0 - slow_;
        if (ms > 490) ms = 415 + 0.8 * 75 + 0.5 * (ms - 490);
        else if (ms > 415) ms = 415 + 0.8 * (ms - 415);
        return ms;
    }
    double msSum_ = 0;  // bonus move speed x seconds, for Result::bonusMs
    double msFlat_ = 335;  // base and flat bonus move speed, which share bonuses multiply
    double moveSpeed_ = 335, posClock_ = 0, nextPosAt_ = 0, busyUntil_ = 0, wantRange_ = 0;
    Rng moveRng_{1, 2};
    double exposureSum_ = 0, exposureTime_ = 0, allyAmpSum_ = 0;
    std::map<std::string, double, std::less<>> allyBuffUntil_;
    static constexpr double kStep = 0.05;     // movement and damage-taken step, seconds
    // Server ticks (Scenario::tickHz): 0 for continuous time; else the step is one tick.
    double tickHz_ = 0, step_ = kStep;
    // The first tick at or after t (t itself without ticks). A time within a millionth of a tick of one
    // counts as on it, so float noise never costs a whole tick.
    double onTick(double t) const { return tickHz_ > 0 ? std::ceil(t * tickHz_ - 1e-6) / tickHz_ : t; }
    // How long something of length d started at from really takes: to the next tick (d itself without ticks).
    double ticked(double from, double d) const { return tickHz_ > 0 ? onTick(from + d) - from : d; }
    static constexpr double kPosEvery = 0.2;  // replay position snapshots, seconds
    static constexpr double kPosEveryTeam5 = 0.1;  // the same in the true 5v5 (10 Hz; README.md "True 5v5")
    static constexpr double kSummonMs = 600;  // how fast a following summon moves in the replay
    // A ready ultimate kept waiting this long behind basic abilities that keep coming back (very high ability
    // haste: Vladimir and Xerath with Eureka never cast it) goes next: players don't hold it through a fight.
    // Estimated, no data on ultimate timing; a normal rotation reaches its ultimate well inside it.
    static constexpr double kUltWait = 3.0;
    bool rUp_ = false;
    double rRoll_ = 0;
    Rng readyRng_{1, 9};  // which cooldowns are back at the fight's start (ready_from_cooldown)
    double throughResists_ = 1, burstRaw_ = 0;  // for damage mitigated: see setupDefences and enemyCasts
    double myHp_ = 0, incomingDps_ = 0, engageAt_ = 0, damageClock_ = 0, auraClock_ = 0, auraDps_ = 0;
    std::vector<std::pair<const Ability*, const Hit*>> auraHits_;
    std::map<const Ability*, std::deque<std::pair<double, Vec>>> auraTrail_;  // where a trail aura's cloud lies
    std::map<std::pair<const Ability*, size_t>, double> auraLast_;           // when each enemy last stood in it
    struct Placed { bool on = false; Vec at; double since = 0, lastIn = 0, readyAt = 0, clock = -1; };
    std::map<const Ability*, Placed> placed_;  // placed toggles (Anivia R): where each stands and since when
    std::vector<const Ability*> onhitAbilities_;
    bool abilityOnHitCall_ = false;  // an ability is applying its own on-hit effects (onHitAgain from castAbility)
    const Enemy* abilityOnHitOn_ = nullptr;  // the target the ability being cast applied on-hit effects to itself
    double vileDot_ = 0;  // seconds of damage over time the hit being dealt keeps ticking (Vile Decay stacks per tick)
    bool dead_ = false;
    // 5v5 (TeamFight, README.md "True 5v5"): the engine this fight is one champion of, its side (0 yours, 1 the
    // enemies') and place in the team. Its enemies_ are then the other team's real champions (synced each tick), the
    // damage, crowd control, heals, shields and buffs it gives go to them or its teammates, and nothing is drawn for
    // what they do to it. nullptr: the one-champion fight.
    TeamFight* tf_ = nullptr;
    int side_ = 0, slot_ = 0;
    Vec myVel_;  // how you moved on the last tick (the others aim their skillshots at where you'll be)
    // Crowd control the other team's champions put on you (5v5 only; hard crowd control goes into cc_).
    double rootUntil_ = -1, slowUntil_ = -1, slow_ = 0, silenceUntil_ = -1;
    // Buffs your teammates give you (5v5 only): stats until `until`, a refresh of the same key extends it.
    struct ExtBuff { std::string key; double until, ad, ap, as, ah, onhit, amp; };
    std::vector<ExtBuff> extBuffs_;
    double extOnhit_ = 0, extAmp_ = 0;   // on-hit magic damage and damage amplification from teammates' buffs
    int extCharges_ = 0;                 // empowered attacks a teammate gave you (Nami E)...
    double extChargeDmg_ = 0, extChargeUntil_ = -1;  // ...each this much magic damage, until then
    // Teammate hooks, defined after TeamFight (5v5 only).
    void teamSync(double now);
    bool teamHit(Enemy& target, double raw, double dmg, DamageType type, bool attack, bool execute);
    void teamCc(Enemy& target, const std::string& kind, double duration, double slow);
    int teamPick(double range, bool allyOnly, int skip, bool byNeed) const;
    void teamGive(int slot, double amount, bool shield, double duration, double over = 0);
    void creditCare(int giver, double amount);
    void teamBuffTo(int slot, const char* key, double dur, double ad, double ap, double as, double ah, double onhit, double amp, int charges);
    bool teamCare(double amount, bool shield, double duration, double range, bool allyOnly, double over = 0);
    void teamCareAll(double amount, bool shield, double duration, double radius);
    // The same around another spot (Cryptbloom's nova where an enemy fell); you aren't included. Returns how many.
    int teamCareAllAt(double amount, bool shield, double duration, double radius, Vec center);
    Vec takedownAt_{};  // where the enemy of the takedown being handled fell (takedownTriggers)
    void teamBuff(const char* key, double allies, double dur, double ad, double ap, double as, double ah, double onhit, double amp, int charges);
    void teamDied(double at);
    bool teamBackingOff() const;  // 5v5: your team has backed off (Rules::team5BackOff)
    bool poking() const;          // the fight is still in its poke phase (Rules::team5PokeMean, Rules::soloPokeMean)
    bool teamToAce() const;       // 5v5: your team fights to the ace (Rules::team5ToAce)
    // Minion waves (minions.hpp, README.md "Minion waves"): defined with the 5v5 hooks below.
    bool takeMinionHit(double dmg, double at);
    bool minionsOn() const;
    void minionBlock(std::vector<std::pair<double, Enemy*>>& hit, Vec dir, const Ability& a);
    void minionsFromCast(const Ability& a, Vec aim, double amp);
    bool minionAttack();
    bool minionHop(size_t i, double need);
    double minionHitRaw(const Ability& a, const Minion& m, double amp);
    bool minionDamage(size_t k, double dmg, bool physical, bool attack);
    int blockedBy_ = -1;  // the minion that stopped this cast's skillshot (minionBlock -> minionsFromCast)
    int careTo_ = -1;  // the teammate (slot) your last heal or shield landed on (5v5)
    bool dying_ = false;  // die() is under way
    bool fleeing_ = false;  // 5v5: running from the fight (Rules::team5FleeHp)
    // 5v5: Serpent's Fang's Shield Reaver. Yours (reave_ share of a champion's shields up now, once, when it isn't already
    // affected; reaveWounds_ cut on shields it gains for reaveDuration_ s) and on you (reaveUntil_, reaveCut_).
    double reave_ = 0, reaveWounds_ = 0, reaveDuration_ = 0, reaveUntil_ = -1, reaveCut_ = 0;
    double consonance_ = 0, consonanceRange_ = 900, consonanceAt_ = 0;  // 5v5: Diadem of Songs' Consonance
    double fleeAt_ = -1;    // when the player turns to run
    // Cheating death (ChampionKit::deathAct / reviveFrac): used once a fight.
    bool deathUsed_ = false;
    double invulnUntil_ = -1, dieAt_ = -1, reviveAt_ = -1, deathOnhit_ = 0;
    // A window after a death you cheated (a zombie passive, a revive, Totentanz, Hellbent): hits in it don't count as
    // damage mitigated (the game counts none: real holders' mitigated share runs 15-45 points under a simulator that
    // counted them, missing-mechanic finder 2026-12-11). An ultimate that keeps you up (Tryndamere, Kindred) still counts.
    double deadUntil_ = -1;
    int butterflies_ = 0;  // Enchanting Butterflies gathered
    double danceReady_ = 0;  // Totentanz: when A Dance with Death is back
    // Hellbent: back after revive_cd (drawn at the fight's start like other cooldowns), and only at revive_stacks
    // stacks: a stack per attack or ability cast that hits a champion, all lost revive_stack_time seconds after the last.
    double reviveReady_ = 0, hellAt_ = -1e9;
    int hellN_ = 0, hellCast_ = -1;
    double growHp_ = 0, growUntil_ = -1;  // Growth Spurt's max Health and when it ends
    bool danceOn_ = false;
    bool deathActing_ = false;
    double attackLockUntil_ = -1;  // Ability::lockCasts: no attacks until then  // in a death passive's borrowed time (Karthus, Kog'Maw, Sion)

    static double levelScale(int level) { return statGrowth(level); }

    void addBag(const Bag& src, Bag& dst) {
        for (const auto& [k, v] : src) {
            if (k == "armor_pen" || k == "magic_pen_pct") dst[k] = 1.0 - (1.0 - get(dst, k)) * (1.0 - v);
            else dst[k] += v;
        }
    }

    // Effect values at this fight's level: an "x_l1"/"x_l18" pair becomes "x" (straight line between).
    Bag atLevel(const Bag& b) const {
        Bag out;
        const double lv = std::min(1.0, (sc_.level - 1) / 17.0);  // values by level stop at 18
        for (const auto& [k, v] : b) {
            const size_t n = k.size();
            if (n > 3 && (k.compare(n - 3, 3, "_l1") == 0 || k.compare(n - 3, 3, "_b1") == 0)) continue;
            if (n > 4 && k.compare(n - 4, 4, "_l18") == 0) {
                const std::string base = k.substr(0, n - 4);
                const double v1 = get(b, base + "_l1");
                out[base] += v1 + (v - v1) * lv;
            } else if (const size_t lv = k.rfind("_lv"); lv != std::string::npos && lv + 3 < n &&
                       k.find_first_not_of("0123456789", lv + 3) == std::string::npos) {
                // A step the game adds at a champion level (its ByCharLevelBreakpoints): "x_lv6" joins "x" from level 6.
                if (sc_.level >= std::stoi(k.substr(lv + 3))) out[k.substr(0, lv)] += v;
                else out[k.substr(0, lv)] += 0.0;
            } else if (n > 4 && k.compare(n - 4, 4, "_b18") == 0) {
                // Item values that hold until level 8, then grow by the same step each level 9-18 (Kraken
                // Slayer, Immortal Shieldbow: the bin's ByCharLevelBreakpoints at level 9).
                const std::string base = k.substr(0, n - 4);
                const double v1 = get(b, base + "_b1");
                out[base] += v1 + (v - v1) * std::clamp((sc_.level - 8) / 10.0, 0.0, 1.0);
            } else {
                out[k] += v;
            }
        }
        return out;
    }

    // Melee/ranged values: "<key>__ranged" (the client's ranged numbers, e.g. Symphony of War) and "<key>~ranged"
    // (an item's ranged value) replace "<key>" for ranged champions; melee champions keep "<key>".
    static Bag forRange(const Bag& b, bool ranged) {
        auto rangedKey = [](const std::string& k) -> size_t {
            static const std::string a = "__ranged", t = "~ranged";
            if (k.size() > a.size() && k.compare(k.size() - a.size(), a.size(), a) == 0) return k.size() - a.size();
            if (k.size() > t.size() && k.compare(k.size() - t.size(), t.size(), t) == 0) return k.size() - t.size();
            return std::string::npos;
        };
        Bag out;
        for (const auto& [k, v] : b)
            if (rangedKey(k) == std::string::npos) out[k] = v;
        if (ranged)
            for (const auto& [k, v] : b)
                if (const size_t at = rangedKey(k); at != std::string::npos) out[k.substr(0, at)] = v;
        return out;
    }

    static bool immobilizes(const Ability& a) { return !a.cc.empty() && a.cc != "slow" && a.cc != "silence"; }

    // Adaptive Force: Ability Power, or 0.6 bonus AD each when the build has more AD than AP.
    void addAdaptive(double af, double* gotAp = nullptr, double* gotAd = nullptr) {
        if (ap_ >= bonusAd_) { ap_ += af; if (gotAp) *gotAp += af; }
        else { bonusAd_ += 0.6 * af; ad_ += 0.6 * af; if (gotAd) *gotAd += 0.6 * af; }
    }

    // Share of a missing-Health passive's full strength (Olaf's Berserker Rage: full at missing_cap missing).
    double missingFrac() const {
        return maxHp_ > 0 ? std::clamp((1.0 - myHp_ / maxHp_) / FXOR("missing_cap", 0.7), 0.0, 1.0) : 0.0;
    }
    // Multishot's quest: tier k (k extra missiles) once the ability has hit champions (multishot_qk / its base cooldown)
    // times. A cast every cooldown for multishot_uptime of the game so far (rules levelMinutes at the fight's level), one
    // champion hit a cast, makes that minutes x 60 x uptime x (1 + haste / 100) >= multishot_qk: the base cooldown cancels.
    double multishotTier(const Bag& f) const {
        const double m = rules_.minuteAt(sc_.level);
        const double reach = (m >= 1e8 ? 0.0 : m) * 60.0 * get(f, "multishot_uptime") * (1.0 + ah_ / 100.0);
        int tier = 0;
        for (int k = 1; k <= 6; ++k)
            if (const double need = get(f, "multishot_q" + std::to_string(k)); need > 0 && reach >= need) tier = k;
        return tier;
    }
    // Overlord's Bloodmail's Retribution: up to ad_missing_pct more Attack Damage, full at ad_missing_at missing Health.
    void updateRetribution() {
        const double at = FXOR("ad_missing_at", 0.7);
        const double frac = maxHp_ > 0 ? std::clamp((1.0 - myHp_ / maxHp_) / at, 0.0, 1.0) : 0.0;
        const double want = FX("ad_missing_pct") * frac * (ad_ - retributionAd_);
        ad_ += want - retributionAd_;
        bonusAd_ += want - retributionAd_;
        retributionAd_ = want;
    }
    void updateAs() {
        const double raw = (ch_.as + ch_.asRatio * (bonusAs_ + tempAs_ + chargedAs() + msToAs_ * effMs() +
                                                    FX("as_missing") * missingFrac())) *
                           (1.0 + FX("total_as_mult") + ch_.mayhemAs);
        // Floored just above zero: a bookkeeping slip that took away more attack speed than was given (Viego's possession
        // before buffs took back exactly what they gave) once made the wind-up negative and ran the clock backwards forever.
        attackSpeed_ = std::max(1e-3, std::min(asCap_, raw));
        // A kit's own lower cap whose excess becomes bonus AD (Zeri's Burst Fire: AttackSpeedCap 1.5,
        // ExcessAttackSpeedToADMult 0.6 bonus AD per 1% bonus attack speed over it; game files), redone as attack speed
        // changes. The wiki: the AD counts excess bonus attack speed percent, not raw attack speed, so the raw excess is
        // divided by the attack speed ratio. Only a buff marked lifts_as_cap (Lightning Crash's Overcharge) goes past the
        // cap, by its own attack speed, and adds no AD (the excess is counted before it).
        if (FX("own_as_cap") > 0) {
            const double mult = 1.0 + FX("total_as_mult") + ch_.mayhemAs;
            const double lift = ch_.asRatio * capLiftAs_ * mult;
            const double under = std::min(asCap_, raw - lift);
            const double ratio = ch_.asRatio > 0 ? ch_.asRatio * mult : 1.0;
            const double extra = FX("excess_as_ad") * 100.0 * std::max(0.0, under - FX("own_as_cap")) / ratio;
            bonusAd_ += extra - excessAd_;
            ad_ += extra - excessAd_;
            excessAd_ = extra;
            attackSpeed_ = std::max(1e-3, std::min(asCap_, std::min(under, FX("own_as_cap")) + lift));
        }
    }

    // Stacks an item gains with time (timed_every seconds each, up to timed_max) between the game minute it starts
    // stacking (timed_from_minute, real games) and the minute a typical player reaches this fight's level.
    // A Mana Charge (timed_hasted) is an item cooldown, so item haste speeds it up (the wiki's item haste table: 8 s).
    double timedStacks(const Bag& f) const {
        if (get(f, "timed_max") <= 0 || get(f, "timed_every") <= 0) return 0;
        const double every = get(f, "timed_every") * (get(f, "timed_hasted") > 0 ? 100.0 / (100.0 + buildItemHaste_) : 1.0);
        return std::clamp(std::floor((rules_.minuteAt(sc_.level) - get(f, "timed_from_minute")) * 60.0 / every + 1e-9),
                          0.0, get(f, "timed_max"));
    }
    double buildItemHaste_ = 0;  // the build's item haste, known before its effects are added up (timedStacks)

    void setupBuild(const Build& b) {
        Bag stats;
        std::vector<const Effect*> effects;
        buildItemHaste_ = 0;
        for (const auto& id : b.items) buildItemHaste_ += get(lib_.items.at(id).effects, "item_haste");
        for (const auto& id : b.augments) buildItemHaste_ += get(lib_.augments.at(id).effects, "item_haste");
        for (const auto& id : b.items) {
            const Effect* e = &lib_.items.at(id);
            // A Tear item whose Mana Charge is full by this fight's minute has transformed (Manamune -> Muramana).
            if (!e->transformsInto.empty() && lib_.items.count(e->transformsInto) && get(e->effects, "timed_max") > 0 &&
                timedStacks(e->effects) >= get(e->effects, "timed_max"))
                e = &lib_.items.at(e->transformsInto);
            effects.push_back(e);
        }
        for (const auto& id : b.augments) {
            const Effect& a = lib_.augments.at(id);
            // Item upgrades do nothing without their item.
            if (!a.needsItem.empty() && std::find(b.items.begin(), b.items.end(), a.needsItem) == b.items.end()) continue;
            effects.push_back(&a);
        }
        // Headliner pieces and stat shards (--extra-augs) come with every build; an empty build is only
        // the exposure probe (meanExposure), which leaves them out like the rest of the build.
        if (!b.items.empty() || !b.augments.empty())
            for (const auto& id : lib_.extraAugments) effects.push_back(&lib_.augments.at(id));
        // Stackosaurus Rex: more permanent stacks from abilities, from the level it is taken on. The kit's stacks that
        // build up over a game are its stats that grow from 0 at level 1 to an assumed count at 18
        // (data/kit_passives.json), one level's worth a level; those gained after the pick count again.
        stackAmp_ = 0;
        for (const Effect* e : effects)
            if (get(e->effects, "permanent_stack_amp") > 0)
                stackAmp_ += get(e->effects, "permanent_stack_amp") *
                             std::clamp((std::min(static_cast<double>(sc_.level), 18.0) - get(e->effects, "permanent_stack_from_level", 1)) / 17.0, 0.0, 1.0);
        // stacks_from_cs: kill stacks by this fight's game minute from the minions this champion kills a minute in real
        // games (data/minion_cs.json), a large-minion share from the waves spawned so far, and its takedowns a minute
        // (takedowns_pm, the same figure Weapon of Destiny uses).
        stackEst_ = -1;
        double killStatEst = -1;
        if (rules_.stacksFromCs > 0 && !rules_.minions.cs.empty()) {
            const MinionData& md = rules_.minions;
            const auto it = md.cs.find(ch_.id);
            const double csPm = it != md.cs.end() ? it->second : md.csAll;
            const double tdPm = ch_.takedownsPm;  // takedowns a minute in real games (champions.json takedowns_pm)
            const double minute = rules_.minuteAt(sc_.level);
            const double large = md.loaded ? md.largeShare(minute * 60.0) : 0.0;
            const double kills = csPm * minute;
            for (const auto& a : ch_.abilities)
                if (a.killStacksUnit > 0) stackEst_ = kills * (a.killStacksUnit * (1 - large) + a.killStacksLarge * large);
            if (!ch_.killStat.empty())
                killStatEst = kills * (ch_.killStatUnit * (1 - large) + ch_.killStatLarge * large) + tdPm * minute * ch_.killStatChampion;
        }
        // Weapon of Destiny: the first Legendary item is the Weapon; each takedown adds its Destiny stats. The fight sees
        // the champion's takedowns per minute times destiny_minutes, the minutes of takedowns a Weapon holds on average
        // over a real game (the augment's note). Move speed and heal power are effect keys.
        destinyFx_ = Effect{};
        double takedowns = 0;
        for (const Effect* e : effects) takedowns += get(e->effects, "destiny_minutes") * ch_.takedownsPm;
        if (takedowns > 0)
            for (const auto& id : b.items) {
                const Effect& it = lib_.items.at(id);
                if (it.slot != "legendary") continue;
                for (const auto& [k, v] : it.destiny)
                    (k == "ms_pct" || k == "heal_shield_power" ? destinyFx_.effects : destinyFx_.stats)[k] += v * takedowns;
                effects.push_back(&destinyFx_);
                break;
            }
        if (!ch_.kitStats.empty() || !ch_.kitEffects.empty() || killStatEst >= 0) {
            kitFx_.stats = ch_.kitStats;
            kitFx_.effects = ch_.kitEffects;
            if (killStatEst >= 0) {  // replaces the level-based estimate; Stackosaurus Rex's later stacks count again
                kitFx_.stats.erase(ch_.killStat + "_l1");
                kitFx_.stats.erase(ch_.killStat + "_l18");
                kitFx_.stats[ch_.killStat] = killStatEst * (1 + stackAmp_);
            }
            if (stackAmp_ > 0) {
                std::vector<std::pair<std::string, double>> more;
                for (const auto& [k, v] : kitFx_.stats) {
                    if (k.size() < 4 || k.compare(k.size() - 4, 4, "_l18") != 0) continue;
                    const std::string base = k.substr(0, k.size() - 4);
                    if (get(kitFx_.stats, base + "_l1") == 0 && v > 0) more.push_back({base, stackAmp_ * v});
                }
                for (const auto& [base, extra] : more) kitFx_.stats[base] += extra;
            }
            effects.push_back(&kitFx_);
        }
        ranged_ = ch_.ranged;
        attackRange_ = ch_.attackRange;
        for (const auto& a : ch_.abilities) {
            hasDash_ |= a.geo.move != Move::None;
            hasImmobilize_ |= immobilizes(a);
        }
        hasDash_ |= get(ch_.kitEffects, "attack_dash") > 0;  // Kalista's Martial Poise: a dash with every attack
        // Kit crowd control that rides on casts (Pyromania, Doom, Mark of the Storm) counts too.
        for (const char* k : {"cast_cc_every", "cast_cc_cd", "mark_stun"}) hasImmobilize_ |= get(ch_.kitEffects, k) > 0;
        double bestBlade = -1;
        // Melee or ranged for the "__ranged" values: Draw Your Sword makes you melee, Kayle's kit ranged from level 6.
        bool rangedFor = ch_.ranged;
        for (const Effect* e : effects) {
            if (get(e->effects, "sword_ad") > 0) rangedFor = false;
            if (get(e->effects, "attack_range_set") > ch_.attackRange && sc_.level >= get(e->effects, "attack_range_level"))
                rangedFor = true;
        }
        itemsRanged_ = rangedFor;
        itemHp_ = 0;
        for (const Effect* e : effects) {
            const bool isItem = lib_.items.count(e->key) && &lib_.items.at(e->key) == e;
            const Bag st = forRange(atLevel(e->stats), rangedFor);
            addBag(st, stats);
            if (isItem) itemHp_ += get(st, "hp");
            bags_.push_back(forRange(atLevel(e->effects), rangedFor));
            const Bag& f = bags_.back();
            addBag(f, fx_);
            if (isItem) addBag(f, itemFx_);
            if (get(f, "ramp_amp_max") > 0) rampBags_.push_back(&f);
            if (get(f, "energized") > 0) energized_.push_back(&f);
            if (get(f, "spellblade_cd") > 0) {  // spellblades don't stack: keep the strongest
                const double power = get(f, "spellblade_base_ad") * 3 + get(f, "spellblade_ap") * 3;
                if (power > bestBlade) { bestBlade = power; spellblade_ = &f; }
            }
            if (get(f, "proc_cd") > 0) abilityProcs_.push_back({&f, 0, 0, isItem});
            if (get(f, "active_cd") > 0) actives_.push_back({&f, 0, 0, isItem});
            if (get(f, "missile_cd") > 0) { hasMissile_ = true; missile_.fx = &f; }
            if (get(f, "kraken_every") > 0) { hasKraken_ = true; kraken_.fx = &f; }
            if (get(f, "storm_every") > 0) { hasStorm_ = true; storm_.fx = &f; }
            if (get(f, "maxhp_proc_cd") > 0) { hasEclipse_ = true; eclipse_.fx = &f; }
            if (get(f, "lifeline_duration") > 0) lifelines_.push_back(&f);
            if (get(f, "poro_cd") > 0) poro_ = &f;
            if (get(f, "trig_on") > 0) {
                Trig tr;
                tr.fx = &f;
                tr.item = isItem;
                tr.readyAt = get(f, "trig_first");
                trigs_.push_back(std::move(tr));
            }
            // A second trigger on the same effect (Clown College's Deceive beside Backstab): its "trig2_" keys as "trig_".
            if (get(f, "trig2_on") > 0) {
                Bag g;
                for (const auto& [k, v] : f)
                    if (k.rfind("trig2_", 0) == 0) g["trig_" + k.substr(6)] = v;
                bags_.push_back(std::move(g));
                Trig tr;
                tr.fx = &bags_.back();
                tr.readyAt = get(bags_.back(), "trig_first");
                trigs_.push_back(std::move(tr));
            }
            for (const char* p : {"stack_", "stack2_"})
                if (get(f, std::string(p) + "max") > 0) stacks_.push_back({&f, p});
            if (!e->bind.empty()) {
                const auto cs = e->cardSlots.find(std::to_string(ch_.championId));
                bound_.push_back({&f, static_cast<size_t>(-1), e->bind, cs == e->cardSlots.end() ? '\0' : cs->second});
            }
        }
        // Stacks an item gains with time (Rod of Ages' Timeless: stats every timed_every seconds, up to timed_max): those
        // gained between the game minute it is usually finished (timed_from_minute, real games) and the minute a typical
        // player reaches this fight's level (Rules::levelMinutes).
        for (const Bag& f : bags_) {
            if (get(f, "timed_max") <= 0 || get(f, "timed_every") <= 0) continue;
            const double n = timedStacks(f);
            stats["hp"] += n * get(f, "timed_hp");
            stats["mana"] += n * get(f, "timed_mana");
            stats["ap"] += n * get(f, "timed_ap");
            itemHp_ += n * get(f, "timed_hp");
        }
        // Heartsteel's stacks (heartsteel_stack_hp: the share of its Health that stands in for the stacks a game gives):
        // a stack per enemy each time its per-target cooldown is back. With item haste it is back for more fights
        // (ready_from_cooldown's real fight gaps), so more stacks. ASSUMPTION: stacks grow with the share of fights it
        // is back for; engaging more often to stack it isn't modeled.
        if (sc_.readyFromCooldown > 0)
            for (const Bag& f : bags_) {
                const double cd = get(f, "heartsteel_cd"), stackHp = get(f, "heartsteel_stack_hp");
                if (cd <= 0 || stackHp <= 0 || FX("item_haste") <= 0) continue;
                const double extra = stackHp * (readyShare(itemCd(cd)) / std::max(1e-9, readyShare(cd)) - 1.0);
                stats["hp"] += extra;
                itemHp_ += extra;
            }
        overhealCap_ = FX("overheal_shield");
        // Mad Scientist: each life rolls one of two forms, half the time each (its own draw, so other fights don't shift).
        if (FX("mad_scientist") > 0) {
            Rng roll(targetSeed_ ^ 0x9e3779b97f4a7c15ULL, 7);
            if (roll.chance(0.5)) {  // big: more AP and bonus AD, more Health
                fx_["ap_amp"] += FX("mad_ap_amp");
                fx_["bonus_ad_pct"] += FX("mad_ad_amp");
                fx_["hp_pct"] += FX("mad_hp_pct");
            } else {  // small: ability haste and move speed
                stats["ah"] += FX("mad_ah");
                fx_["ms_pct"] += FX("mad_ms_pct");
            }
        }
        // Pin Cushion upgrades one ability the game tags Trait_AttackBuff_Duration. With two tagged, the later one in Q, W,
        // E, R order, so the ultimate when it is tagged (Zeri R, Nico in game 2026-12-04); for Nilah Q+W and Warwick W+E
        // that rule is unverified (the game's choice is not in its data).
        if (FX("nail_dmg") > 0)
            for (size_t i = 0; i < ch_.abilities.size(); ++i)
                if (ch_.abilities[i].attackBuffDuration) nailSlot_ = static_cast<int>(i);
        const double g = levelScale(sc_.level);
        baseAd_ = ch_.ad + ch_.adG * g;
        // Awe (wiki): Manamune / Muramana 2% maximum mana as bonus AD, Archangel's 1% and Seraph's 2% bonus mana as AP,
        // Winter's Approach / Fimbulwinter 15% bonus mana as health. Manaflow's grown mana is not counted (no stacks).
        // Before the conversions below, so ADAPt also turns Awe's AD into AP; with No Mana, No Problem items give no
        // mana, so only the champion's own mana counts. Mana champions only (items give energy champions no mana).
        if (ch_.resource == 1) {
            const double itemMana = FX("mana_to_ap") > 0 ? 0.0 : get(stats, "mana");
            stats["ad"] += FX("awe_ad_max_mana") * (ch_.mana + ch_.manaG * g + itemMana);
            stats["ap"] += FX("awe_ap_bonus_mana") * itemMana;
            stats["hp"] += FX("awe_hp_bonus_mana") * itemMana;
            // Dawncore's First Light: AP per 100% bonus base mana regen from any source (item bin APPerManaRegen).
            stats["ap"] += FX("ap_per_mana_regen") * get(stats, "mana_regen");
        }
        stats["ad"] += sc_.bonusAd; stats["ap"] += sc_.bonusAp; stats["as"] += sc_.bonusAs; stats["ah"] += sc_.bonusAh;
        bonusAd_ = get(stats, "ad");
        excessAd_ = 0;
        ap_ = get(stats, "ap");
        // AP that grows with level (Witchful Thinking: ap_min at level 1 up to ap_max at 18).
        if (FX("ap_max") > 0) ap_ += FX("ap_min") + (FX("ap_max") - FX("ap_min")) * std::min(1.0, (sc_.level - 1) / 17.0);
        // Converting one damage stat into the other (escAPADe, ADAPt).
        if (FX("ap_to_ad") > 0) {
            const double amp = rules_.ampBeforeConvert > 0 ? 1.0 + FX("ap_amp") : 1.0;
            bonusAd_ += ap_ * amp * FX("ap_to_ad");
            ap_ = 0;
        }
        if (FX("ad_to_ap") > 0) { ap_ += bonusAd_ * FX("ad_to_ap"); bonusAd_ = 0; }
        // Draw Your Sword: melee, with stats that grow with the range given up (most from 500 range up).
        double sword = 0;
        if (FX("sword_ad") > 0) {
            const double floor = FXOR("sword_floor", 500), ceil = FXOR("sword_ceiling", 650);
            sword = 1.0 + std::clamp((attackRange_ - floor) / std::max(1.0, ceil - floor), 0.0, 1.0);
            swordMelee_ = attackRange_ > FX("sword_range");
            if (attackRange_ > FX("sword_range")) { attackRange_ = FX("sword_range"); ranged_ = false; }
        }
        if (FX("attack_range_set") > attackRange_ && sc_.level >= FX("attack_range_level")) {  // Kayle: ranged from level 6
            attackRange_ = FX("attack_range_set");
            ranged_ = true;
        }
        if (FX("attack_range_set2") > attackRange_ && sc_.level >= FX("attack_range_level2"))  // Kayle: farther from 16
            attackRange_ = FX("attack_range_set2");
        attackRange_ += ranged_ ? FX("range_ranged") : FX("range_melee");
        baseAttackRange_ = attackRange_;
        baseRanged_ = ranged_;
        applyFormRange();
        // Flat Adaptive Force (stat anvils, Slap Around's stacks when the kit can immobilize).
        addAdaptive(FX("adaptive_flat") + (hasImmobilize_ ? FX("cc_af") : 0.0));
        // Stat anvils' damage shard (Stats!): the AP shard for AP builds, the AD one otherwise (wiki shard values).
        if (ap_ >= bonusAd_) ap_ += FX("shard_ap");
        else { bonusAd_ += FX("shard_ad"); ad_ += FX("shard_ad"); }
        // Adaptive amplifiers boost whichever of AP or bonus AD the build has more of.
        const double adaptive = FX("adaptive_amp");
        if (ap_ >= bonusAd_) ap_ *= 1.0 + adaptive;
        else bonusAd_ *= 1.0 + adaptive;
        // Goliath's Adaptive Force amp (adaptive_amp_total): AP builds get AP, AD builds get TOTAL AD, base included
        // (real games: AD -12.6% with bonus-AD-only, +0.2% with total, over 2,196 readings; AP builds' AD unchanged).
        const double adaptiveTotal = FX("adaptive_amp_total");
        if (ap_ >= bonusAd_) ap_ *= 1.0 + adaptiveTotal;
        else bonusAd_ += adaptiveTotal * (baseAd_ + bonusAd_);
        ap_ *= 1.0 + FX("ap_amp");
        bonusAd_ *= 1.0 + FX("bonus_ad_pct");  // "% bonus Attack Damage" (Big Shot, Heavy Is The Crown)
        crit_ = get(stats, "crit") + FX("crit_per_ap") * ap_;
        crit_ *= 1.0 + FX("crit_chance_mult");  // Yasuo, Yone: double crit chance
        const double rawCrit = crit_;  // before the cap: Upgrade Infinity Edge's Excoriate scales from all crit chance, past 100% too (wiki)
        if (crit_ > 1.0) {  // Mayhem: crit chance above 100% becomes Adaptive Force (AP or 0.6 AD each)
            addAdaptive((crit_ - 1.0) * 100.0 * rules_.critOverflowAf);
            crit_ = 1.0;
        }
        critDamage_ = get(stats, "crit_damage") + FX("crit_damage_per_crit") * rawCrit;
        if (FX("crit_damage_mult") > 0)  // Senna: her whole crit multiplier is scaled (CritDamageMod)
            critDamage_ = (rules_.critMult + critDamage_) * FX("crit_damage_mult") - rules_.critMult;
        // Jhin: bonus AD from level, crit chance and bonus attack speed (before the build's % AD).
        bonusAd_ += (FX("whisper_ad_pct") + FX("whisper_crit") * crit_ * 100.0 +
                     FX("whisper_as") * 100.0 * (ch_.asG * g + get(stats, "as"))) * (baseAd_ + bonusAd_);
        ad_ = baseAd_ + bonusAd_;
        bonusAd_ += (FX("ad_pct") + sword * FX("sword_ad")) * ad_;  // "% Attack Damage" (Blunt Force)
        ad_ = baseAd_ + bonusAd_;
        bonusAs_ = ch_.asG * g + get(stats, "as") + FX("as_per_ap") * ap_ + sword * FX("sword_as") +
                   (sc_.onFire ? rules_.fireAs : 0.0) +
                   (FX("attack_dash") > 0 ? FX("attack_dash_as") : 0.0);  // Dashing on a kit that dashes with attacks
        // Tickle Monster: bonus AD becomes attack speed (ad_to_as per point of AD).
        if (FX("ad_to_as") > 0) {
            bonusAs_ += FX("ad_to_as") * bonusAd_;
            bonusAd_ = 0;
            ad_ = baseAd_;
        }
        // Big Shot: a share of bonus attack speed becomes crit damage (as_crit_rate per 1.0 attack speed).
        if (FX("as_to_crit") > 0) {
            const double moved = FX("as_to_crit") * bonusAs_;
            bonusAs_ -= moved;
            critDamage_ += moved * FX("as_crit_rate");
        }
        double ahFromAs = 0;
        if (FX("as_to_ah") > 0) {  // Purist - Caster: all bonus attack speed becomes ability haste
            ahFromAs = FX("as_to_ah") * 100.0 * bonusAs_;
            bonusAs_ = 0;
        }
        msToAs_ = FX("ms_to_as");
        asCap_ = std::max(rules_.asCap, FX("as_cap"));
        if (FX("as_fixed") > 0) asCap_ = FX("as_fixed");  // Jhin: attack speed never changes
        // Mana (energy pools don't grow). Mind to Matter turns some of it into Health.
        if (ch_.resource == 1) {
            maxMana_ = ch_.mana + ch_.manaG * g + get(stats, "mana");
            if (FX("mana_to_ap") > 0) {  // No Mana, No Problem: items' mana becomes AP
                ap_ += FX("mana_to_ap") * get(stats, "mana") * (1.0 + FX("ap_amp"));
                maxMana_ -= get(stats, "mana");
            }
            manaRegen_ = (ch_.manaRegen + ch_.manaRegenG * g) * (1.0 + get(stats, "mana_regen") + rules_.resourceRegenBonus) +
                         rules_.abyssManaRegen * maxMana_;
            bonusMana_ = std::max(0.0, maxMana_ - (ch_.mana + ch_.manaG * g));
        } else if (ch_.resource == 2) {
            maxMana_ = ch_.mana;
            manaRegen_ = ch_.manaRegen * (1.0 + rules_.resourceRegenBonus);
        }
        mana_ = maxMana_ * std::clamp(sc_.startMana, 0.0, 1.0);
        // Health regeneration per second: the champion's base, raised by items' base health regen (Warmog's, Spirit
        // Visage: +100%). It ticks every 0.5 s like League's and goes through heal() (Spirit Visage, Grievous Wounds).
        hpRegen_ = (ch_.hpRegen + ch_.hpRegenG * g) * (1.0 + get(stats, "hp_regen"));
        manaT_ = 0;
        costMult_ = 1.0 + FX("cost_mult");
        // Vladimir's Crimson Pact: 160% of his ability power as bonus Health and 3.33% of his bonus
        // Health as ability power; the two do not feed each other (League wiki), so each reads the
        // other stat before this conversion.
        const double pactHp = FX("hp_per_ap") * ap_;
        bonusHp_ = get(stats, "hp") + (hasImmobilize_ ? FX("cc_hp") : 0.0) +
                   (ch_.resource == 1 ? FX("mana_to_hp") * maxMana_ : 0.0) + pactHp;
        const double baseHp = ch_.hp + ch_.hpG * g + rules_.mayhemHp(sc_.level, ch_.ranged);  // Mayhem bonus base health
        // Warmog's Vitality: more bonus Health from items.
        bonusHp_ += FX("item_hp_amp") * itemHp_;
        const double hpScale = (1.0 + FX("hp_pct") + sword * FX("sword_hp")) * (1.0 + FX("hp_mult"));
        maxHp_ = (baseHp + bonusHp_) * hpScale;
        bonusHp_ = maxHp_ - baseHp;
        // Riftmaker's Void Infusion, Lich Brain, Crimson Pact: AP from bonus Health. escAPADe turns it into AD too ("Convert
        // ALL of your ability power"; the game converts the final AP, Rabadon's included: rule ap_amp_before_conversion).
        const double hpAp = FX("ap_per_bonus_hp") * (bonusHp_ - pactHp * hpScale) * (1.0 + FX("ap_amp"));
        if (FX("ap_to_ad") > 0) bonusAd_ += hpAp * FX("ap_to_ad") * (1.0 + FX("ad_pct") + sword * FX("sword_ad"));
        else ap_ += hpAp;
        double hpLethality = 0;
        if (FX("hp_to_lethality") > 0) {  // Gift of the Drowned: bonus Health becomes Lethality
            hpLethality = FX("hp_to_lethality") * bonusHp_;
            maxHp_ = baseHp;
            bonusHp_ = 0;
        }
        // Health-to-AD items (Overlord's Bloodmail) and base-AD bonuses (Sterak's Gage).
        // ADAPt turns the AD from Health into AP too, like the rest of your bonus AD.
        const double hpAd = FX("ad_per_bonus_hp") * bonusHp_;
        if (FX("ad_to_ap") > 0) ap_ += hpAd * FX("ad_to_ap") * (1.0 + FX("ap_amp"));
        else bonusAd_ += hpAd;
        bonusAd_ += FX("base_ad_pct") * baseAd_;
        // Atma's Reckoning's Big Hands: crit chance from bonus Health, up to a cap (past 100% it becomes
        // Adaptive Force, as above).
        if (FX("crit_per_bonus_hp") > 0) {
            crit_ += std::min(FXOR("crit_bonus_hp_cap", 1.0), FX("crit_per_bonus_hp") * bonusHp_);
            if (crit_ > 1.0) { addAdaptive((crit_ - 1.0) * 100.0 * rules_.critOverflowAf); crit_ = 1.0; }
        }
        ad_ = baseAd_ + bonusAd_;
        bonusArmor_ = get(stats, "armor") + (hasDash_ ? FX("dash_armor") : 0.0) + rules_.mayhemResist(ch_.ranged);
        bonusMr_ = get(stats, "mr") + (hasDash_ ? FX("dash_mr") : 0.0) + rules_.mayhemResist(ch_.ranged);
        // Armor or Magic Resist by the damage type of the enemy struck (Adaptive Ward, Stay Resolute): split by the
        // enemy team's physical share.
        if (FX("adaptive_resist") > 0) {
            bonusArmor_ += FX("adaptive_resist") * sc_.enemyPhysShare;
            bonusMr_ += FX("adaptive_resist") * (1.0 - sc_.enemyPhysShare);
        }
        // Percent bonus resists (Fortified, Mystic Guard, Steadfaster Presence) multiply all bonus Armor / MR.
        const double rawBonusArmor = bonusArmor_, rawBonusMr = bonusMr_;
        bonusArmor_ *= 1.0 + FX("bonus_armor_pct") + FX("bonus_resist_pct");
        bonusMr_ *= 1.0 + FX("bonus_mr_pct") + FX("bonus_resist_pct");
        armor_ = ch_.armor + ch_.armorG * g + bonusArmor_;
        mr_ = ch_.mr + ch_.mrG * g + bonusMr_;
        // An ability passive that adds a share of total Armor / Magic Resist as bonus (Malphite W, Poppy W, Taric W).
        const double armorTotalPct = FX("armor_total_pct"), mrTotalPct = FX("mr_total_pct");
        bonusArmor_ += armorTotalPct * armor_; armor_ *= 1.0 + armorTotalPct;
        bonusMr_ += mrTotalPct * mr_; mr_ *= 1.0 + mrTotalPct;
        // Below a Health share (Steadfaster Presence: 40%) the percent becomes low_resist_pct: damage taken there is
        // scaled by the ratio of what gets through with and without it (average enemy damage split).
        lowResistAt_ = FX("low_resist_threshold");
        lowResistMult_ = 1.0;
        if (lowResistAt_ > 0) {
            const double pct = FX("low_resist_pct"), ps = sc_.enemyPhysShare;
            const double a0 = ch_.armor + ch_.armorG * g, m0 = ch_.mr + ch_.mrG * g;
            const double aLow = (a0 + rawBonusArmor * (1.0 + FX("bonus_armor_pct") + pct)) * (1.0 + armorTotalPct);
            const double mLow = (m0 + rawBonusMr * (1.0 + FX("bonus_mr_pct") + pct)) * (1.0 + mrTotalPct);
            const double now = ps * 100.0 / (100.0 + armor_) + (1.0 - ps) * 100.0 / (100.0 + mr_);
            const double low = ps * 100.0 / (100.0 + aLow) + (1.0 - ps) * 100.0 / (100.0 + mLow);
            lowResistMult_ = now > 0 ? low / now : 1.0;
        }
        // Resists-to-AD passives (Rammus' Spiked Shell: 15% of total armor and magic resist).
        bonusAd_ += FX("ad_per_armor") * armor_ + FX("ad_per_mr") * mr_;
        ad_ = baseAd_ + bonusAd_;
        ah_ = get(stats, "ah") + ch_.mayhemAh + FX("ah_per_ap") * ap_ + FX("ah_per_crit") * crit_ + ahFromAs +
              FX("ah_per_bonus_ad") * bonusAd_;  // Endless Hunger's Famine
        lethality_ = get(stats, "lethality") + hpLethality;
        // A kit's own percent penetration (Nilah's Formless Blade, per crit) multiplies with items', as in League.
        armorPen_ = 1.0 - (1.0 - get(stats, "armor_pen")) * (1.0 - FX("armor_pen_per_crit") * crit_);
        magicPen_ = get(stats, "magic_pen");
        // A kit's own percent penetration (Annie R's passive) multiplies with items', as in League.
        magicPenPct_ = 1.0 - (1.0 - get(stats, "magic_pen_pct")) * (1.0 - FX("magic_pen_pct_kit"));
        // Nilah's Formless Blade: her attacks on champions heal for a share of crit chance.
        lifesteal_ = get(stats, "lifesteal") + sword * FX("sword_lifesteal") + FX("lifesteal_per_crit") * crit_;
        omnivamp_ = get(stats, "omnivamp") + FX("omnivamp_per_ap") * ap_ + FX("omnivamp_per_bonus_hp") * bonusHp_ -
                    (ranged_ ? FX("omnivamp_ranged_cut") : 0.0);  // Aatrox E passive: per bonus Health
        // Overflow: double mana costs for more effective damage, heals and shields (more with more mana).
        const double overflow = ch_.resource == 1 && FX("overflow_amp") > 0
                                    ? FX("overflow_amp") + FX("overflow_amp_per_mana") * maxMana_ : 0.0;
        damageAmp_ = (1.0 + FX("damage_amp")) * (1.0 + overflow) * ch_.damageDealt;
        abilityAmp_ = 1.0 + FX("ability_amp");
        myHp_ = maxHp_;
        msFlat_ = ch_.moveSpeed + FX("ms") + FX("ms_per_ah") * ah_;
        moveSpeed_ = msFlat_ * (sc_.onFire ? 1.0 + rules_.fireMs : 1.0);
        moveSpeed_ *= 1.0 + FX("ms_pct") + sword * FX("sword_ms");
        dashMs_ = FX("dash_ms") * moveSpeed_ / msFlat_;  // flat, so share bonuses multiply it too
        dashMsFor_ = FX("dash_ms_duration");
        dashMsUntil_ = -1;
        updateAs();
        execute_ = FX("execute");
        if (FX("exec_flat") > 0)  // Dropkick: a threshold that grows with bonus Health and base AD
            execute_ = std::max(execute_, FX("exec_flat") + FX("exec_bonus_hp") * bonusHp_ + FX("exec_base_ad") * baseAd_);
        itemAmp_ = 1.0 + FX("item_damage_amp");
        dynamicResists_ = FX("juxta_pen") > 0 || FX("vile_shred") > 0 || FX("energize_lethality") > 0;
        slowFlat_ = FX("slow_flat");
        itemCrit_ = FX("item_crit_damage");
        vulnCd_ = FX("item_crit_cd");
        trueExtra_ = ranged_ && FX("true_extra_ranged") > 0 ? FX("true_extra_ranged") : FX("true_extra");
        msDiffAmp_ = FX("ms_diff_amp");
        consonance_ = FX("consonance_heal_mana");
        consonanceRange_ = FXOR("consonance_range", 900);
        reave_ = FX("shield_reave");
        reaveWounds_ = FX("shield_wounds");
        reaveDuration_ = FX("shield_wounds_duration");
        // Heal and shield power (the stat: items, First-Aid Kit, Protein Shake, Diadem of Songs' Harmony) adds up; other
        // "increased healing and shielding" modifiers (Back To Basics, Bolstered, Critical Healing's crit, Overflow)
        // multiply on top of it, as the League wiki's Heal and shield power page says ("stacks additively with
        // itself, but multiplicatively with other heal modifiers"). hspStat_ is the stat alone, for what scales with it.
        hspStat_ = FX("heal_shield_power") + FX("hsp_per_resist") * (bonusArmor_ + bonusMr_) +
                   (ch_.resource == 1 ? FX("hsp_pct_per_bonus_mana") * 0.01 * bonusMana_ +
                                            FX("hsp_per_mana_regen") * get(stats, "mana_regen") : 0.0);  // Dawncore
        healAmp_ = (1.0 + FX("heal_shield_amp")) * (1.0 + FX("heal_shield_crit") * crit_) * (1.0 + overflow);
        hsp_ = (1.0 + hspStat_) * healAmp_;
        // Sword of Blossoming Dawn's Effervescence: bonus attack speed per heal and shield power (1.2% per 1%).
        if (FX("as_per_hsp") > 0) {
            bonusAs_ += FX("as_per_hsp") * hspStat_;
            updateAs();
        }
        cdr_ = FX("cdr");
        incomingMult_ = 1.0 - FX("crit_defend") * std::min(crit_, FXOR("crit_defend_cap", 1.0));
        if (sc_.onFire) incomingMult_ *= ranged_ ? rules_.fireTakenRanged : rules_.fireTakenMelee;
        // Yuumi rides an ally: no attacks of her own. She is untargetable while attached, but the fight
        // still lasts as long as her ally's (she is knocked off when it dies), so her damage taken stays.
        attached_ = get(ch_.kitEffects, "attached") > 0;
        grit_.clear();
        daggers_.clear();
        casterKit_ = ch_.ranged && std::none_of(ch_.abilities.begin(), ch_.abilities.end(), [](const Ability& ab) {
            return std::any_of(ab.hits.begin(), ab.hits.end(), [](const Hit& h) { return h.type == DamageType::Physical; });
        });
        // A kit's own attack rate, measured from its real games, wins over the caster and ranged rates.
        attackRate_ = rules_.realistic < 0.5                 ? 1.0
                    : get(ch_.kitEffects, "attack_rate") > 0 ? std::clamp(get(ch_.kitEffects, "attack_rate"), 0.05, 1.0)
                    : casterKit_ ? rules_.casterAttackRate : ch_.ranged ? rules_.rangedAttackRate : 1.0;
        // Not on the training dummy: it stands still, so there is nothing to kite (the practice-dummy DPS stays as it was).
        rangedGap_ = rules_.realistic >= 0.5 && ch_.ranged && !casterKit_ && !sc_.fixedTarget ? rules_.rangedAttackGap : 0.0;
        hasGrit_ = std::any_of(ch_.abilities.begin(), ch_.abilities.end(), [](const Ability& ab) { return ab.gritCap > 0; });
        shrink_ = FX("shrink");
        rWindowAmp_ = FX("r_window_amp");
        rWindowTrue_ = FX("r_window_true") > 0;
        openAmp_ = FX("open_amp");
        openFor_ = FX("open_duration");
        zoneAmp_ = FX("zone_amp");
        zoneFor_ = FX("zone_duration");
        noUlt_ = FX("no_ult") > 0;
        ultOnlyHaste_ = FX("ult_only_haste") > 0;
        if (FX("invuln_every") > 0) nextInvuln_ = FX("invuln_first");

        // Ability order: the champion's recommended combo when it has one (and the
        // combo_order setting is on), otherwise R when it's up, then the rest by damage per cast.
        readyAt_.assign(ch_.abilities.size(), 0.0);
        chainCast_.assign(ch_.abilities.size(), 0);
        charges_.resize(ch_.abilities.size());
        for (size_t i = 0; i < ch_.abilities.size(); ++i) charges_[i] = ch_.abilities[i].ammo;
        rechargeAt_.assign(ch_.abilities.size(), 1e18);
        chainUntil_.assign(ch_.abilities.size(), 0.0);
        castStack_.assign(ch_.abilities.size(), {-1, 0});
        selfN_.assign(ch_.abilities.size(), 0);
        selfUntil_.assign(ch_.abilities.size(), -1.0);
        preStacks_.assign(ch_.abilities.size(), 0);
        // Stacks built on minions before the trade (model key prefight_stacks): self stacks (Hecarim's Rampage) start
        // that share full, lasting their usual time; attack-count stacks (Gwen's Snippy) count toward the first cast.
        if (rules_.prefightStacks > 0)
            for (size_t i = 0; i < ch_.abilities.size(); ++i) {
                const Ability& ab = ch_.abilities[i];
                if (!ab.minionStacks) continue;
                if (ab.selfStackMax > 0) {
                    selfN_[i] = static_cast<int>(std::lround(rules_.prefightStacks * ab.selfStackMax));
                    selfUntil_[i] = ab.selfStackDuration;
                } else if (!ab.perStackCalc.empty() && ab.perStackMax > 0) {
                    preStacks_[i] = static_cast<int>(std::lround(rules_.prefightStacks * (ab.perStackMax - std::max(0, ab.perStackOffset))));
                }
            }
        hitStackUid_ = -1, hitStackN_ = 0, hitStackUntil_ = -1, hitStackFor_ = 0;
        for (const auto& ab : ch_.abilities) hitStackFor_ = std::max(hitStackFor_, ab.perStackFromHits);
        passiveState_.assign(ch_.passives.size(), PassiveState{});
        std::vector<std::pair<double, size_t>> byDamage;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const Ability& a = ch_.abilities[i];
            if (a.aura) {
                for (const auto& h : a.hits) auraHits_.push_back({&a, &h});
                continue;
            }
            if (a.onhitEvery > 0) {
                onhitAbilities_.push_back(&a);
                continue;
            }
            double raw = 0;
            for (const auto& h : a.hits) raw += h.weight * scaled(h.scaling) * (h.target == HitTarget::Flat ? 1 : 3000);
            byDamage.push_back({(a.slot == 'R' ? 1e12 : 0) + raw, i});
            if (a.placeholder) readyAt_[i] = 1e18;
            if (a.refundOnly && FX("archmage") <= 0) readyAt_[i] = 1e18;
            if (a.nailOnly && static_cast<int>(i) != nailSlot_) readyAt_[i] = 1e18;
            if (a.terrainOnly) readyAt_[i] = 1e18;  // opened below when Terrain'd binds it
            if (a.slot == 'R' && (!rUp_ || noUlt_)) readyAt_[i] = 1e18;
        }
        for (auto& bd : bound_) {
            bd.idx = rules_.cardSlots > 0 && bd.cardSlot ? cardAbility(bd.cardSlot) : static_cast<size_t>(-1);
            if (bd.idx == static_cast<size_t>(-1)) bd.idx = bindAbility(bd.kind);
            if (bd.kind == "terrain" && bd.idx < ch_.abilities.size() && ch_.abilities[bd.idx].terrainOnly) readyAt_[bd.idx] = 0;
        }
        if (rules_.comboOrder > 0.5 && !ch_.combo.empty())
            for (auto& [d, i] : byDamage) {
                const auto pos = ch_.combo.find(ch_.abilities[i].slot);
                d = (pos == std::string::npos ? 0 : 1e15 * static_cast<double>(4 - pos)) + d * 1e-15;
            }
        std::sort(byDamage.rbegin(), byDamage.rend());
        for (const auto& [d, i] : byDamage) order_.push_back(i);
        setupKitSwaps();
    }

    // The ability in the slot an augment's offer card names (model key card_slots): the strongest damaging one there
    // (a slot can hold forms or recasts), else any usable one. None: fall back to bindAbility.
    size_t cardAbility(char slot) const {
        size_t best = static_cast<size_t>(-1);
        double bestV = -1;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const Ability& a = ch_.abilities[i];
            if (a.slot != slot || a.aura || a.onhitEvery > 0 || a.placeholder || a.nailOnly) continue;
            double raw = 0;
            for (const auto& h : a.hits) raw += h.weight * scaled(h.scaling) * (h.target == HitTarget::Flat ? 1 : 3000);
            const double v = 1.0 + raw / std::max(1.0, a.cooldown);
            if (v > bestV) { bestV = v; best = i; }
        }
        return best;
    }

    // The ability an augment on "one of your abilities" goes on: the strongest basic ability of the
    // kind it needs (any damaging one, an area, a missile, crowd control, a self-buff). None: no effect.
    size_t bindAbility(const std::string& kind) const {
        size_t best = static_cast<size_t>(-1);
        double bestV = -1;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const Ability& a = ch_.abilities[i];
            // Terrain'd: the ability that raises terrain, ultimate or not (the game's Trait_CreateTerrain).
            if (kind == "terrain") {
                if (!a.createsTerrain || a.placeholder) continue;
                return i;
            }
            if ((a.slot == 'R') != (kind == "ult") || a.aura || a.onhitEvery > 0 || a.placeholder || a.nailOnly || a.terrainOnly) continue;
            const Geometry& g = a.geo;
            const bool ok = kind == "any" || kind == "ult" ? !a.hits.empty()
                            : kind == "aoe"     ? !a.hits.empty() && (g.shape == Shape::Circle || g.shape == Shape::Cone)
                            : kind == "missile" ? !a.hits.empty() && !g.selfBuff && (g.shape == Shape::Line || g.speed > 0)
                            : kind == "cc"      ? immobilizes(a)
                            // Heals or shields an ally (Mercy's Strike: "After healing or shielding your ally with").
                            : kind == "ally"    ? (a.ally && (!a.heal.empty() || !a.shield.empty())) || !a.allyHeal.empty() || !a.allyShield.empty()
                            : kind == "buff"    ? g.selfBuff || a.attackReset  // an empowered next attack counts
                            : kind == "shield"  ? !a.shield.empty() || !a.allyShield.empty()  // Bolstered
                            : kind == "dash"    ? g.move != Move::None
                                                : false;
            if (!ok) continue;
            double raw = 0;
            for (const auto& h : a.hits) raw += h.weight * scaled(h.scaling) * (h.target == HitTarget::Flat ? 1 : 3000);
            const double v = 1.0 + raw / std::max(1.0, a.cooldown);
            if (v > bestV) { bestV = v; best = i; }
        }
        // An area pick is a preference, not the game's rule (Echo Cast works on any of the champion's abilities,
        // wiki): with no area basic ability, the strongest damaging one.
        if (best == static_cast<size_t>(-1) && kind == "aoe") return bindAbility("any");
        if (best == static_cast<size_t>(-1) && kind == "ally") return bindAbility("any");
        return best;
    }

    // Is a lane wall within the knockback's reach behind e? Pushed straight away from where the cast started, or
    // (wallFree) toward whichever wall is nearest. The lane runs along x between walls at y = +-laneHalfWidth.
    bool wallBehind(const Enemy& e, const Ability& a) const {
        const double half = rules_.laneHalfWidth;
        if (a.wallFree) return half - std::abs(e.pos.y) <= a.wallReach;
        const double dx = e.pos.x - castFrom_.x, dy = e.pos.y - castFrom_.y;
        const double len = detmath::sqrt_(dx * dx + dy * dy);
        if (len < 1.0) return false;
        const double uy = dy / len;
        if (std::abs(uy) < 1e-6) return false;
        const double toWall = uy > 0 ? (half - e.pos.y) / uy : (half + e.pos.y) / -uy;
        return toWall <= a.wallReach;
    }
    // What a heal-only cast restores beyond its missing-Health share: its flat heal and its heal over time.
    double healOf(const Ability& a) const { return (scaled(a.heal) + scaled(a.healOver)) * hsp_; }
    // One scaling stat's current value (0 for a key the Simulator doesn't know).
    double statOf(const std::string& k) const {
        if (k == "ap") return ap_;
        if (k == "bonus_ad") return bonusAd_;
        if (k == "bonus_hp") return bonusHp_;
        if (k == "max_hp") return maxHp_;
        if (k == "bonus_armor") return bonusArmor_;
        if (k == "bonus_mr") return bonusMr_;
        if (k == "bonus_mana") return bonusMana_;
        if (k == "as") return bonusAs_;
        if (k == "crit") return crit_;
        if (k == "lethality") return lethality_;
        return 0;
    }
    double scaled(const Bag& s) const {
        double v = 0;
        for (const auto& [k, c] : s) {
            if (k == "const") { v += c; continue; }
            // A ratio that grows with a second stat, "<a>_x_<b>": c x a x b (Katarina R's bonus AD per bonus attack
            // speed, Twisted Fate W's crit scaling, Tahm Kench's AP per bonus health).
            const auto x = k.find("_x_");
            if (x != std::string::npos) v += c * statOf(k.substr(0, x)) * statOf(k.substr(x + 3));
            else v += c * statOf(k);
        }
        return v;
    }

    // How likely an enemy is to be the one you fight: how often it's played, times how much your class leans toward
    // its class (Rules::targetPref; 1 when either is unknown).
    double drawWeight(const EnemyProfile& p) const {
        const auto row = rules_.targetPref.find(ch_.role);
        if (row == rules_.targetPref.end()) return p.weight;
        const auto it = row->second.find(p.role);
        return it == row->second.end() ? p.weight : p.weight * it->second;
    }
    void drawTeam() {
        const auto& pool = sc_.enemies;
        const size_t size = static_cast<size_t>(std::max(1, sc_.teamSize));
        const bool distinct = pool.size() >= size;
        std::vector<bool> taken(pool.size(), false);
        double remaining = 0;
        for (const auto& p : pool) remaining += drawWeight(p);
        for (size_t k = 0; k < size; ++k) {
            double r = rng_.uniform() * remaining;
            size_t pick = pool.size();
            for (size_t i = 0; i < pool.size(); ++i) {
                if (taken[i]) continue;
                if (r < drawWeight(pool[i])) { pick = i; break; }
                r -= drawWeight(pool[i]);
            }
            if (pick == pool.size())
                for (size_t i = pool.size(); i-- > 0;)
                    if (!taken[i]) { pick = i; break; }
            team_.push_back(&pool[pick]);
            if (distinct) { taken[pick] = true; remaining -= drawWeight(pool[pick]); }
        }
    }

    // Draws everything about the fight that doesn't depend on the build.
    void setupScenario() {
        tickHz_ = sc_.tickHz > 0 ? sc_.tickHz : 0;
        step_ = tickHz_ > 0 ? 1.0 / tickHz_ : kStep;
        duration_ = sc_.untilDeath ? sc_.fightCap
                                   : std::clamp(rng_.normal(sc_.fightMean, sc_.fightSd), sc_.fightMin, sc_.fightMax);
        for (const auto& e : sc_.enemies) totalWeight_ += e.weight;
        if (!sc_.fixedTarget) drawTeam();
        double ccRate = rng_.uniform(sc_.ccRateMin, sc_.ccRateMax);
        if (sc_.ccRatePerPoint > 0 && !team_.empty()) {
            double points = 0;
            for (const auto* e : team_) points += e->cc;
            ccRate = sc_.ccRatePerPoint * points;
        }
        ccRate_ = ccRate;
        if (ccRate > 0)
            for (double t = rng_.exponential(ccRate); t < duration_; t += rng_.exponential(ccRate))
                cc_.push_back({t, t + rng_.uniform(sc_.ccMin, sc_.ccMax)});
        rRoll_ = rng_.uniform();  // the same draw r_ready_chance always took
        // With ready_from_cooldown the ultimate's cooldown decides, once the fight starts (startCooldowns).
        rUp_ = (sc_.rReadyFromCooldown > 0 && sc_.rReadyChance < 1) || rRoll_ < sc_.rReadyChance;
        engageAt_ = rng_.uniform(sc_.engageMin, sc_.engageMax);
        incomingRoll_ = std::max(0.0, rng_.normal(sc_.enemyDpsMean, sc_.enemyDpsSd));
        targetSeed_ = rng_.next();
    }
    double incomingRoll_ = 0;
    uint64_t targetSeed_ = 0;
    double teamShare_ = 0, mitigation_ = 0;  // the starting team's damage shares and resists, for later arrivals
    double kitCcChance_ = -1;                // the chance each enemy ability's crowd control lands (-1: as cast)
    Rng respawnRng_{1, 4};
    Rng pokeRng_{1, 7};
    Rng lullRng_{1, 10};  // lulls between fights (Rules::lifeLull), apart from the other draws
    double lullFightEnd_ = 0;  // the current fight may end (with a lull) on a kill from this time on
    mutable double pokeUntil_ = -1;  // outside the 5v5: the poke phase with the enemy in front lasts until then (-1: none)
    bool soloPokeOn() const { return !tf_ && rules_.soloPokeMean > 0 && rules_.realistic >= 0.5 && !sc_.fixedTarget; }
    void startPoke(double now) {
        double u = pokeRng_.uniform();
        while (u <= 1e-12) u = pokeRng_.uniform();
        pokeUntil_ = now - rules_.soloPokeMean * detmath::log(u);
    }
    // Still poking at time now (outside the 5v5): before pokeUntil_, while you and every enemy standing are above
    // team5PokeHp of Health; once it ends it stays over until the next enemy steps in alone.
    bool pokingAt(double now) const {
        if (pokeUntil_ < 0) return false;
        if (now >= pokeUntil_ || (maxHp_ > 0 && myHp_ < rules_.team5PokeHp * maxHp_)) { pokeUntil_ = -1; return false; }
        for (const auto& e : enemies_)
            if (e.alive && e.maxHp > 0 && e.hp < rules_.team5PokeHp * e.maxHp) { pokeUntil_ = -1; return false; }
        return true;
    }

    // An enemy's damage after your Armor and MR (less its penetration), scaled by how hard its build hits.
    double throughOf(const EnemyProfile* p) const {
        if (!p) {
            const double ps = sc_.enemyPhysShare;
            return ps * 100.0 / (100.0 + armor_) + (1.0 - ps) * 100.0 / (100.0 + mr_);
        }
        const double armor = std::max(0.0, armor_ * (1.0 - p->armorPen) - p->lethality);
        const double mr = std::max(0.0, mr_ * (1.0 - p->magicPenPct) - p->magicPen);
        // Randuin's Omen's Resilience: critical strikes on you deal less (crit_taken_cut of each crit).
        const double phys = std::max(0.0, p->physShare - FX("crit_taken_cut") * p->critShare);
        return (phys * 100.0 / (100.0 + armor) + (1.0 - p->physShare) * 100.0 / (100.0 + mr)) * p->power;
    }
    // Armor or MR changed mid-fight (Adamant's stacks): incoming damage follows.
    void refreshMitigation() {
        const double m = teamMitigation();
        if (mitigation_ > 0 && m > 0) {
            incomingDps_ *= m / mitigation_;
            throughResists_ = std::clamp(throughResists_ * m / mitigation_, 1e-6, 1.0);
        }
        mitigation_ = m;
    }
    // Its share of the enemies' damage on you.
    double damageWeightOf(const EnemyProfile* p, size_t n) const {
        const double w = p && teamShare_ > 0 ? p->damageShare / teamShare_ : 1.0 / static_cast<double>(n);
        return p && mitigation_ > 0 ? w * throughOf(p) / mitigation_ : w;
    }

    // Tenacity from items (Mercury's Treads) and the champion's Mayhem balance stacks multiplicatively.
    double tenacity() const {
        return 1.0 - (1.0 - std::clamp(FX("tenacity"), 0.0, 1.0)) * (1.0 - ch_.mayhemTenacity) *
                         (1.0 - std::clamp(buffTenacity_, 0.0, 1.0));
    }
    void setupDefences() {
        // Tenacity shortens the crowd control drawn for the fight.
        if (const double ten = tenacity(); ten > 0)
            for (auto& [a, b] : cc_) b = a + (b - a) * (1.0 - ten);
        // Combo Breaker on you: each separate stun after the first in a few seconds is shorter.
        std::sort(cc_.begin(), cc_.end());
        double chainEnd = -1, comboUntil = -1;
        int stacks = 0;
        for (auto& [a, b] : cc_) {
            if (a >= comboUntil) stacks = 0;
            b = a + (b - a) * detmath::powi(1.0 - rules_.comboTenacity, stacks);
            if (a >= chainEnd) { ++stacks; comboUntil = a + rules_.comboDuration; }
            chainEnd = std::max(chainEnd, b);
        }
        myCombo_ = stacks; myComboUntil_ = comboUntil;
        // Combo Breaker's break-free: held 5 of the last 7 s ends it all, then 3 s immune (Rules::comboCleanseHeld).
        myHeld_.clear();
        myCcImmuneUntil_ = -1;
        for (auto& [a, b] : cc_) {
            if (a < myCcImmuneUntil_) { b = a; continue; }
            const double at = rules_.comboCleanseAt(myHeld_, a, b);
            if (at < b) {
                for (auto& [a2, b2] : cc_) if (a2 < at && b2 > at) b2 = at;
                myCcImmuneUntil_ = at + rules_.comboCleanseImmune;
            }
        }
        // Quicksilver on the fight's drawn crowd control: the first one that holds you past a reaction ends then.
        qssReadyAt_ = 0;
        if (FX("qss_cd") > 0)
            for (auto& [a, b] : cc_)
                if (a >= qssReadyAt_ && b - a > rules_.reactionTime) {
                    b = a + rules_.reactionTime;
                    qssReadyAt_ = a + FX("qss_cd");
                }
        // Enemy spawns and movement use their own streams so builds that kill faster
        // don't shift the rest of the fight's random draws.
        ccLeft_ = std::clamp(1.0 - std::max<size_t>(1, team_.size()) / 5.0, 0.0, 1.0);
        targetRng_ = Rng(targetSeed_, 1);
        moveRng_ = Rng(targetSeed_, 2);
        abilityRng_ = Rng(targetSeed_, 3);
        respawnRng_ = Rng(targetSeed_, 4);
        pokeRng_ = Rng(targetSeed_, 7);
        lullRng_ = Rng(targetSeed_, 10);
        if (!tf_ && rules_.lifeLull > 0) {
            double u = lullRng_.uniform();
            while (u <= 1e-12) u = lullRng_.uniform();
            lullFightEnd_ = engageAt_ - sc_.fightMean * detmath::log(u);
        }
        pokeUntil_ = -1;
        if (soloPokeOn()) startPoke(engageAt_);  // the first enemy: the fight opens with pokes
        surgeRng_ = Rng(targetSeed_, 5);
        playerRng_ = Rng(targetSeed_, 6);
        readyRng_ = Rng(targetSeed_, 9);
        // Enchanting Butterflies are kept from one fight to the next until 7 have gathered and fire (client text: "After
        // collecting 7 Butterflies, damaging an enemy champion fires all of them"), so a fight starts with what was
        // left over: ASSUMPTION, 0 to 6 with even odds (the remainder of a game's gathers), which makes a fight's
        // volleys its ally heals and shields / 7 on average. Before, every fight started at 0 and an enchanter rarely
        // gathered 7 in one fight (the augment was worth about 0 in the 5v5 on 9 of 10 enchanters; real +2 to +7).
        if (FX("butterfly_max") > 0) {
            const int most = static_cast<int>(FX("butterfly_max"));
            butterflies_ = rules_.realistic >= 0.5 ? std::min(most - 1, static_cast<int>(Rng(targetSeed_, 12).uniform() * most)) : 0;
        }
        // Mark: taken by its share of the champion's players (scenario mark scales it); off for fight dummies and in
        // the Simple mode.
        // A Snowball augment (Snowday, Pinball, Biggest Snowball Ever) means the champion has Mark: the first two
        // are only offered with it, and Biggest Snowball Ever gives one.
        hasMark_ = sc_.mark > 0 && rules_.mark.cd > 0 && !sc_.fixedTarget && rules_.realistic >= 0.5 &&
                   (FX("mark_given") > 0 || Rng(targetSeed_, 10).uniform() < sc_.mark * ch_.markShare);
        markReady_ = 0;
        // The enemies this fight leaves out of a team of five: does any of them carry Grievous Wounds?
        teamAntiHeal_ = false;
        if (rules_.teamAntiHeal > 0 && sc_.antiHealShare > 0 && !sc_.fixedTarget) {
            Rng r(targetSeed_, 6);
            for (size_t k = team_.size(); k < 5; ++k) teamAntiHeal_ = r.chance(sc_.antiHealShare * rules_.antiHealFinished) || teamAntiHeal_;
        }
        double teamDamage = 1.0, share = 0;
        if (sc_.teamDrivenDamage && !team_.empty()) {
            for (const auto* e : team_) share += e->damageShare;
            teamDamage = share / (0.2 * static_cast<double>(team_.size()));
        }
        // Each enemy's damage after your Armor and MR (less its penetration), scaled by how hard
        // its build hits at this level.
        teamShare_ = share;
        const double mitigation = teamMitigation();
        mitigation_ = mitigation;
        incomingDps_ = incomingRoll_ * sc_.damageTakenFactor * teamDamage * mitigation * rules_.inRangeBoost * incomingMult_;
        // The share of enemy damage your Armor and Magic Resist let through, for damage mitigated.
        double unresisted = 0;
        auto power = [](const EnemyProfile* p) { return p ? p->power : 1.0; };
        if (sc_.teamDrivenDamage && !team_.empty() && share > 0)
            for (const auto* e : team_) unresisted += e->damageShare / share * power(e);
        else if (!team_.empty())
            for (const auto* e : team_) unresisted += power(e) / static_cast<double>(team_.size());
        else
            unresisted = 1.0;
        throughResists_ = unresisted > 0 ? std::clamp(mitigation / unresisted, 1e-6, 1.0) : 1.0;
        setupEnemyKits();
        magicShare_ = 1.0 - sc_.enemyPhysShare;
        if (!team_.empty()) {
            double phys = 0, w = 0;
            for (const auto* e : team_) { phys += e->damageShare * e->physShare; w += e->damageShare; }
            if (w > 0) magicShare_ = 1.0 - phys / w;
        }
        // Always-on damage (Sunfire-style auras and damage toggles).
        auraDps_ = FX("aura_flat") + FX("aura_bonus_hp") * bonusHp_;
        thorns_ = FX("thorns_flat") + FX("thorns_bonus_armor") * bonusArmor_;

        // The field: you at the origin, the enemy team further up the lane, its
        // short-range champions in front.
        me_ = {0, 0};
        const size_t n = static_cast<size_t>(std::max(1, sc_.teamSize));
        enemies_.resize(n);
        for (size_t i = 0; i < n; ++i) {
            const EnemyProfile* p = sc_.fixedTarget || team_.empty() ? nullptr : team_[i % team_.size()];
            Enemy& e = enemies_[i];
            e = spawnEnemy(p);
            const double reach = p ? p->reach : 550.0;
            e.home = {sc_.startDistance + 0.5 * (std::min(reach, 650.0) - 400.0) + moveRng_.normal(0, 0.6 * sc_.enemySpread),
                      std::clamp(moveRng_.normal(0, sc_.enemySpread), -rules_.laneHalfWidth, rules_.laneHalfWidth)};
            e.pos = e.home;
            e.damageWeight = damageWeightOf(p, n);
        }
        primary_ = nearestAlive(me_);
    }
    Rng targetRng_{1, 1};

    // Each enemy's abilities as it uses them on you: which hard crowd control, how far they reach,
    // how often they land and come back, and how much of its damage each hit carries.
    void setupEnemyKits() {
        if (rules_.enemyAbilities <= 0) return;
        double kitCcRate = 0;
        for (const auto* p : team_) kitCcRate += addEnemyKit(p);
        // Crowd control keeps real games' rate: each of their own lands with the chance that keeps it,
        // and teammates' (the random crowd control drawn for the fight) fill whatever is left.
        if (kitCcRate > 0 && ccRate_ > 0) {
            kitCcChance_ = std::min(1.0, ccRate_ / kitCcRate);
            for (auto& [p, kit] : enemyKits_)
                for (auto& c : kit.casts) c.ccChance = c.cc.empty() ? 0.0 : kitCcChance_ / c.ccEvery;
            const double keep = std::max(0.0, 1.0 - kitCcRate / ccRate_);
            cc_.erase(std::remove_if(cc_.begin(), cc_.end(), [&](const auto&) { return !abilityRng_.chance(keep); }),
                      cc_.end());
        }
    }
    // One enemy's kit (once per champion); returns how often its hard crowd control lands.
    double addEnemyKit(const EnemyProfile* p) {
        double kitCcRate = 0;
        {
            const ChampionKit* k = lib_.find(p->id);
            if (!k || enemyKits_.count(p)) return 0;
            EnemyKit kit;
            kit.abilityShare = k->role == "marksman" ? rules_.enemyAbilityShareMarksman : rules_.enemyAbilityShare;
            const double haste = k->mayhemAh + rules_.enemyAbilityHaste;
            double weights = 0;
            for (const auto& a : k->abilities) {
                const bool hard = !a.cc.empty() && a.cc != "slow" && a.cc != "silence" && a.cc != "root";
                // Its own untargetability or stealth, used on its cast as you would (not the held or conditional ones).
                const bool selfVeil = a.veil.on() && !a.veil.onHit && a.veil.use == Veil::Use::Cast && !a.veil.during && !a.veil.zone;
                if (a.hits.empty() && !hard && !selfVeil) continue;
                // A once-a-fight opener (Quinn's Behind Enemy Lines, ability `once`) isn't part of its rotation: the
                // enemy's ability share is spread over what it casts on cooldown.
                if (a.once) continue;
                EnemyCast c;
                c.slot = a.slot;
                c.cooldown = std::max(rules_.minCooldown, a.cooldown * 100.0 / (100.0 + haste));
                c.range = a.geo.onSelf ? std::max(a.geo.radius, k->attackRange)
                                       : std::max({a.geo.range, a.geo.radius, k->attackRange});
                c.land = a.geo.onSelf || a.geo.shape == Shape::Single ? 1.0 : rules_.enemyHitChance;
                c.targeted = !a.geo.onSelf && a.geo.shape == Shape::Single;
                c.aroundSelf = a.geo.onSelf;
                c.area = std::max(a.geo.radius, 0.5 * a.geo.width);
                c.speed = a.geo.speed;
                c.castTime = a.castTime;
                if (selfVeil) c.veil = &a.veil;
                if (hard) { c.cc = a.cc; c.ccDuration = a.ccDuration; c.ccEvery = a.ccEvery; kitCcRate += c.land / (c.cooldown * a.ccEvery); }
                if (!a.hits.empty()) {
                    c.burst = a.slot == 'R' ? 2.5 : 1.0;  // a weight for now: how big a hit it is
                    weights += c.burst / c.cooldown;
                }
                kit.casts.push_back(c);
            }
            // Each hit's size follows its weight; together, cast on cooldown and landing as often as
            // they should, they deliver the abilities' share of the enemy's damage on average.
            for (auto& c : kit.casts)
                if (c.burst > 0) c.burst = kit.abilityShare * c.burst / weights / c.land;
            if (weights <= 0) kit.abilityShare = 0;
            // An enemy arriving mid-fight lands its crowd control as often as the starting team's.
            if (kitCcChance_ >= 0)
                for (auto& c : kit.casts) c.ccChance = c.cc.empty() ? 0.0 : kitCcChance_ / c.ccEvery;
            enemyKits_[p] = std::move(kit);
        }
        return kitCcRate;
    }

    // How much of the enemies' attention is on you: in a team fight their first spells and attacks
    // are split with your teammates, so their damage on you builds up over focus_ramp seconds.
    // With focus_from_contact the ramp starts when an enemy first has you in its reach (a champion
    // walking in from the start line isn't focused before it gets there).
    double exposedAt_ = -1;
    double focus(double now) {
        if (rules_.focusFromContact && exposedAt_ < 0) exposedAt_ = now;
        const double from = rules_.focusFromContact ? exposedAt_ : engageAt_;
        return rules_.focusRamp > 0 ? std::min(1.0, std::max(0.0, now - from) / rules_.focusRamp) : 1.0;
    }

    // Focus fire: how hard the enemies are on you right now, against their average (see Rules::surgeShare).
    // Surges and the gaps between them are drawn from their own random stream as the fight goes.
    Rng surgeRng_{1, 5};
    bool teamAntiHeal_ = false;
    double surgeFrom_ = -1, surgeUntil_ = -1, surgeSize_ = 1;
    void nextSurge(double after) {
        surgeFrom_ = after + surgeRng_.exponential(1.0 / rules_.surgeGap);
        surgeUntil_ = surgeFrom_ + rules_.surgeLength;
        surgeSize_ = (1.0 - rules_.surgeSpread) + rules_.surgeSpread * surgeRng_.exponential(1.0);
    }
    double surge(double now) {
        if (rules_.surgeShare <= 0 || sc_.fixedTarget) return 1.0;
        const double w = rules_.surgeLength, g = rules_.surgeGap;
        if (surgeFrom_ < 0) nextSurge(engageAt_);
        while (now >= surgeUntil_) nextSurge(surgeUntil_);
        if (now < surgeFrom_) return (1.0 - rules_.surgeShare) * (w + g) / g;
        return rules_.surgeShare * (w + g) / w * surgeSize_;
    }

    // For the replay: a state on you (uid -1) or an enemy from `from` to `until` ("veil"), or one ended early ("unveil").
    void traceVeil(int uid, VeilKind k, double from, double until) {
        if (!trace_) return;
        TraceEvent ev;
        ev.t = from; ev.kind = "veil"; ev.target = uid; ev.amount = until;
        ev.text = k == VeilKind::Untargetable ? "untargetable" : k == VeilKind::Stasis ? "stasis" : k == VeilKind::Invulnerable ? "invulnerable"
                : k == VeilKind::Invisible    ? "invisible"    : "camouflage";
        record(ev);
    }
    void traceUnveil(int uid, double at) {
        if (!trace_) return;
        TraceEvent ev;
        ev.t = at; ev.kind = "unveil"; ev.target = uid;
        record(ev);
    }
    static size_t slotIndex(char s) { return s == 'Q' ? 0 : s == 'W' ? 1 : s == 'E' ? 2 : 3; }

    // A state of yours from `from` (Ability::veil): who can target or hit you until it ends.
    void veilMe(const Veil& v, double from) {
        const double until = from + v.duration;
        if (v.untargetable()) {
            if (!meUntargetable(from)) untargetFrom_ = from;
            untargetUntil_ = std::max(untargetUntil_, until);
            untargetKeeps_ = v.keepsMissiles;
            untargetInside_ = v.inside;
        }
        if (v.kind == VeilKind::Stasis) stasisUntil_ = std::max(stasisUntil_, until);
        if (v.invulnerable()) invulnUntil_ = std::max(invulnUntil_, until);
        if (v.stealth()) {
            stealthFrom_ = from;
            stealthUntil_ = until;
            camo_ = v.kind == VeilKind::Camouflage ? v.detect : 0.0;
            stealthVeil_ = v;
            regainAt_ = -1;
            regainUntil_ = v.regain > 0 ? from + (v.window > 0 ? v.window : v.duration) : -1;
            zoneOn_ = v.zone;
            if (v.zone) { zoneA_ = castFrom_; zoneB_ = castAim_; zoneHalf_ = 0; }
        }
        if (!v.acts) veilLockUntil_ = std::max(veilLockUntil_, until);
        traceVeil(-1, v.kind, from, until);
    }
    // The state an ability puts on you when cast: from the start of its cast time or its end, after any delay
    // (applied when that time comes); a stealth that needs another slot's window only inside it (Vayne).
    void veilFromCast(size_t i, double castStart, double now) {
        const Ability& a = ch_.abilities[i];
        const Veil& v = a.veil;
        if (!v.on() || v.onHit) return;
        if (v.during && now - castAt_[slotIndex(v.during)] > v.window) return;
        const double from = (v.castStart ? castStart : now) + v.delay;
        if (from > now + 1e-9) laterVeils_.push_back({from, v});
        else veilMe(v, from);
        if (v.zone) zoneHalf_ = 0.5 * a.geo.width;
    }
    // Attacking or casting ends your stealth (unless the ability keeps it for that slot); one that comes back
    // (Viego's Mist) returns after a quiet spell.
    void breakStealth(double now, char castSlot = 0) {
        if (!stealthVeil_) return;
        if (castSlot && stealthVeil_->keep.find(castSlot) != std::string::npos) return;
        if (now >= stealthFrom_ && now < stealthUntil_) {
            stealthUntil_ = now;
            traceUnveil(-1, now);
        }
        if (now < regainUntil_) regainAt_ = now + stealthVeil_->regain;
    }
    // The low-Health press (realistic Zhonya's, Rules::stasisHp): what it can use now. -2: Zhonya's; else the index of a
    // ready ability held for it (Kayle R, Taric R) or self-castable for it (Lissandra R); -1: nothing.
    int pressable(double now) const {
        if (FX("stasis_duration") > 0 && !stasisUsed_ && now >= stasisReadyAt_) return -2;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const Ability& a = ch_.abilities[i];
            if (a.veil.on() && a.veil.use != Veil::Use::Cast && readyAt_[i] <= now && affordable(a, now)) return static_cast<int>(i);
        }
        return -1;
    }
    // Pressed for low Health: its state now (or after its delay), its cooldown and cost spent; a held ability's
    // hit (Kayle R's swords) lands when you can next act.
    void pressAbility(size_t i, double now) {
        const Ability& a = ch_.abilities[i];
        readyAt_[i] = now + cooldownOf(a);
        spend(costOf(a), now);
        castAt_[slotIndex(a.slot)] = now;
        const double from = now + a.veil.delay;
        if (from > now + 1e-9) laterVeils_.push_back({from, a.veil});
        else veilMe(a.veil, from);
        if (!a.veil.acts) cc_.push_back({now, from + a.veil.duration});  // in stasis you can't act
        if (a.veil.use == Veil::Use::Low && !a.hits.empty()) pressCast_ = i;
        else if (a.slot == 'R') ultEvent(now);
        if (trace_) {
            TraceEvent ev;
            ev.t = now; ev.kind = "cast"; ev.slot = a.slot; ev.text = "self"; ev.x = me_.x; ev.y = me_.y;
            record(ev);
        }
    }

    // An enemy's own untargetability or stealth (its Fizz E, Vladimir W...), from its cast at `now`.
    void veilEnemy(Enemy& e, const Veil& v, double now) {
        const double from = now + v.delay, until = from + v.duration;
        if (v.untargetable()) { e.untargetFrom = now < e.untargetUntil ? e.untargetFrom : from; e.untargetUntil = std::max(e.untargetUntil, until); }
        if (v.invulnerable()) e.invulnUntil = std::max(e.invulnUntil, until);
        if (v.stealth()) { e.stealthFrom = from; e.stealthUntil = until; e.camo = v.kind == VeilKind::Camouflage ? v.detect : 0.0; }
        if (!v.acts) e.idleUntil = std::max(e.idleUntil, until);
        traceVeil(e.uid, v.kind, from, until);
    }
    // Its stealth ends when it attacks or casts (the attacks of an enemy in reach of you are its damage stream).
    static void enemyBreaksStealth(Enemy& e, double now) {
        if (now >= e.stealthFrom && now < e.stealthUntil) e.stealthUntil = now;
    }

    // Enemies cast whatever is up and in range; returns the damage their hits deal you this step.
    // While you're untargetable (stasis too) nothing of theirs can find you: each holds its abilities until you're
    // back, except within reaction_time of you going, before it could see it: that cast is spent and misses (a
    // targeted missile already flying at you is destroyed; League wiki, Untargetability), unless the state keeps
    // missiles, when a targeted one still lands. While you're unseen (stealth) they can't start a targeted spell on
    // you (one started before still lands); a skillshot or area is thrown where they last saw you and lands only if
    // you're still inside it.
    double enemyCasts(double now) {
        if (enemyKits_.empty() || now <= engageAt_) return 0;
        const bool unseen = !meUntargetable(now) && meHidden(now);
        const bool goneFresh = now - untargetFrom_ < rules_.reactionTime;  // with gone, per enemy below
        const bool poke = pokingAt(now);  // poke phase (outside the 5v5): no ultimates yet
        const bool unseenFresh = unseen && now - stealthFrom_ < rules_.reactionTime;
        double total = 0;
        for (auto& e : enemies_) {
            if (!e.alive) continue;
            const auto it = enemyKits_.find(e.profile);
            if (it == enemyKits_.end()) continue;
            const auto& casts = it->second.casts;
            if (e.castReady.size() != casts.size()) {  // first sight of you: abilities come up staggered
                e.castReady.clear();
                for (const auto& c : casts) e.castReady.push_back(now + abilityRng_.uniform(0, 0.5 * c.cooldown));
                continue;
            }
            const bool gone = goneFrom(e, now);
            for (size_t j = 0; j < casts.size(); ++j) {
                const EnemyCast& c = casts[j];
                if (now < e.castReady[j] || distTo(e) > c.range + 2 * rules_.hitbox) continue;
                if (poke && c.slot == 'R') continue;
                if (now < e.idleUntil) continue;  // its own state keeps it from casting (Vladimir in his pool)
                if (c.veil && c.burst <= 0 && c.cc.empty()) {  // only its own state: needs no target
                    e.castReady[j] = now + c.cooldown;
                    veilEnemy(e, *c.veil, now);
                    continue;
                }
                if (gone && !goneFresh) continue;                      // holds it until you're back
                if (unseen && !unseenFresh && c.targeted) continue;    // can't start it on what it can't see
                e.castReady[j] = now + c.cooldown;
                enemyBreaksStealth(e, now);
                if (c.veil) veilEnemy(e, *c.veil, now);
                if (gone && !(untargetKeeps_ && c.targeted)) continue;  // spent on you as you went: misses
                // Your crowd control on it stops only its share of a team's casts.
                const double acting = now < e.ccUntil ? ccLeft_ : 1.0;
                double land = landOn(c, e, now);
                if (land < 1.0 && rules_.enemyHitMsSlope > 0)  // a fast target is harder to hit (Rules::enemyHitMsSlope; off)
                    land = std::clamp(land * (1.0 - rules_.enemyHitMsSlope * (effMs() - rules_.enemyHitMsRef) / rules_.enemyHitMsRef),
                                      0.05, 1.0);
                if (!abilityRng_.chance(land)) continue;
                // Thrown blind at where it last saw you: it lands only if you're still inside it.
                if (unseen && !unseenFresh && !c.aroundSelf && !c.targeted && len(me_ - lastSeen_) > c.area + rules_.hitbox) continue;
                // Veil of Warding: a spell shield blocks one enemy ability every so often.
                if (FX("spell_shield_cd") > 0 && now >= spellShieldAt_) {
                    spellShieldAt_ = now + itemCd(FX("spell_shield_cd"));
                    continue;
                }
                double dmg = incomingDps_ * e.damageWeight * c.burst * acting * (now < e.shrinkUntil ? 1.0 - shrink_ : 1.0) * focus(now) * surge(now);
                if (c.slot != 'R') dmg *= rules_.longRange(distTo(e));  // ARAM long-range cut
                burstRaw_ += dmg / throughResists_;
                dmg *= takenMult(e, now);  // your damage reduction (counted as mitigated)
                if (now < reductionUntil_) dmg *= 1.0 - FX("r_reduction");
                total += dmg;
                if (!c.cc.empty() && now >= myCcImmuneUntil_ && abilityRng_.chance(c.ccChance * acting)) {
                    // Tenacity shortens it, except knock-ups.
                    const double ten = c.cc == "knockup" ? 0.0 : tenacity();
                    double inChain = -1;
                    for (const auto& [a, b] : cc_) if (a <= now) inChain = std::max(inChain, b);
                    const double keep = t_;
                    t_ = now;
                    const double dur = comboBreaker(myCombo_, myComboUntil_, now < inChain, c.ccDuration * (1.0 - ten), c.cc == "knockup");
                    t_ = keep;
                    const double end = quicksilver(now, breakMeFree(now, now + dur), c.cc == "knockup");
                    cc_.push_back({now, end});
                    if (trace_ && e.profile) {
                        TraceEvent ev;
                        ev.t = now; ev.kind = "cc"; ev.amount = cc_.back().second;
                        ev.who = e.profile->id; ev.slot = c.slot; ev.text = c.cc;
                        record(ev);
                    }
                }
            }
        }
        return total;
    }

    // The chance an enemy skillshot lands on you. enemy_hit_chance is for a champion moving enemy_dodge_ms_ref and
    // free to move: its misses are the sidesteps, and the room you cover before it lands (move speed after soft caps,
    // from reaction_time after its cast starts, against its area and your hitbox) scales them. Time you can't move
    // in, crowd control or the wind-up of your own attack or cast, comes off that room.
    double landOn(const EnemyCast& c, const Enemy& e, double now) const {
        if (c.land >= 1 || rules_.enemyDodgeMsRef <= 0) return c.land;
        const double lands = now + c.castTime + (c.speed > 0 ? distTo(e) / c.speed : 0.0);
        const double window = lands - now - rules_.reactionTime;
        const double need = c.area + rules_.hitbox;
        if (window <= 0 || need <= 0) return c.land;
        double from = std::max(now + rules_.reactionTime, busyUntil_);
        for (const auto& [a, b] : cc_)
            if (a <= now && b > from) from = b;
        const double ref = std::min(1.0, rules_.enemyDodgeMsRef * window / need);
        const double mine = std::min(1.0, effMs() * std::max(0.0, lands - from) / need);
        return std::clamp(1.0 - (1.0 - c.land) * mine / ref, 0.0, 1.0);
    }

    // Physical damage taken per point: its Armor after shred and your penetration. Black Cleaver's
    // shred builds up with each physical hit (5 stacks).
    // League wiki (Armor): a flat reduction comes off first and can take a resist below 0 (then
    // damage taken is 2 - 100 / (100 - resist)); shares and penetration only cut a positive resist.
    static double resistMult(double reduced, double cut, double flatPen) {
        if (reduced < 0) return 2.0 - 100.0 / (100.0 - reduced);
        return 100.0 / (100.0 + std::max(0.0, reduced * cut - flatPen));
    }
    double physMultOf(const Enemy& e, double shred = 0.0, double flat = 0.0) const {
        const double cleaver = FX("cleaver_shred") * std::min(e.cleaver, 5) / 5.0;
        const double cut = (1.0 - FX("armor_shred")) * (1.0 - cleaver) * (1.0 - shred) * (1.0 - armorPen_) * (1.0 - juxtaPen(e));
        return resistMult(e.armor - flat, cut, lethality_ + (t_ < energizeLethUntil_ ? energizeLeth_ : 0.0)) * e.amp;
    }
    // Magic damage taken per point: its Magic Resist after reduction (Bloodletter's Curse, ability shreds) and your
    // penetration; Abyssal Mask's Unmake curses it to take more magic damage.
    double magicMultOf(const Enemy& e, double shred = 0.0, double flat = 0.0) const {
        const double vile = FX("vile_shred") * vileStacks(e);
        const double cut = (1.0 - FX("mr_shred")) * (1.0 - shred) * (1.0 - vile) * (1.0 - magicPenPct_) * (1.0 - juxtaPen(e));
        const double fog = t_ < e.fogUntil ? e.fogMr : 0.0;
        return resistMult(e.mr - flat - fog, cut, magicPen_) * e.amp * (1.0 + FX("magic_amp"));
    }
    // Damage taken per point while your ability's debuff is on it (shreds apply before penetration).
    // A shred that builds up has its on-cast share, plus an even step for each full second since.
    double debuffShare(const Enemy& e) const {
        if (e.debuffRamp <= 0) return 1.0;
        const double steps = std::min(e.debuffRamp, std::floor(t_ - e.debuffStart + 1e-9));
        return e.debuffUpfront + (1.0 - e.debuffUpfront) * steps / e.debuffRamp;
    }
    double debuffedMult(const Enemy& e, DamageType type) const {
        const double k = debuffShare(e);
        const double base = type == DamageType::Physical ? (e.debuffArmor > 0 || e.debuffArmorFlat > 0 ? physMultOf(e, e.debuffArmor * k, e.debuffArmorFlat * k) : e.physMult)
                            : type == DamageType::Magic  ? (e.debuffMr > 0 || e.debuffMrFlat > 0 ? magicMultOf(e, e.debuffMr * k, e.debuffMrFlat * k) : e.magicMult)
                                                         : e.trueMult;
        return type == DamageType::True && !e.debuffAmpTrue ? base : base * (1.0 + e.debuffAmp);
    }

    // How much more damage your allies deal to it because of your cuts (Nico 2026-11-30, team utility):
    // Black Cleaver's Carve, Bloodletter's Vile Decay, Malignance's Hatefog, shred augments, your abilities'
    // debuffs, and Abyssal Mask's Unmake (client tooltip 16.23: nearby enemy champions take 12% more magic
    // damage, from anyone; nearby = within 550 of you) cut its Armor or Magic Resist for everyone. Your own
    // penetration stays yours. Allies aren't simulated: they come from the same pool as the enemies, so
    // enemy_phys_share of their damage is physical and the rest magic, with no penetration of their own.
    double allyAmpOf(const Enemy& e) const {
        double cutA = (1.0 - FX("armor_shred")) * (1.0 - FX("cleaver_shred") * std::min(e.cleaver, 5) / 5.0);
        double cutM = (1.0 - FX("mr_shred")) * (1.0 - FX("vile_shred") * vileStacks(e));
        double flatA = 0, flatM = t_ < e.fogUntil ? e.fogMr : 0.0, amp = 1.0;
        if (t_ < e.debuffUntil) {
            const double k = debuffShare(e);
            cutA *= 1.0 - e.debuffArmor * k;
            cutM *= 1.0 - e.debuffMr * k;
            flatA += e.debuffArmorFlat * k;
            flatM += e.debuffMrFlat * k;
            amp += e.debuffAmp;
        }
        const double unmake = distTo(e) <= 550 + rules_.hitbox ? FX("magic_amp") : 0.0;
        const double phys = resistMult(e.armor - flatA, cutA, 0) / resistMult(e.armor, 1.0, 0);
        const double magic = resistMult(e.mr - flatM, cutM, 0) / resistMult(e.mr, 1.0, 0) * (1.0 + unmake);
        const double ps = sc_.enemyPhysShare;
        return (ps * phys + (1.0 - ps) * magic) * amp - 1.0;
    }

    // Terminus' Juxtaposition: Dark hits (every second hit on it) give armor and magic penetration.
    double juxtaPen(const Enemy& e) const {
        if (FX("juxta_pen") <= 0 || t_ > e.juxtaUntil) return 0.0;
        return FX("juxta_pen") * std::min(FXOR("juxta_max", 3), static_cast<double>(e.juxta / 2));
    }

    Enemy spawnEnemy(const EnemyProfile* prof) {
        EnemyProfile p;
        if (prof) p = *prof;
        else { p.hp = sc_.targetHp; p.armor = sc_.targetArmor; p.mr = sc_.targetMr; p.moveSpeed = 0; p.reach = 550;
               p.baseHp = sc_.targetHp - sc_.targetBonusHp; }
        Enemy e;
        e.profile = prof;
        e.uid = nextUid_++;
        e.maxHp = p.hpSd > 0 ? std::max(0.5 * p.hp, targetRng_.normal(p.hp, p.hp * p.hpSd)) : p.hp;
        e.hp = e.maxHp;
        if (!prof && sc_.fixedTarget && sc_.dummyHp < 1) e.hp = sc_.dummyHp * e.maxHp;
        const double amp = damageAmp_ * p.damageTaken;
        e.armor = p.armor; e.amp = amp; e.mr = p.mr;
        e.bonusHp = std::max(0.0, e.maxHp - p.baseHp);
        e.physMult = physMultOf(e);
        e.magicMult = magicMultOf(e);
        e.trueMult = amp;
        e.moveSpeed = p.moveSpeed;
        e.reach = p.reach;
        for (const auto& it : p.items)
            if (const auto f = lib_.items.find(it); f != lib_.items.end() && get(f->second.effects, "grievous") > 0) e.antiHeal = true;
        // Builds are end-of-game; at a fight only some of those anti-heal items are finished yet.
        if (e.antiHeal && rules_.antiHealFinished < 1) e.antiHeal = Rng(targetSeed_ + 7919u * static_cast<uint64_t>(e.uid), 8).chance(rules_.antiHealFinished);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "spawn"; ev.target = e.uid; ev.text = p.id; ev.hp = e.hp; ev.maxHp = e.maxHp;
            ev.amount = e.reach;  // how far its damage reaches, for the replay
            record(ev);
        }
        return e;
    }

    // Thorns (Thornmail): each attack that strikes you deals magic damage back to the attacker.
    // Enemies attack at their build's attack speed while you're in their attack range and they can act.
    double thorns_ = 0;
    void thornsTick(double now, double dt) {
        for (auto& e : enemies_) {
            if (!e.alive || !e.profile || e.profile->attackSpeed <= 0) continue;
            if (distTo(e) > e.profile->attackRange + 2 * rules_.hitbox) continue;
            const bool slowed = FX("aura_as_slow") > 0 && distTo(e) <= FXOR("aura_as_slow_radius", 700) + rules_.hitbox;
            e.attackClock += dt * e.profile->attackSpeed * (now < e.ccUntil ? ccLeft_ : 1.0) * (slowed ? 1.0 - FX("aura_as_slow") : 1.0);
            while (e.attackClock >= 1.0 && e.alive) {
                e.attackClock -= 1.0;
                deal(&e, thorns_, DamageType::Magic, SrcItems);
            }
        }
    }

    // Frozen Heart's Winter's Caress: enemies near you attack slower (aura_as_slow), so the attack part of their
    // steady stream shrinks by that share (their attacks' share of their damage, EnemyProfile::attackShare). Returns
    // the stream's multiplier.
    // The same for your ability's attack-speed cut on it (Malphite E) and attacks you dodge (Jax E, Nilah W).
    double attackSlowed(const Enemy& e) const {
        if (!e.profile) return 1.0;
        double keep = 1.0;  // share of its attacks' damage still landing
        if (FX("aura_as_slow") > 0 && distTo(e) <= FXOR("aura_as_slow_radius", 700) + rules_.hitbox) keep *= 1.0 - FX("aura_as_slow");
        if (posClock_ < e.debuffUntil) keep *= 1.0 - e.debuffAsCut;
        keep *= 1.0 - std::clamp(buffDodge_, 0.0, 1.0);
        const double stream = streamShare(e);
        return stream > 0 && keep < 1.0 ? 1.0 - (1.0 - keep) * std::min(stream, e.profile->attackShare) / stream : 1.0;
    }
    // Your buffs' damage reduction (Garen W, Alistar R...): the share of incoming damage still taken from an enemy whose
    // damage is physShare physical, and the debuff's cut to what it deals (damage_dealt_cut).
    double takenMult(const Enemy& e, double now) const {
        double m = 1.0 - std::clamp(buffDr_, 0.0, 1.0);
        if (buffPhysDr_ > 0 || buffMagicDr_ > 0) {
            const double ps = e.profile ? e.profile->physShare : 1.0 - magicShare_;
            m *= ps * (1.0 - std::clamp(buffPhysDr_, 0.0, 1.0)) + (1.0 - ps) * (1.0 - std::clamp(buffMagicDr_, 0.0, 1.0));
        }
        if (now < e.debuffUntil) m *= 1.0 - e.debuffWeak;
        return m;
    }
    // Share of an enemy's damage that comes as a steady stream while you're in its reach.
    double streamShare(const Enemy& e) const {
        const auto it = enemyKits_.find(e.profile);
        return it == enemyKits_.end() ? 1.0 : 1.0 - it->second.abilityShare;
    }

    bool inCc(double t) const {
        for (const auto& [a, b] : cc_)
            if (t >= a && t < b) return true;
        return false;
    }

    double freeTime(double t) const {
        bool moved = true;
        while (moved) {
            moved = false;
            for (const auto& [a, b] : cc_)
                if (t >= a && t < b) { t = b; moved = true; }
        }
        return t;
    }

    // The nearest enemy you can pick as a target: alive, not untargetable, not unseen.
    int nearestAlive(Vec from) const {
        int best = -1;
        double bd = 1e18;
        for (size_t i = 0; i < enemies_.size(); ++i) {
            if (!canTarget(enemies_[i], t_)) continue;
            const double d = len(enemies_[i].pos - from);
            if (d < bd) { bd = d; best = static_cast<int>(i); }
        }
        return best;
    }

    // Who can target or hit whom (Ability::veil; README.md "Targetability", from the League wiki's rules).
    static double segDist(Vec p, Vec a, Vec b) {
        const Vec ab = b - a;
        const double l2 = dot(ab, ab);
        const double s = l2 > 1e-9 ? std::clamp(dot(p - a, ab) / l2, 0.0, 1.0) : 0.0;
        return len(p - (a + ab * s));
    }
    bool meUntargetable(double now) const { return now >= untargetFrom_ && now < untargetUntil_; }
    // Untargetable to this enemy: to all of them, or (Gwen's Mist) to those outside the zone around you.
    bool goneFrom(const Enemy& e, double now) const {
        return meUntargetable(now) && !(untargetInside_ > 0 && len(e.pos - me_) <= untargetInside_);
    }
    // Unseen: invisible, or camouflaged with no enemy champion within its detection radius (and, for a stealth
    // tied to where the cast drew its zone, still standing in it). Untargetable trumps it.
    bool meHidden(double now) const {
        if (now < stealthFrom_ || now >= stealthUntil_ || meUntargetable(now)) return false;
        if (zoneOn_ && segDist(me_, zoneA_, zoneB_) > zoneHalf_ + rules_.hitbox) return false;
        if (camo_ > 0)
            for (const auto& e : enemies_)
                if (e.alive && len(e.pos - me_) <= camo_) return false;
        return true;
    }
    // Anything of yours can hit an enemy unless it's untargetable; you can pick it as a target unless it's also unseen.
    static bool canHit(const Enemy& e, double now) { return e.alive && !(now >= e.untargetFrom && now < e.untargetUntil); }
    bool canTarget(const Enemy& e, double now) const {
        if (!canHit(e, now)) return false;
        if (now < e.stealthFrom || now >= e.stealthUntil) return true;
        return e.camo > 0 && distTo(e) <= e.camo;
    }

    // Centre-to-centre distance at which two champions touch or an attack connects.
    double attackReach() const { return attackRange_ + 2 * rules_.hitbox; }
    double distTo(const Enemy& e) const { return len(e.pos - me_); }

    // How close you need to be to the target to use ability a on it.
    double needRange(const Ability& a) const {
        const Geometry& g = a.geo;
        if (daggerFor(a) >= 0) return distTo(P()) + 1;  // Shunpo onto a dagger by the target
        if (g.selfBuff || g.shape == Shape::Single) return (g.selfBuff ? attackRange_ : g.range) + 2 * rules_.hitbox;
        if (g.shape == Shape::Circle) return (g.onSelf ? g.radius : g.range + 0.6 * g.radius) + rules_.hitbox;
        if (g.move != Move::None) return g.range + rules_.hitbox;
        return g.range * 0.8 + rules_.hitbox;  // skillshots: thrown from a bit inside their range
    }

    // Moves everyone and applies the enemies' damage up to time t, in small steps.
    // Returns true if you died.
    bool advance(double t) {
        if (dead_) return true;
        t = std::min(t, duration_);
        while (posClock_ < t - 1e-9) {
            const double dt = std::min(step_, t - posClock_);
            const double now = posClock_ + dt;
            for (auto& e : enemies_)
                if (!e.alive && now >= e.respawnAt) respawn(e, now);
            if (dieAt_ >= 0 && now >= dieAt_) {  // the borrowed time is up
                dieAt_ = -1;
                danceOn_ = false;
                if (deathActing_) {  // the death passive's time is over: its attack speed and on-hits go
                    deathActing_ = false;
                    asCap_ = std::max(rules_.asCap, FX("as_cap"));
                    if (FX("as_fixed") > 0) asCap_ = FX("as_fixed");
                    if (ch_.deathAs > 0) { tempAs_ -= 100; updateAs(); }
                    deathOnhit_ = 0;
                    if (!ch_.deathAbilities) readyAt_.assign(readyAt_.size(), now);
                }
                // A death passive after Totentanz runs out, or Hellbent's revive after a death passive's time.
                if (!kitCheatDeath(now) && !reviveCheat(now)) {
                    posClock_ = now;
                    die(now);
                    return true;
                }
            }
            if (growUntil_ >= 0 && now >= growUntil_) endGrow();
            if (reviveAt_ >= 0 && now >= reviveAt_) {
                reviveAt_ = -1;
                myHp_ = reviveFrac_ * maxHp_;
                recordSelf(now, "revive");
                if (augRevive_) {  // Hellbent: back with Adaptive Force and Omnivamp
                    augRevive_ = false;
                    addAdaptive(FX("revive_af"));
                    omnivamp_ += FX("revive_vamp");
                }
            }
            // Your states that come later (Taric's star), and stealth back after a quiet spell (Viego's Mist).
            for (size_t k = 0; k < laterVeils_.size();) {
                if (now < laterVeils_[k].first) { ++k; continue; }
                veilMe(laterVeils_[k].second, laterVeils_[k].first);
                laterVeils_.erase(laterVeils_.begin() + static_cast<std::ptrdiff_t>(k));
            }
            if (regainAt_ >= 0 && now >= regainAt_) {
                if (now < regainUntil_ && stealthVeil_) {
                    stealthFrom_ = now;
                    stealthUntil_ = regainUntil_;
                    traceVeil(-1, stealthVeil_->kind, now, regainUntil_);
                }
                regainAt_ = -1;
            }
            msSum_ += (effMs() - ch_.moveSpeed) * dt;
            if (tf_) {
                teamSync(now);
                expireExtBuffs(now);
                // Diadem of Songs' Consonance: each second in combat with champions, heal the most hurt teammate
                // nearby (you too) for a share of your maximum mana; in a 5v5 everyone is in combat from the start.
                if (consonance_ > 0 && now >= consonanceAt_ && !dead_) {
                    consonanceAt_ = now + 1.0;
                    const int to = teamPick(consonanceRange_, false, -1, true);
                    if (to >= 0) produced(consonance_ * maxMana_ * hsp_, false), teamGive(to, consonance_ * maxMana_ * hsp_, false, 0);
                }
            } else {
                moveEnemies(now, dt);
            }
            if (!inCc(posClock_) && posClock_ >= busyUntil_ && posClock_ >= rootUntil_) {
                const Vec was = me_;
                moveMe(dt);
                myVel_ = (me_ - was) * (1.0 / dt);
            } else {
                myVel_ = {0, 0};
            }
            tickAuras(now);
            allyHits(now, dt);
            if (now <= hotUntil_ + 1e-9) careHeal(hotPerSec_ * dt);
            if (now <= lowHealUntil_ + 1e-9) heal(lowHealPerSec_ * dt);
            if (!hots_.empty()) tickHots(now, dt);
            if (grayUntil_ >= 0 && now + 1e-9 >= grayUntil_) {
                grayUntil_ = -1;
                if (gray_ > 0) heal(gray_ * FX("w_gray_heal"));
                gray_ = 0;
            }
            tickNails(now);
            // Health regeneration, every 0.5 s. Warmog's Heart adds 1.5% max Health a tick (3%/s) with 2,000 bonus Health
            // from any source, once no champion damage has reached you for 8 s (item bin, Kiwi layer). Regen at full Health
            // still counts as healing done (Circle of Death converts it: Nico, in game 2026-12-03). An attached Yuumi takes
            // no damage, so her Warmog's Heart stays on and her regen only counts for Circle of Death.
            while (now + 1e-9 >= regenNext_) {
                regenNext_ += 0.5;
                double r = hpRegen_ * 0.5 + FX("regen_max_hp") * 0.5 * maxHp_;  // max-Health regen passives (Dr. Mundo)
                if (FX("warmog_regen") > 0 && bonusHp_ + 1e-9 >= FX("warmog_min_bonus_hp") &&
                    now - lastHurt_ >= FX("warmog_delay"))
                    r += FX("warmog_regen") * 0.5 * maxHp_;
                heal(r, false, !attached_);
            }
            tickConduitCuts(now);
            tickDotProcs(now);
            const bool hidden = meHidden(now);
            if (!meUntargetable(now) && !hidden) lastSeen_ = me_;
            // Damage taken: each enemy hits you only while you're within its reach. Its attacks and the rest of its
            // steady damage need you as a target: none while you're untargetable or unseen (README.md, Targetability).
            double dps = 0, rawTick = 0;  // rawTick: this tick's damage before your resists and reductions
            if (now > engageAt_) {
                double share = 0, rawShare = 0;  // rawShare: before your damage reduction and dodges (counted as mitigated)
                if (thorns_ > 0 && !tf_) thornsTick(now, dt);  // 5v5: each attack that strikes you (teamHit)
                for (auto& e : enemies_)
                    if (e.alive && distTo(e) <= e.reach + 2 * rules_.hitbox && now >= e.idleUntil && !hidden && !goneFrom(e, now)) {
                        enemyBreaksStealth(e, now);  // it attacks you
                        // Fewer enemies than a real team each stand in for several champions; your
                        // crowd control stops just one of them (all of it in a five-enemy fight).
                        const double w = e.damageWeight * (now < e.ccUntil ? ccLeft_ : 1.0) * (now < e.shrinkUntil ? 1.0 - shrink_ : 1.0) *
                                         streamShare(e);
                        rawShare += w;
                        share += w * attackSlowed(e) * takenMult(e, now);
                    }
                const double ramp = rawShare > 0 ? focus(now) * surge(now) : 0.0;  // only once someone has you in reach
                dps = share > 0 ? incomingDps_ * share * ramp : 0.0;
                rawTick = incomingDps_ * rawShare * ramp * dt / throughResists_;
                if (now < reductionUntil_) dps *= 1.0 - FX("r_reduction");
                exposureSum_ += share * dt;
                exposureTime_ += dt;
                // Your cuts' gain for your allies, averaged over the enemies standing.
                double gain = 0;
                int standing = 0;
                for (const auto& e : enemies_)
                    if (e.alive) gain += allyAmpOf(e), ++standing;
                if (standing > 0) allyAmpSum_ += gain / standing * dt;
            }
            posClock_ = now;
            if (now >= nextInvuln_) {  // Divine Intervention: a star lands every so often
                invulnUntil_ = std::max(invulnUntil_, now + FX("invuln_duration"));
                nextInvuln_ += FX("invuln_every");
            }
            burstRaw_ = 0;
            double burst = enemyCasts(now);
            rawTick += burstRaw_;
            if (now < invulnUntil_) dps = burst = 0;
            // Jak'Sho: more bonus Armor and Magic Resist after a few seconds in combat.
            if (!resistBoosted_ && FX("resist_boost") > 0 && now >= engageAt_ + FXOR("resist_boost_after", 5)) boostResists();
            // Force of Nature's Steadfast: Magic Resist once magic damage from champions has hit you steadfast_stacks
            // times, at most one stack a second (StackRefreshTimer): ASSUMED one stack each second of the fight while
            // the enemies deal any magic damage.
            if (!steadfast_ && FX("steadfast_mr") > 0 && magicShare_ > 0.05 &&
                now >= engageAt_ + FX("steadfast_stacks") * FXOR("steadfast_every", 1))
                steadfastResist();
            // Banshee's Veil / Edge of Night: champion damage restarts a used spell shield's timer.
            if ((dps > 0 || burst > 0) && FX("spell_shield_reset") > 0 && now < spellShieldAt_)
                spellShieldAt_ = std::max(spellShieldAt_, now + itemCd(FX("spell_shield_cd")));
            // Death's Dance: part of the damage taken is stored and comes in evenly over a few seconds.
            double bleed = 0;
            for (const auto& [end, rate] : delayed_) bleed += rate * std::clamp(end - (now - dt), 0.0, dt);
            delayed_.erase(std::remove_if(delayed_.begin(), delayed_.end(), [&](const auto& d) { return d.first <= now; }), delayed_.end());
            if (now < invulnUntil_) bleed = 0;
            const double lowMult = lowResistAt_ > 0 && myHp_ < lowResistAt_ * maxHp_ ? lowResistMult_ : 1.0;
            double incoming = (dps * dt + burst) * lowMult;
            if (const double share = FX("delay_taken"); share > 0 && incoming > 0) {
                const double dur = FXOR("delay_duration", 3);
                delayed_.push_back({now + dur, incoming * share / dur});
                incoming *= 1.0 - share;
            }
            incoming += bleed;
            // The low-Health press: Zhonya's Stasis (once a fight; its cooldown outlasts one: invulnerable, untargetable
            // and unable to act for its duration), or an ability held for it (Kayle R, Taric R, Lissandra's self-cast R).
            // One that protects at once avoids the hit it is used on.
            const int press = pressable(now);
            const bool instant = press == -2 || (press >= 0 && ch_.abilities[static_cast<size_t>(press)].veil.delay <= 0);
            // Realistic (and always for a delayed one, which can't answer a single hit): pressed once Health is seen low.
            const bool byLine = press != -1 && (rules_.realistic >= 0.5 || !instant);
            auto usePress = [&](double avoided) { pressNow(press, now, avoided); };
            // Realistic: the press the player started when their Health looked low lands now, whatever comes next.
            if (byLine && stasisAt_ >= 0 && now >= stasisAt_) {
                usePress(instant ? std::min(std::max(0.0, rawTick), myHp_) : 0.0);
                if (instant) continue;
            }
            if (incoming <= 0 && now >= stasisUntil_ && now >= deadUntil_) res_.mitigated += rawTick;  // invulnerable (not untargetable)
            if (incoming > 0) {
                if (!attached_) lastHurt_ = now;  // attached Yuumi is untargetable: her damage here is her ally's
                // A passive shield the first champion damage sets off, full when the fight starts (Yasuo's Flow
                // fills as he moves, so it is full when he walks in; it rarely refills mid-fight). It takes this hit.
                if (!flowUsed_ && FX("flow_shield") > 0) {
                    flowUsed_ = true;
                    const double keep = t_;
                    t_ = now;
                    addShield(FX("flow_shield"), FXOR("flow_shield_duration", 1), 'I');
                    t_ = keep;
                }
                const double lost = absorb(incoming, now);
                if (lost >= myHp_ && press != -1 && !byLine) {
                    // Simple: used on the exact hit that would kill (perfect foresight).
                    usePress(myHp_);
                    continue;
                }
                // Everything the enemies threw at you that didn't come off your Health. On the killing tick only the
                // part of it that the Health you had used counts (the rest is overkill: it read 50,607 mitigated on
                // 2,795 Health in one Jinx fight; research/deep-review/sim-vs-real).
                const double used = lost > myHp_ ? myHp_ / lost : 1.0;
                res_.mitigated += std::max(0.0, rawTick * used - std::min(lost, myHp_));
                if (lost >= myHp_) {
                    const double at = burst > 0 || dps <= 0 ? now : now - dt + myHp_ / (incoming / dt);
                    res_.damageTaken += myHp_;
                    myHp_ = 0;
                    if (cheatDeath(at)) continue;
                    die(at);
                    return true;
                }
                myHp_ -= lost;
                res_.damageTaken += lost;
                storeGray(now, lost);
                // Rod of Ages' Eternity: mana back from the champion damage taken, before mitigation.
                if (ch_.resource == 1 && FX("eternity_mana_taken") > 0) restore(FX("eternity_mana_taken") * rawTick);
                // Realistic Zhonya's: Health seen under the line starts the press, which lands after the player reacts.
                if (byLine && stasisAt_ < 0 && myHp_ < rules_.stasisHp * maxHp_)
                    stasisAt_ = now + rules_.stasisReact * (0.5 + playerRng_.uniform());
                lifeline(now);
                afterDamageTaken(now, incoming);
                recordSelf(now);
            }
            recordPositions(now, false);
        }
        return false;
    }

    // The low-Health press goes off (pressable's answer): Zhonya's Stasis, or the held ability.
    void pressNow(int press, double now, double avoided) {
        if (press == -2) {
            stasisUsed_ = true;
            const double until = now + FX("stasis_duration");
            invulnUntil_ = std::max(invulnUntil_, until);
            stasisUntil_ = until;
            if (!meUntargetable(now)) untargetFrom_ = now;
            untargetUntil_ = std::max(untargetUntil_, until);
            untargetKeeps_ = false;
            cc_.push_back({now, until});
            traceVeil(-1, VeilKind::Stasis, now, until);
        } else {
            pressAbility(static_cast<size_t>(press), now);
        }
        stasisAt_ = -1;  // a later dip can start another press (once something else is ready)
        // The avoided hit counts as mitigated only up to the Health it would have taken (the rest was
        // overkill: it counted up to 13,000 per fight; research/deep-review/zhonya).
        res_.mitigated += avoided;
        recordSelf(now, "defy");
        recordPositions(now, false);
    }

    // ---- 5v5: what the other champions do to you (README.md "True 5v5") ----------------------------------------
    // A hit from an enemy champion (enemies_[from] is it as you see it), already through your Armor and Magic Resist
    // on its side (dmg; raw before them). Your own damage reduction, shields, Death's Dance, the low-Health press,
    // lifelines and cheating death apply here, as for the damage stream of the one-champion fight. Returns true if it
    // killed you.
    bool takeHit(size_t from, double raw, double dmg, DamageType type, bool attack, bool execute, double at) {
        (void)type;  // its type is in dmg already (your resists on its side)
        if (dead_ || dying_ || at < 0) return false;
        const double keep = t_;
        t_ = std::max(at, 0.0);
        const double now = t_;
        bool killed = false;
        if (now < invulnUntil_) {
            if (now >= deadUntil_) res_.mitigated += raw;
        } else {
            Enemy& e = enemies_[from];
            double hit = dmg * takenMult(e, now);  // your damage reduction (Garen W...); its weakening debuff from you
            if (now < reductionUntil_) hit *= 1.0 - FX("r_reduction");
            if (now < e.shrinkUntil) hit *= 1.0 - shrink_;  // Shrink Ray on it
            if (attack) {
                // Its attacks: Frozen Heart's aura and your attack-speed cut on it slow them, your dodges miss them,
                // Randuin's Omen cuts its critical strikes (each as the share of its attack damage it costs).
                if (FX("aura_as_slow") > 0 && distTo(e) <= FXOR("aura_as_slow_radius", 700) + rules_.hitbox) hit *= 1.0 - FX("aura_as_slow");
                if (now < e.debuffUntil) hit *= 1.0 - e.debuffAsCut;
                hit *= 1.0 - std::clamp(buffDodge_, 0.0, 1.0);
                if (e.profile) hit *= 1.0 - FX("crit_taken_cut") * e.profile->critShare;
            }
            const double lowMult = lowResistAt_ > 0 && myHp_ < lowResistAt_ * maxHp_ ? lowResistMult_ : 1.0;
            hit *= lowMult;
            if (execute) hit = std::max(hit, myHp_ + shieldLeft(now));  // an execute takes what's left
            if (const double share = FX("delay_taken"); share > 0 && hit > 0 && !execute) {
                const double dur = FXOR("delay_duration", 3);
                delayed_.push_back({now + dur, hit * share / dur});
                hit *= 1.0 - share;
            }
            const int press = pressable(now);
            const bool instant = press == -2 || (press >= 0 && ch_.abilities[static_cast<size_t>(press)].veil.delay <= 0);
            const bool byLine = press != -1 && (rules_.realistic >= 0.5 || !instant);
            const double lost = absorb(hit, now);
            res_.mitigated += std::max(0.0, raw - std::min(lost, myHp_));
            if (lost >= myHp_ && press != -1 && !byLine && !execute) {
                pressNow(press, now, myHp_);  // Simple: used on the exact hit that would kill
            } else if (lost >= myHp_) {
                res_.damageTaken += myHp_;
                myHp_ = 0;
                if (!cheatDeath(now)) {
                    die(now);
                    killed = true;
                }
            } else if (lost > 0) {
                myHp_ -= lost;
                res_.damageTaken += lost;
                storeGray(now, lost);
                if (ch_.resource == 1 && FX("eternity_mana_taken") > 0) restore(FX("eternity_mana_taken") * raw);
                if (byLine && stasisAt_ < 0 && myHp_ < rules_.stasisHp * maxHp_)
                    stasisAt_ = now + rules_.stasisReact * (0.5 + playerRng_.uniform());
                lifeline(now);
                afterDamageTaken(now, lost);
                recordSelf(now);
            }
            // Thornmail: each attack that strikes you deals magic damage back.
            if (!killed && attack && thorns_ > 0 && e.alive) deal(&e, thorns_, DamageType::Magic, SrcItems);
        }
        t_ = keep;
        return killed;
    }
    // Crowd control an enemy champion put on you at `at`: your tenacity (not on knock-ups) and Combo Breaker shorten
    // it; hard crowd control stops you (cc_), a root holds you in place, a slow slows you, a silence stops your casts.
    // Combo Breaker's break-free on you: an immobilize to `until` that pushes you past the limit ends there, with your
    // other crowd control, and you're immune to it for a while.
    double breakMeFree(double from, double until) {
        const double at = rules_.comboCleanseAt(myHeld_, from, until);
        if (at < until) {
            for (auto& [a, b] : cc_) if (a < at && b > at) b = at;
            rootUntil_ = std::min(rootUntil_, std::max(from, at));
            slowUntil_ = std::min(slowUntil_, std::max(from, at));
            myCcImmuneUntil_ = at + rules_.comboCleanseImmune;
        }
        return at;
    }
    // Quicksilver (Quicksilver Sash, Mercurial Scimitar): "Removes all crowd control debuffs (excluding Airborne)". Used on
    // the first one that would hold you past a reaction, then on cooldown (ASSUMPTION: no saving it for a bigger one).
    double quicksilver(double at, double end, bool airborne) {
        if (airborne || FX("qss_cd") <= 0 || at < qssReadyAt_ || end - at <= rules_.reactionTime) return end;
        qssReadyAt_ = at + FX("qss_cd");
        const double free = at + rules_.reactionTime;
        for (auto& [a2, b2] : cc_) if (a2 <= at && b2 > free) b2 = free;
        rootUntil_ = std::min(rootUntil_, std::max(at, free));
        silenceUntil_ = std::min(silenceUntil_, std::max(at, free));
        return free;
    }
    void takeCc(const std::string& kind, double at, double duration, double slow) {
        if (dead_ || duration <= 0 || at < invulnUntil_) return;  // invulnerable (stasis too): it doesn't land
        if (at < myCcImmuneUntil_) return;  // broke free (Combo Breaker): immune for now
        const double keep = t_;
        t_ = at;
        if (kind == "slow") {
            slow_ = at < slowUntil_ ? std::max(slow_, slow) : slow;
            slowUntil_ = std::max(slowUntil_, at + duration);
        } else {
            const bool knockup = kind == "knockup";
            double dur = duration * (knockup ? 1.0 : 1.0 - tenacity());
            if (kind == "silence") {
                silenceUntil_ = std::max(silenceUntil_, at + dur);
            } else {
                double chainEnd = rootUntil_;
                for (const auto& [a, b] : cc_) if (a <= at) chainEnd = std::max(chainEnd, b);
                dur = comboBreaker(myCombo_, myComboUntil_, at < chainEnd, dur, knockup);
                const double end = quicksilver(at, breakMeFree(at, at + dur), knockup);
                if (kind == "root") rootUntil_ = std::max(rootUntil_, end);
                else cc_.push_back({at, end});
            }
        }
        t_ = keep;
    }
    // When the crowd control you're under ends (now if you're free).
    double ccEndAt(double now) const {
        double end = now;
        for (const auto& [a, b] : cc_) if (a <= now && b > end) end = b;
        return end;
    }
    // A teammate's heal or shield on you: the giver's power and Mayhem balance are in amount already.
    // Returns the Health a heal filled (the giver's 5v5 heal_shield_out); a shield credits the giver as it stops damage.
    // over > 0: a heal restored over that many seconds instead (credited tick by tick, tickHots).
    double takeCare(double amount, bool shield, double duration, double at, int giver, double over = 0) {
        if (dead_ || amount <= 0) return 0.0;
        if (!shield && over > 0) {
            const double own = ch_.mayhemHealing;
            hots_.push_back({amount / (own > 0 ? own : 1.0) / over, std::max(at, 0.0) + over, giver});
            return 0.0;
        }
        const double keep = t_;
        t_ = std::max(at, 0.0);
        if (shield) {
            const double own = ch_.mayhemShielding;
            shieldGiver_ = giver;
            addShield(amount / (own > 0 ? own : 1.0), duration, 'A');  // addShield applies yours: undo it
            shieldGiver_ = -2;
            t_ = keep;
            return 0.0;
        }
        const double own = ch_.mayhemHealing, before = res_.healed;
        heal(amount / (own > 0 ? own : 1.0));
        t_ = keep;
        return res_.healed - before;
    }
    // The heals over time on you: each tick fills what Health it can, and that is what its giver is credited with.
    void tickHots(double now, double dt) {
        for (const Hot& h : hots_) {
            if (now > h.until + 1e-9) continue;
            const double before = res_.healed;
            heal(h.perSec * dt);
            creditCare(h.giver, res_.healed - before);
        }
        hots_.erase(std::remove_if(hots_.begin(), hots_.end(), [now](const Hot& h) { return now > h.until + 1e-9; }), hots_.end());
    }
    // A teammate's buff on you (Lulu W, Ardent Censer's Sanctify, Flowing Water's Rapids...): a refresh of the same
    // one extends it; charges are empowered attacks (Nami E).
    void takeBuff(const std::string& key, double at, double dur, double ad, double ap, double as, double ah, double onhit,
                  double amp, int charges) {
        if (dead_ || dur <= 0) return;
        if (charges > 0) {
            extCharges_ = std::max(extCharges_, charges);
            extChargeDmg_ = std::max(at < extChargeUntil_ ? extChargeDmg_ : 0.0, onhit);
            extChargeUntil_ = at + dur;
            return;
        }
        for (auto& b : extBuffs_)
            if (b.key == key) { b.until = std::max(b.until, at + dur); return; }
        extBuffs_.push_back({key, at + dur, ad, ap, as, ah, onhit, amp});
        applyExt(extBuffs_.back(), 1.0);
    }
    void applyExt(const ExtBuff& b, double sign) {
        ad_ += sign * b.ad; bonusAd_ += sign * b.ad;
        ap_ += sign * b.ap;
        ah_ += sign * b.ah;
        extOnhit_ += sign * b.onhit;
        extAmp_ += sign * b.amp;
        if (b.as != 0) { tempAs_ += sign * b.as; updateAs(); }
    }
    void expireExtBuffs(double now) {
        for (size_t i = 0; i < extBuffs_.size();) {
            if (now < extBuffs_[i].until) { ++i; continue; }
            applyExt(extBuffs_[i], -1.0);
            extBuffs_.erase(extBuffs_.begin() + static_cast<std::ptrdiff_t>(i));
        }
    }

    void respawn(Enemy& e, double now) {
        const EnemyProfile* next = nextEnemy(e.profile);
        if (next != e.profile && rules_.enemyAbilities > 0) addEnemyKit(next);
        const double saved = t_;
        t_ = now;
        e = spawnEnemy(next);
        t_ = saved;
        // A returning enemy keeps the default damage weight the fights were tuned with.
        if (trace_ && next && std::find(trace_->team.begin(), trace_->team.end(), next->id) == trace_->team.end())
            trace_->team.push_back(next->id);
        // The next enemy steps in from just beyond its reach (the rest of its team is already
        // in the fight, not back at the start line).
        e.home = {me_.x + std::min(sc_.startDistance, std::max(e.reach, 550.0) + 250.0), std::clamp(moveRng_.normal(0, sc_.enemySpread), -rules_.laneHalfWidth,
                                                         rules_.laneHalfWidth)};
        e.pos = e.home;
        if (soloPokeOn()) {  // it steps in alone: the next fight opens with pokes too (Rules::soloPokeMean)
            bool others = false;
            for (const auto& o : enemies_) others = others || (&o != &e && o.alive);
            if (!others) startPoke(now);
        }
        if (primary_ < 0 || !enemies_[static_cast<size_t>(primary_)].alive) {
            primary_ = nearestAlive(me_);
            recordFocus();
        }
    }

    // Who steps in when an enemy falls: in fights drawn from the enemy pool, a new random champion
    // (by how often each is played, never one already in the fight); chosen enemies and training
    // dummies come back as themselves.
    const EnemyProfile* nextEnemy(const EnemyProfile* fallen) {
        if (!fallen || sc_.fixedTarget || !sc_.randomRespawn || !lib_.enemyTeam.empty()) return fallen;
        const auto& pool = sc_.enemies;
        auto fighting = [&](const EnemyProfile& p) {
            for (const auto& o : enemies_)
                if (o.alive && o.profile == &p) return true;
            return false;
        };
        double total = 0;
        for (const auto& p : pool)
            if (!fighting(p)) total += drawWeight(p);
        if (total <= 0) return fallen;
        double r = respawnRng_.uniform() * total;
        for (const auto& p : pool) {
            if (fighting(p)) continue;
            if (r < drawWeight(p)) return &p;
            r -= drawWeight(p);
        }
        return fallen;
    }

    void clampLane(Vec& p) const { p.y = std::clamp(p.y, -rules_.laneHalfWidth, rules_.laneHalfWidth); }

    void moveEnemies(double now, double dt) {
        for (auto& e : enemies_) {
            if (!e.alive || e.moveSpeed <= 0) continue;
            if (now < e.ccUntil || now < e.rootUntil) { e.vel = {0, 0}; continue; }
            const Vec toMe = me_ - e.pos;
            const Vec dir = unit(toMe, {-1, 0});
            const Vec side{-dir.y, dir.x};
            // Low on Health: it breaks off and runs from you once it notices (Rules::fleeHp), until healed back up.
            if (rules_.fleeHp > 0 && e.maxHp > 0 && !sc_.fixedTarget) {
                if (e.hp < rules_.fleeHp * e.maxHp) {
                    if (e.fleeAt < 0) e.fleeAt = now + rules_.reactionTime;
                } else {
                    e.fleeAt = -1;
                }
            }
            if (now >= e.strafeUntil) {  // a new sidestep every so often
                e.strafe = moveRng_.uniform(-0.6, 0.6);
                e.strafeUntil = now + moveRng_.uniform(0.4, 1.2);
            }
            Vec v{0, 0};
            if (now < e.dodgeUntil) {
                v = e.dodgeVel;
            } else {
                const double d = len(toMe);
                const double want = std::max(e.reach * 0.85, 2 * rules_.hitbox);
                const double pokeHold = pokingAt(now) ? rules_.team5PokeRange : 0.0;  // poke phase: hold at poke range
                if (now < engageAt_) v = (e.home - e.pos) * 2.0;  // hold position until the fight starts
                else if (e.fleeAt >= 0 && now >= e.fleeAt) v = dir * (-e.moveSpeed);
                else if (pokeHold > 0) v = d < pokeHold - 40 ? dir * (-e.moveSpeed) : d > pokeHold + 40 ? dir * e.moveSpeed : Vec{0, 0};
                else if (d > want + 25) v = dir * e.moveSpeed;
                else if (e.reach >= 300 && d < want - 200) v = dir * (-0.45 * e.moveSpeed);  // ranged: back off between attacks
                v = v + side * (e.strafe * e.moveSpeed);
                const double sp = len(v);
                if (sp > e.moveSpeed) v = v * (e.moveSpeed / sp);
            }
            if (now < e.slowUntil) {
                const double sp = len(v);
                v = v * (1.0 - e.slow);
                // Ice Cold: your slows take a flat amount more off (wiki: 75). Below 220 Move Speed only half of
                // the rest counts (wiki, Movement speed soft cap: 110 + half).
                if (slowFlat_ > 0 && sp > 0) {
                    double to = std::max(0.0, sp * (1.0 - e.slow) - slowFlat_);
                    if (to < 220) to = 110 + 0.5 * to;
                    v = v * (to / std::max(1e-9, sp * (1.0 - e.slow)));
                }
            }
            e.vel = v;
            e.pos = e.pos + v * dt;
            clampLane(e.pos);
        }
    }

    void moveMe(double dt) {
        if (fleeing_) {  // 5v5: running home, away from the nearest enemy (not past your tower)
            Vec away{-1, 0};
            const int n = nearestAlive(me_);
            if (n >= 0) away = unit(unit(me_ - enemies_[static_cast<size_t>(n)].pos) + away);
            const double step = effMs() * dt;
            me_ = me_ + away * step;
            energizeMoved(step);
            clampLane(me_);
            me_.x = std::max(me_.x, -1200.0);
            return;
        }
        if (!hasPrimary()) return;
        const Enemy& tgt = P();
        const Vec toT = tgt.pos - me_;
        const double d = len(toT);
        const double want = std::max(wantRange_ - 15, 2 * rules_.hitbox);
        Vec v{0, 0};
        const double pokeHold = poking() ? rules_.team5PokeRange : 0.0;  // poke phase: hold at poke range
        if (pokeHold > 0 && d < pokeHold - 40) {
            v = unit(me_ - tgt.pos) * effMs();
        } else if (pokeHold > 0 && d < pokeHold + 40) {
            v = {0, 0};
        } else if (d > want) {
            v = unit(toT) * effMs();
        } else if (attackRange_ >= 300) {
            // Ranged: step back from anyone short-ranged who is getting close, if the target stays in range.
            for (const auto& e : enemies_) {
                if (!e.alive || e.reach >= attackRange_) continue;
                const Vec away = me_ - e.pos;
                if (len(away) < e.reach + 2 * rules_.hitbox + 80 && d < attackReach() - 60) {
                    v = unit(away) * (0.8 * effMs());
                    break;
                }
            }
        }
        if (tf_ && rules_.team5Gap > 0) {  // 5v5: keep some room from your teammates (one area spell doesn't catch all)
            v = v + teamSpacing() * effMs();
            if (len(v) > effMs()) v = unit(v) * effMs();
        }
        const double step = std::min(len(v) * dt, std::max(0.0, d - 2 * rules_.hitbox));
        me_ = me_ + unit(v, {0, 0}) * step;
        energizeMoved(step);
        clampLane(me_);
        me_.x = std::max(me_.x, -1200.0);  // your own tower: no retreating past it
    }
    Vec teamSpacing() const;

    void recordPositions(double t, bool force) {
        if (!trace_ || (!force && t + 1e-9 < nextPosAt_)) return;
        nextPosAt_ = t + (tf_ ? kPosEveryTeam5 : kPosEvery);
        TraceEvent ev;
        ev.t = t; ev.kind = "pos";
        ev.pos = {-1, me_.x, me_.y};
        for (const auto& e : enemies_)
            if (e.alive) { ev.pos.push_back(e.uid); ev.pos.push_back(e.pos.x); ev.pos.push_back(e.pos.y); }
        traceSummons(t);
        for (const auto& s : summons_) { ev.pos.push_back(s.uid); ev.pos.push_back(s.pos.x); ev.pos.push_back(s.pos.y); }
        record(ev);
    }

    // Summons the replay draws. They only add trace events: no numbers change. uids from 1000 up,
    // so they never meet an enemy's. A summon that follows (Daisy) stands beside your target.
    struct TraceSummon { int uid; Vec pos; double until; bool follow; double movedAt = 0; };
    std::vector<TraceSummon> summons_;
    int nextSummonUid_ = 1000;
    int summonAt(const std::string& model, Vec at, double stay, char slot, bool follow) {
        if (!trace_ || model.empty()) return -1;
        summons_.push_back({nextSummonUid_++, at, t_ + stay, follow, t_});
        TraceEvent ev;
        ev.t = t_; ev.kind = "summon"; ev.target = summons_.back().uid; ev.text = model; ev.amount = stay;
        ev.slot = slot; ev.x = at.x; ev.y = at.y;
        record(ev);
        return summons_.back().uid;
    }
    void unsummon(int uid, double t) {
        for (size_t i = 0; i < summons_.size(); ++i) {
            if (summons_[i].uid != uid) continue;
            TraceEvent ev;
            ev.t = t; ev.kind = "unsummon"; ev.target = uid;
            record(ev);
            summons_.erase(summons_.begin() + static_cast<long>(i));
            return;
        }
    }
    void traceSummons(double t) {
        for (size_t i = summons_.size(); i-- > 0;)
            if (summons_[i].until <= t) unsummon(summons_[i].uid, summons_[i].until);
        // A follower walks (kSummonMs) to its spot beside your target, so a new target isn't a jump.
        for (auto& s : summons_) {
            if (!s.follow) continue;
            const Vec want = hasPrimary() ? P().pos + unit(me_ - P().pos) * 150.0 : me_ + Vec{80, 80};
            const double step = std::max(0.0, t - s.movedAt) * kSummonMs;
            s.movedAt = t;
            const Vec d = want - s.pos;
            s.pos = len(d) <= step ? want : s.pos + unit(d) * step;
        }
    }

    double shieldLeft(double now) const {
        double left = 0;
        for (const auto& sh : shields_)
            if (now < sh.until) left += sh.amount;
        return left;
    }
    // Damage reaching you: shields take it first, the one ending soonest first.
    double absorb(double dmg, double now) {
        if (shields_.empty()) return dmg;
        std::stable_sort(shields_.begin(), shields_.end(), [](const ShieldUp& a, const ShieldUp& b) { return a.until < b.until; });
        for (auto& sh : shields_) {
            if (now >= sh.until || sh.amount <= 0) continue;
            const double take = std::min(sh.amount, dmg);
            sh.amount -= take;
            res_.shielded += take;
            if (tf_ && sh.giver >= 0) creditCare(sh.giver, take);  // what it stopped
            dmg -= take;
            if (dmg <= 0) break;
        }
        shields_.erase(std::remove_if(shields_.begin(), shields_.end(),
                                      [&](const ShieldUp& sh) { return now >= sh.until || sh.amount <= 1e-9; }),
                       shields_.end());
        return dmg;
    }
    // src: a proc whose new shield replaces its old one instead of stacking (trig_shield_refresh).
    void addShield(double amount, double duration, char slot, const void* src = nullptr) {
        if (dead_ || amount <= 0 || duration <= 0) return;
        // Mayhem balance, and Spirit Visage: "Heals and Shields on you are increased by 25%" (game text), so every
        // shield you get (your own, augments', allies') grows with healing_received too.
        amount *= ch_.mayhemShielding * (1.0 + FX("healing_received"));
        if (tf_) amount *= rules_.team5Pace;  // 5v5 pace (Rules::team5Pace)
        if (t_ < reaveUntil_) amount *= 1.0 - reaveCut_;  // 5v5: an enemy's Serpent's Fang
        if (src) shields_.erase(std::remove_if(shields_.begin(), shields_.end(), [src](const ShieldUp& sh) { return sh.src == src; }),
                                shields_.end());
        shields_.push_back({amount, t_ + duration, src, shieldGiver_});
        stackEvent(OnShield);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "shield"; ev.amount = amount; ev.slot = slot; ev.lock = duration;
            record(ev);
        }
        lastSelfAt_ = -1;
        recordSelf(t_);
    }
    void lifeline(double now) {
        if (lifelineUsed_ || lifelines_.empty() || now < lifelineReadyAt_) return;
        double best = 0, dur = 0, vamp = 0;
        for (const Bag* f : lifelines_) {
            if (myHp_ >= get(*f, "lifeline_threshold") * maxHp_) continue;
            double amt = get(*f, "lifeline_flat") + get(*f, "lifeline_bonus_hp") * bonusHp_ + get(*f, "lifeline_bonus_ad") * bonusAd_ +
                         get(*f, "lifeline_max_hp") * maxHp_ + (ch_.resource == 1 ? get(*f, "lifeline_max_mana") * maxMana_ : 0.0);
            if (ranged_ && get(*f, "shield_ranged") > 0) amt *= get(*f, "shield_ranged");
            if (get(*f, "lifeline_magic") > 0) amt *= magicShare_;  // stops magic damage only
            if (amt > best) { best = amt; dur = get(*f, "lifeline_duration"); vamp = get(*f, "lifeline_omnivamp"); }
        }
        if (best <= 0) return;
        lifelineUsed_ = true;
        omnivamp_ += vamp;  // Maw's Lifeline: Omnivamp until the end of combat (the fight)
        const double keep = t_;
        t_ = now;
        addShield(best, dur, 'I');
        t_ = keep;
    }

    // A heal or shield your ability or item makes, counted in full whoever it lands on: what a support's
    // Heal and Shield Power and haste buy for the team, which your own Health bar caps (Result::healShieldOut).
    // 5v5 (team engine): only what lands counts instead, the Health a heal fills and the damage a shield stops, on you
    // (careHeal / careShield) or a teammate (teamGive); a heal at full Health or a shield nobody hits is worth nothing.
    void produced(double amount, bool shield) {
        if (dead_ || amount <= 0 || tf_) return;
        res_.healShieldOut += amount * (shield ? ch_.mayhemShielding : ch_.mayhemHealing);
    }
    // produced() for a heal or shield that goes on an ally (Result::careAllies; outside a 5v5 it counts in full there too).
    void producedAlly(double amount, bool shield) {
        produced(amount, shield);
        if (!dead_ && amount > 0 && !tf_) res_.careAllies += amount * (shield ? ch_.mayhemShielding : ch_.mayhemHealing);
    }
    // Your own ability or item heal or shield on yourself (produced() counts it in full outside a 5v5).
    void careHeal(double amount) {
        careing_ = true;
        heal(amount);
        careing_ = false;
    }
    // careHeal, or in a 5v5 restored over `over` seconds (an ability's heal_duration) a tick at a time.
    void careHealOver(double amount, double over) {
        if (tf_ && over > 0 && !dead_ && amount > 0) hots_.push_back({amount / over, t_ + over, slot_});
        else careHeal(amount);
    }
    void careShield(double amount, double duration, char slot, const void* src = nullptr) {
        shieldGiver_ = tf_ ? slot_ : -2;
        addShield(amount, duration, slot, src);
        shieldGiver_ = -2;
    }
    // A heal or shield you put on an ally (an ability whose text names allies, or a support item's active), and
    // what the support items do with it (item bin 16.23 + client tooltips):
    // - Moonstone Renewer's Starlit Grace chains it to another ally: 30% of a heal, 35% of a shield (ally_chain_*).
    // - Echoes of Helia's Soul Siphon: 30% of your pre-mitigation damage to champions is stored as Soul Charges
    //   (80 + 10 per level at most); healing or shielding an ally spends them all to heal that ally, from 10.
    // - Ardent Censer's Sanctify: you and that ally get 25% attack speed and 20 magic on-hit for 6 s (only your
    //   half counts here; the ally's damage isn't simulated).
    // Allies aren't simulated, but a Mayhem team always has four, so these count whatever team_size says (like
    // produced() for an ability's heal).
    // cut: the Howling Abyss cut on ally heals (allyHealMult) is already in the amount (Peppermint).
    void allyCare(double amount, bool shield, bool cut = false) {
        if (dead_ || amount <= 0) return;
        // Outside a 5v5 there are no real teammates: what you put on an ally counts in full, after Mayhem's modifiers and
        // the Howling Abyss cut on ally heals, as teamGive gives it in a 5v5 (there: teamGive, creditCare).
        if (!tf_) res_.careAllies += amount * (shield ? ch_.mayhemShielding : ch_.mayhemHealing * (cut ? 1.0 : rules_.allyHealMult));
        // Enchanting Butterflies: each heal or shield on an ally gathers one, up to butterfly_max.
        if (FX("butterfly_max") > 0) butterflies_ = std::min(butterflies_ + 1, static_cast<int>(FX("butterfly_max")));
        const double chain = get(fx_, shield ? "ally_chain_shield" : "ally_chain_heal");
        if (tf_) {  // 5v5: the support items act on the real teammates (careTo_: the one it landed on)
            const int to = careTo_;
            if (chain > 0) {
                const int next = teamPick(800, true, to, true);
                if (next >= 0) teamGive(next, amount * chain, shield, 2.5);
            }
            if (FX("soul_rate") > 0 && soul_ >= FX("soul_min") && to >= 0)
                teamGive(to, soul_ * FXOR("soul_conversion", 1.0) * hsp_, false, 0);
            if (FX("censer_duration") > 0 && to >= 0)
                teamBuffTo(to, "censer", FX("censer_duration"), 0, 0, FX("censer_as"), 0, FX("censer_onhit"), 0, 0);
            if (FX("rapids_duration") > 0) {
                if (to >= 0) teamBuffTo(to, "rapids", FX("rapids_duration"), 0, FX("rapids_ap"), 0, FX("rapids_ah"), 0, 0, 0);
                teamBuffTo(slot_, "rapids", FX("rapids_duration"), 0, FX("rapids_ap"), 0, FX("rapids_ah"), 0, 0, 0);
            }
        }
        if (chain > 0) producedAlly(amount * chain * (shield ? 1.0 : rules_.allyHealMult), shield);
        if (FX("soul_rate") > 0 && soul_ >= FX("soul_min")) {
            producedAlly(soul_ * FXOR("soul_conversion", 1.0) * hsp_ * rules_.allyHealMult, false);
            soul_ = 0;
        }
        if (FX("censer_duration") > 0) {
            if (t_ >= censerUntil_) { tempAs_ += FX("censer_as"); updateAs(); }
            censerUntil_ = t_ + FX("censer_duration");
            allyBuff("censer", 1, FX("censer_duration"), 0, 0, FX("censer_as"), 0, FX("censer_onhit"), 0);
        }
        // Staff of Flowing Water's Rapids: that ally (and you, not counted here) gain AP and ability haste.
        if (FX("rapids_duration") > 0)
            allyBuff("rapids", 1, FX("rapids_duration"), 0, FX("rapids_ap"), 0, FX("rapids_ah"), 0, 0);
    }
    // Damage your allies gain from a buff you give them: `allies` of them (0: those next to you) get these stats for
    // dur seconds (Result::allyGain, sized by Rules::ally). Repeats under one key don't overlap: a refresh adds only
    // the time past the buff already running (Ardent's Sanctify, Flowing Water's Rapids).
    void allyBuff(const char* key, double allies, double dur, double ad, double ap, double as, double ah, double onhit, double amp) {
        const auto& r = rules_.ally;
        if (dead_ || dur <= 0 || r.nearby <= 0) return;
        const double n = allies > 0 ? std::min(allies, r.nearby) : r.nearby;
        double& until = allyBuffUntil_[key];
        const double added = t_ + dur - std::max(t_, until);
        until = std::max(until, t_ + dur);
        if (added <= 0) return;
        const double perSec = ad * r.perAd + ap * r.perAp + as * r.perAs + ah * r.perAh + onhit * r.perOnhit + amp * r.dps;
        res_.allyGain += n * added * perSec;
    }
    void expireCenser() {
        if (censerUntil_ < 0 || t_ < censerUntil_) return;
        censerUntil_ = -1;
        tempAs_ -= FX("censer_as");
        updateAs();
    }
    // Circle of Death: your own healing and health regen (overheal included: regen at full Health counts, Nico in game
    // 2026-12-03; heals you put on allies don't, Nico 2026-12-04) hurt the nearest enemy champion within 1000 units for
    // 70% of the value (not the healing that damage brings back).
    void healToDamage(double amount) {
        if (FX("heal_to_damage") <= 0 || converting_ || dead_ || amount <= 0) return;
        converting_ = true;
        const int n = nearestAlive(me_);
        if (n >= 0 && distTo(enemies_[static_cast<size_t>(n)]) <= 1000)
            deal(&enemies_[static_cast<size_t>(n)], amount * FX("heal_to_damage"), DamageType::Magic, SrcItems);
        converting_ = false;
    }
    // Spirit Visage's Boundless Vitality raises the life steal and omnivamp STATS instead of their healing (known
    // League bug, wiki; real games: with it the timelines' lifesteal is the items' x1.25, 394 readings 16.1-16.23).
    // Heals that scale with life steal (Ambessa R) so get it twice: 1.25 x 1.25.
    double vampStat() const { return 1.0 + FX("healing_received"); }
    // vampHeal: life steal / omnivamp healing, already raised through the stat (vampStat), so not by Spirit Visage again.
    // Returns the part of the (received) heal that found no missing Health.
    // heal(amount, vampHeal, false): the amount only counts as healing you do (Circle of Death), your Health stays (the
    // regen of an attached Yuumi, who sits untargetable at full Health while her Health here stands for her ally's fight).
    double heal(double amount, bool vampHeal = false, bool toHealth = true) {
        if (dead_ || amount <= 0) return 0.0;
        amount *= (vampHeal ? 1.0 : 1.0 + FX("healing_received")) * ch_.mayhemHealing * (1.0 + buffHealAmp_);  // Spirit Visage, Mayhem balance
        if (sc_.onFire) amount *= 1.0 - rules_.fireHeal;
        if (tf_) amount *= rules_.team5Pace;  // 5v5 pace (Rules::team5Pace)
        // Grievous Wounds: an enemy whose build applies it and who can reach you cuts your healing by 40%.
        // The rest of their team (not in a small fight) applies it too, when one of them carries it.
        for (const auto& e : enemies_)
            if (e.alive && (e.antiHeal || teamAntiHeal_) && distTo(e) <= e.reach + 2 * rules_.hitbox) { amount *= 1.0 - rules_.grievous; break; }
        const double got = toHealth ? std::min(maxHp_, myHp_ + amount) - myHp_ : 0.0;
        myHp_ += got;
        res_.healed += got;
        if (careing_ && tf_) res_.healShieldOut += got;  // 5v5: only the missing Health it filled
        healToDamage(amount);
        if (trace_ && got > 0) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "heal"; ev.amount = got; ev.total = res_.healed;
            record(ev);
        }
        return std::max(0.0, amount - got);
    }
    // Bloodthirster's Ichorshield: overheal from life steal tops up one lasting shield, up to overhealCap_.
    double overhealCap_ = 0;
    void ichor(double over) {
        if (dead_ || over <= 0 || overhealCap_ <= 0) return;
        double have = 0;
        for (const auto& sh : shields_)
            if (sh.src == &overhealCap_ && t_ < sh.until) have += sh.amount;
        const double add = std::min(over * ch_.mayhemShielding, overhealCap_ - have);
        if (add <= 1e-9) return;
        if (have <= 0) stackEvent(OnShield);  // a new shield, not each top-up
        shields_.erase(std::remove_if(shields_.begin(), shields_.end(), [&](const ShieldUp& sh) { return sh.src == &overhealCap_; }),
                       shields_.end());
        shields_.push_back({have + add, 1e9, &overhealCap_});
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "shield"; ev.amount = add; ev.slot = 'I'; ev.lock = 0;
            record(ev);
        }
    }

    // Your ability's crowd control on an enemy: stopped (stun, knockup, charm, fear...),
    // held in place (root), slowed, or silenced (shown only).
    // Combo Breaker: an immobilize that lands outside a chain shortens by the stacks it finds, then adds one.
    double comboBreaker(int& stacks, double& until, bool chained, double duration, bool knockup) const {
        if (t_ >= until) stacks = 0;
        if (!knockup) duration *= detmath::powi(1.0 - rules_.comboTenacity, stacks);
        if (!chained) { ++stacks; until = t_ + rules_.comboDuration; }
        return duration;
    }
    // Combo Breaker's break-free on an enemy: an immobilize to `until` that pushes it past the limit ends there, with
    // everything holding it, and it is immune to crowd control for a while.
    double breakFree(Enemy& e, double until) {
        const double at = rules_.comboCleanseAt(e.held, t_, until);
        if (at < until) {  // the crowd control already counted past the break-free didn't happen
            const double cutCc = std::max(0.0, e.ccUntil - at), cutRoot = std::max(0.0, e.rootUntil - at);
            res_.ccDealt -= cutCc + cutRoot;
            res_.ccHard -= cutCc + 0.75 * cutRoot;
            res_.ccScore -= cutCc + cutRoot;
            e.ccUntil = std::min(e.ccUntil, at); e.rootUntil = std::min(e.rootUntil, at);
            e.airborneUntil = std::min(e.airborneUntil, at); e.slowUntil = std::min(e.slowUntil, at);
            e.ccImmuneUntil = at + rules_.comboCleanseImmune;
        }
        return at;
    }
    // Crowd control you land, from an ability or a kit passive riding on one: applied, then the immobilize event
    // (Cruelty, Courage of the Colossus, Impassable, Soul Eater, Imperial Mandate) when it holds the enemy in place.
    void landCc(Enemy* e, const std::string& cc, double dur, double slow) {
        applyCc(*e, cc, dur, slow);
        if (cc.empty() || cc == "slow" || cc == "silence") return;
        trigger(OnImmobilize, e);
        if (FX("immob_vuln") > 0) {  // Imperial Mandate's Command: 7% Vulnerable for 4 s
            const double vdur = FX("immob_vuln_duration");
            // Your allies' damage on it too, spread over the enemies standing like your resist cuts.
            int standing = 0;
            for (const auto& o : enemies_) standing += o.alive ? 1 : 0;
            const double was = std::max(t_, e->vulnUntil), added = t_ + vdur - was;
            if (added > 0 && standing > 0)
                res_.allyGain += rules_.ally.nearby * rules_.ally.dps * FX("immob_vuln") * added / standing;
            e->vulnUntil = t_ + vdur;
            e->vulnAmp = FX("immob_vuln");
        }
    }
    // Mark of the Storm: marks on one enemy (6 s each); mark_stun_marks of them stun it for mark_stun seconds, or
    // mark_stun_again within mark_window of its last such stun. True when it stunned.
    bool markStorm(Enemy* e, int marks) {
        if (t_ - e->stormAt > FX("mark_window")) e->storm = 0;
        e->stormAt = t_;
        bool stunned = false;
        const int need = std::max(1, static_cast<int>(FX("mark_stun_marks")));
        for (e->storm += marks; e->storm >= need && e->alive; e->storm -= need) {
            const bool again = t_ - e->stormStunAt < FX("mark_window");
            e->stormStunAt = t_;
            landCc(e, "stun", again ? FX("mark_stun_again") : FX("mark_stun"), 0.0);
            stunned = true;
        }
        return stunned;
    }
    void applyCc(Enemy& e, const Ability& a) { applyCc(e, a.cc, a.ccDuration, a.ccSlow); }
    void applyCc(Enemy& e, const std::string& cc, double dur, double slow) {
        if (tf_ && !cc.empty()) teamCc(e, cc, dur, slow);
        if (t_ < e.ccImmuneUntil) return;  // broke free (Combo Breaker): immune for now
        const bool immobilize = !cc.empty() && cc != "slow" && cc != "silence";
        if (immobilize) dur = comboBreaker(e.combo, e.comboUntil, t_ < std::max(e.ccUntil, e.rootUntil), dur, cc == "knockup");
        const double until = immobilize ? breakFree(e, t_ + dur) : t_ + dur;
        double& held = cc == "slow" ? e.slowUntil : cc == "root" ? e.rootUntil : cc == "silence" ? e.silenceUntil : e.ccUntil;
        const double added = std::max(0.0, until - std::max(t_, held));
        res_.ccDealt += added;
        res_.ccHard += added * (cc == "slow" ? slowStrength(e, slow) : cc == "root" ? 0.75 : cc == "silence" ? 0.5 : 1.0);
        res_.ccScore += added * (cc == "slow" ? kCcScoreSlow : 1.0);
        // Only the strongest slow counts while several overlap.
        if (cc == "slow") e.slow = t_ < held ? std::max(e.slow, slow) : slow;
        held = std::max(held, until);
        if (cc == "knockup") e.airborneUntil = std::max(e.airborneUntil, until);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "ecc"; ev.target = e.uid; ev.text = cc; ev.amount = until; ev.total = res_.ccDealt;
            record(ev);
        }
    }
    // A slow's strength for the weighted crowd control count: its share, plus Ice Cold's flat part of the enemy's speed.
    double slowStrength(const Enemy& e, double amount) const {
        return std::min(1.0, amount + slowFlat_ / std::max(1.0, e.moveSpeed));
    }
    // A slow from an item (Rylai's Crystal Scepter's Rimefrost: damaging abilities slow 30% for 1 s).
    void slowEnemy(Enemy& e, double amount, double duration) {
        if (!e.alive || duration <= 0 || amount <= 0) return;
        if (tf_) teamCc(e, "slow", duration, amount);
        if (t_ < e.ccImmuneUntil) return;
        const double until = t_ + duration;
        const double added = std::max(0.0, until - std::max(t_, e.slowUntil));
        res_.ccDealt += added;
        res_.ccHard += added * slowStrength(e, amount);
        res_.ccScore += added * kCcScoreSlow;
        e.slow = t_ < e.slowUntil ? std::max(e.slow, amount) : amount;
        e.slowUntil = std::max(e.slowUntil, until);
    }
    // A root from an item or augment: the enemy can't move but still attacks and casts (counted as 0.75 hard CC,
    // like an ability's root).
    void rootEnemy(Enemy& e, double duration) {
        if (!e.alive || duration <= 0) return;
        if (tf_) teamCc(e, "root", duration, 0);
        if (t_ < e.ccImmuneUntil) return;
        duration = comboBreaker(e.combo, e.comboUntil, t_ < std::max(e.ccUntil, e.rootUntil), duration, false);
        duration = breakFree(e, t_ + duration) - t_;
        const double added = std::max(0.0, t_ + duration - std::max(t_, e.rootUntil));
        res_.ccDealt += added;
        res_.ccHard += added * 0.75;
        res_.ccScore += added;
        e.rootUntil = std::max(e.rootUntil, t_ + duration);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "ecc"; ev.target = e.uid; ev.text = "root"; ev.amount = e.rootUntil; ev.total = res_.ccDealt;
            record(ev);
        }
    }
    // Crowd control from an item or augment: the enemy can't act for a while.
    void ccEnemy(Enemy& e, double duration, const char* kind) {
        if (!e.alive || duration <= 0) return;
        if (tf_) teamCc(e, kind, duration, 0);
        if (t_ < e.ccImmuneUntil) return;
        duration = comboBreaker(e.combo, e.comboUntil, t_ < std::max(e.ccUntil, e.rootUntil), duration, false);
        duration = breakFree(e, t_ + duration) - t_;
        const double added = std::max(0.0, t_ + duration - std::max(t_, e.ccUntil));
        res_.ccDealt += added;
        res_.ccHard += added;
        res_.ccScore += added;
        e.ccUntil = std::max(e.ccUntil, t_ + duration);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "ecc"; ev.target = e.uid; ev.text = kind; ev.amount = t_ + duration; ev.total = res_.ccDealt;
            record(ev);
        }
    }
    bool executeHit_ = false;
    double stealthReady_ = 0;  // Nightstalking: when a takedown can turn you invisible again
    double spellShieldAt_ = 0, abilityCleaveAt_ = 0;  // Veil of Warding, Upgrade Ravenous Hydra: when each is back
    double riseUntil_ = -1, riseSaved_ = 0;  // RISE: a recast is up until then; the ultimate's own cooldown meanwhile
    int riseCount_ = 0;                      // recasts granted since the ultimate's last first cast
    const Bag* mercy_ = nullptr;  // Mercy's Strike: armed by the bound cast, spent by the next attack
    Source killSrc_ = SrcItems;  // what dealt the last killing blow (RISE)
    bool castingR_ = false, riseCast_ = false;  // the ultimate is being cast; that cast is a RISE recast
    double ccLeft_ = 0;  // share of a stopped enemy's damage that still lands (the champions it stands in for)

    // What a takedown (your kill or an assist) sets off, in three parts so a kill keeps its order: takedown stacks
    // and triggers and Death's Dance's cleanse; Endless Hunger's Feast, Voracity and Axiom Arc's refund; Spiritual
    // Purification's blast around the fallen enemy.
    void takedownTriggers() {
        stackEvent(OnKill);
        trigger(OnKill, nullptr);
        // Nightstalking: a takedown turns you invisible (takedown_stealth seconds, its own cooldown), which re-arms
        // passives that need you unseen (Kha'Zix Unseen Threat).
        if (FX("takedown_stealth") > 0 && t_ >= stealthReady_) {
            stealthReady_ = t_ + FX("takedown_stealth_cd");
            for (size_t i = 0; i < ch_.passives.size() && i < passiveState_.size(); ++i)
                if (ch_.passives[i].unseen) {
                    passiveState_[i].readyAt = std::min(passiveState_[i].readyAt, t_);
                    passiveState_[i].targetReady.clear();
                }
        }
        if (danceOn_ && dieAt_ > t_) {  // Totentanz: the takedown saves you
            danceOn_ = false;
            dieAt_ = -1;
            invulnUntil_ = deadUntil_ = t_;
            heal(amountOf(fx_, "dance_heal_", nullptr));
        }
        delayed_.clear();  // Death's Dance: a takedown cleanses the damage still stored
    }
    void takedownCooldowns() {
        // Feast (Endless Hunger): a takedown gives takedown_omnivamp for takedown_omnivamp_duration seconds; an assist the
        // allies finish within 3 s of your hit counts (allyHits), the item's TakedownWindow.
        if (FX("takedown_omnivamp") > 0) takedownVampUntil_ = t_ + FXOR("takedown_omnivamp_duration", 8);
        // Voracity: a takedown cuts the current cooldown of every ability by takedown_cdr seconds (League wiki:
        // "Katarina's abilities").
        if (get(ch_.kitEffects, "takedown_cdr") > 0)
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (readyAt_[i] > t_ && readyAt_[i] < 1e17) readyAt_[i] = std::max(t_, readyAt_[i] - get(ch_.kitEffects, "takedown_cdr"));
        // Axiom Arc (Flux): a takedown refunds part of the ultimate's total cooldown (10% + 0.25% per Lethality, 26.9).
        if (FX("kill_refund_r") > 0)
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (ch_.abilities[i].slot == 'R' && readyAt_[i] > t_ && readyAt_[i] < 1e17)
                    readyAt_[i] = std::max(t_, readyAt_[i] - (FX("kill_refund_r") + FX("kill_refund_r_lethality") * lethality_) *
                                                             cooldownOf(ch_.abilities[i]));
    }
    // Rite of Ascension: a champion takedown (kill or assist, client text) leaves an Essence; attacking it resets
    // your basic abilities.
    void essenceReset() {
        if (FX("kill_reset_basics") > 0)
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (ch_.abilities[i].slot != 'R' && readyAt_[i] < 1e17)
                    readyAt_[i] = std::min(readyAt_[i], t_ + FX("kill_reset_basics"));
    }
    void takedownBlast(Vec at) {
        // Spiritual Purification: a takedown blasts nearby enemies for a share of their current Health.
        if (FX("kill_blast_cur_hp") > 0)
            for (Enemy* o : near(at, FXOR("kill_blast_radius", 500)))
                deal(o, FX("kill_blast_cur_hp") * o->hp, DamageType::Magic, SrcItems);
        // Hollow Radiance's Desolate: a champion takedown deals desolate_mult x Immolate's damage a second (magic)
        // to enemies around the fallen one.
        if (FX("desolate_mult") > 0 && auraDps_ > 0)
            for (Enemy* o : near(at, FXOR("desolate_radius", 500)))
                deal(o, FX("desolate_mult") * auraDps_, DamageType::Magic, SrcItems);
    }

    // mine: your kill; else an enemy an ally finished soon after your hit (allyHits), an assist.
    void onKill(Enemy* target, bool mine = true) {
        if (mine) ++res_.kills;
        else ++res_.assists;
        target->alive = false;
        target->nails = 0;
        target->respawnAt = tf_ ? 1e18 : t_ + sc_.retargetDelay;  // 5v5: the fallen stay down this fight
        if (!tf_ && rules_.lifeLull > 0 && rules_.realistic >= 0.5 && !sc_.fixedTarget) {
            // The fight is over when no enemy stands: the next one comes after a lull (Rules::lifeLull).
            // A fight runs about fight_mean seconds of combat; a kill after that, with no enemy left standing, ends it.
            bool others = false;
            for (const auto& o : enemies_) others = others || (&o != target && o.alive);
            if (!others && t_ >= lullFightEnd_) {
                double u = lullRng_.uniform();
                while (u <= 1e-12) u = lullRng_.uniform();
                target->respawnAt -= rules_.lifeLull * detmath::log(u);
                u = lullRng_.uniform();
                while (u <= 1e-12) u = lullRng_.uniform();
                lullFightEnd_ = target->respawnAt - sc_.fightMean * detmath::log(u);
            }
        }
        // How many takedowns this kill counts as (Rules::takedownPerKill; 1 without it, and for an assist).
        // 5v5: one, the assists are real.
        int takedowns = 1;
        if (const auto it = rules_.takedownPerKill.find(ch_.championId); mine && !tf_ && it != rules_.takedownPerKill.end()) {
            const double r = it->second;
            takedowns = static_cast<int>(r);
            if (rng_.uniform() < r - takedowns) ++takedowns;
        }
        takedownAt_ = target->pos;
        if (takedowns > 0) takedownTriggers();
        for (auto& b : buffs_)  // a buff that lasts until its hunt ends (Briar R): the takedown ends it
            if (get(b.second->buffStats, "until_kill") > 0) b.first = std::min(b.first, t_);
        kitOnKill(*target);
        if (takedowns > 0) takedownCooldowns();
        if (takedowns > 0)
            for (const Ability& a : ch_.abilities)
                if (a.takedownCast && t_ >= takedownCastReady_) {
                    takedownCastReady_ = t_ + cooldownOf(a);
                    if (a.slot == 'R') ultEvent(t_);
                }
        essenceReset();
        // RISE: killing a champion with the ultimate itself (its killing blow; game text "use it to kill") gives the
        // ultimate a recast for 5 s (up to 2 from one cast), each recast 25% stronger than the cast before. The recast
        // leaves the ultimate's cooldown as it was. Assists and kills by other damage don't count.
        if (FX("rise_recasts") > 0 && riseUntil_ < 0 && riseCount_ < FX("rise_recasts") && mine && killSrc_ == SrcR)
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (ch_.abilities[i].slot == 'R' && readyAt_[i] < 1e17) {
                    if (!castingR_) { riseSaved_ = readyAt_[i]; readyAt_[i] = t_; }  // mid-cast: set when the cast ends
                    riseUntil_ = t_ + FXOR("rise_duration", 5);
                    ++riseCount_;
                    break;
                }
        const Vec at = target->pos;
        if (takedowns > 0) takedownBlast(at);
        // The takedowns beyond the kill: enemies your allies finish after you hit them.
        for (int k = 1; k < takedowns && !dead_; ++k) {
            takedownTriggers();
            takedownCooldowns();
            takedownBlast(at);
        }
        if (hasPrimary()) return;
        primary_ = nearestAlive(me_);
        recordFocus();
    }

    // Allies' damage on the enemies in your fight (ally_damage): the nearby reference allies' damage per second, spread
    // evenly over the enemies that can be hit. An enemy they finish within 3 s of your last hit is your takedown, the window
    // the game's takedown effects state (Death's Dance, Hexoptics, Weapon of Destiny, Totentanz: "damaged within 3
    // seconds"): takedown effects (Voracity, Viego's possession, takedown augments) go off; one you never touched just falls.
    void allyHits(double now, double dt) {
        // Off for fight dummies and in the Simple mode (realistic 0: the plain calculation).
        // 5v5: off, the allies are real and their kills give real assists (TeamFight::died).
        if (tf_ || sc_.allyDamage <= 0 || sc_.fixedTarget || rules_.realistic < 0.5 || now <= engageAt_ || dead_) return;
        std::vector<Enemy*> up;
        for (auto& e : enemies_)
            if (e.alive && canHit(e, now)) up.push_back(&e);
        if (up.empty()) return;
        const double each = sc_.allyDamage * rules_.ally.dps * rules_.ally.nearby * dt / static_cast<double>(up.size());
        for (Enemy* e : up) {
            e->hp -= each;
            if (e->hp > 0) continue;
            if (e->myHitAt >= 0 && now - e->myHitAt <= 3.0) {
                onKill(e, false);
                if (possessPending_) possess(std::exchange(possessPending_, nullptr));  // Viego takes the soul at once
            } else {
                e->alive = false;
                e->nails = 0;
                e->respawnAt = now + sc_.retargetDelay;
                if (!hasPrimary()) { primary_ = nearestAlive(me_); recordFocus(); }
            }
        }
    }
    // Other living enemies within radius of a point, nearest first.
    // Enemies an area at `at` reaches (not the untargetable: no area can hit them).
    std::vector<Enemy*> near(Vec at, double radius, const Enemy* skip = nullptr) {
        std::vector<std::pair<double, Enemy*>> found;
        for (auto& e : enemies_) {
            if (!canHit(e, t_) || &e == skip) continue;
            const double d = len(e.pos - at);
            if (d <= radius + rules_.hitbox) found.push_back({d, &e});
        }
        std::stable_sort(found.begin(), found.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
        std::vector<Enemy*> out;
        for (auto& f : found) out.push_back(f.second);
        return out;
    }

    // Item effects Vulnerability can crit, each on its own cooldown (FxNone: augment damage, or a
    // hit that rolled its own crit: Dual Wield, Typhoon and Runaan's bolts).
    enum ItemFx : int { FxNone = 0, FxOnHitMagic, FxOnHitPhys, FxKraken, FxStorm, FxHeartsteel, FxEclipse,
                        FxSpellblade, FxCleave, FxBurn, FxProc, FxDrain, FxAura, FxActive, FxCount };
    std::array<double, FxCount> vulnReady_{};
    bool dynamicResists_ = false;
    double slowFlat_ = 0;  // Ice Cold: Move Speed your slows take off on top of their share
    // Item damage modifiers that depend on the target or the moment.
    double itemDamageMult(const Enemy& e, DamageType type, Source src, bool basic) const {
        double m = 1.0;
        // Ramping amps (Riftmaker's Void Corruption, Liandry's Suffering): +x per full second in combat, to a cap.
        const double inCombat = firstHitAt_ >= 0 ? std::floor(t_ - firstHitAt_) : 0.0;
        for (const Bag* b : rampBags_) m *= 1.0 + std::min(get(*b, "ramp_amp_max"), get(*b, "ramp_amp_per_s") * inCombat);
        // Lord Dominik's Giant Slayer: more damage the more bonus Health the target has (1% per 100, 15% at 1500).
        if (FX("giant_slayer_max") > 0 && e.bonusHp > 0)
            m *= 1.0 + FX("giant_slayer_max") * std::min(1.0, e.bonusHp / FXOR("giant_slayer_hp", 1500));
        // Shadowflame's Cinderbloom: magic and true damage crit targets below 40% Health for 20%, scaled by your
        // critical damage modifiers (Infinity Edge: 26%).
        if (type != DamageType::Physical && FX("low_hp_amp") > 0 && e.hp < FXOR("low_hp_amp_threshold", 0.4) * e.maxHp)
            m *= 1.0 + FX("low_hp_amp") * (1.0 + critDamage_);
        // Horizon Focus' Hypershot: more damage to a target your ability hit from far away.
        if (t_ < e.hypershotUntil) m *= 1.0 + FX("hypershot_amp");
        // Hexoptics C44's Magnification: basic damage grows with the distance to the target (edge to edge).
        if (basic && FX("dist_amp_max") > 0)
            m *= 1.0 + FX("dist_amp_max") * std::clamp((distTo(e) - 2 * rules_.hitbox) / FXOR("dist_amp_range", 500), 0.0, 1.0);
        (void)src;
        return m;
    }
    // A recast refreshes the debuff (the game doesn't stack the same ability's curse).
    void applyDebuff(Enemy& e, const Ability& a) {
        e.debuffUntil = t_ + a.debuffDuration;
        e.debuffMr = a.debuffMr; e.debuffArmor = a.debuffArmor; e.debuffAmp = a.debuffAmp; e.debuffAmpTrue = a.debuffAmpTrue;
        e.debuffStart = t_; e.debuffUpfront = a.debuffUpfront; e.debuffRamp = a.debuffRamp;
        e.debuffArmorFlat = a.debuffArmorFlat; e.debuffMrFlat = a.debuffMrFlat;
        e.debuffAsCut = a.debuffAsCut; e.debuffWeak = a.debuffWeak;
    }
    double deal(Enemy* target, double raw, DamageType type, Source src, bool physicalAttack = false, int itemFx = FxNone) {
        if (!target || !target->alive || raw <= 0) return 0.0;
        if (t_ < target->invulnUntil) return 0.0;  // invulnerable or in stasis: no damage of any kind (League wiki)
        if (repeatType_) type = *repeatType_;  // Dusk and Dawn's repeat on-hit, below
        // Enchanting Butterflies: with all of them gathered, damaging an enemy fires them all at it (the first at
        // full damage, the rest at butterfly_repeat).
        if (butterflies_ > 0 && butterflies_ >= static_cast<int>(FX("butterfly_max"))) {
            const int n = std::exchange(butterflies_, 0);
            deal(target, amountOf(fx_, "butterfly_", nullptr) * (1.0 + (n - 1) * FXOR("butterfly_repeat", 1.0)), DamageType::Magic, SrcItems);
            if (!target->alive) return 0.0;
        }
        if (firstHitAt_ < 0) firstHitAt_ = t_;
        // Hellbent's Revivemaxxing: striking a champion with an attack or an ability adds a stack (one per cast).
        if (FX("revive_stacks") > 0 && (src == SrcAttack || (src >= SrcQ && src <= SrcR)) &&
            (src == SrcAttack || castId_ != hellCast_)) {
            if (src != SrcAttack) hellCast_ = castId_;
            if (t_ - hellAt_ > FX("revive_stack_time")) hellN_ = 0;
            hellN_ = std::min(hellN_ + 1, static_cast<int>(FX("revive_stacks")));
            hellAt_ = t_;
        }
        if (src == SrcItems) {
            raw *= itemAmp_;  // Forged By The Master
            // Vulnerability: an item effect can crit once per SpellIDCD seconds (expected crit).
            if (itemCrit_ > 0 && itemFx != FxNone && t_ >= vulnReady_[static_cast<size_t>(itemFx)]) {
                raw *= 1.0 + crit_ * (itemCrit_ - 1.0);
                vulnReady_[static_cast<size_t>(itemFx)] = t_ + vulnCd_;
            }
        }
        if (FX("low_target_amp") > 0 && target->hp < FX("low_target_below") * target->maxHp)
            raw *= 1.0 + FX("low_target_amp");  // Executioner: more damage to enemies below a Health share
        // Don't Blink: 1% more damage per 10 Move Speed you have over the target, uncapped (wiki; the game file has
        // only BonusDamagePerMSDifference). The target's speed counts your slows on it (Ice Cold's flat cut too).
        if (msDiffAmp_ > 0) {
            double theirs = target->moveSpeed > 0 ? target->moveSpeed : 345.0;
            if (t_ < target->slowUntil) {
                theirs *= 1.0 - target->slow;
                if (slowFlat_ > 0) {
                    theirs = std::max(0.0, theirs - slowFlat_);
                    if (theirs < 220) theirs = 110 + 0.5 * theirs;
                }
            }
            raw *= 1.0 + msDiffAmp_ * std::max(0.0, effMs() - theirs);
        }
        if (t_ < rWindowUntil_ && !rWindowTrue_) raw *= 1.0 + rWindowAmp_;  // Surge Field
        if (extAmp_ != 0) raw *= 1.0 + extAmp_;  // a teammate's damage buff (5v5)
        if (openAmp_ > 0 && t_ < firstHitAt_ + openFor_) raw *= 1.0 + openAmp_;  // First Strike
        if (zoneAmp_ > 0 && inZone()) raw *= 1.0 + zoneAmp_;  // Surge Field's missiles
        raw *= itemDamageMult(*target, type, src, physicalAttack);
        if (t_ < target->vulnUntil) raw *= 1.0 + target->vulnAmp;  // Imperial Mandate's Vulnerable mark
        if (FX("soul_rate") > 0)  // Echoes of Helia: Soul Charges from pre-mitigation damage, up to the cap
            soul_ = std::min(FX("soul_max"), soul_ + FX("soul_rate") * raw);
        if (dynamicResists_) {  // penetration and reduction that come and go (Terminus, Bloodletter's, Voltaic)
            target->physMult = physMultOf(*target);
            target->magicMult = magicMultOf(*target);
        }
        // Black Cleaver's Carve (League wiki): one stack per damage frame on a target. An attack and the on-hit
        // damage that comes with it add one, as do an ability cast's hits landing together; an attack after other
        // damage in the same frame adds its own. An attack's stack counts from the next hit on; a stack from any
        // other damage already cuts that hit's own Armor (known League bug, wiki, live 26.23).
        bool carve = false;
        if (type == DamageType::Physical && target->cleaver < 5 && FX("cleaver_shred") > 0 && (t_ != target->carveAt || physicalAttack || carveSeparate_)) {
            carve = true;
            target->carveAt = t_;
            if (!physicalAttack) {
                ++target->cleaver;
                target->physMult = physMultOf(*target);
            }
        }
        const double mult = t_ < target->debuffUntil ? debuffedMult(*target, type)
                            : type == DamageType::Physical ? target->physMult
                            : type == DamageType::Magic    ? target->magicMult
                                                           : target->trueMult;
        // Damage past the last of a target's Health is lost, except on the training dummy, which refills.
        const double dmg = sc_.fixedTarget ? raw * mult : std::min(target->hp, raw * mult);
        // A mark stores part of the (pre-mitigation, non-true) damage and pops it as physical damage.
        // Yone E stores damage after resists and pops it as true damage: raw * mult, undone by deal's true mult below.
        const double marked = t_ < target->markUntil && type != DamageType::True && !inMark_
                                  ? raw * target->markShare * (target->markPost ? mult : 1.0) : 0.0;
        double vamp = omnivamp_ + buffVamp_ + (physicalAttack ? lifesteal_ + FX("lifesteal_missing") * missingFrac() : 0.0) + (t_ < rVampUntil_ ? FX("r_omnivamp") : 0.0) +
                      (t_ < takedownVampUntil_ ? FX("takedown_omnivamp") : 0.0);
        if (type == DamageType::Physical) vamp += FX("physical_vamp");  // Elixir of Wrath: physical vamp
        if (!stacks_.empty()) vamp += fullStackVamp();
        for (const Bag* b : rampBags_)  // Riftmaker: omnivamp once Void Corruption is fully stacked
            if (firstHitAt_ >= 0 && get(*b, "ramp_amp_per_s") * std::floor(t_ - firstHitAt_) >= get(*b, "ramp_amp_max") - 1e-9)
                vamp += get(*b, "ramp_omnivamp");
        if (FX("vamp_missing") > 0)  // Ominous Pact: grows with missing Health, full at 30% Health
            vamp += FX("vamp_missing") * std::clamp((1.0 - myHp_ / maxHp_) / 0.7, 0.0, 1.0);
        if (overhealCap_ > 0 && physicalAttack && lifesteal_ > 0) {
            // Bloodthirster's Ichorshield: life steal's healing past full Health becomes a shield, up to a cap by level,
            // that lasts until it is broken. Life steal heals last, so other healing fills the Health bar first.
            const double ls = std::min(vamp, lifesteal_);
            heal(dmg * (vamp - ls) * vampStat(), true);
            ichor(heal(dmg * ls * vampStat(), true));
        } else {
            heal(dmg * vamp * vampStat(), true);
        }
        target->hp -= dmg;
        // Elixir of Sorcery: damaging a champion also deals tag_true true damage, once per tag_true_cd seconds per
        // champion (item text). The cooldown is set first, so the proc's own damage doesn't proc it again.
        if (FX("tag_true") > 0 && target->hp > 0 && t_ >= target->tagAt) {
            target->tagAt = t_ + FXOR("tag_true_cd", 5);
            deal(target, FX("tag_true"), DamageType::True, SrcItems);
        }
        if (dmg > 0) target->myHitAt = t_;
        if (carve && physicalAttack) {
            ++target->cleaver;
            target->physMult = physMultOf(*target);
        }
        // Bloodletter's Curse's Vile Decay: magic damage from your abilities stacks magic resist reduction on it
        // (the hit that adds a stack doesn't benefit from it).
        if (src >= SrcQ && src <= SrcR && FX("ability_slow") > 0)  // Rylai's Rimefrost
            slowEnemy(*target, FX("ability_slow"), FXOR("ability_slow_duration", 1));
        // Serylda's Grudge's Bitter Cold: ability damage slows an enemy at or below a share of its maximum Health.
        if (src >= SrcQ && src <= SrcR && FX("low_hp_slow") > 0 && target->hp > 0 &&
            target->hp <= FXOR("low_hp_slow_below", 0.5) * target->maxHp)
            slowEnemy(*target, FX("low_hp_slow"), FXOR("low_hp_slow_duration", 1));
        // Up to once per ability cast every 0.3 s (League wiki), so one cast's hits landing together add one stack;
        // damage over time keeps adding one a tick while it lasts.
        if (type == DamageType::Magic && FX("vile_shred") > 0 && (src == SrcQ || src == SrcW || src == SrcE || src == SrcR || src == SrcPassive) &&
            t_ - target->vileAt[src] >= FXOR("vile_rate", 0.3) - 1e-9) {
            const double dur = FXOR("vile_duration", 6);
            const int now = vileStacks(*target);
            if (target->vileDotUntil > t_) {  // a damage over time still ticking: keep its tick phase
                target->vileDotFrom += rules_.dotTick * std::floor((t_ - target->vileDotFrom) / rules_.dotTick + 1e-9);
            } else {
                target->vileDotFrom = target->vileDotUntil = -1;
            }
            target->vile = std::min(now + 1, static_cast<int>(FXOR("vile_max", 4)));
            target->vileAt[src] = t_;
            target->vileUntil = std::max(target->vileUntil, t_ + dur);
            if (vileDot_ > 0) {
                if (target->vileDotUntil <= t_) target->vileDotFrom = t_;
                target->vileDotUntil = std::max(target->vileDotUntil, t_ + vileDot_);
                target->vileUntil = std::max(target->vileUntil, target->vileDotUntil + dur);
            }
        }
        res_.bySource[src] += dmg;
        res_.byType[static_cast<size_t>(type)] += dmg;
        res_.totalDamage += dmg;
        if (res_.firstHit < 0) res_.firstHit = t_;
        if (t_ < res_.firstHit + kShortFight) res_.inShort += dmg;
        if (t_ < res_.firstHit + kLongFight) res_.inLong += dmg;
        const bool isPrimary = hasPrimary() && target == &P();
        if (isPrimary) res_.primaryDamage += dmg;
        const double execute = execute_;
        double executed = 0;
        if (execute > 0 && !sc_.fixedTarget && target->hp > 0 && target->hp < execute * target->maxHp) {
            executed = target->hp;
            res_.bySource[src] += target->hp;
            res_.byType[static_cast<size_t>(type)] += target->hp;
            res_.totalDamage += target->hp;
            if (t_ < res_.firstHit + kShortFight) res_.inShort += target->hp;
            if (t_ < res_.firstHit + kLongFight) res_.inLong += target->hp;
            if (isPrimary) res_.primaryDamage += target->hp;
            target->hp = 0;
        }
        // The training dummy never dies: like the game's practice dummy, its Health refills instead.
        if (sc_.fixedTarget && sc_.dummyHp < 1) target->hp = sc_.dummyHp * target->maxHp;  // held at a set share
        else if (sc_.fixedTarget && target->hp <= 0) target->hp = target->maxHp;
        // 5v5: the champion itself takes the hit (its shields, reductions and cheats); it fell only if that killed it.
        bool killed = target->hp <= 0;
        if (tf_) killed = teamHit(*target, raw, dmg + executed, type, physicalAttack, executed > 0);
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "damage"; ev.target = target->uid; ev.source = src;
            ev.text = type == DamageType::Physical ? "physical" : type == DamageType::Magic ? "magic" : "true";
            ev.amount = dmg + executed; ev.hp = target->hp; ev.maxHp = target->maxHp;
            record(ev);
            if (killed) {
                ev.kind = "kill"; ev.amount = 0;
                ev.flag = executed > 0 || executeHit_;  // an execute: the killing blow scaled with missing Health
                record(ev);
            }
        }
        const Vec at = target->pos;
        killSrc_ = src;  // RISE: the killing blow's source
        if (killed) onKill(target);
        // Dropkick: the executed champion explodes on the enemies around it.
        if (executed > 0 && FX("exec_blast_flat") > 0) {
            const double blast = amountOf(fx_, "exec_blast_", nullptr);
            for (Enemy* o : near(at, 300)) deal(o, blast, DamageType::Magic, SrcItems);
            heal(amountOf(fx_, "exec_heal_", nullptr) * hsp_);
        }
        if (marked > 0 && target->alive) {
            inMark_ = true;
            deal(target, marked, target->markType, target->markSrc);
            inMark_ = false;
        }
        // It's Killing Time (League wiki): the mark stores a share of the damage dealt to each enemy after mitigation;
        // when it ends (tickAuras) the store detonates as true damage. An enemy that dies first loses its store.
        if (rWindowTrue_ && t_ < rWindowUntil_) target->killStore = target->alive ? target->killStore + dmg * rWindowAmp_ : 0.0;
        // Glass Cannon: extra true damage on top.
        // Item and augment damage already carries Forged By The Master's amp, and the call adds it again: take it off once.
        if (trueExtra_ > 0 && type != DamageType::True && target->alive)
            deal(target, raw * trueExtra_ / (src == SrcItems ? itemAmp_ : 1.0), DamageType::True, src);
        // Amumu's Cursed Touch: cursed enemies take a share of the magic damage again as true damage.
        if (type == DamageType::Magic && target->alive && FX("magic_true_extra") > 0)
            deal(target, raw * mult / std::max(1e-9, t_ < target->debuffUntil ? debuffedMult(*target, DamageType::True) : target->trueMult) * FX("magic_true_extra"), DamageType::True, SrcPassive);
        return dmg;
    }

    // Dashes and blinks: move toward the target, up to the ability's reach, stopping
    // at your attack range (ranged champions keep some distance).
    void dashFor(const Geometry& g) {
        if (g.move == Move::None || !hasPrimary()) return;
        if (blinkDagger_ >= 0) {  // Shunpo onto a dagger: she lands by it
            const Vec to = daggers_[static_cast<size_t>(blinkDagger_)].pos;
            energizeMoved(len(to - me_));
            me_ = to;
            clampLane(me_);
            recordPositions(t_, true);
            return;
        }
        const Vec toT = P().pos - me_;
        const double d = len(toT);
        const double stopAt = attackRange_ >= 300 ? 0.8 * attackRange_ : 2 * rules_.hitbox;
        const double step = std::clamp(d - stopAt, 0.0, g.range > 0 ? g.range : 350.0);
        me_ = me_ + unit(toT) * step;
        energizeMoved(step);
        clampLane(me_);
        recordPositions(t_, true);
    }

    bool inside(const Geometry& g, Vec q, Vec origin, Vec dir, Vec center) const {
        const double hb = rules_.hitbox;
        const Vec rel = q - origin;
        switch (g.shape) {
            case Shape::Line: {
                const double along = dot(rel, dir);
                return along >= -hb && along <= g.range + hb && std::fabs(cross(dir, rel)) <= 0.5 * g.width + hb;
            }
            case Shape::Circle: return len(q - center) <= g.radius + hb;
            case Shape::Cone: {
                const double d = len(rel);
                if (d > g.range + hb) return false;
                if (d < hb) return true;
                const double off = detmath::acos(std::clamp(dot(rel * (1.0 / d), dir), -1.0, 1.0));
                return off <= 0.5 * g.angle * M_PI / 180.0 + detmath::atan(hb / d);
            }
            case Shape::Single: return false;
        }
        return false;
    }

    struct Shot {
        std::vector<Enemy*> hits;
        bool primaryHit = false;
        Vec aim;
        double flight = 0;
    };

    // Who an ability hits: where everyone will be when it lands, with enemies who
    // see a skillshot coming sidestepping it.
    Shot shoot(const Ability& a) {
        Shot s;
        const Geometry& g = a.geo;
        Enemy* tgt = hasPrimary() ? &P() : nullptr;
        if (!tgt) return s;
        if (g.selfBuff || g.shape == Shape::Single) {
            s.aim = tgt->pos;
            if (distTo(*tgt) <= needRange(a) + 1 && canTarget(*tgt, t_)) { s.hits.push_back(tgt); s.primaryHit = true; }
            return s;
        }
        if (g.shape == Shape::Circle && g.onSelf) {
            s.aim = me_;
            s.hits = near(me_, g.radius);
            for (Enemy* e : s.hits) s.primaryHit |= e == tgt;
            return s;
        }
        // Model aim_most: a skillshot goes toward whichever enemy's spot hits the most enemies (the focused one on a
        // tie), as players line up two or three; off, always toward the focused enemy. Counting draws no random numbers.
        const Enemy* aimAt = tgt;
        if (rules_.aimMost > 0 && !a.unitTargeted && (g.shape == Shape::Line || g.shape == Shape::Circle) &&
            enemies_.size() > 1) {
            int best = -1;
            for (const auto& c : enemies_) {
                if (!canHit(c, t_)) continue;
                const double fl = g.speed > 0 ? len(c.pos - me_) / g.speed : 0.0;
                const Vec ld = c.pos + c.vel * (fl * rules_.aimLead);
                const Vec dr = unit(ld - me_);
                Vec ctr = ld;
                if (g.shape == Shape::Circle && len(ctr - me_) > g.range) ctr = me_ + dr * g.range;
                int n = 0;
                for (const auto& e : enemies_)
                    if (canHit(e, t_) && inside(g, e.pos + e.vel * fl, me_, dr, ctr)) ++n;
                if (n > best || (n == best && &c == tgt)) { best = n; aimAt = &c; }
            }
        }
        double flight = g.speed > 0 ? len(aimAt->pos - me_) / g.speed : 0.0;
        // A unit-targeted cast follows its target, so its area lands where the target is when it arrives.
        const Vec lead = aimAt->pos + aimAt->vel * (flight * (a.unitTargeted ? 1.0 : rules_.aimLead));
        const Vec dir = unit(lead - me_);
        Vec center = lead;
        if (g.shape == Shape::Circle) {
            if (len(center - me_) > g.range) center = me_ + dir * g.range;
            flight = g.speed > 0 ? len(center - me_) / g.speed : 0.0;
        }
        s.aim = g.shape == Shape::Circle ? center : me_ + dir * g.range;
        s.flight = flight;
        // Seconds a dodging enemy has to get out of the way: it sees the cast start.
        const double window = castTimeOf(a) + flight - rules_.reactionTime;
        std::vector<std::pair<double, Enemy*>> hit;
        for (auto& e : enemies_) {
            if (!canHit(e, t_)) continue;  // untargetable: a skillshot passes through it
            Vec q = e.pos + e.vel * flight;
            if (!inside(g, q, me_, dir, center)) continue;
            if (window > 0 && e.moveSpeed > 0 && !(a.unitTargeted && &e == tgt) && moveRng_.chance(rules_.dodgeChance)) {
                Vec away = g.shape == Shape::Circle ? unit(q - center, Vec{-dir.y, dir.x})
                                                    : Vec{-dir.y, dir.x} * (cross(dir, q - me_) >= 0 ? 1.0 : -1.0);
                const double room = e.moveSpeed * window;
                q = q + away * room;
                clampLane(q);
                // Its sidestep, for the replay: the part during the cast at once, the rest while it flies.
                e.dodgeVel = away * e.moveSpeed;
                e.dodgeUntil = t_ + flight;
                e.pos = e.pos + away * (e.moveSpeed * std::max(0.0, std::min(window, castTimeOf(a) - rules_.reactionTime)));
                clampLane(e.pos);
                if (inside(g, q, me_, dir, center)) hit.push_back({dot(q - me_, dir), &e});
            } else {
                hit.push_back({dot(q - me_, dir), &e});
            }
        }
        // A missile that ends on the first unit it hits (game data) stops only with minion waves on, so the fights
        // without them keep their numbers; hand-set stops always do.
        const bool stopsLine = g.shape == Shape::Line && (g.stops || (g.missileStops && minionsOn()));
        if (tf_ && stopsLine) minionBlock(hit, dir, a);  // a minion in the way takes it
        if (stopsLine && hit.size() > 1) {
            std::stable_sort(hit.begin(), hit.end(), [](const auto& x, const auto& y) { return x.first < y.first; });
            hit.resize(1);
        }
        for (auto& [d, e] : hit) {
            s.hits.push_back(e);
            s.primaryHit |= e == tgt;
        }
        // The main target first, so item procs land on it.
        std::stable_partition(s.hits.begin(), s.hits.end(), [&](Enemy* e) { return e == tgt; });
        return s;
    }

    // One hit of an ability or passive: its own type, less the share it deals as true damage.
    double dealHit(Enemy* target, double raw, const Hit& h, Source src) {
        const double keep = vileDot_;
        if (h.over > 0) vileDot_ = std::max(vileDot_, h.over);
        const double ts = std::clamp(h.trueShare + h.trueSharePerLevel * sc_.level, 0.0, 1.0);
        double d = 0;
        if (ts <= 0 || h.type == DamageType::True) {
            d = deal(target, raw, h.type, src);
        } else {
            d = ts < 1 ? deal(target, raw * (1 - ts), h.type, src) : 0.0;
            if (target->alive) d += deal(target, raw * ts, DamageType::True, src);
        }
        vileDot_ = keep;
        return d;
    }
    // Bloodletter's Curse stacks on an enemy now: those set by hits, plus one per tick of damage over time since.
    int vileStacks(const Enemy& e) const {
        if (t_ > e.vileUntil) return 0;
        int n = e.vile;
        if (e.vileDotUntil > e.vileDotFrom && t_ > e.vileDotFrom)
            n += static_cast<int>(std::floor((std::min(t_, e.vileDotUntil) - e.vileDotFrom) / rules_.dotTick + 1e-9));
        return std::min(n, static_cast<int>(FXOR("vile_max", 4)));
    }

    double hitRaw(const Hit& h, const Enemy& e) const {
        double v = scaled(h.scaling);
        if (stackEst_ >= 0 && !h.stackAdds.empty()) v += stackEst_ - scaled(h.stackAdds);  // stacks_from_cs
        if (stackAmp_ > 0 && !h.stackAdds.empty())
            v += stackAmp_ * (stackEst_ >= 0 ? stackEst_ : scaled(h.stackAdds));  // Stackosaurus Rex (stacks after the pick)
        switch (h.target) {
            case HitTarget::MaxHp: v *= e.maxHp; break;
            case HitTarget::CurrentHp: v *= e.hp; break;
            case HitTarget::MissingHp: v *= (e.maxHp - e.hp); break;
            case HitTarget::Flat: break;
        }
        return v * h.weight;
    }

    // Expected multiplier when abilities can crit (Jeweled Gauntlet).
    // Jeweled Gauntlet: 145% plus your bonus critical strike damage (wiki).
    double abilityCritFactor() const {
        if (FX("abilities_crit") <= 0) return 1.0;
        return 1.0 + crit_ * (FXOR("ability_crit_damage", rules_.critMult) + critDamage_ - 1.0);
    }

    void onAbilityDamage(Enemy* e, bool first) {
        // Burns (Liandry's, Blackfire): one full burn per target per burn duration.
        const double burnDur = FX("burn_duration");
        if (burnDur > 0 && e->alive && t_ >= e->burnUntil) {
            const double perSec = FX("burn_max_hp") * e->maxHp + FX("burn_flat") + FX("burn_ap") * ap_;
            e->burnUntil = t_ + burnDur;
            deal(e, perSec * burnDur * itemProcScale_, DamageType::Magic, SrcItems, false, FxBurn);
            burnAp(t_);
        }
        // Infernal Conduit: a stacking burn that also shortens basic ability cooldowns.
        // Its 1 s lockout is per cast instance (wiki "1 second cooldown per cast instance"): another cast applies a
        // stack at once. The Burn stacks infinitely and every application restarts all stacks' timers (wiki), so the
        // damage dealt up front is what this application adds to the burn's remaining damage; its ticks (Infernal
        // Conduit's cooldown cuts) count only for the time the burn is extended.
        const double conduitDur = FX("conduit_duration");
        const bool conduitStack = FX("conduit_stack") > 0;
        if (conduitDur > 0 && e->alive && (t_ >= e->conduitAt || (conduitStack && castId_ != e->conduitCast))) {
            e->conduitAt = t_ + 1.0;
            e->conduitCast = castId_;
            const double left = conduitStack ? std::max(0.0, e->conduitUntil - t_) : 0.0;
            const int n = left > 0 ? e->conduitN : 0;
            const double total = FX("conduit_flat") + FX("conduit_ap") * ap_ + FX("conduit_ad") * bonusAd_;
            deal(e, n > 0 ? (n + 1) * total - n * total * left / conduitDur : total, DamageType::Magic, SrcItems);
            queueConduitCut(conduitDur - left);
            e->conduitN = n + 1;
            e->conduitUntil = t_ + conduitDur;
        }
        // Magic Missile: "fires its missiles at each enemy hit" (client text), so a cast that finds it ready fires
        // at every enemy that cast hits; later damage over time from the cast doesn't.
        // missile_per_target: the cooldown is each enemy's own, so any ability damage on an enemy that's ready fires.
        // missile_range: each missile deals missile_min_hp, rising with the distance it flew to missile_max_hp from that far.
        if (hasMissile_ && e->alive) {
            const Bag& mf = *missile_.fx;
            bool fire;
            if (get(mf, "missile_per_cast") > 1) {
                // missile_per_cast 2: a cooldown of its own for each ability at each enemy.
                double& ready = e->missileBySlot[curSlot_];
                fire = inCastHits_ && t_ >= ready;
                if (fire) ready = t_ + get(mf, "missile_cd");
            } else if (get(mf, "missile_per_cast") > 0) {
                // "can only trigger once every 6 seconds from the same cast" (wiki; bin SpellIDCD): every cast fires
                // once at each enemy it hits, whatever earlier casts did; its later damage over time doesn't.
                fire = inCastHits_ && e->missileCast != castId_;
                if (fire) e->missileCast = castId_;
            } else if (get(mf, "missile_per_target") > 0) {
                fire = t_ >= e->missileAt;
                if (fire) e->missileAt = t_ + get(mf, "missile_cd");
            } else {
                fire = first ? t_ >= missile_.readyAt : missileVolley_;
                if (fire && first) {
                    missile_.readyAt = t_ + get(mf, "missile_cd");
                    missileVolley_ = true;
                }
            }
            if (fire) {
                const double range = get(mf, "missile_range");
                const double flown = range > 0 ? std::clamp(len(e->pos - me_) / range, 0.0, 1.0) : 1.0;
                const double lo = get(mf, "missile_min_hp"), hi = get(mf, "missile_max_hp");  // from lo near you to hi at range
                deal(e, get(mf, "missile_count") * (lo + (hi - lo) * flown) * e->maxHp, DamageType::True, SrcItems);
            }
        }
        if (!first) return;
        for (auto& p : abilityProcs_) {
            if (t_ < p.readyAt || !e->alive) continue;
            p.readyAt = t_ + (p.item ? itemCd(get(*p.fx, "proc_cd")) : get(*p.fx, "proc_cd"));
            const double dmg = (get(*p.fx, "proc_flat") + get(*p.fx, "proc_ap") * ap_) * itemProcScale_;
            const int extra = static_cast<int>(get(*p.fx, "proc_targets", 1)) - 1;
            std::vector<Enemy*> others;
            for (Enemy* s : near(e->pos, 600, e))
                if (static_cast<int>(others.size()) < extra) others.push_back(s);
            // Luden's Echo: charges no other enemy takes add to the damage on the first target.
            const double left = static_cast<double>(extra - static_cast<int>(others.size()));
            deal(e, dmg * (1.0 + get(*p.fx, "proc_leftover_amp") * left), DamageType::Magic, SrcItems, false, FxProc);
            for (Enemy* s : others) deal(s, dmg, DamageType::Magic, SrcItems, false, FxProc);
        }
    }

    void castAbility(size_t idx, double castTime) {
        const Ability& a = ch_.abilities[idx];
        const Source src = a.slot == 'Q' ? SrcQ : a.slot == 'W' ? SrcW : a.slot == 'E' ? SrcE : SrcR;
        tickStacks();
        const int instance = ++castId_;
        const int spears = a.perStackCalc.empty() ? 0 : stacksFor(idx);  // stacks on the target this cast consumes
        curSlot_ = a.slot;
        curIdx_ = idx;
        // Heart Zapper (Dr. Mundo W, bin DrMundoW): for w_gray_window seconds it stores w_gray_store_early of the damage
        // taken in the first w_gray_early seconds and w_gray_store after it as gray health; the recast restores
        // w_gray_heal of it (100% when it hits a champion). The recast is taken at the window's end.
        if (a.slot == 'W' && FX("w_gray_window") > 0) { grayFrom_ = t_; grayUntil_ = t_ + FX("w_gray_window"); gray_ = 0; }
        // Spellblade arms as the cast starts when its own on-hit can set it off: an ability that applies on-hit
        // (Irelia's Q sets off Sheen, Nico in game 2026-12-04; Ezreal's Q), or Ethereal Weapon (ethereal_spellblade).
        if (spellblade_ && t_ >= spellbladeReady_ && (a.appliesOnHit || (rules_.etherealSpellblade > 0 && hasDotOnHit()))) {
            spellbladeArmed_ = true;
            spellbladeArmedAt_ = t_;
        }
        castFrom_ = me_;  // where a knockback pushes away from (before a dash moves you onto the target)
        dashFor(a.geo);
        Shot shot = shoot(a);
        if (a.needsHit > 0) {
            // Only the enemies it has marked (damaged within needsHit seconds) are hit.
            shot.hits.erase(std::remove_if(shot.hits.begin(), shot.hits.end(), [&](Enemy* e) { return !marked(*e, a); }), shot.hits.end());
            shot.primaryHit = hasPrimary() && std::find(shot.hits.begin(), shot.hits.end(), &P()) != shot.hits.end();
        }
        // Where the cast drew its line, for a state tied to it (Viego's Mist trail from him to the wall it's sent at).
        castAim_ = a.toTerrain ? Vec{me_.x + 0.5 * std::clamp(shot.aim.x - me_.x, -300.0, 300.0), me_.y >= 0 ? rules_.laneHalfWidth : -rules_.laneHalfWidth}
                             : shot.aim;
        // Augments on this ability (spell_bind): more damage, more targets, a second cast, healing, fear.
        // Pentakill (HEAVY, POWER, THRASH, DOOM): more damage on one ability slot.
        const char slotKey[] = {'a', 'm', 'p', '_', static_cast<char>(a.slot - 'A' + 'a'), 0};
        double spellAmp = 1 + get(fx_, slotKey), extraTargets = 0, extraAmp = 0, recast = 0, spellVamp = 0, fear = 0, fearRadius = 0;
        double spellCrit = 0, missiles = 0, repeatAmp = 0;
        bool splitFar = false;  // Spell Split: the split missiles fly on past the ability's range
        for (const auto& bd : bound_) {
            if (bd.idx != idx) continue;
            const Bag& f = *bd.fx;
            // One Hit Wonder: per point of general, basic and (since 26.24) its slot's own ability haste it has when
            // cast ("ability haste or basic ability haste", wiki 2026-12; "Converts slot Ability Haste", 26.24 notes)
            spellAmp += get(f, "spell_amp") + (get(f, "spell_amp_per_ah") > 0 ? get(f, "spell_amp_per_ah") * (ah_ + basicAhNow(a) + slotAh(a)) : 0.0);
            spellCrit = std::max(spellCrit, get(f, "spell_crit"));
            extraTargets += get(f, "spell_extra_targets");
            extraAmp = std::max(extraAmp, get(f, "spell_extra_amp"));
            splitFar = splitFar || get(f, "spell_split_far") > 0;
            if (get(f, "multishot_q1") > 0) {
                missiles += multishotTier(f);
                repeatAmp = std::max(repeatAmp, get(f, "spell_repeat_amp"));
            }
            recast += get(f, "spell_recast");
            spellVamp += get(f, "spell_vamp");
            fear = std::max(fear, std::min(get(f, "spell_fear"), a.cooldown / 20.0));
            fearRadius = std::max(fearRadius, get(f, "spell_fear_radius"));
        }
        // Terrain'd: the terrain this ability raises burns the enemies near it (TickDamage x 4 ticks, x3 on an
        // ultimate; League wiki, game file). ASSUMPTIONS: the enemies within terrain_radius of where it's cast take
        // every tick.
        for (const auto& bd : bound_) {
            if (bd.idx != idx || get(*bd.fx, "terrain_radius") <= 0) continue;
            const Bag& f = *bd.fx;
            const double mult = a.slot == 'R' ? get(f, "terrain_ult_mult", 1) : 1.0;
            for (Enemy* o : near(shot.aim, get(f, "terrain_radius")))
                if (o->alive) deal(o, amountOf(f, "terrain_", o) * mult, DamageType::Magic, SrcItems);
        }
        if (a.spinning) spellAmp += get(fx_, a.slot == 'R' ? "spin_amp_r" : "spin_amp");  // Spin To Win
        if (a.slot == 'R' && riseCast_) spellAmp *= detmath::powi(1 + FX("rise_amp"), riseCount_);  // RISE recast
        // Jeweled Bracelet: the bound ability (your ultimate) can crit, for spell_crit plus your bonus critical strike
        // damage more. With Jeweled Gauntlet both roll and their crits add up (wiki: up to 100% + 2 x (45% + bonus
        // critical strike damage)), so their expected extras add rather than multiply. Neither it nor Jeweled Gauntlet
        // changes an ability that can already crit (wiki notes). One that crits like an attack (can_crit: Gangplank Q)
        // keeps your attack crit damage; the others' own crit is in their numbers or not modeled.
        const bool alreadyCrits = a.crits || a.canCrit;
        if (alreadyCrits) spellCrit = 0;
        // critPartial: a hit that can't crit still gains a little on a crit (Garen Q's bonus damage, known League bug).
        const double ownCrit = a.canCrit ? 1.0 + crit_ * (rules_.critMult + critDamage_ - 1.0) : 1.0 + crit_ * a.critPartial;
        // Spear of Shojin's Focused Will: each earlier cast that dealt damage adds a stack (the cast that adds
        // one doesn't benefit from it).
        const double focus = 1.0 + FX("focus_amp") * focusN_;
        // Bladecaller: every planted Feather hits, each 5% weaker than the last (10% floor), and crit chance adds
        // up to 50% (League wiki). Feathers are assumed to fly back through the target.
        const double featherF = a.featherRecall ? featherHits() * (1.0 + FX("feather_crit_amp") * std::min(1.0, crit_)) : 1.0;
        if (a.featherRecall) feathers_.clear();
        // A chained cast deals its share of the hits, and only the last one has the crowd control.
        // Crowd control on every few casts only (cc_every): Yasuo's and Yone's Q knocks up on its third cast.
        bool ccTurn = true;
        if (a.ccEvery > 1) {
            ccCasts_.resize(ch_.abilities.size(), 0);
            ccTurn = ++ccCasts_[idx] % a.ccEvery == 0;
        }
        const bool chain = isChain(a), ccNow = (!chain || chainCast_[idx] == a.casts - 1) && ccTurn;
        const double jewels = alreadyCrits ? 1.0 : abilityCritFactor() + (spellCrit > 0 ? crit_ * (spellCrit + critDamage_) : 0.0);
        const double amp = abilityAmp_ * jewels * ownCrit * spellAmp * focus *
                           featherF * (chain ? 1.0 / a.casts : 1.0);
        if (tf_) minionsFromCast(a, shot.aim, amp);  // minions in its area (or the one that stopped it)
        if (trace_) {
            TraceEvent ev;
            ev.t = t_ - castTime; ev.kind = "cast"; ev.slot = a.slot; ev.amount = castTime; ev.flag = shot.primaryHit;
            ev.lock = a.lock;
            ev.target = hasPrimary() ? P().uid : -1;
            const Geometry& g = a.geo;
            ev.text = g.selfBuff ? "buff" : g.shape == Shape::Line ? "line" : g.shape == Shape::Cone ? "cone"
                      : g.shape == Shape::Circle ? (g.onSelf ? "self" : "circle") : "single";
            ev.x = shot.aim.x; ev.y = shot.aim.y; ev.flight = shot.flight;
            if (a.toTerrain) {  // the nearest wall of the lane, a little toward the fight
                ev.target = -1; ev.text = "terrain"; ev.flag = 0;
                ev.x = me_.x + 0.5 * std::clamp(shot.aim.x - me_.x, -300.0, 300.0);
                ev.y = me_.y >= 0 ? rules_.laneHalfWidth : -rules_.laneHalfWidth;
            }
            record(ev);
            if (!a.summon.empty()) summonAt(a.summon, shot.aim, a.duration > 0 ? a.duration : 1.0, a.slot, false);
            if (a.movesSoldiers || a.wallCount > 0) soldierCast(a, shot.aim);
        }
        // "On spell cast" passives (Rite of Ruin): once per cast, whether it hits or not (League wiki: once per
        // cast instance). After this cast's damage multiplier, so the stack it adds helps the next one.
        stackEvent(OnCast);
        trigger(OnCast, nullptr);
        if (FX("feather_duration") > 0) {  // Clean Cuts: every cast adds stacks; some casts plant Feathers
            for (int n = 0; n < a.feathers; ++n) feathers_.push_back(t_ + FX("feather_duration"));
            cleanCuts_ = std::min(static_cast<int>(FXOR("feather_stacks_max", 5)),
                                  (t_ < cleanCutsUntil_ ? cleanCuts_ : 0) + static_cast<int>(FXOR("feather_stacks_per_cast", 3)));
            cleanCutsUntil_ = t_ + FXOR("feather_stacks_duration", 8);
        }
        // Pentakill's empowered slot also heals and shields for as much more as it amps damage.
        const double slotAmp = get(fx_, slotKey);
        const double slotHsp = slotAmp ? hsp_ * (1 + slotAmp) : hsp_;
        const double shieldHsp = slotHsp * bolsterMult();  // Bolstered: shields only
        // 5v5: a heal or shield that can go on an ally lands on whoever on your team needs it most within its reach (you
        // too); one that only goes on allies (Soraka W) on the teammate who needs it most.
        const double careRange = std::max({a.geo.range, a.geo.radius, 600.0});
        if (tf_ && a.ally && !a.shield.empty()) {
            produced(scaled(a.shield) * shieldHsp, true);
            if (!teamCare(scaled(a.shield) * shieldHsp, true, a.shieldDuration, careRange, false)) careShield(scaled(a.shield) * shieldHsp, a.shieldDuration, a.slot);
            else allyCare(scaled(a.shield) * shieldHsp, true);
        } else {
            if (!a.shield.empty()) produced(scaled(a.shield) * shieldHsp, true), careShield(scaled(a.shield) * shieldHsp, a.shieldDuration, a.slot);
            if (a.ally && !a.shield.empty()) allyCare(scaled(a.shield) * shieldHsp, true);
        }
        double gritBonus = 0;
        if (a.gritCap > 0) {  // Sett W: spend the stored Grit
            const double g = gritNow(a, t_);
            grit_.clear();
            if (g > 0) addShield(g * slotHsp, a.gritShieldDuration, a.slot);
            gritBonus = g * (a.gritRatio + a.gritPer100BonusAd * bonusAd_ / 100.0);
        }
        bool healDone = false;
        if (tf_ && a.ally && !a.heal.empty() && !a.healOnHit) {
            produced(scaled(a.heal) * slotHsp, false);
            if (!teamCare(scaled(a.heal) * slotHsp, false, 0, careRange, false, a.healDuration)) careHealOver(scaled(a.heal) * slotHsp, a.healDuration);
            else allyCare(scaled(a.heal) * slotHsp, false);
            healDone = true;
        } else if (!a.heal.empty() && !a.healOnHit) produced(scaled(a.heal) * slotHsp, false), careHealOver(scaled(a.heal) * slotHsp, a.healDuration);
        if (a.healOverDuration > 0) {  // Dr. Mundo R: restored a little each tick over its duration
            hotPerSec_ = scaled(a.healOver) * slotHsp / a.healOverDuration;
            hotUntil_ = t_ + a.healOverDuration;
            produced(scaled(a.healOver) * slotHsp, false);
        }
        if (a.ally && !a.heal.empty() && !healDone) allyCare(scaled(a.heal) * slotHsp, false);
        if (!a.allyHeal.empty()) {
            produced(scaled(a.allyHeal) * slotHsp * rules_.allyHealMult, false);
            if (!tf_ || teamCare(scaled(a.allyHeal) * slotHsp, false, 0, careRange, true)) allyCare(scaled(a.allyHeal) * slotHsp, false);
        }
        if (!a.allyShield.empty()) {
            produced(scaled(a.allyShield) * shieldHsp, true);
            if (!tf_ || teamCare(scaled(a.allyShield) * shieldHsp, true, a.shieldDuration > 0 ? a.shieldDuration : 2.5, careRange, true))
                allyCare(scaled(a.allyShield) * shieldHsp, true);
        }
        if (a.allyBuffAttacks > 0 && !a.allyBuffOnhit.empty() && !dead_) {
            // Empowered attacks (Nami E): that many of the allies' next attacks deal the bonus magic damage.
            const double n = a.allyBuffAllies > 0 ? std::min(a.allyBuffAllies, rules_.ally.nearby) : rules_.ally.nearby;
            res_.allyGain += n * a.allyBuffAttacks * scaled(a.allyBuffOnhit) * rules_.ally.magicThrough;
            if (tf_)
                teamBuff(a.name.c_str(), a.allyBuffAllies, a.allyBuffDuration > 0 ? a.allyBuffDuration : 6.0, 0, 0, 0, 0,
                         scaled(a.allyBuffOnhit), 0, static_cast<int>(a.allyBuffAttacks));
        } else if (a.allyBuffDuration > 0) {
            auto v = [&](const Bag& b) { return b.empty() ? 0.0 : scaled(b); };
            allyBuff(a.name.c_str(), a.allyBuffAllies, a.allyBuffDuration, v(a.allyBuffAd), v(a.allyBuffAp), v(a.allyBuffAs),
                     v(a.allyBuffAh), v(a.allyBuffOnhit), v(a.allyBuffAmp));
            if (tf_)
                teamBuff(a.name.c_str(), a.allyBuffAllies, a.allyBuffDuration, v(a.allyBuffAd), v(a.allyBuffAp), v(a.allyBuffAs),
                         v(a.allyBuffAh), v(a.allyBuffOnhit), v(a.allyBuffAmp), 0);
        }
        // Tripleshot, Spell Split: the ability also hits a few more enemies near the target, for less.
        std::vector<std::pair<Enemy*, double>> targets;
        // Abilities whose projectiles share themselves out (Ahri's fires, Brand's bounces) deal the same
        // damage in all however many enemies stand near: each target gets its part, not the whole.
        const double share = a.split > 0 && shot.hits.size() > 1 ? a.split / static_cast<double>(shot.hits.size()) : 1.0;
        for (Enemy* e : shot.hits) targets.push_back({e, share});
        extraHitAt_.clear();
        if (extraTargets > 0 && shot.primaryHit) {
            int left = static_cast<int>(extraTargets + 0.5);
            for (Enemy* o : near(shot.hits.front()->pos, 500, shot.hits.front())) {
                if (left <= 0) break;
                if (std::find(shot.hits.begin(), shot.hits.end(), o) != shot.hits.end()) continue;
                targets.push_back({o, extraAmp});
                extraHitAt_.push_back(o->pos);
                --left;
            }
        }
        // Multishot: the extra missiles fan out in a cone; another enemy near the target takes one at full damage, and the
        // rest hit the target again for spell_repeat_amp each (wiki: later hits of one cast on the same enemy deal 30%).
        // ASSUMPTION: each other enemy within 400 of the target is in the cone.
        if (missiles >= 0.5 && shot.primaryHit && !targets.empty()) {
            int left = static_cast<int>(missiles + 0.5);
            for (Enemy* o : near(shot.hits.front()->pos, 400, shot.hits.front())) {
                if (left <= 0) break;
                if (std::any_of(targets.begin(), targets.end(), [&](const auto& t) { return t.first == o; })) continue;
                targets.push_back({o, 1.0});
                --left;
            }
            targets.front().second += left * repeatAmp;
        }
        double dealt = 0, listed = 0;  // listed: damage before resists, for heals the game reads from that
        bool wallAny = false;  // a knockback put someone into a wall
        snipeHit_ = false;
        bool first = true;
        startBuff(a);
        if (nailSlot_ >= 0 && &a == &ch_.abilities[static_cast<size_t>(nailSlot_)])  // Pin Cushion: the window opens (a recast extends it)
            nailUntil_ = std::max(nailUntil_, t_ + (a.buffDuration > 0 ? a.buffDuration : a.duration));
        if (a.invuln > 0) invulnUntil_ = std::max(invulnUntil_, t_ + a.invuln);  // Pantheon E: blocks the damage in front
        // Kit crowd control riding on casts (kit_passives.json, values from the game files). Pyromania (Annie): every
        // cast adds a stack; at cast_cc_every stacks the next cast that hits stuns. Doom (Vex): the first cast that
        // hits once cast_cc_cd is up fears. Mark of the Storm (Kennen): each ability hit marks (Ability::marks).
        std::string kitCcType;
        double kitCcDur = 0;
        bool kitCcLanded = false;
        const bool lands = !targets.empty() && !a.hits.empty();
        if (FX("cast_cc_every") > 0) {
            if (lands && pyroStacks_ >= static_cast<int>(FX("cast_cc_every"))) { kitCcDur = FX("cast_stun"); pyroStacks_ = 0; }
            else pyroStacks_ = std::min(pyroStacks_ + 1, static_cast<int>(FX("cast_cc_every")));
        }
        if (FX("cast_cc_cd") > 0 && lands && t_ >= doomReady_) { kitCcDur = FX("cast_fear"); doomReady_ = t_ + FX("cast_cc_cd"); }
        if (kitCcDur > 0) { kitCcType = FX("cast_stun") > 0 ? "stun" : "fear"; kitCcLanded = true; }
        const int stormMarks = FX("mark_stun") > 0 && !a.hits.empty() ? a.marks : 0;
        const size_t ownHits = shot.hits.size();
        for (size_t ti = 0; ti < targets.size(); ++ti) {
            Enemy* e = targets[ti].first;
            const double w = targets[ti].second;
            const double from = distTo(*e);
            const bool farSplit = splitFar && ti >= ownHits;  // a split missile, already past the ability's full range
            // Horizon Focus' Hypershot: an ability hit from far away marks the target (this hit counts too).
            if (FX("hypershot_amp") > 0 && !a.hits.empty() && from >= FXOR("hypershot_range", 600))
                e->hypershotUntil = t_ + FXOR("hypershot_duration", 6);
            // Damage that grows with the distance flown (Nidalee's Javelin Toss).
            const double byRange = a.rangeTo > a.rangeFrom
                                       ? farSplit ? a.rangeMax
                                                  : 1.0 + (a.rangeMax - 1.0) * std::clamp((from - a.rangeFrom) / (a.rangeTo - a.rangeFrom), 0.0, 1.0)
                                       : 1.0;
            // More damage the more Health the target is missing (Jhin R: +3% per 1%).
            const double missing = e->maxHp > 0 ? 1.0 - e->hp / e->maxHp : 0.0;
            const bool isolated = !a.missingIsolated || targets.size() == 1 || heldDown(*e);
            const double byMissing = 1.0 + (isolated ? a.missingAmp : 0.0) * (a.missingMax > 0 ? std::min(missing, a.missingMax) : missing);
            const double solo = targets.size() == 1 ? a.soloMult : 1.0;
            if (a.debuffDuration > 0 && a.debuffOwnHits) applyDebuff(*e, a);
            abilityOnHitOn_ = first && a.appliesOnHit ? e : nullptr;
            double dotTicks = 0;  // seconds of damage over time this cast puts on e (one tick a second assumed)
            // A crit multiplies only part of the flat damage (no_crit_flat): that share of each flat hit is taken back
            // out of its crit.
            double keepCrit = 1.0;
            if (a.noCritFlat > 0 && a.canCrit && ownCrit > 1.0) {
                double flat = 0;
                for (const auto& h : a.hits)
                    if (h.target == HitTarget::Flat && !h.perSecond) flat += h.weight * scaled(h.scaling);
                const double f = flat > 0 ? std::min(1.0, a.noCritFlat / flat) : 0.0;
                keepCrit = 1.0 - f + f / ownCrit;
            }
            for (const auto& h : a.hits) {
                if (!h.whileSlots.empty() && !slotLasting(h.whileSlots)) continue;
                double raw = hitRaw(h, *e) * amp * w * byRange * byMissing * solo;
                if (!a.perStackCalc.empty() && h.calc == a.perStackCalc) raw *= stackUnits(a, spears);
                if (a.selfStackMax > 0) raw *= 1.0 + selfStacks(idx) * (a.selfStackDmg + a.selfStackDmgBonusAd * bonusAd_);
                if (h.target == HitTarget::Flat && !h.perSecond) raw *= keepCrit;
                if (!h.perSecond && a.slot != 'R') raw *= rules_.longRange(from);  // ARAM long-range cut
                if (h.perSecond) {
                    // Damage over time lasts its duration, but no longer than the ability's
                    // cooldown: a recast replaces it (and channels stop other actions anyway).
                    const double dotSecs = std::min(a.duration > 0 ? a.duration : rules_.dotDuration, cooldownOf(a));
                    raw *= dotSecs;
                    dotTicks = std::max(dotTicks, dotSecs);
                    // Vulnerability: damage over time can crit, once per 5 s per effect (expected crit), unless the
                    // ability can already crit (wiki notes). Like item burns, the lumped DoT is what crits.
                    if (itemCrit_ > 0 && !a.crits && !a.canCrit && t_ >= vulnDotReady_[&a]) {
                        raw *= 1.0 + crit_ * (itemCrit_ - 1.0);
                        vulnDotReady_[&a] = t_ + vulnCd_;
                    }
                }
                executeHit_ = h.target == HitTarget::MissingHp;
                if (h.perSecond) vileDot_ = dotTicks;
                dealt += dealHit(e, raw, h, src);
                vileDot_ = 0;
                listed += raw;
                executeHit_ = false;
            }
            // Infernal Conduit: every Burn tick on a target cuts basic ability cooldowns; champion damage over time
            // counts (items' burns don't: wiki notes, a bug), at one tick a second like Firebrand.
            queueConduitCut(dotTicks);
            // Each later tick is ability damage too: on-hit procs through Ethereal-style effects, and item burns that run
            // out get set again (Liandry's, Blackfire: "dealing ability damage burns"; Shaco's box, Nico in game 2026-12-04).
            if (dotTicks > 0 && (hasDotOnHit() || FX("burn_duration") > 0))
                dotProcs_.push_back({t_ + 1.0, dotTicks, static_cast<double>(e->uid)});
            if (gritBonus > 0 && e->alive) dealt += deal(e, gritBonus * amp * w, DamageType::True, src);
            if (!a.hits.empty()) {
                // Upgrade Ravenous Hydra: ability hits Cleave too, once a second.
                if (FX("ability_cleave_cd") > 0 && t_ >= abilityCleaveAt_) {
                    abilityCleaveAt_ = t_ + FX("ability_cleave_cd");
                    for (Enemy* o : near(e->pos, 350, e)) deal(o, FX("cleave_ad") * ad_, DamageType::Physical, SrcItems, false, FxCleave);
                }
                snipeHit_ |= from > FXOR("snipe_range", 600);
                if (e->alive) trigger(OnAbility, e);
                // Karma's Gathering Fire: each damage instance on a champion takes seconds off the ultimate.
                if (FX("r_cdr_on_hit") > 0)
                    for (size_t j = 0; j < readyAt_.size(); ++j)
                        if (ch_.abilities[j].slot == 'R' && readyAt_[j] > t_ && readyAt_[j] < 1e17)
                            readyAt_[j] = std::max(t_, readyAt_[j] - FX("r_cdr_on_hit") * static_cast<double>(a.hits.size()));
            }
            if (a.debuffDuration > 0 && !a.debuffOwnHits && e->alive) applyDebuff(*e, a);
            if (a.markDuration > 0 && e->alive) {
                e->markUntil = t_ + a.markDuration;
                e->markShare = a.markShare;
                e->markSrc = src;
                e->markType = a.markType;
                e->markPost = a.markPost;
            }
            const bool walled = a.wallReach <= 0 || wallBehind(*e, a) || (a.wallOrSecond && targets.size() >= 2);
            if (a.wallReach > 0 && walled) {
                wallAny = true;
                for (const auto& h : a.wallHits)
                    if (e->alive) dealt += dealHit(e, hitRaw(h, *e) * amp * w * byMissing * solo, h, src);
                if (trace_) {
                    TraceEvent ev;
                    ev.t = t_; ev.kind = "wall"; ev.target = e->uid; ev.slot = a.slot;  // the stun shows as ecc
                    record(ev);
                }
            }
            if (!walled && !a.elseCc.empty() && ccNow && e->alive) applyCc(*e, a.elseCc, a.elseCcDuration, a.elseCcSlow);
            if (a.veil.onHit && e->alive) veilEnemy(*e, a.veil, t_);  // Poppy R: untargetable while it flies
            if (walled && !a.cc.empty() && ccNow && e->alive) landCc(e, a.cc, a.ccDuration, a.ccSlow);
            if (kitCcDur > 0 && e->alive) landCc(e, kitCcType, kitCcDur, 0.0);  // Pyromania, Doom
            if (stormMarks > 0 && e->alive && markStorm(e, stormMarks)) kitCcLanded = true;  // Mark of the Storm
            // Death Lotus (live bug, League wiki): its on-attack modifier also cuts the item effects its damage sets
            // off (Luden's, Liandry's, Blackfire, Alternator), to the daggers' on-hit effectiveness.
            itemProcScale_ = a.procModifierBug && a.appliesOnHit ? a.onHitEff : 1.0;
            inCastHits_ = true;
            onAbilityDamage(e, first);
            inCastHits_ = false;
            itemProcScale_ = 1.0;
            if (!a.hits.empty() && e->alive) {
                eclipseHit(e, instance);
                if (energize_ >= 100)  // Voltaic Cyclosword's Galvanize: ability damage sets off Energized effects
                    for (const Bag* b : energized_)
                        if (get(*b, "energize_on_ability") > 0) { fireEnergized(e); break; }
            }
            // Zac's Goo: each cast that hits drops a chunk; picking it up takes seconds off W and restores goo_heal_max_hp
            // of max Health (bin ZacPassiveChunkDrop HealPercent, 4-8% by level).
            if (first && !a.hits.empty() && FX("goo_heal_max_hp") > 0) heal(FX("goo_heal_max_hp") * maxHp_);
            if (first && !a.hits.empty() && FX("w_cdr_on_cast_hit") > 0)
                for (size_t j = 0; j < readyAt_.size(); ++j)
                    if (ch_.abilities[j].slot == 'W' && readyAt_[j] > t_ && readyAt_[j] < 1e17)
                        readyAt_[j] = std::max(t_, readyAt_[j] - FX("w_cdr_on_cast_hit"));
            if (first && !a.hits.empty())  // once per cast: passives whose cooldown ability hits shorten
                for (size_t i = 0; i < ch_.passives.size(); ++i)
                    if (ch_.passives[i].abilityCdr > 0 && !ch_.passives[i].perTarget)
                        passiveState_[i].readyAt -= ch_.passives[i].abilityCdr;
            if ((first || a.onHitEachTarget) && a.appliesOnHit && e->alive) {  // Bel'Veth Q, Ezreal Q: the first target
                if (first && spellbladeArmed_ && t_ - spellbladeArmedAt_ <= rules_.spellbladeWindow) procSpellblade(e);
                if (!e->alive) { first = false; continue; }
                // Energized items (Statikk Shiv, Stormrazor...): an ability that applies on-hit effects generates
                // 6 Energize stacks per hit, like an attack without Electroshock's bonus (League wiki, Statikk Shiv).
                if (!energized_.empty() && rules_.energizeAbilityOnhit > 0) energize_ = std::min(100.0, energize_ + 6.0);
                onHitSkip_ = &a.onHitSkip;
                abilityOnHitCall_ = true;
                onHitAgain(e, a.onHitEff);
                for (int r = 0; r < a.onHitRepeat && e->alive; ++r) onHitAgain(e, a.onHitRepeatEff);  // Master Yi Q's later marks
                abilityOnHitCall_ = false;
                onHitSkip_ = nullptr;
                onhitProcs(e, false);  // the champion's every-hit on-hit abilities, as before
                // Mystic Punch is an on-hit effect (its text: "On-Hit: reduce the cooldown of your abilities"), so an
                // ability that applies on-hit sets it off too, once per application (Fiora Q, Ezreal Q). Navori's
                // Transcendence says "Attacks" and stays with attacks.
                if (FX("attack_cdr_flat") > 0)
                    for (int r = 0; r <= a.onHitRepeat; ++r)
                        reduceCooldowns(FX("attack_cdr_flat"), 0.0, false, FX("attack_cdr_min"));
            }
            if (first && !a.hits.empty() && e->alive) {
                int times = 1;
                if (a.passivePerHit) {  // once per snip: every hit, a per-stack hit as many times as it counts
                    times = 0;
                    for (const auto& h : a.hits)
                        if (!h.perSecond)
                            times += !a.perStackCalc.empty() && h.calc == a.perStackCalc ? static_cast<int>(stackUnits(a, spears)) : 1;
                }
                for (int k = 0; k < times && e->alive; ++k) passivesOn(e, false);
            }
            first = false;
        }
        missileVolley_ = false;
        abilityOnHitOn_ = nullptr;
        if (!targets.empty() && !a.hits.empty()) {
            if (hasPrimary())
                for (const auto& tg : targets)
                    if (tg.first == &P()) { hitStack(tg.first); break; }
            if (a.selfStackMax > 0 && idx < selfN_.size()) {  // Rampage: a stack when it hits, refreshing the rest
                if (t_ >= selfUntil_[idx]) selfN_[idx] = 0;
                selfN_[idx] = std::min(a.selfStackMax, selfN_[idx] + 1);
                selfUntil_[idx] = t_ + a.selfStackDuration;
            }
            stackEvent(OnAbility);
            // stack_per_target: a stack for every champion the ability hit, not one a cast (Zaahen's Determination).
            for (size_t more = 1; more < targets.size(); ++more) stackEvent(OnAbility, nullptr, false, true);
            if (FX("focus_amp") > 0) {
                focusN_ = std::min(focusN_ + 1, static_cast<int>(FXOR("focus_max", 4)));
                focusUntil_ = t_ + FXOR("focus_duration", 6);
            }
        }
        if (shot.primaryHit) restore(a.refund);
        // Another ability's cooldown refreshed by this cast (Qiyana's W brings back her Q).
        if (!a.resets.empty() && (!a.resetsOnHit || shot.primaryHit))
            for (size_t j = 0; j < ch_.abilities.size(); ++j)
                if (a.resets.find(ch_.abilities[j].slot) != std::string::npos && readyAt_[j] < 1e17 && readyAt_[j] > t_)
                    readyAt_[j] = t_;
        if (!targets.empty() && ((immobilizes(a) && ccNow && (a.wallReach <= 0 || wallAny)) || kitCcLanded)) stackEvent(OnImmobilize);
        // Echo Cast: a copy of the ability goes off again.
        if (recast > 0)
            for (auto& [e, w] : targets)
                for (const auto& h : a.hits)
                    if (e->alive && !h.perSecond) dealt += dealHit(e, hitRaw(h, *e) * amp * w * recast, h, src);
        // The ability's own share of its damage as Health (Fiddlesticks W, Warwick Q), with Ambessa's R passive
        // (ability_vamp) and Siphon's augment share.
        // healOfListed: the game heals from the damage before resists (Fiddlesticks W, wiki), or from the listed
        // damage numbers (Zaahen R: a bug the wiki lists, live 26.23).
        const double ownVamp = scaled(a.healDealt);
        if (ownVamp > 0) heal((a.healOfListed ? listed : dealt) * ownVamp * slotHsp);
        spellVamp += FX("ability_vamp") + FX("ability_vamp_per_lifesteal") * lifesteal_ * vampStat();  // Ambessa R passive (Spirit Visage twice, bug)
        if (spellVamp > 0) heal(dealt * spellVamp * hsp_);  // Siphon
        // An ability whose damage applies life steal (League wiki kit text) heals from it like an attack.
        if (a.lifestealEff > 0 && lifesteal_ > 0) heal(dealt * a.lifestealEff * lifesteal_ * vampStat(), true);
        if (a.healOnHit || a.healMissing > 0) {
            // Missing-Health heals: once per cast, or per champion hit up to healMissingMax (Darius Q 17% each, at
            // most 3); healOnHit casts (Tahm Kench Q) restore their flat part only on a hit too.
            const int hits = static_cast<int>(targets.size());
            const int n = a.healMissingMax > 0 ? std::min(hits, a.healMissingMax) : 1;
            const double amount = ((a.healOnHit && hits > 0 ? scaled(a.heal) : 0.0) + a.healMissing * n * (maxHp_ - myHp_)) * slotHsp;
            if (n > 0 && amount > 0) produced(amount, false), careHeal(amount);
        }
        if (fear > 0)  // Terror
            for (Enemy* e : near(me_, fearRadius)) ccEnemy(*e, fear, "fear");
        Enemy* hitOne = shot.primaryHit && hasPrimary() ? &P() : nullptr;
        if (a.geo.move != Move::None) trigger(OnDash, hitOne);
        for (const auto& bd : bound_)
            if (bd.idx == idx) {
                for (auto& tr : trigs_)
                    if (tr.fx == bd.fx && static_cast<int>(get(*tr.fx, "trig_on")) == OnBound) fireTrig(tr, hitOne, 1.0);
                stackEvent(OnBound, bd.fx);  // Flow of Spirit: a buff on casting the bound ability
                if (get(*bd.fx, "cast_empower_max_hp") > 0) mercy_ = bd.fx;  // Mercy's Strike: the next attack is empowered
            }
        if (a.lock > 0)  // Don't Change the Channel: a shield for every second of channeling
            for (auto& tr : trigs_)
                if (static_cast<int>(get(*tr.fx, "trig_on")) == OnChannel) fireTrig(tr, nullptr, a.lock, a.lock + 0.5);
        if (a.slot == 'R') { onUltimate(shot.hits); itemUltimate(); }
        curSlot_ = 0;
        curIdx_ = static_cast<size_t>(-1);
        passivesCast(chain ? 1 : a.casts, !targets.empty() && !a.hits.empty());
        if (spellblade_ && t_ >= spellbladeReady_) {
            spellbladeArmed_ = true;
            spellbladeArmedAt_ = t_;
        }
        for (auto& tr : trigs_)
            if (get(*tr.fx, "trig_cast_window") > 0) tr.armedAt = t_;
    }
    // An on-hit empowered attack (The Boom and the Bass, Sap Magic) puts its on-hit effect on that attack's bolts
    // too (Runaan's Hurricane's bolts: Nico, in game 2026-12-04, Zeri with The Boom and the Bass).
    void empowerBolt(Enemy* s, double eff) {
        boltEmpower_ = true;
        for (auto& tr : trigs_)
            if (get(*tr.fx, "trig_onhit_empower") > 0 && tr.firedAt == t_ && s->alive) fireTrig(tr, s, eff);
        boltEmpower_ = false;
    }

    // Poro Charge (Poro Stampede's quest reward): waves of Poros charge down the lane at the enemy
    // team, one more wave per feeding milestone. Each wave is a wide, slow skillshot that can be
    // dodged; a champion already hit takes reduced damage from later waves.
    // Mark: true damage to the first enemy in its line (the dash after it isn't modeled).
    void throwMark() {
        Ability a;
        a.geo.shape = Shape::Line;
        a.geo.range = rules_.mark.range;
        a.geo.width = rules_.mark.width;
        a.geo.speed = rules_.mark.speed;
        const Shot shot = shoot(a);
        Enemy* first = nullptr;
        for (Enemy* e : shot.hits)
            if (e->alive && (!first || distTo(*e) < distTo(*first))) first = e;
        if (!first) return;
        // Snowball augments: Snowday's increased damage (mark_amp), Pinball's extra true damage (mark_true_) and
        // Biggest Snowball Ever's extra damage (mark_extra_, of type mark_extra_type). The amp is applied to the
        // whole hit (assumed). Item and augment damage carries Forged By The Master's amp already in deal.
        // Pinball: each wall bounce before the hit adds damage (mark_bounces is the average count, measured).
        const double amp = (1.0 + FX("mark_amp")) * (1.0 + FX("mark_bounce_amp") * FX("mark_bounces"));
        deal(first, (rules_.mark.flat + rules_.mark.perLevel * sc_.level + amountOf(fx_, "mark_true_", first)) * amp,
             DamageType::True, SrcItems);
        const double extra = amountOf(fx_, "mark_extra_", first) * amp;
        if (extra > 0 && first->alive) deal(first, extra, typeOf(FX("mark_extra_type")), SrcItems);
    }
    // Mark's cooldown, shortened by the Mayhem aura's summoner spell haste (Rules::summonerHaste: 80 s -> 47 s) and
    // Snowball augments' haste on it. Pinball: each wall bounce refunds a share of the cooldown.
    double markCd() const {
        return rules_.mark.cd * 100.0 / (100.0 + rules_.summonerHaste + FX("mark_ah")) *
               std::max(0.0, 1.0 - FX("mark_bounce_cdr") * FX("mark_bounces"));
    }
    void poroCharge() {
        const Bag& f = *poro_;
        const double fed = get(f, "poros_fed");
        int waves = 0;
        for (double need : {5, 12, 20, 30, 44, 63, 90, 129, 187, 275}) waves += fed >= need;
        if (!waves) return;
        const double lv = std::min(1.0, (sc_.level - 1) / 17.0);
        const double dmg = get(f, "poro_min") + (get(f, "poro_max") - get(f, "poro_min")) * lv + get(f, "poro_per_fed") * fed;
        Ability a;
        a.castTime = 0.25;
        a.geo.shape = Shape::Line;
        a.geo.range = get(f, "poro_range");
        a.geo.width = get(f, "poro_width");
        a.geo.speed = get(f, "poro_speed");
        std::vector<int> hitBefore;
        for (int w = 0; w < waves && hasPrimary(); ++w) {
            const Shot shot = shoot(a);
            if (trace_) {
                TraceEvent ev;
                ev.t = t_ + w * get(f, "poro_wave_gap"); ev.kind = "poro"; ev.amount = w + 1; ev.flag = shot.primaryHit;
                ev.x = shot.aim.x; ev.y = shot.aim.y; ev.flight = shot.flight;
                record(ev);
            }
            for (Enemy* e : shot.hits) {
                const bool again = std::find(hitBefore.begin(), hitBefore.end(), e->uid) != hitBefore.end();
                deal(e, dmg * (again ? get(f, "poro_repeat") : 1.0), DamageType::Physical, SrcItems);
                if (!again) hitBefore.push_back(e->uid);
            }
        }
    }

    // Navori and Mystic Punch: attacks shorten ability cooldowns. Mystic Punch's MinCDR (attack_cdr_min, 0.5) is a
    // floor in seconds: its cut never leaves less than that on a cooldown (Nico 2026-11-20: Hecarim with Ethereal
    // Weapon + Mystic Punch casts Q almost nonstop, so it isn't a share of the cooldown).
    // A Burn of `ticks` one-second ticks starting now: Infernal Conduit cuts basic ability cooldowns on each tick.
    void queueConduitCut(double ticks) {
        if (ticks > 0 && FX("conduit_cdr_per_tick") > 0) conduitCuts_.push_back({t_ + 1.0, ticks});
    }
    // Ability damage over time applies on-hit through the procs that turn ability damage into on-hit (Ethereal
    // Weapon), each tick under the proc's own cooldown (Nico 2026-12-04: "DoTs apply on-hits", Singed's poison
    // included). One tick a second for lumped DoTs, as for Infernal Conduit; auras tick as they burn (tickAuras).
    bool hasDotOnHit() const {
        for (const auto& tr : trigs_)
            if (get(*tr.fx, "trig_onhit") > 0 && static_cast<int>(get(*tr.fx, "trig_on")) == OnAbility) return true;
        return false;
    }
    void dotOnHit(Enemy* e) {
        for (auto& tr : trigs_)
            if (e->alive && get(*tr.fx, "trig_onhit") > 0 && static_cast<int>(get(*tr.fx, "trig_on")) == OnAbility) fireTrig(tr, e, 1.0);
    }
    void tickDotProcs(double now) {
        for (size_t i = 0; i < dotProcs_.size();) {
            auto& d = dotProcs_[i];
            Enemy* e = nullptr;
            for (auto& o : enemies_)
                if (static_cast<double>(o.uid) == d[2]) e = &o;
            while (e && e->alive && d[1] > 1e-9 && now + 1e-9 >= d[0]) {
                const double saved = t_;
                t_ = std::max(saved, d[0]);
                dotOnHit(e);
                if (e->alive && FX("burn_duration") > 0 && t_ >= e->burnUntil) onAbilityDamage(e, false);
                t_ = saved;
                d[1] -= 1.0;
                d[0] += 1.0;
            }
            if (!e || !e->alive || d[1] <= 1e-9) dotProcs_.erase(dotProcs_.begin() + static_cast<long>(i));
            else ++i;
        }
    }
    void tickConduitCuts(double now) {
        if (conduitCuts_.empty()) return;
        const double per = FX("conduit_cdr_per_tick");
        for (size_t i = 0; i < conduitCuts_.size();) {
            auto& c = conduitCuts_[i];
            while (c[1] > 1e-9 && now + 1e-9 >= c[0]) {
                const double n = std::min(1.0, c[1]);  // a last part-tick for a Burn that isn't whole seconds
                const double saved = t_;
                t_ = std::max(saved, c[0]);  // cooldowns left as of the tick
                reduceCooldowns(per * n, 0.0, false);
                t_ = saved;
                c[1] -= n;
                c[0] += 1.0;
            }
            if (c[1] <= 1e-9) conduitCuts_.erase(conduitCuts_.begin() + static_cast<long>(i));
            else ++i;
        }
    }
    void reduceCooldowns(double flat, double pct, bool includeR, double minLeft = 0.0) {
        for (size_t i = 0; i < readyAt_.size(); ++i) {
            if (ch_.abilities[i].slot == 'R' && !includeR) continue;
            if (readyAt_[i] > t_ && readyAt_[i] < 1e17) {
                const double remaining = readyAt_[i] - t_;
                const double cut = std::max(0.0, remaining * (1.0 - pct) - flat);
                readyAt_[i] = t_ + std::max(cut, std::min(remaining, minLeft));
            }
        }
    }

    void applyOnHit(Enemy* e, double scale) {
        if (!e || !e->alive) return;
        double magic = FX("onhit_magic") + FX("onhit_magic_ap") * ap_ + FX("onhit_magic_bonus_ad") * bonusAd_;
        if (t_ < censerUntil_) magic += FX("censer_onhit");  // Ardent Censer's Sanctify
        magic += sc_.bonusOnhit;
        if (ch_.resource == 1 && FX("onhit_mana") > 0)  // Juiced: a share of max mana (less when ranged)
            magic += FX("onhit_mana") * maxMana_ * (ranged_ ? FXOR("onhit_mana_ranged", 1.0) : 1.0);
        if (FX("onhit_magic_at_as") > 0 && attackSpeed_ >= FX("onhit_at_as"))  // Lightning Strikes: at 1.75 attacks/s
            magic += FX("onhit_magic_at_as");
        const double itemMagic = get(itemFx_, "onhit_magic") + get(itemFx_, "onhit_magic_ap") * ap_ + get(itemFx_, "onhit_magic_bonus_ad") * bonusAd_;
        deal(e, scale * itemMagic, DamageType::Magic, SrcItems, false, FxOnHitMagic);
        deal(e, scale * (magic - itemMagic), DamageType::Magic, SrcItems);
        auto physOf = [&](const Bag& b) {
            return get(b, "onhit_phys") + get(b, "onhit_cur_hp") * e->hp + get(b, "onhit_own_hp") * maxHp_ + get(b, "onhit_phys_ap") * ap_ +
                   (ch_.resource == 1 ? get(b, "onhit_phys_max_mana") * maxMana_ : 0.0);  // Muramana's Shock
        };
        const double itemPhys = physOf(itemFx_), phys = physOf(fx_);
        deal(e, scale * itemPhys, DamageType::Physical, SrcItems, true, FxOnHitPhys);
        deal(e, scale * (phys - itemPhys), DamageType::Physical, SrcItems, true);
        if (deathOnhit_ > 0) deal(e, scale * deathOnhit_ * e->maxHp, DamageType::Physical, SrcPassive, true);
        // Sword of Blossoming Dawn's Peppermint: on-hit, heal the most wounded allied champion near you (wiki: "the most
        // wounded and nearest allied champion"). In a 5v5 it heals that teammate, within pepper_range (the item bin's
        // missile castRange, 25000: any distance); outside one there are no teammates, so it counts as heal_shield_out
        // after the Howling Abyss cut. Either way it is an ally heal for what ally heals set off.
        const double pepRaw = amountOf(fx_, "pepper_heal_", nullptr) * hsp_;
        if (pepRaw > 0) {
            if (!tf_) produced(pepRaw * rules_.allyHealMult, false), allyCare(pepRaw * rules_.allyHealMult, false, true);
            else if (teamCare(pepRaw, false, 0, FXOR("pepper_range", 25000.0), true)) allyCare(pepRaw * rules_.allyHealMult, false, true);
        }
    }

    // Pin Cushion: the Nails on one enemy go off (physical damage per Nail) and you gain move speed per Nail for a while.
    void detonateNails(Enemy* e) {
        const int n = e->nails;
        if (n <= 0) return;
        e->nails = 0;
        if (e->alive) deal(e, n * FX("nail_dmg"), DamageType::Physical, SrcItems);
        if (nailMsUntil_ > t_) moveSpeed_ -= nailMs_;
        nailMs_ = n * FX("nail_ms");
        moveSpeed_ += nailMs_;
        nailMsUntil_ = t_ + FXOR("nail_ms_duration", 3);
    }
    void tickNails(double now) {
        if (nailMsUntil_ >= 0 && now >= nailMsUntil_) { moveSpeed_ -= nailMs_; nailMs_ = 0; nailMsUntil_ = -1; }
        if (nailUntil_ >= 0 && now >= nailUntil_) {  // the window closed: every enemy's Nails go off
            nailUntil_ = -1;
            for (auto& o : enemies_) detonateNails(&o);
        }
    }
    void die(double at) {
        if (dying_) return;
        dying_ = true;  // 5v5: its death blast's hits can come back (Thornmail) while it goes down
        for (auto& o : enemies_) detonateNails(&o);  // Pin Cushion: dying sets the Nails off
        // Dive Bomber: you explode for a share of each nearby enemy's max Health as true damage.
        // One explosion per life: a build that dies sooner doesn't get more of them per second.
        if (FX("death_blast_max_hp") > 0) {
            const double life = rules_.deathBlastLife > 0 ? std::min(1.0, at / rules_.deathBlastLife) : 1.0;
            for (Enemy* o : near(me_, FXOR("death_blast_radius", 500))) {
                deal(o, life * FX("death_blast_max_hp") * o->maxHp, DamageType::True, SrcItems);
                ccEnemy(*o, FX("death_blast_cc"), "fear");  // Clown College's Hallucinate fears
            }
        }
        // DropBear: Tibbers lands where you die, damaging and stunning the enemies around you (his chase is not modeled).
        // As Dive Bomber: one per life, scaled down for a short life, so dying sooner doesn't pay.
        if (FX("death_aoe_radius") > 0)
            for (Enemy* o : near(me_, FX("death_aoe_radius"))) {
                const double life = rules_.deathBlastLife > 0 ? std::min(1.0, at / rules_.deathBlastLife) : 1.0;
                deal(o, life * amountOf(fx_, "death_aoe_", o), DamageType::Magic, SrcItems);
                ccEnemy(*o, FX("death_aoe_stun"), "stun");
            }
        dead_ = true;
        res_.died = true;
        res_.timeAlive = at;
        myHp_ = 0;
        recordSelf(at, "death");
        recordPositions(at, true);
        if (tf_) teamDied(at);
    }
    // 5v5: an assist on an enemy champion your team took down (you hurt it, or helped a teammate who did, in the
    // last 10 s): your takedown effects go off, as for a kill of your own, without the kill-only ones.
    void assist(Enemy& fallen, double at) {
        if (dead_) return;
        ++res_.assists;
        const double keep = t_;
        t_ = std::max(t_, at);
        fallen.alive = false;
        fallen.respawnAt = 1e18;
        takedownAt_ = fallen.pos;
        takedownTriggers();
        takedownCooldowns();
        essenceReset();
        takedownBlast(fallen.pos);
        if (!hasPrimary()) { primary_ = nearestAlive(me_); recordFocus(); }
        t_ = keep;
    }

    // Waiting to revive as an untargetable one (Zilean's Chronoshift, Zac's Cell Division, Zaahen; targetability.json
    // "revives"): enemies hold their spells; it doesn't destroy the targeted missiles already on their way (League wiki).
    void reviveVeil(double at) {
        if (!meUntargetable(at)) untargetFrom_ = at;
        untargetUntil_ = std::max(untargetUntil_, reviveAt_);
        untargetKeeps_ = true;
        traceVeil(-1, VeilKind::Stasis, at, reviveAt_);
    }
    // Lethal damage at time `at`: true if a passive or the ultimate keeps the champion going.
    bool cheatDeath(double at) {
        // Totentanz first: a summoner spell pressed before the blow lands. Then the kit's own death passive (Karthus,
        // Sion, Kog'Maw), then Hellbent's revive; a kit that keeps acting after death gets the revive when that time
        // runs out (advance), so the two don't cancel each other out. ASSUMPTION: the order of a revive and a death
        // passive (the League wiki isn't read here); either order gives each its one use.
        if (danceCheat(at)) return true;
        if (kitCheatDeath(at)) return true;
        return reviveCheat(at);
    }
    bool danceCheat(double at) {
        // Totentanz (A Dance with Death, summoner spell): Unkillable at dance_min_hp for dance_duration; a takedown in
        // that time heals and ends it (onKill), otherwise you die when it runs out. ASSUMPTION: cast on the hit that
        // would kill (like Hellbent's revive), when it is back (dance_cd, ready at the fight's start as often as
        // fight_ready_by_cooldown says).
        if (FX("dance_duration") > 0 && !danceOn_ && at >= danceReady_) {
            danceReady_ = 1e18;
            danceOn_ = true;
            myHp_ = std::max(1.0, FX("dance_min_hp"));
            invulnUntil_ = deadUntil_ = dieAt_ = at + FX("dance_duration");
            recordSelf(at, "defy");
            return true;
        }
        return false;
    }
    bool reviveCheat(double at) {
        // Hellbent: revive once, a few seconds later, with a share of max Health.
        if (augReviveUsed_ || FX("revive_frac") <= 0 || at < reviveReady_) return false;
        if (FX("revive_stacks") > 0 && (hellN_ < static_cast<int>(FX("revive_stacks")) || at - hellAt_ > FX("revive_stack_time")))
            return false;
        augReviveUsed_ = augRevive_ = true;
        reviveFrac_ = FX("revive_frac");
        invulnUntil_ = deadUntil_ = reviveAt_ = at + FX("revive_delay");
        cc_.push_back({at, reviveAt_});
        recordSelf(at, "defy");
        return true;
    }
    bool kitCheatDeath(double at) {
        if (deathUsed_ || (ch_.deathAct <= 0 && ch_.reviveFrac <= 0)) return false;
        if (ch_.deathNeedsStacks > 0) {  // not ready: the passive isn't used up, it can still save a later death
            int n = 0;
            for (Stack& s : stacks_)  // the kit's own stacks (same trigger and cap as the kit's "stack_" keys)
                if (s.p == "stack_" && get(*s.fx, "stack_max") == get(ch_.kitEffects, "stack_max") &&
                    get(*s.fx, "stack_on") == get(ch_.kitEffects, "stack_on")) { expireStack(s); n = std::max(n, s.n); }
            if (n < ch_.deathNeedsStacks) return false;
        }
        deathUsed_ = true;
        if (ch_.deathNeedsR) {
            size_t r = ch_.abilities.size();
            for (size_t i = 0; i < ch_.abilities.size(); ++i)
                if (ch_.abilities[i].slot == 'R') r = i;
            if (r == ch_.abilities.size() || readyAt_[r] > at) return false;
            readyAt_[r] = at + cooldownOf(ch_.abilities[r]);
        }
        if (!rng_.chance(ch_.deathChance)) return false;
        if (ch_.deathAct > 0) {  // keeps fighting, then dies
            deathActing_ = true;
            invulnUntil_ = dieAt_ = at + ch_.deathAct;
            if (!ch_.deathNeedsR) deadUntil_ = dieAt_;
            myHp_ = 1;
            if (ch_.deathAs > 0) { asCap_ = ch_.deathAs; tempAs_ += 100; updateAs(); }  // pinned to the cap
            deathOnhit_ = ch_.deathOnhitMaxHp;
            if (!ch_.deathAbilities) readyAt_.assign(readyAt_.size(), 1e18);
        } else {  // down (can't act, be hurt or targeted), then back with some Health
            reviveFrac_ = ch_.reviveFrac;
            invulnUntil_ = deadUntil_ = reviveAt_ = at + ch_.reviveDelay;
            cc_.push_back({at, at + ch_.reviveDelay});
            if (ch_.reviveUntargetable) reviveVeil(at);
        }
        recordSelf(at, "defy");
        return true;
    }

    // Attack wind-up at the current attack speed: the base wind-up, moved toward its share
    // of the faster attack by the champion's wind-up modifier.
    double windupTime() const {
        const double base = ch_.windup / ch_.as;
        return base + (ch_.windup / attackSpeed_ - base) * ch_.windupMod;
    }
    double castTimeOf(const Ability& a) const {
        return a.castFromAttack > 0 ? a.castFromAttack * windupTime() : a.castTime;
    }

    void basicAttack(double windup = 0) {
        tickStacks();
        Enemy* e = &P();
        ++attacks_;
        kitOnAttack();
        if (e->uid != stackUid_) { stackUid_ = e->uid; stackCount_ = 0; }
        ++stackCount_;
        hitStack(e);
        const int every = static_cast<int>(FX("crit_every"));  // Jhin's fourth shot always crits
        bool crit = (every > 0 && attacks_ % every == 0) || rng_.chance(crit_);
        const double critMult = rules_.critMult + critDamage_;
        const int instance = ++castId_;
        // Attack-speed buffs an attack sets off (Yun Tal's Flurry, Guinsoo's Seething Strike) start with it.
        itemAttackBuffs(e, crit);
        // Attacks that crit for part of the critical damage when they wouldn't crit on their own: Sundered Sky's
        // Lightshield Strike (once per 10 s per target) and Fiendhunter Bolts' Opening Barrage after the ultimate;
        // Opening Barrage's attacks that crit anyway deal 15% of the attack again as true damage.
        double hitMult = crit ? critMult : 1.0, barrageTrue = 0;
        bool sky = false;
        if (FX("sky_cd") > 0 && t_ >= e->skyAt) {
            sky = true;
            // Upgrade Sundered Sky shortens the per-target cooldown (sky_cd_cut: 10 s -> 5 s).
            e->skyAt = t_ + itemCd(std::max(0.5, FX("sky_cd") - FX("sky_cd_cut")));
            if (!crit) { crit = true; hitMult = 1.0 + FX("sky_crit") * (critMult - 1.0); }
        }
        if (barrageLeft_ > 0 && t_ <= barrageUntil_) {
            if (!crit) { crit = true; hitMult = 1.0 + FX("barrage_crit") * (critMult - 1.0); }
            else barrageTrue = FX("barrage_true");
            if (--barrageLeft_ == 0) endBarrage();
        }
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "attack"; ev.target = e->uid; ev.flag = crit; ev.amount = windup;
            record(ev);
        }
        // attack_ad_mult / attack_onhit_mult: attacks that are really something else (Azir's soldier stabs:
        // no physical hit of their own, on-hit effects at 50%; the stab is an onhit_every ability).
        // sword_attack_mult: a spread attack whose every bullet lands at melee range (Graves' New Destiny with Draw Your
        // Sword; kit_passives.json).
        const double attackRaw = ad_ * attackMult_ * FXOR("attack_ad_mult", 1.0) * hitMult * (swordMelee_ ? FXOR("sword_attack_mult", 1.0) : 1.0);
        const double hit = deal(e, attackRaw, DamageType::Physical, SrcAttack, true);
        if (crit && FX("crit_bonus_magic") > 0)  // Yunara's Vow of the First Lands: part of the crit as magic
            deal(e, attackRaw * (FX("crit_bonus_magic") + FX("crit_bonus_magic_per_ap") * ap_), DamageType::Magic,
                 SrcPassive);
        if (barrageTrue > 0) deal(e, barrageTrue * attackRaw, DamageType::True, SrcItems);
        if (!openerUsed_) {  // the fight's first attack, after walking in unseen at full Momentum
            openerUsed_ = true;
            const double ship = FX("shipwreck_flat") + FX("shipwreck_base_ad") * baseAd_;  // Dead Man's Plate
            if (ship > 0) deal(e, ship, DamageType::Physical, SrcItems);
            const double night = FX("nightstalker_leth") * lethality_;  // Umbral Glaive
            if (night > 0) deal(e, night, DamageType::True, SrcItems);
        }
        if (formOn() && FX("form_onhit_magic") > 0) {  // Elise's Spider Form: bonus magic damage and a heal
            deal(e, FX("form_onhit_magic") + FX("form_onhit_magic_ap") * ap_, DamageType::Magic, SrcR);
            heal((FX("form_onhit_heal") + FX("form_onhit_heal_ap") * ap_) * hsp_);
        }
        if (sky)  // Lightshield Strike's heal: base AD and missing Health
            heal((FX("sky_heal_base_ad") * baseAd_ + FX("sky_heal_missing") * (maxHp_ - myHp_)) * hsp_);
        if (crit) heal(hit * FX("crit_lifesteal"));  // Soul Siphon
        applyOnHit(e, FXOR("attack_onhit_mult", 1.0));
        // Pin Cushion: each attack in the window plants a Nail; the Nails go off at once if their damage would kill.
        if (nailSlot_ >= 0 && ch_.abilities[static_cast<size_t>(nailSlot_)].onhitEvery > 0 && t_ >= nailNext_) {
            // An attack buff modelled as always-on on-hit damage (Kog'Maw W, Master Yi E) isn't cast: its window opens
            // with the first attack once its cooldown is back.
            const Ability& na = ch_.abilities[static_cast<size_t>(nailSlot_)];
            nailUntil_ = t_ + na.duration;
            nailNext_ = t_ + cooldownOf(na);
        }
        if (t_ < nailUntil_ && e->alive) {
            // A Nail per projectile: an attack buff that fires several (Ashe's Q flurry of 5 arrows, Zeri's Overcharged
            // Burst Fire of 3 rounds; Nico in game 12-24: each arrow and each round plants one). Where attacks are
            // also an ability cast every few attacks (Zeri's Q), only those casts fire the burst; the attacks woven
            // between fire one.
            int shots = 1 + attackShots_;
            for (const auto& ab : ch_.abilities)
                if (ab.castEveryAttacks > 0 && attackCastN_ % ab.castEveryAttacks != 0) shots = 1;
            e->nails += shots;
            if (e->nails * FX("nail_dmg") * physMultOf(*e) >= e->hp) detonateNails(e);
        }
        if (crit && FX("crit_onhit_extra") > 0) onHitAgain(e, FX("crit_onhit_extra"));  // Double Tap
        if (shrink_ > 0) e->shrinkUntil = t_ + FX("shrink_duration");
        // Typhoon: a missile at a second enemy, for part of the attack plus on-hit.
        if (FX("typhoon_ad") > 0)
            for (Enemy* o : near(me_, attackReach() + 300, e)) {
                deal(o, FX("typhoon_ad") * ad_ * (crit ? critMult : 1.0), DamageType::Physical, SrcItems, true);
                onHitAgain(o, 1.0);
                break;
            }
        trigger(OnAttack, e);
        // A kit that dashes with every attack (Kalista's Martial Poise, League wiki) sets off what goes off on dashes
        // (Swift and Safe, Earthwake), each on its own cooldown.
        if (FX("attack_dash") > 0) trigger(OnDash, e);
        if (crit) trigger(OnCrit, e);
        // An attack that is also an ability cast (Zeri's Q every other attack, her passive attacks between): it arms
        // cast-armed augments for the next attack.
        for (const auto& ab : ch_.abilities)
            if (ab.castEveryAttacks > 0 && attackCastN_++ % ab.castEveryAttacks == 0)
                for (auto& tr : trigs_)
                    if (get(*tr.fx, "trig_cast_window") > 0) tr.armedAt = t_;
        if (cleanCuts_ > 0 && t_ < cleanCutsUntil_) {  // Clean Cuts: this attack shoots a Feather that stays planted
            --cleanCuts_;
            feathers_.push_back(t_ + FX("feather_duration"));
        }
        // Seconds off an ability's cooldown per attack (Senna Q), and more on a crit (Tryndamere E).
        for (size_t j = 0; j < readyAt_.size(); ++j) {
            const double off = ch_.abilities[j].attackCdr + (crit ? ch_.abilities[j].critRefund : 0.0);
            if (off > 0 && readyAt_[j] > t_ && readyAt_[j] < 1e17) readyAt_[j] = std::max(t_, readyAt_[j] - off);
        }
        // Buffs for the next few attacks (Fiora E, Rengar Q): one fewer; the last one ends it.
        // This attack's own timer was set with the buff on (as in League); the next one's is not.
        bool spent = false;
        for (auto& [ab, left] : buffAttacksLeft_)
            if (left > 0 && --left == 0) {
                spent = true;
                for (auto& b : buffs_)
                    if (b.second == ab) b.first = std::min(b.first, t_);
            }
        if (spent) tickStacks();
        stackEvent(OnAttack);
        if (crit) stackEvent(OnCrit);
        // Guinsoo's Rageblade: at full Seething Strike stacks each attack adds a Phantom stack; the attack after two
        // (every third) applies on-hit effects again.
        if (FX("phantom_every") > 0 && seethe_ >= FXOR("phantom_after", 0) && ++phantomN_ >= FX("phantom_every")) {
            phantomN_ = 0;
            onHitAgain(e, 1.0);
            // Kraken Slayer's stacks count the Phantom Hit (wiki: special-cased; its empowered hit isn't doubled,
            // so the next attack that reaches the count fires it).
            if (hasKraken_) ++kraken_.counter;
        }
        // Terminus' Juxtaposition: hits on it alternate Light and Dark.
        if (FX("juxta_pen") > 0) {
            if (t_ > e->juxtaUntil) e->juxta = 0;
            ++e->juxta;
            e->juxtaUntil = t_ + FXOR("juxta_duration", 5);
        }
        energizedAttack(e);
        eclipseHit(e, instance);
        if (hasKraken_ && ++kraken_.counter >= static_cast<int>(get(*kraken_.fx, "kraken_every")) && e->alive) {
            kraken_.counter = 0;
            const double missing = 1.0 - e->hp / e->maxHp;
            deal(e, get(*kraken_.fx, "kraken_damage") * (1.0 + get(*kraken_.fx, "kraken_missing_amp") * missing),
                 DamageType::Physical, SrcItems, false, FxKraken);
        }
        if (hasStorm_ && ++storm_.counter >= static_cast<int>(get(*storm_.fx, "storm_every")) && e->alive) {
            storm_.counter = 0;
            deal(e, get(*storm_.fx, "storm_magic"), DamageType::Magic, SrcItems, false, FxStorm);
        }
        // Heartsteel: a charged attack per target, on its own per-target cooldown.
        if (FX("heartsteel_cd") > 0 && t_ >= e->heartsteelAt && e->alive) {
            e->heartsteelAt = t_ + itemCd(FX("heartsteel_cd"));
            deal(e, FX("heartsteel_flat") + FX("heartsteel_own_hp") * maxHp_, DamageType::Physical, SrcItems, false, FxHeartsteel);
        }

        if (spellbladeArmed_ && t_ - spellbladeArmedAt_ <= rules_.spellbladeWindow && e->alive) procSpellblade(e);
        // Mercy's Strike: the attack after the bound cast deals a share of the target's max Health (more with heal and
        // shield power) as magic damage. Its 300 range and 75% attack speed for that attack are not modeled.
        if (mercy_ && e->alive) {
            deal(e, (get(*mercy_, "cast_empower_max_hp") + get(*mercy_, "cast_empower_max_hp_per_hsp") * hspStat_) * e->maxHp,
                 DamageType::Magic, SrcItems);
            mercy_ = nullptr;
        }
        // Dual Wield: a second, weaker bolt with partial on-hit.
        if (FX("second_bolt") > 0 && e->alive) {
            deal(e, FX("second_bolt") * ad_ * (crit ? critMult : 1.0), DamageType::Physical, SrcItems, true);
            onHitAgain(e, FX("second_bolt_onhit"));
            // Double Tap: the bolt crits with its attack, so it applies its on-hit an additional time too (Nico
            // 2026-11-29: "Dual wield should follow", as Runaan's bolts below)
            if (crit && FX("crit_onhit_extra") > 0) onHitAgain(e, FX("second_bolt_onhit") * FX("crit_onhit_extra"));
        }
        // Hydras' Cleave (ranged champions get their ranged values: "cleave_ad~ranged"); Titanic Hydra and Ultra
        // Hydra add a share of your max Health.
        cleave(e, 1.0);
        // Runaan's Hurricane's Wind's Fury: bolts at other enemies, which crit only when the attack does and apply
        // on-hit effects.
        if (ranged_ && FX("bolts") > 0) {
            int bolts = static_cast<int>(FX("bolts"));
            for (Enemy* s : near(me_, attackRange_ + rules_.hitbox, e)) {
                if (dot(s->pos - me_, e->pos - me_) < 0) continue;  // only enemies in front of you (wiki: 180 degrees)
                if (bolts-- <= 0) break;
                deal(s, FX("bolts_ad") * ad_ * (crit ? critMult : 1.0), DamageType::Physical, SrcItems, true);
                if (FX("bolts_onhit") > 0) { onHitAgain(s, FX("bolts_onhit")); empowerBolt(s, FX("bolts_onhit")); }
                // Double Tap: a bolt crits with its attack, so it applies on-hit an additional time too (Nico
                // 2026-11-29: "Assume double tap works on runaan since online consensus is that it does (as long as
                // bolt crits with attack)"; the wiki text doesn't say either way)
                if (crit && FX("crit_onhit_extra") > 0 && FX("bolts_onhit") > 0)
                    onHitAgain(s, FX("bolts_onhit") * FX("crit_onhit_extra"));
            }
        }
        onhitProcs(e, true);
        if (e->alive) passivesOn(e, true);
        reduceCooldowns(FX("attack_cdr_flat"), FX("attack_cdr_pct"), false, FX("attack_cdr_min"));
    }

    // Attack-speed buffs set off by attacking (item passives).
    void itemAttackBuffs(Enemy* e, bool crit) {
        // Guinsoo's Rageblade's Seething Strike: +x attack speed per attack for a few seconds, up to a cap; the
        // stacks (and Phantom stacks) are lost after a pause.
        if (FX("seethe_as") > 0) {
            if (t_ - lastAttackAt_ > FXOR("seethe_duration", 4)) {
                tempAs_ -= FX("seethe_as") * seethe_;
                seethe_ = phantomN_ = 0;
            }
            if (seethe_ < FXOR("seethe_max", 4)) { ++seethe_; tempAs_ += FX("seethe_as"); }
        }
        lastAttackAt_ = t_;
        // Yun Tal Wildarrows' Flurry: attacking a champion grants attack speed for a while; its cooldown starts
        // on activation and each attack cuts it (more on a crit).
        if (FX("flurry_as") > 0 && e->alive) {
            if (t_ >= flurryReady_) {
                if (flurryUntil_ < t_) tempAs_ += FX("flurry_as");
                flurryUntil_ = t_ + FX("flurry_duration");
                flurryReady_ = t_ + itemCd(FX("flurry_cd"));
            } else {
                flurryReady_ -= crit ? FX("flurry_cdr_crit") : FX("flurry_cdr_hit");
            }
        }
        updateAs();
    }
    void endBarrage() {
        barrageLeft_ = 0;
        tempAs_ -= barrageAs_;
        barrageAs_ = 0;
        updateAs();
    }
    // Item buffs that run out (called with the stacking buffs).
    void expireItemBuffs() {
        bool changed = false;
        if (flurryUntil_ >= 0 && t_ >= flurryUntil_) { tempAs_ -= FX("flurry_as"); flurryUntil_ = -1; changed = true; }
        if (overdriveUntil_ >= 0 && t_ >= overdriveUntil_) { tempAs_ -= FX("overdrive_as"); overdriveUntil_ = -1; changed = true; }
        if (barrageLeft_ > 0 && t_ > barrageUntil_) { endBarrage(); changed = false; }
        if (focusN_ > 0 && t_ > focusUntil_) focusN_ = 0;
        if (changed) updateAs();
    }
    // Item passives on casting your ultimate: Experimental Hexplate's Overdrive, Fiendhunter Bolts' Opening Barrage.
    void itemUltimate() {
        if (FX("overdrive_as") > 0 && t_ >= overdriveReady_) {
            overdriveReady_ = t_ + itemCd(FX("overdrive_cd"));
            if (overdriveUntil_ < t_) tempAs_ += FX("overdrive_as");
            overdriveUntil_ = t_ + FX("overdrive_duration");
            updateAs();
        }
        if (FX("barrage_attacks") > 0 && t_ >= barrageReady_) {
            barrageReady_ = t_ + itemCd(FX("barrage_cd"));
            if (barrageLeft_ > 0) endBarrage();
            barrageLeft_ = static_cast<int>(FX("barrage_attacks"));
            barrageUntil_ = t_ + FXOR("barrage_duration", 8);
            barrageAs_ = FX("barrage_as");
            tempAs_ += barrageAs_;
            updateAs();
        }
    }
    // Eclipse's Ever Rising Moon: two hits from separate attacks or casts on a champion within the window deal
    // a share of its max Health and shield you (once per cooldown).
    void eclipseHit(Enemy* e, int instance) {
        if (!hasEclipse_ || !e->alive || t_ < eclipse_.readyAt) return;
        const Bag& f = *eclipse_.fx;
        if (e->eclipseHitAt >= 0 && t_ - e->eclipseHitAt <= get(f, "maxhp_proc_window", 2) && instance != e->eclipseCast) {
            eclipse_.readyAt = t_ + itemCd(get(f, "maxhp_proc_cd"));
            e->eclipseHitAt = -1;
            deal(e, get(f, "maxhp_proc") * e->maxHp, DamageType::Physical, SrcItems, false, FxEclipse);
            addShield((get(f, "proc_shield_flat") + get(f, "proc_shield_bonus_ad") * bonusAd_) *
                          (ranged_ && get(f, "shield_ranged") > 0 ? get(f, "shield_ranged") : 1.0),
                      get(f, "proc_shield_duration"), 'I');
            return;
        }
        e->eclipseHitAt = t_;
        e->eclipseCast = instance;
    }
    // Energized items: attacks add 6 Energize stacks (plus an item's bonus) and every 24 units moved 1; at 100
    // the next attack (or, with Voltaic Cyclosword, ability damage) sets off every Energized item's effect.
    void energizedAttack(Enemy* e) {
        if (energized_.empty()) return;
        if (energize_ >= 100) { fireEnergized(e); return; }
        energize_ += 6;
        for (const Bag* b : energized_) energize_ += get(*b, "energize_bonus");
    }
    void energizeMoved(double dist) {
        if (!energized_.empty() && dist > 0) energize_ = std::min(100.0, energize_ + dist / 24.0);
    }
    void fireEnergized(Enemy* e) {
        if (energize_ < 100 || !e->alive) return;
        energize_ = 0;
        for (const Bag* b : energized_) {
            const Bag& f = *b;
            if (get(f, "energize_lethality") > 0) {  // Voltaic Cyclosword: Lethality first, then the hit
                energizeLeth_ = get(f, "energize_lethality");
                energizeLethUntil_ = t_ + get(f, "energize_lethality_duration", 4);
            }
            const double magic = get(f, "energize_magic");
            if (magic > 0) {
                // Statikk Shiv's Electrospark chains to more targets, applying on-hit to the ones it bounces to.
                deal(e, magic, DamageType::Magic, SrcItems, false, FxStorm);
                int more = static_cast<int>(get(f, "energize_targets", 1)) - 1;
                // Statikk Shiv: one more target at levels 6, 10 and 14 (the bin's BounceCount breakpoints).
                if (get(f, "energize_targets_grow") > 0) more += (sc_.level >= 6) + (sc_.level >= 10) + (sc_.level >= 14);
                for (Enemy* o : near(e->pos, 500, e)) {
                    if (more-- <= 0) break;
                    deal(o, magic, DamageType::Magic, SrcItems, false, FxStorm);
                    // On-hit to the bounce targets carries an on-hit empowered attack's effect too, as Runaan's bolts
                    // do (game text: "Applies On-Hit effects to secondary bounce targets", same as the bolts').
                    if (get(f, "energize_bounce_onhit") > 0) { onHitAgain(o, 1.0); empowerBolt(o, 1.0); }
                }
            }
            if (get(f, "energize_cur_hp") > 0) deal(e, get(f, "energize_cur_hp") * e->hp, DamageType::Physical, SrcItems, false, FxStorm);
        }
    }

    // Abilities that are on-hit passives: every Nth attack (attack), or every on-hit (an ability
    // that applies on-hit effects: only the every-hit ones). again: on-hit effects applied again (onHitAgain):
    // only the ones that are on-hit effects (data/onhit_effects.json), at the given effectiveness; their every-Nth
    // count counts the application on your main target (Vayne's Silver Bolts: a Phantom Hit adds a stack).
    std::map<const Ability*, int> onhitN_;
    // While an ability applies on-hit effects: what its applications don't set off (Ability::onHitSkip).
    const std::string* onHitSkip_ = nullptr;
    bool skipped(char slot) const { return onHitSkip_ && onHitSkip_->find(slot) != std::string::npos; }
    std::map<const Ability*, double> vulnDotReady_;  // Vulnerability's 5 s per damage-over-time effect
    void onhitProcs(Enemy* e, bool attack, bool again = false, double eff = 1.0, bool primary = true) {
        for (const Ability* a : onhitAbilities_) {
            if (again && (!a->onHitEffect || (!primary && a->onhitEvery > 1) || skipped(a->slot))) continue;
            if (attack || again) {
                if (++onhitN_[a] % a->onhitEvery != 0 || !e->alive) continue;
            } else if (a->onhitEvery != 1 || a->onHitEffect || !e->alive) {  // on-hit effects: onHitAgain did them
                continue;
            }
            const Source src = a->slot == 'Q' ? SrcQ : a->slot == 'W' ? SrcW : a->slot == 'E' ? SrcE : SrcR;
            if (trace_) {
                TraceEvent ev;
                ev.t = t_; ev.kind = "proc"; ev.slot = a->slot; ev.target = e->uid;
                record(ev);
                if (!a->soldierModel.empty()) soldierStab(*a, *e);
            }
            double stacks = 1;
            if (a->ramp > 0) {  // each hit on the same target adds a stack, lost after a pause
                auto& r = ramps_[{e->uid, a}];
                r.first = t_ - r.second > a->ramp ? 1 : r.first + 1;
                r.second = t_;
                stacks = r.first;
            }
            const double spin = a->spinning ? 1 + get(fx_, a->slot == 'R' ? "spin_amp_r" : "spin_amp") : 1;  // Spin To Win
            // An on-hit buff cast every cooldown for `uptime` seconds (Kog'Maw W) is up that share of the time, so
            // its slot's ability haste (Bread and Jam) raises it.
            const double up = a->uptime > 0 ? std::min(1.0, a->uptime / std::max(0.25, cooldownOf(*a))) : 1.0;
            for (const auto& h : a->hits) dealHit(e, hitRaw(h, *e) * abilityAmp_ * stacks * spin * eff * up, h, src);
        }
    }

    // Hydras' Cleave: the other enemies around an on-hit target take a share of it (an on-hit effect, League wiki).
    void cleave(Enemy* e, double eff) {
        if (FX("cleave_ad") > 0 || FX("cleave_own_hp") > 0)
            for (Enemy* s : near(e->pos, 350, e))
                deal(s, (FX("cleave_ad") * ad_ + FX("cleave_own_hp") * maxHp_) * eff, DamageType::Physical, SrcItems, false, FxCleave);
    }

    // On-hit effects applied again, beyond the basic attack's own application: Guinsoo's Phantom Hit, Double Tap,
    // Dual Wield's bolt, Typhoon's missile, Runaan's bolts, Dusk and Dawn, Statikk Shiv's bounces, abilities that
    // apply on-hit effects and Ethereal Weapon. "Applies on-hit effects" is all of them (League wiki, Attack
    // effects): item and augment on-hit damage at the source's effectiveness; the augments that trigger on basic
    // attacks on-hit (trig_onhit_aug, stack_onhit_aug: Firebrand, Third Times the Harm, Light 'Em Up, Master of
    // Duality...), whose every-Nth counts count each application; Mystic Punch; and the champion's own on-hit
    // effects (data/onhit_effects.json `again`). from: the proc that applied them (it doesn't set itself off).
    // Spellblade (Sheen line): the empowered hit, on the next attack after a cast, or (model ethereal_spellblade) on an
    // ability's own on-hit through Ethereal Weapon.
    void procSpellblade(Enemy* e) {
        const Bag& f = *spellblade_;
        // Essence Reaver: plus a flat amount by crit chance (0.5 per 1%).
        const double dmg = get(f, "spellblade_base_ad") * baseAd_ + get(f, "spellblade_bonus_ad") * bonusAd_ +
                           get(f, "spellblade_ap") * ap_ + get(f, "spellblade_crit_flat") * crit_;
        // Upgrade Sheen: a share of the target's max Health on top, and a heal for a share of it.
        const double maxHpPart = FX("spellblade_max_hp") * e->maxHp, healPart = FX("spellblade_heal_max_hp") * e->maxHp;
        deal(e, dmg + maxHpPart, get(f, "spellblade_magic") > 0 ? DamageType::Magic : DamageType::Physical, SrcItems, false, FxSpellblade);
        if (healPart > 0) heal(healPart);
        // Dusk and Dawn: a heal, and on-hit effects again.
        const double bladeHeal = get(f, "spellblade_heal_ap") * ap_ + get(f, "spellblade_heal_bonus_hp") * bonusHp_;
        if (bladeHeal > 0) heal(bladeHeal * hsp_);
        spellbladeArmed_ = false;
        spellbladeReady_ = t_ + itemCd(get(f, "spellblade_cd"));
        if (get(f, "spellblade_onhit") > 0) {
            // Its repeat on-hit is the attack's on-hit again, so a kit that stacks from basic attacks on-hit on that
            // target counts it too (Nico in game 2026-12-11: Gwen gets a second Snippy stack from it).
            if (e->uid == stackUid_) ++stackCount_;
            // The wiki (Dusk and Dawn notes): the repeat turns every on-hit effect it applies into the spellblade's own
            // damage type.
            repeatType_ = get(f, "spellblade_magic") > 0 ? DamageType::Magic : DamageType::Physical;
            onHitAgain(e, get(f, "spellblade_onhit"));
            repeatType_.reset();
        }
    }
    void onHitAgain(Enemy* e, double eff, const Trig* from = nullptr) {
        if (!e || !e->alive || eff <= 0) return;
        // Verified by Nico from his games (2026-12-05; model ethereal_spellblade): an ability's on-hit through Ethereal
        // Weapon is "the next on-hit trigger after casting an ability" (wiki Spellblade), so it sets off an armed Spellblade.
        if (from && rules_.etherealSpellblade > 0 && spellbladeArmed_ && static_cast<int>(get(*from->fx, "trig_on")) == OnAbility &&
            t_ - spellbladeArmedAt_ <= rules_.spellbladeWindow)
            procSpellblade(e);
        if (!e->alive) return;
        // A stored "next Attack deals ... On-Hit" effect (trig_onhit_empower: The Boom and the Bass, Sap Magic) is used
        // up by the next on-hit trigger after an ability cast (model ability_onhit_empowered): an ability's own on-hit
        // application (Akshan E, Ezreal Q) or one through Ethereal Weapon or BEES!!!, at that application's
        // effectiveness, as Spellblade is (ethereal_spellblade). Nico in game 2026-12-11 ("Boom and the Bass triggers off
        // abilities with ethereal I think"); the game text says only "your next Attack".
        if (rules_.abilityOnhitEmpowered > 0 && !boltEmpower_ &&
            (abilityOnHitCall_ || (from && static_cast<int>(get(*from->fx, "trig_on")) == OnAbility)))
            for (auto& tr : trigs_)
                if (&tr != from && get(*tr.fx, "trig_onhit_empower") > 0 && static_cast<int>(get(*tr.fx, "trig_on")) == OnAttack && e->alive)
                    fireTrig(tr, e, eff);
        if (!e->alive) return;
        applyOnHit(e, eff);
        cleave(e, eff);  // Tiamat, Stridebreaker and Titanic Hydra's Cleave apply again (wiki Phantom Hit record)
        // Counted procs (every Nth on-hit: Third Times the Harm, Light 'Em Up) and stacks count on your main target,
        // as the simulator tracks them there; other enemies hit (Runaan's bolts, Typhoon) only take the per-hit ones.
        const bool primary = hasPrimary() && e == &P();
        for (auto& other : trigs_)
            if (&other != from && get(*other.fx, "trig_onhit_aug") > 0 && e->alive && (primary || get(*other.fx, "trig_every", 1) <= 1))
                fireTrig(other, e, eff);
        if (primary) stackEvent(OnHit, nullptr, true);
        // Mystic Punch: basic attacks on-hit take seconds off your cooldowns (Ethereal's ability on-hits too, Nico
        // 2026-11-20, data/cook-builds/MECHANICS.md).
        if (FX("attack_cdr_flat") > 0) reduceCooldowns(FX("attack_cdr_flat"), 0.0, false, FX("attack_cdr_min"));
        if (e->alive) onhitProcs(e, false, true, eff, primary);
        if (e->alive) passivesOn(e, true, true, eff, primary);
    }

    // The champion's passive: an attack (attack = true) or an ability hit landed on e. again: on-hit effects applied
    // again (onHitAgain): only the passives that are on-hit effects, at the given effectiveness; empowered attacks
    // aren't (the first application uses them up, wiki Phantom Hit notes), and counted stacks only on your main
    // target.
    void passivesOn(Enemy* e, bool attack, bool again = false, double eff = 1.0, bool primary = true) {
        for (size_t i = 0; i < ch_.passives.size() && e->alive; ++i) {
            const Passive& p = ch_.passives[i];
            PassiveState& st = passiveState_[i];
            using T = Passive::Trigger;
            if (p.trigger == T::Pickup) continue;  // goes off when a dagger is picked up (pickDagger)
            if (attack ? p.trigger == T::Ability : (p.trigger == T::Attack || p.trigger == T::AfterAbility)) continue;
            if (static_cast<int>(i) == passiveStrike_) continue;  // its own on-hit application doesn't set it off again
            if (again && (!p.onHitEffect || p.trigger == T::AfterAbility || (!primary && p.every > 1) || skipped('I'))) continue;
            if (p.needsStunned && (t_ >= e->ccUntil || e->frozenUsed == e->ccUntil)) continue;
            if (p.readySlot && !slotReady(p.readySlot)) continue;  // Static Field: only while R is off cooldown
            // Samira's blade: attacks only on targets within reach (edge to edge, ASSUMPTION: the wiki doesn't say which),
            // ability hits only from the listed abilities.
            if (attack && p.within > 0 && distTo(*e) - rules_.hitbox > p.within) continue;
            if (!attack && !p.slots.empty() && p.slots.find(curSlot_) == std::string::npos) continue;
            if (p.stackTick > 0) {
                // A stack on the target; one strikes it every stackTick seconds (zapPassives). On-hit effects applied
                // again (Blade Waltz, Statikk Shiv's bounces) add a whole stack. ASSUMPTION: their reduced
                // effectiveness doesn't shrink the later strike (the wiki doesn't say).
                auto& z = st.zaps[e->uid];
                if (z.first == 0) z.second = t_ + p.stackTick;
                ++z.first;
                continue;
            }
            int leg = -1;
            if (p.legs > 0) {
                const Vec d = e->pos - me_;
                const double a = std::atan2(d.y, d.x) + 3.141592653589793;  // 0..2pi, the world's fixed directions
                leg = std::min(p.legs - 1, static_cast<int>(a / (2 * 3.141592653589793) * p.legs));
            }
            double& ready = leg >= 0 ? st.legReady[leg] : p.perTarget ? st.targetReady[e->uid] : st.readyAt;
            if (t_ < ready) continue;
            if (p.belowHp > 0 && e->hp > p.belowHp * e->maxHp) continue;
            if (p.trigger == T::AfterAbility) {
                if (p.chargeDuration > 0 && t_ > st.chargesUntil) st.charges = 0;
                if (st.charges <= 0) continue;
                --st.charges;
                if (p.chargedAs > 0 && st.charges == 0) updateAs();
            } else if (++st.count < p.every) {
                continue;
            }
            st.count = 0;
            if (p.needsStunned) e->frozenUsed = e->ccUntil;
            if (p.cooldown > 0) ready = t_ + p.cooldown;
            restore(p.restore);
            if (p.basicCdr > 0)
                for (size_t j = 0; j < readyAt_.size(); ++j)
                    if (ch_.abilities[j].slot != 'R' && readyAt_[j] > t_ && readyAt_[j] < 1e17)
                        readyAt_[j] = std::max(t_, readyAt_[j] - p.basicCdr);
            if (trace_) {
                TraceEvent ev;
                ev.t = t_; ev.kind = "proc"; ev.slot = 'P'; ev.target = e->uid;
                record(ev);
            }
            std::vector<Enemy*> targets{e};
            if (p.lineLength > 0) {
                // A wave launched from you through the target: every enemy within its width (widening by its
                // angle) along its length.
                const Vec d = e->pos - me_;
                const double dl = len(d);
                if (dl > 0) {
                    const Vec u = d * (1.0 / dl);
                    const double half = p.lineAngle / 2 * 3.14159265358979 / 180;  // tan from detmath's cos (no std::tan, #902)
                    const double spread = detmath::cos(1.5707963267948966 - half) / detmath::cos(half);
                    for (Enemy& o : enemies_) {
                        if (!o.alive || &o == e) continue;
                        const Vec r = o.pos - me_;
                        const double along = dot(r, u);
                        if (along < 0 || along > p.lineLength) continue;
                        if (std::abs(cross(u, r)) <= p.lineWidth / 2 + along * spread + rules_.hitbox) targets.push_back(&o);
                    }
                }
            } else if (p.aoe || !p.aoeHits.empty())
                for (Enemy* o : near(e->pos, p.aoeHits.empty() ? 350 : p.aoeRadius, e)) targets.push_back(o);
            // A passive that is a strike of its own (passives.json onhit / crits, League wiki kit data): it rolls its
            // own crit like an attack, and applies on-hit effects on every enemy it hits (Master Yi's Double Strike,
            // Akshan's second shot, Nocturne's Umbra Blades). Petricite Burst crits on its own target only, at its own
            // (bugged) multiplier: expected crit.
            const double critF = p.crits ? 1.0 + crit_ * (rules_.critMult + critDamage_ - 1.0) : 1.0;
            const double ownCrit = p.critMult > 0 ? 1.0 + crit_ * (p.critMult + critDamage_ - 1.0) : 1.0;
            carveSeparate_ = attack && p.ownInstance;
            for (Enemy* t : targets) {
                const double missing = t->maxHp > 0 ? 1.0 - t->hp / t->maxHp : 0.0;
                const double byMissing = 1.0 + p.missingAmp * (p.missingMax > 0 ? std::min(missing, p.missingMax) : missing);
                double dealt = 0;
                for (const auto& h : (t != e && !p.aoeHits.empty()) ? p.aoeHits : p.hits)
                    if (t->alive) dealt += dealHit(t, hitRaw(h, *t) * eff * critF * byMissing * (t == e ? ownCrit : 1.0), h, SrcPassive);
                // A passive whose damage applies life steal (League wiki kit text) heals from it like an attack.
                if (p.lifestealEff > 0 && lifesteal_ > 0) heal(dealt * p.lifestealEff * lifesteal_ * vampStat(), true);
                if (p.onHitEff > 0 && !again && t->alive) {
                    passiveStrike_ = static_cast<int>(i);
                    onHitAgain(t, p.onHitEff * eff);
                    passiveStrike_ = -1;
                }
            }
            carveSeparate_ = false;
            if (attack && !again)
                for (int r = 0; r < p.onHitExtra && e->alive; ++r) onHitAgain(e, 1.0);  // Colossal Smash (bug)
        }
    }
    int passiveStrike_ = -1;  // the passive whose own strike is applying on-hit effects right now
    // Abilities charge "after using an Ability" passives (Riven, Zoe, Lucian...).
    void passivesCast(int casts = 1, bool hit = true) {
        for (size_t i = 0; i < ch_.passives.size(); ++i) {
            const Passive& p = ch_.passives[i];
            if (p.trigger != Passive::Trigger::AfterAbility || (p.needsHit && !hit)) continue;
            PassiveState& st = passiveState_[i];
            if (p.chargeDuration > 0 && t_ > st.chargesUntil) st.charges = 0;
            const bool had = st.charges > 0;
            st.charges = std::min(p.maxCharges, st.charges + p.charges * casts);
            st.chargesUntil = t_ + p.chargeDuration;
            if (p.chargedAs > 0 && !had) updateAs();
        }
    }
    // Bonus attack speed from passives while they hold a charge (Sylas: 125% while he has at least one).
    double chargedAs() const {
        double as = 0;
        for (size_t i = 0; i < ch_.passives.size() && i < passiveState_.size(); ++i) {
            const Passive& p = ch_.passives[i];
            const PassiveState& st = passiveState_[i];
            if (p.chargedAs > 0 && st.charges > 0 && (p.chargeDuration <= 0 || t_ <= st.chargesUntil)) as += p.chargedAs;
        }
        return as;
    }
    struct PassiveState {
        int count = 0, charges = 0;
        double readyAt = 0, chargesUntil = 0;
        std::map<int, double> targetReady, legReady;
        std::map<int, std::pair<int, double>> zaps;  // stackTick: stacks on each enemy and when the next one strikes
    };
    bool slotReady(char slot) const {
        for (size_t j = 0; j < readyAt_.size() && j < ch_.abilities.size(); ++j)
            if (ch_.abilities[j].slot == slot) return readyAt_[j] <= t_;
        return false;
    }
    // Static Field's stacks strike, one per enemy every stackTick seconds, up to `until`, as the ability's damage when
    // abilityDamage. The stacks keep striking after the ability is cast (wiki: consumed while the target is afflicted).
    void zapPassives(double until) {
        for (size_t i = 0; i < ch_.passives.size() && i < passiveState_.size(); ++i) {
            const Passive& p = ch_.passives[i];
            if (p.stackTick <= 0) continue;
            for (auto& [uid, z] : passiveState_[i].zaps) {
                Enemy* e = nullptr;
                for (Enemy& o : enemies_)
                    if (o.uid == uid) e = &o;
                while (z.first > 0 && z.second <= until + 1e-9) {
                    --z.first;
                    z.second += p.stackTick;
                    if (!e || !e->alive) { z.first = 0; break; }  // a dead target's stacks are gone
                    const char was = curSlot_;
                    if (p.abilityDamage) curSlot_ = p.readySlot ? p.readySlot : 'R';
                    const Source src = !p.abilityDamage ? SrcPassive : curSlot_ == 'Q' ? SrcQ : curSlot_ == 'W' ? SrcW
                                       : curSlot_ == 'E' ? SrcE : SrcR;
                    const double amp = p.abilityDamage ? abilityAmp_ * abilityCritFactor() : 1.0;
                    for (const auto& h : p.hits)
                        if (e->alive) dealHit(e, hitRaw(h, *e) * amp, h, src);
                    if (p.abilityDamage && e->alive) onAbilityDamage(e, false);
                    if (p.abilityDamage && e->alive) trigger(OnAbility, e);
                    curSlot_ = was;
                }
            }
        }
    }
    std::vector<PassiveState> passiveState_;

    // Blackfire Torch: burn_ap_stack more Ability Power for each enemy champion your burn is on (APPerStack).
    double burnApOn_ = 0;
    void burnAp(double now) {
        const double per = FX("burn_ap_stack");
        if (per <= 0) return;
        int n = 0;
        for (const auto& e : enemies_)
            if (e.alive && now < e.burnUntil) ++n;
        const double want = per * n * (ap_ - burnApOn_);
        ap_ += want - burnApOn_;
        burnApOn_ = want;
    }

    void tickAuras(double until) {
        burnAp(until);
        zapPassives(until);
        if (windowPending_ && until >= rWindowUntil_) {  // It's Killing Time: the marks detonate
            windowPending_ = false;
            for (Enemy& e : enemies_) {
                const double stored = std::exchange(e.killStore, 0.0);
                if (!e.alive || stored <= 0) continue;
                const double tm = t_ < e.debuffUntil ? debuffedMult(e, DamageType::True) : e.trueMult;
                // Item and augment damage carries Forged By The Master's amp, and the call adds it again: take it off once.
                deal(&e, stored / std::max(1e-9, tm) / itemAmp_, DamageType::True, SrcItems);
            }
        }
        if (until <= auraClock_) return;
        const double dt = until - auraClock_;
        auraClock_ = until;
        // Unending Despair: drains bonus Health from everyone in range on a short cooldown, and heals you for a
        // multiple of what it drained (item bin HealMultiplier, 250%).
        if (FX("drain_cd") > 0) {
            double drained = 0;
            for (Enemy* e : near(me_, FX("drain_range")))
                drained += deal(e, FX("drain_bonus_hp") * bonusHp_ / itemCd(FX("drain_cd")) * dt, DamageType::Magic, SrcItems, false, FxDrain);
            if (drained > 0 && FX("drain_heal") > 0) heal(drained * FX("drain_heal"));
        }
        tickPet(until);
        if (auraDps_ <= 0 && auraHits_.empty()) return;
        // Auras burn whoever stands close: item auras (Sunfire) reach 325, ability
        // auras their own radius.
        if (auraDps_ > 0)
            for (Enemy* e : near(me_, 325)) deal(e, auraDps_ * dt, DamageType::Magic, SrcItems, false, FxAura);
        for (const auto& [a, h] : auraHits_) {
            const Source src = a->slot == 'Q' ? SrcQ : a->slot == 'W' ? SrcW : a->slot == 'E' ? SrcE : SrcR;
            Vec at;
            const bool centered = auraCenter(*a, at, until);
            if (a->trail <= 0 && a->linger <= 0) {
                if (!centered) continue;
                const double form = a->placed ? (until - placed_[a].since < a->placedForm ? a->placedForming : a->placedFormed) : 1.0;
                for (Enemy* e : near(at, auraRadius(*a))) {
                    deal(e, hitRaw(*h, *e) * abilityAmp_ * form * dt, h->type, src);
                    if (e->alive) onAbilityDamage(e, false);  // a damage-over-time ability still lights Liandry's
                    if (e->alive) dotOnHit(e);
                }
                continue;
            }
            // A cloud left along your path, and a poison that keeps ticking after the target leaves it.
            auto& path = auraTrail_[a];
            if (a->trail > 0 && (path.empty() || until - path.back().first >= 0.25)) path.push_back({until, me_});
            while (!path.empty() && until - path.front().first > a->trail) path.pop_front();
            const double r = auraRadius(*a) + rules_.hitbox;
            for (size_t i = 0; i < enemies_.size(); ++i) {
                Enemy& e = enemies_[i];
                if (!e.alive) continue;
                bool in = centered && len(e.pos - at) <= r;
                for (size_t j = 0; !in && j < path.size(); ++j) in = len(e.pos - path[j].second) <= r;
                auto& last = auraLast_[{a, i}];
                if (in) last = until;
                else if (last <= 0 || until - last > a->linger) continue;
                deal(&e, hitRaw(*h, e) * abilityAmp_ * dt, h->type, src);
                if (e.alive) onAbilityDamage(&e, false);
                if (e.alive) dotOnHit(&e);
            }
        }
        if (trace_) traceToggles();
    }
    static double auraRadius(const Ability& a) {
        if (a.toggle && a.geo.shape == Shape::Circle) return a.geo.radius;
        return a.geo.shape == Shape::Circle && a.geo.onSelf ? a.geo.radius : 350.0;
    }
    // Where an aura burns: around you, or for a placed toggle (Anivia R) on your target
    // while it stands within cast range.
    bool auraCenter(const Ability& a, Vec& at, double now = -1) {
        at = me_;
        if (!a.toggle || a.geo.onSelf || a.geo.shape != Shape::Circle) return true;
        if (a.placed) return placedCenter(a, at, now < 0 ? t_ : now);
        if (!hasPrimary() || distTo(P()) > a.geo.range + a.geo.radius) return false;
        at = P().pos;
        return true;
    }
    // A placed toggle (Anivia R) stands where it was put. The player places it on the target once it is in
    // range and the cooldown is up, keeps it while an enemy stands in it (a second's grace), and loses it to hard
    // crowd control, walking out of its tether or running out of mana; the cooldown starts when it ends.
    bool placedCenter(const Ability& a, Vec& at, double now) {
        Placed& p = placed_[&a];
        const double dt = p.clock < 0 ? 0.0 : std::max(0.0, now - p.clock);
        p.clock = now;
        if (p.on) {
            bool end = inCc(now) || len(me_ - p.at) > a.placedTether;
            if (a.placedDrain > 0 && dt > 0) {
                if (manaAt(now) < a.placedDrain * dt) end = true;
                else spend(a.placedDrain * dt, now);
            }
            if (!near(p.at, auraRadius(a)).empty()) p.lastIn = now;
            else if (now - p.lastIn > 1.0) end = true;
            if (end) { p.on = false; p.readyAt = now + a.cooldown; }
        }
        if (!p.on) {
            if (now < p.readyAt || inCc(now) || !hasPrimary() || distTo(P()) > a.geo.range + a.geo.radius) return false;
            if (a.cost > 0) {
                if (manaAt(now) < a.cost) return false;
                spend(a.cost, now);
            }
            p.on = true; p.at = P().pos; p.since = now; p.lastIn = now;
            if (a.slot == 'R') ultEvent(now);
        }
        at = p.at;
        return true;
    }
    // The replay shows a toggle switching on (a cast, then its ring stays up) when an enemy comes
    // into its reach, and off once nobody has been there for a second and a half.
    std::map<char, double> toggleSeen_;
    std::set<char> toggleOn_;
    void traceToggles() {
        for (const Ability& a : ch_.abilities) {
            if (!a.toggle) continue;
            Vec at;
            // A placed toggle is read as it stands (looking must not move its clock or spend mana).
            const auto pl = placed_.find(&a);
            const bool centered = a.placed ? pl != placed_.end() && pl->second.on && ((at = pl->second.at), true) : auraCenter(a, at);
            if (centered && !near(at, auraRadius(a)).empty()) toggleSeen_[a.slot] = t_;
            const bool on = toggleSeen_.count(a.slot) && t_ - toggleSeen_[a.slot] < 1.5;
            if (on == static_cast<bool>(toggleOn_.count(a.slot))) continue;
            if (on) toggleOn_.insert(a.slot); else toggleOn_.erase(a.slot);
            TraceEvent ev;
            const bool placed = !a.geo.onSelf && hasPrimary();
            ev.t = t_; ev.kind = "toggle"; ev.slot = a.slot; ev.flag = on; ev.amount = auraRadius(a);
            if (placed) ev.target = P().uid;
            record(ev);
            if (!on) continue;
            TraceEvent cast;
            cast.t = t_; cast.kind = "cast"; cast.slot = a.slot; cast.flag = true; cast.text = placed ? "circle" : "self";
            cast.x = placed ? P().pos.x : me_.x; cast.y = placed ? P().pos.y : me_.y;
            if (placed) cast.target = P().uid;
            record(cast);
        }
    }

    // Ability haste on one ability: the build's, plus haste for that slot, dashes or the
    // augment on it; Ult Bot puts all of it (half again) on the ultimate.
    // Surge Field: a summoner-spell zone cast as the fight opens (zone_duration seconds from the first hit; before it
    // counts too, the cast being the engage). Its cooldown starts when the zone ends, so it's up once per fight.
    bool inZone() const { return firstHitAt_ < 0 || t_ < firstHitAt_ + zoneFor_; }
    // Basic Ability Haste that comes and goes: Ultimate Awakening's after an ultimate, Surge Field's in its zone.
    double basicAhNow(const Ability& a) const {
        if (a.slot == 'R') return 0.0;
        double h = 0.0;
        if (t_ < rBasicAhUntil_) h += FX("r_basic_ah");
        if (zoneFor_ > 0 && inZone()) h += FX("zone_basic_ah");  // Surge Field's Basic Ability Haste
        return h;
    }
    // Haste for one ability alone (slot haste): Bread and Butter's Q, Spear of Shojin's basic abilities, Dashing's dash,
    // Imperial Mandate's immobilizing abilities, Spin To Win, and the augments bound to it (Pursuit of Haste).
    double slotAh(const Ability& a) const {
        double h = a.slot == 'Q' ? FX("ah_q") : a.slot == 'W' ? FX("ah_w") : a.slot == 'E' ? FX("ah_e") : FX("ah_r");
        if (a.geo.move != Move::None) h += FX("ah_dash");
        if (immobilizes(a)) h += FX("immob_ah");  // Imperial Mandate's Control
        if (a.spinning) h += FX("spin_ah");  // Spin To Win
        for (const auto& bd : bound_)
            if (bd.idx < ch_.abilities.size() && &ch_.abilities[bd.idx] == &a) h += get(*bd.fx, "spell_ah") * questLevels(*bd.fx);
        return h;
    }
    // A quest that pays per level by champion hits with one ability (Pursuit of Haste): the levels done by this fight's
    // game minute (Rules::levelMinutes), at quest_hits_per_min hits a minute from quest_from_minute; level k once
    // quest_hits_l1 + ... + quest_hits_lk hits are in. No quest keys: the reward counts once.
    double questLevels(const Bag& f) const {
        if (get(f, "quest_hits_l1") <= 0) return 1.0;
        const double m = rules_.minuteAt(sc_.level);
        const double hits = (m >= 1e8 ? 1e9 : std::max(0.0, m - get(f, "quest_from_minute")) * get(f, "quest_hits_per_min"));
        double need = 0, levels = 0;
        for (int k = 1; k <= 4; ++k) {
            const double n = get(f, "quest_hits_l" + std::to_string(k));
            if (n <= 0) break;
            need += n;
            if (hits + 1e-9 >= need) levels = k;
        }
        return levels;
    }
    double hasteFor(const Ability& a) const {
        // One Hit Wonder: the chosen ability's cooldown ignores every ability haste: general, basic ability haste and,
        // since 26.24, its slot's own haste ("NEW Effect: Converts slot Ability Haste in addition to Ability Haste",
        // patch 26.24 notes); all of it becomes damage instead (spell_amp_per_ah).
        for (const auto& bd : bound_)
            if (bd.idx < ch_.abilities.size() && &ch_.abilities[bd.idx] == &a && get(*bd.fx, "spell_no_haste") > 0) return 0.0;
        double h = ah_ + slotAh(a) + basicAhNow(a);
        if (ultOnlyHaste_) h = a.slot == 'R' ? 1.5 * h : 0.0;
        return h;
    }
    // A per-stack ability's damage to e with this many stacks, after resists, before amps (the cast choice's estimate).
    double stackCashOf(const Ability& a, const Enemy& e, int stacks) const {
        double phys = 0, magic = 0, tru = 0;
        for (const auto& h : a.hits) {
            if (h.perSecond) continue;
            double r = hitRaw(h, e);
            if (h.calc == a.perStackCalc) r *= stackUnits(a, stacks);
            (h.type == DamageType::Physical ? phys : h.type == DamageType::Magic ? magic : tru) += r;
        }
        return phys * physMultOf(e) + magic * magicMultOf(e) + tru;
    }
    // How many times a per-stack hit counts with this many stacks (Ability::perStackOffset, perStackMax).
    static double stackUnits(const Ability& a, int stacks) {
        const int s = a.perStackMax > 0 ? std::min(stacks, a.perStackMax) : stacks;
        if (a.perStackShare > 0) return 1.0 + a.perStackShare * s;
        return std::max(0, s + a.perStackOffset);
    }
    int stacksFor(size_t i) const {  // attacks on the target since ability i was last cast on it
        if (ch_.abilities[i].perStackFromHits > 0)  // or the target's own stacks from your hits (Hemorrhage)
            return hasPrimary() && P().uid == hitStackUid_ && t_ < hitStackUntil_ ? hitStackN_ : 0;
        const int pre = i < preStacks_.size() ? preStacks_[i] : 0;  // built on minions before the fight
        if (!hasPrimary() || P().uid != stackUid_) return pre;
        return pre + (castStack_[i].first == stackUid_ ? stackCount_ - castStack_[i].second : stackCount_);
    }
    int liveFeathers() {
        feathers_.erase(std::remove_if(feathers_.begin(), feathers_.end(), [this](double until) { return until <= t_; }),
                        feathers_.end());
        return static_cast<int>(feathers_.size());
    }
    // Bladecaller's hits from the planted Feathers, in full-damage units: 1, 0.95, 0.90... down to the floor.
    double featherHits() {
        const int n = liveFeathers();
        double sum = 0;
        for (int k = 0; k < n; ++k) sum += std::max(FXOR("feather_floor", 0.1), 1.0 - FXOR("feather_falloff", 0.05) * k);
        return sum;
    }
    double cooldownOf(const Ability& a) const {
        // Bonus attack speed shortens some cooldowns instead of haste (Yasuo and Yone Q: 1% per 1.67%).
        const double asCut = a.asCdPer > 0 ? std::min(a.asCdMax, a.asCdPer * (bonusAs_ + tempAs_)) : 0.0;
        double base = a.cooldown;
        if (a.selfStackCd > 0) {  // Rampage's stacks cut its base cooldown
            const size_t i = static_cast<size_t>(&a - ch_.abilities.data());
            if (i < ch_.abilities.size()) base = std::max(0.0, base - a.selfStackCd * selfStacks(i));
        }
        if (a.noHaste) return base * (1.0 - asCut);
        return base * (1.0 - asCut) * (1.0 - cdr_) * 100.0 / (100.0 + hasteFor(a));
    }

    // ---- Augment mechanics -------------------------------------------------------------
    enum TrigOn { OnAttack = 1, OnAbility, OnHit, OnCrit, OnImmobilize, OnDash, OnTimer, OnKill, OnShield, OnBound, OnChannel, OnTaken, OnCast };

    // An amount from "<p>flat", "<p>ap", "<p>bonus_ad"... keys (target-based ones need a target).
    double amountOf(const Bag& f, const std::string& p, const Enemy* e) const {
        double v = get(f, p + "flat") + get(f, p + "ap") * ap_ + get(f, p + "ad") * ad_ + get(f, p + "bonus_ad") * bonusAd_ +
                   get(f, p + "own_hp") * maxHp_ + get(f, p + "bonus_hp") * bonusHp_ +
                   get(f, p + "bonus_armor") * bonusArmor_ + get(f, p + "bonus_mr") * bonusMr_ +
                   get(f, p + "max_mana") * maxMana_ + get(f, p + "base_ad") * baseAd_ +
                   get(f, p + "lethality") * lethality_ + get(f, p + "magic_pen") * magicPen_ +
                   get(f, p + "hsp") * hspStat_;
        if (e) v += (get(f, p + "max_hp") + get(f, p + "max_hp_per_ap") * ap_ + get(f, p + "max_hp_per_bonus_ad") * bonusAd_) * e->maxHp +
                    get(f, p + "cur_hp") * e->hp + get(f, p + "missing_hp") * (e->maxHp - e->hp);
        return v;
    }
    DamageType typeOf(double code) const {
        const int c = static_cast<int>(code);
        if (c == 3) return bonusAd_ > ap_ ? DamageType::Physical : DamageType::Magic;  // adaptive
        return c == 0 ? DamageType::Physical : c == 1 ? DamageType::Magic : DamageType::True;
    }

    void trigger(int kind, Enemy* e) {
        if (kind == OnCast)  // each ability cast stores a charge (The Boom and the Bass: 2 at most, 6 s each)
            for (auto& tr : trigs_) {
                const int cap = static_cast<int>(get(*tr.fx, "trig_charges_max"));
                if (cap <= 0) continue;
                tr.charges.push_back(t_ + get(*tr.fx, "trig_charge_duration", 6));
                if (static_cast<int>(tr.charges.size()) > cap) tr.charges.erase(tr.charges.begin());
            }
        for (auto& tr : trigs_) {
            const int on = static_cast<int>(get(*tr.fx, "trig_on"));
            if (on == kind || (on == OnHit && (kind == OnAttack || kind == OnAbility))) fireTrig(tr, e, 1.0);
        }
    }
    // One triggered effect: damage to the target (and enemies around it, or around you), on-hit
    // effects, crowd control, a heal and a shield, on its cooldown (per target when per_target).
    bool fireTrig(Trig& tr, Enemy* e, double scale, double shieldFor = 0) {
        const Bag& f = *tr.fx;
        if (e && !e->alive) return false;
        const bool perTarget = e && get(f, "trig_per_target") > 0;
        // trig_per_cast 1: the lockout belongs to the cast instance (bin PerTargetPerCastIDCooldown): each cast (each
        // attack is its own) can set it off once in that time, other casts aren't held back. With trig_per_target, once
        // per enemy per cast.
        // trig_per_cast 2: the lockout is each ability's own (bin SpellIDCD / PerSpellLockout read as which spell, by slot;
        // the wiki says "per cast instance", and past games fit per ability better: see tools/augment_effects.py).
        const int castKey = get(f, "trig_per_cast") > 1 ? 1000000 + curSlot_ : get(f, "trig_per_cast") > 0 ? castId_ : -1;
        double& ready = castKey >= 0 ? tr.perCast[{castKey, perTarget ? e->uid : -1}]
                        : perTarget ? tr.perTarget[e->uid] : tr.readyAt;
        if (boltEmpower_) return fireTrigEffect(tr, e, scale, shieldFor);
        if (t_ < ready) return false;
        // Armed by an ability cast, for the next attack within the window (The Boom and the Bass, BEES)
        if (get(f, "trig_cast_window") > 0 && (tr.armedAt < 0 || t_ - tr.armedAt > get(f, "trig_cast_window"))) return false;
        if (get(f, "trig_charges_max") > 0) {  // needs a stored charge, the oldest one still running
            while (!tr.charges.empty() && tr.charges.front() < t_) tr.charges.erase(tr.charges.begin());
            if (tr.charges.empty()) return false;
        }
        if (get(f, "trig_below") > 0 && (!e || e->hp > get(f, "trig_below") * e->maxHp)) return false;
        if (get(f, "trig_self_below") > 0 && myHp_ > get(f, "trig_self_below") * maxHp_) return false;
        if (get(f, "trig_min_range") > 0 && (!e || distTo(*e) < get(f, "trig_min_range"))) return false;
        if (get(f, "trig_ult") > 0 && curSlot_ != 'R') return false;  // Malignance's Hatefog: ultimate damage only
        if (get(f, "trig_bound") > 0 && !castingBound(f)) return false;  // Ravenous Bind: only the ability it's on
        if (++tr.counter < static_cast<int>(get(f, "trig_every", 1))) return false;
        tr.counter = 0;
        if (!tr.charges.empty()) {
            tr.charges.erase(tr.charges.begin());
            // The spent charge's move speed (Boom and the Bass: 75-150% decaying over 2 s), counted as half of it for
            // the whole time, the same total.
            // A new one replaces the one still running.
            if (const double ms = get(f, "trig_charge_ms") * msFlat_ * 0.5; ms > 0) {
                auto& b = msBursts_[&f];
                moveSpeed_ += ms - b[1];
                b = {t_ + get(f, "trig_charge_ms_duration", 2), ms};
                if (msToAs_ > 0) updateAs();
            }
        }
        ready = t_ + (tr.item ? itemCd(get(f, "trig_cd")) : get(f, "trig_cd"));
        tr.armedAt = -1;
        tr.firedAt = t_;
        return fireTrigEffect(tr, e, scale, shieldFor);
    }
    bool fireTrigEffect(Trig& tr, Enemy* e, double scale, double shieldFor) {
        const Bag& f = *tr.fx;
        scale *= get(f, "trig_scale", 1.0) * get(f, "trig_chance", 1.0) * (ranged_ ? get(f, "trig_ranged", 1.0) : 1.0);
        if (get(f, "trig_chance_crit") > 0) scale *= std::min(1.0, crit_);  // Salvage the Wreckage: crit chance odds
        std::vector<Enemy*> hit;
        if (get(f, "trig_around_me") > 0) {
            hit = near(me_, get(f, "trig_around_me"));
        } else if (e) {
            hit.push_back(e);
            // trig_radius_per_armor: the area grows with your armor (Armored Impact: +0.5% size per armor, game files)
            const double radius = get(f, "trig_radius") * (1.0 + get(f, "trig_radius_per_armor") * armor_);
            if (radius > 0)
                for (Enemy* o : near(e->pos, radius, e)) hit.push_back(o);
        }
        const double count = get(f, "trig_count", 1) + get(f, "trig_count_per_crit") * crit_;
        // trig_behind_crit: the hit crits for that multiplier (plus bonus crit damage) when it lands from behind, on
        // trig_behind of hits (Clown College's Deceive).
        const double critF = get(f, "trig_can_crit") > 0 ? 1.0 + crit_ * (rules_.critMult + critDamage_ - 1.0)
                             : get(f, "trig_behind_crit") > 0 ? 1.0 + get(f, "trig_behind") * (get(f, "trig_behind_crit") + critDamage_ - 1.0)
                                                              : 1.0;
        const DamageType type = typeOf(get(f, "trig_type", 1));
        const double onhit = get(f, "trig_onhit"), cc = get(f, "trig_cc");
        // Titanic Hydra's and Ultra Hydra's empowered Cleave: other enemies take their own amount ("trig_splash_").
        const bool splash = amountOf(f, "trig_splash_", e) > 0;
        // An inner ring that takes less (Endless Decimation: the handle's 240 radius takes 50%; only enemies on
        // the outer edge heal you and cut the cooldown).
        const double inner = get(f, "trig_inner_radius");
        int outer = 0;
        double dealt = 0;  // for trig_heal_dealt
        for (Enemy* h : hit) {
            if (!h->alive) continue;
            const bool inRing = inner > 0 && distTo(*h) < inner;
            if (!inRing) ++outer;
            double dmg = amountOf(f, splash && h != e ? "trig_splash_" : "trig_", h) * scale * count * critF *
                         (inRing ? get(f, "trig_inner_scale", 1.0) : 1.0);
            double ticks = get(f, "trig_burn_ticks");
            // trig_burn_stack: a Mayhem Burn that "stacks infinitely and refreshes with each application" (wiki;
            // client "infinitely stacking Burn"; V26.15 fixed a shorter burn overwriting the shared duration): each
            // application adds a stack and restarts every stack's timer, so an enemy that stays in range takes more
            // each second. Dealt up front like the simulator's other burns: what this application adds to the burn's
            // remaining damage. dmg is one stack's damage over trig_burn_duration; its ticks count only for the time
            // the burn is extended (Infernal Conduit).
            const double burnFor = get(f, "trig_burn_duration");
            if (get(f, "trig_burn_stack") > 0 && burnFor > 0 && dmg > 0) {
                auto& b = tr.burn[h->uid];
                const double left = std::max(0.0, b.second - t_);
                const int n = left > 0 ? b.first : 0;
                if (n > 0) dmg = (n + 1) * dmg - n * dmg * left / burnFor;
                if (left > 0) ticks *= (burnFor - left) / burnFor;
                b = {n + 1, t_ + burnFor};
            }
            if (dmg > 0) dealt += deal(h, dmg, type, SrcItems);
            // A Burn (Firebrand, Pressure Cooker): each of its ticks cuts basic ability cooldowns with Infernal
            // Conduit ("all of your Burn effects", wiki + client tooltip; item burns don't count).
            if (dmg > 0) queueConduitCut(ticks);
            // A proc that applies on-hit effects (Ethereal Weapon: an ability's on-hit also triggers Mystic Punch
            // and on-hit augments, Nico 2026-11-20, data/cook-builds/MECHANICS.md), unless the ability applied them
            // to this target itself (abilities that apply on-hit effects don't apply them twice).
            // BEES!!!: the swarm's own on-hit applications (trig_onhit_times of them, 40% each), not the ability's.
            const int times = static_cast<int>(get(f, "trig_onhit_times"));
            if (onhit > 0 && times > 0)
                for (int i = 0; i < times && h->alive; ++i) onHitAgain(h, onhit * count, &tr);
            else if (onhit > 0 && h != abilityOnHitOn_)
                onHitAgain(h, onhit * count, &tr);
            if (cc > 0) ccEnemy(*h, cc, "stun");
            if (get(f, "trig_mr_flat") > 0) {  // Malignance's Hatefog: Magic Resist cut while it burns
                h->fogMr = get(f, "trig_mr_flat");
                h->fogUntil = t_ + get(f, "trig_mr_duration", 3);
                dynamicResists_ = true;
            }
            if (get(f, "trig_root") > 0) rootEnemy(*h, get(f, "trig_root"));  // Frost Wraith: held in place, still acts
        }
        const double shield = amountOf(f, "trig_shield_", nullptr) * scale * hsp_;
        if (shield > 0) {
            // A refreshing shield (Rite of Ruin) replaces what's left of the old one, so only the top-up is new.
            const void* refresh = get(f, "trig_shield_refresh") > 0 ? static_cast<const void*>(&f) : nullptr;
            double left = 0;
            if (refresh)
                for (const auto& sh : shields_)
                    if (sh.src == refresh && t_ < sh.until) left += sh.amount / std::max(1e-9, ch_.mayhemShielding * (1.0 + FX("healing_received")));
            produced(std::max(0.0, shield - left), true);
            careShield(shield, std::max(shieldFor, get(f, "trig_shield_duration")), 'I', refresh);
        }
        if (inner > 0 && get(f, "trig_cd_cut_per_outer") > 0 && !boltEmpower_)  // each enemy on the outer edge shortens the cooldown
            (e && get(f, "trig_per_target") > 0 ? tr.perTarget[e->uid] : tr.readyAt) = t_ + (tr.item ? itemCd(1.0) : 1.0) * std::max(get(f, "trig_cd_min"), get(f, "trig_cd") * (1.0 - get(f, "trig_cd_cut_per_outer") * outer));
        const double missingHeal = get(f, "trig_heal_missing") * (maxHp_ - myHp_) * (inner > 0 ? outer : 1);
        const double heal_ = (amountOf(f, "trig_heal_", nullptr) + missingHeal) * scale * hsp_ +
                             get(f, "trig_heal_dealt") * dealt * hsp_;  // Quantum Computing: a share of the damage it dealt
        // trig_heal_once: one heal per cast however many enemies it sets off on (Ravenous Bind: damage to each
        // immobilized enemy, one heal for you).
        const bool healAgain = get(f, "trig_heal_once") > 0 && tr.healCast == castId_;
        if (heal_ > 0 && !healAgain) {
            produced(heal_, false), careHeal(heal_);
            tr.healCast = castId_;
            // trig_heal_allies_radius: the heal also lands on teammates that close to where the enemy fell (Cryptbloom's
            // nova, 5v5 only: outside one there are no teammates and only your own heal counts).
            if (tf_ && get(f, "trig_heal_allies_radius") > 0 && static_cast<int>(get(f, "trig_on")) == OnKill &&
                teamCareAllAt(heal_, false, 0, get(f, "trig_heal_allies_radius"), takedownAt_) > 0)
                allyCare(heal_ * rules_.allyHealMult, false, true);
        }
        // Growth Spurt: max Health for a while (trig_grow_hp_ for trig_grow_duration).
        const double grow = amountOf(f, "trig_grow_hp_", nullptr);
        if (grow > 0) {
            endGrow();
            maxHp_ += grow; bonusHp_ += grow; myHp_ += grow;
            growHp_ = grow;
            growUntil_ = t_ + get(f, "trig_grow_duration");
        }
        return true;
    }
    // Blade Waltz (League wiki; game file ARAM_BladeWaltz): blink to the target, then to the nearest other enemy
    // champion every waltz_every seconds, waltz_hits blinks in all, the last one back on the target; each blink deals
    // the trig_ damage and applies on-hit effects at waltz_onhit, the damage capped at waltz_cap blinks' worth. You
    // are untargetable and can't act while it lasts. Cast when the target is within waltz_range; its cooldown is the
    // summoner spell's, shortened by the Mayhem aura's summoner spell haste (76.5 s -> 45 s, as the wiki says).
    // ASSUMPTIONS (flagged): the blinks land at once rather than every 0.25 s; each enemy blinked to takes an even
    // share of the cap (8 blinks deal 6 blinks' damage); "nearest other" is nearest to the enemy you're on, so with
    // one enemy left every blink goes to it; blink distance charges Energized items like the simulator's dashes.
    bool bladeWaltz(Trig& tr) {
        const Bag& f = *tr.fx;
        const double range = get(f, "waltz_range", 600);
        if (distTo(P()) > range) return false;
        const int hits = std::max(1, static_cast<int>(get(f, "waltz_hits")));
        const double share = std::min(1.0, get(f, "waltz_cap", hits) / hits), onhit = get(f, "waltz_onhit");
        const double dur = get(f, "waltz_every", 0.25) * (hits - 1);
        tr.readyAt = t_ + get(f, "trig_cd") * 100.0 / (100.0 + rules_.summonerHaste);
        Enemy* first = &P();
        std::vector<Enemy*> seq{first};
        Enemy* cur = first;
        for (int i = 1; i < hits - 1; ++i) {
            Enemy* next = cur;
            double best = range + 1;
            for (Enemy& o : enemies_) {
                if (&o == cur || !canHit(o, t_)) continue;
                const double d = len(o.pos - cur->pos);
                if (d < best) { best = d; next = &o; }
            }
            seq.push_back(next);
            cur = next;
        }
        if (hits > 1) seq.push_back(first);
        for (Enemy* o : seq) {
            if (!o->alive) continue;
            energizeMoved(len(o->pos - me_));
            me_ = o->pos;
            clampLane(me_);
            const double dmg = amountOf(f, "trig_", o) * share;
            if (dmg > 0) deal(o, dmg, DamageType::Physical, SrcItems);
            if (onhit > 0 && o->alive) onHitAgain(o, onhit, &tr);
        }
        recordPositions(t_, true);
        if (!meUntargetable(t_)) untargetFrom_ = t_;
        untargetUntil_ = std::max(untargetUntil_, t_ + dur);
        busyUntil_ = onTick(t_ + dur);
        t_ = std::min(busyUntil_, duration_);
        advance(t_);
        nextAttack_ = std::max(nextAttack_, t_);
        return true;
    }

    // A max Health buff running out. ASSUMPTION: you keep the same share of your Health (the League wiki doesn't say).
    void endGrow() {
        if (growHp_ <= 0) return;
        const double before = maxHp_;
        maxHp_ -= growHp_; bonusHp_ -= growHp_;
        myHp_ = std::max(1.0, myHp_ * maxHp_ / before);
        growHp_ = 0;
        growUntil_ = -1;
    }

    // Bolstered on the ability being cast: its shield grows from 0 at full Health to bound_shield_amp at
    // bound_shield_amp_hp of maximum Health and below (by your own Health, also for a shield on an ally: approx).
    double bolsterMult() const {
        for (const auto& bd : bound_) {
            if (bd.idx != curIdx_ || curIdx_ == static_cast<size_t>(-1)) continue;
            const double amp = get(*bd.fx, "bound_shield_amp");
            if (amp <= 0) continue;
            const double thr = std::clamp(get(*bd.fx, "bound_shield_amp_hp"), 0.0, 0.99);
            const double frac = maxHp_ > 0 ? myHp_ / maxHp_ : 1.0;
            return 1.0 + amp * std::clamp((1.0 - frac) / (1.0 - thr), 0.0, 1.0);
        }
        return 1.0;
    }

    // Is the ability being cast the one this augment is bound to (spell_bind)?
    bool castingBound(const Bag& f) const {
        for (const auto& bd : bound_)
            if (bd.fx == &f && bd.idx == curIdx_ && curIdx_ != static_cast<size_t>(-1)) return true;
        return false;
    }

    // only: just the stacks of that augment (an ability's bound augment, on casting it).
    // onHitAgain: on-hit effects applied again: only stacks gained on basic attacks on-hit (stack_onhit_aug).
    void stackEvent(int kind, const Bag* only = nullptr, bool onHitAgain = false, bool perTargetOnly = false) {
        for (auto& s : stacks_) {
            if (only && s.fx != only) continue;
            const Bag& f = *s.fx;
            if (perTargetOnly && get(f, s.p + "per_target") <= 0) continue;
            const int on = static_cast<int>(get(f, s.p + "on"));
            if (onHitAgain ? get(f, s.p + "onhit_aug") <= 0
                           : on != kind && !(on == OnHit && (kind == OnAttack || kind == OnAbility)) &&
                                 !(kind == OnTaken && get(f, s.p + "also_taken") > 0)) continue;
            expireStack(s);
            // stack_per_spell: the lockout is each ability's own (bin SpellIDCD read as which spell).
            double& ready = get(f, s.p + "per_spell") > 0 ? s.slotReady[curSlot_] : s.readyAt;
            if (t_ < ready) continue;
            ready = t_ + get(f, s.p + "cd");
            const double dur = get(f, s.p + "duration");
            s.expire = dur > 0 ? t_ + dur : -1;  // every stack refreshes; none: they last the fight
            if (s.n >= get(f, s.p + "max")) continue;
            ++s.n;
            double ap = get(f, s.p + "ap"), ad = get(f, s.p + "ad") + (s.n == 1 ? get(f, s.p + "first_ad") : 0.0);
            double as = get(f, s.p + "as");
            const double ms = get(f, s.p + "ms");
            if (rules_.convertStacks > 0) {
                // The game converts and amplifies every AD and AP you hold, stacks too (Nico 2026-12-07: Master of
                // Duality's AD from abilities becomes AP with ADAPt, its AP from attacks AD with escAPADe; Rabadon's
                // grows its AP). Same order as the build's own stats above: convert, then amplify.
                if (FX("ap_to_ad") > 0) {
                    ad += ap * (rules_.ampBeforeConvert > 0 ? 1.0 + FX("ap_amp") : 1.0) * FX("ap_to_ad");
                    ap = 0;
                }
                if (FX("ad_to_ap") > 0) { ap += ad * FX("ad_to_ap"); ad = 0; }
                if (FX("ad_to_as") > 0) { as += FX("ad_to_as") * ad; ad = 0; }  // Tickle Monster
                ap *= 1.0 + FX("ap_amp");
                ad *= (1.0 + FX("ad_pct")) * (1.0 + FX("bonus_ad_pct"));
            }
            // Crit from stacks (Rite of Ruin) is doubled by Yasuo's and Yone's passives like any crit, and past
            // 100% it becomes Adaptive Force (the Mayhem rule above); the stack keeps both so they expire together.
            const double rawCrit = get(f, s.p + "crit") * (1.0 + FX("crit_chance_mult"));
            const double crit = std::max(0.0, std::min(rawCrit, 1.0 - crit_));
            const double af = get(f, s.p + "af") + (rawCrit - crit) * 100.0 * rules_.critOverflowAf;
            ap_ += ap; bonusAd_ += ad; ad_ += ad; crit_ += crit; s.crit += crit;
            if (af > 0) addAdaptive(af, &ap, &ad);
            // Armor and Magic Resist per stack (Adamant): bonus resists while the stacks last.
            const double ar = get(f, s.p + "armor"), mr = get(f, s.p + "mr");
            armor_ += ar; bonusArmor_ += ar; mr_ += mr; bonusMr_ += mr;
            if (ar != 0 || mr != 0) refreshMitigation();
            s.ap += ap; s.ad += ad; s.as += as; s.ms += ms; s.armor += ar; s.mr += mr;
            tempAs_ += as;
            moveSpeed_ += ms;
            if (as != 0 || (ms != 0 && msToAs_ > 0)) updateAs();
        }
    }
    void expireStack(Stack& s) {
        if (s.n == 0 || s.expire < 0 || t_ < s.expire) return;
        ap_ -= s.ap; bonusAd_ -= s.ad; ad_ -= s.ad; tempAs_ -= s.as; moveSpeed_ -= s.ms; crit_ -= s.crit;
        armor_ -= s.armor; bonusArmor_ -= s.armor; mr_ -= s.mr; bonusMr_ -= s.mr;
        if (s.armor != 0 || s.mr != 0) refreshMitigation();
        const double ready = s.readyAt;
        s = Stack{s.fx, s.p};
        s.readyAt = ready;
        updateAs();
    }
    void tickStacks() {
        expireItemBuffs();
        for (auto it = msBursts_.begin(); it != msBursts_.end();) {
            if (t_ < it->second[0]) { ++it; continue; }
            moveSpeed_ -= it->second[1];
            it = msBursts_.erase(it);
            if (msToAs_ > 0) updateAs();
        }
        expireCenser();
        for (auto& s : stacks_) expireStack(s);
        bool changed = false;
        for (size_t i = 0; i < buffs_.size();) {
            if (t_ < buffs_[i].first) { ++i; continue; }
            buffEffect(*buffs_[i].second, -1);
            buffs_.erase(buffs_.begin() + static_cast<long>(i));
            changed = true;
        }
        if (changed) updateAs();
    }
    // Starts (sign 1) or ends (sign -1) an ability's self-buff.
    double buffAdOf(const Ability& a) const { return a.buffAd + a.buffBonusAdPct * bonusAd_; }
    void buffEffect(const Ability& a, int sign) {
        if (sign > 0) {
            buffs_.push_back({t_ + a.buffDuration, &a});
            buffGain_[&a] = buffAdOf(a);
            // Bonus move speed as a share adds to the other shares, so it scales the speed before them.
            BuffGain& g = buffGains_[&a];
            g.ms = buffStat(a, "ms") + buffStat(a, "ms_pct") * msFlat_;
            g.armor = buffStat(a, "armor"); g.mr = buffStat(a, "mr"); g.ap = buffStat(a, "ap");
            g.as = buffStat(a, "as") - get(a.buffStats, "as");  // the ratio part; the flat part is buffAs
            // Damage reduction (all, physical or magic), attacks dodged, tenacity, and a share of maximum Health lost
            // or gained while it lasts (K'Sante's All Out: current Health moves with it).
            g.dr = buffStat(a, "damage_reduction"); g.physDr = buffStat(a, "phys_reduction"); g.magicDr = buffStat(a, "magic_reduction");
            g.dodge = get(a.buffStats, "dodge_attacks"); g.tenacity = get(a.buffStats, "tenacity");
            g.hpPct = std::max(-0.9, get(a.buffStats, "max_hp_pct"));
            g.asFlat = a.buffAs; g.vamp = a.buffVamp; g.lifesteal = get(a.buffStats, "lifesteal");
            g.healAmp = a.buffHealAmp; g.attackMult = a.buffAttackMult;
        }
        const BuffGain& g = buffGains_[&a];
        buffDr_ += sign * g.dr; buffPhysDr_ += sign * g.physDr; buffMagicDr_ += sign * g.magicDr;
        buffDodge_ += sign * g.dodge; buffTenacity_ += sign * g.tenacity;
        if (g.hpPct != 0) {
            const double f = sign > 0 ? 1.0 + g.hpPct : 1.0 / (1.0 + g.hpPct);
            maxHp_ *= f; myHp_ *= f;
        }
        moveSpeed_ += sign * g.ms;
        tempAs_ += sign * g.as;
        ap_ += sign * g.ap;
        if (g.armor != 0 || g.mr != 0) {
            armor_ += sign * g.armor; bonusArmor_ += sign * g.armor; mr_ += sign * g.mr; bonusMr_ += sign * g.mr;
            refreshMitigation();
        }
        const double ad = sign * buffGain_[&a];
        ad_ += ad; bonusAd_ += ad;
        // What it gave as it started is what it takes back: the slot may hold another version of the ability by now
        // (Elise's Skittering Frenzy ends after she has turned human).
        tempAs_ += sign * g.asFlat;
        if (a.buffLiftsAsCap) capLiftAs_ += sign * g.asFlat;
        buffVamp_ += sign * g.vamp;
        lifesteal_ += sign * g.lifesteal;
        if (sign > 0 && get(a.buffStats, "attacks") > 0) buffAttacksLeft_[&a] = static_cast<int>(get(a.buffStats, "attacks"));
        buffHealAmp_ += sign * g.healAmp;
        attackMult_ *= sign > 0 ? g.attackMult : 1.0 / g.attackMult;
        if (get(a.buffStats, "shots") > 1) attackShots_ += sign * (static_cast<int>(get(a.buffStats, "shots")) - 1);
    }
    void startBuff(const Ability& a) {
        if (a.buffDuration <= 0) return;
        for (auto& b : buffs_)
            if (b.second == &a) {  // recast: refreshed
                b.first = t_ + a.buffDuration;
                if (get(a.buffStats, "attacks") > 0) buffAttacksLeft_[&a] = static_cast<int>(get(a.buffStats, "attacks"));
                return;
            }
        buffEffect(a, 1);
        updateAs();
    }
    std::map<const Ability*, double> buffGain_;
    std::map<const Ability*, int> buffAttacksLeft_;  // attacks a "next N attacks" buff has left
    struct BuffGain {
        double ms = 0, armor = 0, mr = 0, ap = 0, as = 0, dr = 0, physDr = 0, magicDr = 0, dodge = 0, tenacity = 0, hpPct = 0;
        double asFlat = 0, vamp = 0, lifesteal = 0, healAmp = 0, attackMult = 1;
    };
    double buffDr_ = 0, buffPhysDr_ = 0, buffMagicDr_ = 0, buffDodge_ = 0, buffTenacity_ = 0;
    std::map<const Ability*, BuffGain> buffGains_;
    // A buff's stat: its own number plus its shares of your stats (ms_pct_ap: move speed share per AP).
    double buffStat(const Ability& a, const std::string& k) const {
        double v = get(a.buffStats, k);
        const std::pair<const char*, double> by[] = {{"_ap", ap_}, {"_ad", ad_}, {"_bonus_ad", bonusAd_}, {"_hp", maxHp_},
                                                     {"_bonus_hp", bonusHp_}, {"_bonus_armor", bonusArmor_},
                                                     {"_bonus_mr", bonusMr_}, {"_lethality", lethality_}};
        for (const auto& [suffix, stat] : by) v += get(a.buffStats, k + suffix) * stat;
        return v;
    }
    double fullStackVamp() const {  // Conqueror: heals at full stacks
        double v = 0;
        for (const auto& s : stacks_)
            if (s.n > 0 && s.n >= get(*s.fx, s.p + "max")) v += get(*s.fx, s.p + "full_vamp");
        return v;
    }

    // Your share of enemy damage let through by your resists (as in setupDefences).
    double teamMitigation() const {
        double share = 0, m = 0;
        for (const auto* e : team_) share += e->damageShare;
        if (sc_.teamDrivenDamage && !team_.empty() && share > 0)
            for (const auto* e : team_) m += e->damageShare / share * throughOf(e);
        else if (!team_.empty())
            for (const auto* e : team_) m += throughOf(e) / static_cast<double>(team_.size());
        else
            m = throughOf(nullptr);
        return m;
    }
    void steadfastResist() {
        steadfast_ = true;
        const double before = teamMitigation(), b = FX("steadfast_mr");
        mr_ += b; bonusMr_ += b;
        hspStat_ += FX("hsp_per_resist") * b;
        hsp_ = (1.0 + hspStat_) * healAmp_;
        const double after = teamMitigation();
        mitigation_ *= before > 0 ? after / before : 1.0;
        if (before > 0) { incomingDps_ *= after / before; throughResists_ = std::clamp(throughResists_ * after / before, 1e-6, 1.0); }
    }
    void boostResists() {
        resistBoosted_ = true;
        const double before = teamMitigation(), b = FX("resist_boost");
        armor_ += b * bonusArmor_; mr_ += b * bonusMr_;
        // Protein Shake reads bonus resists, so the boosted resists raise heal and shield power too.
        hspStat_ += FX("hsp_per_resist") * b * (bonusArmor_ + bonusMr_);
        hsp_ = (1.0 + hspStat_) * healAmp_;
        bonusArmor_ *= 1.0 + b; bonusMr_ *= 1.0 + b;
        const double after = teamMitigation();
        mitigation_ *= before > 0 ? after / before : 1.0;
        if (before > 0) { incomingDps_ *= after / before; throughResists_ = std::clamp(throughResists_ * after / before, 1e-6, 1.0); }
    }

    // Damage reached you at `now`: low-Health heals (Dawnbringer's Resolve) and damage-taken triggers.
    // Grit (Sett W) stored from the damage you took: each part counts fully for gritHold seconds,
    // then fades by gritDecay of itself a second; the total is capped at gritCap of max Health.
    std::vector<std::pair<double, double>> grit_;
    bool hasGrit_ = false;
    bool casterKit_ = false;  // ranged, and no ability deals physical damage (Rules::casterAttackRate)
    double attackRate_ = 1.0;  // share of attack windows used: kit attack_rate, else the caster or ranged rate
    double rangedGap_ = 0;     // Rules::rangedAttackGap for a ranged attacker in Realistic mode
    // Rules::castGap after a basic ability's cast (Realistic mode, not on the training dummy; ultimates and auras keep
    // their cooldown).
    double castGapFor(const Ability& a) const {
        return rules_.castGap > 0 && rules_.realistic >= 0.5 && !sc_.fixedTarget && a.slot != 'R' && !a.aura ? rules_.castGap : 0.0;
    }
    double gritNow(const Ability& a, double now) const {
        double g = 0;
        for (const auto& [at, amt] : grit_)
            g += amt * std::clamp(1.0 - a.gritDecay * std::max(0.0, now - at - a.gritHold), 0.0, 1.0);
        return std::min(g, a.gritCap * maxHp_);
    }

    void afterDamageTaken(double now, double taken) {
        const double keep = t_;
        t_ = now;
        if (hasGrit_ && taken > 0) {
            grit_.emplace_back(now, taken);
            // Parts older than any Grit can last (hold + 1/decay, 7.4 s for Sett) are gone.
            while (!grit_.empty() && now - grit_.front().first > 12.0) grit_.erase(grit_.begin());
        }
        if (FX("low_heal_max_hp") > 0 && myHp_ < FX("low_heal_threshold") * maxHp_ && now >= lowHealReady_) {
            lowHealReady_ = now + FX("low_heal_cd");
            if (FX("low_heal_over") > 0) {  // over its duration: a death cuts it short
                lowHealPerSec_ = FX("low_heal_max_hp") * maxHp_ / FX("low_heal_over");
                lowHealUntil_ = now + FX("low_heal_over");
            } else {
                heal(FX("low_heal_max_hp") * maxHp_);
            }
        }
        // Stacks that also build from damage you take (Titan's Resolve: "Dealing and receiving champion damage").
        if (taken > 0) stackEvent(OnTaken);
        for (auto& tr : trigs_) {
            if (static_cast<int>(get(*tr.fx, "trig_on")) != OnTaken) continue;
            tr.taken += taken;
            if (tr.taken < get(*tr.fx, "trig_taken")) continue;
            tr.taken = 0;
            fireTrig(tr, nullptr, 1.0);
        }
        t_ = keep;
    }

    // Your crowd control immunity from now until `until`: crowd control on you in that window is dropped.
    void clearCc(double from, double until) {
        for (auto& [a, b] : cc_)
            if (a >= from && a < until) a = std::min(b, until);
        cc_.erase(std::remove_if(cc_.begin(), cc_.end(), [](const auto& c) { return c.first >= c.second; }), cc_.end());
    }

    // The ultimate cast as an event at `now`, for ultimates cast outside castAbility: a held one pressed for low
    // Health with no hit of its own (Taric R) or self-cast (Lissandra R), a placed toggle switching on (Anivia R),
    // an active that needs a takedown (Bel'Veth R). Augments and items that act on casting R see it.
    void ultEvent(double now) {
        const double keep = t_;
        t_ = now;
        onUltimate({});
        itemUltimate();
        t_ = keep;
    }

    // Augments that act when you cast your ultimate.
    void onUltimate(const std::vector<Enemy*>& hits) {
        const Bag& f = fx_;
        if (get(f, "r_invuln") > 0 && t_ >= rInvulnReady_) {  // Can't Touch This
            rInvulnReady_ = t_ + get(f, "r_invuln_cd");
            invulnUntil_ = std::max(invulnUntil_, t_ + get(f, "r_invuln"));
        }
        if (get(f, "r_shield_max_hp") > 0 && t_ >= rBuffReady_) {  // Final Form
            rBuffReady_ = t_ + get(f, "r_buff_cd");
            addShield(get(f, "r_shield_max_hp") * maxHp_, get(f, "r_buff_duration"), 'R');
            rVampUntil_ = t_ + get(f, "r_buff_duration");
        }
        if (get(f, "r_reduction") > 0 && t_ >= rReductionReady_) {  // Stuck In Here With Me
            rReductionReady_ = t_ + get(f, "r_reduction_cd");
            reductionUntil_ = t_ + get(f, "r_reduction_duration");
        }
        if (get(f, "r_reset_basics") > 0 && t_ >= rAwakenReady_) {  // Ultimate Awakening
            rAwakenReady_ = t_ + get(f, "r_awaken_cd");
            rBasicAhUntil_ = t_ + get(f, "r_basic_ah_duration");
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (ch_.abilities[i].slot != 'R' && readyAt_[i] < 1e17) readyAt_[i] = std::min(readyAt_[i], t_);
        }
        if (get(f, "r_window") > 0 && t_ >= rWindowReady_) {  // It's Killing Time, Surge Field
            rWindowReady_ = t_ + get(f, "r_window_cd");
            rWindowUntil_ = t_ + get(f, "r_window");
            if (rWindowTrue_) {
                windowPending_ = true;
                for (Enemy& e : enemies_) e.killStore = 0;
            }
        }
        if (get(f, "r_cc") > 0 && t_ >= rCcReady_ && !hits.empty()) {  // Fey Magic
            rCcReady_ = t_ + get(f, "r_cc_cd");
            for (Enemy* e : hits) ccEnemy(*e, get(f, "r_cc"), "polymorph");
        }
        if (get(f, "r_unstoppable") > 0 && t_ >= rUnstopReady_) {  // Ultimate Unstoppable
            rUnstopReady_ = t_ + get(f, "r_unstoppable_cd");
            clearCc(t_, t_ + get(f, "r_unstoppable"));
        }
    }

    // After a cast's cooldown starts: refunds and costs.
    // ---- Kits that change their own abilities mid-fight -------------------------------------
    // Viego possesses the champions he kills, Sylas steals ultimates, Aphelios cycles five weapons
    // and Hwei picks one of three spells per slot. Swaps happen between actions (kitTick), never
    // while an ability or attack is still resolving.
    static bool swapsAbilities(const ChampionKit& k) {
        if (get(k.kitEffects, "possess") > 0 || get(k.kitEffects, "hijack") > 0) return true;
        for (const auto& a : k.abilities)
            if (!a.variants.empty() || a.placeholder) return true;
        return false;
    }
    // Abilities another kit's slot can take: ones cast and resolved like any other.
    static bool borrowable(const Ability& a) {
        return !a.aura && !a.toggle && a.onhitEvery == 0 && !a.placeholder && a.petDuration <= 0 && a.afterAttacks == 0;
    }
    void setAbility(size_t i, const Ability& src) {
        Ability& a = own_->abilities[i];
        const char slot = a.slot;
        a = src;
        a.slot = slot;
        a.variants.clear();
    }
    std::vector<int> variantOf_;  // the variant each slot holds (-1: its own ability)
    // A form the ultimate puts on (Yunara's Transcend One's Self): until when. While it lasts each slot
    // with versions holds its first one (Arc of Ruin for W); entering and leaving cut those slots'
    // cooldowns left by r_form_cdr.
    double rFormUntil_ = -1;
    // A form the ultimate toggles (Elise's Spider Form, kit form_swap): each slot with versions keeps a cooldown per
    // form (formReady_: [own, form]), and the slot shows the form's version while she is in it.
    bool inForm_ = false;
    std::vector<std::array<double, 2>> formReady_;
    bool swapForm() const { return get(ch_.kitEffects, "form_swap") > 0; }
    // The toggled form's own attack range (form_attack_range: Elise's Spider Form is melee, Jayce's Cannon ranged).
    double baseAttackRange_ = 125;
    bool baseRanged_ = false;
    void applyFormRange() {
        const double r = get(ch_.kitEffects, "form_attack_range");
        if (!swapForm() || r <= 0) return;
        attackRange_ = inForm_ ? r : baseAttackRange_;
        ranged_ = inForm_ ? r >= 300 : baseRanged_;
    }
    bool formOn() const { return swapForm() ? inForm_ : t_ < rFormUntil_; }
    void formCut() {
        const double cut = get(ch_.kitEffects, "r_form_cdr");
        for (size_t i = 0; i < readyAt_.size(); ++i)
            if (!base_.abilities[i].variants.empty() && readyAt_[i] > t_ && readyAt_[i] < 1e17)
                readyAt_[i] = t_ + (readyAt_[i] - t_) * (1.0 - cut);
    }
    void holdForm() {
        const int want = formOn() ? 0 : -1;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            if (base_.abilities[i].variants.empty() || variantOf_[i] == want) continue;
            if (swapForm()) {
                formReady_.resize(ch_.abilities.size(), {0.0, 0.0});
                formReady_[i][variantOf_[i] + 1] = readyAt_[i];
                readyAt_[i] = formReady_[i][want + 1];
            }
            setAbility(i, want < 0 ? base_.abilities[i] : base_.abilities[i].variants[0]);
            variantOf_[i] = want;
        }
    }
    // Turn when this form's abilities are all down and the other form has one up; with none up in either, rest in
    // the form when form_rest says so (Elise: a spider's attacks are the stronger ones), else stay.
    bool formSwapWanted() const {
        bool here = false, there = false;
        for (size_t j = 0; j < ch_.abilities.size(); ++j) {
            if (base_.abilities[j].variants.empty()) continue;
            if (readyAt_[j] <= t_) here = true;
            if (j >= formReady_.size() || formReady_[j][inForm_ ? 0 : 1] <= t_) there = true;
        }
        const double ranged = get(ch_.kitEffects, "form_ranged");
        if (ranged > 0) {
            // A ranged form and a melee one (form_ranged 1: the starting form is the ranged one, Elise's Human;
            // 2: the toggled one, Jayce's Cannon): poke from the ranged form, and turn melee only when jumped on
            // or to catch an enemy out (one you hold in crowd control), then go back once the melee form's
            // abilities are spent or the reason has passed.
            const bool rangedNow = ranged == 1 ? !inForm_ : inForm_;
            const bool engage = jumpedOn() || caughtOut();
            if (rangedNow) return engage && there;
            return !here && (there || !engage);
        }
        return !here && (there || (!inForm_ && get(ch_.kitEffects, "form_rest") > 0));
    }
    // A melee enemy is on you: within its attack range of you.
    bool jumpedOn() const {
        for (const auto& e : enemies_) {
            if (!e.alive) continue;
            if (len(e.pos - me_) <= 300 + 2 * rules_.hitbox) return true;
        }
        return false;
    }
    // Your target is caught: stunned, rooted or knocked up by you.
    bool caughtOut() const {
        if (!hasPrimary()) return false;
        const Enemy& e = P();
        return e.alive && (t_ < e.ccUntil || t_ < e.rootUntil || t_ < e.airborneUntil || e.hp < 0.35 * e.maxHp);
    }
    void endPets(size_t i) {
        for (PetRun& r : pets_)
            if (r.idx == i) r.until = std::min(r.until, t_);
    }
    // Viego: the kit he wears and until when, and his own while he wears it.
    const EnemyProfile* possessPending_ = nullptr;
    double possessHp_ = 0, possessUntil_ = -1;
    std::vector<Ability> ownAbilities_;
    std::vector<double> ownReady_;
    // Sylas: the enemy whose ultimate he is taking, whether R holds it now, when Hijack is back,
    // and when each enemy can be hijacked again.
    const EnemyProfile* stealPending_ = nullptr;
    bool stolen_ = false, unsteal_ = false;
    double hijackReady_ = 0;
    std::map<const EnemyProfile*, double> hijackedUntil_;
    // Aphelios: Q holds the main-hand weapon's ability and W the off-hand one's (W swaps hands as it
    // casts). Each weapon has its own ammo and cooldown; an empty one goes to the back of the queue.
    bool weapons_ = false;
    size_t weaponQ_ = 0, weaponW_ = 0;
    int mainHand_ = 0, offHand_ = 1;
    std::vector<double> ammo_, weaponReady_;
    std::deque<int> weaponQueue_;

    void setupKitSwaps() {
        if (!own_) return;
        variantOf_.assign(ch_.abilities.size(), -1);
        inForm_ = swapForm() && get(ch_.kitEffects, "form_start") > 0;  // the form a fight opens in (Jayce: Cannon)
        applyFormRange();
        const int weapons = static_cast<int>(get(ch_.kitEffects, "weapons"));
        if (weapons <= 0) return;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            if (ch_.abilities[i].slot == 'Q') weaponQ_ = i;
            if (ch_.abilities[i].slot == 'W') weaponW_ = i;
        }
        const size_t n = base_.abilities[weaponQ_].variants.size();
        if (n < 2 || weaponQ_ == weaponW_ || !ch_.abilities[weaponW_].placeholder) return;
        weapons_ = true;
        ammo_.assign(n, get(ch_.kitEffects, "weapon_ammo", 50));
        weaponReady_.assign(n, 0.0);
        for (int w = 2; w < static_cast<int>(n); ++w) weaponQueue_.push_back(w);
    }

    void kitTick() {
        if (!own_) return;
        if (possessUntil_ >= 0 && t_ >= possessUntil_) endPossession();
        if (possessPending_) possess(std::exchange(possessPending_, nullptr));
        if (stealPending_) steal(std::exchange(stealPending_, nullptr));
        if (unsteal_) {
            unsteal_ = stolen_ = false;
            for (size_t i = 0; i < ch_.abilities.size(); ++i)
                if (ch_.abilities[i].slot == 'R') {
                    setAbility(i, base_.abilities[i]);
                    readyAt_[i] = hijackReady_;
                }
        }
        if (weapons_) {
            holdWeapon(weaponQ_, mainHand_);
            holdWeapon(weaponW_, offHand_);
            return;
        }
        if (get(ch_.kitEffects, "r_form") > 0 || swapForm()) {
            if (rFormUntil_ >= 0 && t_ >= rFormUntil_) {
                rFormUntil_ = -1;
                formCut();
            }
            holdForm();
            return;
        }
        pickVariants();
    }

    // Hwei: each slot casts whichever of its three spells is worth most against the target right now.
    void pickVariants() {
        if (!hasPrimary()) return;
        const Enemy& e = P();
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const auto& vs = base_.abilities[i].variants;
            if (vs.empty() || readyAt_[i] > t_) continue;
            int best = -1;
            double bestV = -1;
            for (size_t j = 0; j < vs.size(); ++j) {
                const double v = variantValue(vs[j], e);
                if (v > bestV + 1e-9) { bestV = v; best = static_cast<int>(j); }
            }
            if (best >= 0 && best != variantOf_[i]) {
                setAbility(i, vs[static_cast<size_t>(best)]);
                variantOf_[i] = best;
            }
        }
    }
    bool heldDown(const Enemy& e) const { return t_ < std::max(e.ccUntil, e.rootUntil); }
    // What a version of an ability is worth on a cast: its damage on the target, a shield when you
    // are below half Health, and (to break ties) how long it holds the target down.
    double variantValue(const Ability& a, const Enemy& e) {
        double v = 0;
        for (const auto& h : a.hits) {
            double raw = hitRaw(h, e);
            if (h.perSecond) raw *= std::min(a.duration > 0 ? a.duration : rules_.dotDuration, cooldownOf(a));
            v += raw;
        }
        const double missing = e.maxHp > 0 ? 1.0 - e.hp / e.maxHp : 0.0;
        if (a.missingAmp > 0 && (!a.missingIsolated || heldDown(e) || near(e.pos, std::max(a.geo.radius, 1.0), &e).empty()))
            v *= 1.0 + a.missingAmp * (a.missingMax > 0 ? std::min(missing, a.missingMax) : missing);
        if (!a.shield.empty() && myHp_ < 0.5 * maxHp_) v += scaled(a.shield) * hsp_;
        if (immobilizes(a)) v += 1e-3 * a.ccDuration;
        return v;
    }

    // Aphelios: a slot shows the weapon in that hand, with that weapon's own cooldown.
    void holdWeapon(size_t i, int w) {
        if (variantOf_[i] == w) return;
        setAbility(i, base_.abilities[weaponQ_].variants[static_cast<size_t>(w)]);
        variantOf_[i] = w;
        readyAt_[i] = std::max(t_, weaponReady_[static_cast<size_t>(w)]);
    }
    void useAmmo(int& hand, double n) {
        auto& left = ammo_[static_cast<size_t>(hand)];
        left -= n;
        if (left > 0) return;
        left = get(ch_.kitEffects, "weapon_ammo", 50);
        weaponQueue_.push_back(hand);
        hand = weaponQueue_.front();
        weaponQueue_.pop_front();
        // The next weapon assembles: its ability starts on a 1.5 s cooldown.
        weaponReady_[static_cast<size_t>(hand)] = std::max(weaponReady_[static_cast<size_t>(hand)], t_ + 1.5);
    }
    void kitOnAttack() {
        if (weapons_) useAmmo(mainHand_, 1);
    }

    // Viego: a champion he kills leaves its soul; he takes its basic abilities for a while
    // (and their cooldowns start fresh), keeping his own ultimate. His own cooldowns keep running.
    void kitOnKill(const Enemy& e) {
        if (!own_ || !e.profile) return;
        if (get(ch_.kitEffects, "possess") > 0) {
            possessPending_ = e.profile;
            possessHp_ = e.maxHp;
            if (soulUid_ >= 0) unsummon(soulUid_, t_);
            soulUid_ = summonAt("viegosoul", e.pos, 0, 0, false);  // he takes it at once (possess)
        }
    }
    int soulUid_ = -1;
    void possess(const EnemyProfile* p) {
        if (soulUid_ >= 0) unsummon(std::exchange(soulUid_, -1), t_);
        const ChampionKit* k = lib_.find(p->id);
        if (!k) return;
        if (possessUntil_ < 0) {
            ownAbilities_ = ch_.abilities;
            ownReady_ = readyAt_;
        }
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            const Ability& mine = ownAbilities_[i];
            if (mine.slot == 'R') {  // a free Heartbreaker, up 1.5 s into the possession
                if (ownReady_[i] < 1e17) readyAt_[i] = t_ + 1.5;
                continue;
            }
            const Ability* theirs = nullptr;
            for (const auto& a : k->abilities)
                if (a.slot == mine.slot && borrowable(a)) theirs = &a;
            if (theirs) {
                setAbility(i, *theirs);
                own_->abilities[i].cost = 0;
                readyAt_[i] = t_;
            } else {
                readyAt_[i] = 1e18;  // a slot their kit doesn't fight with: nothing to cast there
            }
        }
        possessUntil_ = t_ + get(ch_.kitEffects, "possess");
        // Possessing restores a share of the fallen champion's max Health, more with bonus AD and AP.
        heal((get(ch_.kitEffects, "possess_heal") + get(ch_.kitEffects, "possess_heal_bonus_ad") * bonusAd_ +
              get(ch_.kitEffects, "possess_heal_ap") * ap_ + get(ch_.kitEffects, "possess_heal_bonus_hp") * bonusHp_ +
              get(ch_.kitEffects, "possess_heal_as") * bonusAs_) * possessHp_ * hsp_);
    }
    // Discarding the soul (by time, or by casting the free Heartbreaker): his own abilities come
    // back, and Heartbreaker is on at least a 1.5 s cooldown.
    void endPossession() {
        possessUntil_ = -1;
        for (size_t i = 0; i < ch_.abilities.size(); ++i) {
            if (ch_.abilities[i].slot == 'R') {
                if (ownReady_[i] < 1e17) readyAt_[i] = std::max(ownReady_[i], t_ + 1.5);
                continue;
            }
            setAbility(i, ownAbilities_[i]);
            readyAt_[i] = ownReady_[i];
        }
    }

    // Sylas: Hijack takes the target's ultimate, which R then holds for one cast with his own stats;
    // each enemy can be hijacked again only after twice its ultimate's base cooldown, 40 s at least.
    const Ability* ultOf(const EnemyProfile* p) const {
        const ChampionKit* k = p ? lib_.find(p->id) : nullptr;
        if (!k) return nullptr;
        for (const auto& a : k->abilities)
            if (a.slot == 'R' && borrowable(a) && (!a.hits.empty() || immobilizes(a))) return &a;
        return nullptr;
    }
    void steal(const EnemyProfile* p) {
        const Ability* r = ultOf(p);
        if (!r) return;
        size_t i = 0;
        while (i < ch_.abilities.size() && ch_.abilities[i].slot != 'R') ++i;
        if (i == ch_.abilities.size()) return;
        setAbility(i, *r);
        Ability& a = own_->abilities[i];
        a.cost = 0;
        // Ratios of an ultimate without AP scaling turn into AP: 0.4 per bonus AD (total-AD ratios
        // keep their base-AD part as a flat number here).
        auto convert = [](Bag& b) {
            const double ad = get(b, "bonus_ad");
            if (ad <= 0 || get(b, "ap") > 0) return;
            b["ap"] = 0.4 * ad;
            b.erase("bonus_ad");
            b.erase("bonus_ad_x_as");
        };
        for (auto& h : a.hits) convert(h.scaling);
        convert(a.shield);
        convert(a.heal);
        readyAt_[i] = t_;
        stolen_ = true;
        hijackedUntil_[p] = t_ + std::max(get(ch_.kitEffects, "hijack_lockout_min", 40), 2.0 * r->cooldown);
    }

    // Whether one of these slots' last cast is still lasting (its ability's duration): Zed's shadows.
    bool slotLasting(const std::string& slots) const {
        for (const char c : slots)
            for (const auto& b : ch_.abilities)
                if (b.slot == c && t_ < castAt_[slotIndex(c)] + b.duration) return true;
        return false;
    }
    // An enemy you damaged within needsHit seconds stands where the cast reaches (Kennen's W needs a marked enemy).
    bool marked(const Enemy& e, const Ability& a) const { return e.alive && e.myHitAt >= 0 && t_ - e.myHitAt <= a.needsHit; }
    bool anyMarked(const Ability& a) const {
        const double reach = a.geo.shape == Shape::Circle && a.geo.onSelf ? a.geo.radius : std::max(a.geo.range, a.geo.radius);
        for (const auto& e : enemies_)
            if (marked(e, a) && len(e.pos - me_) <= reach + rules_.hitbox) return true;
        return false;
    }

    bool kitCanCast(size_t i) const {
        if (holdForDagger(ch_.abilities[i])) return false;
        if (ch_.abilities[i].needsAirborne && (!hasPrimary() || t_ >= P().airborneUntil)) return false;
        if (ch_.abilities[i].needsHit > 0 && !anyMarked(ch_.abilities[i])) return false;
        if (!own_) return true;
        const Ability& a = ch_.abilities[i];
        if (a.slot != 'R') return true;
        // Viego keeps a possession going: his ultimate (which ends it) waits for its last seconds.
        if (possessUntil_ >= 0 && possessUntil_ - t_ > 2.0) return false;
        if (swapForm()) return formSwapWanted();
        if (get(ch_.kitEffects, "hijack") > 0 && !stolen_) {
            if (!hasPrimary() || !ultOf(P().profile)) return false;
            const auto it = hijackedUntil_.find(P().profile);
            return it == hijackedUntil_.end() || it->second <= t_;
        }
        return true;
    }
    // After a cast: what it changes for the kit's next swap (applied at the next kitTick).
    // Katarina's daggers (League wiki, Voracity, Bouncing Blade, Preparation, Shunpo): Q's lands dagger_q_behind
    // units past its target dagger_q_delay s after it strikes, W's at her feet dagger_w_delay s after the toss; each
    // stays dagger_life s. Picking one up (walking within dagger_walk, or Shunpo onto it: Shunpo goes to daggers
    // first) slashes everyone within dagger_radius (the Pickup passive, with on-hit on champions) and cuts Shunpo's
    // current cooldown by dagger_e_cut of its total. Shunpo is held for a dagger about to land.
    struct Dagger { Vec pos; double readyAt, gone; };
    std::vector<Dagger> daggers_;
    std::vector<Vec> extraHitAt_;  // where the last cast's extra copies (Tripleshot, Spell Split) hit their enemies
    int blinkDagger_ = -1;  // the dagger the Shunpo being cast goes to
    double anchorBackAt_ = -1;  // Soul Anchor (Spectral Cutlass): when its return blink comes
    bool daggerKit() const { return get(ch_.kitEffects, "dagger_life") > 0; }
    static bool daggerBlink(const Ability& a) { return a.slot == 'E' && a.geo.move != Move::None; }
    // The ready dagger Shunpo can reach whose slash catches the target, nearest the target first (-1: none).
    int daggerFor(const Ability& a) const {
        if (!daggerKit() || !daggerBlink(a) || !hasPrimary()) return -1;
        const double slash = get(ch_.kitEffects, "dagger_radius", 340) + rules_.hitbox;
        int best = -1;
        double bestD = 1e18;
        for (size_t k = 0; k < daggers_.size(); ++k) {
            const Dagger& d = daggers_[k];
            if (t_ < d.readyAt || t_ >= d.gone || len(d.pos - me_) > a.geo.range + rules_.hitbox) continue;
            const double toT = len(P().pos - d.pos);
            if (toT <= slash && toT < bestD) { bestD = toT; best = static_cast<int>(k); }
        }
        return best;
    }
    bool holdForDagger(const Ability& a) const {
        if (!daggerKit() || !daggerBlink(a) || daggerFor(a) >= 0) return false;
        for (const Dagger& d : daggers_)
            if (d.readyAt > t_ && d.readyAt - t_ <= get(ch_.kitEffects, "dagger_hold", 1.25)) return true;
        return false;
    }
    void afterCastDaggers(const Ability& a, size_t i) {
        if (!daggerKit()) return;
        const double life = get(ch_.kitEffects, "dagger_life");
        if (a.slot == 'Q' && get(ch_.kitEffects, "dagger_q") > 0 && hasPrimary()) {
            const Vec at = P().pos + unit(P().pos - me_, Vec{1, 0}) * get(ch_.kitEffects, "dagger_q_behind", 350);
            const double ready = t_ + (a.geo.speed > 0 ? distTo(P()) / a.geo.speed : 0.0) + get(ch_.kitEffects, "dagger_q_delay");
            Vec p = at;
            clampLane(p);
            daggers_.push_back({p, ready, ready + life});
            // Each extra copy of the Q (Tripleshot, Spell Split) is a Bouncing Blade of its own and drops its dagger
            // behind the enemy it hit (Nico in game 2026-12-11: Tripleshot Q lands 3 daggers).
            for (const Vec& o : extraHitAt_) {
                Vec q = o + unit(o - me_, Vec{1, 0}) * get(ch_.kitEffects, "dagger_q_behind", 350);
                clampLane(q);
                const double r = t_ + (a.geo.speed > 0 ? len(o - me_) / a.geo.speed : 0.0) + get(ch_.kitEffects, "dagger_q_delay");
                daggers_.push_back({q, r, r + life});
            }
        }
        extraHitAt_.clear();
        if (a.slot == 'W' && get(ch_.kitEffects, "dagger_w") > 0) {
            const double ready = t_ + get(ch_.kitEffects, "dagger_w_delay");
            daggers_.push_back({me_, ready, ready + life});
        }
        if (blinkDagger_ >= 0 && daggerBlink(a)) {
            const size_t k = static_cast<size_t>(blinkDagger_);
            blinkDagger_ = -1;
            pickDagger(k, i);
        }
    }
    // Walking over a landed dagger picks it up.
    void walkDaggers() {
        if (!daggerKit()) return;
        for (size_t k = 0; k < daggers_.size();) {
            if (t_ >= daggers_[k].gone) { daggers_.erase(daggers_.begin() + static_cast<long>(k)); continue; }
            if (t_ >= daggers_[k].readyAt && len(daggers_[k].pos - me_) <= get(ch_.kitEffects, "dagger_walk") + rules_.hitbox) {
                pickDagger(k, daggerSlot());
                continue;
            }
            ++k;
        }
    }
    size_t daggerSlot() const {
        for (size_t j = 0; j < ch_.abilities.size(); ++j)
            if (daggerBlink(ch_.abilities[j])) return j;
        return ch_.abilities.size();
    }
    void pickDagger(size_t k, size_t eIdx) {
        daggers_.erase(daggers_.begin() + static_cast<long>(k));
        const double radius = get(ch_.kitEffects, "dagger_radius", 340);
        for (size_t pi = 0; pi < ch_.passives.size(); ++pi) {
            const Passive& p = ch_.passives[pi];
            if (p.trigger != Passive::Trigger::Pickup) continue;
            for (Enemy* t : near(me_, radius)) {
                for (const auto& h : p.hits)
                    if (t->alive) dealHit(t, hitRaw(h, *t), h, SrcPassive);
                if (t->alive) onHitAgain(t, 1.0);  // on-hit on the champions it slashes (wiki)
            }
        }
        if (trace_) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "proc"; ev.slot = 'P'; ev.target = hasPrimary() ? P().uid : -1;
            record(ev);
        }
        if (eIdx < readyAt_.size() && readyAt_[eIdx] > t_ && readyAt_[eIdx] < 1e17)
            readyAt_[eIdx] = std::max(t_, readyAt_[eIdx] - get(ch_.kitEffects, "dagger_e_cut") * cooldownOf(ch_.abilities[eIdx]));
    }

    void kitAfterCast(size_t i) {
        // A form's summons come with it and go when it ends (Elise's spiderlings).
        const bool leaving = own_ && ch_.abilities[i].slot == 'R' && swapForm() && inForm_;
        if (ch_.abilities[i].petDuration > 0) {
            if (leaving) endPets(i);
            else castPet(i);
        }
        petLastCast_.resize(ch_.abilities.size(), 0);
        petLastCast_[i] = ++castCount_;
        afterCastDaggers(ch_.abilities[i], i);
        if (!own_) return;
        const Ability& a = ch_.abilities[i];
        if (weapons_ && (i == weaponQ_ || i == weaponW_)) {
            const double q = get(ch_.kitEffects, "weapon_q_ammo", 10);
            weaponReady_[static_cast<size_t>(variantOf_[i])] = readyAt_[i];
            if (i == weaponW_) std::swap(mainHand_, offHand_);  // the off-hand weapon is now in the main hand
            useAmmo(mainHand_, q);
            return;
        }
        if (a.slot != 'R') return;
        if (get(ch_.kitEffects, "r_form") > 0) {
            rFormUntil_ = t_ + get(ch_.kitEffects, "r_form");
            formCut();
        }
        if (swapForm()) { inForm_ = !inForm_; applyFormRange(); }
        if (possessUntil_ >= 0) possessUntil_ = t_;  // Heartbreaker discards the soul he wears
        if (get(ch_.kitEffects, "hijack") > 0) {
            if (stolen_) unsteal_ = true;  // the stolen ultimate is spent: R is Hijack again, on its own cooldown
            else if (hasPrimary()) {
                hijackReady_ = readyAt_[i];
                stealPending_ = P().profile;
            }
        }
    }

    // Azir's Sand Soldiers (trace only, see Ability::soldierModel). Every charge is spent as soon as it is back,
    // so as many soldiers stand as the game allows: 2 stocked, one more per recharge, each for its 10 seconds.
    struct Soldier { int uid; Vec pos; double until; };
    std::vector<Soldier> soldiers_;
    double soldierCharges_ = -1, soldierChargedAt_ = 0;
    const Ability* soldierAb_ = nullptr;
    void tendSoldiers(const Ability& a) {
        soldierAb_ = &a;
        if (soldierCharges_ < 0) { soldierCharges_ = a.soldierCharges; soldierChargedAt_ = t_; }
        const double recharge = std::max(0.5, cooldownOf(a));
        if (soldierCharges_ < a.soldierCharges) {
            soldierCharges_ = std::min<double>(a.soldierCharges, soldierCharges_ + (t_ - soldierChargedAt_) / recharge);
        }
        soldierChargedAt_ = t_;
        for (size_t i = soldiers_.size(); i-- > 0;) {
            const Soldier& s = soldiers_[i];
            if (s.until <= t_ || len(s.pos - me_) > a.soldierTether) {  // its time is up, or Azir is too far away
                unsummon(s.uid, std::min(t_, s.until));
                soldiers_.erase(soldiers_.begin() + static_cast<long>(i));
            }
        }
    }
    void raiseSoldier(const Ability& a, Vec at) {
        if (len(at - me_) > a.soldierRange) at = me_ + unit(at - me_) * a.soldierRange;
        const int uid = summonAt(a.soldierModel, at, a.soldierStay, a.slot, false);
        if (uid >= 0) soldiers_.push_back({uid, at, t_ + a.soldierStay});
    }
    void soldierStab(const Ability& a, const Enemy& e) {
        tendSoldiers(a);
        // Arise! is cast whenever a charge is ready: beside the target, a little to either side of the last one.
        while (soldierCharges_ >= 1) {
            soldierCharges_ -= 1;
            const Vec back = unit(me_ - e.pos), side{-back.y, back.x};
            const double off = (soldiers_.size() % 2 ? -1.0 : 1.0) * 60.0 * static_cast<double>((soldiers_.size() + 1) / 2);
            raiseSoldier(a, e.pos + back * std::min(0.6 * a.soldierReach, len(me_ - e.pos)) + side * off);
        }
        // The stab: from the nearest soldier in reach of the target.
        const Soldier* best = nullptr;
        for (const auto& s : soldiers_)
            if (len(s.pos - e.pos) <= a.soldierReach && (!best || len(s.pos - e.pos) < len(best->pos - e.pos))) best = &s;
        if (best) {
            TraceEvent ev;
            ev.t = t_; ev.kind = "sattack"; ev.target = e.uid; ev.by = best->uid;
            record(ev);
        }
    }
    // Conquering Sands: every soldier dashes to where the ability lands; Emperor's Divide: the wall.
    void soldierCast(const Ability& a, Vec aim) {
        if (!trace_) return;
        if (a.movesSoldiers && soldierAb_) {
            tendSoldiers(*soldierAb_);
            for (size_t i = 0; i < soldiers_.size(); ++i) {
                const Vec side{-(aim - me_).y, (aim - me_).x};
                soldiers_[i].pos = aim + unit(side, {0, 1}) * (60.0 * (static_cast<double>(i) - (soldiers_.size() - 1) / 2.0));
                for (auto& s : summons_)
                    if (s.uid == soldiers_[i].uid) s.pos = soldiers_[i].pos;
            }
        }
        if (a.wallCount > 0) {
            const std::string& model = soldierAb_ ? soldierAb_->soldierModel : std::string("azirsoldier");
            const Vec fwd = unit(aim - me_), side{-fwd.y, fwd.x}, mid = me_ + fwd * a.wallAhead;
            for (int i = 0; i < a.wallCount; ++i) {
                const double k = a.wallCount > 1 ? static_cast<double>(i) / (a.wallCount - 1) - 0.5 : 0.0;
                summonAt(model, mid + side * (k * a.wallWidth), a.wallStay, a.slot, false);
            }
        }
    }

    // Summons fighting beside you (Ivern's Daisy, Yorick's Maiden and Mist Walkers, Malzahar's Voidlings): each
    // ability's summons attack your target on their own clock.
    struct PetRun {
        const Ability* a = nullptr;
        size_t idx = 0;
        double until = -1, next = 0, slamAt = 0, hp = -1, hpClock = 0;
        int streak = 0, target = -1, uid = -1, count = 1;
        bool fell = false;  // its health ran out
    };
    std::vector<PetRun> pets_;
    std::vector<int> petCasts_;           // casts toward a summon's after_casts, per ability
    std::vector<long> petLastCast_;       // castCount_ at each ability's last cast
    long castCount_ = 0;                  // abilities cast so far this fight
    void castPet(size_t i) {
        const Ability& a = ch_.abilities[i];
        if (a.petAfterCasts > 0) {
            petCasts_.resize(ch_.abilities.size(), 0);
            if (++petCasts_[i] <= a.petAfterCasts) return;
            petCasts_[i] = 0;
        }
        int count = a.petCount;
        if (a.petPerOtherCast > 0) {
            petLastCast_.resize(ch_.abilities.size(), 0);
            count += a.petPerOtherCast * static_cast<int>(castCount_ - petLastCast_[i]);
        }
        startPet(i, count);
        if (a.petFeedSlot && a.petFeedCount > 0)
            for (size_t j = 0; j < ch_.abilities.size(); ++j)
                if (j != i && ch_.abilities[j].slot == a.petFeedSlot && ch_.abilities[j].petDuration > 0) startPet(j, a.petFeedCount);
    }
    void startPet(size_t i, int count) {
        const Ability& a = ch_.abilities[i];
        const int cap = a.petCountMax > 0 ? a.petCountMax : 1 << 30;
        const double hp = a.petHp.empty() ? -1.0 : std::max(1.0, scaled(a.petHp));
        for (size_t k = 0; k < pets_.size(); ++k) {
            if (pets_[k].idx != i) continue;
            if (a.petStack) {
                PetRun& r = pets_[k];
                r.count = std::min(cap, r.count + count);
                r.until = std::max(r.until, t_ + a.petDuration);
                r.hp = hp;
                r.hpClock = t_;
                r.fell = false;
                return;
            }
            if (pets_[k].uid >= 0) unsummon(pets_[k].uid, t_);
            pets_.erase(pets_.begin() + static_cast<long>(k));
            break;
        }
        PetRun r;
        r.a = &a;
        r.idx = i;
        r.until = t_ + a.petDuration;
        r.next = t_ + 0.5;  // it leaps in
        r.hp = hp;
        r.hpClock = t_;
        r.count = std::min(cap, count);
        const Vec at = hasPrimary() ? P().pos + unit(me_ - P().pos) * 150.0 : me_;
        r.uid = summonAt(a.petModel, at, a.petDuration, a.slot, true);
        pets_.push_back(r);
    }
    void tickPet(double until) {
        for (size_t k = 0; k < pets_.size();) {
            tickPetRun(pets_[k], until);
            PetRun& r = pets_[k];
            if (r.next >= r.until) {
                if (r.uid >= 0) unsummon(r.uid, std::min(until, r.fell ? r.until : r.next));
                pets_.erase(pets_.begin() + static_cast<long>(k));
            } else {
                ++k;
            }
        }
    }
    void tickPetRun(PetRun& r, double until) {
        const Ability& a = *r.a;
        const Source src = a.slot == 'Q' ? SrcQ : a.slot == 'W' ? SrcW : a.slot == 'E' ? SrcE : SrcR;
        while (r.next <= until && r.next < r.until) {
            const double at = r.next;
            r.next += 1.0 / a.petAs;
            if (r.hp >= 0) {
                // Summons with health wear down under the enemies' damage (their share of what you take).
                r.hp -= incomingDps_ * rules_.petHitShare * std::max(0.0, at - r.hpClock);
                r.hpClock = at;
                if (r.hp <= 0) { r.until = at; r.fell = true; break; }
            }
            if (a.petAround > 0) {
                // A drain around you: every enemy in its radius is hit and heals you; while it keeps
                // landing it keeps going, and the slam (a nova around you) comes on its own cooldown.
                const std::vector<Enemy*> in = near(me_, a.petAround);
                if (in.empty()) continue;
                if (a.petSustain > 0) r.until = std::max(r.until, at + a.petSustain);
                for (Enemy* o : in) {
                    for (const auto& h : a.petHits) deal(o, hitRaw(h, *o) * abilityAmp_ * r.count, h.type, src);
                    if (!a.petHeal.empty()) produced(scaled(a.petHeal) * hsp_, false), careHeal(scaled(a.petHeal) * hsp_);
                }
                if (a.petSlamEvery > 0 && ++r.streak >= a.petSlamEvery && at >= r.slamAt) {
                    r.streak = 0;
                    r.slamAt = at + a.petSlamCd;
                    for (Enemy* o : near(me_, a.petAround))
                        for (const auto& h : a.petSlam) deal(o, hitRaw(h, *o) * abilityAmp_, h.type, src);
                }
                continue;
            }
            if (!hasPrimary()) { r.streak = 0; continue; }
            Enemy& e = P();
            if (!e.alive) continue;
            if (e.uid != r.target) { r.target = e.uid; r.streak = 0; }
            if (trace_ && r.uid >= 0) {
                TraceEvent ev;
                ev.t = at; ev.kind = "sattack"; ev.target = e.uid; ev.by = r.uid;
                record(ev);
            }
            for (const auto& h : a.petHits) deal(&e, hitRaw(h, e) * abilityAmp_ * r.count, h.type, src);
            if (a.petSlamEvery > 0 && ++r.streak >= a.petSlamEvery && at >= r.slamAt) {
                r.streak = 0;
                r.slamAt = at + a.petSlamCd;
                std::vector<Enemy*> hit = near(e.pos, 300);
                for (Enemy* o : hit) {
                    for (const auto& h : a.petSlam) deal(o, hitRaw(h, *o) * abilityAmp_, h.type, src);
                    if (a.petSlamCc > 0) ccEnemy(*o, a.petSlamCc, "knockup");
                }
            }
        }
    }

    // A refund-only cast (Ashe E with Archmage) is worth it once another ability is on cooldown.
    bool refundWanted(size_t i) const {
        for (size_t j = 0; j < readyAt_.size(); ++j)
            if (j != i && !ch_.abilities[j].noHaste && readyAt_[j] > t_ && readyAt_[j] < 1e17) return true;
        return false;
    }

    // The share of real Mayhem fights a cooldown of cd seconds (after haste) is back for when the fight starts: from
    // 1,292 archived games, following each player through the fights they took part in and using the cooldown in
    // every fight it was back for (model fight_ready_by_cooldown). Straight lines between the measured cooldowns,
    // from always ready at 0 s; the longest one measured holds beyond it.
    double readyShare(double cd) const {
        const auto& tb = rules_.readyByCooldown;
        if (tb.empty() || cd <= 0) return 1.0;
        double x0 = 0, y0 = 1;
        for (const auto& [x, y] : tb) {
            if (cd <= x) return y0 + (y - y0) * (cd - x0) / std::max(1e-9, x - x0);
            x0 = x; y0 = y;
        }
        return y0;
    }
    // Seconds until an effect with this cooldown is back at the fight's start: 0 for the share of fights it's back
    // for, otherwise somewhere within its cooldown (ASSUMPTION: evenly spread; the archive only says whether it's
    // back at the start).
    double startWait(double cd, double share) {
        if (cd <= 0 || readyRng_.uniform() < share) return 0;
        return readyRng_.uniform() * cd;
    }
    double startWait(double cd) { return startWait(cd, readyShare(cd)); }
    // ready_from_cooldown: the ultimate, item actives and the cooldowns of item and augment effects are up at the
    // fight's start only as often as real fights leave them back (they were used in the last fight).
    void startCooldowns() {
        for (size_t i = 0; i < ch_.abilities.size() && sc_.rReadyFromCooldown > 0; ++i) {
            if (ch_.abilities[i].slot != 'R' || readyAt_[i] > 1e17 || sc_.rReadyChance >= 1) continue;
            // Back for readyShare of fights; past r_ready_chance (0: never) it stays out of this fight, as before.
            const double cd = cooldownOf(ch_.abilities[i]);
            if (rRoll_ >= sc_.rReadyChance) readyAt_[i] = 1e18;
            else if (rRoll_ >= readyShare(cd)) readyAt_[i] = readyRng_.uniform() * cd;
        }
        if (sc_.readyFromCooldown <= 0) return;
        const double itemHaste = 100.0 / (100.0 + FX("item_haste"));
        for (auto& p : actives_) p.readyAt = std::max(p.readyAt, startWait(get(*p.fx, "active_cd") * itemHaste));
        // Item haste shortens item cooldowns between fights too, so they are back for more fights (Apex Inventor).
        for (auto& p : abilityProcs_) p.readyAt = std::max(p.readyAt, startWait(p.item ? itemCd(get(*p.fx, "proc_cd")) : get(*p.fx, "proc_cd")));
        for (auto& tr : trigs_) tr.readyAt = std::max(tr.readyAt, startWait(tr.item ? itemCd(get(*tr.fx, "trig_cd")) : get(*tr.fx, "trig_cd")));
        spellShieldAt_ = std::max(spellShieldAt_, startWait(itemCd(FX("spell_shield_cd"))));
        danceReady_ = std::max(danceReady_, startWait(FX("dance_cd")));
        reviveReady_ = std::max(reviveReady_, startWait(FX("revive_cd")));
        lowHealReady_ = std::max(lowHealReady_, startWait(FX("low_heal_cd")));
        // Zhonya's Stasis: its 120 s cooldown (item haste counts) leaves it down in many fights (it was used in an earlier one).
        stasisReadyAt_ = std::max(stasisReadyAt_, startWait(FX("stasis_cd") * itemHaste));
        if (hasMark_) {  // its own draws, so the rest of the fight's stay as they were
            Rng r(targetSeed_, 11);
            markReady_ = r.uniform() < readyShare(markCd()) ? 0.0 : r.uniform() * markCd();
        }
        flurryReady_ = std::max(flurryReady_, startWait(itemCd(FX("flurry_cd"))));
        overdriveReady_ = std::max(overdriveReady_, startWait(itemCd(FX("overdrive_cd"))));
        barrageReady_ = std::max(barrageReady_, startWait(itemCd(FX("barrage_cd"))));
        // Lifelines (lifeline_ready_from_cooldown, off by default): drawn last, so the draws above stay as they were.
        // Lifelines share one cooldown (the shortest held). Zhonya's is above (main's ready_from_cooldown).
        if (sc_.lifelineReadyFromCooldown > 0) {
            double cd = 0;
            for (const Bag* f : lifelines_)
                if (get(*f, "lifeline_cd") > 0) cd = cd > 0 ? std::min(cd, get(*f, "lifeline_cd")) : get(*f, "lifeline_cd");
            if (cd > 0) lifelineReadyAt_ = startWait(itemCd(cd));
        }
    }
    void afterCast(size_t i) {
        const Ability& a = ch_.abilities[i];
        if (dashMs_ > 0 && a.geo.move != Move::None) dashMsUntil_ = t_ + dashMsFor_;  // Shadow Runner
        if (a.slot == 'R' && FX("r_refresh_cd") > 0 && t_ >= rRefreshReady_) {  // Ultimate Revolution
            rRefreshReady_ = t_ + FX("r_refresh_cd");
            readyAt_[i] = t_ + 1.0;
        }
        if (snipeHit_ && a.slot != 'R' && FX("snipe_refund") > 0)  // Skilled Sniper
            readyAt_[i] = t_ + (readyAt_[i] - t_) * (1.0 - FX("snipe_refund"));
        if (a.readyDelay > 0 && readyAt_[i] < 1e17) readyAt_[i] += a.readyDelay;
        if (FX("archmage") > 0) {  // Archmage: another, randomly picked ability's cooldown comes down
            // by a share of the cast one's cooldown. The ultimate can be picked; abilities without a
            // real cooldown (Ashe Q runs on Focus) can't. Picked among those on cooldown.
            std::vector<size_t> pool;
            for (size_t j = 0; j < readyAt_.size(); ++j)
                if (j != i && !ch_.abilities[j].noHaste && readyAt_[j] > t_ && readyAt_[j] < 1e17) pool.push_back(j);
            if (!pool.empty()) {
                const size_t pick = pool[static_cast<size_t>(abilityRng_.uniform() * static_cast<double>(pool.size())) % pool.size()];
                // A share of the cast ability's BASE cooldown, before haste (wiki; Nico 2026-11-24).
                readyAt_[pick] = std::max(t_, readyAt_[pick] - FX("archmage") * a.cooldown);
            }
        }
        for (const auto& bd : bound_)  // Overloaded: casting another ability resets the chosen one
            if (get(*bd.fx, "bound_reset_on_cast") > 0 && bd.idx < readyAt_.size() && bd.idx != i && readyAt_[bd.idx] < 1e17)
                readyAt_[bd.idx] = std::min(readyAt_[bd.idx], t_);
        if (FX("cast_hp_cost") > 0) {  // Ominous Pact: casts cost current Health
            myHp_ -= FX("cast_hp_cost") * myHp_;
            recordSelf(t_);
        }
    }

};

void Fight::begin() {
    res_.duration = duration_;
    if (trace_) {
        trace_->engageAt = engageAt_;
        trace_->maxHp = maxHp_;
        for (const auto* e : team_) trace_->team.push_back(e->id);
        for (const auto& a : ch_.abilities) trace_->cooldowns.push_back(cooldownOf(a));
        // Each crowd control on you is one enemy's ability: name which, for the replay.
        std::vector<std::pair<std::string, std::pair<char, std::string>>> sources;
        for (const auto* p : team_)
            if (const ChampionKit* k = lib_.find(p->id))
                for (const auto& h : k->hardCc) sources.push_back({p->id, h});
        size_t n = 0;
        for (const auto& [a, b] : cc_) {
            TraceEvent ev;
            ev.t = a; ev.kind = "cc"; ev.amount = b; ev.text = "stun";
            if (!sources.empty()) {
                const auto& s = sources[n++ % sources.size()];
                ev.who = s.first; ev.slot = s.second.first; ev.text = s.second.second;
            }
            record(ev);
        }
        recordFocus();
        recordSelf(0);
    }
    for (size_t i = 0; i < ch_.abilities.size(); ++i)
        if (ch_.abilities[i].slot == 'R' && (!rUp_ || noUlt_)) readyAt_[i] = 1e18;
    startCooldowns();
    // Shields you start the fight with (Big Brain, Mountain Soul).
    const double startShield = amountOf(fx_, "start_shield_", nullptr);
    if (startShield > 0) addShield(startShield, duration_ + 1, 'I');
    // Kaenic Rookern: a shield against magic damage only (its share of what reaches you).
    const double magicShield = amountOf(fx_, "magic_shield_", nullptr) * magicShare_;
    if (magicShield > 0) addShield(magicShield, duration_ + 1, 'I');
}

bool Fight::step() {
    {
        if (tf_) teamSync(posClock_);  // where the other champions are now, and who is still up
        // Crowd control: you can't act or move, but everyone else keeps going.
        const double free = std::min(freeTime(t_), duration_);
        if (advance(free)) return false;
        t_ = onTick(std::max(t_, free));  // with server ticks, you act only on a tick
        if (advance(t_) || t_ >= duration_) return false;
        // 5v5: low on Health, the player turns to run (Rules::team5FleeHp, seen after a reaction) and comes back once
        // healed well above it; running, they neither attack nor cast.
        // A team that backed off runs as a whole (Rules::team5BackOff); a team fighting to the ace never runs.
        if (tf_ && !teamToAce() && (rules_.team5FleeHp > 0 || rules_.team5BackOff) && maxHp_ > 0) {
            const double share = myHp_ / maxHp_;
            const bool beaten = teamBackingOff();
            if (!fleeing_ && (share < rules_.team5FleeHp || beaten)) {
                if (fleeAt_ < 0) fleeAt_ = t_ + rules_.reactionTime * (0.5 + playerRng_.uniform());
                else if (t_ >= fleeAt_) fleeing_ = true;
            } else if (!fleeing_) {
                fleeAt_ = -1;
            } else if (!beaten && share > rules_.team5FleeHp + 0.2) {
                fleeing_ = false;
                fleeAt_ = -1;
            }
            if (fleeing_) {
                t_ += step_;
                return true;
            }
        }
        kitTick();

        // Your target went untargetable or unseen (its Fizz E, Vladimir W, stealth): pick another you can target, or
        // keep walking at it until one shows (README.md, Targetability).
        if (hasPrimary() && !canTarget(P(), t_)) {
            const int other = nearestAlive(me_);
            if (other < 0) {
                t_ += step_;
                return true;
            }
            primary_ = other;
            recordFocus();
        }
        // The hit of an ability pressed for low Health (Kayle R's swords), once you can act again.
        if (pressCast_ < ch_.abilities.size()) {
            const size_t i = pressCast_;
            pressCast_ = static_cast<size_t>(-1);
            if (hasPrimary() && distTo(P()) <= needRange(ch_.abilities[i])) castAbility(i, 0);
        }

        // Switch to a much closer enemy when the target is out of reach (it ran or kited).
        if (hasPrimary() && distTo(P()) > attackReach() + 100) {
            const int near = nearestAlive(me_);
            if (near >= 0 && near != primary_ && distTo(enemies_[static_cast<size_t>(near)]) < distTo(P()) - 200) {
                primary_ = near;
                recordFocus();
            }
        }
        if (!hasPrimary()) {
            primary_ = nearestAlive(me_);
            if (primary_ < 0) {  // everyone is down: wait for the next one to walk in
                double next = duration_;
                for (const auto& e : enemies_) next = std::min(next, e.respawnAt);
                t_ = std::max(t_ + step_, next);
                return true;
            }
            recordFocus();
        }

        // RISE: a recast not used in time is gone; the ultimate goes back to its own cooldown.
        if (riseUntil_ >= 0 && t_ > riseUntil_) {
            for (size_t i = 0; i < readyAt_.size(); ++i)
                if (ch_.abilities[i].slot == 'R') readyAt_[i] = std::max(readyAt_[i], riseSaved_);
            riseUntil_ = -1;
        }
        // A chain not continued in time ends: the cooldown starts when its window runs out.
        for (size_t i = 0; i < chainCast_.size(); ++i)
            if (chainCast_[i] > 0 && t_ > chainUntil_[i]) {
                chainCast_[i] = 0;
                readyAt_[i] = std::max(readyAt_[i], chainUntil_[i] + cooldownOf(ch_.abilities[i]));
            }
        walkDaggers();
        if (!hasPrimary()) return true;
        // Cast the first ready ability that reaches the target; otherwise walk
        // until it (or your attack) does.
        wantRange_ = attackReach();
        const bool poke = poking();
        bool cast = false, waiting = false, holding = false;
        constexpr size_t kNone = static_cast<size_t>(-1);
        size_t jump = kNone;  // an ultimate past kUltWait goes first
        for (size_t i : order_)
            if (ch_.abilities[i].slot == 'R' && readyAt_[i] <= t_ - kUltWait) { jump = i; break; }
        for (size_t k = 0; k <= order_.size(); ++k) {
            const size_t i = k == 0 ? jump : order_[k - 1];
            if (i == kNone || (k > 0 && i == jump)) continue;
            if (readyAt_[i] > t_ || !kitCanCast(i) || t_ < silenceUntil_) continue;  // silenced (5v5): attacks only
            const Ability& a = ch_.abilities[i];
            if (a.veil.use == Veil::Use::Low) continue;  // held for the low-Health press (Kayle R, Taric R)
            if (!affordable(a, t_)) continue;  // out of mana or energy: wait for it to come back
            if (a.afterAttacks > 0 && stacksFor(i) < a.afterAttacks) continue;  // its stacks aren't built yet
            // A per-stack cash-out (Kalista's Rend) waits until it kills, or until its cash-out count of stacks.
            if (!a.perStackCalc.empty() && stackCashOf(a, P(), stacksFor(i)) < P().hp
                && (a.perStackCashout <= 0 || stacksFor(i) < a.perStackCashout)) continue;
            if (a.featherRecall && liveFeathers() == 0) continue;  // Bladecaller needs a planted Feather
            if (a.refundOnly && !refundWanted(i)) continue;  // nothing on cooldown for Archmage to bring back
            if (a.healWhenHurt && maxHp_ - myHp_ < healOf(a)) continue;  // not hurt enough to use all of it
            const double need = needRange(a);
            // Poke phase: only what reaches from poke range, no ultimate, dash or blink (Rules::team5PokeMean).
            if (poke && (a.slot == 'R' || a.geo.move != Move::None || (!a.geo.selfBuff && need < rules_.team5PokeRange))) continue;
            if (tf_ && a.killReset && minionHop(i, need)) { cast = true; break; }  // onto a minion it kills
            if (distTo(P()) > need) {
                wantRange_ = std::min(wantRange_, need);
                // Nearly in range of an ability earlier in the combo: close in for it
                // rather than casting the later ones first.
                if (distTo(P()) - need < 400) holding = true;
                waiting = true;
                continue;
            }
            if (holding) continue;
            // Casting and attacking never overlap: the cast winds up, fires, and a channel
            // holds the caster for its lock before anything else can start.
            const double ct = ticked(t_, castTimeOf(a));  // a cast ending between ticks ends on the next
            // Casting breaks your stealth (unless kept for this slot); a state that starts with the cast time does now.
            const double castStart = t_;
            breakStealth(t_, a.slot);
            castAt_[slotIndex(a.slot)] = t_;
            if (a.veil.castStart) veilFromCast(i, castStart, t_);
            busyUntil_ = t_ + ct;
            t_ += ct;
            if (t_ >= duration_ || advance(t_)) break;
            if (!hasPrimary()) primary_ = nearestAlive(me_);
            spend(costOf(a), t_ - ct);
            // Rod of Ages' Eternity: a heal worth a share of the mana the cast spent, capped per cast.
            if (ch_.resource == 1 && FX("eternity_heal_spent") > 0 && costOf(a) > 0)
                heal(std::min(FX("eternity_heal_spent") * costOf(a), FXOR("eternity_heal_cap", 1e9)) * hsp_);
            // Blue Barrier: a shield worth a share of the mana the cast spent, capped per cast
            if (ch_.resource == 1 && FX("mana_shield") > 0 && costOf(a) > 0)
                addShield(std::min(FX("mana_shield") * costOf(a), FXOR("mana_shield_cap", 1e9)) * hsp_,
                          FX("mana_shield_duration"), 'I');
            // RISE: a recast uses the pending recast and keeps the ultimate's own cooldown; a first cast starts a new chain
            riseCast_ = a.slot == 'R' && riseUntil_ >= 0;
            if (a.slot == 'R') {
                if (riseCast_) riseUntil_ = -1;
                else riseCount_ = 0;
            }
            castingR_ = a.slot == 'R';
            blinkDagger_ = daggerFor(a);
            if (FX("ad_missing_pct") > 0) updateRetribution();
            if (primary_ >= 0) castAbility(i, ct);
            castingR_ = false;
            castStack_[i] = {stackUid_, stackCount_};  // the stacks it used up
            if (i < preStacks_.size()) preStacks_[i] = 0;
            readyAt_[i] = t_ + cooldownOf(a) / (a.slot == 'R' ? rules_.ultUse : 1.0) + castGapFor(a);
            if (a.ammo > 1 && !isChain(a)) {  // stored charges: the next one is up after the gap; each recharges on its own
                const double every = readyAt_[i] - t_;
                while (rechargeAt_[i] <= t_ && charges_[i] < a.ammo) {
                    ++charges_[i];
                    rechargeAt_[i] = charges_[i] < a.ammo ? rechargeAt_[i] + every : 1e18;
                }
                if (charges_[i] > 0) --charges_[i];
                if (rechargeAt_[i] >= 1e17) rechargeAt_[i] = t_ + every;
                readyAt_[i] = charges_[i] > 0 ? t_ + std::max(a.ammoGap, 0.25) : rechargeAt_[i];
            }
            if (a.once) readyAt_[i] = 1e18;
            if (isChain(a) && ++chainCast_[i] < a.casts) {  // the next cast of the chain is up after the gap
                readyAt_[i] = t_ + a.recastGap;
                chainUntil_[i] = t_ + a.recastWindow;
            } else chainCast_[i] = 0;
            if (a.slot == 'R') {
                const double own = riseCast_ ? riseSaved_ : readyAt_[i];
                if (riseUntil_ >= 0) { riseSaved_ = own; readyAt_[i] = t_; }  // this cast's kill armed a recast
                else readyAt_[i] = own;
                riseCast_ = false;
            }
            afterCast(i);
            kitAfterCast(i);
            if (a.veil.on() && !a.veil.castStart) veilFromCast(i, castStart, t_);
            // A channel's lock, or a state you can't act in (Vladimir's pool, Master Yi mid-strike), holds you.
            const double lockEnd = std::max(a.lock > 0 && !a.lockCasts ? t_ + a.lock : t_, veilLockUntil_);
            if (a.lockCasts && a.lock > 0) attackLockUntil_ = std::max(attackLockUntil_, t_ + a.lock);
            if (lockEnd > t_ + 1e-9) {
                busyUntil_ = onTick(lockEnd);
                t_ = std::min(busyUntil_, duration_);
                if (advance(t_)) break;
            }
            nextAttack_ = a.attackReset ? t_ : std::max(nextAttack_, t_);
            nextAttack_ = std::max(nextAttack_, attackLockUntil_);  // lock_casts: attacks wait out the charge
            cast = true;
            break;
        }
        if (dead_ || t_ >= duration_) return false;
        if (cast) return true;

        for (auto& p : actives_) {
            if (t_ >= p.readyAt && hasPrimary() && distTo(P()) <= 700) {
                const Bag& f = *p.fx;
                // Spectral Cutlass' Soul Anchor: mark where you stand, blink back to it a few seconds later.
                if (get(f, "anchor_return") > 0) {
                    anchorBackAt_ = t_ + get(f, "anchor_return");
                    p.readyAt = t_ + get(f, "active_cd") * 100.0 / (100.0 + FX("item_haste"));
                    continue;
                }
                // Randuin's Omen's Humility: a slow on the enemies around you, saved until one is that close.
                std::vector<Enemy*> slowed;
                if (get(f, "active_slow") > 0) {
                    slowed = near(me_, get(f, "active_radius", 500));
                    if (slowed.empty()) continue;
                }
                for (Enemy* o : slowed) slowEnemy(*o, get(f, "active_slow"), get(f, "active_slow_duration", 2));
                p.readyAt = t_ + get(f, "active_cd") * 100.0 / (100.0 + FX("item_haste"));
                deal(&P(), get(f, "active_flat") + get(f, "active_ap") * ap_, DamageType::Magic, SrcItems, false, FxActive);
                // Redemption's Intervention: a share of max Health as true damage to enemy champions in the circle.
                if (get(f, "active_max_hp_true") > 0) {
                    std::vector<Enemy*> hit = near(P().pos, get(f, "active_radius", 550), &P());
                    hit.push_back(&P());
                    for (Enemy* o : hit) deal(o, get(f, "active_max_hp_true") * o->maxHp, DamageType::True, SrcItems, false, FxActive);
                }
                // Support actives (Locket, Redemption, Mikael's): a heal or shield for allies, on cooldown once the
                // fight is on; active_self: you are in it too.
                const double hl = get(f, "active_heal") * hsp_, sh = get(f, "active_shield") * hsp_;
                const double careRadius = get(f, "active_radius", 800);  // 5v5: the teammates it reaches
                if (hl > 0) {
                    produced(hl, false);
                    if (tf_) teamCareAll(hl, false, 0, careRadius);
                    allyCare(hl, false);
                    if (get(f, "active_self") > 0) careHeal(hl);
                }
                if (sh > 0) {
                    produced(sh, true);
                    if (tf_) teamCareAll(sh, true, get(f, "active_shield_duration"), careRadius);
                    allyCare(sh, true);
                    if (get(f, "active_self") > 0) careShield(sh, get(f, "active_shield_duration"), 'I');
                }
            }
        }
        // Soul Anchor's return blink is a dash for what goes off on dashes (Earthwake); its trail is taken to start
        // by the target, where the fight is (the sim doesn't move you back to the mark).
        if (anchorBackAt_ >= 0 && t_ >= anchorBackAt_) {
            anchorBackAt_ = -1;
            trigger(OnDash, hasPrimary() ? &P() : nullptr);
        }
        // Augments that go off on their own every so often (Ok Boomerang, FireFox...).
        for (auto& tr : trigs_) {
            if (get(*tr.fx, "waltz_hits") > 0) {  // Blade Waltz: a summoner spell of its own
                if (t_ >= tr.readyAt && hasPrimary() && !inCc(t_) && bladeWaltz(tr)) return !(dead_ || t_ >= duration_);
                continue;
            }
            if (static_cast<int>(get(*tr.fx, "trig_on")) != OnTimer || t_ < tr.readyAt || !hasPrimary()) continue;
            const double around = get(*tr.fx, "trig_around_me");
            if (around > 0 ? near(me_, around).empty() : distTo(P()) > get(*tr.fx, "trig_range", 700)) continue;
            tickStacks();
            fireTrig(tr, &P(), 1.0);
        }
        if (!hasPrimary()) return true;
        if (hasMark_ && t_ >= markReady_ && hasPrimary() && distTo(P()) <= rules_.mark.range) {
            markReady_ = t_ + markCd();
            throwMark();
        }
        if (!hasPrimary()) return true;
        if (poro_ && t_ >= poroReady_ && hasPrimary() && distTo(P()) <= 0.8 * get(*poro_, "poro_range")) {
            poroReady_ = t_ + get(*poro_, "poro_cd");
            poroCharge();
        }
        if (!hasPrimary()) return true;

        const bool inRange = distTo(P()) <= attackReach();
        if (tf_ && !inRange && !attached_ && nextAttack_ <= t_ && minionAttack()) return true;  // nothing champion in reach: a minion
        if (nextAttack_ > t_ || !inRange || attached_) {
            // Attached (Yuumi on an ally): no attacks of her own, only her abilities.
            double nt = attached_ ? duration_ : inRange ? nextAttack_ : t_ + step_;
            if (waiting) nt = std::min(nt, t_ + step_);
            for (size_t i : order_) {
                const Ability& a = ch_.abilities[i];
                const double ready = std::max(readyAt_[i], affordable(a, t_) || manaRegen_ <= 0
                                                               ? readyAt_[i]
                                                               : t_ + (costOf(a) - manaAt(t_)) / manaRegen_);
                if (ready > t_) nt = std::min(nt, ready);
            }
            t_ = std::max(nt, t_ + (tickHz_ > 0 ? step_ : 1e-9));  // with server ticks, at least the next tick
            return true;
        }
        // An attack winds up before it lands and can't be mixed with a cast; once it fires,
        // the rest of the attack timer is free for casting (or walking).
        if (FX("as_missing") > 0) updateAs();  // attack speed that grows as Health drops
        if (FX("ad_missing_pct") > 0) updateRetribution();
        // An attack that spends a stored charge is faster (Boom and the Bass: +200% attack speed on it).
        double chargeAs = 0;
        for (const auto& tr : trigs_)
            if (!tr.charges.empty() && tr.charges.back() >= t_) chargeAs += get(*tr.fx, "trig_charge_as");
        if (chargeAs > 0) { tempAs_ += chargeAs; updateAs(); }
        const double start = t_, wu = ticked(t_, windupTime());
        const int attackUid = P().uid;  // the attack is aimed at this enemy, not whoever is focused when it lands
        if (stealthVeil_ && stealthVeil_->breaksAtStart) breakStealth(t_);  // attacking breaks stealth (wiki: at the
        busyUntil_ = t_ + wu;                                                // wind-up's start or end, per ability)
        t_ += wu;
        if (t_ >= duration_ || advance(t_)) return false;
        nextAttack_ = start + 1.0 / attackSpeed_;
        if (chargeAs > 0) { tempAs_ -= chargeAs; updateAs(); }
        // The attack windows a ranged champion spends repositioning, and a caster at spell range, instead.
        if (attackRate_ < 1.0) nextAttack_ += (1.0 / attackRate_ - 1.0) / attackSpeed_;
        if (rangedGap_ > 0) nextAttack_ += rangedGap_;
        // The target fell (another enemy is focused now), or went untargetable, during the wind-up: the attack is lost.
        if (!hasPrimary() || P().uid != attackUid || !canTarget(P(), t_)) return true;
        if (stealthVeil_ && !stealthVeil_->breaksAtStart) breakStealth(t_);
        basicAttack(wu);
        // A teammate's on-hit buff or empowered attacks (5v5: Ardent Censer, Nami E).
        if (tf_ && hasPrimary()) {
            double extra = extOnhit_;
            if (extCharges_ > 0 && t_ < extChargeUntil_) { extra += extChargeDmg_; --extCharges_; }
            if (extra > 0) deal(&P(), extra, DamageType::Magic, SrcItems);
        }
        // Jhin: after the last round of ammunition, no attack until the reload is done.
        if (const int every = static_cast<int>(FX("reload_every")); every > 0 && attacks_ % every == 0)
            nextAttack_ = std::max(nextAttack_, t_ + FX("reload_time"));
    }
    return true;
}

Result Fight::finish() {
    if (!dead_) {
        advance(duration_);
        if (!dead_) res_.timeAlive = duration_;
    }
    // A fight that lasts until you die ends when you do.
    if (sc_.untilDeath && dead_) res_.duration = std::max(res_.timeAlive, 0.5);
    res_.exposure = exposureTime_ > 0 ? exposureSum_ / exposureTime_ : 0.0;
    res_.allyAmp = exposureTime_ > 0 ? allyAmpSum_ / exposureTime_ : 0.0;
    { const double alive = dead_ ? res_.timeAlive : duration_; res_.bonusMs = alive > 0 ? msSum_ / alive : 0.0; }
    res_.allyGain += allyAmpSum_ * rules_.ally.nearby * rules_.ally.dps;  // your resist cuts, for the allies next to you
    if (trace_) {
        lastSelfAt_ = -1;
        recordSelf(dead_ ? res_.timeAlive : duration_);
        TraceEvent ev;
        // After a death that ends the fight, the replay runs on a few seconds for the enemies' dance.
        ev.t = sc_.untilDeath && dead_ ? res_.timeAlive + kDanceTail : duration_; ev.kind = "end";
        // Crowd control is drawn for the longest possible fight; drop what falls after the end.
        auto& evs = trace_->events;
        evs.erase(std::remove_if(evs.begin(), evs.end(), [&](const TraceEvent& x) { return x.t > ev.t; }), evs.end());
        record(ev);
        std::stable_sort(trace_->events.begin(), trace_->events.end(),
                         [](const TraceEvent& a, const TraceEvent& b) { return a.t < b.t; });
    }
    return res_;
}

// ---- True 5v5 (README.md "True 5v5", Nico 2026-12-05) ----------------------------------------------------------
// Every champion of both teams plays its own Fight (its whole kit, items and augments, its own targeting and
// movement), and the ten are stepped together on one clock: the champion furthest behind in time makes its next
// decision (a cast, an attack or a wait), so nobody runs more than one decision ahead of the others. Each Fight's
// enemies_ are the other team's champions as it sees them, synced from them every tick (where they stand, their
// Health and shields, Armor and Magic Resist, untargetability, stealth, crowd control). What one champion does to
// another reaches it: damage goes through the target's own shields, damage reduction, Death's Dance, Zhonya's and
// cheats (takeHit), crowd control through its tenacity and Combo Breaker (takeCc), heals, shields and buffs land on
// the teammate who needs them (teamCare, teamBuff). A champion is down only when its own Health runs out; its killer
// gets the kill, and teammates who hurt it or helped someone who did in the last 10 s get an assist (takedown
// effects: Endless Hunger's Feast, Hubris, Death's Dance's cleanse, Axiom Arc...). The fight ends when one team is
// down, or at Rules::team5Cap seconds.
//
// Coordinates: each Fight works in its own frame (its team at x near 0, the other team further up the lane at +x).
// Team 0's frame is the shared one; team 1's is turned half way round (x -> distance - x, y -> -y).
class TeamFight {
public:
    struct Pick { const Library* lib; const ChampionKit* kit; const Build* build; const Scenario* sc; };
    TeamFight(const std::array<std::vector<Pick>, 2>& picks, uint64_t trial, double cap,
              std::array<std::vector<FightTrace>, 2>* traces = nullptr)
        : cap_(cap) {
        for (int s = 0; s < 2; ++s) {
            for (size_t i = 0; i < picks[s].size(); ++i) {
                const Pick& p = picks[s][i];
                FightTrace* tr = traces ? &(*traces)[s][i] : nullptr;
                units_[s].push_back(std::make_unique<Fight>(*p.lib, *p.kit, *p.build, *p.sc, trial * 16 + static_cast<uint64_t>(s * 8) + i, tr));
            }
            lastHurt_[s].assign(picks[s].size(), std::vector<double>(picks[1 - s].size(), -1e9));
            lastHelp_[s].assign(picks[s].size(), std::vector<double>(picks[s].size(), -1e9));
        }
        distance_ = picks[0].empty() ? 1300.0 : picks[0].front().sc->startDistance;
        // Backing off is its own draw, apart from the champions' (Rules::team5BackOff).
        backOffRng_ = Rng(picks[0].empty() ? trial : picks[0].front().sc->seed ^ (trial * 0x9E3779B97F4A7C15ULL), 0x5EB0FF);
        // The poke phase's length, its own draw (Rules::team5PokeMean).
        if (!picks[0].empty() && picks[0].front().lib->rules.team5PokeMean > 0) {
            Rng pokeRng(picks[0].front().sc->seed ^ (trial * 0x9E3779B97F4A7C15ULL), 0x90CE);
            double u = pokeRng.uniform();
            while (u <= 1e-12) u = pokeRng.uniform();
            pokeEnd_ = -picks[0].front().lib->rules.team5PokeMean * detmath::log(u);
            allIn_ = false;
        }
        for (int s = 0; s < 2; ++s)
            for (size_t i = 0; i < units_[s].size(); ++i) join(s, i);
        setupMinions(picks, trial);  // README.md "Minion waves" (off unless team5_minions)
    }

    // Plays the fight out; then results_, end_ (seconds), winner_ (0, 1, or -1 if both teams still stand at the cap)
    // and deaths_ (who went down when) hold the outcome.
    void run() {
        for (int s = 0; s < 2; ++s)
            for (auto& u : units_[s]) u->begin();
        for (int s = 0; s < 2; ++s)
            for (auto& u : units_[s]) {
                u->teamSync(0);
                u->primary_ = u->nearestAlive(u->me_);
                u->recordFocus();
            }
        std::array<std::vector<bool>, 2> done{std::vector<bool>(units_[0].size(), false), std::vector<bool>(units_[1].size(), false)};
        for (long guard = 0; guard < 4000000 && !out(0) && !out(1); ++guard) {
            Fight* next = nullptr;
            int ns = 0;
            size_t ni = 0;
            for (int s = 0; s < 2; ++s)
                for (size_t i = 0; i < units_[s].size(); ++i) {
                    Fight& u = *units_[s][i];
                    if (done[s][i] || u.dead_) continue;
                    if (!next || u.t_ < next->t_) { next = &u; ns = s; ni = i; }
                }
            if (!next) break;
            if (minions_.active() && minions_.nextAt() < next->t_) { stepMinions(next->t_); continue; }  // the waves first
            if (!next->step()) done[ns][ni] = true;
        }
        std::stable_sort(deaths_.begin(), deaths_.end(), [](const TeamEvent& a, const TeamEvent& b) { return a.t < b.t; });
        winner_ = out(1) && !out(0) ? 0 : out(0) && !out(1) ? 1 : -1;
        end_ = cap_;
        if (winner_ >= 0) {  // when the last of the losing team fell or turned to run
            end_ = 0;
            for (const auto& u : units_[1 - winner_]) end_ = std::max(end_, u->dead_ ? u->res_.timeAlive : std::min(u->t_, cap_));
        }
        for (int s = 0; s < 2; ++s)
            for (auto& u : units_[s]) {
                if (!u->dead_) {
                    u->duration_ = end_;
                    u->res_.duration = end_;
                } else {
                    u->res_.duration = end_;
                }
                results_[s].push_back(u->finish());
                results_[s].back().duration = end_;
                results_[s].back().hpLeft = u->dead_ ? 0.0 : std::max(0.0, u->myHp_);
            }
    }

    double cap_ = 60, end_ = 0, distance_ = 1300;
    std::array<bool, 2> backingOff_{false, false};  // the team has backed off (Rules::team5BackOff)
    double pokeEnd_ = 0;   // the poke phase turns into the all-in by then (Rules::team5PokeMean)
    bool allIn_ = true;    // the poke phase is over
    // Still poking at time t: until pokeEnd_, any champion seen under team5PokeHp of its Health, or the first death.
    bool poking(double t) {
        if (allIn_) return false;
        if (t >= pokeEnd_ || !deaths_.empty()) { allIn_ = true; return false; }
        for (int s = 0; s < 2; ++s)
            for (const auto& u : units_[s])
                if (u->maxHp_ > 0 && u->myHp_ < u->rules_.team5PokeHp * u->maxHp_) { allIn_ = true; return false; }
        return true;
    }
    Rng backOffRng_{1, 0x5EB0FF};
    // At a death (who just fell), each team still in the fight decides whether to back off (Rules::team5BackOff).
    void decideBackOff(const Fight& who) {
        std::array<int, 2> standing{0, 0};
        std::array<double, 2> health{0, 0};
        for (int s = 0; s < 2; ++s)
            for (const auto& u : units_[s])
                if (u.get() != &who && !u->dead_ && !u->fleeing_) {
                    ++standing[static_cast<size_t>(s)];
                    health[static_cast<size_t>(s)] += u->maxHp_ > 0 ? std::clamp(u->myHp_ / u->maxHp_, 0.0, 1.0) : 0.0;
                }
        for (int s = 0; s < 2; ++s) {
            const size_t i = static_cast<size_t>(s), o = 1 - i;
            if (units_[s].empty() || backingOff_[i] || standing[i] == 0 || standing[o] == 0) continue;
            const Rules& r = units_[s].front()->rules_;
            if (!r.team5BackOff || (r.team5ToAce & (s == 0 ? 1 : 2))) continue;
            const double gap = health[o] / standing[o] - health[i] / standing[i];
            const double x = r.team5BackOffBase + r.team5BackOffDown * (standing[o] - standing[i]) + r.team5BackOffHealth * gap;
            // u < 1 / (1 + e^-x), compared as log odds (detmath has no exp; native and WASM stay identical).
            const double u = std::clamp(backOffRng_.uniform(), 1e-12, 1.0 - 1e-12);
            if (detmath::log(u / (1.0 - u)) < x) backingOff_[i] = true;
        }
    }
    int winner_ = -1;
    std::vector<TeamEvent> deaths_;
    std::array<std::vector<Result>, 2> results_;
    std::array<std::vector<std::unique_ptr<Fight>>, 2> units_;
    // lastHurt_[side][victim][attacker]: when each champion of the other team last damaged or crowd-controlled it.
    std::array<std::vector<std::vector<double>>, 2> lastHurt_;
    // lastHelp_[side][giver][receiver]: when a champion last healed, shielded or buffed a teammate.
    std::array<std::vector<std::vector<double>>, 2> lastHelp_;
    const Fight* hitter_ = nullptr;  // the champion whose hit is being taken right now (kill credit)
    // Minion waves (README.md "Minion waves"; minions.hpp), defined with the Fight minion hooks.
    MinionField minions_;
    void setupMinions(const std::array<std::vector<Pick>, 2>& picks, uint64_t trial);
    void stepMinions(double upTo);
    static constexpr double kAssistWindow = 10.0;  // League: damage or help in the last 10 s earns an assist

    static Vec flip(Vec v, double d) { return {d - v.x, -v.y}; }
    bool wiped(int s) const {
        for (const auto& u : units_[s]) if (!u->dead_) return false;
        return !units_[s].empty();
    }
    // Out of the fight: everyone down or running.
    bool out(int s) const {
        for (const auto& u : units_[s]) if (!u->dead_ && !u->fleeing_) return false;
        return !units_[s].empty();
    }

    // A champion joins: its own fight's drawn stand-ins are replaced by the real other team.
    void join(int s, size_t i) {
        Fight& f = *units_[s][i];
        f.tf_ = this;
        f.side_ = s;
        f.slot_ = static_cast<int>(i);
        f.duration_ = cap_;
        f.cc_.clear();
        f.incomingDps_ = 0;
        f.incomingRoll_ = 0;
        f.enemyKits_.clear();
        f.engageAt_ = 0;
        f.teamAntiHeal_ = false;
        f.ccLeft_ = 1;
        if (f.rules_.realistic >= 0.5)
            if (const auto it = f.rules_.team5AttackRates.find(f.base_.id); it != f.rules_.team5AttackRates.end()) f.attackRate_ = it->second;
        // Its spot in its team's line: short-ranged champions in front, long-ranged ones behind.
        const double reach = std::min(std::max(f.attackRange_, 125.0), 650.0), spread = f.rules_.team5Spread;
        f.me_ = {-0.5 * (reach - 400.0) + f.moveRng_.normal(0, 0.6 * spread),
                 std::clamp(f.moveRng_.normal(0, spread), -f.rules_.laneHalfWidth, f.rules_.laneHalfWidth)};
        // A fight that opens with pokes starts with the teams apart, at least poke range between them (Rules::team5PokeMean).
        if (!allIn_) f.me_.x = std::min(f.me_.x, 0.5 * (distance_ - f.rules_.team5PokeRange));
        // The other team, in its order: enemies_[j] is champion j of the other side.
        f.team_.clear();
        f.enemies_.clear();
        for (size_t j = 0; j < units_[1 - s].size(); ++j) {
            const ChampionKit& k = units_[1 - s][j]->base_;
            const EnemyProfile* prof = nullptr;
            for (const auto& p : f.sc_.enemies)
                if (p.championId == k.championId) { prof = &p; break; }
            f.team_.push_back(prof);
            f.nextUid_ = static_cast<int>(j);
            f.enemies_.push_back(f.spawnEnemy(prof));
            f.enemies_.back().uid = static_cast<int>(j);
        }
        f.nextUid_ = static_cast<int>(units_[1 - s].size());
        f.primary_ = -1;
    }

    Fight& unit(int s, size_t i) { return *units_[s][i]; }
    double maxHp(int s, size_t i) const { return units_[s][i]->maxHp_; }

    // Fight `who` went down at `at`: its killer (the champion whose hit it was, else the one that hurt it last) gets
    // the kill, and the killer's teammates who hurt it, or helped someone who did, in the last 10 s get assists.
    void died(const Fight& who, double at) {
        const int vs = who.side_, ks = 1 - vs;
        const size_t v = static_cast<size_t>(who.slot_);
        deaths_.push_back({at, vs, v});
        decideBackOff(who);
        const auto& hurt = lastHurt_[vs][v];
        int killer = -1;
        if (hitter_ && hitter_->side_ == ks) killer = hitter_->slot_;
        else {
            double last = at - kAssistWindow;
            for (size_t a = 0; a < hurt.size(); ++a)
                if (hurt[a] >= last && !units_[ks][a]->dead_) { last = hurt[a]; killer = static_cast<int>(a); }
        }
        for (size_t a = 0; a < units_[ks].size(); ++a) {
            Fight& u = *units_[ks][a];
            Enemy& seen = u.enemies_[v];
            if (static_cast<int>(a) == killer) {
                if (hitter_ != &u && !u.dead_) {  // a kill not from a hit being dealt (a bleed, its own borrowed time)
                    const double keep = u.t_;
                    u.t_ = std::max(u.t_, at);
                    if (seen.alive) u.onKill(&seen);
                    u.t_ = keep;
                }
                continue;  // the hit's own deal() credits the kill
            }
            bool helped = hurt[a] >= at - kAssistWindow;
            for (size_t b = 0; b < units_[ks].size() && !helped; ++b)
                helped = hurt[b] >= at - kAssistWindow && lastHelp_[ks][a][b] >= at - kAssistWindow;
            if (helped && !u.dead_) u.assist(seen, at);
            seen.alive = false;
            seen.respawnAt = 1e18;
            seen.hp = 0;
        }
    }
};

}  // namespace

// The 5v5 hooks of Fight (README.md "True 5v5").
namespace {
void Fight::teamSync(double now) {
    auto& foes = tf_->units_[1 - side_];
    const double d = tf_->distance_;
    for (size_t j = 0; j < foes.size() && j < enemies_.size(); ++j) {
        const Fight& b = *foes[j];
        Enemy& e = enemies_[j];
        if (!e.alive) continue;  // once down, down for this fight
        if (b.dead_) {
            e.alive = false;
            e.respawnAt = 1e18;
            e.hp = 0;
            continue;
        }
        e.pos = TeamFight::flip(b.me_, d);
        e.vel = {-b.myVel_.x, -b.myVel_.y};
        e.maxHp = b.maxHp_;
        e.hp = b.myHp_ + b.shieldLeft(now);
        e.bonusHp = b.bonusHp_;
        if (e.armor != b.armor_ || e.mr != b.mr_) {
            e.armor = b.armor_;
            e.mr = b.mr_;
            e.physMult = physMultOf(e);
            e.magicMult = magicMultOf(e);
        }
        e.moveSpeed = b.effMs();
        e.untargetFrom = b.untargetFrom_;
        e.untargetUntil = b.untargetUntil_;
        e.invulnUntil = b.invulnUntil_;
        e.stealthFrom = b.stealthFrom_;
        e.stealthUntil = b.stealthUntil_;
        e.camo = b.camo_;
        e.ccUntil = b.ccEndAt(now);
        e.rootUntil = b.rootUntil_;
        e.slowUntil = b.slowUntil_;
        e.slow = b.slow_;
        e.silenceUntil = b.silenceUntil_;
    }
}

bool Fight::teamHit(Enemy& target, double raw, double dmg, DamageType type, bool attack, bool execute) {
    const size_t j = static_cast<size_t>(&target - enemies_.data());
    Fight& b = tf_->unit(1 - side_, j);
    tf_->lastHurt_[1 - side_][j][static_cast<size_t>(slot_)] = t_;
    if ((reave_ > 0 || reaveWounds_ > 0) && dmg > 0 && !b.dead_) {  // Serpent's Fang (README.md "True 5v5")
        const bool affected = t_ < b.reaveUntil_;
        if (!affected)
            for (auto& sh : b.shields_) sh.amount *= 1.0 - reave_;
        b.reaveCut_ = std::max(affected ? b.reaveCut_ : 0.0, reaveWounds_);
        b.reaveUntil_ = std::max(b.reaveUntil_, t_ + reaveDuration_);
    }
    const Fight* prev = tf_->hitter_;
    tf_->hitter_ = this;
    const double pace = rules_.team5Pace;  // 5v5 pace (Rules::team5Pace)
    const bool killed = b.takeHit(static_cast<size_t>(slot_), raw * pace, dmg * pace, type, attack, execute, t_);
    tf_->hitter_ = prev;
    target.hp = b.dead_ ? 0.0 : b.myHp_ + b.shieldLeft(t_);
    return killed;
}

void Fight::teamCc(Enemy& target, const std::string& kind, double duration, double slow) {
    const size_t j = static_cast<size_t>(&target - enemies_.data());
    Fight& b = tf_->unit(1 - side_, j);
    tf_->lastHurt_[1 - side_][j][static_cast<size_t>(slot_)] = t_;
    b.takeCc(kind, t_, duration, slow);
}

// The teammate a heal, shield or buff goes to: alive and within range; by need (lowest share of Health) or, for buffs,
// the one dealing the most damage so far (the damage carry). allyOnly leaves you out; skip leaves one out.
int Fight::teamPick(double range, bool allyOnly, int skip, bool byNeed) const {
    const auto& team = tf_->units_[side_];
    int best = -1;
    double score = 0;
    for (size_t i = 0; i < team.size(); ++i) {
        const Fight& u = *team[i];
        const int k = static_cast<int>(i);
        if (u.dead_ || k == skip || (allyOnly && k == slot_)) continue;
        if (k != slot_ && len(u.me_ - me_) > range + 2 * rules_.hitbox) continue;
        const double sc = byNeed ? -(u.maxHp_ > 0 ? (u.myHp_ + u.shieldLeft(t_)) / u.maxHp_ : 1.0) : u.res_.totalDamage + 1e-6 * (10 - k);
        if (best < 0 || sc > score) { best = k; score = sc; }
    }
    return best;
}

void Fight::creditCare(int giver, double amount) {
    Result& g = tf_->unit(side_, static_cast<size_t>(giver)).res_;
    g.healShieldOut += amount;  // what a shield stopped or a heal over time filled
    if (giver != slot_) g.careAllies += amount;  // on a teammate, not the giver
}

void Fight::teamGive(int slot, double amount, bool shield, double duration, double over) {
    if (slot < 0 || amount <= 0 || dead_) return;
    if (duration <= 0) duration = 2.5;
    if (slot == slot_) {
        if (shield) careShield(amount, duration, 'A');
        else careHealOver(amount, over);
        return;
    }
    Fight& r = tf_->unit(side_, static_cast<size_t>(slot));
    tf_->lastHelp_[side_][static_cast<size_t>(slot_)][static_cast<size_t>(slot)] = t_;
    const double given = amount * (shield ? ch_.mayhemShielding : ch_.mayhemHealing * rules_.allyHealMult);
    (shield ? res_.shieldAllies : res_.healAllies) += given;
    const double landed = r.takeCare(given, shield, duration, t_, slot_, over);
    res_.healShieldOut += landed;
    res_.careAllies += landed;
}

void Fight::teamBuffTo(int slot, const char* key, double dur, double ad, double ap, double as, double ah, double onhit, double amp,
                       int charges) {
    if (slot < 0 || dead_) return;
    Fight& r = tf_->unit(side_, static_cast<size_t>(slot));
    if (slot != slot_) tf_->lastHelp_[side_][static_cast<size_t>(slot_)][static_cast<size_t>(slot)] = t_;
    r.takeBuff(std::string(key) + "#" + std::to_string(side_) + "." + std::to_string(slot_), t_, dur, ad, ap, as, ah, onhit, amp, charges);
}

bool Fight::teamCare(double amount, bool shield, double duration, double range, bool allyOnly, double over) {
    const int to = teamPick(range, allyOnly, -1, true);
    if (to < 0 || to == slot_) return false;
    teamGive(to, amount, shield, duration, over);
    careTo_ = to;
    return true;
}

int Fight::teamCareAllAt(double amount, bool shield, double duration, double radius, Vec center) {
    int n = 0;
    double low = 2;
    const auto& team = tf_->units_[side_];
    for (size_t i = 0; i < team.size(); ++i) {
        const Fight& u = *team[i];
        const int k = static_cast<int>(i);
        if (u.dead_ || k == slot_ || len(u.me_ - center) > radius + rules_.hitbox) continue;
        const double share = u.maxHp_ > 0 ? u.myHp_ / u.maxHp_ : 1.0;
        teamGive(k, amount, shield, duration);
        ++n;
        if (share < low) { low = share; careTo_ = k; }
    }
    return n;
}

void Fight::teamCareAll(double amount, bool shield, double duration, double radius) {
    careTo_ = -1;
    double low = 2;
    const auto& team = tf_->units_[side_];
    for (size_t i = 0; i < team.size(); ++i) {
        const Fight& u = *team[i];
        const int k = static_cast<int>(i);
        if (u.dead_ || k == slot_ || len(u.me_ - me_) > radius + 2 * rules_.hitbox) continue;
        const double share = u.maxHp_ > 0 ? u.myHp_ / u.maxHp_ : 1.0;
        teamGive(k, amount, shield, duration);
        if (share < low) { low = share; careTo_ = k; }
    }
}

void Fight::teamBuff(const char* key, double allies, double dur, double ad, double ap, double as, double ah, double onhit, double amp,
                     int charges) {
    const auto& team = tf_->units_[side_];
    std::vector<std::pair<double, int>> order;
    for (size_t i = 0; i < team.size(); ++i) {
        const Fight& u = *team[i];
        const int k = static_cast<int>(i);
        if (u.dead_ || k == slot_ || len(u.me_ - me_) > 800 + 2 * rules_.hitbox) continue;
        order.push_back({-u.res_.totalDamage, k});
    }
    std::stable_sort(order.begin(), order.end());
    const size_t n = allies > 0 ? std::min(order.size(), static_cast<size_t>(allies + 0.5)) : order.size();
    for (size_t i = 0; i < n; ++i) teamBuffTo(order[i].second, key, dur, ad, ap, as, ah, onhit, amp, charges);
}

void Fight::teamDied(double at) { tf_->died(*this, at); }
bool Fight::teamBackingOff() const { return tf_->backingOff_[static_cast<size_t>(side_)]; }
bool Fight::poking() const { return tf_ ? tf_->poking(t_) : pokingAt(t_); }
bool Fight::teamToAce() const { return (rules_.team5ToAce & (side_ == 0 ? 1 : 2)) != 0; }

// A push away from teammates closer than Rules::team5Gap, stronger the closer they are (at most 1).
Vec Fight::teamSpacing() const {
    Vec push{0, 0};
    const double gap = rules_.team5Gap;
    for (const auto& u : tf_->units_[side_]) {
        if (u.get() == this || u->dead_) continue;
        const Vec away = me_ - u->me_;
        const double d = len(away);
        if (d < gap) push = push + unit(away, {0, slot_ % 2 ? 1.0 : -1.0}) * ((gap - d) / gap);
    }
    return len(push) > 1 ? unit(push) : push;
}

// ---- Minion waves (README.md "Minion waves"; minions.hpp) ----------------------------------------------------------
// The field works in the shared frame (team 0's); a team 1 champion sees it turned half way round, the same turn
// teamSync gives the other team (x -> distance - x, y -> -y), which is its own inverse.
static Vec minionFrame(int side, Vec v, double distance) { return side == 0 ? v : Vec{distance - v.x, -v.y}; }

// A minion as a stand-in enemy, for the damage formulas (resists, max/current Health scalings, your penetration).
static Enemy minionProxy(const Minion& m) {
    Enemy e;
    e.hp = m.hp;
    e.maxHp = m.maxHp;
    e.armor = m.armor;
    e.mr = m.mr;
    e.alive = true;
    return e;
}

void TeamFight::setupMinions(const std::array<std::vector<Pick>, 2>& picks, uint64_t trial) {
    if (picks[0].empty() || picks[1].empty()) return;
    const Rules& r = picks[0].front().lib->rules;
    if (r.team5Minions < 0.5 || !r.minions.loaded) return;
    // The fight's game second: the minute a typical Mayhem player reaches the fight's level (both teams' mean).
    double lv = 0, n = 0;
    for (int s = 0; s < 2; ++s)
        for (const auto& p : picks[s]) lv += p.sc->level, n += 1;
    const double minute = r.minuteAt(static_cast<int>(std::floor(lv / n + 0.5)));
    if (minute > 1e8) return;  // no level minutes: no game time to place the waves at
    // Its own random stream, so the champions' draws stay what they were without minions.
    mcrng::Rng rng(picks[0].front().sc->seed ^ 0x6d696e696f6e73ULL, trial);
    minions_.setup(r.minions, minute * 60.0, distance_, r.laneHalfWidth, rng, r.minionFillLo);
}

void TeamFight::stepMinions(double upTo) {
    const double to = std::min(upTo, minions_.nextAt());
    std::vector<MinionChamp> champs[2];
    for (int s = 0; s < 2; ++s)
        for (size_t i = 0; i < units_[s].size(); ++i) {
            const Fight& u = *units_[s][i];
            MinionChamp c;
            const Vec p = minionFrame(s, u.me_, distance_);
            c.x = p.x;
            c.y = p.y;
            c.alive = !u.dead_;
            c.targetable = !u.meUntargetable(to) && !u.meHidden(to);
            c.radius = u.rules_.hitbox;
            // Call for help: it hurt a champion of the minions' side lately (wiki: they keep at it a short while).
            for (const auto& victim : lastHurt_[1 - s])
                if (i < victim.size() && victim[i] >= to - 2.0) { c.hitAlly = true; break; }
            champs[s].push_back(c);
        }
    std::vector<MinionChampHit> hits;
    minions_.advance(to, champs, hits);
    for (const auto& h : hits)
        if (static_cast<size_t>(h.slot) < units_[h.side].size()) units_[h.side][static_cast<size_t>(h.slot)]->takeMinionHit(h.damage, h.at);
}

// A minion's attack lands on you: physical, through your Armor (minions have no penetration), damage reduction,
// dodges and shields. Not a champion's hit: no thorns, no on-hit reactions, no Zhonya's press timing.
bool Fight::takeMinionHit(double dmg, double at) {
    if (dead_ || dying_ || at < 0) return false;
    const double keep = t_;
    t_ = std::max(at, 0.0);
    const double now = t_;
    bool killed = false;
    if (now < invulnUntil_) {
        if (now >= deadUntil_) res_.mitigated += dmg;
    } else {
        double hit = dmg * 100.0 / (100.0 + std::max(0.0, armor_));
        hit *= (1.0 - std::clamp(buffDr_, 0.0, 1.0)) * (1.0 - std::clamp(buffPhysDr_, 0.0, 1.0)) * (1.0 - std::clamp(buffDodge_, 0.0, 1.0));
        if (now < reductionUntil_) hit *= 1.0 - get(fx_, "r_reduction");
        const double lost = absorb(hit, now);
        res_.mitigated += std::max(0.0, dmg - std::min(lost, myHp_));
        if (lost >= myHp_) {
            res_.damageTaken += myHp_;
            myHp_ = 0;
            if (!cheatDeath(now)) {
                die(now);
                killed = true;
            }
        } else if (lost > 0) {
            myHp_ -= lost;
            res_.damageTaken += lost;
            storeGray(now, lost);
            lifeline(now);
            afterDamageTaken(now, lost);
            recordSelf(now);
        }
    }
    t_ = keep;
    return killed;
}

// Your damage to minion k (after its resists): life steal (attacks) and omnivamp heal you for it (heal(), so 5v5
// healing rules apply). Returns true if it died by your hand.
bool Fight::minionDamage(size_t k, double dmg, bool physical, bool attack) {
    MinionField& f = tf_->minions_;
    Minion& m = f.minions()[k];
    if (!m.here(t_) || dmg <= 0) return false;
    const double dealt = std::min(m.hp, dmg);
    res_.minionDamage += dealt;
    double vamp = omnivamp_ + buffVamp_ + (attack ? lifesteal_ : 0.0) + (physical ? get(fx_, "physical_vamp") : 0.0);
    if (vamp > 0) {
        const double before = res_.healed;
        heal(dealt * vamp * vampStat(), true);
        res_.minionHealed += res_.healed - before;
    }
    if (!f.hurt(k, dmg)) return false;
    ++res_.minionKills;
    return true;
}

double Fight::minionHitRaw(const Ability& a, const Minion& m, double amp) {
    Enemy e = minionProxy(m);
    if (!a.minionHit.empty() && !a.hits.empty()) {  // the game's own damage to minions replaces the hits
        const DamageType ty = a.hits.front().type;
        return scaled(a.minionHit) * amp * (ty == DamageType::Physical ? physMultOf(e) : ty == DamageType::Magic ? magicMultOf(e) : 1.0);
    }
    double total = 0;
    for (const auto& h : a.hits) {
        double raw = hitRaw(h, e) * amp;
        if (h.perSecond) raw *= std::min(a.duration > 0 ? a.duration : rules_.dotDuration, cooldownOf(a));
        total += raw * (h.type == DamageType::Physical ? physMultOf(e) : h.type == DamageType::Magic ? magicMultOf(e) : 1.0);
    }
    return total;
}

bool Fight::minionsOn() const { return tf_ && tf_->minions_.active(); }

// A stopping skillshot (Line + stops, or missile_stops from game data: Ezreal Q, Morgana Q, Blitzcrank Q) hits the first unit in its path: a minion
// standing in front of the champion it would hit takes it instead. `hit` is (distance along the line, champion).
void Fight::minionBlock(std::vector<std::pair<double, Enemy*>>& hit, Vec dir, const Ability& a) {
    MinionField& f = tf_->minions_;
    blockedBy_ = -1;
    if (!f.active()) return;
    const Vec o = minionFrame(side_, me_, tf_->distance_);
    const Vec d = side_ == 0 ? dir : Vec{-dir.x, -dir.y};
    double along = 0;
    const int k = f.firstOnLine(1 - side_, o.x, o.y, d.x, d.y, a.geo.range, 0.5 * a.geo.width, t_, &along);
    if (k < 0) return;
    double first = 1e18;
    for (const auto& [x, e] : hit) first = std::min(first, x);
    if (along >= first) return;  // the champion is nearer: it takes the hit
    if (!hit.empty()) ++res_.minionBlocks;
    hit.clear();
    blockedBy_ = k;
}

// The cast's damage on minions: the one that stopped its skillshot, or every minion in its area.
void Fight::minionsFromCast(const Ability& a, Vec aim, double amp) {
    MinionField& f = tf_->minions_;
    const int blocked = std::exchange(blockedBy_, -1);
    if (!f.active() || a.hits.empty()) return;
    const Geometry& g = a.geo;
    std::vector<size_t> hit;
    if (blocked >= 0) {
        hit.push_back(static_cast<size_t>(blocked));
    } else {
        if (g.selfBuff || g.shape == Shape::Single || (g.shape == Shape::Line && (g.stops || g.missileStops))) return;
        const Vec w = minionFrame(side_, me_, tf_->distance_);
        const Vec dir = unit(aim - me_);
        for (size_t k : f.near(1 - side_, w.x, w.y, std::max(0.0, g.range) + g.radius + 100.0, t_)) {
            const Minion& m = f.minions()[k];
            if (inside(g, minionFrame(side_, {m.x, m.y}, tf_->distance_), me_, dir, aim)) hit.push_back(k);
        }
    }
    const bool physical = a.hits.front().type == DamageType::Physical;
    for (size_t k : hit) {
        const Minion& m = f.minions()[k];
        if (!m.here(t_)) continue;
        minionDamage(k, minionHitRaw(a, m, amp), physical, false);
    }
}

// No champion within reach (its target is more than Rules::minionAttackGap past it): attack the lowest-Health
// enemy minion in reach (last hits), for life steal and on-kill effects, as players do while they close in.
bool Fight::minionAttack() {
    MinionField& f = tf_->minions_;
    if (!f.active() || dead_ || fleeing_) return false;
    if (hasPrimary() && distTo(P()) <= attackReach() + rules_.minionAttackGap) return false;
    const Vec w = minionFrame(side_, me_, tf_->distance_);
    const auto in = f.near(1 - side_, w.x, w.y, attackRange_ + rules_.hitbox, t_);
    if (in.empty()) return false;
    size_t pick = in.front();
    for (size_t k : in)
        if (f.minions()[k].hp < f.minions()[pick].hp) pick = k;
    const double start = t_, wu = ticked(t_, windupTime());
    busyUntil_ = t_ + wu;
    t_ += wu;
    if (t_ >= duration_ || advance(t_)) return true;
    nextAttack_ = start + 1.0 / attackSpeed_;
    if (attackRate_ < 1.0) nextAttack_ += (1.0 / attackRate_ - 1.0) / attackSpeed_;
    const Minion& m = f.minions()[pick];
    if (!m.here(t_)) return true;
    const Enemy e = minionProxy(m);
    const double raw = ad_ * attackMult_ * (1.0 + std::min(1.0, crit_) * (rules_.critMult + critDamage_ - 1.0));
    minionDamage(pick, raw * physMultOf(e), true, true);
    return true;
}

// A kill-reset dash (Irelia Q): with the target out of its range, dash onto an enemy minion it kills that is nearer
// the target; the kill gives the cooldown back and its heal lands, as players chain it in lane.
bool Fight::minionHop(size_t i, double need) {
    MinionField& f = tf_->minions_;
    if (!f.active() || !hasPrimary() || fleeing_) return false;
    const Ability& a = ch_.abilities[i];
    const double range = a.geo.range > 0 ? a.geo.range : 600.0;
    const Vec w = minionFrame(side_, me_, tf_->distance_), tw = minionFrame(side_, P().pos, tf_->distance_);
    // Out of reach, it must bring you real ground closer. In reach, with Rules::minionHopInReach, a free refunded
    // cast (its heal, on-hit stacks) that leaves the target still in reach.
    const double away = len(P().pos - me_);
    if (away <= need && !(rules_.minionHopInReach > 0)) return false;
    double bestGap = away > need ? away - 100.0 : need;
    int best = -1;
    for (size_t k : f.near(1 - side_, w.x, w.y, range, t_)) {
        const Minion& m = f.minions()[k];
        if (minionHitRaw(a, m, abilityAmp_) < m.hp) continue;  // it wouldn't die: no refund
        const double gap = len(Vec{m.x, m.y} - tw);
        if (gap < bestGap) { bestGap = gap; best = static_cast<int>(k); }
    }
    if (best < 0) return false;
    const size_t k = static_cast<size_t>(best);
    const Vec to = minionFrame(side_, {f.minions()[k].x, f.minions()[k].y}, tf_->distance_);
    const double dist = len(to - me_);
    spend(costOf(a), t_);
    castAt_[slotIndex(a.slot)] = t_;
    breakStealth(t_, a.slot);
    const double dt = ticked(t_, dist / std::max(1.0, a.dashSpeedBonus + effMs()));
    busyUntil_ = t_ + dt;
    me_ = to - unit(to - me_) * rules_.hitbox;
    clampLane(me_);
    energizeMoved(dist);
    recordPositions(t_, true);
    t_ += dt;
    if (t_ >= duration_ || advance(t_)) return true;
    const Minion& m = f.minions()[k];
    bool killed = false;
    if (m.here(t_)) {
        killed = minionDamage(k, minionHitRaw(a, m, abilityAmp_), a.hits.empty() || a.hits.front().type == DamageType::Physical, false);
        if (!a.heal.empty()) {  // its heal lands on any unit hit (Bladesurge)
            const double before = res_.healed;
            heal(scaled(a.heal) * hsp_);
            res_.minionHealed += res_.healed - before;
        }
    }
    readyAt_[i] = killed ? t_ : t_ + cooldownOf(a);
    nextAttack_ = a.attackReset ? t_ : std::max(nextAttack_, t_);
    return true;
}
}  // namespace

// How much of the enemies' damage can reach this champion, on average over a fight
// (fights with no items, so every build sees the same scaling).
double meanExposure(const Library& lib, const ChampionKit& c, const Scenario& sc) {
    double sum = 0;
    const int n = 48;
    for (int i = 0; i < n; ++i) sum += Fight(lib, c, Build{}, sc, 1000000 + static_cast<uint64_t>(i)).run().exposure;
    return sum / n;
}

std::vector<Result> runTrials(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc,
                              uint64_t firstTrial, int count) {
    lib.validate(build);
    std::vector<Result> out;
    out.reserve(static_cast<size_t>(std::max(0, count)));
    for (int i = 0; i < count; ++i)
        out.push_back(Fight(lib, champ, build, sc, firstTrial + static_cast<uint64_t>(i)).run());
    return out;
}

void parallelFor(int n, int threads, const std::function<void(int)>& fn) {
#if !MAYHEM_THREADS
    threads = 1;  // the browser build without threads (mayhem_sim.js): one fight after another
#endif
    const int t = std::max(1, std::min(threads, n));
    if (t <= 1) {
        for (int i = 0; i < n; ++i) fn(i);
        return;
    }
#if MAYHEM_THREADS
    // Contiguous blocks, one per thread. A failure is thrown again after every thread is done: the one from the
    // lowest index, so it's the same error whatever the timing.
    std::vector<std::exception_ptr> errors(static_cast<size_t>(t));
    std::vector<int> errorAt(static_cast<size_t>(t), n);
    std::vector<std::thread> pool;
    for (int w = 0; w < t; ++w)
        pool.emplace_back([&, w] {
            const int from = static_cast<int>(static_cast<long long>(n) * w / t);
            const int to = static_cast<int>(static_cast<long long>(n) * (w + 1) / t);
            for (int i = from; i < to; ++i) {
                try {
                    fn(i);
                } catch (...) {
                    errors[static_cast<size_t>(w)] = std::current_exception();
                    errorAt[static_cast<size_t>(w)] = i;
                    return;
                }
            }
        });
    for (auto& th : pool) th.join();
    size_t first = 0;
    for (size_t w = 1; w < errors.size(); ++w)
        if (errorAt[w] < errorAt[first]) first = w;
    if (errors[first]) std::rethrow_exception(errors[first]);
#endif
}

std::vector<Result> runTrialsOn(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc, int n,
                                int threads) {
    lib.validate(build);
    std::vector<Result> out(static_cast<size_t>(std::max(0, n)));
    parallelFor(n, threads, [&](int i) { out[static_cast<size_t>(i)] = Fight(lib, champ, build, sc, static_cast<uint64_t>(i)).run(); });
    return out;
}

FightTrace traceFight(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc,
                      uint64_t trial) {
    lib.validate(build);
    FightTrace trace;
    trace.result = Fight(lib, champ, build, sc, trial, &trace).run();
    return trace;
}

StatSheet statSheet(const Library& lib, const ChampionKit& champ, const Build& build, const Scenario& sc) {
    lib.validate(build);
    return Fight(lib, champ, build, sc, 0).sheet();
}

Summary summarize(const std::vector<Result>& results) {
    Summary s;
    s.trials = static_cast<int>(results.size());
    if (results.empty()) return s;
    std::vector<double> dps;
    dps.reserve(results.size());
    double single = 0, kills = 0, total = 0, time = 0;
    for (const auto& r : results) {
        s.shortDps += r.inShort / kShortFight;
        s.longDps += r.inLong / kLongFight;
        dps.push_back(r.totalDamage / r.duration);
        single += r.primaryDamage;
        kills += r.kills;
        time += r.duration;
        s.survivalRate += r.died ? 0.0 : 1.0;
        s.meanTimeAlive += r.timeAlive;
        s.damageTakenPerSec += r.timeAlive > 0 ? r.damageTaken / r.timeAlive : 0.0;
        s.damageTaken += r.damageTaken;
        s.damageMitigated += r.mitigated;
        s.healing += r.healed;
        s.ccSeconds += r.ccDealt;
        s.ccHardSeconds += r.ccHard;
        s.ccScore += r.ccScore;
        s.shielding += r.shielded;
        s.healShieldOut += r.healShieldOut;
        s.healShieldAllies += r.careAllies;
        s.allyAmp += r.allyAmp;
        s.allyGain += r.allyGain;
        s.bonusMs += r.bonusMs;
        s.minionDamage += r.minionDamage, s.minionKills += r.minionKills, s.minionHealed += r.minionHealed, s.minionBlocks += r.minionBlocks;
        total += r.totalDamage;
        for (int i = 0; i < SrcCount; ++i) s.shareBySource[i] += r.bySource[i];
        for (size_t i = 0; i < 3; ++i) s.shareByType[i] += r.byType[i];
    }
    const double n = static_cast<double>(dps.size());
    // Damage per second is all the damage over all the seconds fought, not the average of each
    // fight's own rate: a fight that ends two seconds after one big combo has a huge rate but is
    // only two seconds of the champion's time, and averaging rates counted it like a long fight.
    s.meanDps = time > 0 ? total / time : 0.0;
    double var = 0;
    for (const auto& r : results) {
        const double off = r.totalDamage - s.meanDps * r.duration;
        var += off * off;
    }
    var /= std::max(1.0, n - 1.0);
    s.ci95 = time > 0 ? 1.96 * std::sqrt(var / n) / (time / n) : 0.0;
    std::sort(dps.begin(), dps.end());
    auto pct = [&](double p) { return dps[static_cast<size_t>(std::min(n - 1.0, std::floor(p * (n - 1.0))))]; };
    s.p5 = pct(0.05);
    s.median = pct(0.5);
    s.p95 = pct(0.95);
    s.singleTargetDps = time > 0 ? single / time : 0.0;
    s.killsPerMinute = time > 0 ? kills / time * 60.0 : 0.0;
    s.survivalRate /= n;
    s.meanTimeAlive /= n;
    s.damageTakenPerSec /= n;
    s.damagePerFight = total / n;
    s.damageTaken /= n;
    s.damageMitigated /= n;
    s.healing /= n;
    s.shielding /= n;
    s.healShieldOut /= n;
    s.healShieldAllies /= n;
    s.allyAmp /= n;
    s.allyGain /= n;
    s.bonusMs /= n;
    s.minionDamage /= n, s.minionKills /= n, s.minionHealed /= n, s.minionBlocks /= n;
    s.ccSeconds /= n;
    s.ccHardSeconds /= n;
    s.ccScore /= n;
    s.shortDps /= n;
    s.longDps /= n;
    if (total > 0)
        for (auto& x : s.shareBySource) x /= total;
    if (total > 0)
        for (auto& x : s.shareByType) x /= total;
    return s;
}

// ---------------------------------------------------------------------------
// Build optimizer
// ---------------------------------------------------------------------------

bool parseMetric(const std::string& name, Metric& out) {
    static const std::pair<const char*, Metric> names[] = {{"damage", Metric::Damage}, {"taken", Metric::Taken},
        {"mitigated", Metric::Mitigated}, {"healing", Metric::Healing}, {"cc", Metric::Cc}, {"shielding", Metric::Shielding}};
    for (const auto& [n, m] : names)
        if (name == n) { out = m; return true; }
    return false;
}

double metricOf(const Result& r, Metric m) {
    switch (m) {
        case Metric::Taken: return r.damageTaken;
        case Metric::Mitigated: return r.mitigated;
        case Metric::Healing: return r.healed;
        case Metric::Cc: return r.ccDealt;
        case Metric::Shielding: return r.shielded;
        default: return r.totalDamage / r.duration;
    }
}

double metricOf(const Summary& s, Metric m) {
    switch (m) {
        case Metric::Taken: return s.damageTaken;
        case Metric::Mitigated: return s.damageMitigated;
        case Metric::Healing: return s.healing;
        case Metric::Cc: return s.ccSeconds;
        case Metric::Shielding: return s.shielding;
        default: return s.meanDps;
    }
}

std::vector<std::string> fittingRoles(const ChampionKit& c) {
    // AP or AD kit, from the summed ability ratios; close calls get both.
    const bool ap = c.apRatios >= 0.5 * c.adRatios && c.apRatios > 0;
    const bool ad = c.adRatios >= 0.5 * c.apRatios || (c.apRatios == 0 && c.adRatios == 0);
    std::set<std::string> r;
    auto add = [&](std::initializer_list<const char*> xs) { for (auto x : xs) r.insert(x); };
    if (ap) add({"ap", "ap_onhit", "ap_tank"});
    if (ad) {
        if (c.role == "marksman") add({"crit", "onhit", "ad", "lethality"});
        else if (c.role == "assassin") add({"lethality", "ad", "crit", "ability_ad"});
        else if (c.role == "fighter") add({"bruiser", "ad", "lethality", "onhit", "ability_ad"});
        else if (c.role == "tank") add({"bruiser", "tank"});
        else add({"lethality", "ad", "crit", "ability_ad"});
    }
    if (c.role == "marksman") add({"onhit"});
    if (c.role == "tank" || c.role == "fighter" || c.role == "support") add({"tank"});
    return {r.begin(), r.end()};
}

namespace {

// A build's score over some fights: damage per second is all the damage over all the seconds
// fought (as in summarize), the other metrics the average per fight.
struct Tally {
    double sum = 0, over = 0;
    void add(const Result& r, Metric m) {
        if (m == Metric::Damage) { sum += r.totalDamage; over += r.duration; }
        else { sum += metricOf(r, m); over += 1; }
    }
    double value() const { return over > 0 ? sum / over : -1; }
};

double score(const Library& lib, const ChampionKit& c, const Build& b, const Scenario& sc, int trials,
             Metric m = Metric::Damage) {
    Tally t;
    for (const auto& r : runTrials(lib, c, b, sc, 0, trials)) t.add(r, m);
    return t.value();
}

// Whether an item shares a one-per-inventory group (Last Whisper, Hydra...) with one already in the build.
bool clashes(const Library& lib, const std::vector<std::string>& items, const std::string& item) {
    const Effect& e = lib.items.at(item);
    if (e.groups.empty()) return false;
    for (const auto& i : items)
        if (sharesGroup(lib.items.at(i), e)) return true;
    return false;
}

void combinations(int n, int k, int start, std::vector<int>& cur, std::vector<std::vector<int>>& out) {
    if (static_cast<int>(cur.size()) == k) { out.push_back(cur); return; }
    for (int i = start; i <= n - (k - static_cast<int>(cur.size())); ++i) {
        cur.push_back(i);
        combinations(n, k, i + 1, cur, out);
        cur.pop_back();
    }
}

struct ItemShortlist {
    std::string boots;                    // the best boots on their own
    std::vector<std::string> allBoots;    // every boots option that fits
    std::vector<std::string> pool;        // legendaries worth trying together
    Build greedy;                         // boots plus the best legendary added one slot at a time
};

// The quick search's first step: build greedily, one item at a time, and keep the runners-up.
ItemShortlist shortlistItems(const Library& lib, const ChampionKit& c, const Scenario& sc, int threads, Metric metric) {
    const OptimizerSettings& os = lib.optimizer;
    std::vector<std::string> boots, legendaries;
    const auto roles = fittingRoles(c);
    for (const auto& [k, e] : lib.items) {
        bool fits = !os.fittingItemsOnly;
        for (const auto& r : e.roles) fits |= std::find(roles.begin(), roles.end(), r) != roles.end();
        // Components, starters and augment rewards only go in builds picked by hand.
        if (fits && e.slot == "boots") boots.push_back(k);
        else if (fits && e.slot == "legendary") legendaries.push_back(k);
    }
    if (boots.empty() || static_cast<int>(legendaries.size()) < os.legendarySlots)
        throw std::runtime_error("not enough fitting items for " + c.name);
    const int screen = os.screenTrials * 3;

    // 1. Greedy: add the item that helps most, one slot at a time. Remember the
    //    runners-up at every step: they are the candidates for the full search.
    Build greedy;
    std::set<std::string> candidates;
    std::vector<double> sc1(std::max(boots.size(), legendaries.size()));
    parallelFor(static_cast<int>(boots.size()), threads,
                [&](int i) { sc1[i] = score(lib, c, Build{{boots[i]}, {}}, sc, screen, metric); });
    std::string bestBoots = boots[std::max_element(sc1.begin(), sc1.begin() + boots.size()) - sc1.begin()];
    greedy.items.push_back(bestBoots);
    auto addGreedily = [&](Build& g, Metric m) {
        for (int slot = 0; slot < os.legendarySlots; ++slot) {
            std::vector<std::pair<double, std::string>> scored(legendaries.size());
            parallelFor(static_cast<int>(legendaries.size()), threads, [&](int i) {
                Build b = g;
                if (std::find(b.items.begin(), b.items.end(), legendaries[i]) != b.items.end() ||
                    clashes(lib, b.items, legendaries[i])) {
                    scored[i] = {-1, legendaries[i]};
                    return;
                }
                b.items.push_back(legendaries[i]);
                scored[i] = {score(lib, c, b, sc, screen, m), legendaries[i]};
            });
            std::sort(scored.rbegin(), scored.rend());
            g.items.push_back(scored[0].second);
            const int keep = std::max(3, os.candidates / os.legendarySlots + 1);
            for (int i = 0; i < keep && i < static_cast<int>(scored.size()); ++i) candidates.insert(scored[i].second);
        }
    };
    addGreedily(greedy, metric);
    // Healing, mitigation and crowd control pile up the longer you stay alive, which a build of one or
    // two items can't show; the items that keep you up longest (most damage taken) are candidates too.
    Build sturdy{{bestBoots}, {}};
    if (metric == Metric::Healing || metric == Metric::Mitigated || metric == Metric::Cc) addGreedily(sturdy, Metric::Taken);
    std::vector<std::string> pool(candidates.begin(), candidates.end());
    // Keep the pool to the configured size, preferring the greedy picks.
    if (static_cast<int>(pool.size()) > os.candidates) {
        std::vector<std::string> trimmed(greedy.items.begin() + 1, greedy.items.end());
        for (const auto& p : std::vector<std::string>(sturdy.items.begin() + 1, sturdy.items.end()))
            if (std::find(trimmed.begin(), trimmed.end(), p) == trimmed.end()) trimmed.push_back(p);
        for (const auto& p : pool)
            if (static_cast<int>(trimmed.size()) < os.candidates &&
                std::find(trimmed.begin(), trimmed.end(), p) == trimmed.end())
                trimmed.push_back(p);
        pool = trimmed;
    }

    return {bestBoots, boots, pool, greedy};
}

}  // namespace

namespace {

// One build in the smart search, with its running total over fights [0, n).
struct Arm {
    Build build;
    Tally tally;
    int n = 0;
    double mean() const { return n ? tally.value() : -1; }
};

// Plays each arm's fights up to `trials` (only the ones it hasn't played yet), then sorts best first.
void race(const Library& lib, const ChampionKit& c, const Scenario& sc, std::vector<Arm>& arms, int trials,
          int threads, Metric metric) {
    parallelFor(static_cast<int>(arms.size()), threads, [&](int i) {
        Arm& a = arms[i];
        if (a.n >= trials) return;
        for (const auto& r : runTrials(lib, c, a.build, sc, static_cast<uint64_t>(a.n), trials - a.n)) a.tally.add(r, metric);
        a.n = trials;
    });
    std::stable_sort(arms.begin(), arms.end(), [](const Arm& a, const Arm& b) { return a.mean() > b.mean(); });
}

std::vector<Ranked> smartOptimize(const Library& lib, const ChampionKit& c, const Scenario& sc, int threads, int top,
                                  Metric metric) {
    const OptimizerSettings& os = lib.optimizer;
    // The quick search's greedy pass gives the boots, the item shortlist and a starting build.
    Library wide = lib;
    wide.optimizer.smart = false;
    wide.optimizer.candidates = os.smartItems;
    const ItemShortlist sl = shortlistItems(wide, c, sc, threads, metric);
    const int screen = os.screenTrials * 3;

    // Augment shortlist: augments added greedily to the greedy build, one slot at a time (so
    // augments that only pay off together are found), keeping the runners-up at every step.
    const std::vector<std::string> augs = lib.augmentsFor(c);
    std::vector<std::string> augPool, topAugs;
    const int keepAugs = std::max(2, os.smartAugs / std::max(1, os.augmentSlots) + 1);
    for (int slot = 0; slot < os.augmentSlots && slot < static_cast<int>(augs.size()); ++slot) {
        std::vector<std::pair<double, std::string>> scored(augs.size());
        parallelFor(static_cast<int>(augs.size()), threads, [&](int i) {
            if (std::find(topAugs.begin(), topAugs.end(), augs[i]) != topAugs.end()) { scored[i] = {-1, augs[i]}; return; }
            Build b = sl.greedy;
            b.augments = topAugs;
            b.augments.push_back(augs[i]);
            scored[i] = {score(lib, c, b, sc, screen, metric), augs[i]};
        });
        std::sort(scored.rbegin(), scored.rend());
        topAugs.push_back(scored[0].second);
        for (int i = 0; i < keepAugs && i < static_cast<int>(scored.size()); ++i)
            if (scored[i].first >= 0 && std::find(augPool.begin(), augPool.end(), scored[i].second) == augPool.end())
                augPool.push_back(scored[i].second);
    }
    const int augK = static_cast<int>(topAugs.size());

    // Item sets: every combination of the shortlist, with the boots and the best single augments.
    std::vector<std::vector<int>> combos;
    std::vector<int> cur;
    combinations(static_cast<int>(sl.pool.size()), std::min(os.legendarySlots, static_cast<int>(sl.pool.size())), 0, cur, combos);
    std::vector<Arm> itemSets;
    for (const auto& combo : combos) {
        Build b{{sl.boots}, topAugs};
        bool ok = true;
        for (int j : combo) {
            if (clashes(lib, b.items, sl.pool[j])) { ok = false; break; }
            b.items.push_back(sl.pool[j]);
        }
        if (ok) itemSets.push_back(Arm{b, {}, 0});
    }
    race(lib, c, sc, itemSets, os.screenTrials, threads, metric);
    if (static_cast<int>(itemSets.size()) > os.smartItemSets) itemSets.resize(static_cast<size_t>(os.smartItemSets));

    // Augment sets: every combination of the augment shortlist, on the best item set.
    std::vector<std::vector<int>> augCombos;
    cur.clear();
    combinations(static_cast<int>(augPool.size()), augK, 0, cur, augCombos);
    std::vector<Arm> augSets;
    for (const auto& combo : augCombos) {
        Build b = itemSets.front().build;
        b.augments.clear();
        for (int j : combo) b.augments.push_back(augPool[j]);
        augSets.push_back(Arm{b, {}, 0});
    }
    race(lib, c, sc, augSets, os.screenTrials, threads, metric);
    if (static_cast<int>(augSets.size()) > os.smartAugSets) augSets.resize(static_cast<size_t>(os.smartAugSets));

    // Every shortlisted item set with every shortlisted augment set, plus every boots option on the
    // leading items, raced with successive halving. Fights 0..n are shared, so each round only adds new ones.
    std::vector<Arm> arms;
    std::set<std::pair<std::vector<std::string>, std::vector<std::string>>> seen;
    auto add = [&](const Build& b) { if (seen.insert({b.items, b.augments}).second) arms.push_back(Arm{b, {}, 0}); };
    for (const auto& is : itemSets)
        for (const auto& as : augSets) add(Build{is.build.items, as.build.augments});
    for (const auto& bt : sl.allBoots)
        for (const auto& as : augSets) {
            Build b{itemSets.front().build.items, as.build.augments};
            b.items[0] = bt;
            add(b);
        }
    // The quick search's best builds race too, so the smart search never does worse than it.
    Library quick = lib;
    quick.optimizer.smart = false;
    for (const auto& r : optimize(quick, c, sc, threads, os.smartFinalists, metric)) add(r.build);
    const int finalists = std::max(os.smartFinalists, top);
    for (int trials = os.smartStartTrials; static_cast<int>(arms.size()) > finalists && trials < os.smartFinalTrials;
         trials *= os.smartKeep) {
        race(lib, c, sc, arms, trials, threads, metric);
        arms.resize(static_cast<size_t>(std::max(finalists, static_cast<int>(arms.size()) / os.smartKeep)));
    }
    if (static_cast<int>(arms.size()) > finalists) arms.resize(static_cast<size_t>(finalists));
    std::vector<Ranked> ranked(arms.size());
    parallelFor(static_cast<int>(arms.size()), threads, [&](int i) {
        ranked[i] = {arms[i].build, summarize(runTrials(lib, c, arms[i].build, sc, 0, os.smartFinalTrials))};
    });
    std::stable_sort(ranked.begin(), ranked.end(),
                     [&](const Ranked& a, const Ranked& b) { return metricOf(a.summary, metric) > metricOf(b.summary, metric); });
    if (static_cast<int>(ranked.size()) > top) ranked.resize(static_cast<size_t>(top));
    return ranked;
}

}  // namespace

std::vector<Ranked> optimize(const Library& lib, const ChampionKit& c, const Scenario& sc, int threads, int top, Metric metric) {
    const OptimizerSettings& os = lib.optimizer;
    if (os.smart) return smartOptimize(lib, c, sc, threads, top, metric);
    const ItemShortlist sl = shortlistItems(lib, c, sc, threads, metric);
    const std::string& bestBoots = sl.boots;
    const std::vector<std::string>& boots = sl.allBoots;
    const std::vector<std::string>& pool = sl.pool;
    const int screen = os.screenTrials * 3;
    const double kClash = -std::numeric_limits<double>::infinity();
    // 2. Every combination of the candidates, with the greedy boots.
    std::vector<std::vector<int>> combos;
    std::vector<int> cur;
    const int k = std::min(os.legendarySlots, static_cast<int>(pool.size()));
    combinations(static_cast<int>(pool.size()), k, 0, cur, combos);
    std::vector<std::pair<double, int>> results(combos.size());
    parallelFor(static_cast<int>(combos.size()), threads, [&](int i) {
        Build b{{bestBoots}, {}};
        for (int j : combos[i]) {
            if (clashes(lib, b.items, pool[j])) { results[i] = {kClash, i}; return; }
            b.items.push_back(pool[j]);
        }
        results[i] = {score(lib, c, b, sc, os.screenTrials, metric), i};
    });
    std::sort(results.rbegin(), results.rend());
    // Item sets that break a unique group (two Hydras) never make the final cut.
    while (results.size() > 1 && results.back().first == kClash) results.pop_back();

    // 3. Augments, greedily, on the best item build.
    Build best{{bestBoots}, {}};
    for (int j : combos[results[0].second]) best.items.push_back(pool[j]);
    std::vector<std::string> augs = lib.augmentsFor(c);
    std::vector<std::string> chosenAugs;
    for (int slot = 0; slot < os.augmentSlots && slot < static_cast<int>(augs.size()); ++slot) {
        std::vector<std::pair<double, std::string>> scored(augs.size());
        parallelFor(static_cast<int>(augs.size()), threads, [&](int i) {
            if (std::find(chosenAugs.begin(), chosenAugs.end(), augs[i]) != chosenAugs.end()) {
                scored[i] = {-1, augs[i]};
                return;
            }
            Build b = best;
            b.augments = chosenAugs;
            b.augments.push_back(augs[i]);
            scored[i] = {score(lib, c, b, sc, screen, metric), augs[i]};
        });
        std::sort(scored.rbegin(), scored.rend());
        chosenAugs.push_back(scored[0].second);
    }

    // 4. Finalists: the top item builds with those augments, every boots option on
    //    the leader, all re-run with many more fights.
    std::vector<Build> finalists;
    for (int i = 0; i < os.finalists && i < static_cast<int>(results.size()); ++i) {
        Build b{{bestBoots}, chosenAugs};
        for (int j : combos[results[i].second]) b.items.push_back(pool[j]);
        finalists.push_back(b);
    }
    for (const auto& bt : boots) {
        if (bt == bestBoots) continue;
        Build b = finalists.front();
        b.items[0] = bt;
        finalists.push_back(b);
    }
    std::vector<Ranked> ranked(finalists.size());
    parallelFor(static_cast<int>(finalists.size()), threads, [&](int i) {
        ranked[i] = {finalists[i], summarize(runTrials(lib, c, finalists[i], sc, 0, os.finalTrials))};
    });
    std::stable_sort(ranked.begin(), ranked.end(),
                     [&](const Ranked& a, const Ranked& b) { return metricOf(a.summary, metric) > metricOf(b.summary, metric); });
    if (static_cast<int>(ranked.size()) > top) ranked.resize(static_cast<size_t>(top));
    return ranked;
}

Build popularBuild(const Library& lib, const ChampionKit& champ) {
    Build b;
    if (!lib.enemyPool.isObject()) return b;
    for (const auto& e : lib.enemyPool["enemies"].arr) {
        if (static_cast<int>(e["champion_id"].asNumber(0)) != champ.championId) continue;
        for (const auto& x : e["build"]["items"].arr) b.items.push_back(x.asString());
        for (const auto& x : e["build"]["augments"].arr) b.augments.push_back(x.asString());
        break;
    }
    return b;
}

namespace {
// "Lulu:items=a+b:augs=c+d": how a champion is named in Library::enemyTeam.
std::string teamEntry(const TeamPick& m) {
    std::string s = m.first->id;
    auto add = [&](const char* key, const std::vector<std::string>& list) {
        if (list.empty()) return;
        s += std::string(":") + key + "=";
        for (size_t i = 0; i < list.size(); ++i) s += (i ? "+" : "") + list[i];
    };
    add("items", m.second.items);
    add("augs", m.second.augments);
    return s;
}
}  // namespace

std::vector<TeamPick> defaultEnemyTeam(const Library& lib, const std::vector<TeamPick>& allies) {
    std::vector<TeamPick> out;
    if (allies.empty()) return out;
    Library open = lib;
    open.enemyTeam.clear();
    std::vector<EnemyProfile> pool = open.scenarioFor(*allies.front().first).enemies;
    std::stable_sort(pool.begin(), pool.end(), [](const EnemyProfile& a, const EnemyProfile& b) { return a.weight > b.weight; });
    for (const auto& e : pool) {
        if (out.size() >= 5) break;
        bool mine = false;
        for (const auto& [k, b] : allies) mine = mine || k->championId == e.championId;
        const ChampionKit* k = lib.find(std::to_string(e.championId));
        if (mine || !k) continue;
        out.push_back({k, popularBuild(lib, *k)});
    }
    return out;
}

TeamResult runTeam(const Library& lib, const std::vector<TeamPick>& allies, const std::vector<TeamPick>& enemies, int trials,
                   int threads) {
    TeamResult out;
    if (allies.empty() || enemies.empty() || trials <= 0) return out;
    for (const auto& [a, ab] : allies)
        for (const auto& [e, eb] : enemies)
            if (a->championId == e->championId) throw std::runtime_error(a->name + " can't be on both teams");
    // Every champion plays its own fight against the other team (the same model as a single
    // champion's fight, with those five as the enemies). That gives, fight by fight, how much
    // damage per second it deals to them and how much damage it takes before it goes down.
    struct Side {
        const std::vector<TeamPick>* picks;
        std::vector<TeamMember>* members;
        std::vector<std::vector<Result>> res;
    };
    Side sides[2] = {{&allies, &out.members, {}}, {&enemies, &out.foes, {}}};
    for (int s = 0; s < 2; ++s) {
        Library vs = lib;
        vs.enemyTeam.clear();
        vs.extraAugments.clear();  // headliner pieces are the 1v1 panel's
        for (const auto& m : *sides[1 - s].picks) vs.enemyTeam.push_back(teamEntry(m));
        for (const auto& [k, b] : *sides[s].picks) {
            TeamMember m;
            m.kit = k;
            m.build = b;
            m.scenario = vs.scenarioFor(*k);
            sides[s].res.push_back(runTrialsOn(vs, *k, b, m.scenario, trials, threads));
            m.summary = summarize(sides[s].res.back());
            sides[s].members->push_back(std::move(m));
        }
        double sum = 0;
        for (const auto& m : *sides[s].members) sum += m.summary.meanDps;
        for (auto& m : *sides[s].members) m.share = sum > 0 ? m.summary.meanDps / sum : 0.0;
        (s ? out.enemyDps : out.teamDps) = sum;
    }
    // Then the teams trade that damage at once; a champion who's down deals no more, and a
    // side wins when the other has nobody left standing.
    // The champions' own fights count every hit on every enemy, so raw damage per second runs
    // far above what a teamfight's front line actually soaks. Both teams' damage is scaled by
    // the same factor, so the damage everyone takes per second is what it takes in its own
    // (real-game calibrated) fight: that sets how long fights last, not who wins them.
    double taken = 0, dealt = out.teamDps + out.enemyDps;
    for (const auto* list : {&out.members, &out.foes})
        for (const auto& m : *list) taken += m.summary.damageTakenPerSec;
    out.damageScale = (dealt > 0 ? std::min(1.0, taken / dealt) : 1.0) * lib.rules.teamFightScale;
    // Each side's damage spreads over the other side's champions who are still up, in the
    // shares each takes of its team's damage in real games (front-liners soak the most).
    std::vector<double> soak[2];
    for (int s = 0; s < 2; ++s)
        for (const auto& m : *sides[s].members) soak[s].push_back(m.kit->hasCn ? std::max(0.02, m.kit->cnTakenShare) : 0.2);
    std::vector<bool> peelOf[2], carryOf[2];
    for (int s = 0; s < 2; ++s)
        for (const auto& m : *sides[s].members) {
            const auto& ids = lib.rules.teamPeelIds;
            peelOf[s].push_back(std::find(ids.begin(), ids.end(), m.kit->id) != ids.end());
            carryOf[s].push_back(m.kit->role == "marksman" || m.kit->role == "mage");
        }
    const double cap = 120;
    std::vector<double> lengths;
    std::vector<std::vector<TeamEvent>> timelines;
    std::vector<double> alive[2] = {std::vector<double>(out.members.size(), 0), std::vector<double>(out.foes.size(), 0)};
    std::vector<int> survived[2] = {std::vector<int>(out.members.size(), 0), std::vector<int>(out.foes.size(), 0)};
    double wins = 0;
    const double care = lib.rules.teamCare;
    for (int t = 0; t < trials; ++t) {
        std::vector<double> hp[2], hp0[2], dps[2], mend[2];
        std::vector<bool> up[2];
        double ccRate[2] = {0, 0};
        for (int s = 0; s < 2; ++s)
            for (const auto& r : sides[s].res) {
                const Result& x = r[static_cast<size_t>(t)];
                dps[s].push_back(x.timeAlive > 0 ? out.damageScale * x.totalDamage / x.timeAlive : 0.0);
                hp[s].push_back(std::max(1.0, x.damageTaken + x.shielded));
                hp0[s].push_back(hp[s].back());
                // Heals and shields it puts on others per second (what it produces beyond its own).
                mend[s].push_back(x.timeAlive > 0 ? care * std::max(0.0, x.healShieldOut - x.healed - x.shielded) / x.timeAlive : 0.0);
                ccRate[s] += x.timeAlive > 0 ? x.ccHard / x.timeAlive : 0.0;
                up[s].push_back(true);
            }
        // Each champion's own fight already has enemies that crowd-control it as often as average enemies do,
        // so a team's crowd control counts against the two teams' average: enemy-seconds disabled per second over
        // five enemies, the share of the other team's damage it stops.
        const double ccAvg = (ccRate[0] + ccRate[1]) / 2;
        double ccKeep[2] = {1, 1};
        const double careCc = lib.rules.teamCareCc;
        if (careCc > 0)
            for (int s = 0; s < 2; ++s)
                ccKeep[1 - s] = (1 - std::min(0.8, careCc * ccRate[s] / 5)) / (1 - std::min(0.8, careCc * ccAvg / 5));
        std::vector<TeamEvent> events;
        double now = 0;
        // When each champion joins the fight (all at 0 unless team_stagger is set).
        std::vector<double> enter[2];
        mcrng::Rng er(7919u * static_cast<uint64_t>(t) + 17u, 11);
        for (int s = 0; s < 2; ++s)
            for (size_t i = 0; i < up[s].size(); ++i) enter[s].push_back(lib.rules.teamStagger > 0 ? er.uniform(0, lib.rules.teamStagger) : 0.0);
        auto in_ = [&](int s, size_t i) { return up[s][i] && now >= enter[s][i]; };
        auto standing = [&](int s) { return std::count(up[s].begin(), up[s].end(), true) > 0; };
        while (standing(0) && standing(1) && now < cap) {
            // Damage each champion still up takes per second right now.
            std::vector<double> in[2];
            double dt = cap - now;
            for (int s = 0; s < 2; ++s) {
                double rate = 0, w = 0;
                for (size_t i = 0; i < up[1 - s].size(); ++i) if (in_(1 - s, i)) rate += dps[1 - s][i];
                rate *= ccKeep[1 - s];
                const double fo = lib.rules.teamFocus;
                std::vector<double> pull(up[s].size(), 0.0);
                for (size_t i = 0; i < up[s].size(); ++i)
                    if (in_(s, i))
                        pull[i] = fo > 0 ? std::pow(soak[s][i], 1 - fo) * std::pow(std::max(1e-9, dps[s][i] / std::max(1.0, hp[s][i])), fo) : soak[s][i];
                if (lib.rules.teamPeel > 0) {
                    // Peel: hits aimed at the carries land on a peel champion still up instead (split evenly).
                    std::vector<size_t> peelers;
                    for (size_t i = 0; i < up[s].size(); ++i)
                        if (in_(s, i) && peelOf[s][i]) peelers.push_back(i);
                    if (!peelers.empty())
                        for (size_t i = 0; i < up[s].size(); ++i)
                            if (in_(s, i) && carryOf[s][i] && !peelOf[s][i]) {
                                const double moved = lib.rules.teamPeel * pull[i];
                                pull[i] -= moved;
                                for (size_t j : peelers) pull[j] += moved / static_cast<double>(peelers.size());
                            }
                }
                for (size_t i = 0; i < up[s].size(); ++i) w += pull[i];
                in[s].assign(up[s].size(), 0.0);
                for (size_t i = 0; i < up[s].size(); ++i) {
                    if (up[s][i] && now < enter[s][i]) dt = std::min(dt, enter[s][i] - now);  // stop at the next arrival
                }
                for (size_t i = 0; i < up[s].size(); ++i)
                    if (in_(s, i) && w > 0) {
                        in[s][i] = rate * pull[i] / w;
                        if (in[s][i] > 0) dt = std::min(dt, hp[s][i] / in[s][i]);
                    }
            }
            if (care > 0) dt = std::min(dt, 0.25);  // heals move Health between deaths
            now += dt;
            for (int s = 0; s < 2; ++s)
                for (size_t i = 0; i < up[s].size(); ++i) {
                    if (!up[s][i]) continue;
                    hp[s][i] -= in[s][i] * dt;
                    if (hp[s][i] <= 1e-6 * std::max(1.0, in[s][i])) {
                        up[s][i] = false;
                        alive[s][i] += now;
                        events.push_back({now, s, i});
                    }
                }
            // Each support's heals and shields land on its lowest-Health teammate still up (as a share of its
            // Health), up to what it is missing.
            if (care > 0)
                for (int s = 0; s < 2; ++s)
                    for (size_t i = 0; i < up[s].size(); ++i) {
                        if (!up[s][i] || mend[s][i] <= 0) continue;
                        size_t low = up[s].size();
                        for (size_t j = 0; j < up[s].size(); ++j)
                            if (j != i && up[s][j] && (low == up[s].size() || hp[s][j] / hp0[s][j] < hp[s][low] / hp0[s][low])) low = j;
                        if (low < up[s].size()) hp[s][low] = std::min(hp0[s][low], hp[s][low] + mend[s][i] * dt);
                    }
        }
        for (int s = 0; s < 2; ++s)
            for (size_t i = 0; i < up[s].size(); ++i)
                if (up[s][i]) {
                    alive[s][i] += now;
                    survived[s][i] += 1;
                }
        const bool won = standing(0) && !standing(1), lost = !standing(0) && standing(1);
        wins += won ? 1.0 : lost ? 0.0 : 0.5;
        lengths.push_back(now);
        timelines.push_back(std::move(events));
    }
    out.winRate = wins / trials;
    std::vector<double> sorted = lengths;
    std::nth_element(sorted.begin(), sorted.begin() + static_cast<long>(sorted.size() / 2), sorted.end());
    out.fightLength = sorted[sorted.size() / 2];
    // A typical fight to show: the median-length one.
    size_t pick = 0;
    for (size_t t = 0; t < lengths.size(); ++t)
        if (std::abs(lengths[t] - out.fightLength) < std::abs(lengths[pick] - out.fightLength)) pick = t;
    out.timeline = timelines[pick];
    for (int s = 0; s < 2; ++s) {
        auto& m = s ? out.foes : out.members;
        for (size_t i = 0; i < m.size(); ++i) {
            m[i].teamTimeAlive = alive[s][i] / trials;
            m[i].teamSurvival = static_cast<double>(survived[s][i]) / trials;
        }
    }
    return out;
}

TeamResult runTeam5(const Library& lib, const std::vector<TeamPick>& allies, const std::vector<TeamPick>& enemies, int trials,
                    std::array<std::vector<FightTrace>, 2>* trace, uint64_t traceTrial, int threads) {
    TeamResult out;
    if (allies.empty() || enemies.empty() || trials <= 0) return out;
    for (const auto& [a, ab] : allies)
        for (const auto& [e, eb] : enemies)
            if (a->championId == e->championId) throw std::runtime_error(a->name + " can't be on both teams");
    // Each side sees the other as its enemy team (that names each enemy's build, for its profile); every champion gets
    // its own scenario, as in its own fight. These stay put while the fights hold references to them.
    const std::vector<TeamPick>* picks[2] = {&allies, &enemies};
    std::array<Library, 2> libs{lib, lib};
    std::array<std::vector<TeamMember>*, 2> lists{&out.members, &out.foes};
    for (int s = 0; s < 2; ++s) {
        libs[s].enemyTeam.clear();
        libs[s].extraAugments.clear();
        for (const auto& m : *picks[1 - s]) libs[s].enemyTeam.push_back(teamEntry(m));
        for (const auto& [k, b] : *picks[s]) {
            TeamMember m;
            m.kit = k;
            m.build = b;
            m.scenario = libs[s].scenarioFor(*k);
            lists[s]->push_back(std::move(m));
        }
    }
    std::array<std::vector<TeamFight::Pick>, 2> tp;
    for (int s = 0; s < 2; ++s)
        for (const auto& m : *lists[s]) tp[s].push_back({&libs[s], m.kit, &m.build, &m.scenario});
    std::array<std::vector<std::vector<Result>>, 2> res{std::vector<std::vector<Result>>(allies.size()),
                                                        std::vector<std::vector<Result>>(enemies.size())};
    std::vector<double> lengths;
    std::vector<std::vector<TeamEvent>> timelines;
    double wins = 0;
    // Each fight depends only on its trial number, so the fights are played on all cores and then added up in trial
    // order, exactly as one after another: the result is the same for any number of threads.
    struct Played {
        std::array<std::vector<Result>, 2> results;
        int winner = -1;
        double end = 0;
        std::vector<TeamEvent> deaths;
    };
    std::vector<Played> played(static_cast<size_t>(trials));
    parallelFor(trials, threads, [&](int t) {
        TeamFight f(tp, static_cast<uint64_t>(t), lib.rules.team5Cap);
        f.run();
        Played& p = played[static_cast<size_t>(t)];
        p.results = std::move(f.results_);
        p.winner = f.winner_;
        p.end = f.end_;
        p.deaths = std::move(f.deaths_);
    });
    for (auto& p : played) {
        for (int s = 0; s < 2; ++s)
            for (size_t i = 0; i < p.results[s].size(); ++i) res[s][i].push_back(std::move(p.results[s][i]));
        wins += p.winner == 0 ? 1.0 : p.winner == 1 ? 0.0 : 0.5;
        lengths.push_back(p.end);
        timelines.push_back(std::move(p.deaths));
    }
    played.clear();
    out.winRate = wins / trials;
    std::vector<double> sorted = lengths;
    std::nth_element(sorted.begin(), sorted.begin() + static_cast<long>(sorted.size() / 2), sorted.end());
    out.fightLength = sorted[sorted.size() / 2];
    size_t pick = 0;
    for (size_t t = 0; t < lengths.size(); ++t)
        if (std::abs(lengths[t] - out.fightLength) < std::abs(lengths[pick] - out.fightLength)) pick = t;
    out.timeline = timelines[pick];
    for (int s = 0; s < 2; ++s) {
        double team = 0, dps = 0;
        for (const auto& r : res[s])
            for (const auto& x : r) team += x.totalDamage;
        for (size_t i = 0; i < lists[s]->size(); ++i) {
            TeamMember& m = (*lists[s])[i];
            m.summary = summarize(res[s][i]);
            double mine = 0, alive = 0;
            int up = 0;
            for (const auto& x : res[s][i]) {
                mine += x.totalDamage;
                alive += x.died ? x.timeAlive : x.duration;
                up += x.died ? 0 : 1;
            }
            m.share = team > 0 ? mine / team : 0.0;
            m.teamTimeAlive = alive / trials;
            m.teamSurvival = static_cast<double>(up) / trials;
            dps += m.summary.meanDps;
        }
        (s ? out.enemyDps : out.teamDps) = dps;
    }
    // The fight to show (trace): played again with recording on (recording never draws random numbers).
    if (trace) {
        for (int s = 0; s < 2; ++s) (*trace)[s].assign(tp[s].size(), FightTrace{});
        TeamFight f(tp, traceTrial == static_cast<uint64_t>(-1) ? static_cast<uint64_t>(pick) : traceTrial, lib.rules.team5Cap, trace);
        f.run();
        out.traceWinner = f.winner_;
        out.traceLength = f.end_;
        out.traceTimeline = f.deaths_;
        for (int s = 0; s < 2; ++s) {
            double left = 0, most = 0;
            for (size_t i = 0; i < f.units_[s].size(); ++i) left += f.results_[s][i].hpLeft, most += f.maxHp(s, i);
            out.traceHpLeft[static_cast<size_t>(s)] = most > 0 ? left / most : 0.0;
        }
        for (int s = 0; s < 2; ++s)
            for (size_t i = 0; i < f.results_[s].size(); ++i) (*trace)[s][i].result = f.results_[s][i];
        out.traceTrial = traceTrial == static_cast<uint64_t>(-1) ? static_cast<uint64_t>(pick) : traceTrial;
    }
    return out;
}

}  // namespace mayhem
