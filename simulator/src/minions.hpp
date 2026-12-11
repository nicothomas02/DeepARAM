// Minion waves for the true 5v5 fight (README.md "Minion waves"; thread "Add minion waves to the simulator").
//
// The data is Mayhem's own (data/minions.json, built by tools/build_minions.py from the game files: the Kiwi
// override of the Howling Abyss barracks and the HA minion character records). This header has no knowledge of
// champions: TeamFight owns one MinionField, tells it where the champions are, and the field reports which champion
// each minion attack lands on. Everything here is deterministic (detmath, stable_sort, the caller's Rng), so native
// and WebAssembly runs stay byte-identical.
//
// Coordinates are the 5v5 shared frame (team 0's frame): team 0 stands near x = 0 and its minions march toward +x;
// team 1 stands near x = distance and its minions march toward -x.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <map>
#include <string>
#include <vector>

#include "detmath.hpp"
#include "rng.hpp"

namespace mayhem {

// One stat's growth per minion upgrade: `early` per upgrade up to the barracks' UpgradesBeforeLateGameScaling, then
// `late`, plus `lateGrowth` more for each late upgrade after the first; the total bonus stops at `cap`. The first
// wave is upgrade 1 (no bonus yet). The League wiki's Summoner's Rift formulas read the same fields this way
// (melee armor "0 for upgrades 1-5, then + 0.085*(u-6)/2*(u-5)").
struct MinionGrowth {
    double early = 0, late = 0, lateGrowth = 0, cap = 1e9;
    double bonus(int upgrade, int lateFrom) const {
        double b = 0;
        for (int u = 2; u <= upgrade; ++u) b += u <= lateFrom ? early : late + lateGrowth * (u - lateFrom - 1);
        return std::min(b, cap);
    }
};

struct MinionKind {
    std::string name;
    double hp = 0, damage = 0, armor = 0, mr = 0, moveSpeed = 325, range = 110, attackTime = 1, windup = 0.3;
    double missileSpeed = 0, radius = 48, gold = 0, exp = 0;
    // Empowered by Hand of Baron (minions.json wiki.hand_of_baron.types): bonus range, size share, damage reduction
    // from champions (1 = the by-minute value), from minions, and from area damage; bonus AD and how many times it
    // counts against champions and minions; attack speed multiplier; missile speed; splash radius; bonus move speed
    // near enemy minions.
    struct Baron {
        double range = 0, size = 0, champDr = 0, minionDr = 0, aoeDr = 0, ad = 0, bonusAdMult = 1, asMult = 1, missile = 0;
        double splash = 0, msNear = 0, msNearRange = 0;
    } baron;
    struct Wave { double from = 0; std::vector<int> counts; };
    std::vector<Wave> waves;  // empty: only with an inhibitor down (super minions), never in a fight snapshot
    MinionGrowth hpUp, damageUp, armorUp, mrUp;
    // How many of this kind wave number `wave` (0 = the first) brings when it spawns at game second `at`.
    int count(int wave, double at) const {
        const Wave* w = nullptr;
        for (const auto& x : waves)
            if (at >= x.from) w = &x;
        if (!w || w->counts.empty()) return 0;
        return w->counts[static_cast<size_t>(wave) % w->counts.size()];
    }
};

struct MinionData {
    bool loaded = false;
    double firstWave = 50, waveInterval = 25, spawnGap = 0.8, upgradeInterval = 40;
    int upgradesBeforeLate = 9;
    double msFrom = 360, msEvery = 60, msAmount = 10;
    int msTimes = 12;
    double toChampions = 0.6, acquire = 500, callForHelp = 1000, siegeAuraAs = 0, siegeAuraMs = 0;
    // Hand of Baron (wiki): an unempowered minion within `baronGain` of a holder empowers every allied minion within
    // `baronEmpower` of it; one with no holder within `baronKeep` loses it. Minimum move speed `baronMsShare` of the
    // nearby champions' average, at most `baronMsCap`. Champion damage reduction by game minute (`baronDrMin`/`Val`).
    bool baronLoaded = false;
    double baronGain = 600, baronEmpower = 1450, baronKeep = 1500, baronMsShare = 0.925, baronMsCap = 500;
    std::vector<double> baronDrMin, baronDrVal;
    double baronChampDr(double gameSec) const {
        if (baronDrMin.empty() || baronDrMin.size() != baronDrVal.size()) return 0.0;
        const double m = gameSec / 60.0;
        if (m <= baronDrMin.front()) return baronDrVal.front();
        for (size_t i = 1; i < baronDrMin.size(); ++i)
            if (m <= baronDrMin[i])
                return baronDrVal[i - 1] + (baronDrVal[i] - baronDrVal[i - 1]) * (m - baronDrMin[i - 1]) / (baronDrMin[i] - baronDrMin[i - 1]);
        return baronDrVal.back();
    }
    std::vector<MinionKind> kinds;  // in spawn order
    // data/minion_cs.json (tools/build_minion_cs.py): minions killed a minute in real games, per champion id, and over
    // all players (`csAll`).
    std::map<std::string, double, std::less<>> cs;
    double csAll = 0;

