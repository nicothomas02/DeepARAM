#!/usr/bin/env python3
"""Staleness alarm (Nico 2026-12-10: "see if there's other things that might be broken that we missed").

Reads tools/ci/freshness.json, asks the GitHub API when each watched workflow last really succeeded, and runs a
few data checks (the site's game assets on the live patch). Every problem goes into ONE issue (label from the
config): it opens when something is wrong (GitHub emails the owner), gets a comment only when a NEW problem
appears, has its list refreshed silently otherwise, and closes itself once everything is fine again.
No Claude session is involved: it runs from GitHub Actions (freshness.yml) on every push to main, after the
watched workflows finish, and from the uptime triggers.

    GH_TOKEN=... GITHUB_REPOSITORY=owner/repo python3 tools/ci/freshness.py [--dry-run] [--config FILE]
"""
import argparse
import csv
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.request

API = "https://api.github.com"
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
NOW = dt.datetime.now(dt.timezone.utc)
MARK = "<!-- freshness-keys:"


def gh(path, method="GET", body=None):
    req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode())
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "deeparam-freshness")
    tok = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if tok:
        req.add_header("Authorization", "Bearer " + tok)
    with urllib.request.urlopen(req, timeout=30) as r:
        txt = r.read().decode()
        return json.loads(txt) if txt else None


