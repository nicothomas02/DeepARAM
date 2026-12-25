# DeepARAM build engine in C++ (stage E of the native rebuild; Nico 2026-11-29 "C++ for both"): the port of
# web/src/lib/engine/build-engine.ts and web/src/lib/team-fit-score.ts. The overlay and app link it natively; the site
# runs the same code as WebAssembly. Its answers must equal the TypeScript engine's byte for byte (tools/golden.mjs).
#
#   cmake -S apps/native/engine -B build/engine -DCMAKE_BUILD_TYPE=Release && cmake --build build/engine -j
#   ctest --test-dir build/engine --output-on-failure
#   emcmake cmake -S apps/native/engine -B build/engine-wasm && cmake --build build/engine-wasm   (deeparam_engine.js)
#
# Targets: deeparam_engine (static library, include/deeparam/engine.h and engine_capi.h), engine_cli (replays golden
# calls), deeparam_engine_unit (GoogleTest).
cmake_minimum_required(VERSION 3.20)
project(deeparam_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

get_directory_property(ENGINE_HAS_PARENT PARENT_DIRECTORY)
if(ENGINE_HAS_PARENT)
  set(ENGINE_TOP OFF)
else()
  set(ENGINE_TOP ON)
endif()
option(DEEPARAM_ENGINE_TESTS "Build the engine's GoogleTest suite" ${ENGINE_TOP})

set(ENGINE_REPO ${CMAKE_CURRENT_SOURCE_DIR}/../../..)
set(ENGINE_WEB_DATA ${ENGINE_REPO}/web/src/data)

# Same math everywhere (as the simulator): no FMA contraction, no fast-math, so native and WebAssembly agree.
add_library(deeparam_engine_flags INTERFACE)
if(MSVC)
  target_compile_options(deeparam_engine_flags INTERFACE /fp:precise /W3 /utf-8 /EHsc /bigobj /permissive-)
  target_compile_definitions(deeparam_engine_flags INTERFACE _CRT_SECURE_NO_WARNINGS)
else()
  target_compile_options(deeparam_engine_flags INTERFACE -ffp-contract=off -Wall -Wextra)
endif()
if(EMSCRIPTEN)
  target_compile_options(deeparam_engine_flags INTERFACE -fexceptions)
endif()

# The data files the TypeScript engine imports (build-engine.ts's JSON imports), plus the RULES table.
set(ENGINE_DATA
  ${ENGINE_WEB_DATA}/augment-items.json
  ${ENGINE_WEB_DATA}/augment-item-shift.json
  ${ENGINE_WEB_DATA}/augment-type-switch.json
  ${ENGINE_WEB_DATA}/augment-converters.json
  ${ENGINE_WEB_DATA}/augment-lean-in.json
  ${ENGINE_WEB_DATA}/upgrade-timing.json
  ${ENGINE_WEB_DATA}/converter-timing.json
  ${ENGINE_WEB_DATA}/converter-flips.json
  ${ENGINE_WEB_DATA}/sim-kit-short.json
  ${ENGINE_WEB_DATA}/augment-opens.json
  ${ENGINE_WEB_DATA}/converter-beats.json
  ${ENGINE_WEB_DATA}/style-aug-shift.json
  ${ENGINE_WEB_DATA}/headliner-anvils.json
  ${ENGINE_WEB_DATA}/augment-round-lift.json
  ${ENGINE_WEB_DATA}/holder-style.json
  ${ENGINE_WEB_DATA}/holder-items.json
  ${ENGINE_WEB_DATA}/holder-options.json
  ${ENGINE_WEB_DATA}/holder-opens.json
  ${ENGINE_WEB_DATA}/augment-rounds.json
  ${ENGINE_WEB_DATA}/grit-stacks.json
  ${ENGINE_WEB_DATA}/crit-overcap.json
  ${ENGINE_WEB_DATA}/crit-fourth.json
  ${ENGINE_WEB_DATA}/kit-lists.json
  ${ENGINE_WEB_DATA}/masterwork-value.json
  ${ENGINE_WEB_DATA}/stat-skills.json
  ${ENGINE_WEB_DATA}/breakpoints.json
  ${ENGINE_WEB_DATA}/pen-breakpoints.json
  ${ENGINE_WEB_DATA}/enemy-fight-stats.json
  ${ENGINE_WEB_DATA}/boots-tradeoff.json
  ${ENGINE_WEB_DATA}/part-ranks.json
  ${ENGINE_WEB_DATA}/elixir-values.json
  ${ENGINE_WEB_DATA}/heal-profile.json
  ${ENGINE_WEB_DATA}/heal-augments.json
  ${ENGINE_WEB_DATA}/cc-profile.json
  ${ENGINE_WEB_DATA}/shield-profile.json
  ${ENGINE_WEB_DATA}/dctc-strength.json
  ${ENGINE_WEB_DATA}/item-buy-slot.json
  ${ENGINE_WEB_DATA}/core-strictness.json
  ${ENGINE_WEB_DATA}/item-real-lead.json
  ${ENGINE_WEB_DATA}/augment-item-points.json
  ${ENGINE_WEB_DATA}/augment-item-champ.json
  ${ENGINE_WEB_DATA}/role-pairs.json
  ${ENGINE_WEB_DATA}/enemy-answers.json
  ${CMAKE_CURRENT_SOURCE_DIR}/data/rules.json
)
set(ENGINE_EMBED ${CMAKE_CURRENT_BINARY_DIR}/embedded.cpp)
string(REPLACE ";" "|" ENGINE_DATA_ARG "${ENGINE_DATA}")
add_custom_command(OUTPUT ${ENGINE_EMBED}
  COMMAND ${CMAKE_COMMAND} -DOUT=${ENGINE_EMBED} -DFILES=${ENGINE_DATA_ARG} -P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed.cmake
  VERBATIM
  DEPENDS ${ENGINE_DATA} ${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed.cmake
  COMMENT "Embedding the engine's data files")

# Each part of the port, or its placeholder until that part exists.
set(ENGINE_SRC src/js.cpp src/core.cpp src/engine.cpp ${ENGINE_EMBED})
foreach(part first_buys augments build_path plan team_fit)
  if(EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/src/${part}.cpp)
    list(APPEND ENGINE_SRC src/${part}.cpp)
  else()
    list(APPEND ENGINE_SRC stubs/${part}.cpp)
  endif()
endforeach()

add_library(deeparam_engine STATIC ${ENGINE_SRC})
target_include_directories(deeparam_engine PUBLIC include PRIVATE src)
target_link_libraries(deeparam_engine PUBLIC deeparam_engine_flags)
set_target_properties(deeparam_engine PROPERTIES POSITION_INDEPENDENT_CODE ON)

add_executable(engine_cli tools/engine_cli.cpp)
target_include_directories(engine_cli PRIVATE src)
target_link_libraries(engine_cli PRIVATE deeparam_engine)

# build_path.cpp parity: replays tools/build_path_cases.mjs's TypeScript answers (functions plan() reaches).
if(ENGINE_TOP AND NOT EMSCRIPTEN)
  add_executable(build_path_check tests/build_path_check.cpp)
  target_include_directories(build_path_check PRIVATE src)
  target_link_libraries(build_path_check PRIVATE deeparam_engine)
endif()

# The site's browser build: deeparam_engine.js + .wasm exposing the C interface (engine_capi.h).
if(EMSCRIPTEN)
  add_executable(deeparam_engine_wasm tools/wasm_main.cpp)
  target_link_libraries(deeparam_engine_wasm PRIVATE deeparam_engine)
  set_target_properties(deeparam_engine_wasm PROPERTIES OUTPUT_NAME deeparam_engine)
  target_link_options(deeparam_engine_wasm PRIVATE -O2 -fexceptions
    -sMODULARIZE -sEXPORT_NAME=DeepEngineWasm -sALLOW_MEMORY_GROWTH -sENVIRONMENT=worker,web,node -sSTACK_SIZE=4MB
    "-sEXPORTED_FUNCTIONS=['_deeparam_engine_new','_deeparam_engine_free','_deeparam_engine_load','_deeparam_engine_call','_deeparam_engine_error','_deeparam_engine_free_string','_deeparam_engine_version','_malloc','_free']"
    "-sEXPORTED_RUNTIME_METHODS=['UTF8ToString','stringToUTF8','lengthBytesUTF8','ccall','cwrap','HEAPU8']")
  # One self-contained script that instantiates synchronously, so it can stand in for engine.js (tools/wasm_shim.mjs).
  add_executable(deeparam_engine_sync tools/wasm_main.cpp)
  target_link_libraries(deeparam_engine_sync PRIVATE deeparam_engine)
  target_link_options(deeparam_engine_sync PRIVATE -O2 -fexceptions
    -sMODULARIZE -sEXPORT_NAME=DeepEngineWasmSync -sSINGLE_FILE=1 -sWASM_ASYNC_COMPILATION=0 -sALLOW_MEMORY_GROWTH
    -sENVIRONMENT=worker,web,node -sSTACK_SIZE=4MB
    "-sEXPORTED_FUNCTIONS=['_deeparam_engine_new','_deeparam_engine_free','_deeparam_engine_load','_deeparam_engine_call','_deeparam_engine_error','_deeparam_engine_free_string','_deeparam_engine_version','_malloc','_free']"
    "-sEXPORTED_RUNTIME_METHODS=['UTF8ToString','HEAPU8']")
endif()

if(DEEPARAM_ENGINE_TESTS AND NOT EMSCRIPTEN)
  include(${CMAKE_CURRENT_LIST_DIR}/../../../cmake/googletest.cmake)
  enable_testing()
  add_executable(deeparam_engine_unit tests/js_test.cpp tests/golden_test.cpp)
  target_include_directories(deeparam_engine_unit PRIVATE src)
  target_link_libraries(deeparam_engine_unit PRIVATE deeparam_engine GTest::gtest_main)
  include(GoogleTest)
  gtest_discover_tests(deeparam_engine_unit DISCOVERY_TIMEOUT 60)
endif()
