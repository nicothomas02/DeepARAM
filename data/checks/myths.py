#!/usr/bin/env python3
"""The Kitchen's "Myth or Real?" tab: player claims (data/checks/myth_claims.json) checked against real games.

Every test compares win rates *inside* a champion: an augment's (or item's) win rate on a champion minus that
champion's own average on the same table, so strong champions don't make their augments look strong. Groups are
pooled weighted by games. The 95% range uses the binomial spread of each cell (items: the biggest item's games,
since one game can hold several items of a group). Verdict:
  real     the whole range is on the claimed side and at least MIN_EFFECT points from zero
  small    the whole range is on the claimed side but under MIN_EFFECT: true, yet too small to matter much
  myth     the whole range is on the other side, or the whole range sits within MIN_EFFECT of zero (no real difference)
  unclear  anything else, or fewer than MIN_GAMES games
Win rates go with winning; they don't prove the augment or item causes the wins (players who pick it may play
differently). Writes data/checks/myths.json.

    python3 data/checks/myths.py
"""
import json
import math
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
PATCHES = ROOT / "data" / "aramhex" / "patches"
MIN_EFFECT = 0.01  # 1 win-rate point
MIN_GAMES = 1000
Z = 1.96


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


CHAMP_ID = {a: str(i) for a, i in load(ROOT / "web" / "src" / "data" / "champion-ids.json").items()}
CHAMP_LOWER = {a.lower(): i for a, i in CHAMP_ID.items()}
AUG_NAMES = load(ROOT / "web" / "src" / "data" / "augment-names.json")
ITEMS = load(ROOT / "simulator" / "data" / "items.json")["items"]
CHAMPS = load(ROOT / "simulator" / "data" / "champions.json")["champions"]
RANGED = {str(c["champion_id"]) for c in CHAMPS if c.get("ranged")}
MELEE = {str(c["champion_id"]) for c in CHAMPS if not c.get("ranged")}


def table(patch, name):
    p = PATCHES / patch / f"{name}.json"
    return load(p) if p.exists() else None


def aug_id(name, augs):
    """The id of an augment name that has the most games on this patch (old and new ids share names)."""
    ids = [k for k, v in AUG_NAMES.items() if v.lower() == name.lower()]
    if not ids:
        raise SystemExit(f"myth_claims.json: unknown augment {name!r}")
    games = {k: sum(c.get(k, [0])[0] for c in augs.values()) for k in ids}
    return max(ids, key=lambda k: games[k])


def norm_item(i):
    i = int(i)
    return i % 10000 if i >= 100000 else i


def cell(g, w, base):
    """Lift of one cell vs its champion's base win rate, with its variance."""
    p = w / g
    return p - base, p * (1 - p) / g


def pool(cells):
    """Games-weighted mean lift and its variance from (games, lift, var) cells."""
    n = sum(g for g, _, _ in cells)
    if not n:
        return 0, 0.0, 0.0
    lift = sum(g * l for g, l, _ in cells) / n
    var = sum((g / n) ** 2 * v for g, _, v in cells)
    return n, lift, var


def champ_base(rows):
    g = sum(v[0] for v in rows.values())
    return sum(v[1] for v in rows.values()) / g if g else None


def champ_set(spec):
    if spec == "ranged":
        return RANGED
    if spec == "melee":
        return MELEE
    if spec == "all" or spec is None:
        return None
    out = set()
    for a in spec:
        cid = CHAMP_LOWER.get(a.lower())
        if cid is None:
            raise SystemExit(f"myth_claims.json: unknown champion {a!r}")
        out.add(cid)
    return out


def augment_cells(augs, aug, champs):
    out = []
    for cid, rows in augs.items():
        if champs is not None and cid not in champs:
            continue
        if aug not in rows or rows[aug][0] < 30:
            continue
        base = champ_base(rows)
        g, w = rows[aug]
        l, v = cell(g, w, base)
        out.append((g, l, v))
    return out


def item_cells(items_tbl, item_ids, champs, field="items", base_of=None):
    out = []
    for cid, t in items_tbl.items():
        if champs is not None and cid not in champs:
            continue
        rows = t.get(field) or {}
        if base_of:
            base = base_of(cid, t)
        else:
            a = t.get("all") or [0, None]
            base = a[1] / a[0] if a[0] and a[1] is not None else champ_base(rows)
        if base is None:
            continue
        for k, (g, w) in rows.items():
            if norm_item(k) in item_ids and g >= 30:
                l, v = cell(g, w, base)
                out.append((g, l, v))
    return out


def verdict(n, effect, var, direction):
    se = math.sqrt(var)
    lo, hi = effect - Z * se, effect + Z * se
    if n < MIN_GAMES:
        v = "unclear"
    else:
        claimed_lo, claimed_hi = (lo, hi) if direction > 0 else (-hi, -lo)
        if claimed_lo >= MIN_EFFECT:
            v = "real"
        elif claimed_lo > 0 and claimed_hi <= MIN_EFFECT:
            v = "small"
        elif claimed_hi <= 0 or (lo >= -MIN_EFFECT and hi <= MIN_EFFECT):
            v = "myth"
        else:
            v = "unclear"
    return {"verdict": v, "games": n, "points": round(effect * 100, 1), "low": round(lo * 100, 1), "high": round(hi * 100, 1)}


def item_key_ids(keys):
    return {ITEMS[k]["id"] for k in keys if k in ITEMS}


