"""Automatic champion page review, step 2: read every page the way Nico did by hand on 2026-12-04 and flag what he would.

Input: dump.ts output (what each page shows). Output: a ranked findings list (JSON + Markdown).
Checks (each generic, no champion-specific rules):
  style-empty    a build tab / Recommended / Tier List style with no item of that style in its core (Briar "Crit")
  style-mismatch a tab whose label and its own items' style (the tab icon, pathStyle) disagree
  style-none     a shown path whose items have no clear style (no icon)
  off-style      an item in a styled path that counts toward none of the path's styles but toward another damage
                 style or only enchanter (Moonstone on AP Seraphine)
  grows-late     an item that grows while held (engine STACKING) placed 4th or later (Hubris last on Caitlyn)
  thin-item      a card item below the own-item bar: under 0.5% of the champion's games or 1,000 games
  skill-thin     the shown skill order beats the most played one on a lead within noise
Severity: 3 = visibly wrong on the page, 2 = likely wrong, 1 = worth a look.

Run: python3 research/page-review/review.py /tmp/page-review/pages.json /tmp/page-review/findings
"""
import json
import math
import sys
from pathlib import Path

STACKING = {6697, 3084, 3070, 3004, 3003, 3119}  # web/src/lib/engine/build-engine.ts STACKING
DAMAGE = {"crit", "onhit", "lethality", "ap", "fighter"}
MIN_PICK, MIN_GAMES = 0.005, 1000  # site-wide own-item bar (OWN_ITEM_SHARE, OWN_ITEM_MIN); 1%+ card swaps are gated by real z>=1.96 + sim (card thread, PR 1061)
LABEL = {"crit": "Crit", "onhit": "On-hit", "ap": "AP", "lethality": "Lethality", "fighter": "Fighter", "tank": "Tank", "enchanter": "Enchanter"}


def load(path):
    d = json.loads(Path(path).read_text())
    return d["champions"], {int(k): v for k, v in d["items"].items()}


def se(p, n):
    return math.sqrt(max(p * (1 - p), 1e-9) / max(n, 1))


def paths(c):
    """Every build path the page shows: (where, label style or None, ordered legendaries)."""
    out = []
    # the card shows the core, then its 4th-6th picks (ItemRow.full: realFullPicks / slot swaps), not `rest`
    full = lambda r: list(r["items"]) + [i for i in (r.get("picks") or r.get("rest") or []) if i not in r["items"]]
    if c["builds"]:
        for b in c["builds"]:
            out.append((f"tab {('Niche: ' if b['niche'] else '') + LABEL.get(b['style'], b['style'])}", b["style"], full(b["core"]), b))
    else:
        out.append(("card", c["coreStyle"], full(c["core"][0]), None))
    if c.get("popular"):
        out.append(("Most popular", None, full(c["popular"]), None))
    if c.get("recommended"):
        out.append(("Recommended", c["recommended"]["style"], full(c["recommended"]["core"]), None))
    return out


