// Captured output and in-memory files (what the C interface runs on).
#include <gtest/gtest.h>

#include <map>
#include <string>

#include "simio.hpp"

TEST(Simio, NormPath) {
    EXPECT_EQ(simio::normPath("./data//items.json"), "data/items.json");
    EXPECT_EQ(simio::normPath("data\\items.json"), "data/items.json");
    EXPECT_EQ(simio::normPath("/trace.json"), "/trace.json");
}

TEST(Simio, MemoryFilesComeFirst) {
    simio::addMemoryFile("unit-test-dir/a.json", "{\"x\": 1}");
    std::string data;
    ASSERT_TRUE(simio::exists("./unit-test-dir/a.json"));
    ASSERT_TRUE(simio::readFile("unit-test-dir//a.json", data));
    EXPECT_EQ(data, "{\"x\": 1}");
    EXPECT_FALSE(simio::exists("unit-test-dir/missing.json"));
    simio::clearMemoryFiles();
    EXPECT_FALSE(simio::exists("unit-test-dir/a.json"));
}

TEST(Simio, CaptureKeepsOutputAndWrites) {
    simio::beginCapture();
    simio::printf("%d %s", 7, "seven");
    simio::out() << " and more\n";
    simio::eprintf("warn %.1f\n", 1.25);
    simio::err() << "error\n";
    ASSERT_TRUE(simio::writeFile("captured/trace.json", "{}"));
    std::string seen;
    EXPECT_TRUE(simio::readFile("captured/trace.json", seen));  // readable within the run
    std::string out, err;
    std::map<std::string, std::string> written;
    simio::endCapture(out, err, written);
    EXPECT_EQ(out, "7 seven and more\n");
    EXPECT_EQ(err, "warn 1.2\nerror\n");
    ASSERT_EQ(written.size(), 1u);
    EXPECT_EQ(written["captured/trace.json"], "{}");
    EXPECT_FALSE(simio::exists("captured/trace.json"));  // never reached the disk
}

TEST(Simio, LongLinesAreNotCut) {
    simio::beginCapture();
    const std::string big(5000, 'x');
    simio::printf("%s|", big.c_str());
    std::string out, err;
    std::map<std::string, std::string> written;
    simio::endCapture(out, err, written);
    EXPECT_EQ(out.size(), 5001u);
}
