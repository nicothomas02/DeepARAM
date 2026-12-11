#!/usr/bin/env python3
"""Static checks on the desktop app that need no browser and no PC (workflow app-live-check.yml).

Nico 2026-12-11: "See if you can automatically find all issues like this before I have to point it out", after the
transparent icon and a dead "Import games from client" button. These catch the kinds of break that never show in a
page test:

1. My Stats in the app talks to the app's own local server (stats.rs, 127.0.0.1:8787). Every call dashboard/app.js
   makes there must be one stats.rs answers, or the button or card behind it does nothing in the app.
2. Every element the dashboard and the companion page look up by id exists in their HTML (a renamed id leaves a
   dead button with no error until it's clicked).
3. The app's icons keep a transparent background at every size (corners clear, something drawn).

Prints one line per problem and exits 1 when there is any. python3 tools/ci/app_contract.py [--json out.json]
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DASH_JS = ROOT / "dashboard/app.js"
DASH_HTML = ROOT / "dashboard/index.html"
COMPANION = ROOT / "apps/desktop/ui/companion.html"
STATS_RS = ROOT / "apps/desktop/src-tauri/src/stats.rs"
ICONS = ROOT / "apps/desktop/src-tauri/icons"


# Calls the old helper answered that My Stats skips inside the app (#1228): path -> the function whose first line must
# return early when IN_APP. If that guard goes, the call counts again.
APP_SKIPPED = {"/api/share": "setupShare", "/api/live": "setupLive"}


def skipped_in_app(js: str, path: str) -> bool:
    fn = APP_SKIPPED.get(path)
    m = fn and re.search(rf"function {fn}\([^)]*\)\s*\{{(.*?)\n\}}", js, re.S)
    if not m:
        return False
    first = next((l for l in m.group(1).splitlines() if l.strip() and not l.strip().startswith("//")), "")
    return bool(re.match(r"\s*if \(IN_APP \|\|.*\) return;", first))


def helper_calls(js: str) -> set[tuple[str, str]]:
    """(method, path) for every fetch(HELPER + "path", ...) in the dashboard."""
    calls = set()
    for m in re.finditer(r'fetch\(HELPER \+ "([^"]+)"', js):
        tail = js[m.end(): m.end() + 200]
        close = tail.find(");")
        method = "POST" if re.search(r'method:\s*"POST"', tail[: close if close >= 0 else 200]) else "GET"
        calls.add((method, "/" + m.group(1).split("?")[0]))
    return calls


def served(rs: str) -> set[tuple[str, str]]:
    """(method, path) stats.rs answers: its ("GET", "/x") arms and the paths matched inside its ("POST", path) arm."""
    out = {(m, p) for m, p in re.findall(r'\("(GET|POST)", "(/[^"]+)"\)\s*=>', rs)}
    post = re.search(r'\("POST", path\)\s*=>\s*\{(.*?)\n        \}\n', rs, re.S)
    if post:
        for line in post.group(1).splitlines():
            # a match arm: "/a" | "/b" => ...
            head, arrow, _ = line.partition("=>")
            if arrow and head.strip().startswith('"/'):
                out |= {("POST", p) for p in re.findall(r'"(/[^"]+)"', head)}
    return out


def ids_used(text: str, pattern: str) -> set[str]:
    return set(re.findall(pattern, text))


def ids_defined(html: str) -> set[str]:
    return set(re.findall(r'\bid="([^"]+)"', html)) | set(re.findall(r"\bid='([^']+)'", html))


def icon_problems() -> list[str]:
    try:
        from PIL import Image
    except ImportError:
        return ["icons not checked: Pillow isn't installed (pip install pillow)"]
    out = []
    files = sorted(ICONS.glob("*.png")) + sorted(ICONS.glob("*.ico")) + [ROOT / "web/src/app/favicon.ico"]
    for f in files:
        if not f.exists():
            continue
        im = Image.open(f)
        sizes = sorted(im.info.get("sizes") or [im.size]) if f.suffix == ".ico" else [im.size]
        for size in sizes:
            one = Image.open(f)
            if f.suffix == ".ico":
                one.size = size
            rgba = one.convert("RGBA")
            w, h = rgba.size
            corners = [rgba.getpixel(p)[3] for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
            alpha = rgba.getchannel("A")
            name = f"{f.relative_to(ROOT)}" + (f" at {size[0]}x{size[1]}" if f.suffix == ".ico" else "")
            if one.mode not in ("RGBA", "LA", "P") and "transparency" not in one.info:
                out.append(f"icon {name} has no transparency (mode {one.mode})")
            elif max(corners) > 16:
                out.append(f"icon {name} has a filled background (corner alpha {max(corners)})")
            elif alpha.getextrema()[1] == 0:
                out.append(f"icon {name} is empty (fully transparent)")
    return out


def main() -> int:
    problems: list[str] = []
    js, rs = DASH_JS.read_text(), STATS_RS.read_text()
    have = served(rs)
    if not have:
        problems.append("stats.rs: couldn't read which paths the app's local server answers (did its match change shape?)")
    for method, path in sorted(helper_calls(js)):
        if (method, path) not in have and not skipped_in_app(js, path):
            problems.append(f"My Stats in the app calls {method} {path}, which the app's local server (stats.rs) doesn't answer")

    dash_html = DASH_HTML.read_text()
    for i in sorted(ids_used(js, r'\$\("([A-Za-z0-9_-]+)"\)') - ids_defined(dash_html) - ids_defined(js)):
        problems.append(f'dashboard/app.js looks up #{i}, which dashboard/index.html doesn\'t have')
    comp = COMPANION.read_text()
    used = ids_used(comp, r'getElementById\("([A-Za-z0-9_-]+)"\)') | ids_used(comp, r'querySelector\("#([A-Za-z0-9_-]+)')
    for i in sorted(used - ids_defined(comp)):
        # made at run time: ff.id = "ff", or handed to a template (hero(..., "head")) somewhere other than a lookup
        if comp.count(f'"{i}"') > len(re.findall(rf'(?:getElementById\("|querySelector\("#){re.escape(i)}"', comp)):
            continue
        problems.append(f"companion.html looks up #{i}, which it never defines")

    problems += icon_problems()

    if "--json" in sys.argv:
        Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(problems, indent=1))
    for p in problems:
        print(f"::error::{p}" if "GITHUB_ACTIONS" in __import__("os").environ else p)
    print(f"{len(problems)} problem(s): helper calls {len(helper_calls(js))}, served {len(have)}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
