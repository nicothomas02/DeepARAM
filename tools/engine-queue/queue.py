#!/usr/bin/env python3
"""Engine merge queue, run by .github/workflows/engine-queue.yml (Nico 2026-12-13: move the hand-run queue off Claude).

One step per run, for the first queued pull request that isn't blocked (lowest number first):

  prepare  merge main into the branch, give an engine change the next ENGINE_VERSION, rebuild the bundles and the C++
           engine's WebAssembly (and the simulator's WebAssembly for simulator changes), push, start CI on the new
           head, mark the head "engine-queue/prepared".
  wait     CI or the before/after check is still running: do nothing.
  gate     engine changes only: start the archive before/after check on DeepARAM-PC (needs the PC_GATE_TOKEN secret),
           then read its result, post it on the pull request and mark the head "engine-queue/gate".
  merge    everything green: mark ready, squash-merge with the head sha, start the live check. When main moved
           meanwhile and only the changelog conflicts, both rows are kept here instead of starting over (main_moved).
  block    label the pull request queue-needs-claude (a failure Claude must look at) or queue-needs-nico (a FLAG or
           WORSE before/after result, or a snapshot / locked-verdict change without Nico's OK) and say why in a comment.
           The queue goes on with the next pull request.

A pull request is queued by the label engine-queue or the line <!-- engine-queue: ready --> in its body. Only
branches of this repository are taken. Claude adds queue-approved after checking Nico's own OK (a card tap or his
message) where one is needed; it lets a flagged change or a snapshot re-pin through. Rules: engine/merge-queue.md.

  queue.py decide                 -> writes action, pr, branch, kinds to $GITHUB_OUTPUT
  queue.py prepare PR             -> run inside the pull request's checkout (the workflow's prepare job)
  queue.py live VERSION SHA       -> waits for the site to serve VERSION and compares the WebAssembly to SHA's
"""
import base64
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile

TOOLS = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get("GITHUB_REPOSITORY", "nicothomas02/DeepARAM")
PC_REPO = "nicothomas02/DeepARAM-PC"
GATE_WORKFLOW = "engine-before-after.yml"
LIVE = "https://deeparam.nico-ac-thomas.workers.dev"

QUEUED_LABEL = "engine-queue"
BODY_MARK = "<!-- engine-queue: ready -->"
NEEDS_CLAUDE = "queue-needs-claude"
NEEDS_NICO = "queue-needs-nico"
APPROVED = "queue-approved"
CTX_PREPARED = "engine-queue/prepared"
CTX_GATE = "engine-queue/gate"

ENGINE_PREFIXES = ("web/src/lib/engine/", "apps/native/engine/", "web/public/engine/", "apps/desktop/ui/engine.js",
                   "web/src/lib/team-fit-score.ts")
SIM_PREFIXES = ("simulator/src/", "simulator/data/", "simulator/Makefile", "simulator/CMakeLists.txt")
# What the builds the engine is judged on are made from, besides the engine itself: the hand-kept and generated lists,
# the stats, and the site code behind the pages the before/after check replays (build_code follows its imports).
BUILD_DATA = ("web/src/data/", "data/aramhex/patches/", "data/cn/", "data/estimates/", "data/official/")
BUILD_PAGES = ("web/src/app/data/overlay.json/route.ts", "web/src/app/data/damage-types.json/route.ts",
               "web/src/app/data/augment-picks.json/route.ts", "web/src/app/data/team-fit.json/route.ts")
# Nico's own OK is needed before these change (snapshot re-pins and locked verdicts, project rule since 11-29).
LOCKED = ("tests/simulator/snapshots.json", "tests/simulator/build_verdicts.json",
          "tests/simulator/practice_settled.json", "tests/simulator/verified_interactions.json")
# Built files: a merge conflict in one is settled by taking main's copy and building it again.
GENERATED = ("web/public/engine/build-engine.js", "web/public/engine/cpp/deeparam_engine.js",
             "web/public/engine/cpp/deeparam_engine.wasm", "apps/desktop/ui/engine.js",
             "apps/native/engine/data/rules.json", "simulator/viewer/replay-data/mayhem_sim.js",
             "simulator/viewer/replay-data/mayhem_sim.wasm", "simulator/viewer/replay-data/mayhem_sim_mt.js",
             "simulator/viewer/replay-data/mayhem_sim_mt.wasm", "simulator/viewer/replay-data/live/")
