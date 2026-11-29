// Math functions that give the same bits on every platform (glibc, Emscripten's musl, MSVC) and in the
// Rust port (simulator/rust), which calls the `libm` crate (a port of FreeBSD's msun). Each function here
// is a line-by-line copy of that crate's version (libm 0.2.16), so the C++ and Rust simulators can match
// to the last digit. Use these instead of std::log, std::cos, std::acos, std::atan and std::pow.
// sqrt, floor, round and lround are exact everywhere and stay std.
#pragma once

#include <cmath>
#include <limits>
#include <cstdint>
#include <cstring>

namespace detmath {

inline uint64_t bits(double x) { uint64_t u; std::memcpy(&u, &x, sizeof u); return u; }
inline double fromBits(uint64_t u) { double x; std::memcpy(&x, &u, sizeof x); return x; }

// libm::sqrt is the hardware square root (correctly rounded), the same as std::sqrt.
inline double sqrt_(double x) { return std::sqrt(x); }

// FreeBSD e_log.c
inline double log(double x) {
    const double LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10;
    const double LG1 = 6.666666666666735130e-01, LG2 = 3.999999999940941908e-01, LG3 = 2.857142874366239149e-01,
                 LG4 = 2.222219843214978396e-01, LG5 = 1.818357216161805012e-01, LG6 = 1.531383769920937332e-01,
                 LG7 = 1.479819860511658591e-01;
    const double x1p54 = fromBits(0x4350000000000000ULL);
    uint64_t ui = bits(x);
    uint32_t hx = static_cast<uint32_t>(ui >> 32);
    int32_t k = 0;
    if (hx < 0x00100000 || (hx >> 31) != 0) {
        if ((ui << 1) == 0) return -1. / (x * x);
        // log of a negative number: NaN. Spelled out, not (x - x) / 0.0: x86 makes that a negative NaN and
        // WebAssembly a positive one, and MSVC warns about the constant division (C4723).
        if ((hx >> 31) != 0) return std::numeric_limits<double>::quiet_NaN();
        k -= 54;
        x *= x1p54;
        ui = bits(x);
        hx = static_cast<uint32_t>(ui >> 32);
    } else if (hx >= 0x7ff00000) {
        return x;
    } else if (hx == 0x3ff00000 && (ui << 32) == 0) {
        return 0.;
    }
    hx += 0x3ff00000 - 0x3fe6a09e;
    k += static_cast<int32_t>(hx >> 20) - 0x3ff;
    hx = (hx & 0x000fffff) + 0x3fe6a09e;
    ui = (static_cast<uint64_t>(hx) << 32) | (ui & 0xffffffffULL);
    x = fromBits(ui);
    const double f = x - 1.0;
    const double hfsq = 0.5 * f * f;
    const double s = f / (2.0 + f);
    const double z = s * s;
    const double w = z * z;
    const double t1 = w * (LG2 + w * (LG4 + w * LG6));
    const double t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
    const double r = t2 + t1;
    const double dk = static_cast<double>(k);
    return s * (hfsq + r) + dk * LN2_LO - hfsq + f + dk * LN2_HI;
}

namespace detail {
const double PIO2_HI = 1.57079632679489655800e+00, PIO2_LO = 6.12323399573676603587e-17;

inline double acosR(double z) {
    const double PS0 = 1.66666666666666657415e-01, PS1 = -3.25565818622400915405e-01, PS2 = 2.01212532134862925881e-01,
                 PS3 = -4.00555345006794114027e-02, PS4 = 7.91534994289814532176e-04, PS5 = 3.47933107596021167570e-05;
    const double QS1 = -2.40339491173441421878e+00, QS2 = 2.02094576023350569471e+00, QS3 = -6.88283971605453293030e-01,
                 QS4 = 7.70381505559019352791e-02;
    const double p = z * (PS0 + z * (PS1 + z * (PS2 + z * (PS3 + z * (PS4 + z * PS5)))));
    const double q = 1.0 + z * (QS1 + z * (QS2 + z * (QS3 + z * QS4)));
    return p / q;
}

inline double kCos(double x, double y) {
    const double C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05,
                 C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;
    const double z = x * x;
    const double w = z * z;
    const double r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
    const double hz = 0.5 * z;
    const double w2 = 1.0 - hz;
    return w2 + (((1.0 - w2) - hz) + (z * r - x * y));
}

inline double kSin(double x, double y, int iy) {
    const double S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04,
                 S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
    const double z = x * x;
    const double w = z * z;
    const double r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6);
    const double v = z * x;
    if (iy == 0) return x + v * (S1 + z * r);
    return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

struct Rem { int n; double y0, y1; };

const double PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11,
             PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21,
             PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;

inline Rem remMedium(double x, uint32_t ix) {
    const double EPS = 2.2204460492503131e-16;
    const double TO_INT = 1.5 / EPS;
    const double INV_PIO2 = 6.36619772367581382433e-01;
    const double tmp = x * INV_PIO2 + TO_INT;
    const double fn = tmp - TO_INT;
    const int n = static_cast<int>(fn);
    double r = x - fn * PIO2_1;
    double w = fn * PIO2_1T;
    double y0 = r - w;
    const int ey = static_cast<int>(bits(y0) >> 52) & 0x7ff;
    const int ex = static_cast<int>(ix >> 20);
    if (ex - ey > 16) {
        double t = r;
        w = fn * PIO2_2;
        r = t - w;
        w = fn * PIO2_2T - ((t - r) - w);
        y0 = r - w;
        const int ey2 = static_cast<int>(bits(y0) >> 52) & 0x7ff;
        if (ex - ey2 > 49) {
            t = r;
            w = fn * PIO2_3;
            r = t - w;
            w = fn * PIO2_3T - ((t - r) - w);
            y0 = r - w;
        }
    }
    const double y1 = (r - y0) - w;
    return {n, y0, y1};
}

// libm's rem_pio2 for |x| < 2^20 * pi/2 (the simulator's angles are all under 2 pi). Larger |x| never
// happens here; it would need rem_pio2_large, so it returns NaN to show up in tests rather than differ.
inline Rem remPio2(double x) {
    const int sign = static_cast<int>(bits(x) >> 63);
    const uint32_t ix = static_cast<uint32_t>(bits(x) >> 32) & 0x7fffffff;
    if (ix <= 0x400f6a7a) {
        if ((ix & 0xfffff) == 0x921fb) return remMedium(x, ix);
        if (ix <= 0x4002d97c) {
            if (sign == 0) {
                const double z = x - PIO2_1, y0 = z - PIO2_1T;
                return {1, y0, (z - y0) - PIO2_1T};
            }
            const double z = x + PIO2_1, y0 = z + PIO2_1T;
            return {-1, y0, (z - y0) + PIO2_1T};
        }
        if (sign == 0) {
            const double z = x - 2.0 * PIO2_1, y0 = z - 2.0 * PIO2_1T;
            return {2, y0, (z - y0) - 2.0 * PIO2_1T};
        }
        const double z = x + 2.0 * PIO2_1, y0 = z + 2.0 * PIO2_1T;
        return {-2, y0, (z - y0) + 2.0 * PIO2_1T};
    }
    if (ix <= 0x401c463b) {
        if (ix <= 0x4015fdbc) {
            if (ix == 0x4012d97c) return remMedium(x, ix);
            if (sign == 0) {
                const double z = x - 3.0 * PIO2_1, y0 = z - 3.0 * PIO2_1T;
                return {3, y0, (z - y0) - 3.0 * PIO2_1T};
            }
            const double z = x + 3.0 * PIO2_1, y0 = z + 3.0 * PIO2_1T;
            return {-3, y0, (z - y0) + 3.0 * PIO2_1T};
        }
        if (ix == 0x401921fb) return remMedium(x, ix);
        if (sign == 0) {
            const double z = x - 4.0 * PIO2_1, y0 = z - 4.0 * PIO2_1T;
            return {4, y0, (z - y0) - 4.0 * PIO2_1T};
        }
        const double z = x + 4.0 * PIO2_1, y0 = z + 4.0 * PIO2_1T;
        return {-4, y0, (z - y0) + 4.0 * PIO2_1T};
    }
    if (ix < 0x413921fb) return remMedium(x, ix);
    const double nan = fromBits(0x7ff8000000000000ULL);
    return {0, nan, nan};
}
}  // namespace detail

// FreeBSD k_cos.c / s_cos.c
inline double cos(double x) {
    const uint32_t ix = static_cast<uint32_t>(bits(x) >> 32) & 0x7fffffff;
    if (ix <= 0x3fe921fb) {
        if (ix < 0x3e46a09e && static_cast<int32_t>(x) == 0) return 1.0;
        return detail::kCos(x, 0.0);
    }
    if (ix >= 0x7ff00000) return x - x;
    const detail::Rem r = detail::remPio2(x);
    switch (r.n & 3) {
        case 0: return detail::kCos(r.y0, r.y1);
        case 1: return -detail::kSin(r.y0, r.y1, 1);
        case 2: return -detail::kCos(r.y0, r.y1);
        default: return detail::kSin(r.y0, r.y1, 1);
    }
}

// FreeBSD e_acos.c
inline double acos(double x) {
    using detail::PIO2_HI;
    using detail::PIO2_LO;
    const double x1p_120f = fromBits(0x3870000000000000ULL);
    const uint32_t hx = static_cast<uint32_t>(bits(x) >> 32);
    const uint32_t ix = hx & 0x7fffffff;
    if (ix >= 0x3ff00000) {
        const uint32_t lx = static_cast<uint32_t>(bits(x));
        if (((ix - 0x3ff00000) | lx) == 0) {
            if ((hx >> 31) != 0) return 2. * PIO2_HI + x1p_120f;
            return 0.;
        }
        return 0. / (x - x);
    }
    if (ix < 0x3fe00000) {
        if (ix <= 0x3c600000) return PIO2_HI + x1p_120f;
        return PIO2_HI - (x - (PIO2_LO - x * detail::acosR(x * x)));
    }
    if ((hx >> 31) != 0) {
        const double z = (1.0 + x) * 0.5;
        const double s = sqrt_(z);
        const double w = detail::acosR(z) * s - PIO2_LO;
        return 2. * (PIO2_HI - (s + w));
    }
    const double z = (1.0 - x) * 0.5;
    const double s = sqrt_(z);
    const double df = fromBits(bits(s) & 0xffffffff00000000ULL);
    const double c = (z - df * df) / (s + df);
    const double w = detail::acosR(z) * s + c;
    return 2. * (df + w);
}

// FreeBSD s_atan.c
inline double atan(double x) {
    const double ATANHI[4] = {4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01,
                              1.57079632679489655800e+00};
    const double ATANLO[4] = {2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
                              6.12323399573676603587e-17};
    const double AT[11] = {3.33333333333329318027e-01,  -1.99999999998764832476e-01, 1.42857142725034663711e-01,
                           -1.11111104054623557880e-01, 9.09088713343650656196e-02,  -7.69187620504482999495e-02,
                           6.66107313738753120669e-02,  -5.83357013379057348645e-02, 4.97687799461593236017e-02,
                           -3.65315727442169155270e-02, 1.62858201153657823623e-02};
    uint32_t ix = static_cast<uint32_t>(bits(x) >> 32);
    const uint32_t sign = ix >> 31;
    ix &= 0x7fffffff;
    if (ix >= 0x44100000) {
        if (x != x) return x;
        const double z = ATANHI[3] + fromBits(0x03800000ULL);
        return sign != 0 ? -z : z;
    }
    int id;
    if (ix < 0x3fdc0000) {
        if (ix < 0x3e400000) return x;
        id = -1;
    } else {
        x = x < 0 ? -x : x;
        if (ix < 0x3ff30000) {
            if (ix < 0x3fe60000) {
                x = (2. * x - 1.) / (2. + x);
                id = 0;
            } else {
                x = (x - 1.) / (x + 1.);
                id = 1;
            }
        } else if (ix < 0x40038000) {
            x = (x - 1.5) / (1. + 1.5 * x);
            id = 2;
        } else {
            x = -1. / x;
            id = 3;
        }
    }
    const double z = x * x;
    const double w = z * z;
    const double s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
    const double s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
    if (id < 0) return x - x * (s1 + s2);
    const double zz = ATANHI[id] - (x * (s1 + s2) - ATANLO[id] - x);
    return sign != 0 ? -zz : zz;
}

// x to a whole power by repeated multiplication (the simulator's stacking powers: Combo Breaker,
// RISE). Same in Rust (detmath::powi), unlike pow, whose last bit differs between libraries.
inline double powi(double x, int n) {
    double r = 1.0;
    const int m = n < 0 ? -n : n;
    for (int i = 0; i < m; ++i) r *= x;
    return n < 0 ? 1.0 / r : r;
}

}  // namespace detmath
