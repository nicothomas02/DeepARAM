#!/usr/bin/env python3
"""Ability sweep: every champion's abilities in the Simulator against the game's own files.

For each ability it reads the client tooltip and the spell's values (CommunityDragon, the live patch, the same
sources and level-18 ranks as build_champion_pool.py) and lists what the tooltip says the ability does that the
Simulator's model (data/champions.json, with its hand overrides and kit passives) leaves out or gets wrong:

  steroid    a stat the ability grants (attack speed, move speed, AD, AP, armor, MR, vamp...) with no buff modeled
  stealth    Camouflage, Invisibility, untargetability or Stasis (the fight model has none of these yet)
  cc         crowd control in the tooltip that the model doesn't carry (or carries as another kind)
  heal       a heal or shield in the tooltip with none modeled
  move       a dash, leap or blink in the tooltip that the model doesn't move for
  terrain    an ability aimed at, or acting on, walls (Viego E): how it lands needs a look
  cooldown   the model's cooldown differs from the game's at the level-18 rank by more than 5%
  missing    a slot with damage, crowd control or a buff in the tooltip that the model drops entirely

A lead the champion's hand fixes already answer (champion_overrides.json sets that part of the slot, with its
reason) or that data/ability_sweep_reviewed.json marks as checked (a conditional effect, an effect on others...) is
counted but not listed, so the report holds only open leads.

Champions are ranked by how often they're played in Mayhem (the champion pool's CN weight), so fixes can go to
the most played first. Each finding is a lead to check against the wiki before fixing, not a verdict: tooltips
also describe conditional effects (empowered versions, recasts, other forms).

    python3 simulator/tools/ability_sweep.py [--only Viego,Katarina] [--out report.md] [--json findings.json]
"""
import argparse
import importlib.util
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
spec = importlib.util.spec_from_file_location("bcp", os.path.join(HERE, "build_champion_pool.py"))
bcp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bcp)

STATS = {  # tooltip stat words -> the buff key the Simulator would carry
    "attack speed": "as", "move speed": "ms_pct", "movement speed": "ms_pct", "attack damage": "ad",
    "ability power": "ap", "armor": "armor", "magic resist": "mr", "omnivamp": "omnivamp", "life steal": "omnivamp",
    "physical vamp": "omnivamp", "tenacity": "tenacity", "ability haste": "ah", "lethality": "lethality",
    "armor penetration": "armor_pen", "magic penetration": "magic_pen", "critical strike chance": "crit",
}
STAT_RX = re.compile(r"@[^@]+@%?\s*(?:\([^)]*\)\s*)?(bonus\s+|increased\s+)?(" + "|".join(STATS) + r")\b", re.I)
SELF_RX = re.compile(r"\b(gains?|gaining|grants? (?:himself|herself|itself|themselves)|increas\w* (?:his|her|its|their)|has)\b", re.I)
ENEMY_RX = re.compile(r"\b(enem\w*|target\w*|reduc\w*|slow\w*|shred\w*|steals?|lose|loses)\b", re.I)
STEALTH_RX = re.compile(r"\b(Camouflage|Invisib\w+|Untargetable|Stasis|Invulnerable)\b")
CC_WORDS = {
    "stun": r"\bStun", "root": r"\bRoot", "knockup": r"\bKnock(?:s|ing|ed)? ?Up|\bAirborne", "knockback": r"\bKnock(?:s|ing|ed)? ?Back",
    "charm": r"\bCharm", "fear": r"\bFear|\bFlee", "taunt": r"\bTaunt", "suppress": r"\bSuppress", "sleep": r"\bDrows|\bAsleep|\bSleep",
    "slow": r"\bSlow", "silence": r"\bSilence", "polymorph": r"\bPolymorph", "pull": r"\bPull", "ground": r"\bGround",
}
HARD = {"stun", "root", "knockup", "knockback", "charm", "fear", "taunt", "suppress", "sleep", "polymorph", "pull"}
SAME_CC = {"knockback": "knockup", "pull": "knockup"}  # displacements the fight model carries as one airborne kind
HEAL_RX = re.compile(r"\b(heal(?:s|ed|ing)?|restor\w* [^.]{0,40}Health|Shield(?:s|ed|ing)?)\b", re.I)
MOVE_RX = re.compile(r"\b(dash\w*|leap\w*|blink\w*|lunge\w*|teleport\w*|jumps?|charges? (?:forward|toward)|vault\w*|hops?)\b", re.I)
# Damage the champion itself takes less of, or attacks it ignores: "takes 30% less damage", "Damage Reduction",
# "dodging all basic attacks". Flat per-hit reductions ("reduces damage from attacks by 10") are leads too.
REDUCTION_RX = re.compile(r"\b(Damage Reduction|takes? [^.]{0,40}\b(?:less|reduced) damage|reduc\w* (?:the )?(?:incoming )?damage "
                          r"(?:taken|(?:he|she|it|they) takes?)|reduc\w* damage taken|dodg\w*|ignor\w* [^.]{0,30}basic attacks)\b", re.I)
