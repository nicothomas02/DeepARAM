# Fight renderer (prototype)

The plan: https://claude.ai/artifact/LndvgD5Y1C571Z9LtZ2JDo. A C++ renderer on Direct3D 11 with HLSL
shaders for the owner app, and a port of the same code to the site (WebAssembly + WebGL 2). The site's
current three.js view (simulator/viewer) stays live until the port matches it.

Rules: the renderer never runs while League is running, loads only when the Simulator view opens, draws
only what the simulator's trace says, and draws nothing while paused or hidden.

## Now

- `src/scene.{hpp,cpp}` (`fight_scene`): a trace turned into where everyone stands at time t, a port of
  replay.js `prepare()` and `worldAt()`, including the dash spread. No graphics API.
- `src/camera.hpp`: the game's camera (pitch, field of view, zoom; project and unproject), the same numbers and
  maths as the site's simulator/viewer/game-camera.js (checked by tests/simulator/test_game_camera.py).
  The numbers are close, not exact, from two re-creations that agree: Skywalker144/LOLRL web/static/camera.js
  (https://github.com/Skywalker144/LOLRL/blob/main/web/static/camera.js) and gpitot/Archer2 src/rendering/Camera.ts
  (https://github.com/gpitot/Archer2/blob/main/src/rendering/Camera.ts), plus Riot's 2014 Summoner's Rift note
  (https://archive.runeterra.net/na/summoners-rift/OEMWXfi9).
- `tools/scene_dump.cpp`: prints those positions every 0.1 s as JSON.
- `tests/parity_positions.mjs`: compares them with replay.js in Chromium (via `ReplayViewer.worldAt`).
  173/173 champions match, worst gap 0.0007 game units.

```
cmake -S renderer -B renderer/build -DCMAKE_BUILD_TYPE=Release && cmake --build renderer/build
node renderer/tests/parity_positions.mjs            # every champion; or name some
```

Next: effect timing (effects3d.js kill/linger rules), then skinned models through cgltf, then the
Direct3D 11 back end in the owner app.
