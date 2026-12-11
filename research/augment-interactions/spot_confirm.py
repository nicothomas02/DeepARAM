"""Confirm single item_pass screens on seeds 7-10: champion, augments, item, decision -> lead over the planned item,
holding the augments and without them. Estimated (simulator).
    python3 research/augment-interactions/spot_confirm.py Ekko:adapt,ethereal_weapon:3153:1 [...]
"""
import json, sys, os
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combo as cb  # noqa: E402
ut = cb.ut


def main():
    specs = [s.split(":") for s in sys.argv[1:]]
    jobs, keys = [], []
    for c, augs, item, slot in specs:
        cid = cb.CHAMPS[c.lower()]
        cname, ckey = cid["id"], cid["key"]
        augs = ",".join(cb.resolve_aug(x) for x in augs.split(","))
        boots, usual, _ = cb.usual_path(ckey)
        s = int(slot); st = ut.STATE[s]
        base, ref = boots + usual[: s - 1], usual[s - 1]
        for a in (augs, None):
            for x in (ref, int(item)):
                for sd in cb.SEEDS:
                    jobs.append((cname, base + [x], st, a, sd)); keys.append((c, augs, item, slot, a, x, ref))
    with Pool(os.cpu_count() or 4) as p: res = p.map(cb.summ, jobs)
    by = {}
    for k, r in zip(keys, res): by.setdefault(k, []).append(r)
    out = []
    for c, augs, item, slot in specs:
        cid = cb.CHAMPS[c.lower()]; augs2 = ",".join(cb.resolve_aug(x) for x in augs.split(","))
        row = {"champ": c, "augs": augs2, "item": cb.nm(int(item)), "slot": int(slot)}
        for a, lab in ((augs2, "with"), (None, "without")):
            ref = [k for k in by if k[0] == c and k[1] == augs2 and k[2] == item and k[3] == slot and k[4] == a][0][6]
            l = cb.lead(by[(c, augs2, item, slot, a, ref, ref)], by[(c, augs2, item, slot, a, int(item), ref)], cid["id"])
            row[lab] = l; row["vs"] = cb.nm(ref)
        out.append(row)
        print(json.dumps(row), flush=True)


if __name__ == "__main__":
    main()
