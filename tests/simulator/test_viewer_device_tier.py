"""The Simulator's auto graphics tier picked from the device's GPU name (replay.js classifyDevice)."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
REPLAY = ROOT / "simulator" / "viewer" / "replay.js"

# (GPU name as the browser reports it, other device facts, expected tier)
CASES = [
    # Nico's XPS (Chrome/Edge on Windows) and MacBook (Chrome, then Safari, which only says "Apple GPU").
    ("ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)", {}, "high"),
    # A MacBook's base Apple chip drives a 2x screen: it starts on medium (the frame-time check steps it up when
    # it keeps up); Safari doesn't say which chip it is. The Pro, Max and Ultra chips start on high.
    ("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", {"mac": True}, "medium"),
    ("ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)", {"mac": True, "cores": 8}, "medium"),
    ("ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)", {"mac": True}, "high"),
    ("ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)", {"mac": True}, "high"),
    ("Apple GPU", {"mac": True, "astc": True}, "medium"),
    ("ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics 655, OpenGL 4.1)", {"mac": True}, "medium"),
    ("Apple GPU", {"mac": True, "astc": False}, "medium"),  # an Intel Mac in Safari
    # iPhone (Safari rounds the core count down, so it doesn't count there).
    ("Apple GPU", {"ios": True, "touch": True, "cores": 2}, "medium"),
    ("Adreno (TM) 740", {"touch": True}, "medium"),
    ("Adreno (TM) 506", {"touch": True}, "low"),
    ("Mali-G57 MC2", {"touch": True}, "low"),
    ("Mali-G610 MC6", {"touch": True}, "medium"),
    ("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", {}, "low"),
    ("unknown", {"software": True}, "low"),
    ("ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11)", {}, "medium"),
    ("ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11)", {}, "low"),
    ("ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11)", {}, "medium"),
    ("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)", {}, "medium"),
    ("ANGLE (AMD, AMD Radeon RX 6600 Direct3D11)", {}, "high"),
    ("Mozilla", {}, "medium"),  # Firefox with the name hidden
    ("unknown", {"memory": 2}, "low"),
]

SCRIPT = r"""
const src = require("fs").readFileSync(process.argv[1], "utf8");
const a = src.indexOf("  function classifyDevice(");
const b = src.indexOf("\n  }\n", a) + 4;
const classifyDevice = eval("(" + src.slice(a, b).trim() + ")");
const cases = JSON.parse(process.argv[2]);
console.log(JSON.stringify(cases.map(([gpu, o]) => classifyDevice({ gpu, ...o }).tier)));
"""


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_device_tiers():
    out = subprocess.run(["node", "-e", SCRIPT, str(REPLAY), json.dumps(CASES)],
                         capture_output=True, text=True, check=True).stdout
    got = json.loads(out)
    wrong = [(gpu, facts, want, tier) for (gpu, facts, want), tier in zip(CASES, got) if tier != want]
    assert not wrong, wrong
