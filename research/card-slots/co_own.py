"""Which finished items are bought next to which (owner archive, all ten players of every recorded game): the card slot
swap gate "a replacement bought mostly NEXT TO the card item doesn't replace it" (recheck_swaps.py, Nico 2026-12-24
Jinx: Hexoptics C44 took Infinity Edge's slot although 81% of her Hexoptics buyers kept Infinity Edge; its real lead
was earned as an extra item, not in IE's place).

Writes research/card-slots/co-own.json:
  champions: champion id -> {item: [holders, {other item: holders of both}]} for items with MIN_CHAMP+ holders
  pooled:    item -> [holders, {other item: holders of both}] over every champion, items with MIN_POOLED+ holders
Final inventories only (an item sold before the end doesn't count); finished items = 2,000+ gold, boots aside, each in
the form players buy (web/src/data/item-transforms.json: Fimbulwinter counts as Winter's Approach, as the swaps name it).

    python3 research/card-slots/co_own.py <archive dir> <item.json>
"""
import gzip, json, os, sys
from collections import defaultdict

MIN_CHAMP, MIN_POOLED = 8, 20
R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def main(archive, item_json):
    dd = json.load(open(item_json))["data"]
    bought = {int(k): v for k, v in json.load(open(os.path.join(R, "web", "src", "data", "item-transforms.json"))).items()}
    legend = lambda i: dd.get(str(i), {}).get("gold", {}).get("total", 0) >= 2000 and "Boots" not in dd.get(str(i), {}).get("tags", [])
    champ = defaultdict(lambda: defaultdict(lambda: [0, defaultdict(int)]))
    pooled = defaultdict(lambda: [0, defaultdict(int)])
    games = 0
    for fn in sorted(os.listdir(os.path.join(archive, "games"))):
        try: g = json.load(gzip.open(os.path.join(archive, "games", fn)))
        except Exception: continue
        games += 1
        for p in g["participants"]:
            st = p.get("stats", {})
            own = {bought.get(i, i) for i in ({st.get(f"item{k}", 0) % 10000 for k in range(7)} - {0}) if legend(i)}
            for i in own:
                for x in (champ[str(p["championId"])][i], pooled[i]):
                    x[0] += 1
                    for o in own - {i}: x[1][o] += 1
    pack = lambda d, lo: {str(i): [n, {str(o): c for o, c in sorted(m.items())}] for i, (n, m) in sorted(d.items()) if n >= lo}
    out = {"about": __doc__.split("\n\n")[0] + f" {games} archived games.", "min": [MIN_CHAMP, MIN_POOLED],
           "champions": {c: v for c, v in ((c, pack(d, MIN_CHAMP)) for c, d in sorted(champ.items(), key=lambda x: int(x[0]))) if v},
           "pooled": pack(pooled, MIN_POOLED)}
    path = os.path.join(R, "research", "card-slots", "co-own.json")
    with open(path, "w") as fh: json.dump(out, fh, separators=(",", ":"))
    print(f"co-own: {games} games, {len(out['champions'])} champions, {len(out['pooled'])} pooled items -> {path} ({os.path.getsize(path) // 1024} KB)")


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(*sys.argv[1:])
