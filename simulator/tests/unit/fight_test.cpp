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
    return {{"berserkers", "infinity_edge", "botrk", "lord_dominiks", "runaans", "seryldas"},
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