    int upgradeAt(double gameSec) const {
        if (gameSec < firstWave || upgradeInterval <= 0) return 1;
        return 1 + static_cast<int>(std::floor((gameSec - firstWave) / upgradeInterval + 1e-9));
    }
    // Share of the minions spawned up to game second `gameSec` that are large (siege and super minions: the game's
    // "large minion" kills that give bigger kill stacks).
    double largeShare(double gameSec) const {
        double all = 0, large = 0;
        int wave = 0;
        for (double at = firstWave; at <= gameSec && waveInterval > 0; at += waveInterval, ++wave)
            for (const auto& k : kinds) {
                const int n = k.count(wave, at);
                all += n;
                if (k.name == "siege" || k.name == "super") large += n;
            }
        return all > 0 ? large / all : 0.0;
    }
    double moveSpeedAt(double base, double gameSec) const {
        if (gameSec < msFrom || msEvery <= 0) return base;
        const int n = std::min(msTimes, 1 + static_cast<int>(std::floor((gameSec - msFrom) / msEvery + 1e-9)));
        return base + msAmount * n;
    }
};

// One lane minion in a fight.
struct Minion {
    int side = 0, kind = 0;
    double x = 0, y = 0;
    double hp = 0, maxHp = 0, armor = 0, mr = 0, ad = 0, range = 110, attackTime = 1, windup = 0.3, missile = 0;
    double moveSpeed = 325, radius = 48;
    double arriveAt = 0;     // fight second it walks onto the fight (before then it isn't there)
    double nextAttack = 0;   // earliest start of its next attack
    int targetKind = 0;      // 0 none, 1 a minion, 2 a champion
    int target = -1;         // minion index, or champion slot on the other side
    bool alive = true;
    bool baron = false;      // empowered by a nearby allied Hand of Baron holder
    bool here(double t) const { return alive && t >= arriveAt; }
};

// A champion as the minions see it (shared frame).
struct MinionChamp {
    double x = 0, y = 0;
    bool alive = false, targetable = false;
    bool hitAlly = false;  // it damaged a champion of the other side within the call-for-help window
    double radius = 65;
    bool baron = false;    // holds Hand of Baron (augment effect baron_minions)
    double ms = 0;         // its move speed
};

// An attack that will land: a minion hitting a minion or a champion.
struct MinionShot {
    double at = 0;
    int from = -1, targetKind = 0, target = -1, side = 0;
    double damage = 0;  // attack damage before resists (champion hits: the 60% already applied)
    double raw = 0;     // the attack's damage before the 60% against champions (for splash)
    double splash = 0;  // splash radius (empowered siege minion), 0 for none
};

// The champion hit a minion attack lands on, for TeamFight to apply.
struct MinionChampHit {
    double at = 0;
    int side = 0, slot = 0;  // the champion's side and slot
    double damage = 0;
};

class MinionField {
public:
    MinionField() = default;