REDUCTION_KEYS = ("damage_reduction", "phys_reduction", "magic_reduction", "dodge_attacks")
TERRAIN_RX = re.compile(r"\b(terrain|walls?)\b", re.I)
SKIP_TEXT = re.compile(r"\{\{[^}]*\}\}")


def sentences(body):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+|<br\s*/?>", body) if s.strip()]


def plain(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s)).strip()


# Which hand-fix keys answer which kind of lead.
ANSWERED_BY = {"cooldown": ("cooldown", "cooldown_calc"), "missing": ("skip", "onhit_every"), "move": ("geometry",),
               "cc": ("cc", "cast_for_cc"), "heal": ("heal", "shield", "ally_only", "grit", "cast_for_heal", "heal_dealt", "heal_of_listed"),
               "steroid": ("buff",), "reduction": (), "terrain": ("to_terrain", "wall_stun"), "ally": ("ally_buff",)}


def sim_kit():
    with open(os.path.join(DATA, "champions.json"), encoding="utf-8") as f:
        return {c["id"]: c for c in json.load(f)["champions"]}


def check_ability(champ, slot, body, ev, sim_ab, kit):
    """Findings for one ability: [(kind, detail)]."""
    out = []
    text = plain(body)
    modeled_buff = set((sim_ab or {}).get("buff") or {})
    if "as" in modeled_buff:
        modeled_buff.add("as")
    kit_fx = set(((kit or {}).get("effects") or {})) | set(((kit or {}).get("stats") or {}))
    for s in sentences(body):
        ps = plain(s)
        for m in STAT_RX.finditer(s):
            stat = STATS[m.group(2).lower()]
            pre = plain(s[:m.start()])
            if not SELF_RX.search(pre) or ENEMY_RX.search(pre[-60:]):
                continue
            if re.search(r"\b(all(?:y|ies)|wraiths?|minions?|pets?|clones?|soldiers?)\b", pre, re.I):
                if stat not in modeled_buff:
                    out.append(("ally", f"{m.group(2)} for others: \"{ps[:140]}\""))
                continue
            if stat not in modeled_buff and not any(stat in k for k in kit_fx):
                out.append(("steroid", f"{m.group(2)}: \"{ps[:140]}\""))
    for m in STEALTH_RX.finditer(text):
        out.append(("stealth", m.group(1)))
    sim_cc = ((sim_ab or {}).get("cc") or {}).get("type")
    seen_cc = []
    for kind, rx in CC_WORDS.items():
        if re.search(rx, text) and kind not in seen_cc:
            seen_cc.append(kind)
    if seen_cc and sim_ab is not None:
        hard = [k for k in seen_cc if k in HARD]
        if hard and sim_cc not in hard and sim_cc not in {SAME_CC.get(k) for k in hard}:
            out.append(("cc", f"tooltip {'/'.join(seen_cc)}, model {sim_cc or 'none'}"))
        elif not hard and sim_cc is None and "slow" in seen_cc and "Slowing (him|her)self" not in text:
            out.append(("cc", f"tooltip slow, model none"))
    if HEAL_RX.search(text) and sim_ab is not None and not any(
            (sim_ab.get(k) for k in ("heal", "shield", "ally_heal", "ally_shield", "heal_dealt", "heal_missing", "heal_over"))) \
            and not ({"heal_amp", "omnivamp"} & modeled_buff):
        out.append(("heal", HEAL_RX.search(text).group(0)))
    if MOVE_RX.search(text) and sim_ab is not None and not (sim_ab.get("geometry") or {}).get("move"):
        out.append(("move", MOVE_RX.search(text).group(0)))
    if REDUCTION_RX.search(text) and sim_ab is not None and not any(
            k.startswith(REDUCTION_KEYS) for k in ((sim_ab.get("buff") or {}))):
        out.append(("reduction", plain(next((s for s in sentences(body) if REDUCTION_RX.search(s)), ""))[:140]))
    if TERRAIN_RX.search(text) and not (sim_ab or {}).get("to_terrain"):
        out.append(("terrain", plain(next((s for s in sentences(body) if TERRAIN_RX.search(s)), ""))[:140]))
    if sim_ab is None and (bcp.DAMAGE_TAG.search(body) or seen_cc or STAT_RX.search(body)):
        out.append(("missing", "slot not in the model"))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--only", default="")
    ap.add_argument("--cache", default=bcp.DEFAULT_CACHE)
    ap.add_argument("--out")
    ap.add_argument("--json")
    args = ap.parse_args()
    cache = args.cache
    version = ".".join(json.loads(bcp.fetch(bcp.CONTENT_METADATA, cache, "content-metadata.json"))["version"].split(".")[:2])
    strings = {k.lower(): v for k, v in json.loads(bcp.fetch(bcp.STRINGTABLE, cache, "stringtable.json"))["entries"].items()}
    sim = sim_kit()
    only = {bcp.norm(x) for x in args.only.split(",") if x}
    todo = [c for c in sim.values() if not only or bcp.norm(c["id"]) in only]

    def load(c):
        return c, json.loads(bcp.fetch(bcp.CHAMP_BIN.format(c=c["id"].lower()), cache, f"bins/{c['id'].lower()}.json"))

    with ThreadPoolExecutor(8) as ex:
        loaded = list(ex.map(load, todo))

    findings = []
    for c, bin_data in loaded:
        record = next((v for k, v in bin_data.items() if isinstance(v, dict) and v.get("__type") == "CharacterRecord"
                       and k.lower().endswith("/root")), {})
        paths = record.get("spells") or []
        objs = {slot: bcp.find_spell(bin_data, p) for slot, p in zip("QWER", paths)}
        bcp.CUR_RANKS.clear()
        bcp.CUR_RANKS.update(bcp.level18_ranks(objs))
        sim_abs = {a["slot"]: a for a in c["abilities"]}
        for slot, obj in objs.items():
            if obj is None:
                continue
            spell = obj.get("mSpell") or {}
            body = bcp.clean(bcp.resolve_includes(bcp.tooltip_for(spell, strings), strings))
            main_m = re.search(r"<mainText>(.*?)</mainText>", body, re.S)
            body = main_m.group(1) if main_m else body
            ev = bcp.Evaluator(spell, bcp.rank_for(slot), {}, set())
            sab = sim_abs.get(slot)
            for kind, detail in check_ability(c["id"], slot, body, ev, sab, c.get("kit")):
                findings.append({"champion": c["id"], "slot": slot, "kind": kind, "detail": detail,
                                 "weight": (c.get("cn") or {}).get("weight", 0)})
            cds = spell.get("cooldownTime") or []
            if sab and cds and not any("cooldown" in n for n in sab.get("notes", [])):
                game = float(cds[min(bcp.rank_for(slot), len(cds) - 1)])
                if game > 0 and abs(sab["cooldown"] - game) > 0.05 * game:
                    findings.append({"champion": c["id"], "slot": slot, "kind": "cooldown",
                                     "detail": f"model {sab['cooldown']} s, game {game} s",
                                     "weight": (c.get("cn") or {}).get("weight", 0)})

    with open(os.path.join(DATA, "champion_overrides.json"), encoding="utf-8") as fh:
        overrides = json.load(fh)
    with open(os.path.join(DATA, "ability_sweep_reviewed.json"), encoding="utf-8") as fh:
        reviewed = json.load(fh)["reviewed"]
    # Stealth and untargetability live in their own table (tools/build_targetability.py): an ability listed there,
    # modeled or set aside with a reason, answers its stealth lead.
    targ_path = os.path.join(DATA, "targetability.json")
    targ = {}
    if os.path.exists(targ_path):
        with open(targ_path, encoding="utf-8") as fh:
            t = json.load(fh)
        for part in ("abilities", "not_modeled"):
            for champ, slots in (t.get(part) or {}).items():
                for slot, entry in slots.items():
                    targ.setdefault(champ, set()).add(slot)
                    if isinstance(entry, dict) and entry.get("during"):  # Vayne R: the stealth rides on Q
                        targ[champ].add(entry["during"])
    open_, fixed, checked = [], 0, 0
    for f in findings:
        fix = (overrides.get(f["champion"]) or {}).get(f["slot"]) or {}
        if f["kind"] == "stealth" and f["slot"] in targ.get(f["champion"], ()):
            fixed += 1
        elif any(k in fix for k in ANSWERED_BY.get(f["kind"], ())):
            fixed += 1
        elif f"{f['champion']}:{f['slot']}:{f['kind']}" in reviewed:
            checked += 1
        else:
            open_.append(f)
    total = len(findings)
    findings = open_
    findings.sort(key=lambda f: (-f["weight"], f["champion"], f["slot"], f["kind"]))
    by_kind = {}
    for f in findings:
        by_kind[f["kind"]] = by_kind.get(f["kind"], 0) + 1
    champs = sorted({f["champion"] for f in findings}, key=lambda k: -(sim[k].get("cn") or {}).get("weight", 0))
    lines = [f"# Ability sweep (patch {version})", "",
             f"{len(findings)} open leads on {len(champs)} of {len(todo)} champions: "
             + ", ".join(f"{k} {n}" for k, n in sorted(by_kind.items(), key=lambda x: -x[1]))
             + f" ({total} in all: {fixed} answered by hand fixes, {checked} reviewed)", "",
             "Most played first. A lead is something the tooltip says that the model leaves out; check it against the "
             "wiki before fixing.", "", "| Champion | Slot | Kind | Detail |", "|---|---|---|---|"]
    for f in findings:
        lines.append(f"| {f['champion']} | {f['slot']} | {f['kind']} | {f['detail'].replace('|', '/')} |")
    report = "\n".join(lines) + "\n"
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(report)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(findings, fh, indent=1)
    print("\n".join(lines[:6]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
