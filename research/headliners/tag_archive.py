"""Tag the owner archive's games by headliner from what each one leaves in the match data (all 10 players), then
check K/DA's and Superfans' 5th augment against the regular rounds.

Traces (wiki + research/headliners on the project share):
  Pentakill  - augments 3170-3176 on anyone
  Superfans  - anyone at level 20+ (K'Sante's HEARTSTEEL sticker caps at 19, so 19 is not proof)
  K/DA       - 6+ players with a 5th augment while nobody passed 19
  Debonair   - 16.23+: most players start the game (minute 1 frame) with 200-700 more gold than 1,400, amounts differ
  SpaceGroove- the same extra gold for all ten at minute 1 (the disco ball popped before 1:00); later drops leave no trace
Run: python3 research/headliners/tag_archive.py <timelines-compact.jsonl.gz> <picks.json> [out.json]
"""
import gzip, json, sys, collections

TL, PICKS = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else None
tier = {int(k): v[1] for k, v in json.load(open(PICKS))["augments"].items()}
band = lambda a: 3170 <= a <= 3176
pv = lambda p: tuple(int(x) for x in p.split("."))


def tag(g):
    ps = g["players"]
    augs = [[a["augment"] for a in sorted(p["augments"], key=lambda a: a["slot"])] for p in ps]
    lv = [max((f[1] for f in p["frames"]), default=0) for p in ps]
    g1 = [next((f[2] for f in p["frames"] if f[0] == 1), None) for p in ps]
    if any(band(a) for x in augs for a in x):
        return "Pentakill"
    if max(lv) >= 20:
        return "Superfans"
    if sum(len([a for a in x if not band(a)]) >= 5 for x in augs) >= 6:
        return "K/DA"
    if all(v is not None for v in g1):
        extra = [v - 1400 for v in g1]
        # minute-1 frame gold includes passive gold (~4/s from 0:00 in Mayhem? measured median below)
        return ("gold", extra)
    return None


games = [json.loads(l) for l in gzip.open(TL, "rt")]
games = [g for g in games if pv(g["patch"]) >= (16, 21)]
# baseline: minute-1 gold over 1,400 in untagged games, to separate passive income from headliner gold
base = []
tags = {}
for g in games:
    t = tag(g)
    tags[g["game"]] = t
    if isinstance(t, tuple):
        base += t[1]
base.sort()
med = base[len(base) // 2] if base else 0
for gid, t in list(tags.items()):
    if isinstance(t, tuple):
        ex = [e - med for e in t[1]]
        rich = [e for e in ex if e >= 150]
        if len(rich) >= 8:
            same = max(rich) - min(rich) <= 60
            tags[gid] = "SpaceGroove?" if same else ("Debonair" if any(abs(e - v) < 60 for e in rich for v in (200, 350, 500, 700)) else "extra-gold?")
        else:
            tags[gid] = None
cnt = collections.Counter(tags.values())
print("games since 16.21:", len(games), "minute-1 passive gold median:", med)
for k, v in cnt.most_common():
    print(f"  {k}: {v}")

# K/DA / Superfans: when does the 5th augment sit in the order, and does it break the per-slot shared tier?
def slot_tiers(g):
    rows = []
    for p in g["players"]:
        a = [x for x in sorted(p["augments"], key=lambda a: a["slot"]) if not band(x["augment"])]
        rows.append([tier.get(x["augment"], "?") for x in a])
    return rows


res = {}
for name in ("K/DA", "Superfans", None):
    agree = collections.Counter(); n5 = 0; pos = collections.Counter(); ngames = 0
    for g in games:
        if tags[g["game"]] != name:
            continue
        ngames += 1
        rows = slot_tiers(g)
        for s in range(5):
            col = [r[s] for r in rows if len(r) > s and r[s] != "?"]
            if len(col) >= 5:
                top = collections.Counter(col).most_common(1)[0][1]
                agree[(s, "all")] += 1
                agree[(s, "unanimous")] += top == len(col)
                agree[(s, "share")] += top / len(col)
        # for players with 5: which slot is the odd one out (the extra screen's tier differs from the lobby's slot tier)
        lob = []
        for s in range(4):
            col = [r[s] for r in rows if len(r) > s and r[s] != "?"]
            lob.append(collections.Counter(col).most_common(1)[0][0] if col else "?")
        for r in rows:
            if len(r) >= 5:
                n5 += 1
                odd = [s for s in range(4) if r[s] != "?" and lob[s] != "?" and r[s] != lob[s]]
                pos[tuple(odd) if odd else "none"] += 1
    res[str(name)] = dict(games=ngames, players_with_5=n5,
                          slot_unanimous={s: f"{agree[(s,'unanimous')]}/{agree[(s,'all')]}" for s in range(5)},
                          slot_share={s: round(agree[(s, 'share')] / agree[(s, 'all')], 3) for s in range(5) if agree[(s, 'all')]},
                          off_tier_slots_among_5=dict((str(k), v) for k, v in pos.most_common()))
print(json.dumps(res, indent=1))
if OUT:
    json.dump(dict(tags={str(k): v for k, v in tags.items()}, slots=res, passive_gold_median=med), open(OUT, "w"), indent=0)