    // game: the game second the fight starts at; distance: how far apart the teams start; rng: the fight's own.
    // fill: share of the wave left on each side when the fight starts is drawn uniformly in [fillLo, 1].
    void setup(const MinionData& d, double game, double distance, double laneHalf, mcrng::Rng& rng, double fillLo) {
        d_ = &d;
        game_ = game;
        distance_ = distance;
        laneHalf_ = laneHalf;
        m_.clear();
        shots_.clear();
        clock_ = 0;
        if (!d.loaded || game < d.firstWave) return;
        const double mid = 0.5 * distance;
        for (int s = 0; s < 2; ++s) {
            // The wave on the field now: met the enemy wave between the teams, part of it already gone. The last
            // wave to spawn before the fight is the one that is here; the next comes walking in from behind its
            // team, drawn to arrive anywhere in the next wave interval (no data on where waves stand when fights
            // start; uniform is the unbiased guess, to be fit to replay minimap reads).
            const int wave = static_cast<int>(std::floor((game - d.firstWave) / d.waveInterval + 1e-9));
            const double fill = rng.uniform(std::clamp(fillLo, 0.0, 1.0), 1.0);
            spawnWave(s, wave, d.firstWave + wave * d.waveInterval, 0.0, mid, rng, fill);
            const double next = rng.uniform(0.0, d.waveInterval);
            for (int k = 1; k <= 4; ++k)  // enough waves for the longest fight cap
                spawnWave(s, wave + k, d.firstWave + (wave + k) * d.waveInterval, next + (k - 1) * d.waveInterval, mid, rng, 1.0);
        }
    }

    bool active() const { return d_ && !m_.empty(); }
    const std::vector<Minion>& minions() const { return m_; }
    std::vector<Minion>& minions() { return m_; }
    double clock() const { return clock_; }
    static constexpr double kTick = 0.1;  // movement and targeting step (s)
    double nextAt() const {
        double n = clock_ + kTick;
        for (const auto& s : shots_) n = std::min(n, s.at);
        return n;
    }

    // Moves the field on to `t`: minions walk, pick targets (wiki priority), attack; attacks that land on champions
    // come back in `champHits` for the caller to apply (through each champion's own damage reduction and shields).
    void advance(double t, const std::vector<MinionChamp> (&champs)[2], std::vector<MinionChampHit>& champHits) {
        if (!active()) return;
        while (clock_ < t - 1e-9) {
            // Shots in flight land first, in time order.
            double next = std::min(t, clock_ + kTick);
            for (const auto& s : shots_) next = std::min(next, s.at);
            landShots(next, champs, champHits);
            const double dt = next - clock_;
            clock_ = next;
            if (dt > 0) act(dt, champs);
        }
    }

    // A minion of `side` (the side it fights for) takes `dmg` (after resists). Returns true if it died.
    bool hurt(size_t i, double dmg) {
        Minion& m = m_[i];
        if (!m.alive || dmg <= 0) return false;
        m.hp -= dmg;
        if (m.hp > 1e-9) return false;
        m.hp = 0;
        m.alive = false;
        return true;
    }

    // Share of a champion's damage minion i takes: an empowered minion's damage reduction against champions (by
    // game minute) and, for area damage, against area damage.
    double takenFromChampion(size_t i, bool area) const {
        const Minion& m = m_[i];
        if (!m.baron || !d_) return 1.0;
        const auto& b = d_->kinds[static_cast<size_t>(m.kind)].baron;
        const double dr = b.champDr > 0 ? std::clamp(d_->baronChampDr(game_) * b.champDr, 0.0, 1.0) : 0.0;
        return (1.0 - dr) * (area ? 1.0 - b.aoeDr : 1.0);
    }

