# The in-game overlay (Windows): a transparent, click-through, topmost DirectX 11 window drawn with Dear ImGui.
# It never injects into League, hooks DirectX or reads game memory; game data comes from the Live Client Data API.
FetchContent_Declare(imgui
  GIT_REPOSITORY https://github.com/ocornut/imgui.git
  GIT_TAG v1.91.9
  GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(imgui)

add_executable(deeparam-overlay WIN32
  main.cpp
  ../dpi.manifest
  ${DEEPARAM_ICON_RC}
  ${imgui_SOURCE_DIR}/imgui.cpp
  ${imgui_SOURCE_DIR}/imgui_draw.cpp
  ${imgui_SOURCE_DIR}/imgui_tables.cpp
  ${imgui_SOURCE_DIR}/imgui_widgets.cpp
  ${imgui_SOURCE_DIR}/backends/imgui_impl_win32.cpp
  ${imgui_SOURCE_DIR}/backends/imgui_impl_dx11.cpp)
target_include_directories(deeparam-overlay PRIVATE ${imgui_SOURCE_DIR} ${imgui_SOURCE_DIR}/backends)
target_compile_definitions(deeparam-overlay PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN
)
target_link_libraries(deeparam-overlay PRIVATE deeparam_core deeparam_readers d3d11 dxgi dwmapi winhttp psapi shell32 ole32 uuid)
# The engine and the game-state adapter sit next to the exe (the installer ships them the same way).
add_custom_command(TARGET deeparam-overlay POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_if_different ${CMAKE_CURRENT_SOURCE_DIR}/../../desktop/ui/engine.js $<TARGET_FILE_DIR:deeparam-overlay>/engine.js
  COMMAND ${CMAKE_COMMAND} -E copy_if_different ${CMAKE_CURRENT_SOURCE_DIR}/../core/live_game.js $<TARGET_FILE_DIR:deeparam-overlay>/live_game.js)
