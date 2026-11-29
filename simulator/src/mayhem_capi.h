/* C interface to the ARAM Mayhem simulator (simulator/src), for programs that link it natively: the PC app
 * (Tauri, through build.rs), the native 3D viewer and tests. It runs the same code as the mayhem_sim command
 * line and the site's WebAssembly build, so all three give the same bytes for the same arguments and seed.
 *
 * A run takes mayhem_sim's arguments and returns what the command line would print. Nothing touches the disk
 * unless asked: files added with mayhem_add_file are read before the disk (a data folder can live entirely
 * in memory), and files a run writes (--trace, --trace-dir) are kept for mayhem_take_file.
 *
 * Runs are serialized: a second call waits for the first. Inside a run the simulator still uses all cores
 * (--threads). Every pointer this interface returns is freed with mayhem_free. */
#ifndef MAYHEM_CAPI_H
#define MAYHEM_CAPI_H

#include <stddef.h>

#if defined(_WIN32) && defined(MAYHEM_SHARED)
#if defined(MAYHEM_BUILDING)
#define MAYHEM_API __declspec(dllexport)
#else
#define MAYHEM_API __declspec(dllimport)
#endif
#elif defined(MAYHEM_SHARED)
#define MAYHEM_API __attribute__((visibility("default")))
#else
#define MAYHEM_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Bumped when a function changes; new functions keep the number. */
#define MAYHEM_CAPI_VERSION 1

typedef struct MayhemOutput {
    int code;       /* the command line's exit code: 0 ok, 1 error, 2 bad arguments */
    char* out;      /* what it printed to stdout (NUL-terminated) */
    size_t out_len; /* bytes in out, not counting the NUL */
    char* err;      /* what it printed to stderr (NUL-terminated) */
    size_t err_len;
} MayhemOutput;

MAYHEM_API int mayhem_capi_version(void);

/* Runs mayhem_sim with these arguments (argv[0] is the first option, not a program name), e.g.
 * {"--champ", "Ahri", "--json", "--rules", "data/mayhem_rules.json"}. Fills *result and returns its code.
 * Free result->out and result->err with mayhem_free (or call mayhem_free_output). */
MAYHEM_API int mayhem_run(int argc, const char* const* argv, MayhemOutput* result);
MAYHEM_API void mayhem_free_output(MayhemOutput* result);

/* An in-memory file at path (relative paths as the run will name them, e.g. "data/items.json").
 * Replaces an earlier one with the same path. Returns 0. */
MAYHEM_API int mayhem_add_file(const char* path, const char* data, size_t len);
MAYHEM_API void mayhem_clear_files(void);

/* A file the last run wrote (--trace PATH, or a trace in --trace-dir). Moves it to the caller: *data is
 * NUL-terminated, *len excludes the NUL. Returns 0, or -1 when the last run wrote no such file. */
MAYHEM_API int mayhem_take_file(const char* path, char** data, size_t* len);
/* The paths of the files the last run wrote and nobody took yet, one per line. */
MAYHEM_API char* mayhem_written_files(void);

MAYHEM_API void mayhem_free(void* p);

#ifdef __cplusplus
}
#endif

#endif