    // The nearest minion of `side` on a line from (ox,oy) along unit (dx,dy), within `range` and `halfWidth`
    // (plus its own radius). Returns the minion index and its distance along the line, or -1.
    int firstOnLine(int side, double ox, double oy, double dx, double dy, double range, double halfWidth, double t,
                    double* along) const {
        int best = -1;
        double bestA = 1e18;
        for (size_t i = 0; i < m_.size(); ++i) {
            const Minion& m = m_[i];
            if (m.side != side || !m.here(t)) continue;
            const double rx = m.x - ox, ry = m.y - oy;
            const double a = rx * dx + ry * dy;
            if (a < -m.radius || a > range + m.radius) continue;
            if (std::fabs(dx * ry - dy * rx) > halfWidth + m.radius) continue;
            if (a < bestA) { bestA = a; best = static_cast<int>(i); }
        }
        if (along) *along = bestA;
        return best;
    }

    // Minions of `side` within `radius` (plus their own) of (x,y), nearest first.
    std::vector<size_t> near(int side, double x, double y, double radius, double t) const {
        std::vector<std::pair<double, size_t>> f;
        for (size_t i = 0; i < m_.size(); ++i) {
            const Minion& m = m_[i];
            if (m.side != side || !m.here(t)) continue;
            const double d = std::sqrt((m.x - x) * (m.x - x) + (m.y - y) * (m.y - y));
            if (d <= radius + m.radius) f.push_back({d, i});
        }
        std::stable_sort(f.begin(), f.end(), [](const auto& a, const auto& b) { return a.first < b.first; });
        std::vector<size_t> out;
        for (auto& p : f) out.push_back(p.second);
        return out;
    }

private:
    const MinionData* d_ = nullptr;
    double game_ = 0, distance_ = 1300, laneHalf_ = 450, clock_ = 0;
    std::vector<Minion> m_;
    std::vector<MinionShot> shots_;

    // Side s's march direction along x in the shared frame.
    static double dirOf(int s) { return s == 0 ? 1.0 : -1.0; }

    void spawnWave(int s, int wave, double spawnedAt, double arriveAt, double mid, mcrng::Rng& rng, double fill) {
        const MinionData& d = *d_;
        const int up = d.upgradeAt(spawnedAt);
        const double dir = dirOf(s);
        // Where it stands: the wave already here holds the middle (melee in front, ranged behind at range);
        // a wave arriving comes in from behind its team.
        const double front = arriveAt <= 0 ? mid - dir * 60.0 : (s == 0 ? -900.0 : distance_ + 900.0);
        int n = 0;
        for (size_t k = 0; k < d.kinds.size(); ++k) {
            const MinionKind& K = d.kinds[k];
            const int c = K.count(wave, spawnedAt);
            for (int j = 0; j < c; ++j, ++n) {
                if (fill < 1.0 && !rng.chance(fill)) continue;
                Minion m;
                m.side = s;
                m.kind = static_cast<int>(k);
                const double back = K.range >= 300 ? std::min(K.range, 450.0) - 100.0 : 0.0;
                m.x = front - dir * (back + 40.0 * j);
                m.y = std::clamp((j - 0.5 * (c - 1)) * 110.0 + rng.normal(0, 30), -laneHalf_, laneHalf_);
                m.maxHp = m.hp = K.hp + K.hpUp.bonus(up, d.upgradesBeforeLate);
                m.ad = K.damage + K.damageUp.bonus(up, d.upgradesBeforeLate);
                m.armor = K.armor + K.armorUp.bonus(up, d.upgradesBeforeLate);
                m.mr = K.mr + K.mrUp.bonus(up, d.upgradesBeforeLate);
                m.range = K.range;
                m.attackTime = K.attackTime > 0 ? K.attackTime : 1.0;
                m.windup = K.windup;
                m.missile = K.missileSpeed;
                m.radius = K.radius;
                m.moveSpeed = d.moveSpeedAt(K.moveSpeed, spawnedAt);
                m.arriveAt = std::max(0.0, arriveAt) + d.spawnGap * n;
                m.nextAttack = m.arriveAt + rng.uniform(0.0, m.attackTime);  // not all in step
                m_.push_back(m);
            }
        }
    }

