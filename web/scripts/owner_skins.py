"""The site owner's skins, for his profile banner (Nico 2026-12-14: "banner ... for skin splash I use most").

Reads the skin the owner played in each game from the DeepARAM app's game logs (each game's screens.jsonl, the
"skins": {"mine": "<skin name>"} the app reads from the game's own Live Client Data), counts games per skin, and
writes src/data/profile-banner.json: {"skins": {"<Champion>": [[skin num, skin name, games], ...]}}, most used
first. Each skin's splash is mirrored, compressed, to public/assets/profile/<Champion>_<num>.webp, so the art is
self-hosted. Which skin shows is picked on the page from the owner's own games (lib/profile-art.ts). Only the owner's
profile shows skins; no other page does.

Usage: python3 scripts/owner_skins.py <games folder>...
  A games folder holds one folder per game id with screens.jsonl or screens.jsonl.gz: the private archive's
  archive/owner-app/games, or the app's %APPDATA%/com.deeparam.app/offers. Run from web/. Re-run any time; skins
  already mirrored are kept.
"""
import gzip
import io
import json
import os
import re
import sys
import urllib.request

WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_JSON = os.path.join(WEB, "src", "data", "profile-banner.json")
OUT_ART = os.path.join(WEB, "public", "assets", "profile")
DD = "https://ddragon.leagueoflegends.com"
UA = {"User-Agent": "deeparam-owner-skins"}
MINE = re.compile(r'\\?"skins\\?":\{\\?"mine\\?":\\?"((?:[^"\\]|\\\\.)*)\\?"')


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def skin_index():
    """Skin name (lower case) -> (champion alias, skin num), from Data Dragon's champion list. Skin 0 is named
    "default" there, so the champion's own name maps to it."""
    ver = json.loads(get(f"{DD}/api/versions.json"))[0]
    full = json.loads(get(f"{DD}/cdn/{ver}/data/en_US/championFull.json"))["data"]
    out = {}
    for alias, c in full.items():
        out[c["name"].lower()] = (alias, 0)
        for s in c["skins"]:
            if s["num"]:
                out[s["name"].lower()] = (alias, s["num"])
    return out


def mine(folder):
    """The skin name the owner played in this game, or None. Chromas and tiers read "<skin> (<chroma>)"."""
    for f in ("screens.jsonl.gz", "screens.jsonl"):
        p = os.path.join(folder, f)
        if os.path.exists(p):
            raw = (gzip.open(p) if f.endswith(".gz") else open(p, "rb")).read().decode("utf-8", "ignore")
            m = MINE.search(raw)
            return re.sub(r"\s*\([^)]*\)\s*$", "", m.group(1).replace('\\"', '"')).strip() if m else None
    return None


def splash(alias, num):
    dst = os.path.join(OUT_ART, f"{alias}_{num}.webp")
    if os.path.exists(dst):
        return True
    from PIL import Image

    try:
        jpg = get(f"{DD}/cdn/img/champion/splash/{alias}_{num}.jpg")
    except Exception as e:  # a brand-new skin Data Dragon doesn't serve yet: tried again next run
        print(f"  no splash for {alias}_{num}: {e}")
        return False
    os.makedirs(OUT_ART, exist_ok=True)
    with Image.open(io.BytesIO(jpg)) as im:
        im.convert("RGB").save(dst, "WEBP", quality=62, method=6)
    print(f"  mirrored {alias}_{num}.webp")
    return True


def main(folders):
    index = skin_index()
    counts, unknown = {}, set()
    for root in folders:
        for g in sorted(os.listdir(root)):
            name = mine(os.path.join(root, g)) if os.path.isdir(os.path.join(root, g)) else None
            if not name:
                continue
            hit = index.get(name.lower())
            if not hit:
                unknown.add(name)
                continue
            counts.setdefault(hit, [name, set()])[1].add(g)
    skins = {}
    for (alias, num), (name, games) in sorted(counts.items(), key=lambda kv: -len(kv[1][1])):
        if splash(alias, num):
            skins.setdefault(alias, []).append([num, name, len(games)])
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        rows = [f' {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in sorted(skins.items())]
        f.write('{\n "skins": {\n ' + ",\n ".join(rows) + "\n }\n}\n")
    print(f"{sum(len(v) for v in skins.values())} skins on {len(skins)} champions from {sum(len(v[1]) for v in counts.values())} games")
    if unknown:
        print("names not matched:", ", ".join(sorted(unknown)))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
