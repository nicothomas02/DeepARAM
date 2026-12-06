// The true 5v5 engine (runTeam5, README.md "True 5v5"): properties that hold for any lineup.
#include <gtest/gtest.h>

#include <array>
#include <string>
#include <vector>

#include "champ.hpp"

namespace {

const mayhem::Library& lib() {
    static const mayhem::Library l = mayhem::Library::load(MAYHEM_DATA_DIR "/mayhem_rules.json");
    return l;
}

// Nobody runs and fights go on to 60 s: every fight ends with one team down (pure combat, for the bookkeeping checks).
const mayhem::Library& toTheEnd() {
    static const mayhem::Library l = [] {
        mayhem::Library x = lib();
        x.rules.team5FleeHp = 0;
        x.rules.team5Cap = 60;
        return x;
    }();
    return l;
}

std::vector<mayhem::TeamPick> team(std::initializer_list<const char*> names) {
    std::vector<mayhem::TeamPick> out;
    for (const char* n : names) {
        const auto* k = lib().find(n);
        EXPECT_NE(k, nullptr) << n;
        if (k) out.push_back({k, mayhem::popularBuild(lib(), *k)});
    }
    return out;
}

}  // namespace

TEST(Team5, SameFightsSameResult) {
    const auto a = team({"Jinx", "Lulu", "Malphite", "Lux", "Garen"}), b = team({"Ashe", "Braum", "Ahri", "Darius", "Soraka"});
    const auto x = mayhem::runTeam5(lib(), a, b, 20), y = mayhem::runTeam5(lib(), a, b, 20);
    EXPECT_EQ(x.winRate, y.winRate);
    EXPECT_EQ(x.fightLength, y.fightLength);
    for (size_t i = 0; i < x.members.size(); ++i) {
        EXPECT_EQ(x.members[i].summary.meanDps, y.members[i].summary.meanDps);
        EXPECT_EQ(x.members[i].share, y.members[i].share);
    }
}

TEST(Team5, ATraceReplaysTheSameFight) {
    const auto a = team({"Jinx", "Lulu", "Malphite"}), b = team({"Ashe", "Braum", "Ahri", "Darius"});
    std::array<std::vector<mayhem::FightTrace>, 2> tr1, tr2;
    const auto r1 = mayhem::runTeam5(lib(), a, b, 5, &tr1, 3), r2 = mayhem::runTeam5(lib(), a, b, 9, &tr2, 3);
    EXPECT_EQ(r1.traceLength, r2.traceLength);
    EXPECT_EQ(r1.traceWinner, r2.traceWinner);
    for (int s = 0; s < 2; ++s)
        for (size_t i = 0; i < tr1[s].size(); ++i) EXPECT_EQ(tr1[s][i].result.totalDamage, tr2[s][i].result.totalDamage);
}

// Damage one team deals is what the other team's Health and shields take (less what reductions, invulnerability and
// overkill keep off), every kill is a death, and the fight ends with a team down or at the cap (with nobody running).
TEST(Team5, DamageKillsAndTheEnd) {
    const auto a = team({"Jinx", "Lulu", "Malphite", "Lux", "Garen"}), b = team({"Ashe", "Braum", "Ahri", "Darius", "Soraka"});
    for (uint64_t trial = 0; trial < 8; ++trial) {
        std::array<std::vector<mayhem::FightTrace>, 2> tr;
        const auto r = mayhem::runTeam5(toTheEnd(), a, b, 1, &tr, trial);
        EXPECT_LE(r.traceLength, toTheEnd().rules.team5Cap + 1e-9);
        for (int s = 0; s < 2; ++s) {
            double dealt = 0, taken = 0;
            int kills = 0, deaths = 0, up = 0;
            for (const auto& f : tr[s]) dealt += f.result.totalDamage, kills += f.result.kills;
            for (const auto& f : tr[1 - s]) {
                taken += f.result.damageTaken + f.result.shielded;
                deaths += f.result.died ? 1 : 0;
            }
            for (const auto& f : tr[s]) up += f.result.died ? 0 : 1;
            EXPECT_LE(taken, dealt * 1.0001 + 1) << "trial " << trial << " side " << s;
            EXPECT_LE(kills, deaths) << "trial " << trial;
            EXPECT_GE(kills, deaths - 1) << "trial " << trial;  // at most one with nobody to credit (no hit in 10 s)
            if (r.traceWinner == s) { EXPECT_GT(up, 0); }
            if (r.traceWinner == 1 - s) { EXPECT_EQ(up, 0); }
        }
    }
}

// A healer's heals land on its teammates.
TEST(Team5, HealsReachTeammates) {
    const auto foes = team({"Garen", "Darius", "Zed"});
    const auto healed = mayhem::runTeam5(lib(), team({"Lux", "Soraka"}), foes, 60);
    const auto alone = mayhem::runTeam5(lib(), team({"Lux", "Annie"}), foes, 60);
    EXPECT_GT(healed.members[0].summary.healing, alone.members[0].summary.healing + 50);
}

TEST(Team5, UnevenTeams) {
    for (const auto& [mine, theirs] : std::vector<std::pair<std::vector<mayhem::TeamPick>, std::vector<mayhem::TeamPick>>>{
             {team({"Jinx"}), team({"Garen"})},
             {team({"Jinx", "Soraka"}), team({"Garen", "Ashe", "Lux", "Braum", "Darius"})},
             {team({"Jinx", "Soraka", "Lux", "Braum", "Darius"}), team({"Zed"})}}) {
        const auto r = mayhem::runTeam5(lib(), mine, theirs, 10);
        EXPECT_EQ(r.members.size(), mine.size());
        EXPECT_EQ(r.foes.size(), theirs.size());
        EXPECT_GT(r.fightLength, 0);
        EXPECT_LE(r.fightLength, lib().rules.team5Cap);
        double share = 0;
        for (const auto& m : r.members) share += m.share;
        EXPECT_NEAR(share, 1.0, 1e-9);
    }
}
