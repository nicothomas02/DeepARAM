#include "scene.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace scene {

namespace {
double hyp(double dx, double dy) { return std::sqrt(dx * dx + dy * dy); }
}  // namespace

Fight prepare(const json::Value& tr, const MoveOf& moveOf) {
    Fight f;
    const json::Value& ev = tr["events"];
    double endT = 0;
    bool hasEnd = false;
    for (const auto& e : ev.arr)
        if (e["k"].asString() == "end") { endT = e["t"].asNumber(); hasEnd = true; break; }
    f.length = tr["fight"]["duration"].asNumber();
    f.duration = std::max(f.length, hasEnd ? endT : 0.0);
    f.engage = tr["fight"]["engage_at"].asNumber();
    f.maxHp = tr["fight"]["max_hp"].asNumber();
    for (const auto& e : ev.arr) {
        const std::string k = e["k"].asString();
        if (k == "cast") {
            f.casts.push_back({e["t"].asNumber(), e["a"].asNumber(0), e["s"].asString()});
        } else if (k == "pos") {
            // uid, x, y triples; uid -1 is you.
            Snapshot s;
            s.t = e["t"].asNumber();
            bool me = false;
            const auto& p = e["p"].arr;
            for (size_t i = 0; i + 2 < p.size(); i += 3) {
                const int u = static_cast<int>(p[i].asNumber());
                const Vec2 v{p[i + 1].asNumber(), p[i + 2].asNumber()};
                if (u == -1) { s.me = v; me = true; }
                else s.others[u] = v;
            }
            if (me) f.pos.push_back(std::move(s));
        }
    }
    // A dash is recorded as two snapshots at the same moment; spread it over the time a 1500 u/s dash
    // takes (but before the next snapshot), so the model travels instead of teleporting. Blinks stay instant.
    const std::string me = tr["champion"].asString();
    auto blinkAt = [&](double t) {
        for (const auto& c : f.casts)
            if (std::fabs(c.t + c.a - t) < 0.15 && moveOf(me, c.slot) == "blink") return true;
        return false;
    };
    for (size_t i = 1; i < f.pos.size(); ++i) {
        const Snapshot& a = f.pos[i - 1];
        Snapshot& b = f.pos[i];
        const Snapshot* next = i + 1 < f.pos.size() ? &f.pos[i + 1] : nullptr;
        const double dMe = hyp(b.me.x - a.me.x, b.me.y - a.me.y);
        double d = 0;
        for (const auto& [u, p] : b.others) {
            auto q = a.others.find(u);
            if (q != a.others.end()) d = std::max(d, hyp(p.x - q->second.x, p.y - q->second.y));
        }
        const double gap = b.t - a.t;
        if (dMe > d && blinkAt(b.t)) continue;
        d = std::max(d, dMe);
        if (gap >= 0.02 && d / gap <= 2000) continue;
        const double want = std::min(a.t + d / 1500, next ? next->t - 0.01 : std::numeric_limits<double>::infinity());
        if (want > b.t) b.t = want;
    }
    f.positional = f.pos.size() > 1;
    return f;
}

Snapshot worldAt(const Fight& f, double time) {
    const auto& P = f.pos;
    if (P.empty()) return {};
    size_t lo = 0, hi = P.size() - 1;
    if (time <= P[0].t) return P[0];
    if (time >= P[hi].t) return P[hi];
    while (hi - lo > 1) {
        const size_t mid = (lo + hi) >> 1;
        if (P[mid].t <= time) lo = mid; else hi = mid;
    }
    const Snapshot& a = P[lo];
    const Snapshot& b = P[hi];
    const double k = (time - a.t) / std::max(1e-6, b.t - a.t);
    auto mix = [k](Vec2 p, const Vec2* q) { return q ? Vec2{p.x + (q->x - p.x) * k, p.y + (q->y - p.y) * k} : p; };
    Snapshot w;
    w.t = time;
    w.me = mix(a.me, &b.me);
    for (const auto& [u, p] : a.others) {
        auto q = b.others.find(u);
        w.others[u] = mix(p, q == b.others.end() ? nullptr : &q->second);
    }
    // A unit that appears in the next snapshot stands where it will be (not at your feet).
    for (const auto& [u, p] : b.others) w.others.emplace(u, p);
    return w;
}

}  // namespace scene