CHANGELOG = "docs/app-changelog.md"
VERSION_FILES = ("web/src/lib/engine/build-engine.ts", "apps/native/engine/src/core.cpp")
VERSION_RE = re.compile(r'ENGINE_VERSION = "(\d+)\.(\d+)\.(\d+)"')
# CI that must have reported on the head (by check name) before a merge, per kind of change.
REQUIRED = {"any": ["Website"], "engine": ["Engine parity (native + WebAssembly)", "Core and engine parity"],
            "sim": ["Simulator", "Simulator C++ unit tests and WebAssembly parity"]}
# Runner trouble, not the change: re-run once, then treat as advisory (Flatpak "Invalid cross-device link", 12-12/12-13).
FLAKY = ("Flatpak",)
IGNORED_CHECKS = ("auto-merge",)
CI_GIVE_UP_S = 3 * 3600
GATE_GIVE_UP_S = 8 * 3600


# Tokens never reach the pull request's own build scripts (publish-wasm, gen-rules, make).
SECRET_ENV = ("GH_TOKEN", "GITHUB_TOKEN", "PC_GATE_TOKEN", "ACTIONS_RUNTIME_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_TOKEN")


def sh(*cmd, check=True, input=None, untrusted=False):
    if os.environ.get("QUEUE_DRY") and (cmd[:3] == ("gh", "workflow", "run") or cmd[:4] == ("gh", "api", "-X", "POST")):
        print("DRY", " ".join(cmd), (input or "")[:300])
        return ""
    env = {k: v for k, v in os.environ.items() if k not in SECRET_ENV} if untrusted else None
    r = subprocess.run(cmd, capture_output=True, text=True, input=input, env=env)
    if check and r.returncode:
        raise RuntimeError(f"{' '.join(cmd)}: {r.stderr.strip()[:2000]}")
    return r.stdout


DRY = bool(os.environ.get("QUEUE_DRY"))  # print writes instead of making them (local checks)


def api(path, method="GET", token=None, raw=False, **fields):
    if DRY and method != "GET":
        print(f"DRY {method} {path} {fields}")
        return {"sha": "0" * 40}
    cmd = ["gh", "api", "-X", method, path]
    for k, v in fields.items():
        if isinstance(v, bool):
            cmd += ["-F", f"{k}={'true' if v else 'false'}"]
        else:
            cmd += ["-f", f"{k}={v}"]
    env = dict(os.environ)
    if token:
        env["GH_TOKEN"] = token
    r = subprocess.run(cmd, capture_output=True, env=env)
    if r.returncode and raw and b"--allow-escape-sequences" in r.stderr:
        # Newer gh (GitHub's runners, 2026-12-22) won't print a raw body with terminal escape codes, such as a job log
        # with colours, without this flag; older gh has no such flag, so only add it when asked to.
        r = subprocess.run(cmd + ["--allow-escape-sequences"], capture_output=True, env=env)
    if r.returncode:
        raise RuntimeError(f"gh api {method} {path}: {r.stderr.decode(errors='replace').strip()[:2000]}")
    if raw:
        return r.stdout
    out = r.stdout.decode()
    return json.loads(out) if out.strip() else None


def api_pages(path):
    out = sh("gh", "api", "--paginate", "--slurp", path)
    pages = json.loads(out)
    items = []
    for p in pages:
        items += p if isinstance(p, list) else p.get("check_runs", p.get("workflow_runs", []))
    return items


def comment(pr, body):
    body += "\n\n---\n_Engine queue (tools/engine-queue/queue.py)_"
    sh("gh", "api", "-X", "POST", f"repos/{REPO}/issues/{pr}/comments", "-F", "body=@-", input=body)


def label(pr, name, add=True):
    if add:
        api(f"repos/{REPO}/issues/{pr}/labels", "POST", **{"labels[]": name})
    else:
        subprocess.run(["gh", "api", "-X", "DELETE", f"repos/{REPO}/issues/{pr}/labels/{name}"], capture_output=True)


def block(pr, who, why):
    label(pr, NEEDS_NICO if who == "nico" else NEEDS_CLAUDE)
    comment(pr, f"**Engine queue paused this pull request** ({'needs Nico' if who == 'nico' else 'needs Claude'}).\n\n"
                f"{why}\n\nRemove the `{NEEDS_NICO if who == 'nico' else NEEDS_CLAUDE}` label to queue it again.")
    return "blocked"


