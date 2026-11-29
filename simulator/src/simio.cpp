#include "simio.hpp"

#include <cstdarg>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <mutex>
#include <sstream>
#include <vector>

namespace simio {

namespace {

struct State {
    std::mutex m;
    bool capturing = false;
    std::ostringstream out, err;
    std::map<std::string, std::string> memory;   // files the caller added
    std::map<std::string, std::string> written;  // files the run wrote (while capturing)
};

State& state() {
    static State s;
    return s;
}

// "./data//x.json" and "data/x.json" name the same memory file.
std::string norm(const std::string& path) {
    std::string p;
    p.reserve(path.size());
    for (char c : path) p += c == '\\' ? '/' : c;
    std::string out;
    size_t i = 0;
    while (i < p.size()) {
        size_t j = p.find('/', i);
        if (j == std::string::npos) j = p.size();
        const std::string part = p.substr(i, j - i);
        if (!part.empty() && part != ".") {
            if (!out.empty() || (!p.empty() && p[0] == '/')) out += '/';
            out += part;
        }
        i = j + 1;
    }
    if (out.empty() && !p.empty() && p[0] == '/') out = "/";
    return out;
}

void vformat(std::string& dst, const char* fmt, va_list ap) {
    va_list copy;
    va_copy(copy, ap);
    char buf[512];
    const int n = std::vsnprintf(buf, sizeof buf, fmt, copy);
    va_end(copy);
    if (n < 0) return;
    if (static_cast<size_t>(n) < sizeof buf) {
        dst.assign(buf, static_cast<size_t>(n));
        return;
    }
    std::vector<char> big(static_cast<size_t>(n) + 1);
    std::vsnprintf(big.data(), big.size(), fmt, ap);
    dst.assign(big.data(), static_cast<size_t>(n));
}

}  // namespace

std::string normPath(const std::string& path) { return norm(path); }

void printf(const char* fmt, ...) {
    State& s = state();
    va_list ap;
    va_start(ap, fmt);
    if (!s.capturing) {
        std::vprintf(fmt, ap);
    } else {
        std::string text;
        vformat(text, fmt, ap);
        std::lock_guard<std::mutex> lock(s.m);
        s.out << text;
    }
    va_end(ap);
}

void eprintf(const char* fmt, ...) {
    State& s = state();
    va_list ap;
    va_start(ap, fmt);
    if (!s.capturing) {
        std::vfprintf(stderr, fmt, ap);
    } else {
        std::string text;
        vformat(text, fmt, ap);
        std::lock_guard<std::mutex> lock(s.m);
        s.err << text;
    }
    va_end(ap);
}

std::ostream& out() {
    State& s = state();
    return s.capturing ? static_cast<std::ostream&>(s.out) : std::cout;
}

std::ostream& err() {
    State& s = state();
    return s.capturing ? static_cast<std::ostream&>(s.err) : std::cerr;
}

bool exists(const std::string& path) {
    State& s = state();
    {
        std::lock_guard<std::mutex> lock(s.m);
        const std::string key = norm(path);
        if (s.memory.count(key) || (s.capturing && s.written.count(key))) return true;
    }
    return std::ifstream(path).good();
}

bool readFile(const std::string& path, std::string& data) {
    State& s = state();
    {
        std::lock_guard<std::mutex> lock(s.m);
        const std::string key = norm(path);
        if (auto it = s.memory.find(key); it != s.memory.end()) {
            data = it->second;
            return true;
        }
        if (s.capturing)
            if (auto it = s.written.find(key); it != s.written.end()) {
                data = it->second;
                return true;
            }
    }
    std::ifstream in(path, std::ios::binary);
    if (!in) return false;
    std::ostringstream ss;
    ss << in.rdbuf();
    data = ss.str();
    return true;
}

bool writeFile(const std::string& path, const std::string& data) {
    State& s = state();
    if (s.capturing) {
        std::lock_guard<std::mutex> lock(s.m);
        s.written[norm(path)] = data;
        return true;
    }
    std::FILE* f = std::fopen(path.c_str(), "wb");
    if (!f) return false;
    const bool ok = std::fwrite(data.data(), 1, data.size(), f) == data.size();
    return std::fclose(f) == 0 && ok;
}

void addMemoryFile(const std::string& path, std::string data) {
    State& s = state();
    std::lock_guard<std::mutex> lock(s.m);
    s.memory[norm(path)] = std::move(data);
}

void clearMemoryFiles() {
    State& s = state();
    std::lock_guard<std::mutex> lock(s.m);
    s.memory.clear();
}

void beginCapture() {
    State& s = state();
    std::lock_guard<std::mutex> lock(s.m);
    s.out.str({});
    s.out.clear();
    s.err.str({});
    s.err.clear();
    s.written.clear();
    s.capturing = true;
}

void endCapture(std::string& out, std::string& err, std::map<std::string, std::string>& written) {
    State& s = state();
    std::lock_guard<std::mutex> lock(s.m);
    s.capturing = false;
    out = s.out.str();
    err = s.err.str();
    written = std::move(s.written);
    s.written.clear();
    s.out.str({});
    s.err.str({});
}

}  // namespace simio
