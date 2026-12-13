// Fight-level properties that hold for any champion and build.
#include <gtest/gtest.h>

#include <cmath>
#include <numeric>
#include <string>

#include "champ.hpp"

namespace {

const mayhem::Library& lib() {
    static const mayhem::Library l = mayhem::Library::load(MAYHEM_DATA_DIR "/mayhem_rules.json");
    return l;
}

mayhem::Build jinxBuild() {
    return {{"berserkers", "infinity_edge", "botrk", "lord_dominiks", "runaans", "phantom_dancer"},
            {"deft", "its_critical", "mystic_punch", "dual_wield"}};
}

const char* kChamps[] = {"Jinx", "Ahri", "Malphite", "Darius", "Lux", "Veigar", "Hwei", "Yunara"};

}  // namespace

TEST(Fight, SameTrialSameResult) {
    const auto* c = lib().find("Jinx");
    ASSERT_NE(c, nullptr);
    const auto a = mayhem::runTrials(lib(), *c, jinxBuild(), lib().scenario, 0, 50);
    const auto b = mayhem::runTrials(lib(), *c, jinxBuild(), lib().scenario, 0, 50);
    ASSERT_EQ(a.size(), 50u);
    for (size_t i = 0; i < a.size(); ++i) {
        EXPECT_EQ(a[i].totalDamage, b[i].totalDamage);
        EXPECT_EQ(a[i].damageTaken, b[i].damageTaken);
        EXPECT_EQ(a[i].duration, b[i].duration);
    }
}

TEST(Fight, ATraceReplaysTheSameFight) {
    const auto* c = lib().find("Jinx");
    const auto runs = mayhem::runTrials(lib(), *c, jinxBuild(), lib().scenario, 10, 3);
    for (int i = 0; i < 3; ++i) {
        const auto tr = mayhem::traceFight(lib(), *c, jinxBuild(), lib().scenario, 10 + static_cast<uint64_t>(i));
        EXPECT_EQ(tr.result.totalDamage, runs[static_cast<size_t>(i)].totalDamage) << "trial " << 10 + i;
        EXPECT_EQ(tr.result.damageTaken, runs[static_cast<size_t>(i)].damageTaken);
        EXPECT_FALSE(tr.events.empty());
    }
}

TEST(Fight, DamageAddsUpBySourceAndType) {
    for (const char* name : kChamps) {
        const auto* c = lib().find(name);
        ASSERT_NE(c, nullptr) << name;
        const mayhem::Build b = mayhem::popularBuild(lib(), *c);
        for (const auto& r : mayhem::runTrials(lib(), *c, b, lib().scenario, 0, 20)) {
            const double bySrc = std::accumulate(r.bySource.begin(), r.bySource.end(), 0.0);
            const double byType = std::accumulate(r.byType.begin(), r.byType.end(), 0.0);
            EXPECT_NEAR(bySrc, r.totalDamage, 1e-6 * (1 + r.totalDamage)) << name;
            EXPECT_NEAR(byType, r.totalDamage, 1e-6 * (1 + r.totalDamage)) << name;
            EXPECT_GE(r.totalDamage, r.primaryDamage - 1e-6) << name;
            EXPECT_GE(r.damageTaken, 0) << name;
            EXPECT_GE(r.healed, 0) << name;
            EXPECT_LE(r.timeAlive, r.duration + 1e-9) << name;
            if (!r.died) {
                EXPECT_EQ(r.timeAlive, r.duration) << name;
            }
            EXPECT_GE(r.kills, 0) << name;
        }
    }
}

TEST(Fight, ItemsAddDamage) {
    // Six damage items beat no items, for the same fights.
    const auto* c = lib().find("Jinx");
    const auto naked = mayhem::summarize(mayhem::runTrials(lib(), *c, {}, lib().scenario, 0, 300));
    const auto built = mayhem::summarize(mayhem::runTrials(lib(), *c, jinxBuild(), lib().scenario, 0, 300));
    EXPECT_GT(built.meanDps, 1.5 * naked.meanDps);
}

TEST(Fight, ValidateRejectsUnknownItems) {
    const auto* c = lib().find("Jinx");
    mayhem::Build b = jinxBuild();
    b.items.push_back("no_such_item");
    EXPECT_ANY_THROW(mayhem::runTrials(lib(), *c, b, lib().scenario, 0, 1));
}

// Server ticks (tick_hz): League's 30 a second by default (data/mayhem_rules.json); your own casts and attacks
// start and land on a tick. 0 is continuous time.
namespace {
bool onTick(double t, double hz) { return std::fabs(t * hz - std::round(t * hz)) < 1e-6; }
}  // namespace