def statuses(sha):
    """Newest status per context for a commit."""
    seen = {}
    for s in api(f"repos/{REPO}/commits/{sha}/statuses?per_page=100") or []:
        seen.setdefault(s["context"], s)
    return seen


def set_status(sha, ctx, state, desc, url=None):
    fields = {"state": state, "context": ctx, "description": desc[:140]}
    if url:
        fields["target_url"] = url
    api(f"repos/{REPO}/statuses/{sha}", "POST", **fields)


def changed_files(base, head):
    return sh("git", "diff", "--name-only", f"{base}...{head}").split()


def engine_data_files():
    try:
        cm = open("apps/native/engine/CMakeLists.txt").read()
    except OSError:
        return set()
    return {"web/src/data/" + m for m in re.findall(r"\$\{ENGINE_WEB_DATA\}/([\w.-]+)", cm)}


def build_code():
    """The site code the replayed builds come from: BUILD_PAGES and everything they import, from the working tree."""
    seen, todo = set(), list(BUILD_PAGES)
    while todo:
        f = todo.pop()
        if f in seen or not os.path.isfile(f):
            continue
        seen.add(f)
        if not f.endswith((".ts", ".tsx")):
            continue
        for a, b in re.findall(r"""\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']""", open(f).read()):
            i = a or b
            if i.startswith("@/"):
                path = "web/src/" + i[2:]
            elif i.startswith("."):
                path = os.path.normpath(os.path.join(os.path.dirname(f), i))
            else:
                continue
            todo += [path + e for e in ("", ".ts", ".tsx", "/index.ts")]
    return {f for f in seen if not f.startswith(("web/src/components/", "web/src/content/", "web/src/i18n/"))}


def build_inputs(files):
    """The files among these that can change a build without touching the engine."""
    code = build_code()
    return {f for f in files if f in code or (f.startswith(BUILD_DATA) and f.endswith((".json", ".csv")))}


def conflicting_files(main, head):
    r = subprocess.run(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", main, head],
                       capture_output=True, text=True)
    if r.returncode not in (0, 1):
        raise RuntimeError(f"git merge-tree: {r.stderr.strip()[:2000]}")
    return set(r.stdout.split("\n")[1:]) - {""}


def main_moved(prepared, main, head, files):
    """What main's commits since `prepared` mean for a pull request built on it (`files`: what the PR changes).
      "fresh"   the build and its checks still stand, and GitHub can merge the head as it is
      "settle"  they still stand, but both sides added a changelog row in the same place: merge() keeps both rows
      "stale"   prepare again: main changed the engine or the simulator, main changed what builds are made from and
                the PR changes builds too, another file conflicts, or, next to a changelog conflict, main and the PR
                changed the same file
    Every PR adds its row at the top of the changelog, so nearly every one conflicts there. Until 2026-12-25 that alone
    sent the PR back to prepare: PR 1518 started over four times in two hours without main touching the engine.
    Build inputs count since 2026-12-26: PR 1554's 43 card swaps landed while PR 1535 waited, nothing tested the two
    together, and main went red. Of the 49 queue merges since 12-14, 7 had such a change land in between."""
    moved = changed_files(prepared, main)
    if kinds_of(moved) & {"engine", "sim"}:
        return "stale"
    if build_inputs(moved) and ("engine" in kinds_of(files) or build_inputs(files)):
        return "stale"
    conflicts = conflicting_files(main, head)
    if not conflicts:
        return "fresh"
    if conflicts != {CHANGELOG} or set(moved) & set(files) - {CHANGELOG}:
        return "stale"
    return "settle"


def kinds_of(files):
    data = engine_data_files()
    k = set()
    if any(f.startswith(ENGINE_PREFIXES) or f in data for f in files):
        k.add("engine")
    if any(f.startswith(SIM_PREFIXES) for f in files):
        k.add("sim")
    if any(f in LOCKED for f in files):
        k.add("locked")
    return k


def version_at(ref):
    vs = set()
    for f in VERSION_FILES:
        m = VERSION_RE.search(sh("git", "show", f"{ref}:{f}"))
        vs.add(tuple(int(x) for x in m.groups()))
    return vs.pop() if len(vs) == 1 else None


def queued_prs():
    prs = api_pages(f"repos/{REPO}/pulls?state=open&per_page=100")
    out = []
    for p in prs:
        names = {l["name"] for l in p["labels"]}
        if QUEUED_LABEL not in names and BODY_MARK not in (p.get("body") or ""):
            continue
        out.append(p)
    return sorted(out, key=lambda p: p["number"])


