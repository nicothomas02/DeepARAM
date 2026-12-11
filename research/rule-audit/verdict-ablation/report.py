"""Summarize run.sh output: for each rule switched off, which pinned calls fail (tests that pass with every rule on).
    python3 research/rule-audit/verdict-ablation/report.py /tmp/verdict-ablation > report.json
"""
import json, os, sys
D = sys.argv[1]
def fails(p):
    d = json.load(open(p))
    out = []
    for f in d["testResults"]:
        for a in f["assertionResults"]:
            if a["status"] != "passed":
                out.append(os.path.basename(f["name"]) + " | " + a["fullName"])
    return out, d["numTotalTests"]
base, total = fails(os.path.join(D, "BASELINE.json"))
rows = []
for fn in sorted(os.listdir(D)):
    if fn == "BASELINE.json" or not fn.endswith(".json"): continue
    try: f, n = fails(os.path.join(D, fn))
    except Exception as e: rows.append({"rule": fn[:-5], "error": str(e)}); continue
    new = [x for x in f if x not in base]
    rows.append({"rule": fn[:-5], "fail": len(new), "tests": new})
rows.sort(key=lambda r: -r.get("fail", -1))
json.dump({"total": total, "baseline_fail": len(base), "rules": rows}, sys.stdout, indent=1)
