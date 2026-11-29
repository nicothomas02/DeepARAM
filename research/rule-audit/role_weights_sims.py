"""Simulator components behind the Pentakill start pick, per champion, stage and ability, so the role weights in
data/estimates/champion_upgrades.py (ROLE_WEIGHTS) can be refit without rerunning the simulator
(role_weights_fit.py). Same builds, stages, seed and trials as champion_upgrades.py.
Run: make -C simulator mayhem_sim && python3 research/rule-audit/role_weights_sims.py  (writes role_weights_sims.json)
"""
import hashlib, json, os, statistics, sys
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "data", "estimates"))
import champion_upgrades as cu

cu.BIN_STAMP = hashlib.sha1(open(cu.SIM_BIN, "rb").read()).hexdigest()[:12]
enemies = cu.load_json(os.path.join(cu.SIM, "data", "cn_enemy_pool.json"))["enemies"]
pool = [e for e in enemies if len(cu.legal(e["build"]["items"])) >= 4 and e["build"].get("augments")]

def safe(fn, *a):
    try: return fn(*a)
    except Exception as err: print("skipped", err, file=sys.stderr); return None

def extra(champ, role, s, it, stage, ref, wh, wc):
    old = cu.ROLE_WEIGHTS
    cu.ROLE_WEIGHTS = {role: (wh, wc, 0.0)}
    try: return cu.team_extra(champ, role, s, it, stage, ref)
    finally: cu.ROLE_WEIGHTS = old

def one(e, cc_ref):
    champ, role = e["id"], e["role"]
    items, augs = cu.legal(e["build"]["items"]), e["build"]["augments"]
    out = {"champion_id": e["champion_id"], "role": role, "stages": {}}
    for stage, (n_i, n_a, settings) in cu.STAGES.items():
        it, au = items[:n_i], augs[:n_a]
        st = {"base": cu.sim(champ, it, au, settings), "cc_ref": cc_ref[stage]}
        for s in "QWE":
            st[s] = {"sim": cu.sim(champ, it, au + [cu.EMPOWER[s]], settings),
                     "heal_extra": extra(champ, role, s, it, stage, cc_ref[stage], 1.0, 0.0),
                     "cc_extra": extra(champ, role, s, it, stage, cc_ref[stage], 0.0, 1.0)}
        out["stages"][stage] = st
    return out

with ThreadPoolExecutor(os.cpu_count() or 2) as ex:
    bases = [b for b in ex.map(lambda e: safe(cu.pentakill_bases, e), pool) if b]
    cc_ref = {st: statistics.median(b[st] for b in bases) for st in cu.STAGES}
    print("cc_ref", cc_ref, file=sys.stderr, flush=True)
    res = dict(zip([e["id"] for e in pool], ex.map(lambda e: safe(one, e, cc_ref), pool)))
json.dump({"cc_ref": cc_ref, "role_weights_now": cu.ROLE_WEIGHTS, "champions": {k: v for k, v in res.items() if v}},
          open(os.path.join(HERE, "role_weights_sims.json"), "w"), separators=(",", ":"))
print(len(res), "champions", file=sys.stderr)
