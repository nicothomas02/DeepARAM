"""The fight replay's game camera: simulator/viewer/game-camera.js (the site) and renderer/src/camera.hpp (the
native renderer) hold the same numbers and project the same way."""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
JS = ROOT / "simulator" / "viewer" / "game-camera.js"
HPP = ROOT / "renderer" / "src" / "camera.hpp"

# JS key -> C++ constant
PAIRS = {"fov": "kFov", "pitch": "kPitch", "zoomMin": "kZoomMin", "zoomDefault": "kZoomDefault",
         "zoomMax": "kZoomMax", "near": "kNear", "far": "kFar"}

# (view, points) to project and unproject in both
VIEWS = [
    {"x": 0, "y": 0, "d": 2250, "W": 1280, "H": 720},
    {"x": 1200, "y": -150, "d": 1150, "W": 390, "H": 600},
    {"x": -800, "y": 300, "d": 3100, "W": 1920, "H": 1080},
]
POINTS = [(0, 0, 0), (400, -300, 0), (-650, 520, 0), (100, 50, 320), (2000, -800, 150)]


def js_values():
    src = JS.read_text()
    return {k: float(re.search(rf"\b{k}:\s*([\d.]+)", src).group(1)) for k in PAIRS}


def cpp_values():
    src = HPP.read_text()
    return {k: float(re.search(rf"\b{c}\s*=\s*([\d.]+)", src).group(1)) for k, c in PAIRS.items()}


def test_same_numbers():
    assert HPP.exists(), "renderer/src/camera.hpp is missing"
    assert js_values() == cpp_values()
    v = js_values()
    # The game's camera as the sources give it (approximate, see game-camera.js).
    assert (v["fov"], v["pitch"], v["zoomMin"], v["zoomDefault"], v["zoomMax"]) == (40, 56, 1150, 2250, 2250)


JS_SCRIPT = r"""
globalThis.window = globalThis;
require(process.argv[1]);
const C = globalThis.GameCamera, [views, pts] = JSON.parse(process.argv[2]);
const out = [];
for (const v of views) for (const [x, y, h] of pts) {
  const p = C.project(v, x, y, h), q = C.unproject(v, p.x, p.y), e = C.eye(v);
  out.push([p.x, p.y, q.x, q.y, e.x, e.y, e.h]);
}
console.log(JSON.stringify(out));
"""

CPP = r"""
#include <cstdio>
#include "camera.hpp"
int main() {
  using namespace game_camera;
  const View views[] = { %s };
  const double pts[][3] = { %s };
  bool first = true;
  std::printf("[");
  for (const View& v : views) for (const auto& p : pts) {
    const Point s = project(v, p[0], p[1], p[2]), q = unproject(v, s.x, s.y);
    const Eye e = eye(v);
    std::printf("%%s[%%.17g,%%.17g,%%.17g,%%.17g,%%.17g,%%.17g,%%.17g]", first ? "" : ",", s.x, s.y, q.x, q.y, e.x, e.y, e.h);
    first = false;
  }
  std::printf("]\n");
}
"""


@pytest.mark.skipif(not shutil.which("node") or not shutil.which("c++"), reason="needs node and a C++ compiler")
def test_same_projection(tmp_path):
    js = json.loads(subprocess.run(["node", "-e", JS_SCRIPT, str(JS), json.dumps([VIEWS, POINTS])],
                                   capture_output=True, text=True, check=True).stdout)
    views = ", ".join("View{%g, %g, %g, %g, %g}" % (v["x"], v["y"], v["d"], v["W"], v["H"]) for v in VIEWS)
    pts = ", ".join("{%g, %g, %g}" % p for p in POINTS)
    (tmp_path / "cam.cpp").write_text(CPP % (views, pts))
    exe = tmp_path / "cam"
    subprocess.run(["c++", "-std=c++17", "-I", str(HPP.parent), str(tmp_path / "cam.cpp"), "-o", str(exe)], check=True)
    cpp = json.loads(subprocess.run([str(exe)], capture_output=True, text=True, check=True).stdout)
    assert len(js) == len(cpp) == len(VIEWS) * len(POINTS)
    for a, b in zip(js, cpp):
        assert all(abs(x - y) < 1e-6 * max(1, abs(x)) for x, y in zip(a, b)), (a, b)
    # unproject undoes project on the floor
    i = 0
    for _ in VIEWS:
        for x, y, h in POINTS:
            if h == 0:
                assert abs(js[i][2] - x) < 1e-6 and abs(js[i][3] - y) < 1e-6
            i += 1


def test_camera_pitch_and_fov_on_screen():
    """A floor circle in the middle of the screen looks sin(pitch) as tall as it is wide, and the default zoom
    shows about the game's width of floor across a 16:9 screen."""
    script = r"""
globalThis.window = globalThis; require(process.argv[1]); const C = globalThis.GameCamera;
const v = { x: 0, y: 0, d: C.zoomDefault, W: 1920, H: 1080 };
const r = 10, a = C.project(v, r, 0), b = C.project(v, -r, 0), c = C.project(v, 0, r), d = C.project(v, 0, -r);
const l = C.unproject(v, 0, 540), rr = C.unproject(v, 1920, 540);
console.log(JSON.stringify([(c.y - d.y) / (a.x - b.x), rr.x - l.x]));
"""
    if not shutil.which("node"):
        pytest.skip("needs node")
    tilt, across = json.loads(subprocess.run(["node", "-e", script, str(JS)], capture_output=True, text=True, check=True).stdout)
    assert abs(tilt - 0.829) < 0.01   # sin 56
    assert 2800 < across < 3400       # floor across a 1080p screen at its middle, game units
