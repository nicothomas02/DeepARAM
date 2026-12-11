"""Owner app input (private; runs on the owner's PC, never published): how likely each regular teammate is to bring
anti-heal that isn't reactive (Morellonomicon, Mortal Reminder, Chempunk Chainsword, or their Executioner's Calling /
Oblivion Orb parts) on each champion they play, from the owner's own game archive. The app (companion.rs) passes it to
the build engine as allies[].antiHealSoon, and the engine's duoCover rule counts an ally at 50%+ as bringing anti-heal
(Grievous Wounds doesn't stack, so a second source adds little).

Model (research/enemy-spikes, 2026-12-10, held-out later half of 1,267 games): champion base rate among everyone else in
the archive (shrunk 20 games to its class), plus the teammate's own champion-matched offset (shrunk 100 games), then the
teammate's own games on that champion (shrunk 10 games). Held-out log loss on the two most frequent partners: 0.67 ->
0.49 and 0.57 -> 0.45 (base -> this); at 50%+ predicted, 67% actually built it (54 games).

Teammates = players on the owner's team in 50+ archived games, keyed by Riot ID (lowercase "name#tag").

  python3 partner_habits.py <DeepARAM-PC>/archive <out.json> [champions/tags.json]
"""
import collections, glob, gzip, json, os, sys, time

ARCHIVE, OUT = sys.argv[1:3]
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
TAGS = json.load(open(sys.argv[3] if len(sys.argv) > 3 else os.path.join(REPO, "champions", "tags.json"), encoding="utf-8"))["champions"]
ALIAS = {v["id"]: k for k, v in TAGS.items()}
CLS = {v["id"]: (v.get("classes") or ["?"])[0] for v in TAGS.values()}
ANTI = {3033, 3123, 3165, 3916, 6609}  # non-reactive Grievous Wounds items and parts (engine ANTI_HEAL minus reactive)
MIN_GAMES, K_BASE, K_OFF, K_CHAMP = 50, 20, 100, 10
norm = lambda i: (int(i or 0) % 10000) if int(i or 0) >= 100000 else int(i or 0)

me = json.load(open(os.path.join(ARCHIVE, "meta.json"), encoding="utf-8"))["puuid"]
rows, names, mates = [], {}, collections.Counter()
for gp in sorted(glob.glob(os.path.join(ARCHIVE, "games", "*.json.gz"))):
    g = json.load(gzip.open(gp, "rt", encoding="utf-8"))
    if g.get("gameMode") != "KIWI":
        continue
    ids = {x["participantId"]: x["player"] for x in g["participantIdentities"]}
    mine = next((k for k, v in ids.items() if v.get("puuid") == me), None)
    if mine is None:
        continue
    team = {p["participantId"]: p["teamId"] for p in g["participants"]}
    bought = collections.defaultdict(set)
    tp = os.path.join(ARCHIVE, "timelines", os.path.basename(gp))
    if os.path.exists(tp):
        for fr in json.load(gzip.open(tp, "rt", encoding="utf-8")).get("frames") or []:
            for e in fr.get("events") or []:
                if e.get("type") == "ITEM_PURCHASED":
                    bought[e.get("participantId")].add(norm(e.get("itemId")))
    for p in g["participants"]:
        pid, pl = p["participantId"], ids[p["participantId"]]
        items = bought[pid] or {norm(p["stats"].get(f"item{i}")) for i in range(7)}
        who = pl.get("puuid") if pid != mine and team[pid] == team[mine] else None
        if who:
            mates[who] += 1
            names[who] = f'{pl.get("gameName", "")}#{pl.get("tagLine", "")}'.lower()
        rows.append((who, p["championId"], bool(items & ANTI)))

champ, cls = collections.defaultdict(lambda: [0, 0]), collections.defaultdict(lambda: [0, 0])
for who, c, b in rows:
    if who is None or mates[who] < MIN_GAMES:
        champ[c][0] += 1; champ[c][1] += b; cls[CLS.get(c)][0] += 1; cls[CLS.get(c)][1] += b
cm = {k: v[1] / v[0] for k, v in cls.items() if v[0]}
overall = sum(v[1] for v in cls.values()) / max(1, sum(v[0] for v in cls.values()))
base = {c: (v[1] + K_BASE * cm.get(CLS.get(c), overall)) / (v[0] + K_BASE) for c, v in champ.items()}
B = lambda c: base.get(c, cm.get(CLS.get(c), overall))
partners = {}
for who, n in mates.items():
    if n < MIN_GAMES:
        continue
    mine_rows = [(c, b) for w, c, b in rows if w == who]
    off = sum(b - B(c) for c, b in mine_rows) / len(mine_rows) * len(mine_rows) / (len(mine_rows) + K_OFF)
    per = collections.defaultdict(lambda: [0, 0])
    for c, b in mine_rows:
        per[c][0] += 1; per[c][1] += b
    champs = {}
    for c, (k, s) in per.items():
        prior = min(0.95, max(0.01, B(c) + off))
        if c in ALIAS:
            champs[ALIAS[c]] = round((s + K_CHAMP * prior) / (k + K_CHAMP), 3)
    partners[names[who]] = {"games": n, "offset": round(off, 3), "champions": champs}
out = {"version": 1, "made": time.strftime("%Y-%m-%d"), "note": "Private owner input: each regular teammate's chance to bring non-reactive anti-heal, by champion. Never publish.",
       "base": {ALIAS[c]: round(v, 3) for c, v in base.items() if c in ALIAS}, "partners": partners}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, separators=(",", ":"))
print(f"{len(partners)} teammates, {sum(len(p['champions']) for p in partners.values())} champion rows -> {OUT}", file=sys.stderr)