def output(**kv):
    path = os.environ.get("GITHUB_OUTPUT")
    for k, v in kv.items():
        print(f"{k}={v}")
        if path:
            with open(path, "a") as f:
                f.write(f"{k}={v}\n")


# ---------------------------------------------------------------- decide

def ci_state(sha, kinds, prepared_at):
    """("wait"|"ok"|"rerun:<run id>"|"fail:<names>"|"missing:<names>")"""
    runs = [c for c in api_pages(f"repos/{REPO}/commits/{sha}/check-runs?per_page=100")
            if not c["name"].startswith(IGNORED_CHECKS)]
    newest = {}
    for c in sorted(runs, key=lambda c: c.get("started_at") or ""):
        newest[c["name"]] = c
    if any(c["status"] != "completed" for c in newest.values()):
        return "wait"
    need = REQUIRED["any"] + sum((REQUIRED[k] for k in ("engine", "sim") if k in kinds), [])
    missing = [n for n in need if n not in newest]
    if missing:
        return "wait" if time.time() - prepared_at < CI_GIVE_UP_S else "missing:" + ", ".join(missing)
    bad = [c for c in newest.values() if c["conclusion"] not in ("success", "skipped", "neutral")]
    if not bad:
        return "ok"
    if all(c["name"].startswith(FLAKY) for c in bad):
        run = re.search(r"/actions/runs/(\d+)", bad[0].get("details_url") or "")
        if run and int(api(f"repos/{REPO}/actions/runs/{run.group(1)}")["run_attempt"]) < 2:
            return "rerun:" + run.group(1)
        # Still red after its one re-run: the Flatpak runtime download breaks on the runner ("Invalid cross-device
        # link", red on main too on 12-13) and it gates nothing the other installers don't, so it is advisory.
        print("advisory only, still failing after a re-run:", ", ".join(c["name"] for c in bad))
        return "ok"
    return "fail:" + ", ".join(sorted(c["name"] for c in bad))


def gate_step(pr, head, base_main, token):
    """Returns "wait", "ok", "flag" or "blocked"."""
    st = statuses(head).get(CTX_GATE)
    if st and st["state"] == "success":
        return "ok"
    if st and st["state"] in ("failure", "error"):
        return "flag"
    if not token:
        return block(pr, "claude", "No `PC_GATE_TOKEN` secret, so the archive before/after check can't start on its "
                     f"own. Dispatch `{GATE_WORKFLOW}` on DeepARAM-PC by hand (base `{base_main}`, head `{head}`), post "
                     f"the result here, then set the `{CTX_GATE}` status on the head.")
    tag = f"q{head[:9]}"
    if not st:
        api(f"repos/{PC_REPO}/actions/workflows/{GATE_WORKFLOW}/dispatches", "POST", token=token, ref="main",
            **{"inputs[base]": base_main, "inputs[head]": head, "inputs[label]": f"PR {pr} {tag}"})
        set_status(head, CTX_GATE, "pending", f"started {int(time.time())} base {base_main[:12]}")
        return "wait"
    started = int(re.search(r"started (\d+)", st["description"]).group(1))
    base_used = re.search(r"base (\w+)", st["description"]).group(1)
    runs = api(f"repos/{PC_REPO}/actions/workflows/{GATE_WORKFLOW}/runs?per_page=30", token=token)["workflow_runs"]
    run = next((r for r in runs if tag in (r.get("display_title") or "")), None)
    if not run or run["status"] != "completed":
        if time.time() - started > GATE_GIVE_UP_S:
            return block(pr, "claude", f"The before/after check on DeepARAM-PC hasn't finished in "
                         f"{GATE_GIVE_UP_S // 3600} h (the XPS may be off or in a game).")
        return "wait"
    if run["conclusion"] != "success":
        return block(pr, "claude", f"The before/after check failed to run (DeepARAM-PC run {run['id']}).")
    md, verdict = gate_result(run["id"], token)
    if md is None:
        return block(pr, "claude", f"The before/after check ran but left no result to read (DeepARAM-PC run {run['id']}).")
    comment(pr, md + f"\n\nBase `{base_used}`, head `{head[:12]}`. Verdict **{verdict}**: "
            + ("merging on green." if verdict == "OK" else "this needs Nico's OK (`queue-approved`) to merge."))
    set_status(head, CTX_GATE, "success" if verdict == "OK" else "failure", f"before/after {verdict}")
    return "ok" if verdict == "OK" else "flag"


