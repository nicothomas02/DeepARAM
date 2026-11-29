# The fight renderer (plan: https://claude.ai/artifact/LndvgD5Y1C571Z9LtZ2JDo).
# fight_scene: the shared C++ scene core (no graphics API), built natively for the app and with
# Emscripten for the site. The Direct3D 11 and WebGL 2 back ends come later and link it.
cmake_minimum_required(VERSION 3.16)
project(deeparam_renderer CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(fight_scene STATIC src/scene.cpp)
target_include_directories(fight_scene PUBLIC src ${CMAKE_CURRENT_SOURCE_DIR}/../simulator/src)
if(MSVC)
  target_compile_options(fight_scene PRIVATE /W4)
else()
  target_compile_options(fight_scene PRIVATE -Wall -Wextra -pedantic)
endif()

add_executable(scene_dump tools/scene_dump.cpp)
target_link_libraries(scene_dump PRIVATE fight_scene)