def review(champs, items):
    styles = lambda i: set(items.get(i, {}).get("styles", []))
    name = lambda i: items.get(i, {}).get("name", str(i))
    single = lambda c: {r["items"][0]: r for r in c["items"] if len(r["items"]) == 1}
    F = []

    def add(c, check, sev, where, text, **kw):
        F.append({"champion": c["name"], "alias": c["alias"], "check": check, "severity": sev, "where": where, "text": text, **kw})

    for c in champs:
        rows = single(c)
        seen_thin = set()
        for where, st, path, b in paths(c):
            core = path[:3]
            ps = b["pathStyle"] if b else None
            # style labels
            if b is not None:
                if st and not any(st in styles(i) for i in core):
                    add(c, "style-empty", 3, where, f"{LABEL.get(st, st)} tab, but none of its core items is a {LABEL.get(st, st)} item ({', '.join(map(name, core))})")
                elif ps and st and ps != st:
                    add(c, "style-mismatch", 2, where, f"tab says {LABEL.get(st, st)}, its items read as {LABEL.get(ps, ps)} ({', '.join(map(name, core))})")
                elif ps is None:
                    add(c, "style-none", 1, where, f"items have no clear style ({', '.join(map(name, core))})")
            elif where == "Recommended" and st is None:
                add(c, "style-none", 1, where, f"Recommended path has no clear style ({', '.join(map(name, core))})")
            # off-style items in a styled path
            if st:
                allowed = {st} | ({"fighter", "tank"} if st in ("fighter", "tank") else set())
                for k, i in enumerate(path):
                    s = styles(i)
                    if not s or s & allowed:
                        continue
                    other = s & DAMAGE
                    if other or s == {"enchanter"}:
                        add(c, "off-style", 2 if k < 3 else 1, where, f"{name(i)} (slot {k + 1}) counts as {', '.join(sorted(LABEL.get(x, x) for x in s))}, not {LABEL.get(st, st)}", item=i, slot=k + 1)
            # items that grow while held, bought late
            for k, i in enumerate(path):
                if i % 10000 in STACKING and k >= 3:
                    add(c, "grows-late", 3 if k >= 4 else 2, where, f"{name(i)} grows while held but sits in slot {k + 1}", item=i, slot=k + 1)
            # thin items on the card
            # niche tabs are rare by design (badged "Niche"), so only main tabs and the card paths count here
            for k, i in enumerate(path if not (b and b["niche"]) else []):
                r = rows.get(i)
                if r is None or (i, where) in seen_thin:
                    continue
                pr, g = r["pickRate"], r["games"] or 0
                if pr < MIN_PICK or g < MIN_GAMES:
                    seen_thin.add((i, where))
                    add(c, "thin-item", 3 if pr < 0.002 or g < 300 else 2, where, f"{name(i)} (slot {k + 1}) is in {pr:.1%} of games ({g:,} games), win {r['winRate']:.1%} ± {se(r['winRate'], g):.1%}", item=i, slot=k + 1, pick=pr, games=g)
        # tier list row vs the card's first tab
        if c["tierStyle"] and c["builds"]:
            first = c["recommended"]["style"] if c.get("recommended") else None
            first = first or c["coreStyle"]
            if first and c["tierStyle"] != first:
                add(c, "style-mismatch", 2, "Tier List row", f"row says {LABEL.get(c['tierStyle'])}, card's first path reads {LABEL.get(first)}")
        # skill order: shown first vs most played
        sk = c["skills"]
        if len(sk) > 1:
            top, most = sk[0], max(sk, key=lambda s: s["pickRate"])
            if top is not most and top["max"][0] != most["max"][0]:
                n1, n2 = top["games"] or 1, most["games"] or 1
                gap = top["winRate"] - most["winRate"]
                z = gap / math.sqrt(se(top["winRate"], n1) ** 2 + se(most["winRate"], n2) ** 2)
                if z < 1.96:
                    add(c, "skill-thin", 2 if n1 < 30 else 1, "Skill order", f"shows {'>'.join(top['max'])} max ({n1} games, {top['winRate']:.0%}) over the most played {'>'.join(most['max'])} ({n2} games, {most['winRate']:.0%}); lead within noise (z {z:.1f})")
    F.sort(key=lambda f: (-f["severity"], f["check"], f["champion"]))
    return F


def main():
    champs, items = load(sys.argv[1])
    out = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/page-review/findings")
    F = review(champs, items)
    out.with_suffix(".json").write_text(json.dumps(F, indent=1))
    by = {}
    for f in F:
        by.setdefault(f["check"], []).append(f)
    lines = [f"# Champion page review: {len(F)} flags on {len({f['champion'] for f in F})} of {len(champs)} champions", ""]
    for chk, fs in sorted(by.items(), key=lambda kv: (-max(f["severity"] for f in kv[1]), kv[0])):
        lines += [f"## {chk} ({len(fs)})", ""]
        lines += [f"- [{f['severity']}] **{f['champion']}** · {f['where']}: {f['text']}" for f in fs]
        lines.append("")
    out.with_suffix(".md").write_text("\n".join(lines))
    print("\n".join(f"{k}: {len(v)}" for k, v in by.items()))


if __name__ == "__main__":
    main()
