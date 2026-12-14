// Sanity checks for the all-champion simulator. Exits non-zero on any failure.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>

#include "../src/champ.hpp"

using namespace mayhem;

static int failures = 0;
#define CHECK(cond, msg)                                              \
    do {                                                              \
        if (!(cond)) { std::printf("FAIL: %s\n", msg); ++failures; } \
        else std::printf("ok:   %s\n", msg);                          \
    } while (0)

static double meanDps(const Library& lib, const ChampionKit& c, const Build& b, const Scenario& sc, int n = 1500) {
    return summarize(runTrials(lib, c, b, sc, 0, n)).meanDps;
}

static bool has(const std::vector<std::string>& v, const char* x) { return std::find(v.begin(), v.end(), x) != v.end(); }

int main(int argc, char** argv) {
    const Library lib = Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json");

    CHECK(lib.champions.size() >= 170, "loads every champion (170+)");
    CHECK(lib.items.size() >= 80 && lib.augments.size() >= 10, "loads items and augments");
    size_t withAbilities = 0;
    for (const auto& c : lib.champions) withAbilities += c.abilities.empty() ? 0 : 1;
    CHECK(withAbilities >= 165, "almost every champion has damaging abilities");

    const ChampionKit* ahri = lib.find("Ahri");
    const ChampionKit* jinx = lib.find("jinx");
    const ChampionKit* lux = lib.find("99");
    CHECK(ahri && jinx && lux, "finds champions by id, name or number");
    if (!ahri || !jinx || !lux) return 1;

    const Scenario sc = lib.scenarioFor(*ahri);
    bool selfFree = true;
    for (const auto& e : sc.enemies) selfFree &= e.championId != ahri->championId;
    CHECK(selfFree && sc.enemies.size() > 100, "enemy pool has 100+ champions and never the champion itself");

    const Build naked{{}, {}};
    const Build cap{{"rabadons"}, {}};
    auto a = runTrials(lib, *ahri, cap, sc, 0, 400);
    auto b1 = runTrials(lib, *ahri, cap, sc, 0, 200);
    auto b2 = runTrials(lib, *ahri, cap, sc, 200, 200);
    bool same = true;
    for (size_t i = 0; i < 200; ++i) {
        same &= a[i].totalDamage == b1[i].totalDamage;
        same &= a[i + 200].totalDamage == b2[i].totalDamage;
    }
    CHECK(same, "results do not depend on how trials are split across workers");

    bool sane = true;
    for (const auto& r : a) sane &= r.totalDamage >= r.primaryDamage && r.primaryDamage >= 0 && r.duration > 0;
    CHECK(sane, "total damage >= single-target damage >= 0");

    CHECK(meanDps(lib, *ahri, cap, sc) > meanDps(lib, *ahri, naked, sc), "an AP item adds damage to an AP champion");
    const Scenario jsc = lib.scenarioFor(*jinx);
    CHECK(meanDps(lib, *jinx, Build{{"infinity_edge"}, {}}, jsc) > meanDps(lib, *jinx, Build{{"rabadons"}, {}}, jsc),
          "a marksman gets more from Infinity Edge than from Rabadon's");

    Scenario dummies = sc;
    dummies.fixedTarget = true;
    Scenario tanky = dummies;
    tanky.targetArmor = tanky.targetMr = 300;
    CHECK(meanDps(lib, *ahri, cap, tanky) < meanDps(lib, *ahri, cap, dummies), "more resists means less damage");

    Scenario peaceful = sc;
    peaceful.enemyDpsMean = peaceful.enemyDpsSd = 0;
    CHECK(summarize(runTrials(lib, *ahri, naked, peaceful, 0, 500)).survivalRate == 1.0,
          "nobody dies without enemy damage");

    ChampionKit nerfed = *ahri;
    nerfed.damageDealt = 0.8;
    CHECK(meanDps(lib, nerfed, cap, sc) < meanDps(lib, *ahri, cap, sc), "Mayhem damage-dealt nerfs lower damage");

    const auto luxRoles = fittingRoles(*lux), jinxRoles = fittingRoles(*jinx);
    CHECK(has(luxRoles, "ap") && !has(luxRoles, "crit"), "Lux searches AP items, not crit");
    CHECK(has(jinxRoles, "crit") && has(jinxRoles, "onhit"), "Jinx searches crit and on-hit items");

    Library quick = lib;
    quick.optimizer.screenTrials = 24;
    quick.optimizer.finalTrials = 400;
    quick.optimizer.candidates = 8;
    quick.optimizer.finalists = 4;
    const auto ranked = optimize(quick, *ahri, sc, 2, 3);
    const Build manual{{"sorcerers", "rabadons", "void_staff", "shadowflame", "stormsurge", "horizon_focus"}, {}};
    const double manualDps = meanDps(quick, *ahri, manual, sc, 400);
    CHECK(!ranked.empty() && ranked.front().build.items.size() == 6 && ranked.front().build.augments.size() == 4,
          "optimizer returns boots, five legendaries and four augments");
    CHECK(!ranked.empty() && ranked.front().summary.meanDps >= manualDps,
          "optimized build beats a hand-picked AP build without augments");

    const FightTrace tr = traceFight(lib, *ahri, cap, sc, 7);
    const Result plain = runTrials(lib, *ahri, cap, sc, 7, 1).front();
    double traced = 0;
    bool ordered = true, cast = false;
    for (size_t i = 0; i < tr.events.size(); ++i) {
        const auto& e = tr.events[i];
        if (e.kind == "damage") traced += e.amount;
        cast |= e.kind == "cast";
        if (i) ordered &= e.t >= tr.events[i - 1].t;
    }
    CHECK(tr.result.totalDamage == plain.totalDamage && std::abs(traced - plain.totalDamage) < 1e-6 * plain.totalDamage,
          "a recorded fight matches the same fight unrecorded, and its damage events add up");
    CHECK(ordered && cast && !tr.events.empty() && tr.events.back().kind == "end", "fight recordings are in time order");

    {
        Library harsh = Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json", {{"enemy_damage_scale", 3.0}});
        CHECK(summarize(runTrials(harsh, *harsh.find("Ahri"), cap, harsh.scenarioFor(*harsh.find("Ahri")), 0, 800)).meanTimeAlive <
                  summarize(runTrials(lib, *ahri, cap, sc, 0, 800)).meanTimeAlive,
              "tripling enemy damage shortens how long you live");
        // Stacking buffs pass through converters and amplifiers like every other AD and AP (convert_stacks):
        // Master of Duality's AD stacks turn into AP with ADAPt; without a converter or amplifier nothing changes.
        Library raw = lib;
        raw.rules.convertStacks = 0;
        auto stackDps = [&](const Library& l, const Build& b) {
            Scenario d = l.scenarioFor(*l.find("Kayle"));
            d.fixedTarget = true;
            return meanDps(l, *l.find("Kayle"), b, d, 600);
        };
        const Build modAdapt{{"nashors", "riftmaker"}, {"adapt", "master_of_duality"}};
        const Build modOnly{{"nashors", "riftmaker"}, {"master_of_duality"}};
        CHECK(stackDps(lib, modAdapt) > stackDps(raw, modAdapt) * 1.005,
              "ADAPt converts Master of Duality's AD stacks to AP (convert_stacks)");
        CHECK(std::abs(stackDps(lib, modOnly) - stackDps(raw, modOnly)) < 1e-9 * stackDps(raw, modOnly),
              "with no converter or amplifier, stacks are unchanged");
        // An ability that applies on-hit charges Energized items (energize_ability_onhit): Ezreal's Q fills Statikk Shiv sooner.
        Library noCharge = lib;
        noCharge.rules.energizeAbilityOnhit = 0;
        auto shivDps = [&](const Library& l) {
            Scenario d = l.scenarioFor(*l.find("Ezreal"));
            d.fixedTarget = true;
            return meanDps(l, *l.find("Ezreal"), Build{{"statikk", "trinity"}, {}}, d, 600);
        };
        CHECK(shivDps(lib) > shivDps(noCharge), "an ability that applies on-hit charges Statikk Shiv (energize_ability_onhit)");
        Library picked = lib;
        picked.enemyTeam = {"Malphite:hp=6000:armor=300", "Brand"};
        const Scenario psc = picked.scenarioFor(*ahri);
        bool ok = psc.enemies.size() == 2 && psc.teamSize == 2;
        for (const auto& e : psc.enemies) if (e.id == "Malphite") ok &= e.hp == 6000 && e.armor == 300;
        CHECK(ok, "a picked enemy team uses exactly those champions with their changed stats");
        bool rejected = false;
        try { Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json", {{"not_a_setting", 1}}); } catch (...) { rejected = true; }
        CHECK(rejected, "unknown settings are rejected");
    }

    {
        // Fights last until the champion dies; Karthus keeps fighting after his death.
        const Result r = runTrials(lib, *ahri, cap, sc, 3, 1).front();
        CHECK(r.died && std::abs(r.duration - r.timeAlive) < 1e-9, "a fight ends when the champion dies");
        const ChampionKit* karthus = lib.find("Karthus");
        const Scenario ksc = lib.scenarioFor(*karthus);
        ChampionKit mortal = *karthus;
        mortal.deathAct = 0;
        CHECK(summarize(runTrials(lib, *karthus, cap, ksc, 0, 300)).meanTimeAlive >
                  summarize(runTrials(lib, mortal, cap, ksc, 0, 300)).meanTimeAlive + 5,
              "Karthus fights on after dying");
        CHECK(sc.teamSize == 3, "three enemies by default");
        // Enemies come with their most popular build; a listed build replaces it, and listed
        // stats replace what the build gives.
        bool built = true;
        for (const auto& e : sc.enemies) built &= e.items.size() == 6 && e.augments.size() == 4;
        CHECK(built, "every enemy has six items and four augments by default");
        Library geared = lib;
        geared.enemyTeam = {"Malphite:items=warmogs:augs="};
        const ChampionKit& malph = *lib.find("Malphite");
        const Effect& wm = lib.items.at("warmogs");
        const double g = 17 * (0.7025 + 0.0175 * 17);
        const double hpPct = wm.effects.count("hp_pct") ? wm.effects.at("hp_pct") : 0.0;
        const Scenario gsc = geared.scenarioFor(*ahri);
        CHECK(gsc.enemies.size() == 1 &&
                  std::abs(gsc.enemies[0].hp - (malph.hp + malph.hpG * g + lib.rules.mayhemHp(18, malph.ranged) + wm.stats.at("hp")) * (1 + hpPct)) < 1e-6,
              "an enemy's listed items replace its build");
        geared.enemyTeam = {"Malphite:hp=4000:items=warmogs"};
        CHECK(geared.scenarioFor(*ahri).enemies[0].hp == 4000, "a listed Health replaces what the build gives");
        Library young = Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json", {{"enemy_level", 1}});
        young.enemyTeam = {"Malphite"};
        geared.enemyTeam = {"Malphite"};
        CHECK(young.scenarioFor(*ahri).enemies[0].hp < geared.scenarioFor(*ahri).enemies[0].hp,
              "lower-level enemies have less Health");
    }

    {
        std::string first;
        for (const auto& e : tr.events)
            if (e.kind == "cast" && first.size() < 2) first += e.slot;
        CHECK(ahri->combo == "EQRW" && first == "EQ", "Ahri opens with her recommended combo (E, then Q)");
        bool badCombo = false;
        ChampionKit k = *ahri;
        try { Library::setCombo(k, "QQW"); } catch (...) { badCombo = true; }
        CHECK(badCombo, "a combo repeating an ability is rejected");
    }

    {
        // Positions: skillshots that enemies dodge more often land less, everyone stays
        // on the lane, and a melee champion only attacks from melee range.
        const char* rules = argc > 1 ? argv[1] : "data/mayhem_rules.json";
        const Library sharp = Library::load(rules, {{"dodge_chance", 0.0}});
        const Library slippery = Library::load(rules, {{"dodge_chance", 1.0}});
        const ChampionKit& sl = *sharp.find("Lux");
        CHECK(meanDps(sharp, sl, cap, sharp.scenarioFor(sl), 600) >
                  meanDps(slippery, *slippery.find("Lux"), cap, slippery.scenarioFor(*slippery.find("Lux")), 600),
              "skillshots land less when enemies dodge more");

        const ChampionKit* garen = lib.find("Garen");
        bool onLane = true, melee = true;
        int attacks = 0;
        // Several fights: against three enemies a lone one-item Garen is often kited down before he reaches
        // anyone, and the enemy he swings at can die mid-swing (that attack is lost, never moved to the next
        // enemy he focuses, however far away).
        for (int seed = 1; seed <= 8; ++seed) {
            const FightTrace gt = traceFight(lib, *garen, Build{{"trinity"}, {}}, lib.scenarioFor(*garen), seed);
            std::vector<double> last;  // latest positions
            for (const auto& e : gt.events) {
                if (e.kind == "pos") {
                    last = e.pos;
                    for (size_t i = 0; i + 2 < e.pos.size(); i += 3) onLane &= std::fabs(e.pos[i + 2]) <= 551;
                }
                if (e.kind == "attack" && last.size() >= 3) {
                    ++attacks;
                    for (size_t i = 3; i + 2 < last.size(); i += 3)
                        if (static_cast<int>(last[i]) == e.target)
                            melee &= std::hypot(last[i + 1] - last[1], last[i + 2] - last[2]) <= garen->attackRange + 130 + 80;
                }
            }
        }
        CHECK(onLane, "everyone stays on the lane");
        CHECK(attacks > 0 && melee, "a melee champion attacks only from melee range");

        // Attacks and casts never overlap: an attack's wind-up ends where it lands, a cast holds
        // from its start through its cast time and any channel.
        bool apart = true, windups = true;
        for (const char* who : {"MissFortune", "Ezreal", "Garen", "Katarina"}) {
            const ChampionKit& k = *lib.find(who);
            const FightTrace ft = traceFight(lib, k, cap, lib.scenarioFor(k), 5);
            std::vector<std::pair<double, double>> busy;
            for (const auto& e : ft.events) {
                if (e.kind == "attack") {
                    busy.push_back({e.t - e.amount, e.t});
                    windups &= e.amount > 0.05 && e.amount < 1.0;
                }
                if (e.kind == "cast") busy.push_back({e.t, e.t + e.amount + e.lock});
            }
            std::sort(busy.begin(), busy.end());
            for (size_t i = 1; i < busy.size(); ++i) apart &= busy[i].first >= busy[i - 1].second - 1e-6;
        }
        CHECK(windups, "attacks wind up before they land");
        CHECK(apart, "a champion never attacks and casts at the same time");

        // Garen's Decisive Strike resets his attack timer: some attack starts sooner after the one
        // before than his attack speed allows on its own.
        // Enemies stand and fight here (flee_hp 0), so the gaps measure the reset, not a chase.
        Library calm = Library::load(rules, {{"enemy_damage_scale", 0.05}});
        calm.rules.fleeHp = 0;
        const ChampionKit& gk = *calm.find("Garen");
        const FightTrace rt = traceFight(calm, gk, Build{{"trinity"}, {}}, calm.scenarioFor(gk), 2);
        std::vector<double> starts;
        for (const auto& e : rt.events)
            if (e.kind == "attack") starts.push_back(e.t - e.amount);
        std::vector<double> gaps;
        for (size_t i = 1; i < starts.size(); ++i) gaps.push_back(starts[i] - starts[i - 1]);
        std::sort(gaps.begin(), gaps.end());
        const bool reset = gaps.size() > 4 && gaps.front() < 0.95 * gaps[gaps.size() / 2];
        CHECK(reset, "an attack-reset ability lets the next attack start right away");

        // Your crowd control lands on enemies, and enemies' crowd control on you says what it is.
        const ChampionKit& leona = *calm.find("Leona");
        const FightTrace lt = traceFight(calm, leona, cap, calm.scenarioFor(leona), 4);
        bool stuns = false, named = true;
        for (const auto& e : lt.events) {
            stuns |= e.kind == "ecc" && e.text == "stun";
            if (e.kind == "cc") named &= !e.text.empty();
        }
        CHECK(stuns && named, "crowd control is recorded with its kind, on enemies and on you");

        // Toggles stay on while enemies are in reach, and the replay sees them switch on.
        for (const char* n : {"Singed", "Karthus", "Amumu", "Anivia"}) {
            const ChampionKit& tk = *calm.find(n);
            bool always = false;
            for (const auto& ab : tk.abilities) always |= ab.toggle && ab.aura;
            bool shown = false;
            for (const auto& e : traceFight(calm, tk, cap, calm.scenarioFor(tk), 4).events) shown |= e.kind == "toggle" && e.flag;
            CHECK(always && shown, (std::string(n) + "'s toggle stays on and shows in the replay").c_str());
        }

        // Shields: Lux's W shields her, and Sterak's Gage shields you when you drop low.
        const ChampionKit& lux = *calm.find("Lux");
        const FightTrace xt = traceFight(calm, lux, cap, calm.scenarioFor(lux), 3);
        bool luxShield = false;
        for (const auto& e : xt.events) luxShield |= e.kind == "shield" && e.slot == 'W' && e.amount > 0;
        CHECK(luxShield, "a shielding ability shields you when cast");
        const ChampionKit& dar = *lib.find("Darius");
        const Scenario dsc = lib.scenarioFor(dar);
        double shielded = 0;
        for (const auto& r : runTrials(lib, dar, Build{{"steraks"}, {}}, dsc, 0, 40)) shielded += r.shielded;
        CHECK(shielded > 0, "Sterak's Gage shields you when your Health drops low");

        // Passives: Darius's Hemorrhage and Caitlyn's Headshot add their own damage.
        for (const char* who : {"Darius", "Caitlyn"}) {
            const ChampionKit& k = *lib.find(who);
            double passive = 0;
            for (const auto& r : runTrials(lib, k, cap, lib.scenarioFor(k), 0, 40)) passive += r.bySource[SrcPassive];
            const std::string msg = std::string(who) + "'s passive deals damage";
            CHECK(!k.passives.empty() && passive > 0, msg.c_str());
        }
    }

    {
        // Enemies' builds and level decide how hard they hit: the same fight is over sooner
        // against level 18 enemies with their full builds than against level 1 enemies.
        const char* rules = argc > 1 ? argv[1] : "data/mayhem_rules.json";
        Library strong = Library::load(rules, {{"enemy_level", 18}});
        Library weak = Library::load(rules, {{"enemy_level", 1}});
        strong.enemyTeam = weak.enemyTeam = {"Malphite:items=:augs="};
        const double weakPower = weak.scenarioFor(*ahri).enemies[0].power;
        weak.enemyTeam = {"Malphite"};
        strong.enemyTeam = {"Malphite"};
        CHECK(strong.scenarioFor(*ahri).enemies[0].power > 1.0 && weakPower < strong.scenarioFor(*ahri).enemies[0].power,
              "enemies with their full build at level 18 hit harder than real games' average");
        auto alive = [&](const Library& l) {
            double t = 0;
            for (const auto& r : runTrials(l, *ahri, cap, l.scenarioFor(*ahri), 0, 200)) t += r.timeAlive;
            return t;
        };
        CHECK(alive(strong) < alive(weak), "you last longer against low-level enemies");
    }

    {
        // Each champion only gets the augments it can be offered in Mayhem.
        const auto ap = lib.augmentsFor(*ahri), ad = lib.augmentsFor(*jinx);
        CHECK(ap.size() > 40 && ap.size() < lib.augments.size(), "Ahri's augment pool is her own, not every augment");
        CHECK(has(ap, "adapt") && !has(ad, "adapt") && has(ad, "critical_rhythm") && !has(ap, "critical_rhythm"),
              "pools differ per champion (Adapt for Ahri, Critical Rhythm for Jinx)");

        // Augment mechanics: on-attack procs, stacks, stat conversions and revives.
        const Build ie{{"infinity_edge"}, {}};
        const Scenario jsc = lib.scenarioFor(*jinx);
        auto with = [](Build b, const char* aug) { b.augments.push_back(aug); return b; };
        CHECK(meanDps(lib, *jinx, with(ie, "light_em_up"), jsc, 600) > meanDps(lib, *jinx, ie, jsc, 600),
              "Light 'Em Up's every-fourth-attack burst adds damage");
        CHECK(meanDps(lib, *jinx, with(ie, "critical_rhythm"), jsc, 600) > meanDps(lib, *jinx, ie, jsc, 600),
              "Critical Rhythm's attack speed stacks add damage");
        CHECK(meanDps(lib, *ahri, with(cap, "marksmage"), sc, 600) > meanDps(lib, *ahri, cap, sc, 600),
              "Marksmage turns AP into attack damage");
        CHECK(summarize(runTrials(lib, *ahri, with(cap, "hellbent"), sc, 0, 400)).meanTimeAlive >
                  summarize(runTrials(lib, *ahri, cap, sc, 0, 400)).meanTimeAlive,
              "Hellbent's revive keeps you fighting longer");
    }

    {
        // Stat and stacking passives: Veigar's AP stacks add damage.
        const ChampionKit* veigar = lib.find("Veigar");
        CHECK(veigar && !veigar->kitStats.empty(), "Veigar has his Phenomenal Evil stacks");
        if (veigar) {
            ChampionKit plain = *veigar;
            plain.kitStats.clear();
            const Scenario vsc = lib.scenarioFor(*veigar);
            CHECK(meanDps(lib, *veigar, cap, vsc, 600) > meanDps(lib, plain, cap, vsc, 600),
                  "Veigar's AP stacks add damage");
        }
    }

    {
        // Kit fixes from the client's spell data: an ability's on-attack passive, a cast's
        // attack-speed buff, and a tooltip number that is per second.
        const ChampionKit* kennen = lib.find("Kennen");
        CHECK(kennen && !kennen->passives.empty(), "Kennen's Electrical Surge procs on his attacks");
        if (kennen) {
            ChampionKit noRush = *kennen;
            for (auto& a : noRush.abilities) a.buffAs = 0;
            const Scenario ksc = lib.scenarioFor(*kennen);
            CHECK(meanDps(lib, *kennen, cap, ksc, 600) > meanDps(lib, noRush, cap, ksc, 600),
                  "Lightning Rush's attack speed adds damage");
        }
        // Crimson Pact (League wiki): 160% of AP as bonus Health, 3.33% of bonus Health as AP.
        const ChampionKit* vlad = lib.find("Vladimir");
        CHECK(vlad && vlad->kitEffects.count("hp_per_ap") && vlad->kitEffects.count("ap_per_bonus_hp"),
              "Vladimir's Crimson Pact is in his kit");
        if (vlad) {
            ChampionKit noPact = *vlad;
            noPact.kitEffects.clear();
            const Scenario vsc = lib.scenarioFor(*vlad);
            const double hp = traceFight(lib, *vlad, cap, vsc, 0).maxHp, without = traceFight(lib, noPact, cap, vsc, 0).maxHp;
            CHECK(hp > without + 100, "Crimson Pact turns Vladimir's ability power into Health");
        }
        // Ability debuffs on enemies (League wiki): Wall of Pain cuts Magic Resist by 25% for 5 s;
        // Hemoplague makes enemies take 10% more damage for 4 s, its own burst included.
        // Enemies stand and fight (flee_hp 0): a debuff that brings them low sooner also sends them running sooner,
        // which isn't what these checks measure.
        Library stay = Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json");
        stay.rules.fleeHp = 0;
        auto dpsOf = [&](const ChampionKit& c) {
            return summarize(runTrials(stay, c, cap, stay.scenarioFor(c), 0, 300)).meanDps;
        };
        auto withoutDebuff = [](ChampionKit c, char slot) {
            for (auto& a : c.abilities)
                if (a.slot == slot) a.debuffMr = a.debuffArmor = a.debuffAmp = a.debuffMrFlat = a.debuffArmorFlat = 0;
            return c;
        };
        const ChampionKit* karthus = lib.find("Karthus");
        CHECK(karthus && dpsOf(*karthus) > dpsOf(withoutDebuff(*karthus, 'W')), "Wall of Pain's Magic Resist cut adds damage");
        CHECK(vlad && dpsOf(*vlad) > dpsOf(withoutDebuff(*vlad, 'R')), "Hemoplague's damage amplification adds damage");
        // Armor and Magic Resist shreds from the fighters and tanks review (League wiki values).
        for (auto [name, slot] : std::vector<std::pair<const char*, char>>{
                 {"JarvanIV", 'Q'}, {"Nasus", 'E'}, {"Trundle", 'R'}, {"Garen", 'E'},
                 {"MonkeyKing", 'Q'}, {"Olaf", 'Q'}, {"Sion", 'E'}, {"Briar", 'Q'}, {"Yorick", 'E'}}) {
            const ChampionKit* c = lib.find(name);
            const std::string msg = std::string(name) + " " + slot + "'s shred adds damage";
            CHECK(c && dpsOf(*c) > dpsOf(withoutDebuff(*c, slot)), msg.c_str());
        }
        // Subjugate's shred builds up: 20% on cast, +5% a second to 40%, so less than all 40% at once.
        if (const ChampionKit* trundle = lib.find("Trundle")) {
            ChampionKit instant = *trundle;
            for (auto& a : instant.abilities)
                if (a.slot == 'R') a.debuffUpfront = 1, a.debuffRamp = 0;
            CHECK(dpsOf(instant) > dpsOf(*trundle), "Subjugate's shred builds up over the drain");
        }
        // Resist cuts (League wiki): Caustic Spittle 15-27% Armor and Magic Resist in ARAM, Radiant Blast
        // 15% of both, Allure 35-45% Magic Resist, all for 4 s; flat cuts: Thrill of the Hunt 15-25
        // Armor for 4 s, Gatling Gun up to 20 Armor and Magic Resist.
        struct Cut { const char* champ; char slot; double mr, armor, mrFlat, armorFlat; const char* what; };
        for (const Cut& c : {Cut{"KogMaw", 'Q', 0.27, 0.27, 0, 0, "Caustic Spittle"}, Cut{"Kayle", 'Q', 0.15, 0.15, 0, 0, "Radiant Blast"},
                             Cut{"Evelynn", 'W', 0.45, 0, 0, 0, "Allure"}, Cut{"Rengar", 'R', 0, 0, 0, 25, "Thrill of the Hunt"},
                             Cut{"Corki", 'E', 0, 0, 20, 20, "Gatling Gun"}}) {
            const ChampionKit* k = lib.find(c.champ);
            const Ability* ab = nullptr;
            if (k)
                for (const auto& a : k->abilities)
                    if (a.slot == c.slot) ab = &a;
            CHECK(ab && std::abs(ab->debuffMr - c.mr) < 1e-6 && std::abs(ab->debuffArmor - c.armor) < 1e-6 &&
                      std::abs(ab->debuffMrFlat - c.mrFlat) < 1e-6 && std::abs(ab->debuffArmorFlat - c.armorFlat) < 1e-6,
                  (std::string(c.what) + "'s resist cut matches the wiki").c_str());
            CHECK(k && dpsOf(*k) > dpsOf(withoutDebuff(*k, c.slot)), (std::string(c.what) + "'s resist cut adds damage").c_str());
        }
        const ChampionKit* mundo = lib.find("DrMundo");
        CHECK(mundo && !mundo->abilities[1].hits.empty() && mundo->abilities[1].hits[0].perSecond,
              "Heart Zapper deals its damage every second");

        // Kits that change their abilities mid-fight. Viego's own E, and Sylas' and Ivern's R, deal
        // no damage, so damage from those slots comes from a possessed kit, a stolen ultimate or Daisy.
        auto shareOf = [&](const ChampionKit& c, const Build& b, Source s) {
            const Scenario csc = lib.scenarioFor(c);
            return summarize(runTrials(lib, c, b, csc, 0, 300)).shareBySource[s];
        };
        const Build blade{{"botrk"}, {}};
        const ChampionKit* viego = lib.find("Viego");
        CHECK(viego && shareOf(*viego, blade, SrcE) > 0, "Viego casts the E of the champion he possesses");
        const ChampionKit* sylas = lib.find("Sylas");
        CHECK(sylas && shareOf(*sylas, cap, SrcR) > 0, "Sylas casts the ultimate he hijacks");
        const ChampionKit* aphelios = lib.find("Aphelios");
        CHECK(aphelios && shareOf(*aphelios, blade, SrcQ) > 0 && shareOf(*aphelios, blade, SrcW) > 0,
              "Aphelios casts his main-hand (Q) and off-hand (W) weapons' abilities");
        const ChampionKit* ivern = lib.find("Ivern");
        CHECK(ivern && shareOf(*ivern, cap, SrcR) > 0, "Daisy fights for Ivern");
        const ChampionKit* yuumi = lib.find("Yuumi");
        CHECK(yuumi && shareOf(*yuumi, cap, SrcAttack) == 0, "attached Yuumi doesn't attack");
        const ChampionKit* hwei = lib.find("Hwei");
        bool nine = hwei && hwei->abilities.size() >= 3;
        for (size_t i = 0; nine && i < 3; ++i) nine &= hwei->abilities[i].variants.size() >= 2;
        CHECK(nine, "Hwei's Q, W and E each hold their spells to pick from");
    }

    {
        // Mana and energy: casts cost them, so a free-casting copy does more damage.
        CHECK(lux->resource == 1 && lux->mana > 0 && lux->abilities[0].cost > 0, "Lux has mana and her abilities cost it");
        const ChampionKit* zed = lib.find("Zed");
        CHECK(zed && zed->resource == 2, "Zed uses energy");
        ChampionKit free = *lux;
        free.resource = 0;
        const Scenario lsc = lib.scenarioFor(*lux);
        CHECK(meanDps(lib, free, cap, lsc, 600) > meanDps(lib, *lux, cap, lsc, 600), "running out of mana costs damage");
    }

    {
        // Enemies use their own abilities: Leona's stuns on you are her Q, E or R.
        Library vs = Library::load(argc > 1 ? argv[1] : "data/mayhem_rules.json");
        vs.enemyTeam = {"Leona"};
        const Scenario lsc = vs.scenarioFor(*ahri);
        bool hers = false, others = false;
        for (uint64_t trial = 0; trial < 60; ++trial)
            for (const auto& ev : traceFight(vs, *ahri, cap, lsc, trial).events)
                if (ev.kind == "cc" && ev.who == "Leona") {
                    hers |= ev.slot == 'Q' || ev.slot == 'E' || ev.slot == 'R';
                    others |= ev.slot == 'W';
                }
        CHECK(hers && !others, "Leona crowd controls you with her own stuns");
    }

    {
        // 5v5: the same two teams give the same odds whichever side you're on.
        auto pick = [&](const char* n) { const ChampionKit* k = lib.find(n); return TeamPick{k, popularBuild(lib, *k)}; };
        const std::vector<TeamPick> a = {pick("Jinx"), pick("Lulu"), pick("Leona"), pick("Ahri"), pick("Darius")};
        const std::vector<TeamPick> b = {pick("Ashe"), pick("MissFortune"), pick("Teemo"), pick("Brand"), pick("Caitlyn")};
        const TeamResult ab = runTeam(lib, a, b, 120), ba = runTeam(lib, b, a, 120);
        CHECK(std::abs(ab.winRate + ba.winRate - 1.0) < 1e-9, "5v5 odds are the same from either side");
        CHECK(ab.members.size() == 5 && ab.foes.size() == 5 && ab.fightLength > 0, "5v5 reports both teams");
        CHECK(defaultEnemyTeam(lib, a).size() == 5, "5v5 picks five enemies when none are given");
    }

    bool threw = false;
    try { runTrials(lib, *ahri, Build{{"not_an_item"}, {}}, sc, 0, 1); } catch (...) { threw = true; }
    CHECK(threw, "unknown item ids are rejected");

    {
        // Axiom Arc (Flux): kills refund part of the ultimate's cooldown, so the ultimate deals more over a fight.
        const ChampionKit* zed = lib.find("Zed");
        Library noFlux = lib;
        noFlux.items.at("axiom_arc").effects.erase("kill_refund_r");
        const Build ax{{"axiom_arc", "collector"}, {}};
        const Scenario zsc = lib.scenarioFor(*zed);
        auto ultDamage = [&](const Library& l) {
            double r = 0;
            for (const auto& f : runTrials(l, *zed, ax, zsc, 0, 600)) r += f.bySource[SrcR];
            return r;
        };
        CHECK(zed && ultDamage(lib) > ultDamage(noFlux), "Axiom Arc's takedown refund lets the ultimate deal more");
    }

    {
        // Item passives hold the 16.23 values the League wiki and the item bin (Mayhem over ARAM) give.
        auto fx = [&](const char* item, const char* key) {
            const auto it = lib.items.find(item);
            if (it == lib.items.end()) return -1.0;
            const auto v = it->second.effects.find(key);
            return v == it->second.effects.end() ? 0.0 : v->second;
        };
        auto near = [](double a, double b) { return std::fabs(a - b) < 1e-3; };
        CHECK(near(fx("botrk", "onhit_cur_hp"), 0.09) && near(fx("botrk", "onhit_cur_hp~ranged"), 0.06),
              "Blade of the Ruined King: 9% current Health on-hit, 6% ranged");
        CHECK(near(fx("essence_reaver", "spellblade_base_ad"), 1.25) && near(fx("essence_reaver", "spellblade_crit_flat"), 50) &&
                  near(fx("essence_reaver", "spellblade_bonus_ad"), 0),
              "Essence Reaver: 125% base AD + 0.5 per 1% crit, no bonus AD part");
        CHECK(near(fx("titanic", "onhit_own_hp"), 0.01) && near(fx("titanic", "cleave_own_hp"), 0.03) &&
                  near(fx("titanic", "trig_own_hp"), 0.04) && near(fx("titanic", "trig_splash_own_hp"), 0.09),
              "Titanic Hydra: 1% max Health on-hit, 3% to others; Titanic Crescent 4% and 9%");
        CHECK(near(fx("ultra_hydra", "onhit_own_hp"), 0) && near(fx("ultra_hydra", "cleave_ad"), 0.8) &&
                  near(fx("ultra_hydra", "cleave_own_hp"), 0.02),
              "Ultra Hydra: Ultra Cleave is 80% AD + 2% max Health to OTHER enemies only");
        CHECK(near(fx("eclipse", "maxhp_proc"), 0.08) && near(fx("eclipse", "maxhp_proc~ranged"), 0.05) &&
                  near(fx("eclipse", "proc_shield_bonus_ad"), 0.4),
              "Eclipse: 8% (ranged 5%) max Health, shield 150 + 40% bonus AD");
        CHECK(near(fx("void_immolation", "aura_bonus_hp"), 0.035), "Void Immolation burns for 3.5% bonus Health");
        CHECK(near(fx("ludens", "proc_targets"), 6) && near(fx("ludens", "proc_leftover_amp"), 0.2),
              "Luden's Echo: 6 charges, each unused one +20% on the target (double alone)");
        CHECK(near(fx("runaans", "bolts_ad"), 0.6) && near(fx("runaans", "bolts_onhit"), 1),
              "Runaan's Hurricane: bolts deal 60% AD and apply on-hit");
        CHECK(near(fx("kraken", "kraken_damage_b1"), 150) && near(fx("kraken", "kraken_damage_b18"), 200),
              "Kraken Slayer: 150 damage, +5 a level from 9 (200 at 18)");
        CHECK(near(fx("shojin", "focus_amp"), 0.03) && near(fx("shojin", "focus_max"), 4) && near(fx("shojin", "ability_amp"), 0),
              "Spear of Shojin: Focused Will 3% a stack up to 4, not a flat amp");
        CHECK(near(fx("statikk", "energize_magic"), 70) && near(fx("rapid_firecannon", "energize_magic"), 40) &&
                  near(fx("stormrazor", "energize_magic"), 100),
              "Energized items: Statikk 70 (Mayhem), Rapid Firecannon 40, Stormrazor 100");
        CHECK(near(fx("terminus", "onhit_magic_bonus_ad"), 0.1) && near(fx("terminus", "juxta_pen"), 0.1),
              "Terminus: 30 + 10% bonus AD + 10% AP on-hit, 10% pen per Light/Dark pair");
        CHECK(near(fx("riftmaker", "damage_amp"), 0) && near(fx("riftmaker", "ramp_amp_max"), 0.08) &&
                  near(fx("horizon_focus", "damage_amp"), 0) && near(fx("shadowflame", "damage_amp"), 0),
              "Riftmaker ramps, Horizon Focus and Shadowflame are conditional (no flat amp)");
        CHECK(near(fx("hubris", "stack_ad"), 2) && near(fx("hubris", "stack_first_ad"), 15),
              "Hubris (Mayhem copy): 15 AD + 2 per statue");
        CHECK(near(fx("rite_of_ruin", "stack_on"), 13) && near(fx("rite_of_ruin", "stack_crit"), 0.025) &&
                  near(fx("rite_of_ruin", "stack_max"), 8) && near(fx("rite_of_ruin", "trig_on"), 13) &&
                  near(fx("rite_of_ruin", "trig_shield_flat_l1"), 70) && near(fx("rite_of_ruin", "trig_shield_flat_l18"), 210) &&
                  near(fx("rite_of_ruin", "trig_shield_bonus_ad"), 0.25) && near(fx("rite_of_ruin", "trig_shield_ap"), 0.15) &&
                  near(fx("rite_of_ruin", "trig_chance_crit"), 1),
              "Rite of Ruin: 2.5% crit per cast up to 8; crit-chance odds of a 70-210 + 25% bonus AD + 15% AP shield per cast");
        // Steel Tempest and Mortal Steel: 4 s, 1% shorter per 1.67% bonus attack speed up to 67%, no haste, can crit (wiki).
        for (const char* name : {"Yasuo", "Yone"}) {
            const ChampionKit* k = lib.find(name);
            bool ok = false;
            if (k)
                for (const auto& a : k->abilities)
                    if (a.slot == 'Q') ok = near(a.asCdPer, 0.6) && near(a.asCdMax, 0.6667) && a.noHaste && a.canCrit && a.appliesOnHit;
            CHECK(ok, (std::string(name) + "'s Q cooldown shrinks with bonus attack speed, not haste, and it crits and applies on-hit").c_str());
        }
        {
            const ChampionKit* yasuo = lib.find("Yasuo");
            Scenario ys = lib.scenarioFor(*yasuo);
            double shield = 0, castsFast = 0, castsSlow = 0;
            for (const auto& f : runTrials(lib, *yasuo, Build{{"rite_of_ruin", "infinity_edge"}, {}}, ys, 0, 300)) shield += f.shielded;
            CHECK(shield > 0, "Rite of Ruin shields Yasuo on his casts (Salvage the Wreckage)");
            Scenario fixed = ys;
            fixed.untilDeath = false; fixed.fightMean = 12; fixed.fightSd = 0; fixed.fightMin = 12; fixed.fightMax = 12;
            for (const auto& f : runTrials(lib, *yasuo, Build{{"phantom_dancer", "berserkers"}, {}}, fixed, 0, 200)) castsFast += f.bySource[SrcQ];
            for (const auto& f : runTrials(lib, *yasuo, Build{{"berserkers"}, {}}, fixed, 0, 200)) castsSlow += f.bySource[SrcQ];
            CHECK(castsFast > castsSlow, "more bonus attack speed means more Steel Tempest damage");
        }
        {
            // Xayah's Bladecaller hits once per planted Feather (casts give Clean Cuts stacks, attacks plant them), so
            // Navori's faster casts feed it.
            const ChampionKit* xayah = lib.find("Xayah");
            Scenario xs = lib.scenarioFor(*xayah);
            double eNavori = 0, ePlain = 0;
            for (const auto& f : runTrials(lib, *xayah, Build{{"yuntal", "navori"}, {}}, xs, 0, 300)) eNavori += f.bySource[SrcE];
            for (const auto& f : runTrials(lib, *xayah, Build{{"yuntal", "infinity_edge"}, {}}, xs, 0, 300)) ePlain += f.bySource[SrcE];
            CHECK(xayah && eNavori > ePlain, "Navori's faster casts plant more Feathers for Xayah's Bladecaller");
        }

        // Support items (item bin 16.23 + client tooltips): ally heals and shields count in heal_shield_out.
        CHECK(near(fx("moonstone", "ally_chain_heal"), 0.3) && near(fx("moonstone", "ally_chain_shield"), 0.35),
              "Moonstone Renewer: an ally heal chains 30%, a shield 35%");
        CHECK(near(fx("echoes_of_helia", "soul_rate"), 0.3) && near(fx("echoes_of_helia", "soul_min"), 10) &&
                  near(fx("echoes_of_helia", "soul_max_l1"), 80) && near(fx("echoes_of_helia", "soul_max_l18"), 250),
              "Echoes of Helia: 30% of pre-mitigation damage as Soul Charges, 80 + 10 per level at most, spent from 10");
        CHECK(near(fx("locket", "active_cd"), 75) && near(fx("locket", "active_shield_b1"), 290) &&
                  near(fx("locket", "active_shield_b18"), 360) && near(fx("locket", "active_shield_duration"), 2.5),
              "Locket: 290 shield, +7 per level from 9 (360), 2.5 s, 75 s cooldown in Mayhem");
        CHECK(near(fx("redemption", "active_heal_l1"), 150) && near(fx("redemption", "active_heal_l18"), 350) &&
                  near(fx("redemption", "active_max_hp_true"), 0.1) && near(fx("redemption", "active_cd"), 90),
              "Redemption: 150-350 heal, 10% max Health true damage, 90 s");
        CHECK(near(fx("mikaels", "active_heal_l1"), 100) && near(fx("mikaels", "active_heal_l18"), 250) && near(fx("mikaels", "active_cd"), 120),
              "Mikael's Blessing: 100-250 heal on an ally, 120 s");
        CHECK(near(fx("ardent_censer", "censer_as"), 0.25) && near(fx("ardent_censer", "censer_onhit"), 20) &&
                  near(fx("ardent_censer", "censer_duration"), 6),
              "Ardent Censer: 25% attack speed and 20 magic on-hit for 6 s");
        CHECK(near(fx("imperial_mandate", "immob_vuln"), 0.07) && near(fx("imperial_mandate", "immob_vuln_duration"), 4) &&
                  near(fx("imperial_mandate", "immob_ah"), 20),
              "Imperial Mandate: 7% Vulnerable for 4 s on immobilize, 20 haste for immobilizing abilities");
        CHECK(near(fx("zekes", "trig_flat"), 150) && near(fx("zekes", "trig_around_me"), 350) && near(fx("zekes", "trig_ult"), 1),
              "Zeke's Convergence: the ultimate's storm, 30 magic per second for 5 s within 350");
        {
            // Soraka's Astral Infusion heals allies only: cast, counted for the team, never on herself.
            const ChampionKit* soraka = lib.find("Soraka");
            bool w = false;
            if (soraka)
                for (const auto& a : soraka->abilities)
                    if (a.slot == 'W') w = a.ally && !a.allyHeal.empty() && a.heal.empty();
            CHECK(w, "Soraka W is an ally-only heal (cast, counted in heal_shield_out, not on herself)");
            Scenario ss = lib.scenarioFor(*soraka);
            auto out = [&](const std::vector<std::string>& b) {
                double v = 0;
                for (const auto& f : runTrials(lib, *soraka, Build{b, {}}, ss, 0, 300)) v += f.healShieldOut;
                return v;
            };
            const double plain = out({"dawncore"}), moon = out({"dawncore", "moonstone"}), helia = out({"dawncore", "echoes_of_helia"});
            CHECK(plain > 0 && moon > plain && helia > plain, "Moonstone's chain and Helia's Soul Charges add to Soraka's heals for the team");
        }

        // Every modeled passive changes the fight: the same build with the item's effects removed plays out differently.
        struct Case { const char* champ; std::vector<std::string> build; };
        const Case cases[] = {
            {"Jinx", {"lord_dominiks"}}, {"Jinx", {"rapid_firecannon"}}, {"Jinx", {"runaans"}}, {"Jinx", {"stormrazor"}},
            {"Jinx", {"yuntal"}}, {"Jinx", {"hexoptics"}}, {"Jinx", {"fiendhunter_bolts"}}, {"Jinx", {"botrk"}},
            {"Jinx", {"kraken"}}, {"Jinx", {"rageblade"}}, {"Jinx", {"terminus"}}, {"Jinx", {"statikk"}},
            {"Darius", {"essence_reaver"}}, {"Darius", {"sundered_sky"}}, {"Darius", {"ravenous"}}, {"Darius", {"titanic"}},
            {"Darius", {"profane_hydra"}}, {"Darius", {"stridebreaker"}}, {"Darius", {"deaths_dance"}}, {"Darius", {"shojin"}},
            {"Darius", {"eclipse"}}, {"Darius", {"hullbreaker"}}, {"Darius", {"hexplate"}}, {"Darius", {"atmas"}},
            {"Darius", {"endless_hunger"}}, {"Darius", {"ultra_hydra"}}, {"Darius", {"voltaic"}}, {"Darius", {"edge_of_night"}},
            {"Lux", {"shadowflame"}}, {"Lux", {"liandrys"}}, {"Lux", {"ludens"}}, {"Lux", {"riftmaker"}},
            {"Lux", {"horizon_focus"}}, {"Lux", {"malignance"}}, {"Lux", {"archangels"}}, {"Lux", {"seraphs"}},
            {"Lux", {"gunblade"}}, {"Lux", {"bloodletters"}}, {"Lux", {"abyssal_mask"}}, {"Lux", {"banshees"}},
            {"Lux", {"dusk_and_dawn"}}, {"Lux", {"diadem_of_songs"}}, {"Lux", {"blossoming_dawn", "moonstone"}},
            {"Ezreal", {"manamune"}}, {"Ezreal", {"muramana"}}, {"Ezreal", {"rite_of_ruin"}}, {"Yasuo", {"rite_of_ruin"}},
            {"Malphite", {"warmogs"}}, {"Malphite", {"jaksho"}}, {"Malphite", {"kaenic"}}, {"Malphite", {"void_immolation"}},
            {"Soraka", {"moonstone"}}, {"Soraka", {"echoes_of_helia"}}, {"Soraka", {"ardent_censer"}}, {"Soraka", {"locket"}},
            {"Soraka", {"redemption"}}, {"Soraka", {"mikaels"}}, {"Nami", {"imperial_mandate"}}, {"Alistar", {"zekes"}},
            {"Malphite", {"fimbulwinter"}}, {"Malphite", {"winters_approach"}}, {"Darius", {"hubris"}}, {"Lux", {"cryptbloom", "ludens", "shadowflame", "rabadons"}}, {"Darius", {"deaths_dance", "steraks"}},
        };
        for (const auto& c : cases) {
            const ChampionKit* k = lib.find(c.champ);
            if (!k) { CHECK(false, c.champ); continue; }
            Scenario s5 = lib.scenarioFor(*k);
            s5.teamSize = 5;
            Library off = lib;
            off.items.at(c.build[0]).effects = {};
            for (const char* st : {"ms", "ms_pct", "tenacity", "heal_shield_power"})  // stats the bin gives as effects stay
                if (lib.items.at(c.build[0]).effects.count(st)) off.items.at(c.build[0]).effects[st] = lib.items.at(c.build[0]).effects.at(st);
            auto sig = [&](const Library& l) {
                double v = 0;
                for (const auto& f : runTrials(l, *k, Build{c.build, {}}, s5, 0, 200))
                    v += f.totalDamage + f.damageTaken + f.shielded + f.healed + f.timeAlive + f.mitigated + f.healShieldOut;
                return v;
            };
            const std::string msg = c.build[0] + "'s passive changes " + c.champ + "'s fights";
            CHECK(std::fabs(sig(lib) - sig(off)) > 1e-6 * std::max(1.0, sig(lib)), msg.c_str());
        }
    }

    // Known League bugs the simulator copies (data/known_bugs.json): each hook changes the fight it should, by the
    // amount the bug note gives. Ablation: the same library with the bug's value taken out.
    {
        auto dps = [&](const Library& l, const char* champ, const Build& b, bool dummy = true) {
            const ChampionKit* k = l.find(champ);
            Scenario d = l.scenarioFor(*k);
            d.fixedTarget = dummy;  // a dummy, except where the bug needs real fights (Carve stacks on champions)
            return meanDps(l, *k, b, d, 600);
        };
        auto edit = [&](const char* champ, auto fn) {
            Library l = lib;
            for (auto& c : l.champions)
                if (c.id == champ) fn(c);
            return l;
        };
        const Build sylasCrit{{"infinity_edge", "yuntal", "navori"}, {}};
        const Library sylasNoCrit = edit("Sylas", [](ChampionKit& c) { for (auto& p : c.passives) p.critMult = 0; });
        const Library sylasFull = edit("Sylas", [](ChampionKit& c) { for (auto& p : c.passives) if (p.critMult > 0) p.critMult = 2.0; });
        const double sy = dps(lib, "Sylas", sylasCrit);
        CHECK(sy > dps(sylasNoCrit, "Sylas", sylasCrit) && sy < dps(sylasFull, "Sylas", sylasCrit),
              "Petricite Burst crits, at 175% rather than 200% (known bug)");
        const Build galioOnHit{{"nashors"}, {}};
        CHECK(dps(lib, "Galio", galioOnHit) > dps(edit("Galio", [](ChampionKit& c) { for (auto& p : c.passives) p.onHitExtra = 0; }), "Galio", galioOnHit),
              "Colossal Smash applies on-hit effects twice (known bug)");
        const Build garenCrit{{"infinity_edge", "yuntal"}, {}};
        const double ga = dps(lib, "Garen", garenCrit);
        const double ga0 = dps(edit("Garen", [](ChampionKit& c) { for (auto& a : c.abilities) a.critPartial = 0; }), "Garen", garenCrit);
        CHECK(ga > ga0 && ga < ga0 * 1.02, "Decisive Strike's bonus gains ~6.5% on a crit, a small lift (known bug)");
        const Build cleaver{{"black_cleaver"}, {}};
        CHECK(dps(lib, "Qiyana", cleaver, false) > dps(edit("Qiyana", [](ChampionKit& c) { for (auto& p : c.passives) p.ownInstance = false; }), "Qiyana", cleaver, false),
              "Royal Privilege adds its own Carve stack on attacks (known bug)");
    }

    std::printf("\n%s (%d failure%s)\n", failures ? "FAILED" : "PASSED", failures, failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
