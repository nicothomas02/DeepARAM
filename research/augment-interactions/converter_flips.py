"""converter-flips.json for the engine's converterSimFlip rule (Nico 2026-12-06: a converter switches build style only
"when sim says it's not worse").

For every champion and converter (ADAPt, escAPADe) whose engine path switches style on the converter alone
(flip_plans.ts), the simulator compares the switched path with the path when every switch of that converter is blocked,
both holding the converter: five-enemy fights at the 6th legendary decision, the champion role's fitted weights,
seeds 7-10 (combo.py / upgrade_timing.py UT_SCORE=role). Repeats with the new table until no new style appears (a
blocked switch can fall to the converter's next style). Writes web/src/data/converter-flips.json:
augments -> "1205"/"1206" -> champion key -> style -> [lead %, standard error]. The engine blocks a switch whose lead is
worse than -max(1, 2 se) (simNoise bar). Estimated (simulator).
    python3 research/augment-interactions/converter_flips.py [--out web/src/data/converter-flips.json]
"""
import json, os, subprocess, sys
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402

OUT = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(cb.ROOT, "web/src/data/converter-flips.json")
AUG = {1205: "adapt", 1206: "escapade"}


def plans(table):
    tin, tout = "/tmp/flip_table.json", "/tmp/flip_out.json"
    json.dump(table, open(tin, "w"))
    r = subprocess.run(["npx", "vite-node", "--config", "vitest.config.ts", "../research/augment-interactions/flip_plans.ts", tin, tout],
                       cwd=os.path.join(cb.ROOT, "web"), capture_output=True, text=True, timeout=1800)
    if r.returncode: raise SystemExit(r.stderr[-2000:])
    return json.load(open(tout))


def main():
    table, notes = {}, []
    with Pool(os.cpu_count() or 4) as pool:
        for _ in range(4):
            new = 0
            for r in plans(table):
                sw = r["now"]["switched"]
                if not sw or sw["because"] not in ("ADAPt", "escAPADe"): continue
                a, ck, st = str(r["aug"]), r["key"], sw["style"]
                if st in table.get(a, {}).get(ck, {}): continue
                w, n = cb.sim_items(r["now"]["path"]), cb.sim_items(r["blocked"]["path"])
                lead = cb.whole2(r["champ"], n, w, AUG[r["aug"]], pool) if len(w) >= 4 and len(n) >= 4 else (None, None)
                if lead[0] is None:
                    notes.append(f"{r['champ']} {sw['because']} {st}: no simulator row ({len(w)}/{len(n)} modeled items)")
                    table.setdefault(a, {}).setdefault(ck, {})[st] = None
                else:
                    table.setdefault(a, {}).setdefault(ck, {})[st] = [lead[0], lead[1]]
                new += 1
                print(r["champ"], sw["because"], st, lead, " > ".join(cb.nm(i) for i in w), "|", " > ".join(cb.nm(i) for i in n), flush=True)
            if not new: break
    # rows without a simulator answer are left out: the engine switches as before there
    clean = {a: {c: {s: v for s, v in sts.items() if v} for c, sts in cs.items()} for a, cs in table.items()}
    clean = {a: {c: s for c, s in cs.items() if s} for a, cs in clean.items()}
    out = {"about": "converterSimFlip (Nico 2026-12-06 'Only when sim says it's not worse'): simulator lead (%, standard error) of the style "
                    "ADAPt (1205) or escAPADe (1206) switches a champion's build to, over the path with that switch blocked, both holding "
                    "the augment; five-enemy fights at the 6th legendary decision, role-weighted, seeds 7-10. The engine blocks a switch "
                    "whose lead is below -max(1, 2 x se). research/augment-interactions/converter_flips.py. Estimated (simulator).",
           "notes": notes, "augments": clean}
    json.dump(out, open(OUT, "w"), indent=1, sort_keys=False)
    print("\n".join(notes))


if __name__ == "__main__":
    main()
