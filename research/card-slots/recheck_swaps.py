"""Weekly re-check of the card slot swaps (Nico 2026-12-23, card "Re-check old card swaps against today's data rules?":
"Re-check weekly"): every swap in web/src/data/card-slot-swaps.json goes through today's gates on today's data again, and
a swap that no longer passes leaves the file. Swaps were only ever checked when they were made (Jinx's Collector -> Yun
Tal on 2026-12-04, before most of today's gates existed), and slot_swaps_rare.py re-checks old swaps for augment-led
buyers only.

The gates are slot_swaps_rare.py's (Nico's cards 2026-12-11 and 2026-12-12), real data only, no simulator veto and no
champion or item named anywhere:
  - pick: the replacement is bought in 2%+ of the champion's games (AramHex, the two patches item-real-lead pools);
    1-2% only with a real lead of 3+ SE and 2+ pts on augment-free games; under 1% never
  - lead: the champion's own players win more with the replacement than with the card item it replaces, in its own buy
    slot (bought earlier than the card item, or at most one slot later: item-buy-slot.json; Nico 2026-12-23 "Allow a
    swapped-in item that's usually bought earlier than the one it replaces?": yes): gap > 1 pt + 2 SE, on today's real
    leads (research/calibration/real_lead.py build(): AramHex latest two patches, selection offsets), and again on
    augment-free games (data/estimates/augment_free.json, daily in fill.yml)
  - augments: the replacement's buyers are not augment-led (40%+ of the role's buyers hold an augment that drives it)
    and no single augment drives it (held by 14%+ of its buyers at 4x+ the usual rate, z 5+); an old swap stays when
    the card item it would bring back answers an enemy team (slot_swaps_rare.py's rule for old swaps). Those measures
    pool every champion of the style, so a swap also stays when the champion's own players win more with the
    replacement inside 80%+ of their augment groups (4+) on today's two patches (aug_groups.py, aug-groups.json; 2026-12-24:
    Briar's Overlord's Bloodmail leads in every one of her common augment groups, Steel Your Heart's included)
  - an item that only pays off against one enemy team stays an in-game option, not a card swap
  - bought next to it, not in its place (Nico 2026-12-24, Jinx: Hexoptics C44 had taken Infinity Edge's slot, but 81% of
    her Hexoptics buyers kept Infinity Edge): when most of the replacement's buyers also own the card item, beyond noise
    (95% lower bound of the share above CO_OWN; owner archive, co_own.py: the champion's own buyers (8+) on top of
    every champion's share weighted as CO_OWN_PRIOR buyers, else every champion's 20+), its lead was earned as an
    extra item, so the card item stays and the replacement moves to the card item it beats by the most where it does
    pass every gate (never one its buyers also mostly keep), else it leaves
  - same role or game limit: the replacement never sits next to a same-role item (role-pairs.json, item-substitutes.json)
    or an item of its limit group (item-limits.json) on today's card with its other swaps (where the card item is on it)
Buy slots are item-buy-slot.json's (the archive's median slot, the champion's own where it differs); a slot that
isn't known doesn't block.
The augment and enemy-team measures (aug-led*.json, item-circumstances.json) come from the owner archive on the XPS and
are the last ones committed; everything else is today's data.

It only drops: a new swap needs slot_swaps_rare.py's candidate lists (research/rare-items/rare.py on the archive), so
additions stay with that script.

    python3 research/card-slots/recheck_swaps.py <cards-before-swaps.json> [--dry]
    cards-before-swaps.json: cd web && npx vite-node --config vitest.config.ts scripts/dump-cards.ts <out> none
Writes web/src/data/card-slot-swaps.json (unless --dry) and research/card-slots/recheck-log.json.
"""
import datetime, json, math, os, sys

R = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(R, "research", "calibration"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import real_lead  # noqa: E402
import aug_groups as AG  # noqa: E402

P = lambda *a: os.path.join(R, *a)
load = lambda *a: json.load(open(P(*a)))
SWAPS = P("web", "src", "data", "card-slot-swaps.json")
LOG = P("research", "card-slots", "recheck-log.json")
# slot_swaps_rare.py's bars: 2% pick floor; 1-2% needs RARE_Z SEs and RARE_GAP pts augment-free; lead 1 pt + 2 SE
PICK, LOW_PICK, RARE_Z, RARE_GAP, MARGIN, SES = 0.02, 0.01, 3, 2, 1, 2
LED_SHARE, DRIVER_SHARE, DRIVER_LIFT, DRIVER_Z = 0.4, 0.14, 4, 5
CO_OWN = 0.5
# every champion's co-own share counts as this many of the champion's own buyers (co_own.py's pooled minimum)
CO_OWN_PRIOR = 20
# an augment screen hit doesn't drop a replacement that leads the card item in AUG_GROUPS_SHARE of the champion's own
# augment groups (AUG_GROUPS_MIN or more, weighted lead above 0) on both of aug-groups.json's patches (aug_groups.py)
AUG_GROUPS_MIN, AUG_GROUPS_SHARE = 4, 0.8
b = lambda i: int(i) % 10000


def pooled_picks(patch):
    """champion id -> {item: share of the champion's games} over the patches real_lead pooled."""
    games, champ = {}, {}
    for p in patch.split("+"):
        for cid, v in load("data", "aramhex", "patches", p, "items.json").items():
            champ[cid] = champ.get(cid, 0) + v["all"][0]
            g = games.setdefault(cid, {})
            for i, (n, _) in v["items"].items():
                g[b(i)] = g.get(b(i), 0) + n
    return {c: {i: n / champ[c] for i, n in g.items()} for c, g in games.items() if champ.get(c)}


def main(cards_path, dry=False):
    cur = json.load(open(SWAPS))
    cards = json.load(open(cards_path))["champions"]
    alias_of = {str(v["id"]): a for a, v in cards.items()}
    card_of = {str(v["id"]): [b(i) for i in v["card"]] for v in cards.values()}
    lead = real_lead.build()
    picks = pooled_picks(lead["patch"])
    AF = load("data", "estimates", "augment_free.json")["champions"]
    slots = load("web", "src", "data", "item-buy-slot.json")
    simc = load("simulator", "data", "champions.json")["champions"]
    role_of = {str(c["champion_id"]): c.get("role") for c in simc}
    led = {}
    for f in ("research/card-slots/common/aug-led-common.json", "research/rare-items/aug-led.json"):
        led.update(load(*f.split("/")))
    circ_all = load("research", "rare-items", "item-circumstances.json")
    co = load("research", "card-slots", "co-own.json")
    # a moved replacement never takes a must-have's place (core-strictness.json: the page keeps them in every path)
    must = {a.lower(): {b(i) for i in v.get("must", [])} for a, v in load("web", "src", "data", "core-strictness.json")["champions"].items()}
    dd_dir = sorted(d for d in os.listdir(P("web", "public", "assets", "dd")) if d[0].isdigit())[-1]
    ddi = load("web", "public", "assets", "dd", dd_dir, "data", "en_US", "item.json")["data"]
    # item-circumstances.json is keyed by the champion's measured build style (AP / AD / Tank, circumstances.py writes
    # champion-styles.json beside it), not Riot's class tag: looked up by tag (Fighter, Mage...), every non-tank
    # champion only ever got the All pool (fixed 2026-12-24)
    style = load("research", "rare-items", "champion-styles.json")
    name = lambda i: ddi.get(str(b(i)), {}).get("name", str(i))
    role = load("web", "src", "data", "role-pairs.json")
    pairs = {frozenset((b(x), b(y))) for x, y in role["pairs"] + load("web", "src", "data", "item-substitutes.json")["pairs"]}
    exempt = {c: {frozenset((b(x), b(y))) for x, y in ps} for c, ps in role["exempt"].items()}
    limits = [{b(i) for i in g["items"]} for g in load("web", "src", "data", "item-limits.json") if g.get("max", 1) == 1]

    def circ(cid, i):
        return circ_all.get(f"{style.get(cid, '')}:{b(i)}") or circ_all.get(f"All:{b(i)}")

    def aug_driven(cid, i):
        p = circ(cid, i)
        return bool(p) and any(obs >= DRIVER_SHARE * p["n"] and lift >= DRIVER_LIFT and z >= DRIVER_Z for _, _, obs, _, lift, z in p["augs"])

    def enemy_cond(cid, i):
        p = circ(cid, i)
        if not p: return None
        z = lambda k: p[k][0] / p[k][1] if p[k][1] else 0
        if z("emag") >= 3 and p["emag"][0] >= 0.03: return "vs magic damage"
        if z("emark") >= 3: return "vs marksmen"
        if z("etank") >= 3: return "vs tanks"
        return None

    def slot(alias, i):
        s = (slots["champions"].get(alias.lower()) or {}).get(str(b(i)))
        return s if s is not None else slots["items"].get(str(b(i)))

    def clash(alias, x, y):
        k = frozenset((b(x), b(y)))
        return len(k) == 2 and ((k in pairs and k not in exempt.get(alias.lower(), set())) or any(b(x) in g and b(y) in g for g in limits))

    def wilson_low(p, n, z=1.96):
        return (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)

    # aug-groups.json counts only for today's two patches (a refresh that failed leaves an older file: Codex review of
    # #1536); a swap an augment screen hits that it has no rows for is measured here and saved back (Akshan's swap that
    # first hit the screen this week had none, so the waiver could never apply to it)
    ag_patches = AG.patches_now()
    ag_pairs, ag_new = AG.load(ag_patches), [0]

    def aug_groups(cid, f, l):
        """"leads in a of g augment groups (patch)" when the lead holds inside the champion's augment groups, else None."""
        key = f"{cid}:{b(f)}:{b(l)}"
        if any(p not in (ag_pairs.get(key) or {}) for p in ag_patches):
            if not AG.refresh(ag_pairs, {cid: [(b(f), b(l))]}, ag_patches): ag_new[0] += 1
        e = ag_pairs.get(key) or {}
        if any(p not in e for p in ag_patches): return None
        for p in ag_patches:
            g, a, lead_ = e[p]
            if g < AUG_GROUPS_MIN or a < AUG_GROUPS_SHARE * g or not lead_ or lead_ <= 0: return None
        return "; ".join(f"leads in {e[p][1]} of {e[p][0]} of its augment groups on {p} ({e[p][2]:+.1f})" for p in ag_patches)

    def co_own(cid, f, l):
        """(share of the replacement's buyers who also own the card item, buyers, scope) or None (too few buyers).
        The champion's own buyers count on top of every champion's share, weighted as CO_OWN_PRIOR buyers: a few own
        buyers move it only a little (2026-12-26: Yunara's 9 Hexoptics C44 buyers, 6 with Infinity Edge, had let the
        swap through for want of evidence although 176 of every champion's 203 keep Infinity Edge), many decide it."""
        own, pooled = co["champions"].get(cid, {}).get(str(b(l))), co["pooled"].get(str(b(l)))
        has = lambda r: r[1].get(str(b(f)), 0)
        if own and pooled:
            p = has(pooled) / pooled[0]
            return (has(own) + CO_OWN_PRIOR * p) / (own[0] + CO_OWN_PRIOR), own[0] + CO_OWN_PRIOR, "its and all champions'"
        r, scope = (own, "its") if own else (pooled, "all champions'")
        return (has(r) / r[0], r[0], scope) if r else None

    def check(cid, f, l):
        """(verdict, why, numbers): verdict "keep" or "drop"."""
        alias = alias_of.get(cid, cid)
        L = lead["champions"].get(cid, {})
        F, Lr = L.get(str(b(f))), L.get(str(b(l)))
        pk = picks.get(cid, {}).get(b(l), 0)
        num = {"pick": round(100 * pk, 2)}
        if not F or not Lr:
            return "drop", "no real lead today (under 300 games on the pooled patches)", num
        gap, se = Lr[0] - F[0], math.hypot(F[1], Lr[1])
        h = AF.get(cid, {}).get("hold", {})
        A, C = h.get(str(b(l)), [0, 0]), h.get(str(b(f)), [0, 0])
        free_gap = gap - (A[1] - C[1])
        free_se = se / max(0.3, 1 - max(A[0], C[0])) ** 0.5
        num.update(gap=round(gap, 1), se=round(se, 2), z=round(gap / se, 1) if se else None, free_gap=round(free_gap, 1),
                   slots=[slot(alias, f), slot(alias, l)])
        if pk < LOW_PICK:
            return "drop", "under 1% of the champion's games", num
        sf, sl = num["slots"]
        # Nico 2026-12-23 ("Allow a swapped-in item that's usually bought earlier than the one it replaces?": yes): a
        # replacement bought earlier than the card item passes however early; one bought later stays within one slot
        if sf is not None and sl is not None and sl - sf > 1:
            return "drop", f"bought later than the card item's slot (slot {sl} vs {sf})", num
        if gap - MARGIN - SES * se < 0:
            return "drop", "real lead under 1 pt + 2 SE", num
        if free_gap - MARGIN - SES * free_se < 0:
            return "drop", "lead under 1 pt + 2 SE on augment-free games", num
        if pk < PICK and not (gap / se >= RARE_Z and free_gap >= RARE_GAP):
            return "drop", "1-2% of games without a 3 SE and 2 pt augment-free lead", num
        why = None
        if ((led.get(f"{role_of.get(cid)}:{b(l)}") or {}).get("led_share") or 0) >= LED_SHARE: why = "augment-led buyers (40%+)"
        elif aug_driven(cid, l): why = "an augment drives it (14%+ of buyers)"
        ag_why = why and aug_groups(cid, f, l)
        if ag_why:
            num["aug_groups"] = ag_why
            why = None
        if why:
            if enemy_cond(cid, f): return "keep", f"{why}, but the card item it would bring back answers an enemy ({enemy_cond(cid, f)})", num
            return "drop", why, num
        if enemy_cond(cid, l):
            return "drop", f"pays off only {enemy_cond(cid, l)}: an in-game option", num
        c = co_own(cid, f, l)
        if c and wilson_low(c[0], c[1]) > CO_OWN:
            num["co_own"] = [round(c[0], 2), c[1]]
            return "move", f"{c[0]:.0%} of {c[1]} of {c[2]} buyers also own {name(f)}: bought next to it, not in its place", num
        return "keep", "passes", num

    rows, out = [], {}
    for cid, m in cur["champions"].items():
        alias = alias_of.get(cid, cid)
        card = card_of.get(cid, [])
        kept, moved = {}, []
        # largest real gap first, so a same-role or limit clash between two swaps keeps the stronger one
        order = sorted(m.items(), key=lambda x: -((lead["champions"].get(cid, {}).get(str(b(x[1]))) or [0])[0] - (lead["champions"].get(cid, {}).get(str(b(x[0]))) or [0])[0]))
        for f, l in order:
            v, why, num = check(cid, f, l)
            # only where the card item is on today's card: a swap whose card item isn't there acts on another tab's
            # 5th/6th picks, where the page's own role and limit checks (rolePairPicks, clashWith) guard it
            if v == "keep" and b(f) in card:
                on = [kept.get(str(i), i) for i in card if i != b(f)]
                hit = next((o for o in on if clash(alias, l, o)), None)
                if hit is not None:
                    v, why = "drop", f"same role or limit group as {name(hit)} on the card"
            if v == "keep": kept[str(f)] = l
            elif v == "move" and b(f) in card: moved.append((f, l, why))
            rows.append(dict(champion=alias, id=int(cid), card_item=name(f), card_id=int(f), swap=name(l), swap_id=int(l),
                             on_card=b(f) in card, verdict="drop" if v == "move" else v, why=why, **num))
        # bought next to the card item: the card item stays, and the replacement takes the card item it beats by the
        # most where it passes every gate and doesn't clash with the card as swapped (the card item it left included)
        for f, l, why0 in moved:
            if l in kept.values(): continue
            best = None
            for g in card:
                if g == b(f) or str(g) in kept or g in kept.values() or g in must.get(alias.lower(), set()): continue
                v, why, num = check(cid, g, l)
                if v != "keep": continue
                on = [kept.get(str(i), i) for i in card if i != g]
                if any(clash(alias, l, o) for o in on): continue
                if best is None or num["gap"] > best[1]["gap"]: best = (g, num)
            if best:
                g, num = best
                kept[str(g)] = l
                rows.append(dict(champion=alias, id=int(cid), card_item=name(g), card_id=int(g), swap=name(l), swap_id=int(l),
                                 on_card=True, verdict="keep", why=f"moved from {name(f)} ({why0})", moved_from=int(f), **num))
        if kept: out[cid] = {**{f: kept[f] for f in m if f in kept}, **{f: v for f, v in kept.items() if f not in m}}
    dropped = [r for r in rows if r["verdict"] == "drop"]
    today = datetime.date.today().isoformat()
    note = (f" Re-checked weekly since 2026-12-23 (Nico's card 'Re-check old card swaps against today's data rules?', "
            f"research/card-slots/recheck_swaps.py, fill.yml): every swap goes through today's gates on today's data again and "
            f"leaves when it no longer passes; last run {today} on AramHex {lead['patch']}.")
    cur["about"] = cur["about"].split(" Re-checked weekly since")[0] + note
    cur["champions"] = out
    if ag_new[0]: AG.save(ag_pairs, ag_patches)
    if not dry:
        with open(SWAPS, "w") as fh: json.dump(cur, fh, indent=0)
    with open(LOG, "w") as fh:
        json.dump(dict(date=today, patch=lead["patch"], kept=len(rows) - len(dropped), dropped=len(dropped), swaps=rows), fh, indent=1)
    print(f"card slot swaps re-checked on AramHex {lead['patch']}: kept {len(rows) - len(dropped)}, dropped {len(dropped)} of {len(rows)}")
    for r in dropped: print(f"  drop {r['champion']:<13} {r['card_item']} -> {r['swap']}: {r['why']}")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--dry"]
    if len(args) != 1: sys.exit(__doc__)
    main(args[0], "--dry" in sys.argv)
