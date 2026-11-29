// detmath gives the same bits on every platform: these pins are what every build (glibc, MSVC, Emscripten,
// Apple clang) must reproduce, and each function stays within one unit in the last place of the true value.
#include <gtest/gtest.h>

#include <cmath>
#include <cstdint>
#include <cstring>

#include "detmath.hpp"
#include "rng.hpp"

namespace {

uint64_t bitsOf(double x) {
    uint64_t u;
    std::memcpy(&u, &x, sizeof u);
    return u;
}

// Distance in units in the last place between two finite doubles of the same sign.
uint64_t ulps(double a, double b) {
    const uint64_t x = bitsOf(a), y = bitsOf(b);
    return x > y ? x - y : y - x;
}

}  // namespace

TEST(Detmath, ExactValues) {
    EXPECT_EQ(detmath::log(1.0), 0.0);
    EXPECT_EQ(detmath::cos(0.0), 1.0);
    EXPECT_EQ(detmath::acos(1.0), 0.0);
    EXPECT_EQ(detmath::atan(0.0), 0.0);
    EXPECT_TRUE(std::isinf(detmath::log(0.0)));
    EXPECT_TRUE(std::isnan(detmath::log(-1.0)));
    EXPECT_TRUE(std::isnan(detmath::acos(1.5)));
}

TEST(Detmath, WithinOneUlpOfTheLibrary) {
    // The platform library is correctly rounded or within 1 ulp too, so the two can differ by at most 2.
    mcrng::Rng r(12345, 0);
    for (int i = 0; i < 200000; ++i) {
        const double u = r.uniform();
        const double x = 1e-6 + u * 50.0;
        ASSERT_LE(ulps(detmath::log(x), std::log(x)), 2u) << "log " << x;
        const double a = (u - 0.5) * 12.0;
        if (std::fabs(std::cos(a)) > 1e-3) {
            ASSERT_LE(ulps(detmath::cos(a), std::cos(a)), 2u) << "cos " << a;
        }
        const double c = u * 2.0 - 1.0;
        ASSERT_LE(ulps(detmath::acos(c), std::acos(c)), 2u) << "acos " << c;
        const double t = (u - 0.5) * 40.0;
        if (t != 0) {
            ASSERT_LE(ulps(detmath::atan(t), std::atan(t)), 2u) << "atan " << t;
        }
    }
}

TEST(Detmath, PinnedBits) {
    // Checksums of 100,000 results each. A platform whose bits differ anywhere fails here.
    mcrng::Rng r(20261129, 1);
    uint64_t hl = 0, hc = 0, ha = 0, ht = 0;
    for (int i = 0; i < 100000; ++i) {
        const double u = r.uniform();
        hl = hl * 1099511628211ULL ^ bitsOf(detmath::log(1e-9 + u * 1e3));
        hc = hc * 1099511628211ULL ^ bitsOf(detmath::cos((u - 0.5) * 13.0));
        ha = ha * 1099511628211ULL ^ bitsOf(detmath::acos(u * 2.0 - 1.0));
        ht = ht * 1099511628211ULL ^ bitsOf(detmath::atan((u - 0.5) * 100.0));
    }
    EXPECT_EQ(hl, 4249075902629022038ULL);
    EXPECT_EQ(hc, 1204602702398154000ULL);
    EXPECT_EQ(ha, 14396763169510094854ULL);
    EXPECT_EQ(ht, 11752535239116379162ULL);
}

TEST(Detmath, Powi) {
    EXPECT_EQ(detmath::powi(0.9, 0), 1.0);
    EXPECT_EQ(detmath::powi(0.9, 1), 0.9);
    EXPECT_EQ(detmath::powi(0.9, 3), 0.9 * 0.9 * 0.9);
    EXPECT_EQ(detmath::powi(2.0, -2), 0.25);
}