def when(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def ago(t):
    h = (NOW - t).total_seconds() / 3600
    return f"{h:.0f} h ago" if h < 48 else f"{h / 24:.1f} days ago"


def check_workflow(repo, w):
    q = f"/repos/{repo}/actions/workflows/{w['file']}/runs?per_page=50&status=completed"
    if w.get("branch"):
        q += "&branch=" + w["branch"]
    runs = [r for r in gh(q)["workflow_runs"] if r["conclusion"] not in ("cancelled", "skipped")]
    ok = next((r for r in runs if r["conclusion"] == "success"), None)
    name = w.get("name", w["file"])
    last_ok = f"last success {ago(when(ok['created_at']))}" if ok else "no success in the last 50 runs"
    out = []
    if "max_hours" in w and (not ok or (NOW - when(ok["created_at"])).total_seconds() > w["max_hours"] * 3600):
        latest = runs[0] if runs else None
        extra = f"; newest run: {latest['conclusion']} ({latest['html_url']})" if latest else "; no finished runs"
        out.append((f"stale:{w['file']}", f"**{name}**: no successful run in {w['max_hours']} h ({last_ok}{extra})"))
    if w.get("latest_must_pass") and runs and runs[0]["conclusion"] != "success":
        # red since the first failure after the last success
        bad = [r for r in runs if ok is None or when(r["created_at"]) > when(ok["created_at"])]
        since = when(bad[-1]["created_at"])
        if (NOW - since).total_seconds() > w.get("grace_hours", 0) * 3600:
            out.append((f"red:{w['file']}", f"**{name}**: failing since {ago(since)}, {len(bad)} failed runs in a row "
                        f"({last_ok}; newest: {runs[0]['html_url']})"))
    return out


def check_live_patch():
    """The site's self-hosted game assets should reach the live patch within a day of it going live."""
    req = urllib.request.Request("https://raw.communitydragon.org/latest/content-metadata.json",
                                 headers={"User-Agent": "deeparam-freshness"})
    with urllib.request.urlopen(req, timeout=30) as r:
        live = ".".join(json.load(r)["version"].split(".")[:2])
    site = json.load(open(os.path.join(ROOT, "web/public/assets/manifest.json")))["patch"]
    if live == site:
        return []
    released = patch_released(live)
    if released and (NOW - released).total_seconds() < 30 * 3600:
        return []  # patch day itself: the Patch day workflow has until the next day
    return [("patch:" + live, f"**Live patch**: the game is on {live} but the site's game assets are still {site} "
             f"(Patch day refreshes them; check its latest run)")]


def patch_released(patch):
    """When a client patch went live (data/cn/history/patches.csv), or None."""
    with open(os.path.join(ROOT, "data/cn/history/patches.csv")) as f:
        for row in csv.DictReader(f):
            if row["patch"] == patch:
                return dt.datetime.fromisoformat(row["released"]).replace(tzinfo=dt.timezone.utc)
    return None


def check_stats_day(max_days=4):
    """The hourly Mayhem stats job also passes when it finds nothing new or can't reach its source, so a green job
    doesn't prove the numbers move: the newest day in data/cn/champions.json must be recent too. Days come out one or
    two days late and some are skipped, hence max_days."""
    day = json.load(open(os.path.join(ROOT, "data/cn/champions.json")))["meta"]["champion_stat_date"]
    age = (NOW.date() - dt.datetime.strptime(day, "%Y%m%d").date()).days
    if age <= max_days:
        return []
    return [("data:stats_day", f"**Mayhem stats**: the newest day in the data is {day}, {age} days old, though the hourly job may be green "
             "(check its latest runs)")]


def check_sim_patch(max_days=3):
    """The Simulator should be rebuilt for the live patch within days: "Simulator rebuild after patch" opens a pull
    request that waits for Nico's merge, and simulator/data/tuned_patch.txt moves when it lands."""
    site = json.load(open(os.path.join(ROOT, "web/public/assets/manifest.json")))["patch"]
    tuned = open(os.path.join(ROOT, "simulator/data/tuned_patch.txt")).read().strip()
    released = patch_released(site)
    if tuned == site or (released and (NOW - released).total_seconds() < max_days * 86400):
        return []
    return [("patch:sim", f"**Simulator**: still built for {tuned} while the site is on {site}. Merge the \"Simulator rebuilt for patch {site}\" "
             "pull request, or check the latest \"Simulator rebuild after patch\" run if there is none")]


def check_engine_data(cfg):
    """Engine data that research scripts write into web/src/data and no workflow regenerates (hidden-issue sweep
    2026-12-14: item-real-lead.json and core-strictness.json still read AramHex 16.22 + 16.23 while the site showed
    16.24, and core-strictness.json was also behind its own augment-free input). Regenerating them needs the engine
    merge queue's archive gate, so this only flags drift:
    (1) the tables built only from committed data (cfg "rebuild") are rebuilt here and compared with the committed
        file;
    (2) every other engine or site table that names the patch it was made on ("patch"/"patches"), in cfg "dirs"
        (web/src/data, data/estimates), must name the site's patch, unless cfg "accept" says why not."""
    import importlib.util
    out = []
    data = os.path.join(ROOT, "web/src/data")
    site = json.load(open(os.path.join(ROOT, "web/public/assets/manifest.json")))["patch"]
    key = lambda p: tuple(int(x) for x in re.findall(r"\d+", p)[:2])
    for f, r in cfg.get("rebuild", {}).items():
        try:
            path = os.path.join(ROOT, r["script"])
            sys.path[:0] = [os.path.dirname(path)] + [os.path.join(ROOT, x) for x in r.get("path", [])]
            spec = importlib.util.spec_from_file_location("rebuild_" + re.sub(r"\W", "_", f), path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            got = getattr(mod, r.get("fn", "build"))()
            got = got[0] if isinstance(got, tuple) else got
            have = json.load(open(os.path.join(data, f)))
            if json.loads(json.dumps(got)) != have:
                pk = next((k for k in ("patch", "patches") if k in have), None)
                why = f" (rebuilt: {got.get(pk)}, committed: {have.get(pk)})" if pk and got.get(pk) != have.get(pk) else ""
                out.append(("data:" + f, f"**Engine data**: `web/src/data/{f}` is behind its inputs{why}. Run `python3 {r['script']}` "
                            f"and queue the PR with the `engine-queue` label"))
        except Exception as e:
            out.append(("error:data:" + f, f"**Engine data**: `{f}` could not be rebuilt ({str(e)[:120]})"))
    accept = cfg.get("accept", {})
    files = [(d, f) for d in cfg.get("dirs", ["web/src/data"]) if os.path.isdir(os.path.join(ROOT, d))
             for f in sorted(os.listdir(os.path.join(ROOT, d)))]
    for folder, f in files:
        if not f.endswith(".json") or f in cfg.get("rebuild", {}) or f in accept:
            continue
        try:
            d = json.load(open(os.path.join(ROOT, folder, f)))
        except ValueError:
            continue
        if not isinstance(d, dict):
            continue
        named = d.get("patch") or d.get("patches")
        ps = re.findall(r"\d+\.\d+", json.dumps(named)) if named else []
        if ps and max(map(key, ps)) < key(site):
            hint = cfg.get("scripts", {}).get(f)
            out.append(("data:" + f, f"**Generated data**: `{folder}/{f}` was made on {max(ps, key=key)} but the site is on {site}"
                        + (f"; its script: `{hint}`" if hint else "") + " (or add it to freshness.json engine_data.accept with the reason)"))
    return out


WORKER = "https://deeparam.nico-ac-thomas.workers.dev"  # the production Worker's own address (deeparam.com can bot-check runners)


def _get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "deeparam-freshness"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _status(url):
    try:
        req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "deeparam-freshness"})
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def check_app_data():
    """What the desktop app reads from the live site (Nico 2026-12-11, 16.24 day one: the app showed no spells, a
    2-item build and broken pictures; "how to avoid in future"). Every champion's spells and six-item path in
    /data/overlay.json, every picture the app's data names answers 200, and the previous patch's pictures still
    serve (an app opened before a patch switch keeps their links)."""
    from concurrent.futures import ThreadPoolExecutor
    out = []
    ov = json.loads(_get(f"{WORKER}/data/overlay.json", 60))
    champs = ov.get("champions") or []
    if len(champs) < 150:
        return [("app:overlay", f"**App data**: /data/overlay.json lists only {len(champs)} champions")]
    no_spells = [c["id"] for c in champs if not c.get("spells")]
    if len(no_spells) > len(champs) * 0.05:
        out.append(("app:spells", f"**App data**: {len(no_spells)} of {len(champs)} champions have no summoner spells in /data/overlay.json (e.g. {', '.join(no_spells[:3])})"))
    def path_len(c):
        seen = []
        for it in (c.get("items") or []) + (c.get("full") or []):
            i = (it.get("id") or 0) % 10000
            if i not in seen:
                seen.append(i)
        return len(seen)
    short = [c["id"] for c in champs if path_len(c) < 6]
    if len(short) > len(champs) * 0.05:
        out.append(("app:paths", f"**App data**: {len(short)} of {len(champs)} champions have fewer than 6 items in their app build (e.g. {', '.join(short[:3])})"))
    icons = set()
    for c in champs:
        for key in ("spells", "start", "items", "rest", "full", "later"):
            for it in c.get(key) or []:
                if isinstance(it, dict) and it.get("icon"):
                    icons.add(it["icon"])
        d = c.get("destiny")
        if isinstance(d, dict) and d.get("icon"):
            icons.add(d["icon"])
    kinds = json.loads(_get(f"{WORKER}/data/damage-types.json", 60))
    icons |= set((kinds.get("icons") or {}).values())
    # the previous patch's pictures (web/scripts/fetch_assets.py keeps one older Data Dragon folder)
    dd = os.path.join(ROOT, "web/public/assets/dd")
    for ver in (os.listdir(dd) if os.path.isdir(dd) else []):
        item = os.path.join(dd, ver, "img", "item")
        if ver != "img" and os.path.isdir(item):
            icons.add(f"/assets/dd/{ver}/img/item/{sorted(os.listdir(item))[0]}")
    urls = sorted(u if u.startswith("http") else WORKER + u for u in icons)
    with ThreadPoolExecutor(16) as ex:
        bad = [u for u, code in zip(urls, ex.map(_status, urls)) if code != 200]
    if bad:
        out.append(("app:icons", f"**App data**: {len(bad)} of {len(urls)} pictures the app's data names don't load (e.g. {bad[0].replace(WORKER, '')})"))
    return out


