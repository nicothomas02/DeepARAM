/* C interface to the DeepARAM build engine, for the WebAssembly build (the site) and any host that can't use C++.
 * Every string returned is NUL-terminated and freed with deeparam_engine_free_string. */
#ifndef DEEPARAM_ENGINE_CAPI_H
#define DEEPARAM_ENGINE_CAPI_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct DeepEngine DeepEngine;

DeepEngine* deeparam_engine_new(void);
void deeparam_engine_free(DeepEngine* e);
/* 0 on success; -1 on malformed JSON (deeparam_engine_error says why). */
int deeparam_engine_load(DeepEngine* e, const char* name, const char* json, size_t len);
/* JSON result, or NULL on error (deeparam_engine_error says why). */
char* deeparam_engine_call(DeepEngine* e, const char* fn, const char* args_json, size_t len);
/* The last error on this engine ("" when none). Owned by the engine. */
const char* deeparam_engine_error(DeepEngine* e);
void deeparam_engine_free_string(char* s);
const char* deeparam_engine_version(void);

#ifdef __cplusplus
}
#endif

#endif
