// JavaScript value semantics the engine's output depends on (expected strings are what node prints).
#include <gtest/gtest.h>

#include <cmath>
#include <limits>

#include "js.hpp"

using namespace deeparam::js;

TEST(JsNumbers, ToStringMatchesEcmascript) {
  EXPECT_EQ(num_str(0), "0");
  EXPECT_EQ(num_str(-0.0), "0");
  EXPECT_EQ(num_str(1), "1");
  EXPECT_EQ(num_str(-12), "-12");
  EXPECT_EQ(num_str(0.1 + 0.2), "0.30000000000000004");
  EXPECT_EQ(num_str(5.220000000000001), "5.220000000000001");
  EXPECT_EQ(num_str(1e21), "1e+21");
  EXPECT_EQ(num_str(123456789012345680000.0), "123456789012345680000");
  EXPECT_EQ(num_str(1e-7), "1e-7");
  EXPECT_EQ(num_str(0.000001), "0.000001");
  EXPECT_EQ(num_str(1.5e-10), "1.5e-10");
  EXPECT_EQ(num_str(2.5e25), "2.5e+25");
  EXPECT_EQ(num_str(std::nan("")), "NaN");
  EXPECT_EQ(num_str(-std::numeric_limits<double>::infinity()), "-Infinity");
  EXPECT_EQ(num_str(0.12), "0.12");
  EXPECT_EQ(num_str(100), "100");
  EXPECT_EQ(num_str(7.22), "7.22");
}

TEST(JsNumbers, RoundAndToFixed) {
  EXPECT_EQ(math_round(2.5), 3);
  EXPECT_EQ(math_round(-2.5), -2);
  EXPECT_EQ(math_round(0.49999999999999994), 0);
  EXPECT_EQ(num_str(math_round(-0.4)), "0");
  EXPECT_EQ(to_fixed(1.25, 1), "1.3");
  EXPECT_EQ(to_fixed(1.35, 1), "1.4");  // 1.35 is 1.350000000000000088... in binary
  EXPECT_EQ(to_fixed(0.5, 0), "1");     // a tie picks the larger n
  EXPECT_EQ(to_fixed(2.5, 0), "3");
  EXPECT_EQ(to_fixed(-0.04, 1), "-0.0");
  EXPECT_EQ(to_fixed(0, 1), "0.0");
  EXPECT_EQ(to_fixed(12.345, 2), "12.35");  // 12.3450000000000006394884621840901672840118408203125
}

TEST(JsJson, StringifyKeyOrderAndUndefined) {
  Val o = Val::obj({{"b", 1}, {"10", 2}, {"a", Val()}, {"2", Val(nullptr)}, {"01", 3}});
  EXPECT_EQ(stringify(o), R"({"2":null,"10":2,"b":1,"01":3})");
  Val a = Val::arr({1, Val(), std::nan(""), "x\"\n"});
  EXPECT_EQ(stringify(a), R"([1,null,null,"x\"\n"])");
  // replacing a value keeps the key's place
  Val m = merge(Val::obj({{"x", 1}, {"y", 2}}), Val::obj({{"x", 3}, {"z", 4}}));
  EXPECT_EQ(stringify(m), R"({"x":3,"y":2,"z":4})");
}

TEST(JsJson, ParseRoundTrip) {
  const std::string s = R"({"a":[1,2.5,-0.125,1e+21,"é😀",true,false,null],"4294967295":1,"3":{}})";
  Val v = parse(s);
  EXPECT_EQ(stringify(v), R"({"3":{},"a":[1,2.5,-0.125,1e+21,"é😀",true,false,null],"4294967295":1})");
  EXPECT_EQ(v.get("a").get(1).num(), 2.5);
  EXPECT_TRUE(v.get("nope").get("deeper").is_undef());
}

TEST(JsSort, StableLikeV8) {
  std::vector<std::pair<int, int>> xs{{1, 0}, {0, 1}, {1, 2}, {0, 3}, {2, 4}};
  sort_by(xs, [](const auto& a, const auto& b) { return double(b.first - a.first); });
  std::vector<int> order;
  for (auto& x : xs) order.push_back(x.second);
  EXPECT_EQ(order, (std::vector<int>{4, 0, 2, 1, 3}));
}
