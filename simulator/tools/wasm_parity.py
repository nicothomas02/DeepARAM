#!/usr/bin/env python3
"""Native vs WebAssembly parity: the same simulator arguments must print the same bytes in both builds.

The PC app links the C++ natively (src/mayhem_capi.h) and the site runs the same C++ as WebAssembly, so a
difference here means the app and the site would show different numbers. Runs every mayhem_sim case of the
pinned snapshot tests (tests/simulator/test_sim_snapshots.py) plus listing, kit, trace, PBE and error cases,
natively (all cores) and in Node (one thread, like the site), and compares stdout, the exit code and traces.
With --wasm-threads N (for the threaded copy, mayhem_sim_mt.js) the fight cases also run on N threads in Node.

    python3 tools/wasm_parity.py [--native ./mayhem_sim] [--module viewer/replay-data/mayhem_sim.js] [--wasm-threads 4]

Exit code 1 when anything differs. Needs node.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SIM = Path(__file__).resolve().parents[1]
REPO = SIM.parent
sys.path.insert(0, str(REPO / "tests" / "simulator"))
from test_sim_snapshots import CASES, SEED  # noqa: E402

FIXTURES = "../tests/simulator/fixtures/ahri-optimizer"
JINX = ["--champ", "Jinx", "--items", "berserkers,infinity_edge,botrk,lord_dominiks,runaans,phantom_dancer",
        "--augs", "deft,its_critical,mystic_punch,dual_wield"]

EXTRA = {
    "list_json": ["--list", "--json"],
    "list_text": ["--list"],
    "kit_ahri": ["--kit", "Ahri"],
    "kit_azir": ["--kit", "Azir"],
    "help": ["--help"],
    "trace_jinx": [*JINX, "--trials", "200", "--seed", SEED, "--json", "--trace", "/parity/trace.json"],
    "trace_azir": ["--champ", "Azir", "--items", "sorcerers,nashors,rabadons", "--trials", "200", "--seed", SEED,
                   "--json", "--trace", "/parity/trace.json"],
    "trace_5v5": ["--champ", "Lux", "--allies", "Garen,Leona", "--team", "Brand,Sivir,Nami", "--trials", "60",
                  "--seed", SEED, "--json", "--trace", "/parity/trace.json"],
    "trace_team5": ["--champ", "Lux", "--allies", "Garen,Leona,Jinx,Soraka", "--team", "Brand,Sivir,Nami,Malphite,Yasuo",
                    "--team5", "--trials", "60", "--seed", SEED, "--json", "--trace", "/parity/trace.json"],
    "team5_text": ["--champ", "Yunara", "--allies", "Amumu,Seraphine", "--team", "Kaisa,Ornn,Zyra", "--team5",
                   "--trials", "40", "--seed", "7"],
    "tick_jinx": [*JINX, "--set", "tick_hz=30", "--trials", "200", "--seed", SEED, "--json", "--trace", "/parity/trace.json"],
    "tick_azir": ["--champ", "Azir", "--items", "sorcerers,nashors,rabadons", "--set", "tick_hz=30", "--trials", "200",
                  "--seed", SEED, "--json"],
    "pbe_jinx": [*JINX, "--game-data", "data/pbe", "--trials", "200", "--seed", SEED, "--json"],
    "text_output": [*JINX, "--trials", "300", "--seed", "7"],
    "metric_taken": ["--champ", "Malphite", "--items", "plated,sunfire,thornmail", "--metric", "taken",
                     "--trials", "300", "--seed", SEED, "--json"],
    "bad_champion": ["--champ", "NoSuchChampion", "--json"],
    "bad_option": ["--frobnicate"],
}


def cases() -> dict[str, list[str]]:
    out = {name: args for name, (binary, args) in CASES.items() if binary == "mayhem_sim"}
    out.update(EXTRA)
    return out


def native_trace_path(args: list[str], tmp: Path) -> list[str]:
    """The native run writes its trace into tmp instead of /parity."""
    return [str(tmp / "native-trace.json") if a == "/parity/trace.json" else a for a in args]


def first_diff(a: str, b: str) -> str:
    al, bl = a.splitlines(), b.splitlines()
    for i, (x, y) in enumerate(zip(al, bl)):
        if x != y:
            col = next((j for j, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
            return f"line {i + 1}, column {col + 1}:\n  native: {x[max(0, col - 60):col + 60]}\n  wasm:   {y[max(0, col - 60):col + 60]}"
    return f"lengths differ: native {len(a)} bytes, wasm {len(b)} bytes"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--native", default=str(SIM / "mayhem_sim"))
    ap.add_argument("--module", default=str(SIM / "viewer" / "replay-data" / "mayhem_sim.js"))
    ap.add_argument("--only", nargs="*", help="case names to run")
    ap.add_argument("--wasm-threads", type=int, default=0,
                    help="also pass --threads N to the WebAssembly runs that fight (the threaded build, mayhem_sim_mt.js)")
    ap.add_argument("--seed", help="run every case on this seed instead of the pinned one (the nightly check: new fights each night)")
    opts = ap.parse_args()
    # The runs start in simulator/, so paths given from elsewhere (CI runs from the repo root) are made absolute.
    opts.native = str(Path(opts.native).resolve())
    opts.module = str(Path(opts.module).resolve())

    failed = []
    todo = cases()
    if opts.seed:
        todo = {name: [opts.seed if a == SEED else a for a in args] for name, args in todo.items()}
    if opts.only:
        todo = {k: v for k, v in todo.items() if k in opts.only}
    with tempfile.TemporaryDirectory() as tmpd:
        tmp = Path(tmpd)
        for name, args in todo.items():
            start = time.time()
            native = subprocess.run([opts.native, *native_trace_path(args, tmp)], cwd=SIM, capture_output=True)
            mounts = []
            if "--game-data" in args:
                gd = args[args.index("--game-data") + 1]
                virt = "/" + gd.replace("../", "")
                mounts += ["--mount", f"{(SIM / gd).resolve()}={virt}"]
            out = tmp / name
            w_args = [*args, "--threads", str(opts.wasm_threads)] if opts.wasm_threads and "--champ" in args else args
            wasm = subprocess.run(["node", str(SIM / "tools" / "wasm_run.mjs"), opts.module, str(out), *mounts, "--",
                                   *w_args], cwd=SIM, capture_output=True)
            if not (out / "code.txt").exists():  # (Node itself exits with the run's code; the files say how it went)
                failed.append(name)
                print(f"FAIL {name}: the Node runner failed\n{wasm.stderr.decode(errors='replace')}")
                continue
            w_out = (out / "stdout.txt").read_text(encoding="utf-8", errors="replace")
            w_code = int((out / "code.txt").read_text())
            n_out = native.stdout.decode("utf-8", errors="replace")
            problems = []
            if native.returncode != w_code:
                problems.append(f"exit code: native {native.returncode}, wasm {w_code}")
            if native.returncode != 0:
                w_err = (out / "stderr.txt").read_text(encoding="utf-8", errors="replace")
                n_err = native.stderr.decode("utf-8", errors="replace")
                if n_err != w_err:
                    problems.append("stderr " + first_diff(n_err, w_err))
            if n_out != w_out:
                problems.append("stdout " + first_diff(n_out, w_out))
            if "/parity/trace.json" in args:
                nt = tmp / "native-trace.json"
                wt = out / "trace.json"
                if not nt.exists() or not wt.exists():
                    problems.append(f"trace missing: native {nt.exists()}, wasm {wt.exists()}")
                elif nt.read_bytes() != wt.read_bytes():
                    problems.append("trace " + first_diff(nt.read_text(), wt.read_text()))
                nt.unlink(missing_ok=True)
            took = time.time() - start
            if problems:
                failed.append(name)
                print(f"FAIL {name} ({took:.1f}s): " + "\n  ".join(problems))
            else:
                print(f"ok   {name} ({took:.1f}s, {len(n_out)} bytes)")
    print(f"\n{len(todo) - len(failed)}/{len(todo)} cases print the same bytes natively and in WebAssembly")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
