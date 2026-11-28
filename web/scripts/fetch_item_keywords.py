"""The game's own item search words, so site search finds items the way the in-game shop does ("tabi" finds Plated Steelcaps, "bork" Blade of the Ruined King, "anti-healing" the Grievous
Wounds items).

For each site language (web/src/i18n/languages.json) it reads the live game client's string table and keeps, per item:
  - its shop search words (item_<id>_colloquialism, as the shop resolves them), and
  - its short purpose label from the Mayhem shop (item_22<id>_brief, e.g. "Anti-Healing", "Survive Burst").
Mayhem copies (22xxxx) are folded into their base item id; other modes' copies are skipped. Words already inside the
item's name (in that language or English) are dropped, and a language keeps only words its English list doesn't have.

Written as {"<item id>": "word;word"}: English to web/src/data/item-keywords.json (read on the server and by the
item list), every other language to web/public/i18n/item-keywords/<code>.json (loaded with the page's language).

It also writes what item rows and pages show (Nico 2026-11-28):
  labels   the Mayhem shop's purpose label per item ("Anti-Healing"), and
  terms    the shop's keyword definitions ([["Wounds", "Reduces the effectiveness of Healing ..."], ...]),
as {"labels": {...}, "terms": [...]}: English to web/src/data/item-labels.json, every other language (all of it, so a
page needs one file) to web/public/i18n/item-labels/<code>.json.

Usage (from the repo root):
  python3 web/scripts/fetch_item_keywords.py
fetch_assets.py --refresh runs it too, so the words follow each patch.
"""
import concurrent.futures as cf
import json
import os
import re
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, ".."))
OUT = os.path.join(WEB, "src", "data", "item-keywords.json")
OUT_DIR = os.path.join(WEB, "public", "i18n", "item-keywords")
LABELS = os.path.join(WEB, "src", "data", "item-labels.json")
LABELS_DIR = os.path.join(WEB, "public", "i18n", "item-labels")
LANGS = os.path.join(WEB, "src", "i18n", "languages.json")
CD = "https://raw.communitydragon.org/latest/game/{lo}/data/menu/en_us/lol.stringtable.json"  # every language sits under en_us/
UA = {"User-Agent": "deeparam-item-keywords"}  # CommunityDragon refuses Python's default User-Agent

COLLOQ = re.compile(r"generatedtip_item_(\d+)_colloquialism")
NAME = re.compile(r"generatedtip_item_(\d+)_displayname")
BRIEF = re.compile(r"item_(22\d{4})_brief")
TERM = re.compile(r"item_keyworddefinition_[a-z]+")
TERM_TEXT = re.compile(r"^\s*<keyword>([^<]+)</keyword>\s*[:：]\s*(.+?)\s*$", re.S)


def get(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception:
            if attempt == 2:
                raise


def base(i: int) -> int | None:
    """The item id a string belongs to: Mayhem copies (22xxxx) count as the base item, other modes' copies don't."""
    if 220000 <= i < 230000:
        return i - 220000
    return i if i < 10000 else None


def words(lo: str) -> dict:
    table = get(CD.format(lo=lo))
    table = table.get("entries", table)
    names = {}
    for k, v in table.items():
        m = NAME.fullmatch(k)
        if m and isinstance(v, str):
            i = base(int(m.group(1)))
            if i is not None:
                names.setdefault(i, set()).add(v.strip().lower())
    out = {}
    for k, v in table.items():
        m = COLLOQ.fullmatch(k) or BRIEF.fullmatch(k)
        if not m or not isinstance(v, str):
            continue
        i = base(int(m.group(1)))
        if i is None:
            continue
        for w in v.split(";"):
            w = re.sub(r"<[^>]+>", "", w).strip().lower()
            # Skip leftovers of the game's own placeholders ("@%@ h") and escaped line breaks.
            if len(w) >= 2 and not re.search(r"[@%\\{}]", w):
                out.setdefault(i, set()).add(w)
    labels, terms = {}, []
    for k, v in table.items():
        if not isinstance(v, str):
            continue
        m = BRIEF.fullmatch(k)
        if m and v.strip() and base(int(m.group(1))) >= 1000:  # 0-999: vouchers and rewards, not shop items
            labels[str(base(int(m.group(1))))] = v.strip()
        t = TERM_TEXT.match(v) if TERM.fullmatch(k) else None
        if t:
            terms.append([t.group(1).strip(), re.sub(r"<[^>]+>", "", t.group(2)).strip()])
    return out, names, {"labels": dict(sorted(labels.items(), key=lambda kv: int(kv[0]))), "terms": sorted(terms)}


def main():
    langs = json.load(open(LANGS, encoding="utf-8"))
    los = {l["code"]: l["riot"].lower() for l in langs}
    with cf.ThreadPoolExecutor(6) as pool:
        got = dict(zip(los, pool.map(words, los.values())))
    en, en_names, _ = got["en"]
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(LABELS_DIR, exist_ok=True)
    for code, (per, names, shown) in got.items():
        path = LABELS if code == "en" else os.path.join(LABELS_DIR, f"{code}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(shown, f, ensure_ascii=False, indent=1)
            f.write("\n")
        out = {}
        for i in sorted(per):
            inside = names.get(i, set()) | en_names.get(i, set())
            keep = {w for w in per[i] if not any(w in n for n in inside)}
            if code != "en":
                keep -= en.get(i, set())
            if keep:
                out[str(i)] = ";".join(sorted(keep))
        path = OUT if code == "en" else os.path.join(OUT_DIR, f"{code}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=0, separators=(",", ":"))
            f.write("\n")
        print(f"item-keywords {code}: {len(out)} items, {os.path.getsize(path) // 1000} kB")


if __name__ == "__main__":
    main()
