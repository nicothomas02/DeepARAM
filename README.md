# DeepARAM

The code behind [deeparam.com](https://deeparam.com): ARAM Mayhem tier lists, a damage simulator, PBE changes, and the apps.

## What's where

| Folder | What it holds |
| --- | --- |
| `web/` | The website (see [web/README.md](web/README.md)). Deploys from `main`. |
| `simulator/` | The damage simulator and its fight replay viewer ([README](simulator/README.md)) |
| `data/cn/` | Mayhem stats feeding the Tier List ([README](data/cn/README.md)) |
| `data/pbe/`, `tools/datamine/` | PBE changes and the client-file tools behind them ([README](data/pbe/README.md), [README](tools/datamine/README.md)) |
| `guide/` | The Info page: Mayhem rules, items, maps and augment history ([README](guide/README.md)) |
| `champions/` | Per-champion pages ([README](champions/README.md)) |
| `tools/fun/`, `data/cook-builds/` | The Lab's tools and cook builds ([README](data/cook-builds/README.md)) |
| `dashboard/`, `importer/` | My Stats: the personal stats page and the League client importer (below) |
| `apps/` | iPhone/iPad and Mac apps ([iOS](apps/ios/README.md), [iPad](apps/ipados/README.md), [macOS](apps/macos/README.md)) |

## Languages

| Language | What it's used for |
| --- | --- |
| TypeScript (React, Next.js) | The website in `web/`, including the build engine (`web/src/lib/engine/`) that the site and the desktop apps share |
| Python | The data pipeline (`data/`: stats, estimates, PBE changes), the simulator's tools, research scripts and their tests |
| C++ | The damage simulator's fight core (`simulator/src/`) |
| JavaScript | Older standalone pages embedded in the site: the Lab tools (`tools/fun/`), the replay viewer (`simulator/viewer/`) and the Info guide (`guide/`) |
| Rust | The Windows and Linux desktop app shell (Tauri, `apps/desktop/src-tauri/`) and the `crates/augtrack` augment tracker |
| Swift | The iPhone, iPad and Mac apps (`apps/ios`, `apps/ipados`, `apps/macos`, shared code in `apps/shared`) |
| HTML and CSS | Page markup and styles across the site and the embedded pages |

The Android apps (Kotlin) were removed on 2026-11-29 after the Android app was cancelled; the last commit with them is 427935d8c. The Apple Watch and Apple TV apps are archived on the `archive/apple-watch-tv-2026-11-29` branch.

How the numbers are made (statistics, estimates, Simulator): [docs/methodology.md](docs/methodology.md).

A folder with a `site-tab.json` is embedded into the site by `web/scripts/sync-embeds.mjs`.

## Stats dashboard

`dashboard/` is a static page that reads a Mayhem match archive (`mayhem-backup.json`,
the format the mayhem-archive scraper writes) and shows win rate, KDA, damage,
win rate by month, champion and augment tables, and recent games. Filters cover
queue, date range and champion.

Open `dashboard/index.html` and drop the archive on it. The file is read in the
browser and never uploaded. To load it automatically, put it at
`dashboard/data/mayhem-backup.json` (git-ignored) and serve the folder:

```
cd dashboard && python3 -m http.server
```

Champion and augment names come from Data Dragon and CommunityDragon; without
network access the page shows ids instead.

## Importing match history (macOS)

`importer/mayhem_import.py` pulls your ARAM Mayhem games from the League client
into a JSON archive the dashboard reads. It uses only macOS's built-in `python3`
and `curl`. Start League, sign in, then double-click
`importer/Import Mayhem Games.command`, or run:

```
python3 importer/mayhem_import.py -o ~/Downloads/mayhem-backup.json
```

It gets match ids from Riot's match-history service (the one the client itself
uses, as in [mayhem-tracker](https://github.com/Yhprum/mayhem-tracker)) and
fetches each game through the client. Riot only serves an account's last 1000
matches across all queues, so older games can't be downloaded. The script merges
into an existing archive and never removes games, so pointing it at your current
backup keeps everything you already have. `--full` rechecks every game Riot still
serves to fill gaps.

### Sync button

The DeepARAM desktop app does all of this by itself now: it keeps the archive and answers My Stats at the same
address (`apps/desktop/src-tauri/src/stats.rs`), so the steps below are only for running without the app.

To keep the dashboard current without running the import by hand, start League,
then double-click `importer/Open Mayhem Stats.command`, or run:

```
python3 importer/mayhem_import.py --serve -o ~/Downloads/mayhem-backup.json
```

This opens the dashboard at `http://127.0.0.1:8787/` with a **Sync from League**
button. Pressing it pulls any new games from the client into the archive and
redraws the page. The helper only listens on your own computer and refuses
requests from other sites. Close the Terminal window to stop it.

My Stats on deeparam.com (`/account#my-stats`) uses the same helper: with it running, **Import games from
client** there imports through it. The helper answers only deeparam.com and its own pages. Add `--watch`
to import by itself when it starts, a minute or two after each game, and every half hour while League is
open.

### Windows

The importer runs on Windows 10 and 11 too (they include `curl`). Install Python 3 from python.org,
download this repository, start League and sign in, then double-click
`importer/Open Mayhem Stats (Windows).bat`. It opens the dashboard and imports by itself after each game
(`--watch`). Settings and recordings live in `%APPDATA%\Mayhem Stats`.
