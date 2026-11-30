# The overlay's screen readers (stage B, https://claude.ai/artifact/3jMKD7TAnGiEPSREFdkpPg): augment offers, rerolls
# and picks (a port of crates/augtrack), HUD icons, headliner, Tab scoreboard, death recap and anvil reads, from
# Windows Graphics Capture of League's own window. Rules and tests: README.md.
#
# The rules build and test everywhere; the capture, OCR and mouse code is Windows only (src/win).

set(READERS_THUMBS ${CMAKE_CURRENT_SOURCE_DIR}/../../desktop/src-tauri/src/hud_thumbs.json)
set(READERS_THUMBS_C ${CMAKE_CURRENT_BINARY_DIR}/hud_thumbs.c)
add_custom_command(OUTPUT ${READERS_THUMBS_C}
  COMMAND ${CMAKE_COMMAND} -DINPUT=${READERS_THUMBS} -DOUTPUT=${READERS_THUMBS_C} -DNAME=deeparam_hud_thumbs_json
          -P ${CMAKE_CURRENT_SOURCE_DIR}/embed.cmake
  DEPENDS ${READERS_THUMBS} ${CMAKE_CURRENT_SOURCE_DIR}/embed.cmake
  COMMENT "Embedding the HUD icon thumbnails")

add_library(deeparam_readers STATIC
  src/tracker.cpp
  src/tracker_capi.cpp
  src/json.cpp
  src/ocr_match.cpp
  src/headliner.cpp
  src/hud_icons.cpp
  src/readers.cpp
  ${READERS_THUMBS_C})
target_include_directories(deeparam_readers PUBLIC include)
target_compile_features(deeparam_readers PUBLIC cxx_std_20)
if(WIN32)
  target_sources(deeparam_readers PRIVATE src/win/platform_win.cpp)
  target_compile_definitions(deeparam_readers PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN)
  if(MSVC)
    # C++/WinRT (Windows Graphics Capture, Windows.Media.Ocr) needs /await-free coroutines support and big objs
    target_compile_options(deeparam_readers PRIVATE /bigobj /EHsc /permissive-)
  endif()
  target_link_libraries(deeparam_readers PUBLIC d3d11 dxgi dwmapi windowsapp psapi)
else()
  target_sources(deeparam_readers PRIVATE src/platform_none.cpp)
  find_package(Threads REQUIRED)
  target_link_libraries(deeparam_readers PUBLIC Threads::Threads)
endif()

enable_testing()
foreach(t tracker_faults ocr_match hud_icons headliner readers)
  add_executable(readers_${t}_test tests/${t}_test.cpp)
  target_link_libraries(readers_${t}_test PRIVATE deeparam_readers)
  target_compile_definitions(readers_${t}_test PRIVATE
    FAULT_CASES="${CMAKE_CURRENT_SOURCE_DIR}/tests/fault-cases.json"
    HUD_FIXTURE="${CMAKE_CURRENT_SOURCE_DIR}/../../desktop/src-tauri/src/hud_fixture.json")
  add_test(NAME readers_${t} COMMAND readers_${t}_test)
endforeach()