def gate_result(run_id, token):
    """The before/after summary (markdown, verdict) from the run's artifact, else from its log. The run prints both files
    base64-encoded in its log because an artifact upload fails once the account's free Actions storage for the month is
    used up (2026-12-22: PR 1448's check passed twice but its upload hit the quota); logs don't count against it."""
    arts = api(f"repos/{PC_REPO}/actions/runs/{run_id}/artifacts", token=token)["artifacts"]
    if arts:
        z = zipfile.ZipFile(io.BytesIO(api(f"repos/{PC_REPO}/actions/artifacts/{arts[0]['id']}/zip", token=token, raw=True)))
        return z.read("before-after.md").decode(), json.loads(z.read("before-after.json"))["verdict"]
    for job in api(f"repos/{PC_REPO}/actions/runs/{run_id}/jobs", token=token)["jobs"]:
        log = api(f"repos/{PC_REPO}/actions/jobs/{job['id']}/logs", token=token, raw=True).decode(errors="replace")
        js = re.search(r"BEFORE_AFTER_JSON_B64=([A-Za-z0-9+/=]+)", log)
        mds = re.search(r"BEFORE_AFTER_MD_B64=([A-Za-z0-9+/=]+)", log)
        if js and mds:
            return base64.b64decode(mds.group(1)).decode(), json.loads(base64.b64decode(js.group(1)))["verdict"]
    return None, None


def decide():
    """One queue step. While the first PR only waits on CI or the XPS check, keep polling inside this run (up to
    QUEUE_POLL_S seconds) instead of relying on the schedule: GitHub's cron runs are often hours late on this repo."""
    deadline = time.time() + int(os.environ.get("QUEUE_POLL_S") or 0)
    while True:
        res = decide_once()
        if res["action"] != "wait" or time.time() + 60 > deadline:
            break
        print(f"waiting on PR {res['pr']}; checking again in 60 s")
        time.sleep(60)
    if res["action"] == "wait" and os.environ.get("QUEUE_POLL_S"):
        # Still waiting after the whole polling window: hand over to a fresh run (cron is unreliable). The CI and
        # XPS-check give-up times above end the chain.
        kick()
    output(**res)


def decide_once():
    token = os.environ.get("PC_GATE_TOKEN") or None
    sh("git", "fetch", "-q", "origin", "main")
    main = sh("git", "rev-parse", "origin/main").strip()
    only = os.environ.get("QUEUE_PR")
    for p in queued_prs():
        pr, names = p["number"], {l["name"] for l in p["labels"]}
        if only and str(pr) != only:
            continue
        if names & {NEEDS_CLAUDE, NEEDS_NICO}:
            continue
        if p["head"]["repo"] is None or p["head"]["repo"]["full_name"] != REPO:
            block(pr, "claude", "The queue only takes branches of this repository.")
            continue
        head, branch = p["head"]["sha"], p["head"]["ref"]
        sh("git", "fetch", "-q", "origin", head)
        files = changed_files(main, head)
        kinds = kinds_of(files)
        if "locked" in kinds and APPROVED not in names:
            block(pr, "nico", "This changes simulator snapshots or locked verdicts ("
                  + ", ".join(f"`{f}`" for f in files if f in LOCKED) + "). Re-pinning needs Nico's own OK; Claude "
                  f"adds `{APPROVED}` after checking his tap or message, then removes this label.")
            continue
        st = statuses(head).get(CTX_PREPARED)
        prepared_main = st and st["state"] == "success" and re.search(r"main (\w+)", st["description"])
        if not prepared_main or main_moved(prepared_main.group(1), main, head, files) == "stale":
            return dict(action="prepare", pr=pr, branch=branch, kinds=",".join(sorted(kinds)) or "none")
        prepared_at = int(re.search(r"at (\d+)", st["description"]).group(1))
        ci = ci_state(head, kinds, prepared_at)
        if ci == "wait":
            return dict(action="wait", pr=pr)
        if ci.startswith("rerun:"):
            api(f"repos/{REPO}/actions/runs/{ci[6:]}/rerun-failed-jobs", "POST")
            return dict(action="wait", pr=pr)
        if ci != "ok" and not main.startswith(prepared_main.group(1)):
            # Red, but main has moved since this build: main may carry the fix (a data test, a CI job), so rebuild on
            # today's main before asking Claude.
            print(f"PR {pr}: CI red on a build of an older main; preparing again on {main[:12]}")
            return dict(action="prepare", pr=pr, branch=branch, kinds=",".join(sorted(kinds)) or "none")
        if ci != "ok":
            block(pr, "claude", f"CI on `{head[:12]}`: {ci.split(':', 1)[1]} ({ci.split(':', 1)[0]}).")
            continue
        if "engine" in kinds:
            # Against the main this head was built on: main's own later changes would count as this pull request's.
            g = gate_step(pr, head, sh("git", "rev-parse", prepared_main.group(1)).strip(), token)
            if g == "wait":
                return dict(action="wait", pr=pr)
            if g == "blocked":
                continue
            if g == "flag" and APPROVED not in names:
                if NEEDS_NICO not in names:
                    block(pr, "nico", "The archive before/after check flagged this change (see the comment above). "
                          f"Claude puts it to Nico on a card and adds `{APPROVED}` if he says merge.")
                continue
        return dict(action="merge", pr=pr, head=head, kinds=",".join(sorted(kinds)) or "none")
    return dict(action="idle")


