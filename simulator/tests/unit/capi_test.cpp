// The C interface returns exactly what the command line prints.
#include <gtest/gtest.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "mayhem_capi.h"

namespace {

struct SimRun {
    int code;
    std::string out, err;
};

SimRun run(const std::vector<const char*>& args) {
    MayhemOutput o{};
    const int code = mayhem_run(static_cast<int>(args.size()), args.data(), &o);
    SimRun r{code, std::string(o.out, o.out_len), std::string(o.err, o.err_len)};
    EXPECT_EQ(r.code, o.code);
    mayhem_free_output(&o);
    return r;
}

const char* kRules = MAYHEM_DATA_DIR "/mayhem_rules.json";

}  // namespace

TEST(Capi, Version) { EXPECT_EQ(mayhem_capi_version(), MAYHEM_CAPI_VERSION); }

TEST(Capi, BadArgumentsReturnTwo) {
    const SimRun r = run({"--no-such-flag"});
    EXPECT_EQ(r.code, 2);
    EXPECT_NE(r.err.find("unknown option --no-such-flag"), std::string::npos);
    const SimRun m = run({"--seed"});  // a missing value used to exit the process
    EXPECT_EQ(m.code, 2);
    EXPECT_NE(m.err.find("--seed needs a value"), std::string::npos);
}

TEST(Capi, MissingRulesIsAnError) {
    const SimRun r = run({"--rules", "no/such/rules.json", "--list"});
    EXPECT_EQ(r.code, 1);
    EXPECT_NE(r.err.find("error: cannot open no/such/rules.json"), std::string::npos);
}

TEST(Capi, ListJson) {
    const SimRun r = run({"--rules", kRules, "--list", "--json"});
    ASSERT_EQ(r.code, 0) << r.err;
    EXPECT_EQ(r.out.rfind("{\"champions\": [", 0), 0u);
    EXPECT_NE(r.out.find("\"Jinx\""), std::string::npos);
}

TEST(Capi, SameSeedSameBytesAnyThreadCount) {
    std::vector<const char*> args = {"--rules", kRules, "--champ", "Jinx",
                                     "--items", "berserkers,infinity_edge,botrk,lord_dominiks,runaans,phantom_dancer",
                                     "--augs", "deft,its_critical,mystic_punch,dual_wield",
                                     "--trials", "300", "--seed", "20261017", "--json", "--threads", "1"};
    const SimRun one = run(args);
    ASSERT_EQ(one.code, 0) << one.err;
    args.back() = "4";
    const SimRun four = run(args);
    EXPECT_EQ(one.out, four.out);
    args[13] = "7";  // another seed
    EXPECT_NE(run(args).out, one.out);
}

TEST(Capi, TraceStaysInMemory) {
    const SimRun r = run({"--rules", kRules, "--champ", "Ahri", "--items", "sorcerers,ludens,rabadons", "--trials", "50",
                       "--seed", "3", "--json", "--trace", "mem/ahri-trace.json"});
    ASSERT_EQ(r.code, 0) << r.err;
    char* names = mayhem_written_files();
    EXPECT_EQ(std::string(names), "mem/ahri-trace.json\n");
    mayhem_free(names);
    char* data = nullptr;
    size_t len = 0;
    ASSERT_EQ(mayhem_take_file("./mem/ahri-trace.json", &data, &len), 0);
    const std::string trace(data, len);
    mayhem_free(data);
    EXPECT_EQ(trace.front(), '{');
    EXPECT_NE(trace.find("\"events\""), std::string::npos);
    EXPECT_EQ(mayhem_take_file("mem/ahri-trace.json", &data, &len), -1);  // taken
    std::FILE* f = std::fopen("mem/ahri-trace.json", "r");
    EXPECT_EQ(f, nullptr);  // nothing on disk
    if (f) std::fclose(f);
}

TEST(Capi, DataFromMemory) {
    // The whole data folder as in-memory files under a name that exists nowhere on disk.
    const char* names[] = {"mayhem_rules", "champions", "items", "augments", "augment_pools", "cn_enemy_pool", "combos",
                           "headliners", "onhit_effects", "targetability"};
    for (const char* n : names) {
        const std::string disk = std::string(MAYHEM_DATA_DIR) + "/" + n + ".json";
        std::FILE* f = std::fopen(disk.c_str(), "rb");
        ASSERT_NE(f, nullptr) << disk;
        std::string data;
        char buf[65536];
        size_t got;
        while ((got = std::fread(buf, 1, sizeof buf, f)) > 0) data.append(buf, got);
        std::fclose(f);
        ASSERT_EQ(mayhem_add_file((std::string("vdata/") + n + ".json").c_str(), data.data(), data.size()), 0);
    }
    const std::vector<const char*> tail = {"--champ", "Lux", "--items", "sorcerers,ludens,rabadons", "--trials", "100",
                                           "--seed", "5", "--json"};
    std::vector<const char*> mem = {"--rules", "vdata/mayhem_rules.json"}, disk = {"--rules", kRules};
    mem.insert(mem.end(), tail.begin(), tail.end());
    disk.insert(disk.end(), tail.begin(), tail.end());
    const SimRun a = run(mem);
    mayhem_clear_files();
    const SimRun b = run(disk);
    ASSERT_EQ(a.code, 0) << a.err;
    EXPECT_EQ(a.out, b.out);
    EXPECT_EQ(run(mem).code, 1);  // cleared
}
