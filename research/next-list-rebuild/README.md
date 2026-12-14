# Next list rebuild, step 1 (Nico card 2026-12-13 "Rebuild the Next list on one buy-time score, step by step")

Question: should the app re-sort the engine's Next options by DeepScore (today), or show the engine's order?

Data: the owner's archive (1,327 games, 13,270 players; DeepARAM-PC archive/games + timelines). States after each
finished legendary (k = 0-4), 54,857 in all, replayed on engine main 0cb5b2228. The candidate list is the companion's
(engine next, nextAlts, lit pointers, passed breakpoints, the build's later items; fitsBuild filters). Slot-adjusted
scores were fitted on one half of the games (by game id parity) and tested on the other.

    python3 build_rows.py ARCHIVE players.json teams.json        # rows for the harness
    python3 compact.py ARCHIVE tl.jsonl.gz                        # slot-lead refit input (item_slot_lead.py)
    # copy zz-rank.test.ts to web/tests/unit/, then
    PLAYERS=players.json TEAMS=teams.json PAR=0 OUT=rank0.jsonl npx vitest run tests/unit/zz-rank.test.ts
    python3 eval.py rank0.jsonl rank1.jsonl
    MOMENTS=moments.json OUT=mom.jsonl npx vitest run tests/unit/zz-rank.test.ts && python3 flips_mom.py mom.jsonl

Fair test: within champion x k, players whose real next legendary is the variant's top vs the rest (win points).
Head-to-head: where a variant's top differs from today's, buyers of each.

| variant | fair pts | top differs from today | h2h vs today |
|---|---|---|---|
| today (re-sort + caps + clear-lead keep) | +1.19 +- 0.65 | - | - |
| re-sort, no keep | +0.46 +- 0.69 | 7,580 | -1.7 +- 2.6 |
| tiered (build-scale scores first) | +2.24 +- 0.63 | 6,058 | +0.7 +- 3.9 |
| slot-adjusted item scores | +0.96 +- 0.78 | 24,933 | -1.5 +- 2.6 |
| **engine order** | **+2.02 +- 0.61** | 21,124 | **+3.95 +- 1.93** |

By k (engine vs today): +6.7 +- 4.3, -7.4 +- 3.7 (3rd legendary), +9.0 +- 3.7, +8.3 +- 4.0; halves +1.5 / +7.6.
The 3rd-item dip is where today's core-with-owned score helps: an engine-side state-aware score is step 2.

Nico's own 75 app games (1,314 moments): lead changes 283 today vs 292 engine order, stranded-part changes 32 vs 31:
those come from the plan itself, not the re-sort (step 2: switching cost for held parts).
