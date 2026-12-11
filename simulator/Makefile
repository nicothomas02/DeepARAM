CXX ?= c++
CXXFLAGS ?= -std=c++17 -O2 -ffp-contract=off -Wall -Wextra -pedantic
EMCC ?= em++

HDR := src/sim.hpp src/json.hpp src/rng.hpp
CHAMP_SRC := src/sim.cpp src/simio.cpp src/champ.cpp src/champ_main.cpp src/mayhem_main.cpp
CHAMP_HDR := $(HDR) src/champ.hpp src/simio.hpp src/detmath.hpp src/minions.hpp

.PHONY: all test wasm-mayhem clean replay analysis

all: mayhem_sim

mayhem_sim: $(CHAMP_SRC) $(CHAMP_HDR)
	$(CXX) $(CXXFLAGS) -pthread $(CHAMP_SRC) -o $@

champ_test: src/sim.cpp src/simio.cpp src/champ.cpp tests/champ_sanity.cpp $(CHAMP_HDR)
	$(CXX) $(CXXFLAGS) -pthread src/sim.cpp src/simio.cpp src/champ.cpp tests/champ_sanity.cpp -o $@

test: champ_test mayhem_sim
	./champ_test data/mayhem_rules.json
	./mayhem_sim --list --json | python3 -c "import json, sys; json.load(sys.stdin)" && echo "ok:   --list --json is valid JSON (the page reads it)"

# Browser build of the all-champion simulator for the replay viewer's controls (data embedded in the .wasm).
# The embedded data files leave out their maintainer notes (tools/strip_notes.py). The same stripped files
# are also published in viewer/replay-data/live/, so the native apps can load the data the site runs
# (deeparam.com/embed/simulator/replay-data/live/<name>.json) instead of a copy bundled at install time;
# live/files.json lists them, so an app learns about a newly embedded file without an update.
# Threaded browser build: a thread pool as big as the device's cores (at most 8), and mimalloc, whose per-thread
# heaps keep the threads from queueing on one allocator lock (without it four threads ran slower than one).
WASM_MT_FLAGS = '-sPTHREAD_POOL_SIZE=Math.min(8,navigator.hardwareConcurrency||1)' -sMALLOC=mimalloc
EMBED_DATA = mayhem_rules champions items augments augment_pools cn_enemy_pool combos headliners onhit_effects targetability minions minion_cs
wasm-mayhem: $(CHAMP_SRC) $(CHAMP_HDR)
	mkdir -p dist dist/embed
	python3 tools/strip_notes.py dist/embed $(EMBED_DATA:%=data/%.json)
	mkdir -p viewer/replay-data/live
	cp $(EMBED_DATA:%=dist/embed/%.json) viewer/replay-data/live/
	python3 -c 'import json, sys; print(json.dumps({"files": [f + ".json" for f in sys.argv[1:]]}))' $(EMBED_DATA) > viewer/replay-data/live/files.json
	$(EMCC) -std=c++17 -O2 -ffp-contract=off -fexceptions $(CHAMP_SRC) -o dist/mayhem_sim.js \
		-sMODULARIZE -sEXPORT_NAME=MayhemSim -sALLOW_MEMORY_GROWTH -sENVIRONMENT=worker,web,node \
		-sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sEXPORTED_RUNTIME_METHODS=callMain,FS \
		$(foreach f,$(EMBED_DATA),--embed-file dist/embed/$(f).json@data/$(f).json)
	# The same engine with threads (mayhem_sim_mt.js): fights spread over the device's cores, the same results. The
	# page's worker uses it only where the browser allows threads (a cross-origin isolated page), else mayhem_sim.js.
	$(EMCC) -std=c++17 -O2 -ffp-contract=off -fexceptions -pthread $(CHAMP_SRC) -o dist/mayhem_sim_mt.js \
		-sMODULARIZE -sEXPORT_NAME=MayhemSim -sALLOW_MEMORY_GROWTH -sENVIRONMENT=worker,web,node \
		-sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sEXPORTED_RUNTIME_METHODS=callMain,FS \
		$(WASM_MT_FLAGS) $(foreach f,$(EMBED_DATA),--embed-file dist/embed/$(f).json@data/$(f).json)

# Fight replays for viewer/: one traced fight per champion, plus Riot's icons and
# ability clips (CLIPS=--clips stores shrunk clips locally instead of streaming them).
# LOCAL=1 also rebuilds anims.json (clip order, idle variations, dashes) from a local League install.
# SOUNDS=1 also builds the ability and death sounds from a local League install
# (tools/build_game_sounds.py; needs cdtb and vgmstream-cli).
# MODELS=1 also builds the animated 3D models (tools/build_models.mjs; needs the
# glTF-Transform packages listed there on NODE_PATH).
replay: mayhem_sim
	rm -rf viewer/replay-data/traces && mkdir -p viewer/replay-data/traces
	./mayhem_sim --all --search smart --trace-dir viewer/replay-data/traces --json > viewer/replay-data/best-builds.json
	./mayhem_sim --all --search smart --game-data data/pbe --json > viewer/replay-data/pbe/best-builds.json
	python3 tools/build_replay_assets.py --traces viewer/replay-data/traces --out viewer/replay-data $(CLIPS)
	$(MAKE) wasm-mayhem && cp dist/mayhem_sim.js dist/mayhem_sim.wasm dist/mayhem_sim_mt.js dist/mayhem_sim_mt.wasm viewer/replay-data/
	$(if $(MODELS),node tools/build_models.mjs --index viewer/replay-data/index.json --out viewer/replay-data/models)
	python3 tools/build_team_pairs.py
	python3 tools/build_dummy_dps.py
	python3 tools/build_sim_leaderboards.py
	python3 tools/common_builds.py
	python3 tools/build_item_icons.py
	python3 ../web/scripts/build_item_sim.py
	$(MAKE) analysis
	python3 tools/build_sounds.py --index viewer/replay-data/index.json
	$(if $(LOCAL),python3 tools/build_anim_data.py --index viewer/replay-data/index.json --out viewer/replay-data/anims.json)
	$(if $(SOUNDS),python3 tools/build_game_sounds.py --index viewer/replay-data/index.json --out viewer/replay-data/sounds)

# The Simulator page's Accuracy and Tuning tabs: the validation report (accuracy with 95% intervals, calibration,
# residuals by role) and tuning-sensitivity curves (every champion lever and item stat line nudged -10%..+10%,
# about 21,000 runs, 15-20 minutes on 4 cores). History of past versions: tools/validation.py history.
analysis: mayhem_sim
	python3 tools/validation.py report ./mayhem_sim analysis/validation.json 300
	python3 tools/sensitivity.py ./mayhem_sim analysis/tuning-sensitivity.json 300 3

clean:
	rm -rf mayhem_sim champ_test dist