TEST(Fight, ServerTickIsTheDefault) {
    EXPECT_EQ(lib().scenario.tickHz, 30);
    const auto* c = lib().find("Jinx");
    mayhem::Scenario continuous = lib().scenario;
    continuous.tickHz = 0;
    const auto a = mayhem::runTrials(lib(), *c, jinxBuild(), lib().scenario, 0, 30);
    const auto b = mayhem::runTrials(lib(), *c, jinxBuild(), continuous, 0, 30);
    int differ = 0;
    for (size_t i = 0; i < a.size(); ++i) differ += a[i].totalDamage != b[i].totalDamage;
    EXPECT_GT(differ, 0) << "tick_hz=0 should give continuous-time fights";
}

TEST(Fight, ActionsLandOnServerTicks) {
    for (const char* name : {"Jinx", "Ahri", "Azir", "Garen"}) {
        const auto* c = lib().find(name);
        ASSERT_NE(c, nullptr) << name;
        mayhem::Scenario sc = lib().scenarioFor(*c);
        sc.tickHz = 30;
        const mayhem::Build b = mayhem::popularBuild(lib(), *c);
        for (uint64_t trial = 0; trial < 5; ++trial) {
            const auto tr = mayhem::traceFight(lib(), *c, b, sc, trial);
            int checked = 0;
            for (const auto& e : tr.events) {
                if (e.by >= 0) continue;  // a summon's attack keeps its own timer
                if (e.kind == "attack") {
                    EXPECT_TRUE(onTick(e.t, 30)) << name << " attack lands at " << e.t;
                    EXPECT_TRUE(onTick(e.t - e.amount, 30)) << name << " attack starts at " << e.t - e.amount;
                    ++checked;
                } else if (e.kind == "cast" && e.amount > 0) {
                    EXPECT_TRUE(onTick(e.t, 30)) << name << " cast starts at " << e.t;
                    EXPECT_TRUE(onTick(e.t + e.amount, 30)) << name << " cast ends at " << e.t + e.amount;
                    ++checked;
                }
            }
            EXPECT_GT(checked, 0) << name << " trial " << trial;
        }
    }
}

TEST(Fight, ServerTicksAreDeterministic) {
    const auto* c = lib().find("Jinx");
    mayhem::Scenario sc = lib().scenario;
    sc.tickHz = 30;
    const auto a = mayhem::runTrials(lib(), *c, jinxBuild(), sc, 0, 30);
    const auto b = mayhem::runTrials(lib(), *c, jinxBuild(), sc, 0, 30);
    for (size_t i = 0; i < a.size(); ++i) EXPECT_EQ(a[i].totalDamage, b[i].totalDamage);
}

TEST(Fight, SkillOrderSetsRanksAtTheLevel) {
    // Ahri at level 3 with a Q max: one point in each basic ability, no ultimate (Library::setSkillOrder).
    mayhem::Library l = mayhem::Library::load(MAYHEM_DATA_DIR "/mayhem_rules.json");
    const auto* top = l.find("Ahri");
    ASSERT_NE(top, nullptr);
    double q18 = 0, w18cd = 0;
    for (const auto& a : top->abilities) {
        if (a.slot == 'Q') q18 = mayhem::get(a.hits.front().scaling, "const");
        if (a.slot == 'W') w18cd = a.cooldown;
    }
    ASSERT_TRUE(l.setSkillOrder("Ahri", "QWE", 3));
    const auto* c = l.find("Ahri");
    for (const auto& a : c->abilities) {
        if (a.slot == 'Q') {
            ASSERT_GE(a.hits.front().byRank.size(), 1u);
            EXPECT_DOUBLE_EQ(mayhem::get(a.hits.front().scaling, "const"), mayhem::get(a.hits.front().byRank[0], "const"));
            EXPECT_LT(mayhem::get(a.hits.front().scaling, "const"), q18);
        }
        if (a.slot == 'W') EXPECT_GT(a.cooldown, w18cd);
        if (a.slot == 'R') EXPECT_TRUE(a.placeholder);
    }
    // At level 18 every order ends at the level-18 ranks.
    mayhem::Library m = mayhem::Library::load(MAYHEM_DATA_DIR "/mayhem_rules.json");
    ASSERT_TRUE(m.setSkillOrder("Ahri", "EWQ", 18));
    for (const auto& a : m.find("Ahri")->abilities)
        if (a.slot == 'Q') EXPECT_DOUBLE_EQ(mayhem::get(a.hits.front().scaling, "const"), q18);
    EXPECT_FALSE(m.setSkillOrder("Ahri", "QXE", 11));
}
