"""Fight simulator check: read a folder of fight replays (mayhem_sim --all --trace-dir) and list what looks wrong.

Mechanics (the fight's own events):
  cooldown   an ability cast again sooner than its cooldown allows (with the build's haste)
  cc         a cast or attack while you are stunned, knocked up, silenced... (the game doesn't allow it)
  range      a cast aimed farther than the ability reaches
  hp         an enemy's Health after a hit that doesn't follow from the hit, or damage after it died
  total      the fight's damage total doesn't add up to its damage events
  numbers    negative, missing or impossible values (Health above max, NaN)
  speed      someone moving faster than any dash (a jump in the positions)
Visuals (the replay's 3D effects in web/public/assets/vfx and its summons):
  effects    a champion or an ability the replay has no in-game effect for
  object     something the champion leaves on the map (Azir's soldiers, Zyra's plants, Heimerdinger's turrets...)
             that the replay never shows, or shows only as an icon
  linger     an effect still on screen well after the game would have ended it, worked out with the
             replay's own rules (effects3d.js: lifetimes, emitterLinger, particleLinger, when the part ends)

Logic testing only: this never changes numbers or ranks builds. Usage:
  python3 simulator/tools/fight_check.py TRACE_DIR [--vfx web/public/assets/vfx] [--json out.json] [--md out.md]
"""
import argparse, glob, json, math, os, sys
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Things a champion's kit leaves on the map, from the League wiki's ability pages (slot, model name in
# web/public/assets/map3d/summons.json once the replay draws it, what it is).
OBJECTS = {
    "Azir": ("W", "azirsoldier", "Sand Soldiers"),
    "Annie": ("R", "tibbers", "Tibbers"),
    "Ivern": ("R", "daisy", "Daisy"),
    "Viego": ("P", "viegosoul", "souls"),
    "Malzahar": ("W", "voidling", "Voidlings"),
    "Yorick": ("W", "yorickghoul", "Mist Walkers and the Maiden"),
    "Heimerdinger": ("Q", "heimerturret", "H-28 turrets"),
    "Zyra": ("P", "zyraplant", "plants"),
    "Shaco": ("W", "jackinthebox", "Jack in the Boxes"),
    "Illaoi": ("P", "illaoitentacle", "tentacles"),
    "Naafiri": ("P", "naafiripackmate", "Packmates"),
    "Orianna": ("P", "oriannaball", "the Ball"),
    "Syndra": ("Q", "syndrasphere", "Dark Spheres"),
    "Teemo": ("R", "teemomushroom", "Noxious Traps"),
    "Caitlyn": ("W", "caitlyntrap", "Yordle Snap Traps"),
    "Jhin": ("E", "jhintrap", "Captive Audience traps"),
    "Nidalee": ("W", "nidaleetrap", "Bushwhack traps"),
    "Maokai": ("E", "maokaisapling", "Sapling Toss saplings"),
    "Thresh": ("W", "threshlantern", "Dark Passage lantern"),
}
HARD_CC = {"stun", "knockup", "charm", "fear", "taunt", "sleep", "suppress", "polymorph", "silence", "airborne"}
MAX_SPEED = 3500  # game units a second: faster than any dash in the kits the simulator models


def visible_end(e, qdur, kill):
    """Seconds after a part starts that this emitter's last particle is gone (effects3d.js emit())."""
    delay = e.get("delay", 0) or 0
    active = max(0.05, qdur or 1) if (e.get("dur", 0) or 0) < 0 else (e.get("dur", 0) or 0)
    life = max(0.05, (qdur or 1) - delay) if (e.get("life", 0) or 0) < 0 else max(0.02, e.get("life", 0) or 0)
    stream = (e.get("rate", 0) or 0) > 0
    natural = delay + (active if stream else 0) + life
    endless = life >= 30 or natural >= 30
    k = kill if kill is not None else (max(0.05, qdur or 1) if endless else None)
    if k is None:
        return natural
    # After the emitter stops each particle still dies at its own life, so linger never keeps one past it; one
    # built to live until killed (30 s or more) goes at the kill (effects3d.js emit()).
    el, lg = (0, 0) if life >= 30 else (e.get("el", 0) or 0, min(e.get("lg", 0) or 0, life))
    return min(natural, k + el + lg)


class Vfx:
    def __init__(self, folder):
        self.folder = folder
        idx = json.load(open(os.path.join(folder, "index.json"))) if os.path.exists(os.path.join(folder, "index.json")) else {}
        self.index = idx.get("champions", {})
        self.cache = {}

    def get(self, champ):
        key = champ.lower()
        if key not in self.cache:
            f = self.index.get(key)
            self.cache[key] = json.load(open(os.path.join(self.folder, f))) if f and os.path.exists(os.path.join(self.folder, f)) else None
        return self.cache[key]

    def part_end(self, champ, slot, role, qdur, kill):
        d = self.get(champ)
        roles = d and d.get("slots", {}).get(slot)
        if not roles or role not in roles or not isinstance(roles[role], list):
            return None
        end = 0.0
        for si in roles[role]:
            for e in d["systems"][si]["emitters"]:
                end = max(end, visible_end(e, qdur, kill))
        return end


def finite(x):
    return isinstance(x, (int, float)) and not (isinstance(x, float) and (math.isnan(x) or math.isinf(x)))


def load_kits():
    path = os.path.join(ROOT, "simulator", "data", "champions.json")
    try:
        return {c["id"]: {a["slot"]: a for a in c.get("abilities", [])} for c in json.load(open(path))["champions"]}
    except Exception:
        return {}


# Kit fields that let an ability come back sooner than its cooldown on purpose (recasts, refunds, resets).
SOONER = ("casts", "refund", "cast_for_refund", "attack_cdr", "as_cd_per", "variants", "toggle", "crit_refund", "ready_delay")


def check_trace(champ, tr, vfx, summons_known, kits=None):
    out = []
    kit = (kits or {}).get(champ, {})
    add = lambda kind, what, t=None, detail="": out.append({"champion": champ, "check": kind, "what": what, "t": t, "detail": detail})
    ev = tr.get("events", [])
    geo = {a["slot"]: a for a in tr.get("abilities", [])}
    fight = tr.get("fight", {})

    # Positions over time, per uid (-1: you).
    pos = defaultdict(list)
    for e in ev:
        if e.get("k") == "pos":
            p = e.get("p", [])
            for i in range(0, len(p) - 2, 3):
                pos[int(p[i])].append((e["t"], p[i + 1], p[i + 2]))

    def at(uid, t):
        best = None
        for s in pos.get(uid, []):
            if s[0] <= t + 1e-6:
                best = s
            else:
                break
        return best

    # ---- mechanics ----
    my_cc = [e for e in ev if e.get("k") == "cc"]
    last_cast, soon = {}, defaultdict(list)
    for e in ev:
        if e.get("k") != "cast":
            continue
        s, t = e.get("s"), e["t"]
        a = geo.get(s, {})
        cd = a.get("build_cooldown") or a.get("cooldown") or 0
        if s in last_cast and cd >= 2 and not a.get("passive") and not any(kit.get(s, {}).get(k) for k in SOONER):
            gap = t - last_cast[s]
            if gap < 0.8 * cd - 0.05:
                soon[s].append((gap, t, cd))
        last_cast[s] = t
        for c in my_cc:
            if c.get("x", "stun") in HARD_CC and c["t"] + 0.05 < t < c.get("a", c["t"]) - 0.05:
                add("cc", f"{s} cast while {c.get('x', 'stunned')} ({c['t']:.2f}-{c.get('a', 0):.2f} s)", t)
                break
        rng = a.get("range") or 0
        me = at(-1, t)
        moves = (kit.get(s, {}).get("geometry") or {}).get("move")
        if me and not moves and 0 < rng < 5000 and e.get("ax") is not None and e.get("x") in ("line", "circle", "cone", "single"):
            d = math.hypot(e["ax"] - me[1], e["ay"] - me[2])
            if d > rng * 1.15 + 150 and e.get("x") != "line":
                add("range", f"{s} aimed {d:.0f} away (range {rng:g})", t)
    for s, rows in soon.items():
        gap, t, cd = min(rows)
        add("cooldown", f"{s} cast {len(rows)} times sooner than its {cd:g} s cooldown (shortest gap {gap:.2f} s)", t)
    for e in ev:
        if e.get("k") != "attack":
            continue
        start = e["t"] - (e.get("a") or 0)  # the wind-up began then: an attack begun before the crowd control landed is fine
        for c in my_cc:
            if c.get("x", "stun") in HARD_CC - {"silence"} and c["t"] + 0.05 < start < c.get("a", c["t"]) - 0.05:
                add("cc", f"attack while {c.get('x', 'stunned')}", e["t"])
                break

    hp, dead = {}, {}
    total = 0.0
    for e in ev:
        k = e.get("k")
        if k == "spawn":
            hp[e["u"]] = e.get("hp")
            dead.pop(e["u"], None)
            if not finite(e.get("hp")) or e.get("hp", 0) > e.get("max", 0) + 1e-6:
                add("numbers", f"{e.get('x')} spawns with Health {e.get('hp')} of {e.get('max')}", e["t"])
        elif k == "damage":
            a = e.get("a")
            if not finite(a) or a < 0:
                add("numbers", f"damage {a}", e["t"])
                continue
            total += a
            u = e.get("u")
            if u in dead:
                add("hp", f"damage to an enemy that died at {dead[u]:.2f} s", e["t"])
            prev = hp.get(u)
            if prev is not None and finite(e.get("hp")):
                want = max(0.0, prev - a)
                if abs(e["hp"] - want) > max(1.0, 0.01 * (e.get("max") or 1)) and e["hp"] > want:
                    add("hp", f"Health {prev:.0f} - {a:.0f} left {e['hp']:.0f}", e["t"])
            hp[u] = e.get("hp")
        elif k == "kill":
            dead[e.get("u")] = e["t"]
        elif k in ("self", "death"):
            if finite(e.get("hp")) and finite(e.get("max")) and e["hp"] > e["max"] + 1:
                add("numbers", f"your Health {e['hp']:.0f} above max {e['max']:.0f}", e["t"])
            if finite(e.get("hp")) and e["hp"] < -1:
                add("numbers", f"your Health {e['hp']:.0f}", e["t"])
    want_total = fight.get("total_damage")
    if finite(want_total) and want_total > 0 and abs(total - want_total) > max(5.0, 0.01 * want_total):
        add("total", f"damage events add up to {total:.0f}, the fight says {want_total:.0f}")

    casts_at = [e["t"] for e in ev if e.get("k") == "cast"]
    for uid, samples in pos.items():
        if uid != -1:
            continue  # enemies' dashes and blinks aren't in the trace
        for (t0, x0, y0), (t1, x1, y1) in zip(samples, samples[1:]):
            if any(t0 - 0.6 <= c <= t1 + 0.05 for c in casts_at):
                continue  # a dash or blink of yours
            if t1 - t0 > 1e-3:
                v = math.hypot(x1 - x0, y1 - y0) / (t1 - t0)
                if v > MAX_SPEED and t1 - t0 < 1.0:
                    who = "you" if uid == -1 else f"enemy {uid}"
                    add("speed", f"{who} moved {math.hypot(x1 - x0, y1 - y0):.0f} units in {t1 - t0:.2f} s", t1)
                    break

    # ---- visuals ----
    data = vfx.get(champ)
    cast_slots = {e.get("s") for e in ev if e.get("k") == "cast"}
    if data is None:
        add("effects", "no in-game effects at all (2D shapes only)")
    else:
        for s in sorted(cast_slots):
            if s not in data.get("slots", {}):
                add("effects", f"{s} has no in-game effect")
    if champ in OBJECTS:
        slot, model, name = OBJECTS[champ]
        shown = any(e.get("k") == "summon" and e.get("x") == model for e in ev)
        if not shown:
            add("object", f"{name} ({slot}) never appear in the replay")
        elif model not in summons_known:
            add("object", f"{name} ({slot}) are drawn as an icon only (no 3D model yet)")
    if data is not None:
        seen = set()
        for e in ev:
            if e.get("k") != "cast":
                continue
            s = e.get("s")
            roles = data.get("slots", {}).get(s) or {}
            castt, lock, fl = e.get("a", 0) or 0, e.get("lock", 0) or 0, e.get("fl", 0) or 0
            a = geo.get(s, {})
            flight = (a["range"] / a["speed"]) if e.get("x") == "line" and a.get("speed") and a.get("range") else (fl or 0.25)
            parts = {
                "cast": (castt + lock + 0.3, None, castt + lock + 1.5),
                "missile": (flight, flight + (roles.get("early") or 0), flight + (roles.get("early") or 0) + 0.5),
                "area": (e.get("l") or 1, e.get("l"), (e.get("l") or 1) + 1.0),
                "hit": (0.5, None, 2.0),
            }
            for role, (qdur, kill, expect) in parts.items():
                if (s, role) in seen or role not in roles:
                    continue
                end = vfx.part_end(champ, s, role, qdur, kill)
                if end is not None and end > max(3.0, expect + 1.5):
                    seen.add((s, role))
                    add("linger", f"{s} {role} effect stays {end:.1f} s (expected about {expect:.1f} s)", e["t"],
                        "review against the ability's video")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("traces")
    ap.add_argument("--vfx", default=os.path.join(ROOT, "web", "public", "assets", "vfx"))
    ap.add_argument("--summons", default=os.path.join(ROOT, "web", "public", "assets", "map3d", "summons.json"))
    ap.add_argument("--json")
    ap.add_argument("--md")
    args = ap.parse_args()
    vfx = Vfx(args.vfx)
    summons_known = set(json.load(open(args.summons))) if os.path.exists(args.summons) else set()
    findings, champs = [], 0
    kits = load_kits()
    for path in sorted(glob.glob(os.path.join(args.traces, "*.json"))):
        try:
            tr = json.load(open(path))
        except Exception as e:  # a broken trace is a finding too
            findings.append({"champion": os.path.basename(path)[:-5], "check": "numbers", "what": f"unreadable trace: {e}", "t": None, "detail": ""})
            continue
        champ = tr.get("champion") or os.path.basename(path)[:-5]
        champs += 1
        findings += check_trace(champ, tr, vfx, summons_known, kits)
    by = defaultdict(list)
    for f in findings:
        by[f["check"]].append(f)
    order = ["object", "effects", "linger", "cc", "cooldown", "range", "hp", "total", "numbers", "speed"]
    title = {"object": "Missing objects", "effects": "Missing effects", "linger": "Lingering effects",
             "cc": "Acting while crowd controlled", "cooldown": "Casts before the cooldown is up (augments and items that reset or refund cooldowns explain some)", "range": "Casts out of range",
             "hp": "Health that doesn't follow from the hits", "total": "Totals that don't add up",
             "numbers": "Impossible numbers", "speed": "Jumps in position"}
    lines = [f"Fight simulator check: {champs} champions, {len(findings)} findings.", ""]
    lines.append("| Check | Findings | Champions |")
    lines.append("|---|---|---|")
    for k in order:
        if by.get(k):
            lines.append(f"| {title[k]} | {len(by[k])} | {len({f['champion'] for f in by[k]})} |")
    for k in order:
        if not by.get(k):
            continue
        lines += ["", f"### {title[k]}", ""]
        per = defaultdict(list)
        for f in by[k]:
            per[f["champion"]].append(f)
        for champ in sorted(per):
            items = per[champ]
            shown = "; ".join(f"{f['what']}" + (f" at {f['t']:.2f} s" if isinstance(f["t"], (int, float)) else "") for f in items[:3])
            more = f" (+{len(items) - 3} more)" if len(items) > 3 else ""
            lines.append(f"- [ ] **{champ}**: {shown}{more}")
    md = "\n".join(lines) + "\n"
    if args.md:
        open(args.md, "w").write(md)
    if args.json:
        json.dump({"champions": champs, "findings": findings}, open(args.json, "w"), indent=1)
    print(md if not args.md else lines[0])


if __name__ == "__main__":
    main()
