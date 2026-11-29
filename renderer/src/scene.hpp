// The fight scene: a simulator trace turned into what the renderer needs at any time t.
// A C++ port of simulator/viewer/replay.js (prepare, worldAt) so the Direct3D 11 app renderer and the
// site's WebAssembly port draw from the same code. Plan: https://claude.ai/artifact/LndvgD5Y1C571Z9LtZ2JDo
// Parity with replay.js is checked by renderer/tests/parity_positions.mjs.
#pragma once

#include <functional>
#include <map>
#include <string>
#include <vector>

#include "json.hpp"

namespace scene {

struct Vec2 { double x = 0, y = 0; };

// One "pos" event: where you (uid -1) and every other unit stand, in game units.
struct Snapshot {
    double t = 0;
    Vec2 me;
    std::map<int, Vec2> others;  // uid -> position (std::map: iteration order is fixed, as the C++ simulator needs)
};

struct Cast { double t = 0, a = 0; std::string slot; };

// Which abilities move their caster: "dash", "blink" or "" (anims.json, else index.json's dash list).
using MoveOf = std::function<std::string(const std::string& champion, const std::string& slot)>;

struct Fight {
    double duration = 0, length = 0, engage = 0, maxHp = 0;
    std::vector<Snapshot> pos;
    std::vector<Cast> casts;
    bool positional = false;
};

// Turns the trace's event list into lookups (replay.js prepare(), the parts that place units).
Fight prepare(const json::Value& trace, const MoveOf& moveOf);

// Where everyone stands at time t, between the recorded snapshots (replay.js worldAt()).
Snapshot worldAt(const Fight& f, double time);

}  // namespace scene
