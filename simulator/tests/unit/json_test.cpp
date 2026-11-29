// The data files' JSON reader.
#include <gtest/gtest.h>

#include <stdexcept>

#include "json.hpp"

TEST(Json, Basics) {
    const json::Value v = json::parse(R"({"b": [1, 2.5, -3e2, true, null, "xé"], "a": {"k": 0.1}})");
    ASSERT_TRUE(v.isObject());
    EXPECT_EQ(v["b"].size(), 6u);
    EXPECT_EQ(v["b"][2].num, -300.0);
    EXPECT_EQ(v["a"]["k"].num, 0.1);
    EXPECT_EQ(v["b"][5].str, "x\xc3\xa9");
    EXPECT_TRUE(v["b"][4].isNull());
    EXPECT_TRUE(v["missing"]["deeper"].isNull());
    EXPECT_EQ(v.obj.begin()->first, "a");  // keys sorted
}

TEST(Json, Fallbacks) {
    const json::Value v = json::parse(R"({"n": 3, "s": "x"})");
    EXPECT_EQ(v["n"].asNumber(7), 3);
    EXPECT_EQ(v["s"].asNumber(7), 7);
    EXPECT_EQ(v["s"].asString("y"), "x");
    EXPECT_EQ(v["n"].asString("y"), "y");
}

TEST(Json, LaterDuplicateKeyWins) {
    EXPECT_EQ(json::parse(R"({"k": 1, "k": 2})")["k"].num, 2);
}

TEST(Json, Errors) {
    EXPECT_THROW(json::parse("{"), std::runtime_error);
    EXPECT_THROW(json::parse("[1,]"), std::runtime_error);
    EXPECT_THROW(json::parse("{\"a\": 1} x"), std::runtime_error);
    EXPECT_THROW(json::parse("\"unterminated"), std::runtime_error);
}
