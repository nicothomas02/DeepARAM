// The simulator's random numbers: the same stream for the same seed on every platform.
#include <gtest/gtest.h>

#include <cstdint>
#include <set>

#include "rng.hpp"

TEST(Rng, SameSeedSameStream) {
    mcrng::Rng a(42, 3), b(42, 3);
    for (int i = 0; i < 1000; ++i) ASSERT_EQ(a.next(), b.next());
}

TEST(Rng, StreamsDiffer) {
    mcrng::Rng a(42, 1), b(42, 2);
    int same = 0;
    for (int i = 0; i < 100; ++i) same += a.next() == b.next();
    EXPECT_EQ(same, 0);
}

TEST(Rng, PinnedFirstDraws) {
    // xoshiro256** seeded by splitmix64: pinned so a change to either shows up as every fight changing.
    mcrng::Rng r(20261017, 0);
    EXPECT_EQ(r.next(), 12652626426949578000ULL);
    EXPECT_EQ(r.next(), 14468208031028153369ULL);
}

TEST(Rng, UniformInUnitInterval) {
    mcrng::Rng r(7, 0);
    double lo = 1, hi = 0, sum = 0;
    for (int i = 0; i < 100000; ++i) {
        const double u = r.uniform();
        ASSERT_GE(u, 0.0);
        ASSERT_LT(u, 1.0);
        lo = std::min(lo, u);
        hi = std::max(hi, u);
        sum += u;
    }
    EXPECT_NEAR(sum / 100000, 0.5, 0.01);
    EXPECT_LT(lo, 0.001);
    EXPECT_GT(hi, 0.999);
}

TEST(Rng, NormalAndExponentialMoments) {
    mcrng::Rng r(9, 0);
    double s = 0, s2 = 0, e = 0;
    const int n = 200000;
    for (int i = 0; i < n; ++i) {
        const double x = r.normal(10, 2);
        s += x;
        s2 += x * x;
        e += r.exponential(0.5);
    }
    const double mean = s / n, var = s2 / n - mean * mean;
    EXPECT_NEAR(mean, 10, 0.02);
    EXPECT_NEAR(var, 4, 0.05);
    EXPECT_NEAR(e / n, 2, 0.02);
}

TEST(Rng, PickCoversRange) {
    mcrng::Rng r(1, 0);
    std::set<size_t> seen;
    for (int i = 0; i < 1000; ++i) seen.insert(r.pick(5));
    EXPECT_EQ(seen.size(), 5u);
    EXPECT_EQ(*seen.rbegin(), 4u);
}
