# DeepARAM native desktop app (Nico 2026-11-29): a C++ overlay (DirectX 11 + Dear ImGui, click-through) and a
# Win32 app (WebView2 site pages, native DirectX 11 simulator), one shared core. Plan and parity checklist:
# https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg. The Tauri app (apps/desktop) keeps shipping until this passes.
#
# The core builds and tests on Linux too (engine host); the overlay and app are Windows only.
cmake_minimum_required(VERSION 3.20)
project(deeparam_native LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# The owner build (his ranking, replay, phone, backup, update feed), as the Tauri app's cargo feature "owner".
option(DEEPARAM_OWNER "Owner build" OFF)

include(FetchContent)
# QuickJS-ng runs the site's own build engine (apps/desktop/ui/engine.js, built from web/src/lib/engine), so the
# overlay's build and augment logic is the site's, with no second copy to drift.
FetchContent_Declare(quickjs
  GIT_REPOSITORY https://github.com/quickjs-ng/quickjs.git
  GIT_TAG v0.10.1
  GIT_SHALLOW TRUE)
set(QJS_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(QJS_BUILD_CLI_STATIC OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(quickjs)
# QuickJS builds with -Werror; newer glibc (C23) returns const from strrchr, which QuickJS v0.10.1 assigns to a
# plain pointer. Keep it a warning there, not an error (upstream code, not ours).
if(CMAKE_C_COMPILER_ID STREQUAL "GNU")
  set(QJS_RELAX -Wno-error=discarded-qualifiers)
elseif(CMAKE_C_COMPILER_ID MATCHES "Clang")
  set(QJS_RELAX -Wno-error=incompatible-pointer-types-discards-qualifiers)
endif()
# Only the library is needed; QuickJS's own tools (qjs, qjsc, run-test262) hit the same warning, so relax them too.
foreach(t qjs qjsc qjs_exe run-test262)
  if(TARGET ${t} AND QJS_RELAX)
    target_compile_options(${t} PRIVATE ${QJS_RELAX})
  endif()
endforeach()

# nlohmann/json 3.11.3 (header only, MIT): the companion bridge's messages. Vendored in third_party/ because the
# release download flaked in CI (HTTP 618); single_include/nlohmann/json.hpp, sha256 9bea4c80...103ea6.
add_library(nlohmann_json INTERFACE)
target_include_directories(nlohmann_json INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/third_party)
add_library(nlohmann_json::nlohmann_json ALIAS nlohmann_json)

# The build engine in C++ (stage E): deeparam_engine, the port of web/src/lib/engine (apps/native/engine/PORTING.md).
# The engine host can route the engine calls to it (EngineHost::attach_native), so the core links it.
add_subdirectory(engine)

# The simulator (simulator/src, CMake target mayhem_core, C interface mayhem_capi.h): the post-game review runs it.
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/../../simulator ${CMAKE_CURRENT_BINARY_DIR}/simulator EXCLUDE_FROM_ALL)
# Its data, note-stripped as the site's WebAssembly build embeds it (MAYHEM_EMBED), next to the programs.
find_package(Python3 REQUIRED COMPONENTS Interpreter)
# Required files, then the ones newer simulator builds read when present (SimReview::data_files, same order).
set(SIM_DATA_NAMES mayhem_rules champions items augments augment_pools cn_enemy_pool combos headliners)
foreach(f onhit_effects targetability)
  if(EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/../../simulator/data/${f}.json)
    list(APPEND SIM_DATA_NAMES ${f})
  endif()
endforeach()
set(SIM_DATA_DIR ${CMAKE_CURRENT_BINARY_DIR}/simdata)
set(SIM_DATA_IN "")
set(SIM_DATA_OUT "")
foreach(f ${SIM_DATA_NAMES})
  list(APPEND SIM_DATA_IN ${CMAKE_CURRENT_SOURCE_DIR}/../../simulator/data/${f}.json)
  list(APPEND SIM_DATA_OUT ${SIM_DATA_DIR}/${f}.json)
endforeach()
add_custom_command(OUTPUT ${SIM_DATA_OUT}
  COMMAND ${CMAKE_COMMAND} -E make_directory ${SIM_DATA_DIR}
  COMMAND Python3::Interpreter ${CMAKE_CURRENT_SOURCE_DIR}/../../simulator/tools/strip_notes.py ${SIM_DATA_DIR} ${SIM_DATA_IN}
  DEPENDS ${SIM_DATA_IN})
add_custom_target(deeparam_simdata DEPENDS ${SIM_DATA_OUT})

add_library(deeparam_core STATIC core/engine_host.cpp core/bridge.cpp core/sim_review.cpp)
target_include_directories(deeparam_core PUBLIC core)
target_link_libraries(deeparam_core PUBLIC qjs nlohmann_json::nlohmann_json deeparam_engine mayhem_core)
add_dependencies(deeparam_core deeparam_simdata)
if(DEEPARAM_OWNER)
  target_compile_definitions(deeparam_core PUBLIC DEEPARAM_OWNER=1)
endif()

# engine_eval: evaluates one expression against engine.js and the site's data files, prints JSON (parity tests).
add_executable(engine_eval tests/engine_eval.cpp)
target_link_libraries(engine_eval PRIVATE deeparam_core)

enable_testing()
add_executable(engine_host_test tests/engine_host_test.cpp)
target_link_libraries(engine_host_test PRIVATE deeparam_core)
target_compile_definitions(engine_host_test PRIVATE
  ENGINE_JS="${CMAKE_CURRENT_SOURCE_DIR}/../desktop/ui/engine.js"
  LIVE_GAME_JS="${CMAKE_CURRENT_SOURCE_DIR}/core/live_game.js")
add_test(NAME engine_host COMMAND engine_host_test)
add_executable(bridge_test tests/bridge_test.cpp)
target_link_libraries(bridge_test PRIVATE deeparam_core)
add_test(NAME bridge COMMAND bridge_test)
add_executable(sim_review_test tests/sim_review_test.cpp)
target_link_libraries(sim_review_test PRIVATE deeparam_core)
# The site's WebAssembly build's file list (MAYHEM_EMBED): the test fails when the simulator reads a file the app
# doesn't know about.
file(STRINGS ${CMAKE_CURRENT_SOURCE_DIR}/../../simulator/CMakeLists.txt SIM_EMBED_LINE REGEX "set\\(MAYHEM_EMBED ")
string(REGEX REPLACE ".*set\\(MAYHEM_EMBED ([^)]*)\\).*" "\\1" SIM_EMBED "${SIM_EMBED_LINE}")
target_compile_definitions(sim_review_test PRIVATE SIM_DATA="${SIM_DATA_DIR}" SIM_EMBED="${SIM_EMBED}")
add_test(NAME sim_review COMMAND sim_review_test)

# The screen readers (stage B): rules and tests build everywhere; capture and OCR on Windows.
add_subdirectory(readers)

if(WIN32)
  # The app logo (transparent background, Nico 2026-12-09) on both exes: Explorer, the taskbar, Alt+Tab and
  # Task Manager. Same .ico as the Tauri app (apps/desktop/src-tauri/icons, made from apps/desktop/app-icon.png).
  set(DEEPARAM_ICON_RC ${CMAKE_CURRENT_BINARY_DIR}/deeparam-icon.rc)
  file(WRITE ${DEEPARAM_ICON_RC} "1 ICON \"${CMAKE_CURRENT_SOURCE_DIR}/../desktop/src-tauri/icons/icon.ico\"\n")
  add_subdirectory(overlay)
  add_subdirectory(app)
endif()
