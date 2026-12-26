"""The engine merge queue's decision when main moves while a pull request's checks run (tools/engine-queue/queue.py)."""
import importlib.util
import os
import subprocess

import pytest

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("engine_queue", os.path.join(REPO, "tools", "engine-queue", "queue.py"))
queue = importlib.util.module_from_spec(spec)
spec.loader.exec_module(queue)

LOG = "docs/app-changelog.md"
ENGINE = "web/src/lib/engine/build-engine.ts"
APP = "apps/desktop/ui/companion.html"


def git(*a):
    return subprocess.run(["git", *a], check=True, capture_output=True, text=True).stdout.strip()


def commit(files):
    for f, text in files.items():
        os.makedirs(os.path.dirname(f), exist_ok=True)
        with open(f, "w") as out:
            out.write(text)
    git("add", "-A")
    git("commit", "-q", "-m", "x")
    return git("rev-parse", "HEAD")


def log(*rows):
    return "# Changelog\n\n| Date |\n|---|\n" + "".join(f"| {r} |\n" for r in rows) + "| old |\n"


@pytest.fixture
def pr(tmp_path, monkeypatch):
    """A repo with a pull request that changes the engine, the app window and the changelog. Returns (base, head)."""
    monkeypatch.chdir(tmp_path)
    for k, v in {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t",
                 "GIT_CONFIG_GLOBAL": os.devnull}.items():
        monkeypatch.setenv(k, v)
    git("init", "-q", "-b", "main")
    app = "".join(f"line {i}\n" for i in range(40))
    base = commit({LOG: log(), ENGINE: "a\n", APP: app, "web/src/lib/site.ts": "a\n"})
    git("checkout", "-q", "-b", "pr")
    head = commit({LOG: log("pr"), ENGINE: "b\n", APP: app.replace("line 1\n", "line one\n")})
    git("checkout", "-q", "main")
    return base, head


def moved(pr, files):
    base, head = pr
    main = commit(files)
    return queue.main_moved(base, main, head, queue.changed_files(main, head))


def test_nothing_in_common_is_fresh(pr):
    assert moved(pr, {"web/src/lib/site.ts": "b\n"}) == "fresh"


def test_a_changelog_row_alone_does_not_start_over(pr):
    assert moved(pr, {LOG: log("main"), "web/src/lib/site.ts": "b\n"}) == "settle"


def test_an_engine_or_simulator_change_starts_over(pr):
    assert moved(pr, {"web/src/lib/engine/other.ts": "b\n"}) == "stale"
    assert moved(pr, {LOG: log("main"), "simulator/src/x.cpp": "b\n"}) == "stale"


def test_the_same_file_changed_on_both_sides_starts_over(pr):
    app = "".join(f"line {i}\n" for i in range(40)).replace("line 30\n", "line thirty\n")
    assert moved(pr, {LOG: log("main"), APP: app}) == "stale"


def test_a_conflict_in_another_file_starts_over(pr):
    app = "".join(f"line {i}\n" for i in range(40)).replace("line 1\n", "line uno\n")
    assert moved(pr, {APP: app}) == "stale"


def test_settling_keeps_both_rows_and_both_changes(pr, tmp_path_factory):
    base, head = pr
    remote = str(tmp_path_factory.mktemp("remote"))
    git("init", "-q", "--bare", remote)
    git("remote", "add", "origin", remote)
    main = commit({LOG: log("main"), "web/src/lib/site.ts": "b\n"})
    git("push", "-q", "origin", "main", "pr")
    git("fetch", "-q", "origin")
    new = queue.settle_changelog("pr", head)
    assert git("ls-remote", "origin", "refs/heads/pr").split()[0] == new
    assert git("show", f"{new}:{LOG}") == log("pr", "main").strip()
    assert git("show", f"{new}:{ENGINE}") == "b"
    assert git("show", f"{new}:web/src/lib/site.ts") == "b"
    assert not queue.conflicting_files(main, new)


def test_a_pull_request_paused_while_preparing_lets_the_next_one_start(pr, monkeypatch):
    """On 12-25 the queue stood still for up to 5.6 h behind a pull request whose merge with main conflicted."""
    app = "".join(f"line {i}\n" for i in range(40)).replace("line 1\n", "line uno\n")
    version = {f: 'ENGINE_VERSION = "1.0.0"\n' for f in queue.VERSION_FILES}
    commit({APP: app, **version})
    git("remote", "add", "origin", ".")
    git("fetch", "-q", "origin")
    git("checkout", "-q", "pr")
    commit(version)
    done = []
    monkeypatch.setenv("QUEUE_BRANCH", "pr")
    monkeypatch.setattr(queue, "block", lambda pr, who, why: done.append((who, why)))
    monkeypatch.setattr(queue, "kick", lambda: done.append("kick"))
    queue.prepare(1)
    assert done == [("claude", f"Merging main conflicts in `{APP}`."), "kick"]


SWAPS = "web/src/data/card-slot-swaps.json"


def test_a_changed_build_list_or_stat_starts_an_engine_change_over(pr):
    """PR 1554's card swaps landed while PR 1535 waited (12-26): nothing tested the two together and main went red."""
    assert moved(pr, {LOG: log("main"), SWAPS: "{}\n"}) == "stale"


@pytest.mark.parametrize("path, state", [(SWAPS, "stale"), ("data/cn/builds/1.json", "stale"),
                                         ("data/aramhex/patches/16.24/items.json", "stale"),
                                         ("data/cn/README.md", "fresh"), ("data/cook-builds/builds.json", "fresh")])
def test_which_data_counts_as_a_build_input(pr, path, state):
    assert moved(pr, {path: "x\n"}) == state


def test_a_change_that_touches_no_builds_does_not_wait_for_them(pr):
    base, _ = pr
    git("checkout", "-q", "-b", "sim", base)
    head = commit({"simulator/src/x.cpp": "a\n"})
    git("checkout", "-q", "main")
    main = commit({SWAPS: "{}\n"})
    assert queue.main_moved(base, main, head, queue.changed_files(main, head)) == "fresh"


def test_the_replayed_pages_and_all_they_import_are_found(monkeypatch):
    monkeypatch.chdir(REPO)
    code = queue.build_code()
    assert set(queue.BUILD_PAGES) <= code
    assert {"web/src/lib/champion-page.ts", "web/src/lib/overlay-champion.ts", SWAPS, ENGINE} <= code
    assert not [f for f in code if f.startswith("web/src/components/")]


def test_the_archive_check_compares_with_the_main_the_head_was_built_on(pr, monkeypatch):
    base, head = pr
    git("remote", "add", "origin", ".")
    commit({"web/src/lib/site.ts": "b\n"})
    git("fetch", "-q", "origin")
    p = {"number": 1, "labels": [], "head": {"sha": head, "ref": "pr", "repo": {"full_name": queue.REPO}}}
    monkeypatch.setattr(queue, "queued_prs", lambda: [p])
    monkeypatch.setattr(queue, "statuses", lambda sha: {
        queue.CTX_PREPARED: {"state": "success", "description": f"main {base[:12]} at 1"}})
    monkeypatch.setattr(queue, "ci_state", lambda *a: "ok")
    used = []
    monkeypatch.setattr(queue, "gate_step", lambda pr, head, base_main, token: used.append(base_main) or "wait")
    assert queue.decide_once()["action"] == "wait"
    assert used == [base]