def sync_issue(repo, cfg, problems, dry):
    label, title = cfg["label"], cfg["title"]
    found = gh(f"/repos/{repo}/issues?state=open&labels={label}&per_page=5")
    issue = found[0] if found else None
    keys = sorted(k for k, _ in problems)
    stamp = NOW.strftime("%Y-%m-%d %H:%M UTC")
    run = os.environ.get("RUN_URL", "")
    body = (f"Automatic staleness check ({stamp}). Each line is a job that stopped succeeding or data that fell behind.\n\n"
            + "\n".join(f"- {t}" for _, t in problems)
            + f"\n\nThis issue updates itself and closes when everything is fine again. Run: {run}\n\n{MARK} {' '.join(keys)} -->")
    if dry:
        print(body)
        return
    if not problems:
        if issue:
            gh(f"/repos/{repo}/issues/{issue['number']}/comments", "POST", {"body": f"All watched jobs are fresh again ({stamp})."})
            gh(f"/repos/{repo}/issues/{issue['number']}", "PATCH", {"state": "closed"})
        return
    if not issue:
        try:
            gh(f"/repos/{repo}/labels", "POST", {"name": label, "color": "D93F0B", "description": "Opened by the staleness check"})
        except urllib.error.HTTPError:
            pass
        gh(f"/repos/{repo}/issues", "POST", {"title": title, "body": body, "labels": [label]})
        return
    old = set((re.search(re.escape(MARK) + r"(.*?)-->", issue.get("body") or "") or [None, ""])[1].split())
    new = [t for k, t in problems if k not in old]
    gh(f"/repos/{repo}/issues/{issue['number']}", "PATCH", {"body": body})
    if new:
        gh(f"/repos/{repo}/issues/{issue['number']}/comments", "POST", {"body": "New since the last check:\n\n" + "\n".join(f"- {t}" for t in new)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=os.path.join(HERE, "freshness.json"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    repo = os.environ.get("GITHUB_REPOSITORY", "nicothomas02/DeepARAM")
    problems = []
    for w in cfg["workflows"]:
        try:
            problems += check_workflow(w.get("repo", repo), w)
        except Exception as e:  # a watcher that can't look is itself a problem
            problems.append((f"error:{w['file']}", f"**{w.get('name', w['file'])}**: could not be checked ({str(e)[:120]})"))
    if "live_patch" in cfg.get("checks", []):
        try:
            problems += check_live_patch()
        except Exception as e:
            problems.append(("error:live_patch", f"**Live patch**: could not be checked ({str(e)[:120]})"))
    for key, name, fn in (("stats_day", "Mayhem stats day", check_stats_day), ("sim_patch", "Simulator patch", check_sim_patch)):
        if key in cfg.get("checks", []):
            try:
                problems += fn()
            except Exception as e:
                problems.append((f"error:{key}", f"**{name}**: could not be checked ({str(e)[:120]})"))
    if "app_data" in cfg.get("checks", []):
        try:
            problems += check_app_data()
        except Exception as e:
            problems.append(("error:app_data", f"**App data**: could not be checked ({str(e)[:120]})"))
    if "engine_data" in cfg.get("checks", []):
        try:
            problems += check_engine_data(cfg.get("engine_data", {}))
        except Exception as e:
            problems.append(("error:engine_data", f"**Engine data**: could not be checked ({str(e)[:120]})"))
    for _, t in problems:
        print("-", t)
    print(f"{len(problems)} problem(s)")
    sync_issue(repo, cfg, problems, a.dry_run)


if __name__ == "__main__":
    sys.exit(main())
