#!/usr/bin/env python3
"""Mayhem augment descriptions from the official League wiki (Module:MayhemAugmentData/data), as plain text.

The game's own tooltips leave some augments blank or half-filled ({{Augment_..._Tooltip}} placeholders, values
the client fills in live). This file is the fallback for designers (data/checks/champion_pool.py) and for
the Chef Special rules. Writes data/wiki/mayhem_augments.json, and each augment's wiki notes (offer gates such as
"not offered if the champion has built Runaan's Hurricane", per-champion exceptions, known bugs) to
data/wiki/mayhem_augment_notes.json. Kept under data/wiki because it names its source.

    python3 data/wiki/mayhem_augments.py
"""
import ast
import json
import operator
import re
import urllib.request
from pathlib import Path

URL = ("https://wiki.leagueoflegends.com/en-us/api.php?action=parse&page=Module:MayhemAugmentData/data"
       "&prop=wikitext&format=json")
OUT = Path(__file__).with_name("mayhem_augments.json")
NOTES = Path(__file__).with_name("mayhem_augment_notes.json")


_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}


def _num(x):
    """'11*4' -> '44', '30/12' -> '2.5' (plain arithmetic only); anything else as it is."""
    s = x.strip()
    if not re.fullmatch(r"[\d.+\-*/() ]+", s) or not re.search(r"[*/+]|\d-\d", s):
        return s
    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)):
            return n.value
        if isinstance(n, ast.BinOp) and type(n.op) in _OPS:
            return _OPS[type(n.op)](ev(n.left), ev(n.right))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            return -ev(n.operand)
        raise ValueError(s)
    try:
        v = ev(ast.parse(s, mode="eval"))
    except (ValueError, SyntaxError, ZeroDivisionError):
        return s
    return f"{round(v, 3):g}"


def _range(x, key=""):
    """'11*4 to 80*4 for 11' -> '44 to 320'; '6;10;15' -> '6/10/15'; key '%' after each number."""
    x = re.sub(r"\s+for\s+\d+\s*$", "", x.strip())
    parts = re.split(r"(\s+to\s+|;)", x)
    out = []
    for p in parts:
        if p.strip() == "to":
            out.append(" to ")
        elif p == ";":
            out.append("/")
        else:
            out.append(_num(p) + (key if key and re.search(r"\d$", _num(p)) else ""))
    return "".join(out)


def _split(body):
    """Top-level '|' split of a template body (nested templates and links stay whole)."""
    out, depth, cur, i = [], 0, "", 0
    while i < len(body):
        two = body[i:i + 2]
        if two in ("{{", "[["):
            depth += 1; cur += two; i += 2; continue
        if two in ("}}", "]]"):
            depth -= 1; cur += two; i += 2; continue
        if body[i] == "|" and depth == 0:
            out.append(cur); cur = ""; i += 1; continue
        cur += body[i]; i += 1
    out.append(cur)
    return out


DISPLAY_SECOND = {"tip", "ii", "sti", "stil", "cai", "ai", "ais", "sbc"}  # {{t|name|shown text}}
DROP = {"bug": " (bug)", "pending for test": "(pending test)", "editors needed": "", "fullurl": "",
        "talkpagename": "", "times": "×", "divided by": "÷"}


def _template(body):
    args = [a.strip() for a in _split(body)]
    name = args[0].lower().strip()
    if name.startswith("#"):
        return ""
    named = {}
    pos = []
    for a in args[1:]:
        m = re.match(r"^([a-z0-9_]+)\s*=(.*)$", a, re.S)
        if m:
            named[m.group(1)] = m.group(2).strip()
        else:
            pos.append(a)
    if name in DROP:
        return DROP[name]
    if "icononly" in named:  # an icon with no text
        return ""
    if name == "pp":
        if not pos:
            return ""
        what = named.get("type", "level")
        extra = f" {_range(pos[1])}" if len(pos) > 1 and what != "level" else ""
        return f"{_range(pos[0], named.get('key', ''))} (by {what}{extra})"
    if name == "rd" and len(pos) >= 2:
        key = named.get("key", "")
        s = f"{_range(pos[0], key)} (melee) / {_range(pos[1], key)} (ranged)"
        return s + (" (by level)" if named.get("pp") == "true" else "")
    if name == "ap":
        return _num(pos[0]) if pos else ""
    if name == "recurring":
        return (pos[0] * 3) if pos else ""
    if name == "g":
        return f"{pos[0]} gold" if pos else "gold"
    if name in ("ft", "tt"):  # {{ft|shown|on hover}}: the shown text, spaced from the words around it
        return f" {pos[0]} " if pos else ""
    if name == "rutngt":
        return f"{pos[0]} seconds" if pos else ""
    if name == "adaptive":
        return f"{_range(pos[0])} adaptive force" if pos else ""
    if name == "critical damage":
        return f"{pos[0]}% critical strike damage" if pos else ""
    if name in DISPLAY_SECOND and len(pos) >= 2 and name in ("tip", "ii", "sti", "stil", "sbc"):
        return pos[1]
    return pos[0] if pos else ""


def plain(s):
    """Wiki template markup -> readable text, keeping every number: {{as|X|...}} -> X, {{pp|a to b}} -> a to b (by
    level), {{rd|a|b}} -> a (melee) / b (ranged), {{ap|11*4}} -> 44, {{ft|shown|hover}} -> shown, links -> label."""
    s = s.replace("\\n", " ").replace("<br>", " ")
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    for _ in range(12):
        n = re.sub(r"\{\{((?:(?!\{\{|\}\}).)*)\}\}", lambda m: _template(m.group(1)), s, flags=re.S)
        if n == s:
            break
        s = n
    s = re.sub(r"\[\[File:[^\]]*\]\]", "", s)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[https?://\S+(?:\s+([^\]]*))?\]", lambda m: m.group(1) or "", s)
    s = re.sub(r"</?(ul|li|center)[^>]*>", " ", s)
    s = s.replace("'''", "").replace("''", "")
    s = re.sub(r"\s+([,.)])", r"\1", re.sub(r"\s+", " ", s))
    return s.strip()


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "deeparam-data/1.0"})
    text = json.load(urllib.request.urlopen(req, timeout=60))["parse"]["wikitext"]["*"]
    out, notes = {}, {}
    # Entries start at a line '["Name"] = {' (the last one has no trailing comma, so split on the starts).
    heads = list(re.finditer(r'(?m)^\s*\["([^"]+)"\]\s*=\s*\{\s*$', text))
    for i, h in enumerate(heads):
        body = text[h.end():heads[i + 1].start() if i + 1 < len(heads) else len(text)]
        d = re.search(r'\["description"\]\s*=\s*"((?:[^"\\]|\\.)*)"', body, re.S)
        if d:
            out[h.group(1)] = plain(d.group(1))
        n = re.search(r'\["notes"\]\s*=\s*\[=\[(.*?)\]=\]', body, re.S)
        if n:
            lines = [plain(x) for x in re.split(r"\n\s*\*+", "\n" + n.group(1)) if x.strip()]
            lines = [x for x in lines if x and not x.startswith(("{|", "|", "!"))]
            if lines:
                notes[h.group(1)] = lines
    OUT.write_text(json.dumps(dict(sorted(out.items())), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    NOTES.write_text(json.dumps(dict(sorted(notes.items())), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(out)} augments -> {OUT}; {len(notes)} with notes -> {NOTES}")


if __name__ == "__main__":
    main()