def stat_items(stat):
    """Legendary items that give the stat (AP, crit...), from the Simulator's item list."""
    return {i["id"] for i in ITEMS.values() if (i.get("stats") or {}).get(stat) and i.get("cost", 0) >= 2200 and i.get("slot") != "boots"}


def test(c, live):
    patch = c.get("patch", live)
    kind = c["kind"]
    d = c.get("direction", 1)
    aug_tbl = table(patch, "augments")
    if kind == "augment_shift":
        a, b = table(c["from"], "augments"), table(c["to"], "augments")
        ia = aug_id(c["augment"], b)
        na, la, va = pool(augment_cells(a, ia, None))
        nb, lb, vb = pool(augment_cells(b, ia, None))
        return dict(verdict(min(na, nb), lb - la, va + vb, d), augments=[ia], patch=c["to"], since=c["from"])
    if kind in ("augment_group", "augment_on"):
        names = c["augment"] if isinstance(c["augment"], list) else [c["augment"]]
        ids = [aug_id(n, aug_tbl) for n in names]
        A = champ_set(c.get("a", c.get("champions")))
        cells_a = [x for i in ids for x in augment_cells(aug_tbl, i, A)]
        na, la, va = pool(cells_a)
        if kind == "augment_on":
            res = verdict(na, la, va, d)
        else:
            B = champ_set(c.get("b"))
            cells_b = [x for i in ids for x in augment_cells(aug_tbl, i, B) if True]
            if B is None:  # the rest of the champions
                cells_b = [x for i in ids for x in augment_cells({k: v for k, v in aug_tbl.items() if k not in A}, i, None)]
            nb, lb, vb = pool(cells_b)
            res = verdict(min(na, nb), la - lb, va + vb, d)
        champs = sorted(a for a, i in CHAMP_ID.items() if A is not None and i in A and isinstance(c.get("a", c.get("champions")), list))
        return dict(res, augments=ids, champions=champs, patch=patch)
    if kind == "augment_vs":
        ia, ib = aug_id(c["augment"], aug_tbl), aug_id(c["other"], aug_tbl)
        both = {cid for cid, rows in aug_tbl.items() if rows.get(ia, [0])[0] >= 30 and rows.get(ib, [0])[0] >= 30}
        na, la, va = pool(augment_cells(aug_tbl, ia, both))
        nb, lb, vb = pool(augment_cells(aug_tbl, ib, both))
        return dict(verdict(min(na, nb), la - lb, va + vb, d), augments=[ia, ib], patch=patch)
    if kind == "destiny_vs":
        dest = table(patch, "destiny")
        A = champ_set(c.get("champions"))

        wod = aug_id("Weapon of Destiny", aug_tbl)

        # Measured against all of the champion's Weapon of Destiny holders, as the site's Weapon of Destiny list does
        # (lib/weapon-of-destiny.ts baselines): the table's own `all` when it has wins, else the augment's row on the
        # champion. Averaging only the listed items forced a champion with one listed item (Hecarim) to zero lift.
        def base_of(cid, t):
            g, w = t.get("all") or [0, None]
            if g and w is not None:
                return w / g
            row = (aug_tbl.get(cid) or {}).get(wod)
            return row[1] / row[0] if row and row[0] else None

        ia = item_key_ids(c["a"])
        cells_a = item_cells(dest, ia, A, base_of=base_of)
        na, la, va = pool(cells_a)
        if c.get("b"):
            ib = item_key_ids(c["b"])
            nb, lb, vb = pool(item_cells(dest, ib, A, base_of=base_of))
            res = verdict(min(na, nb), la - lb, va + vb, d)
        else:
            res = verdict(na, la, va, d)
        return dict(res, items=sorted(ia | item_key_ids(c.get("b", []))), champions=c.get("champions", []), augments=[wod], patch=patch)
    if kind in ("item_group", "item_lift"):
        items = table(patch, "items")
        ids = stat_items(c["stat"]) if kind == "item_group" else item_key_ids([c["item"]])
        A = champ_set(c.get("champions"))
        cells = item_cells(items, ids, A)
        n, l, v = pool(cells)
        biggest = max((g for g, _, _ in cells), default=0)
        # One game can hold several items of the group: count the spread on the biggest item's games, not the sum.
        if kind == "item_group" and biggest:
            p = 0.5
            v = max(v, p * (1 - p) / biggest)
        used = sorted({norm_item(k) for cid, t in items.items() if A is None or cid in A for k, (g, _) in (t.get("items") or {}).items() if norm_item(k) in ids and g >= 30})
        return dict(verdict(n, l, v, d), items=used[:8], champions=c.get("champions", []), patch=patch)
    raise ValueError(kind)


def build():
    live = load(PATCHES / "index.json")["latest"]
    claims = load(HERE / "myth_claims.json")["claims"]
    out = []
    for c in claims:
        r = test(c, live)
        out.append({"id": c["id"], "claim": c["claim"], "kind": c["kind"], "direction": c.get("direction", 1), **r})
    return {"patch": live, "built": datetime.now(timezone.utc).strftime("%Y-%m-%d"), "myths": out}


def main():
    d = build()
    with open(HERE / "myths.json", "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
        f.write("\n")
    for m in d["myths"]:
        print(f"{m['verdict']:8} {m['points']:+5.1f} [{m['low']:+.1f},{m['high']:+.1f}] n={m['games']:>8} {m['id']}")


if __name__ == "__main__":
    main()
