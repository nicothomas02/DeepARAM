"""Ethereal Weapon builds (Nico 2026-11-28): Katarina AD on-hit vs AP on-hit; Aurora's normal build vs Nashor's / Lich
Bane / Dusk and Dawn; Irelia's normal build vs more on-hit items; Gwen rushing Dusk and Dawn + Nashor's.
Simulator mean DPS (default enemies, 400 fights, seed 1) of each build at 3 items and full, with and without Ethereal
Weapon, at the simulator's 1.5 s per-target cooldown and at the wiki's 1 s ("Your abilities apply on-hit effects
(1 second cooldown per target)", Module:MayhemAugmentData). Estimated: kit math, no positioning.
    python3 research/augment-builds/ethereal.py
"""
import json, os, shutil, subprocess, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIMD = os.path.join(ROOT, "simulator")
BUILDS = {
    "Katarina": {"card (AD on-hit)": "kraken,botrk,terminus,deaths_dance,sunfire",
                 "AP on-hit": "nashors,lich_bane,dusk_and_dawn,rabadons,shadowflame",
                 "AP burst": "rabadons,shadowflame,stormsurge,void_staff,zhonyas"},
    "Aurora": {"card": "blackfire,shadowflame,rabadons,stormsurge,void_staff",
               "Nashor's + Lich Bane": "nashors,lich_bane,rabadons,shadowflame,void_staff",
               "Dusk and Dawn + Nashor's": "dusk_and_dawn,nashors,rabadons,shadowflame,void_staff"},
    "Irelia": {"card": "botrk,deaths_dance,sundered_sky,wits_end,steraks",
               "more on-hit": "botrk,kraken,wits_end,terminus,deaths_dance",
               "Guinsoo's": "botrk,rageblade,wits_end,terminus,deaths_dance"},
    "Gwen": {"card": "dusk_and_dawn,nashors,shadowflame,rabadons,riftmaker,void_staff",
             "Shadowflame first": "shadowflame,rabadons,dusk_and_dawn,nashors,riftmaker,void_staff",
             "Riftmaker first": "riftmaker,shadowflame,rabadons,dusk_and_dawn,nashors,void_staff"},
}
def game_data(cd):
    d = tempfile.mkdtemp()
    for f in os.listdir(os.path.join(SIMD, "data")):
        s = os.path.join(SIMD, "data", f)
        if os.path.isfile(s): shutil.copy(s, d)
    a = json.load(open(os.path.join(d, "augments.json")))
    aa = a["augments"] if "augments" in a else a
    aa["ethereal_weapon"]["effects"]["trig_cd"] = cd
    json.dump(a, open(os.path.join(d, "augments.json"), "w"))
    return d
def dps(champ, items, augs, gd):
    cmd = ["./mayhem_sim", "--champ", champ, "--items", items, "--trials", "400", "--seed", "1", "--threads", "4", "--json", "--game-data", gd]
    if augs: cmd += ["--augs", augs]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=SIMD)
    return json.loads(r.stdout)["builds"][0]["summary"]["mean_dps"]
out = {}
gds = {"1.5s": game_data(1.5), "1s": game_data(1.0)}
for champ, bs in BUILDS.items():
    out[champ] = {}
    for name, items in bs.items():
        row = {}
        for stage, its in (("3 items", ",".join(items.split(",")[:3])), ("full", items)):
            row[stage] = {"none": round(dps(champ, its, "", gds["1s"]))}
            for k, gd in gds.items(): row[stage][f"ethereal {k}"] = round(dps(champ, its, "ethereal_weapon", gd))
        out[champ][name] = row
        print(champ, name, row)
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ethereal.json"), "w"), indent=1)
