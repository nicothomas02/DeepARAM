# The ARAM Mayhem simulator, built with CMake (the Makefile builds the same programs with the same flags).
#
#   cmake -S simulator -B simulator/build -DCMAKE_BUILD_TYPE=Release
#   cmake --build simulator/build -j
#   ctest --test-dir simulator/build --output-on-failure
#
# Targets:
#   mayhem_core   static library: the simulator and its C interface (src/mayhem_capi.h), for the PC app and
#                 the native 3D viewer to link
#   mayhem_sim    the command line (also the site's WebAssembly build: emcmake cmake ..., see below)
#   yunara_sim    the older single-champion simulator
#   mayhem_unit   GoogleTest unit tests (MAYHEM_TESTS=ON, the default for a top-level build)
#
# Every target builds without fused multiply-add contraction and with exact IEEE math, so the native
# builds (Linux, Windows MSVC, macOS arm64) and WebAssembly give the same bits (tests/unit/parity_test.cpp,
# tools/wasm_parity.py).
cmake_minimum_required(VERSION 3.20)
project(mayhem_sim LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

get_directory_property(MAYHEM_HAS_PARENT PARENT_DIRECTORY)
if(MAYHEM_HAS_PARENT)
  set(MAYHEM_TOP OFF)
else()
  set(MAYHEM_TOP ON)
endif()
option(MAYHEM_TESTS "Build the GoogleTest unit tests" ${MAYHEM_TOP})
option(MAYHEM_PROFILE "Build with -pg / frame pointers for profiling" OFF)

# Same math everywhere: no FMA contraction, no fast-math.
add_library(mayhem_flags INTERFACE)
if(MSVC)
  target_compile_options(mayhem_flags INTERFACE /fp:precise /W3 /utf-8 /EHsc /bigobj)
  target_compile_definitions(mayhem_flags INTERFACE _USE_MATH_DEFINES _CRT_SECURE_NO_WARNINGS)
else()
  target_compile_options(mayhem_flags INTERFACE -ffp-contract=off -Wall -Wextra -pedantic)
  if(CMAKE_BUILD_TYPE STREQUAL "Release" AND NOT EMSCRIPTEN)
    target_compile_options(mayhem_flags INTERFACE -O2)
  endif()
  if(MAYHEM_PROFILE)
    target_compile_options(mayhem_flags INTERFACE -fno-omit-frame-pointer -g)
  endif()
endif()

set(MAYHEM_SRC
  src/sim.cpp
  src/simio.cpp
  src/champ.cpp
  src/champ_main.cpp
  src/mayhem_capi.cpp
)
add_library(mayhem_core STATIC ${MAYHEM_SRC})
target_include_directories(mayhem_core PUBLIC src)
target_link_libraries(mayhem_core PUBLIC mayhem_flags)
target_compile_definitions(mayhem_core PRIVATE MAYHEM_BUILDING)
set_target_properties(mayhem_core PROPERTIES POSITION_INDEPENDENT_CODE ON)
if(NOT EMSCRIPTEN)
  find_package(Threads REQUIRED)
  target_link_libraries(mayhem_core PUBLIC Threads::Threads)
endif()

add_executable(mayhem_sim src/mayhem_main.cpp)
target_link_libraries(mayhem_sim PRIVATE mayhem_core)

add_executable(yunara_sim src/sim.cpp src/main.cpp)
target_link_libraries(yunara_sim PRIVATE mayhem_flags)
if(NOT EMSCRIPTEN)
  target_link_libraries(yunara_sim PRIVATE Threads::Threads)
endif()

# The site's browser build (emcmake cmake -S simulator -B simulator/build-wasm): mayhem_sim.js + .wasm with the
# data files embedded (their maintainer notes left out), the same as `make wasm-mayhem`.
if(EMSCRIPTEN)
  set(MAYHEM_EMBED mayhem_rules champions items augments augment_pools cn_enemy_pool combos headliners)
  set(EMBED_DIR ${CMAKE_CURRENT_BINARY_DIR}/embed)
  set(EMBED_IN "")
  set(EMBED_OUT "")
  set(EMBED_FLAGS "")
  foreach(f ${MAYHEM_EMBED})
    list(APPEND EMBED_IN ${CMAKE_CURRENT_SOURCE_DIR}/data/${f}.json)
    list(APPEND EMBED_OUT ${EMBED_DIR}/${f}.json)
    list(APPEND EMBED_FLAGS "SHELL:--embed-file ${EMBED_DIR}/${f}.json@data/${f}.json")
  endforeach()
  find_package(Python3 REQUIRED COMPONENTS Interpreter)
  add_custom_command(OUTPUT ${EMBED_OUT}
    COMMAND ${CMAKE_COMMAND} -E make_directory ${EMBED_DIR}
    COMMAND Python3::Interpreter ${CMAKE_CURRENT_SOURCE_DIR}/tools/strip_notes.py ${EMBED_DIR} ${EMBED_IN}
    DEPENDS ${EMBED_IN} ${CMAKE_CURRENT_SOURCE_DIR}/tools/strip_notes.py)
  add_custom_target(mayhem_embed DEPENDS ${EMBED_OUT})
  add_dependencies(mayhem_sim mayhem_embed)
  target_compile_options(mayhem_flags INTERFACE -O2 -fexceptions)
  target_link_options(mayhem_sim PRIVATE -O2 -fexceptions
    -sMODULARIZE -sEXPORT_NAME=MayhemSim -sALLOW_MEMORY_GROWTH -sENVIRONMENT=worker,web,node
    -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sEXPORTED_RUNTIME_METHODS=callMain,FS
    ${EMBED_FLAGS})
endif()

if(MAYHEM_TESTS AND NOT EMSCRIPTEN)
  include(FetchContent)
  set(gtest_force_shared_crt ON CACHE BOOL "" FORCE)
  set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
  set(BUILD_GMOCK OFF CACHE BOOL "" FORCE)
  FetchContent_Declare(googletest
    URL https://github.com/google/googletest/releases/download/v1.15.2/googletest-1.15.2.tar.gz
    URL_HASH SHA256=7b42b4d6ed48810c5362c265a17faebe90dc2373c885e5216439d37927f02926
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
  FetchContent_MakeAvailable(googletest)

  enable_testing()
  add_executable(mayhem_unit
    tests/unit/detmath_test.cpp
    tests/unit/rng_test.cpp
    tests/unit/json_test.cpp
    tests/unit/simio_test.cpp
    tests/unit/capi_test.cpp
    tests/unit/fight_test.cpp
  )
  target_link_libraries(mayhem_unit PRIVATE mayhem_core GTest::gtest_main)
  target_compile_definitions(mayhem_unit PRIVATE MAYHEM_DATA_DIR="${CMAKE_CURRENT_SOURCE_DIR}/data")
  include(GoogleTest)
  gtest_discover_tests(mayhem_unit WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR} DISCOVERY_TIMEOUT 60)

  # The older hand-written checks, kept as they are.
  add_executable(champ_sanity tests/champ_sanity.cpp)
  target_link_libraries(champ_sanity PRIVATE mayhem_core)
  add_test(NAME champ_sanity COMMAND champ_sanity data/mayhem_rules.json WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
  add_executable(sanity_test src/sim.cpp tests/sanity.cpp)
  target_link_libraries(sanity_test PRIVATE mayhem_flags)
  add_test(NAME yunara_sanity COMMAND sanity_test data/yunara_mayhem.json data/cn_enemy_pool.json
    WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
endif()