    // Hand of Baron empowerment changes a minion's range, size, missile and attack time (AD and damage reduction are
    // read where they act).
    void setBaron(Minion& m, bool on) {
        if (m.baron == on) return;
        const MinionKind& K = d_->kinds[static_cast<size_t>(m.kind)];
        m.baron = on;
        m.range = K.range + (on ? K.baron.range : 0.0);
        m.radius = K.radius * (on ? 1.0 + K.baron.size : 1.0);
        m.missile = on && K.baron.missile > 0 ? K.baron.missile : K.missileSpeed;
        const double at = K.attackTime > 0 ? K.attackTime : 1.0;
        m.attackTime = on && K.baron.asMult > 0 ? at / K.baron.asMult : at;
    }

    // Wiki: an unempowered minion within baronGain of a holder makes every allied minion within baronEmpower of that
    // holder empowered; a minion with no holder within baronKeep loses it.
    void baronUpdate(double t, const std::vector<MinionChamp> (&champs)[2]) {
        const MinionData& d = *d_;
        for (int s = 0; s < 2; ++s) {
            bool any = false;
            for (const auto& c : champs[s]) any = any || (c.alive && c.baron);
            for (const auto& c : champs[s]) {
                if (!c.alive || !c.baron) continue;
                bool gain = false;
                for (const auto& m : m_)
                    if (m.side == s && m.here(t) && !m.baron && dist(m, c.x, c.y) <= d.baronGain) { gain = true; break; }
                if (!gain) continue;
                for (auto& m : m_)
                    if (m.side == s && m.here(t) && dist(m, c.x, c.y) <= d.baronEmpower) setBaron(m, true);
            }
            for (auto& m : m_) {
                if (m.side != s || !m.baron) continue;
                bool keep = false;
                if (any)
                    for (const auto& c : champs[s])
                        if (c.alive && c.baron && dist(m, c.x, c.y) <= d.baronKeep) { keep = true; break; }
                if (!keep) setBaron(m, false);
            }
        }
    }

    double dist(const Minion& m, double x, double y) const {
        return std::sqrt((m.x - x) * (m.x - x) + (m.y - y) * (m.y - y));
    }

    // Wiki "Minion" priority: an enemy champion attacking an allied champion (call for help, 1000), else the
    // closest enemy minion, else the closest enemy champion (acquisition 500). A minion keeps its target until the
    // target falls or a higher-priority one appears.
    void retarget(size_t i, double t, const std::vector<MinionChamp> (&champs)[2]) {
        Minion& m = m_[i];
        const MinionData& d = *d_;
        const auto& foes = champs[1 - m.side];
        int bestKind = 0, best = -1, bestRank = 99;
        double bestD = 1e18;
        for (size_t c = 0; c < foes.size(); ++c) {
            const MinionChamp& f = foes[c];
            if (!f.alive || !f.targetable || !f.hitAlly) continue;
            const double dd = std::sqrt((m.x - f.x) * (m.x - f.x) + (m.y - f.y) * (m.y - f.y));
            if (dd <= d.callForHelp && (bestRank > 1 || dd < bestD)) { bestRank = 1; bestKind = 2; best = static_cast<int>(c); bestD = dd; }
        }
        if (bestRank > 1)
            for (size_t j = 0; j < m_.size(); ++j) {
                const Minion& o = m_[j];
                if (o.side == m.side || !o.here(t)) continue;
                const double dd = dist(m, o.x, o.y);
                if (dd <= d.acquire + m.range && dd < bestD) { bestRank = 2; bestKind = 1; best = static_cast<int>(j); bestD = dd; }
            }
        if (bestRank > 2)
            for (size_t c = 0; c < foes.size(); ++c) {
                const MinionChamp& f = foes[c];
                if (!f.alive || !f.targetable) continue;
                const double dd = std::sqrt((m.x - f.x) * (m.x - f.x) + (m.y - f.y) * (m.y - f.y));
                if (dd <= d.acquire && dd < bestD) { bestRank = 3; bestKind = 2; best = static_cast<int>(c); bestD = dd; }
            }
        // Wiki: it switches only to a target of higher priority (or when its own falls).
        const bool ok = valid(m, t, champs);
        const int curRank = !ok ? 99 : m.targetKind == 1 ? 2 : champs[1 - m.side][static_cast<size_t>(m.target)].hitAlly ? 1 : 3;
        if (best >= 0 && bestRank < curRank) {
            m.targetKind = bestKind;
            m.target = best;
        } else if (!ok) {
            m.targetKind = 0;
            m.target = -1;
        }
    }

