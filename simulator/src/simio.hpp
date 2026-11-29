// Where the simulator's output and files go. The command line prints to stdout/stderr and uses the disk.
// The C interface (mayhem_capi.h) captures instead: printed text goes into buffers the caller reads, written
// files (--trace, --trace-dir) are kept in memory, and files the caller added (data blobs) are read before
// the disk. One captured run at a time; worker threads of that run share its buffers.
#pragma once

#include <map>
#include <ostream>
#include <string>

namespace simio {

// Printed output: stdout and stderr, or the capture buffers.
void printf(const char* fmt, ...)
#if defined(__GNUC__)
    __attribute__((format(printf, 1, 2)))
#endif
    ;
void eprintf(const char* fmt, ...)
#if defined(__GNUC__)
    __attribute__((format(printf, 1, 2)))
#endif
    ;
std::ostream& out();  // std::cout, or the capture
std::ostream& err();  // std::cerr, or the capture

// Files: the caller's in-memory files first, then the disk. Writes go to memory while capturing.
bool exists(const std::string& path);
bool readFile(const std::string& path, std::string& data);
bool writeFile(const std::string& path, const std::string& data);

// Thrown instead of std::exit inside a run, so a captured run returns its exit code.
struct Exit {
    int code;
};

// The C interface's side. Paths are compared after normPath ("./data//x.json" is "data/x.json").
std::string normPath(const std::string& path);
void addMemoryFile(const std::string& path, std::string data);
void clearMemoryFiles();
void beginCapture();
// Ends the capture and hands back what it collected (files written during the run included).
void endCapture(std::string& out, std::string& err, std::map<std::string, std::string>& written);

}  // namespace simio
