#!/usr/bin/env python3
"""Site check without Claude (Nico 2026-12-19: the Claude plan ends Dec 23, so the site must keep itself checked).

Replaces the scripted parts of the old Claude "Daily DeepARAM site check":
  crawl   every page in the sitemap answers 200 with real content (A3, the part a script can judge)
  errors  browser error reports in D1 deeparam-errors (A2): a spike or a page that keeps failing is a problem

The browser half (page errors, broken pictures, sideways scrolling at phone and desktop width) is
tools/ci/site_browser_check.mjs. Problems go to the run summary and fail the run, and a failed run shows in the
"Stale or failing automation" issue (tools/ci/freshness.json), which emails Nico. Nothing here writes anywhere.

Usage: python3 tools/ci/site_check.py crawl|errors [--out problems.txt]
"""
import argparse
import concurrent.futures as cf
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter

# deeparam.com sits behind bot protection that challenges GitHub's runners; the Worker's own address serves the same
# deploy (uptime.yml and deploy-watch.yml read it for the same reason).
WORKER = os.environ.get("SITE", "https://deeparam.nico-ac-thomas.workers.dev")
PUBLIC = "https://deeparam.com"
UA = "DeepARAM-site-check (+https://github.com/nicothomas02/DeepARAM)"
MIN_BYTES = 3000  # every real page is far bigger; the bare app shell or an error page is smaller
ACCOUNT = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "5d91be637d1a1dde747c985811fbeb88")
ERRORS_DB = "a09c155a-a812-4c9a-a5ef-df74082daeaf"  # deeparam-errors (ids are not secrets)
# Error reports: about 2 a week in December 2026. These are loose on purpose: an alarm should mean something.
SPIKE_DAY = 30  # reports in the last 24 hours
PAGE_DAY = 10  # reports from one page in the last 24 hours


def get(url, timeout=40, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            last = (e.code, b"")
            if e.code < 500 and e.code != 429:
                return last
        except Exception as e:  # timeouts, resets
            last = (0, str(e).encode())
        time.sleep(5 * (i + 1))
    return last


def sitemap_paths():
    code, body = get(f"{WORKER}/sitemap.xml")
    if code != 200:
        raise SystemExit(f"sitemap.xml answered {code}")
    locs = re.findall(r"<loc>([^<]+)</loc>", body.decode("utf-8", "replace"))
    paths = []
    for loc in locs:
        p = loc.strip().replace(PUBLIC, "", 1) or "/"
        if p.startswith("http"):
            continue  # another host: not ours to check
        paths.append(p)
    if len(paths) < 100:
        raise SystemExit(f"sitemap.xml lists only {len(paths)} pages")
    return paths


def crawl():
    paths = sitemap_paths()
    problems = []

    def one(p):
        code, body = get(WORKER + p)
        if code != 200:
            return f"{p} answered {code or 'nothing (' + body.decode()[:80] + ')'}"
        if len(body) < MIN_BYTES:
            return f"{p} sent only {len(body)} bytes"
        text = body.decode("utf-8", "replace")
        if "<title>" not in text and "<title " not in text:
            return f"{p} has no page title"
        return None

    with cf.ThreadPoolExecutor(6) as ex:
        for p, r in zip(paths, ex.map(one, paths)):
            if r:
                problems.append(r)
    print(f"Checked {len(paths)} sitemap pages: {len(problems)} problem(s).")
    return problems, f"{len(paths)} sitemap pages checked"


def d1(sql):
    token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not token:
        return None
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{ERRORS_DB}/query",
        data=json.dumps({"sql": sql}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": UA},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        out = json.load(r)
    if not out.get("success"):
        raise SystemExit(f"D1 query failed: {out.get('errors')}")
    return out["result"][0]["results"]


def clean(s, n=90):
    """Browser-reported text: keep it short and drop anything that looks like an address, a mail or a number id."""
    s = re.sub(r"https?://\S+", "<url>", str(s or ""))
    s = re.sub(r"\S+@\S+", "<mail>", s)
    s = re.sub(r"\d{5,}", "<n>", s)
    return s.replace("\n", " ").replace("|", "/")[:n]


def errors():
    rows = d1("SELECT page, message FROM errors WHERE at > datetime('now', '-1 day')")
    if rows is None:
        print("::notice::No CLOUDFLARE_API_TOKEN, so the browser error reports were not read.")
        return [], "error reports not read (no token)"
    week = d1("SELECT COUNT(*) AS n FROM errors WHERE at > datetime('now', '-7 days')")[0]["n"]
    by_page = Counter(re.sub(r"[?#].*", "", str(r.get("page") or "?")) for r in rows)
    by_msg = Counter(clean(r.get("message")) for r in rows)
    problems = []
    if len(rows) >= SPIKE_DAY:
        problems.append(f"{len(rows)} browser error reports in the last 24 hours (usual: a few a week). Most common: "
                        + "; ".join(f"{m} ({n}x)" for m, n in by_msg.most_common(3)))
    for page, n in by_page.most_common():
        if n >= PAGE_DAY:
            problems.append(f"{clean(page, 60)} sent {n} browser error reports in the last 24 hours")
    print(f"Error reports: {len(rows)} in 24 h, {week} in 7 days.")
    for m, n in by_msg.most_common(5):
        print(f"  {n}x {m}")
    return problems, f"{len(rows)} browser error reports in 24 h, {week} in 7 days"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("part", choices=["crawl", "errors"])
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    problems, line = crawl() if a.part == "crawl" else errors()
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(f"### {'Pages' if a.part == 'crawl' else 'Browser error reports'}: {line}\n\n")
            for p in problems:
                f.write(f"- {p}\n")
            f.write("\n")
    if a.out:
        with open(a.out, "a", encoding="utf-8") as f:
            for p in problems:
                f.write(p + "\n")
    for p in problems:
        print(f"::error::{p}")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