def kick():
    # Start the next queue run now (it waits for this one: concurrency group engine-queue). workflow_dispatch is the
    # one event the workflow token may start.
    sh("gh", "workflow", "run", "engine-queue.yml", "--repo", REPO, "--ref", "main")


# ---------------------------------------------------------------- merge

def settle_changelog(branch, head):
    """Merge main into the branch when only the changelog conflicts, keep both rows and push. Returns the new head, or
    None when something else conflicts by now. Runs no code of the pull request."""
    sh("git", "config", "user.name", "github-actions[bot]")
    sh("git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
    sh("git", "checkout", "-q", "--detach", head)
    r = subprocess.run(["git", "merge", "--no-edit", "-m", "Engine queue: merge main (changelog rows)", "origin/main"],
                       capture_output=True, text=True)
    if r.returncode:
        if sh("git", "diff", "--name-only", "--diff-filter=U").split() != [CHANGELOG] or resolve_conflicts():
            sh("git", "merge", "--abort")
            return None
        sh("git", "commit", "--no-edit", "-q")
    if DRY:
        print("DRY push", branch)
    else:
        sh("git", "push", "-q", "origin", f"HEAD:refs/heads/{branch}")
    return sh("git", "rev-parse", "HEAD").strip()


def merge(pr, head):
    p = api(f"repos/{REPO}/pulls/{pr}")
    if p["head"]["sha"] != head:
        print("head moved; next run re-checks")
        return
    sh("git", "fetch", "-q", "origin", "main", head)
    main = sh("git", "rev-parse", "origin/main").strip()
    files = changed_files(main, head)
    st = statuses(head).get(CTX_PREPARED)
    prepared = re.search(r"main (\w+)", st["description"]).group(1)
    state = main_moved(prepared, main, head, files)
    if state == "settle":
        head = settle_changelog(p["head"]["ref"], head)
    if state == "stale" or head is None:
        print("main moved again since the last look; the next run decides")
        kick()
        return
    if p["draft"]:
        sh("gh", "pr", "ready", str(pr), "--repo", REPO)
    # Right after a push GitHub is still working out whether the pull request can merge and answers 405.
    for wait in (5, 10, 20, 40, None) if state == "settle" else (None,):
        try:
            r = api(f"repos/{REPO}/pulls/{pr}/merge", "PUT", merge_method="squash", sha=head)
            break
        except RuntimeError as e:
            if wait is None:
                raise
            print(f"not mergeable yet, trying again in {wait} s: {str(e)[:200]}")
            time.sleep(wait)
    sha = r["sha"]
    label(pr, QUEUED_LABEL, add=False)
    sh("git", "fetch", "-q", "origin", "main")
    v = version_at(sha)
    note = f"Merged as `{sha[:12]}`"
    if v and v != version_at(f"{sha}~1"):
        ver = ".".join(map(str, v))
        note += f", engine {ver}. The live check (Engine live check workflow) compares the served engine to it."
        sh("gh", "workflow", "run", "engine-live-check.yml", "--repo", REPO, "-f", f"version={ver}", "-f", f"sha={sha}")
    # A merge made with the workflow token starts no push workflows: start main's own checks here, the deploy watch
    # with its rollback as a push would (the site itself deploys through Cloudflare Workers Builds either way).
    sh("gh", "workflow", "run", "deploy-watch.yml", "--repo", REPO, "--ref", "main", "-f", "rollback=true")
    sh("gh", "workflow", "run", "tests.yml", "--repo", REPO, "--ref", "main")
    # The owner's app build (DeepARAM-PC), so a new engine reaches his PC app between games, not hours later.
    sh("gh", "workflow", "run", "owner-build-kick.yml", "--repo", REPO, "--ref", "main", check=False)
    if v:
        sh("gh", "workflow", "run", "engine-parity.yml", "--repo", REPO, "--ref", "main")
    comment(pr, note + ".")
    kick()


# ---------------------------------------------------------------- prepare (inside the pull request's checkout)

def resolve_conflicts():
    """Settle conflicts in built files (main's copy, built again below) and the changelog (both rows, ours first).
    Returns the files it can't settle."""
    left = []
    for f in sh("git", "diff", "--name-only", "--diff-filter=U").split():
        if f.startswith(GENERATED):
            sh("git", "checkout", "--theirs", "--", f)
            sh("git", "add", "--", f)
        elif f == CHANGELOG:
            text = open(f).read()
            text = re.sub(r"<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n", lambda m: m.group(1) + m.group(2),
                          text, flags=re.S)
            open(f, "w").write(text)
            sh("git", "add", "--", f)
        else:
            left.append(f)
    return left


def set_version(new):
    for f in VERSION_FILES:
        t = open(f).read()
        open(f, "w").write(VERSION_RE.sub(f'ENGINE_VERSION = "{new}"', t, count=1))


def changelog_rows(main_ref, new):
    """The pull request's own changelog rows (not on main) carry the version it ships as."""
    try:
        main_lines = set(sh("git", "show", f"{main_ref}:{CHANGELOG}").splitlines())
    except RuntimeError:
        return
    lines = open(CHANGELOG).read().split("\n")
    pat = re.compile(r"Engine (\d+\.\d+\.\d+|\(version set by the merge queue\))")
    for i, l in enumerate(lines):
        if l.startswith("|") and l not in main_lines:
            lines[i] = pat.sub(f"Engine {new}", l, count=1)
    open(CHANGELOG, "w").write("\n".join(lines))


def prepare(pr):
    branch = os.environ["QUEUE_BRANCH"]
    sh("git", "config", "user.name", "github-actions[bot]")
    sh("git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
    sh("git", "fetch", "-q", "origin", "main")
    main = sh("git", "rev-parse", "origin/main").strip()
    # Both sides bump ENGINE_VERSION on the same line: put main's there first, so only real changes can conflict.
    mv, hv = version_at(main), version_at("HEAD")
    if mv and hv and mv != hv:
        set_version(".".join(map(str, mv)))
        sh("git", "commit", "-q", "-am", "Engine queue: take main's ENGINE_VERSION before merging main")
    r = subprocess.run(["git", "merge", "--no-edit", "-m", "Engine queue: merge main", "origin/main"],
                       capture_output=True, text=True)
    if r.returncode:
        left = resolve_conflicts()
        if left:
            subprocess.run(["git", "merge", "--abort"])
            block(pr, "claude", "Merging main conflicts in " + ", ".join(f"`{f}`" for f in left) + ".")
            return kick()  # the pull requests behind this one go on
        sh("git", "commit", "--no-edit", "-q")
    kinds = kinds_of(changed_files(main, "HEAD"))
    if "engine" in kinds:
        mv = version_at(main)
        if version_at("HEAD") is None:
            block(pr, "claude", "ENGINE_VERSION differs between build-engine.ts and core.cpp.")
            return kick()  # the pull requests behind this one go on
        new = f"{mv[0]}.{mv[1]}.{mv[2] + 1}"
        set_version(new)
        changelog_rows(main, new)
        for _ in range(2):  # the bundle feeds rules.json, which the WebAssembly embeds
            sh("bash", "apps/native/engine/tools/publish-wasm.sh", untrusted=True)
            sh("node", "apps/native/engine/tools/gen-rules.mjs", untrusted=True)
        got = sh("node", os.path.join(TOOLS, "check-engine.mjs"), "web/public/engine/build-engine.js",
                 "web/public/engine/cpp/deeparam_engine.wasm").split()
        if got[:2] != ["cpp", new]:
            block(pr, "claude", f"The rebuilt engine answers `{' '.join(got)}`, expected `cpp {new}`.")
            return kick()  # the pull requests behind this one go on
    if "sim" in kinds:
        sh("make", "-C", "simulator", "wasm-mayhem", untrusted=True)
        for f in ("mayhem_sim.js", "mayhem_sim.wasm", "mayhem_sim_mt.js", "mayhem_sim_mt.wasm"):
            sh("cp", f"simulator/dist/{f}", "simulator/viewer/replay-data/")
        sh("git", "add", "-N", "simulator/viewer/replay-data/live")
    sh("git", "add", "-u")
    sh("git", "add", "simulator/viewer/replay-data/live", check=False)
    if subprocess.run(["git", "diff", "--cached", "--quiet"]).returncode:
        sh("git", "commit", "-q", "-m", "Engine queue: version and rebuilt WebAssembly")
    if DRY:
        print("DRY push", branch)
    else:
        # The checkout keeps no credentials (persist-credentials: false): push with the token only here.
        url = f"https://x-access-token:{os.environ['GH_TOKEN']}@github.com/{REPO}.git"
        sh("git", "push", "-q", url, f"HEAD:{branch}")
    head = sh("git", "rev-parse", "HEAD").strip()
    # Commits pushed with the workflow token start no workflows, so start CI on the new head here.
    files = changed_files(main, head)
    wf = ["tests.yml"]
    if "engine" in kinds or any(f.startswith("web/src/data/") for f in files):
        wf.append("engine-parity.yml")
    if any(f.startswith(("apps/native/", "simulator/src/", "simulator/data/", "web/src/lib/engine/")) for f in files):
        wf.append("native-app.yml")
    if any(f.startswith("apps/desktop/") for f in files):
        wf.append("desktop-app.yml")
    for w in wf:
        sh("gh", "workflow", "run", w, "--repo", REPO, "--ref", branch)
    set_status(head, CTX_PREPARED, "success", f"main {main[:12]} at {int(time.time())}")
    kick()
    print(f"prepared {head} ({', '.join(sorted(kinds)) or 'no engine or simulator change'}); started {', '.join(wf)}")


# ---------------------------------------------------------------- live check

def live(version, sha):
    # The site serves /engine/* with max-age 3600 plus stale-while-revalidate, and Cloudflare's cache ignores query
    # strings, so a deploy can take up to an hour or more to show.
    # Wait up to 3 h, and count a newer served version as superseding this one.
    import urllib.request

    def fetch(path, timeout):
        # Cloudflare answers Python's default User-Agent with 403, which most likely failed the 12-14 checks.
        req = urllib.request.Request(f"{LIVE}{path}", headers={"User-Agent": "deeparam-engine-queue"})
        return urllib.request.urlopen(req, timeout=timeout).read()

    want = subprocess.run(["git", "show", f"{sha}:web/public/engine/cpp/deeparam_engine.wasm"], capture_output=True).stdout
    vt = tuple(int(x) for x in version.split("."))
    seen = None
    for _ in range(90):
        try:
            js = fetch("/engine/build-engine.js", 30).decode()
            m = VERSION_RE.search(js)
            served = tuple(int(x) for x in m.groups()) if m else None
            seen = served
            if served and served > vt:
                print(f"live: the site already serves engine {'.'.join(map(str, served))}, which supersedes {version}")
                return
            if served == vt:
                wasm = fetch("/engine/cpp/deeparam_engine.wasm", 60)
                open("live.js", "w").write(js)
                open("live.wasm", "wb").write(wasm)
                got = sh("node", os.path.join(TOOLS, "check-engine.mjs"), "live.js", "live.wasm").split()
                if got[:2] == ["cpp", version] and wasm == want:
                    print(f"live: {' '.join(got)}; WebAssembly matches {sha[:12]}")
                    return
                print(f"served js is {version}; WebAssembly not yet ({' '.join(got)})")
        except OSError as e:
            print(f"fetch failed: {e}")
        time.sleep(120)
    print(f"::error::the site doesn't serve engine {version} after 3 h (last seen {seen})")
    sys.exit(1)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "decide":
        decide()
    elif cmd == "merge":
        merge(int(sys.argv[2]), sys.argv[3])
    elif cmd == "prepare":
        prepare(int(sys.argv[2]))
    elif cmd == "live":
        live(sys.argv[2], sys.argv[3])
    else:
        sys.exit(f"unknown command {cmd}")
