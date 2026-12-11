# The app shell (Windows): Win32 windows with WebView2 for the site and the companion page (app/main.cpp).
# Microsoft's WebView2 SDK (headers + static loader), straight from its NuGet package.
FetchContent_Declare(webview2
  URL https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40
  DOWNLOAD_NAME webview2.zip
  DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
FetchContent_MakeAvailable(webview2)
if(CMAKE_SIZEOF_VOID_P EQUAL 8)
  set(WV2_ARCH x64)
else()
  set(WV2_ARCH x86)
endif()

add_executable(deeparam-app WIN32 main.cpp ../dpi.manifest ${DEEPARAM_ICON_RC})
target_include_directories(deeparam-app PRIVATE ${webview2_SOURCE_DIR}/build/native/include)
target_link_libraries(deeparam-app PRIVATE deeparam_core
  ${webview2_SOURCE_DIR}/build/native/${WV2_ARCH}/WebView2LoaderStatic.lib
  user32 shell32 shlwapi ole32 uuid advapi32 version winhttp)
target_compile_definitions(deeparam-app PRIVATE UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN
  DEEPARAM_OWNER_BUILD=$<BOOL:${DEEPARAM_OWNER}>)
# The companion page and its files next to the exe, served to WebView2 from a virtual host (never the network).
add_custom_command(TARGET deeparam-app POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory ${CMAKE_CURRENT_SOURCE_DIR}/../../desktop/ui $<TARGET_FILE_DIR:deeparam-app>/ui)
# The simulator's data for the post-game review (note-stripped, built in ../CMakeLists.txt), next to the exe.
add_dependencies(deeparam-app deeparam_simdata)
add_custom_command(TARGET deeparam-app POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory ${SIM_DATA_DIR} $<TARGET_FILE_DIR:deeparam-app>/simdata)
