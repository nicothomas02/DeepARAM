// Prints where everyone stands every 0.1 s of a champion's replay, from the C++ scene core, as JSON.
// Used by tests/parity_positions.mjs to compare against the site's replay.js.
//   scene_dump <replay-data dir> <Champion> [<Champion> ...]
#include <cctype>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <sstream>

#include "scene.hpp"

static std::string slurp(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot read " + path);
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}
static std::string lower(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

int main(int argc, char** argv) {
    if (argc < 3) { std::cerr << "usage: scene_dump <replay-data dir> <Champion>...\n"; return 2; }
    const std::string dir = argv[1];
    const json::Value traces = json::parse(slurp(dir + "/traces.json"));
    const json::Value anims = json::parse(slurp(dir + "/anims.json"));
    const json::Value index = json::parse(slurp(dir + "/index.json"));
    std::map<std::string, const json::Value*> animsBy, indexBy;
    for (const auto& [k, v] : anims.obj) animsBy[lower(k)] = &v;
    for (const auto& c : index["champions"].arr) indexBy[lower(c["id"].asString())] = &c;
    // replay.js moveOf: anims.json where it covers the champion, else index.json's "dash" letters.
    const scene::MoveOf moveOf = [&](const std::string& id, const std::string& slot) -> std::string {
        auto a = animsBy.find(lower(id));
        if (a != animsBy.end()) return (*a->second)[slot]["move"].asString("");
        auto c = indexBy.find(lower(id));
        return c != indexBy.end() && c->second->operator[]("dash").asString().find(slot) != std::string::npos ? "dash" : "";
    };
    std::cout << "{";
    for (int i = 2; i < argc; ++i) {
        const scene::Fight f = scene::prepare(traces[argv[i]], moveOf);
        std::cout << (i > 2 ? "," : "") << "\"" << argv[i] << "\":[";
        if (f.positional) {
            const int steps = static_cast<int>(f.duration * 10);
            for (int s = 0; s <= steps; ++s) {
                const scene::Snapshot w = scene::worldAt(f, s / 10.0);
                char buf[96];
                std::snprintf(buf, sizeof buf, "%s{\"t\":%.1f,\"me\":[%.3f,%.3f],\"m\":{", s ? "," : "", s / 10.0, w.me.x, w.me.y);
                std::cout << buf;
                bool first = true;
                for (const auto& [u, p] : w.others) {
                    std::snprintf(buf, sizeof buf, "%s\"%d\":[%.3f,%.3f]", first ? "" : ",", u, p.x, p.y);
                    std::cout << buf;
                    first = false;
                }
                std::cout << "}}";
            }
        }
        std::cout << "]";
    }
    std::cout << "}\n";
}
