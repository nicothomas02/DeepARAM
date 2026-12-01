"""No ability effect in the 3D replay outlives what it shows in the game (simulator/viewer/effects3d.js).

Every champion's effects (web/public/assets/vfx/) are drawn for each slot and part (cast, missile, hit, area,
buff) with a few lengths, including one cut short (the champion it's on fell), and nothing may be drawn once
the part has ended plus a small tolerance, however long the effect files say the particles live."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
EFFECTS = ROOT / "simulator" / "viewer" / "effects3d.js"
VFX = ROOT / "web" / "public" / "assets" / "vfx"
THREE = ROOT / "web" / "public" / "assets" / "lib" / "three-0.160.0" / "build" / "three.module.js"
TOLERANCE = 0.3  # seconds after a part ends (effects3d.js fades over TAIL = 0.25 s)

SCRIPT = r"""
import fs from "node:fs";
import path from "node:path";
const [vfxDir, tol] = [process.argv[2], Number(process.argv[3])];
globalThis.window = globalThis;
// The browser bits three.js and effects3d.js touch: files come from the site's copy of the effects.
globalThis.fetch = async (url) => {
  const file = path.join(vfxDir, String(url).replace(/^\/assets\/vfx\//, "").replace(/\?.*$/, ""));
  const ok = fs.existsSync(file);
  return { ok, json: async () => JSON.parse(fs.readFileSync(file, "utf8")) };
};
const img = () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {}, style: {} });
globalThis.document = { createElementNS: img, createElement: img };
const THREE = await import("three");
const fx = (await import("./effects3d.js")).default;
const index = JSON.parse(fs.readFileSync(path.join(vfxDir, "index.json"), "utf8")).champions;
const ids = Object.keys(index);
for (const id of ids) fx.has(id, "Q");
// Wait for every champion's file to load.
for (let i = 0; i < 400 && !ids.every((id) => fx.roles(id, "Q") !== null || !hasQ(id)); i++) await new Promise((r) => setTimeout(r, 10));
function hasQ(id) { const d = JSON.parse(fs.readFileSync(path.join(vfxDir, index[id]), "utf8")); return !!d.slots.Q; }
const meshes = [];
const scene = { add(m) { meshes.push(m); } };
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 50, 40000);
camera.position.set(0, 1865, 1258); camera.lookAt(0, 0, 0);
const toWorld = (x, y, W, H, out) => out.set(x, 0, y);
const drawn = (list) => { fx.draw(list, scene, camera, toWorld, 1600, 900, 1); return meshes.some((m) => m.visible && m.geometry.drawRange.count > 0); };
// Lengths to try for each part: [dur, kill]; the last is cut short (dur 3 s, ended after 0.7 s).
const LENGTHS = { missile: [[0.6, 0.6], [1.2, 1.2]], hit: [[0.6, undefined]], crit: [[0.4, undefined]], cast: [[0.5, undefined], [2.5, undefined], [3, 0.7]],
  area: [[1, undefined], [4, 4], [3, 0.7]], buff: [[1.5, 1.5], [3, 0.7]] };
const AFTER = [0, 0.5, 1, 2, 5, 12, 40];
const late = [], shown = { parts: 0, drew: 0 };
for (const id of ids) {
  const data = JSON.parse(fs.readFileSync(path.join(vfxDir, index[id]), "utf8"));
  for (const [slot, roles] of Object.entries(data.slots)) for (const role of Object.keys(LENGTHS)) {
    if (!Array.isArray(roles[role])) continue;
    for (const [dur, kill] of LENGTHS[role]) {
      const end = kill !== undefined ? kill : dur;
      const part = (t) => ({ champ: id, slot, role, t, dur, kill, h: 0, at: { x: 0, y: 0 }, from: { x: 0, y: 0 }, to: { x: 900, y: 0 }, dir: { x: 1, y: 0 } });
      shown.parts++;
      if ([0.05, 0.15, end * 0.5].some((t) => drawn([part(t)]))) shown.drew++;
      for (const a of AFTER) if (drawn([part(end + tol + a)])) { late.push([id, slot, role, dur, kill === undefined ? null : kill, +(end + tol + a).toFixed(2)]); break; }
    }
  }
}
console.log(JSON.stringify({ late, shown, champions: ids.length }));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_no_effect_outlives_its_part(tmp_path):
    (tmp_path / "node_modules" / "three").mkdir(parents=True)
    (tmp_path / "node_modules" / "three" / "package.json").write_text(
        json.dumps({"name": "three", "type": "module", "exports": {".": "./three.module.js"}}))
    shutil.copy(THREE, tmp_path / "node_modules" / "three" / "three.module.js")
    shutil.copy(EFFECTS, tmp_path / "effects3d.js")
    (tmp_path / "package.json").write_text(json.dumps({"type": "module"}))
    (tmp_path / "run.mjs").write_text(SCRIPT)
    out = subprocess.run(["node", str(tmp_path / "run.mjs"), str(VFX), str(TOLERANCE)], cwd=tmp_path,
                         capture_output=True, text=True, timeout=600)
    assert out.returncode == 0, out.stderr[-2000:]
    res = json.loads(out.stdout.strip().splitlines()[-1])
    assert res["champions"] > 150
    # The test draws something: most parts show while they last.
    assert res["shown"]["drew"] > res["shown"]["parts"] * 0.8, res["shown"]
    assert not res["late"], f"{len(res['late'])} parts drawn after they ended, e.g. {res['late'][:10]}"