    bool valid(const Minion& m, double t, const std::vector<MinionChamp> (&champs)[2]) const {
        if (m.targetKind == 1) return m.target >= 0 && m_[static_cast<size_t>(m.target)].here(t);
        if (m.targetKind == 2) {
            const auto& foes = champs[1 - m.side];
            if (m.target < 0 || static_cast<size_t>(m.target) >= foes.size()) return false;
            const MinionChamp& f = foes[static_cast<size_t>(m.target)];
            return f.alive && f.targetable;
        }
        return false;
    }

    void act(double dt, const std::vector<MinionChamp> (&champs)[2]) {
        const double t = clock_;
        if (d_->baronLoaded) baronUpdate(t, champs);
        for (size_t i = 0; i < m_.size(); ++i) {
            if (!m_[i].here(t)) continue;
            retarget(i, t, champs);
            Minion& m = m_[i];
            double tx = 0, ty = 0, tr = 0;
            if (m.targetKind == 1) {
                const Minion& o = m_[static_cast<size_t>(m.target)];
                tx = o.x; ty = o.y; tr = o.radius;
            } else if (m.targetKind == 2) {
                const MinionChamp& f = champs[1 - m.side][static_cast<size_t>(m.target)];
                tx = f.x; ty = f.y; tr = f.radius;
            }
            // Siege minions' Mayhem aura: nearby allied minions attack and move faster (wiki ARAM: Mayhem).
            double asMult = 1.0, msMult = 1.0;
            if (d_->siegeAuraAs > 0 || d_->siegeAuraMs > 0)
                for (const auto& o : m_)
                    if (&o != &m && o.side == m.side && o.here(t) && d_->kinds[static_cast<size_t>(o.kind)].name == "siege" && dist(m, o.x, o.y) <= 1000) {
                        asMult = 1.0 + d_->siegeAuraAs;
                        msMult = 1.0 + d_->siegeAuraMs;
                        break;
                    }
            double speed = m.moveSpeed * msMult;
            if (m.baron) {
                // Empowered: bonus move speed near enemy minions (melee, super), and at least 92.5% of the nearby
                // allied champions' average move speed (at most 500; wiki).
                const auto& b = d_->kinds[static_cast<size_t>(m.kind)].baron;
                if (b.msNear > 0)
                    for (const auto& o : m_)
                        if (o.side != m.side && o.here(t) && dist(m, o.x, o.y) <= b.msNearRange) { speed *= 1.0 + b.msNear; break; }
                double sum = 0, n = 0;
                for (const auto& c : champs[m.side])
                    if (c.alive && dist(m, c.x, c.y) <= d_->baronKeep) sum += c.ms, n += 1;
                if (n > 0) speed = std::max(speed, std::min(d_->baronMsCap, d_->baronMsShare * sum / n));
            }
            if (m.targetKind == 0) {  // nothing in reach: march on
                m.x += dirOf(m.side) * speed * dt;
                continue;
            }
            const double dd = dist(m, tx, ty);
            const double reach = m.range + m.radius + tr;
            if (dd > reach) {
                const double step = std::min(speed * dt, dd - reach + 1.0);
                m.x += (tx - m.x) / dd * step;
                m.y = std::clamp(m.y + (ty - m.y) / dd * step, -laneHalf_, laneHalf_);
                continue;
            }
            if (t < m.nextAttack) continue;
            const double period = m.attackTime / asMult;
            m.nextAttack = t + period;
            MinionShot s;
            s.from = static_cast<int>(i);
            s.side = m.side;
            s.targetKind = m.targetKind;
            s.target = m.target;
            double ad = m.ad;
            if (m.baron) {
                const auto& b = d_->kinds[static_cast<size_t>(m.kind)].baron;
                ad += b.ad * b.bonusAdMult;  // siege: base AD + 200% bonus AD against champions and minions
                s.splash = b.splash;
            }
            s.raw = ad;
            s.damage = m.targetKind == 2 ? ad * d_->toChampions : ad;
            s.at = t + m.windup / asMult + (m.missile > 0 ? dd / m.missile : 0.0);
            shots_.push_back(s);
        }
    }

