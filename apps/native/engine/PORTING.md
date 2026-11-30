# Porting rules: TypeScript engine → C++

The C++ engine must answer every call exactly as `web/src/lib/engine/build-engine.ts` does: the same
`JSON.stringify` text, byte for byte. The gate is the golden harness (`tools/golden.mjs` records real TS answers;
`engine_cli --expect` and `tests/golden_test.cpp` compare). These rules keep a line-by-line port exact.

## Layout

| File | TS source |
|---|---|
| `src/js.hpp/.cpp` | JavaScript value semantics (objects, key order, numbers, JSON) |
| `src/core.cpp` | build-engine.ts: rules, small helpers, `itemRules`, `heldForm` (everything before "Augments") |
| `src/first_buys.cpp` | first-buys.ts |
| `src/augments.cpp` | build-engine.ts "Augments" through `rerollAdvice` |
| `src/build_path.cpp` | build-engine.ts "Enemy team" up to `plan()` |
| `src/plan.cpp` | `plan()` |
| `src/team_fit.cpp` | web/src/lib/team-fit-score.ts |
| `src/engine_impl.hpp` | every declaration the parts share |
| `stubs/*.cpp` | placeholders CMake uses until the real part exists |

## Rules

1. **One C++ function per TS function, same order of operations.** Don't simplify, merge loops, reorder conditions
   with side effects, or "fix" odd behaviour. If the TS looks wrong, port it as it is and leave a `// TS:` note.
2. **Ids are `double`** (`Ids = std::vector<double>`), never `int`: `itemId()` of a missing icon is `NaN`, and
   `NaN` must stay `NaN` (it is falsy, never equal, and `String(NaN)` is the key `"NaN"`).
3. **Data objects are `js::Val`**: feeds, champion rows, `Named` items, anything spread, mutated or returned.
   `v.get("k")` / `v["k"]` on a non-object gives `undefined`, so `a?.b?.[1]` is `a.get("b").get(1)`.
   `x ?? d` → `js::coalesce(x, d)`, `.num_or(d)`, `.str_or(d)`. `x || y` → `js::or_` (0, "", NaN are falsy).
4. **Numbers as keys** use JS `ToString`: `obj.get(id)` with a double, or `eng::key(id)` / `js::num_str`.
   Never `std::to_string` for anything that reaches a key or the output.
5. **Object literals** keep the TS key order: `Val::obj({{"id", id}, {"score", s}})`. A conditional spread
   `...(x ? { k: v } : {})` is a `set` after the literal, at that position. `{ ...a, k: v }` → `js::spread(a)` then
   `set` (a key that already exists keeps its place, as in JS). `JSON.stringify` drops `undefined` values: store
   `Val()` to mean "absent".
6. **Enumeration order**: `Object.keys/entries/values` list integer-like keys first (ascending), then the rest in
   insertion order. Use `Val::keys()/entries()`. A TS `Record<number, …>` built locally and then iterated must be a
   `Val` object (or sorted the same way), never `std::map<std::string>`.
7. **Set / Map** iterate in insertion order: `js::NumSet`, `js::StrSet`, `js::NumMap<V>`, `js::StrMap<V>` (NaN-safe).
   `[...set]` is `.order`. `OwnedItems` is `eng::ItemSet::owned(items)` (its `has` maps through `owned_id`).
8. **Sorting**: `js::sort_by(vec, cmp)` with the TS comparator (a number), which is stable like V8's TimSort. Never
   `std::sort`. `arr.sort(...)` sorts in place: `js::sort_by(v.items_mut(), cmp)`. Default `sort()` (no comparator)
   compares as strings.
9. **Math**: `Math.round` → `js::math_round` (half up toward +∞). `Math.max(...xs)` / `Math.min(...xs)` →
   `js::max_of` / `js::min_of` (empty gives -∞ / +∞, NaN poisons). Two-argument `Math.max(a, b)` where either can be
   NaN must also go through `max_of`. `x % y` → `std::fmod`. Keep `a + b + c` left to right; a `reduce` starts from the
   same initial value and walks in the same order. No FMA (CMake sets `-ffp-contract=off` / `/fp:precise`).
10. **Strings in the output**: template literals `${x}` → `js::num_str(x)` for numbers, `js::to_string(v)` for any
    value (arrays join with commas, undefined prints "undefined"). `toFixed` → `js::to_fixed`. Regexes: use the
    helpers (`js::only_az`, `js::strip_png_id`, ...) or explicit code with the regex in a comment.
11. **Equality**: `===` between values → `js::strict_eq` (objects and arrays by reference). `includes` → SameValueZero
    (`eng::includes`). `list.filter((x) => x !== it)` on rows compares references (`a.o == b.o`).
12. **References**: objects and arrays are shared, as in JS. Mutating a `Val` object is seen by every holder. Copy
    with `js::copy_arr` / `js::spread` exactly where the TS spreads.
13. **Rules**: `RULES.x.on` → `rule("x")` (throws on an unknown name, so a typo can't turn a rule off).
14. **Comments**: keep the TS's short "why" comments where they help; point to the TS function, don't re-explain.

## Testing a part

```sh
cd web && npx vite-node --config vitest.config.ts scripts/dump-feeds.ts /tmp/feeds && cd ..
node apps/native/engine/tools/golden.mjs --feeds /tmp/feeds --out /tmp/golden
cmake -S apps/native/engine -B /tmp/eb && cmake --build /tmp/eb -j
/tmp/eb/engine_cli --data /tmp/feeds --in /tmp/golden/calls.jsonl --expect /tmp/golden/outs.jsonl --fn rankAugments
DEEPARAM_GOLDEN=/tmp/golden DEEPARAM_FEEDS=/tmp/feeds /tmp/eb/deeparam_engine_unit
```

Each TS engine bump (engine/merge-queue.md in the project files) is mirrored here: diff build-engine.ts between the
two versions, port the change, regenerate `data/rules.json` (`node tools/gen-rules.mjs`), bump `ENGINE_VERSION` in
`src/core.cpp`, rerun the golden harness.

## In the apps (the native route)

The overlay keeps running the site's engine.js in QuickJS (`core/engine_host.cpp`) and routes `DeepEngine.plan`,
`rankAugments`, `rerollAdvice` and `enemyMagic` to this engine (`EngineHost::attach_native`, `set_native`). It uses
native only while `ENGINE_VERSION` here equals the site's live `/engine/build-engine.js` and both engines answer a
plan call the same (at load, on a fixed game). Any difference, or a native error, puts it back on JavaScript for the
session and writes a `read_conflict` flag (what `engine_native_vs_js`). `app.jsonl` says which one runs (`engine_impl`
native|js, with both versions). `tests/parity.mjs` checks both routes against node on the site's data
(`engine_eval --native`).

Memory: while native runs, QuickJS drops its copies of the feeds the glue doesn't read (all but `damage_types`;
`overlay` keeps its champions' ids), so each feed is held once, in this engine; `set_native(false)` or a call that
has to run in JavaScript puts them back from `Engine::feed_json`. A `js::Val` is 16 bytes (strings, arrays and objects
are reference-counted boxes), since the feeds are ~600,000 values: the six feeds take ~27 MB here (64-byte values took
70 MB).
