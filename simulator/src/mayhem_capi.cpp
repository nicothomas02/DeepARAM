// The C interface (mayhem_capi.h): mayhem_sim's command line, run with its output captured.
#include "mayhem_capi.h"

#include <cstdlib>
#include <cstring>
#include <exception>
#include <map>
#include <mutex>
#include <string>
#include <vector>

#include "champ.hpp"
#include "simio.hpp"

namespace {

std::mutex& runMutex() {
    static std::mutex m;
    return m;
}

std::map<std::string, std::string>& lastWritten() {
    static std::map<std::string, std::string> files;
    return files;
}

char* dupe(const std::string& s, size_t* len) {
    char* p = static_cast<char*>(std::malloc(s.size() + 1));
    if (!p) return nullptr;
    std::memcpy(p, s.data(), s.size());
    p[s.size()] = '\0';
    if (len) *len = s.size();
    return p;
}

}  // namespace

extern "C" {

int mayhem_capi_version(void) { return MAYHEM_CAPI_VERSION; }

int mayhem_run(int argc, const char* const* argv, MayhemOutput* result) {
    std::lock_guard<std::mutex> lock(runMutex());
    std::vector<std::string> args;
    args.push_back("mayhem_sim");
    for (int i = 0; i < argc; ++i) args.push_back(argv[i] ? argv[i] : "");
    std::vector<char*> ptrs;
    for (auto& a : args) ptrs.push_back(&a[0]);
    ptrs.push_back(nullptr);

    simio::beginCapture();
    int code = 1;
    try {
        code = mayhem::cliMain(static_cast<int>(args.size()), ptrs.data());
    } catch (const simio::Exit& e) {
        code = e.code;
    } catch (const std::exception& e) {
        simio::err() << "error: " << e.what() << "\n";
        code = 1;
    } catch (...) {
        simio::err() << "error: unknown failure\n";
        code = 1;
    }
    std::string out, err;
    simio::endCapture(out, err, lastWritten());
    if (result) {
        result->code = code;
        result->out = dupe(out, &result->out_len);
        result->err = dupe(err, &result->err_len);
    }
    return code;
}

void mayhem_free_output(MayhemOutput* result) {
    if (!result) return;
    std::free(result->out);
    std::free(result->err);
    result->out = result->err = nullptr;
    result->out_len = result->err_len = 0;
}

int mayhem_add_file(const char* path, const char* data, size_t len) {
    if (!path) return -1;
    simio::addMemoryFile(path, data ? std::string(data, len) : std::string());
    return 0;
}

void mayhem_clear_files(void) { simio::clearMemoryFiles(); }

int mayhem_take_file(const char* path, char** data, size_t* len) {
    std::lock_guard<std::mutex> lock(runMutex());
    if (!path) return -1;
    auto& files = lastWritten();
    auto it = files.find(simio::normPath(path));
    if (it == files.end()) return -1;
    if (data) *data = dupe(it->second, len);
    files.erase(it);
    return 0;
}

char* mayhem_written_files(void) {
    std::lock_guard<std::mutex> lock(runMutex());
    std::string names;
    for (const auto& kv : lastWritten()) names += kv.first + "\n";
    return dupe(names, nullptr);
}

void mayhem_free(void* p) { std::free(p); }

}  // extern "C"