    // Damage another minion takes from a minion's attack: an empowered minion's reduction against minions, and
    // against area damage for splash.
    double fromMinion(const Minion& o, double dmg, bool area) const {
        if (!o.baron) return dmg;
        const auto& b = d_->kinds[static_cast<size_t>(o.kind)].baron;
        return dmg * (1.0 - b.minionDr) * (area ? 1.0 - b.aoeDr : 1.0);
    }

    void landShots(double upTo, const std::vector<MinionChamp> (&champs)[2], std::vector<MinionChampHit>& champHits) {
        if (shots_.empty()) return;
        std::stable_sort(shots_.begin(), shots_.end(), [](const MinionShot& a, const MinionShot& b) { return a.at < b.at; });
        size_t k = 0;
        for (; k < shots_.size() && shots_[k].at <= upTo + 1e-12; ++k) {
            const MinionShot& s = shots_[k];
            const Minion& from = m_[static_cast<size_t>(s.from)];
            if (!from.alive && from.missile <= 0) continue;  // a melee swing dies with its minion; a missile flies on
            double cx = 0, cy = 0;
            if (s.targetKind == 1) {
                Minion& o = m_[static_cast<size_t>(s.target)];
                if (!o.alive) continue;
                cx = o.x; cy = o.y;
                hurt(static_cast<size_t>(s.target), fromMinion(o, s.damage, false) * 100.0 / (100.0 + std::max(0.0, o.armor)));
            } else if (s.targetKind == 2) {
                champHits.push_back({s.at, 1 - s.side, s.target, s.damage});
                const auto& foes = champs[1 - s.side];
                if (static_cast<size_t>(s.target) < foes.size()) { cx = foes[static_cast<size_t>(s.target)].x; cy = foes[static_cast<size_t>(s.target)].y; }
            }
            if (s.splash > 0 && s.targetKind != 0) {
                // Empowered siege minion: the attack splashes on every other enemy around the target (wiki: 200 units,
                // center to center ASSUMED).
                for (size_t j = 0; j < m_.size(); ++j) {
                    Minion& o = m_[j];
                    if (o.side == s.side || !o.alive || o.arriveAt > s.at || (s.targetKind == 1 && static_cast<int>(j) == s.target)) continue;
                    if (dist(o, cx, cy) <= s.splash) hurt(j, fromMinion(o, s.raw, true) * 100.0 / (100.0 + std::max(0.0, o.armor)));
                }
                const auto& foes = champs[1 - s.side];
                for (size_t c = 0; c < foes.size(); ++c) {
                    if (!foes[c].alive || !foes[c].targetable || (s.targetKind == 2 && static_cast<int>(c) == s.target)) continue;
                    if (std::hypot(foes[c].x - cx, foes[c].y - cy) <= s.splash)
                        champHits.push_back({s.at, 1 - s.side, static_cast<int>(c), s.raw * d_->toChampions});
                }
            }
        }
        shots_.erase(shots_.begin(), shots_.begin() + static_cast<std::ptrdiff_t>(k));
    }
};

}  // namespace mayhem
